---
title: 在 Mac 上写应用白名单与机场分流规则
date: 2026-12-23
order: 5
category:
  - 网络配置
tag:
  - 白名单
  - 规则
  - Mihomo
---

# 在 Mac 上写应用白名单与机场分流规则

为什么同一个 x.com 在 Chrome 里走机场，微信里可能直连？动手切换进程和协议，再自己写两条白名单，观察第一条命中如何改变结果。

<!-- more -->

## 先试，再翻规则表

<script setup>
import RouteLab from "@source/.vuepress/components/RouteLab.vue";
</script>

<RouteLab mac />

1. 保持 Chrome、TCP、x.com。命中第 606 条，进入机场线路。
2. 只改成微信。假设由微信自身发请求，第 6 条先命中，走 DIRECT。若跳到系统浏览器，实际进程就变了。
3. 换回 Chrome，改用 UDP。第 570 条先拒绝请求，机场规则不再执行。
4. 选择 example.org 和 TCP，切换 PROXY 的选择。两次都命中第 677 条，但远程跳数不同。

模拟器只从本站加载 [Mac 规则表](../../assets/mac-network/mac-677.yaml)。输入域名在本地匹配，不会访问该网站。模型限三种已识别的 Mac 应用路径和普通域名请求，不模拟 DNS、实际 IP、Docker、PF 和保护状态。域名识别失败时，要回到连接页排查。

## 从 571 到 677，再到 681

| 基础序号 | 条件 | 策略 |
| --- | --- | --- |
| 1 | IPv6 目的地址 | REJECT |
| 2～5 | 回环、10/8、172.16/12、192.168/16 | DIRECT |
| 6～16 | 微信、QQ、钉钉、腾讯会议、VooV、百度网盘、夸克、剪映、UU 远程、ToDesk、向日葵的 App 路径 | DIRECT |
| 17～19 | 仅 Docker 后端的两个指定 IPv4 和中国 GeoIP | DIRECT |
| 20～42 | Apple 域名与 apsd 推送进程 | DIRECT |
| 43～569 | 逐项列出的腾讯、阿里、字节、国内 AI、媒体和其他域名 | DIRECT |
| 570 | 剩余 UDP | REJECT |
| 571～676 | Telegram、Discord、X、YouTube、Facebook、Instagram，以及 Telegram IPv4 段 | 机场线路 |
| 677 | 剩余连接 | PROXY |

原模板第 571 条就是 MATCH。把 106 条机场规则插在它前面，得到 677 条。只绑定 Claude 的保护场景再加四条优先规则，得到 681 条。条数只描述这个案例。增加新白名单后数字会变化，关键是前后顺序。

## 练习一：只让一个网站直连

先在 Clash 的“连接”页找网站使用的实际域名。若只想直连公司文档主机，在副本的 rules 列表里添加第一条。如果公司控制整个域及子域且这些流量都可以直连，才考虑第二条。二选一。

```yaml
  - DOMAIN,docs.example.org,DIRECT
  - DOMAIN-SUFFIX,example.org,DIRECT
```

第一条不匹配 api.example.org；第二条会匹配根域和所有子域，不会匹配 badexample.org。**直连会让目标看到本地网络的公网出口**。账号、静态资源和支付可能使用不同域名。先增最小范围，不要因为一个站点慢就把整个 CDN 或所有 .cn 放行。

位置也决定协议范围。放在第 570 条之前，匹配到的 UDP 也可直连。如果只想允许 TCP，一条组合规则能更清楚地表达要求。

```yaml
  - AND,((DOMAIN,docs.example.org),(NETWORK,tcp)),DIRECT
```

## 练习二：按 Mac 应用路径直连

打开活动监视器，找到真正联网的主进程或 Helper。也可以在终端查进程路径，用本机实际输出替换示例。

```zsh
ps -axo pid,comm | grep -i '[E]xamplePlayer'
```

```yaml
  # 精确匹配一个可执行文件
  - 'PROCESS-PATH,/Applications/ExamplePlayer.app/Contents/MacOS/ExamplePlayer,DIRECT'
  # 或覆盖整个包内的程序，只在确认范围后使用
  - 'PROCESS-PATH-REGEX,^/Applications/ExamplePlayer[.]app/Contents/.+$,DIRECT'
```

路径大小写和空格要与实际一致。只想直连主程序就别用第二条。确认 find-process-mode 为 always，连接页能识别进程。包路径不是签名校验；若应用以后更名，需再次检查。将应用直连放在域名规则前，该应用访问机场域名时也可能直连。

## 练习三：给原技能增加机场线路

如果已经用第 3 篇的 build.py 构建，以下结构已经存在。手工改原技能单组配置时，先导出一份副本。只保留一个顶层 proxy-groups、一个 proxy-providers 和一个 rules。以下是合并后的分组结构，链接使用占位域名。

```yaml
proxy-providers:
  airport:
    type: http
    url: "https://airport.example/sub/REDACTED"
    interval: 86400
    proxy: PROXY
    path: ./providers/airport.yaml
    header:
      User-Agent: ["clash.meta"]

proxy-groups:
  - name: PROXY
    type: select
    proxies: [落地节点, 前置节点]
  - name: 机场线路
    type: select
    use: [airport]
```

用下载的规则段替换原始默认 rules 列表，勿直接导入只有 rules 的文件。自定义过白名单则只拿第 571～676 项插在 MATCH 前，避免恢复被你删除的直连项。provider 的 proxy 决定下载订阅走哪条线路，use 则决定分组可选择哪些节点。每日刷新与自动故障切换互相独立，select 不会保证失败后换下一条。

## 练习四：用一次反例检验顺序

在候选副本的 MATCH 后加 `DOMAIN,example.org,机场线路`，即便 YAML 能解析，规则也没有机会命中。把它移动到 MATCH 上方，再用 TCP 访问一次。预期由 Match 变为 Domain。未改变时检查连接是否复用、应用路径直连是否优先、当前选中的配置是否真是候选副本。

完成实验后选回原配置。若保留练习规则，在维护记录里写下原因、作用域、验证域名和恢复方式。不要加全局 GEOIP,CN,DIRECT 来代替明确白名单。[Mihomo 规则语法](https://wiki.metacubex.one/config/rules/) · [代理集合](https://wiki.metacubex.one/config/proxy-providers/)

---

[macOS 专题目录](./README.md)

上一篇 · [Clash Verge Rev 导入、TUN 接管与换线](./04-verge.md)

下一篇 · [逐项检测和处理 DNS、IPv6 与 WebRTC](./06-leaks.md)
