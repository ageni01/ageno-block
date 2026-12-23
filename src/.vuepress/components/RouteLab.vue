<script setup>
import { computed, onMounted, ref } from "vue";
import { withBase } from "vuepress/client";

const props = defineProps({ mac: Boolean });
const rules = ref([]);
const failed = ref(false);
const processName = ref(props.mac ? "Google Chrome" : "chrome.exe");
const protocol = ref("TCP");
const domain = ref("x.com");
const selected = ref("落地节点");
const samples = ["x.com", "www.youtube.com", "apple.com", "discord.com", "example.org"];

onMounted(async () => {
  try {
    const res = await fetch(withBase(props.mac ? "/assets/mac-network/mac-677.yaml" : "/assets/windows-network/windows-677.yaml"));
    if (!res.ok) throw new Error();
    // The exported rules file uses one JSON-quoted scalar per line.
    const lines = (await res.text()).split(/\r?\n/).filter(line => line.startsWith("  - "));
    if (lines.length !== 677) throw new Error();
    rules.value = lines.map(line => JSON.parse(line.slice(4)));
  } catch {
    failed.value = true;
  }
});

const result = computed(() => {
  if (failed.value) return ["规则表加载失败", "请打开本页下方的规则文件核对。"];
  if (!rules.value.length) return ["正在读规则表…", ""];
  const host = domain.value.trim().toLowerCase().replace(/[.]$/, "");
  if (!/^[a-z0-9.-]+[.][a-z]{2,}$/.test(host) || host.includes(".."))
    return ["输入域名试试", "只填英文域名，如 x.com，不带协议、路径或端口。"];
  const path = props.mac ? `/Applications/${processName.value}.app/Contents/MacOS/${processName.value}` : "C:\\Apps\\" + processName.value;
  for (const [i, rule] of rules.value.entries()) {
    const [kind, value, policy] = rule.split(",");
    const hit =
      (kind === "PROCESS-PATH-REGEX" && new RegExp(value.replace("(?i)", ""), "i").test(path)) ||
      (kind === "DOMAIN-SUFFIX" && (host === value || host.endsWith("." + value))) ||
      (kind === "DOMAIN-REGEX" && new RegExp(value).test(host)) ||
      (kind === "NETWORK" && protocol.value.toLowerCase() === value) ||
      kind === "MATCH";
    if (!hit) continue;
    const routes = {
      DIRECT: "直连 → 本地网络",
      REJECT: "拒绝 → 不再匹配后续规则",
      "机场线路": "机场线路 → 当前选中的机场节点",
      PROXY: selected.value === "落地节点" ? "PROXY → 前置 → 落地" : "PROXY → 前置单跳",
    };
    return ["第 " + (i + 1) + " 条 · " + routes[kind === "MATCH" ? value : policy], rule];
  }
  return ["未命中", ""];
});
</script>

<template>
  <div class="route-lab">
    <div class="fields">
      <label>发起程序<select v-model="processName">
        <option :value="mac ? 'Google Chrome' : 'chrome.exe'">Chrome</option>
        <option :value="mac ? 'WeChat' : 'Weixin.exe'">微信主进程</option>
        <option :value="mac ? 'QQ' : 'QQ.exe'">QQ 主进程</option>
      </select></label>
      <label>传输协议<select v-model="protocol"><option>TCP</option><option>UDP</option></select></label>
      <label>目标域名<input v-model="domain" type="text" spellcheck="false" autocomplete="off"></label>
      <label>PROXY 选择<select v-model="selected"><option>落地节点</option><option>前置节点</option></select></label>
    </div>
    <div class="samples">
      <button v-for="name in samples" :key="name" type="button" @click="domain = name">{{ name }}</button>
    </div>
    <output aria-live="polite"><strong>{{ result[0] }}</strong><code>{{ result[1] }}</code></output>
  </div>
</template>

<style scoped>
.route-lab { padding: 1.2rem; border: 1px solid #87999b66; border-radius: 14px; margin: 1rem 0; }
.fields { display: grid; grid-template-columns: repeat(auto-fit,minmax(min(14rem,100%),1fr)); gap: .8rem; }
label { display: grid; gap: .3rem; min-width: 0; font-size: .9rem; }
input, select, button { border: 1px solid #84959999; border-radius: 7px; padding: .5rem; font: inherit; color: inherit; background: transparent; min-width: 0; }
select { color-scheme: light dark; }
option { background: Canvas; color: CanvasText; }
.samples { display: flex; flex-wrap: wrap; gap: .4rem; margin: .9rem 0; }
button { cursor: pointer; font-size: .85rem; }
button:hover, output { background: #27a38919; }
output { display: grid; gap: .6rem; padding: 1rem; border-left: 3px solid #24a389; overflow-wrap: anywhere; }
output code { white-space: normal; }
</style>
