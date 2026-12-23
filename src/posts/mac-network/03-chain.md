---
title: 用脚本把 Hysteria2 前置和 Shadowsocks 落地串起来
date: 2026-12-23
order: 3
category:
  - 网络配置
tag:
  - 双跳
  - Python
  - Mihomo
---

# 用脚本把 Hysteria2 前置和 Shadowsocks 落地串起来

把两条分享链接导入同一个分组，只会得到两个候选节点。要让访问先经过前置、再从落地出去，需要告诉内核“连接第二台服务器时用哪条路”。

<!-- more -->

## 先区分三个输入

| 文件 | 数据是什么 | 作用 |
| --- | --- | --- |
| front.json | 一个固定端口 Hysteria2 节点 | 承载从本机到前置的传输 |
| landing.json | 一个 Shadowsocks 节点 | 最终向目标网站建立连接 |
| airport.txt | 一条 HTTPS Clash 订阅 URL | 维护视频和社交平台的可选节点 |

DMIT 是服务器商的例子，SS 才是本例使用的协议。请先确认服务器上已有服务，客户端不能凭一个 VPS 地址推算密码或加密方法。普通订阅链接返回的是一份清单；`hysteria2://`、`ss://` 一般描述单个节点。不要把订阅 URL 当成 server 或交给在线转换站。

## 一行配置怎样产生两跳

```yaml
# 只展示关系，实际认证字段见下方
proxies:
  - name: 前置节点
    type: hysteria2
  - name: 落地节点
    type: ss
    dialer-proxy: 前置节点
proxy-groups:
  - name: PROXY
    type: select
    proxies: [落地节点, 前置节点]
```

1. 分流选中 PROXY，当前选项是落地节点。
2. 本机 SS 客户端需要连接落地服务器。它读到 dialer-proxy，交给前置节点拨号。
3. Mihomo 先建立到前置的 Hysteria2 通道。前置代连落地的 SS 端口，通道里承载 SS 连接。
4. 落地连接目标站点。浏览器与站点的 HTTPS 还在，目标站点通常看到落地侧公网出口。落地服务器地址和它的公网出口可能不同。

选前置会变成单跳。不要给落地填写会选回它自己的 PROXY，否则形成循环依赖。不要把两跳理解为匿名保证，网站依然可见账号和浏览器信息。[Mihomo 拨号代理原理](https://wiki.metacubex.one/config/proxies/dialer-proxy/)

## 路径 A：从 Mac 教学包生成两个分组

[下载配套脚本](../../assets/mac-network/mac-network-lab.zip)，解压后在终端进入包含 build.py 的目录。要求 Python 3.9 以上，仅使用标准库。先运行 4 项离线测试，不需要真实节点。

```zsh
cd "$HOME/Downloads/mac-network-lab"
/usr/bin/python3 -B test_build.py
umask 077
D="$(mktemp -d "$HOME/Downloads/route-input.XXXXXXXX")"
printf '%s\n' "$D"
open "$D"
```

如果解压路径不同，直接把 Finder 文件夹拖到终端的 cd 后面。用纯文本编辑器在打开的私有目录建立三份文件。下面的 .example、密码、端口都只是结构示意。

**front.json**

```json
{
  "type": "hysteria2",
  "server": "front.example",
  "port": 443,
  "password": "填写前置密码",
  "sni": "front.example",
  "skip-cert-verify": false
}
```

**landing.json**

```json
{
  "type": "ss",
  "server": "exit.example",
  "port": 443,
  "cipher": "aes-256-gcm",
  "password": "填写落地密码"
}
```

**airport.txt** 只放当前机场的 HTTPS 链接一行，不带方括号、引号、Markdown 反斜杠或说明文字。若供应商给的是 Clash YAML，从本地 proxies 列表只取所需节点并按上面字段填写。端口是整数，密码即使全为数字也要保留双引号。节点存在特殊参数时，先确认生成器支持，不能为了通过测试删除必需的认证字段。

```zsh
chmod 600 "$D/front.json" "$D/landing.json" "$D/airport.txt"
/usr/bin/python3 -B build.py "$D" "$D/candidate.yaml"
stat -f '%Sp %N' "$D/candidate.yaml"
```

期望输出 OK、677 条规则、两个分组，文件权限为 `-rw-------`。输出文件已存在时脚本拒绝覆盖。换一个新文件名即可。生成成功说明结构检查通过，还没证明前置端口可达。

## 脚本是怎么写的

打开 build.py，沿着 node、rules、generate 三个函数读。以下是一个可以在解压目录运行的短实验。它只读规则，不发请求。

```zsh
/usr/bin/python3 -B - <<'PY'
from build import rules
from collections import Counter
rows = rules()
print(Counter(s.replace(",no-resolve", "").split(",")[-1] for s in rows))
for n in (6, 570, 606, 677):
    print(n, rows[n-1])
PY
```

四个计数应为 DIRECT 568、机场线路 106、REJECT 2、PROXY 1。下面几行展示生成器中串联的写法。复制输入再加拨号字段，避免将已修改的副本反复当作原始节点。

```python
def make_chain(front, landing):
    first = dict(front, name="前置节点", udp=True)
    last = dict(landing, name="落地节点", udp=False)
    last["dialer-proxy"] = first["name"]
    return [first, last]
```

生成器使用 json.dumps 把嵌套对象写成 YAML 兼容的行内值，避免密码里的冒号、井号或引号改变结构。读取规则时仅接受配套文件的一行一条 JSON 字符串格式。它没有实现通用 YAML 解析器。想试自定义规则，先生成候选文件，再按第 5 篇修改副本，避免打破构建基线。

## 路径 B：已安装 mac-env-hardening 的读者

原技能的生成器支持单节点分享文本或本地单节点 YAML。把节点内容分别保存在 front.yaml 和 landing.yaml，放在刚才的私有目录。不要把完整订阅或两条分享链接直接作为终端参数。

```zsh
SK="$HOME/.codex/skills/mac-env-hardening"
/usr/bin/python3 "$SK/scripts/build_clash_profile.py" \
  --front "$D/front.yaml" --landing "$D/landing.yaml" --check-only
```

检查退出状态和 routeguardCompatible。输出可能含服务器地址，勿公开粘贴。通过后再生成。原脚本可能覆盖同名文件，所以先检查。

```zsh
if [[ ! -e "$D/single-group.yaml" ]]; then
  /usr/bin/python3 "$SK/scripts/build_clash_profile.py" \
    --front "$D/front.yaml" --landing "$D/landing.yaml" \
    --output "$D/single-group.yaml"
fi
```

这里 single-group 表示只有一个分组，选中的落地仍是双跳。默认模板是 571 条，含 Apple、Docker 和远控直连，可分别通过 `--no-apple-direct`、`--no-docker-direct`、`--no-remote-direct` 排除。若要复现实例的机场分组，直接选择路径 A，或按第 5 篇手动合并。不要对关闭了部分白名单的模板直接覆盖完整规则表。

## 遇到跳端口怎么办

本例前置订阅有两条 Hysteria2，都带 ports 与 hop-interval。当前保护工具只接受固定端口。先问清服务端哪个单端口可用，再在候选副本保留 port，分别测试。两条都测试成功后才选择其中一条。SNI 不匹配先核对证书与时钟；不要通过跳过证书验证来消除错误提示。

---

[macOS 专题目录](./README.md)

上一篇 · [设置 Mac 时区、定位、系统代理与 IPv6](./02-system.md)

下一篇 · [Clash Verge Rev 导入、TUN 接管与换线](./04-verge.md)
