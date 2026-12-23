---
title: 逐项检测和处理 DNS、IPv6 与 WebRTC
date: 2026-12-23
order: 6
category:
  - 网络配置
tag:
  - DNS
  - IPv6
  - WebRTC
  - Chrome
---

# 逐项检测和处理 DNS、IPv6 与 WebRTC

DNS 测试页显示国内解析器，IPv6 测试分数低，WebRTC 页面出现 IP。三种结果各自说明什么？本篇用 macOS 终端和 Chrome 做一组可重复的前后对照。

<!-- more -->

## 建立测试记录

保存工作，使用一个没有敏感账号的浏览器窗口。记下测试时间、当前网卡、PROXY 选择、保护状态。外部检测站会收到访问来源，WebRTC 检测还可能发起额外的连通性探测。用自己信任的检测服务，不要把带 IP 和账号信息的截图公开。

| 要检测什么 | 入口 | 要记下的结果 |
| --- | --- | --- |
| 页面请求出口 | [IP 信息](https://ipinfo.io/) | 实际出口与这次请求命中的策略链 |
| DNS | [DNS 检测](https://browserleaks.com/dns) | 递归解析器、运营方与是否符合预期策略 |
| IPv6 | [IPv6 测试](https://test-ipv6.com/) | 是否能经 IPv6 访问，出现的公网地址是什么 |
| WebRTC | [WebRTC 检测](https://browserleaks.com/webrtc) | ICE 候选类型、出现的公网地址、是否有非预期出口 |

一次只改一层，测完再改下一层。Cloudflare 等公共解析器使用分布式服务，地理位置可能不等于代理所在地。IP 查询站的结果也不能代表 Claude 的独立通道。

## 一、DNS 查谁在解析

### 先看系统，再看一次真实查询

```zsh
networksetup -getdnsservers "Wi-Fi"
scutil --dns | grep -E 'resolver #|nameserver|if_index|flags'
dscacheutil -q host -a name example.org
dig +time=2 +tries=1 example.org A
```

第一条看 Wi-Fi 手动设置，第二条看系统当前解析器，包括按接口或域名分配的解析器。dscacheutil 走系统查询路径；dig 直接发 DNS 查询，结果有可能不同。dig 的 SERVER 字段显示查询所指向的地址，流量如果被 TUN 劫持，不能靠它断言上游实际是谁。

案例中 Wi-Fi 一度反复出现 114.114.114.114、223.5.5.5 和 1.1.1.1。用下列命令可以比较针对不同地址的测试查询。确认允许向这些地址发请求后再执行；TUN 未接管时请求可能真实发出。

```zsh
for resolver in 114.114.114.114 223.5.5.5 1.1.1.1; do
  printf '%s  ' "$resolver"
  dig +short +time=2 +tries=1 @"$resolver" example.org A
done
```

当时三项都返回同一个 198.18.x.x 虚拟地址。这支持“这几次查询被接管”的判断。要知道后续解析去了哪里，还要检查 DNS 配置、连接记录和外部测试。系统列表留下地址也不等于浏览器已向它泄漏。

### 在 Clash 里核对接管和上游

```yaml
tun:
  enable: true
  dns-hijack:
    - any:53
    - tcp://any:53
dns:
  enable: true
  enhanced-mode: fake-ip
  fake-ip-range: 198.18.0.1/16
  ipv6: false
  nameserver:
    - https://1.1.1.1/dns-query#PROXY
  proxy-server-nameserver:
    - https://dns.alidns.com/dns-query#DIRECT
    - https://doh.pub/dns-query#DIRECT
```

这是配置节选。Mihomo 给普通域名分配临时地址，程序连接虚拟地址后再映射回域名。代理服务器自身域名需要先解析，所以模板为它配置了直连 DoH，避免“解析服务器又要先连服务器”的循环。直连域名和部分远控服务也有单独策略。加密 DNS 保护查询传输，解析服务提供者仍然能看见收到的域名。

### 如何处理反复出现的静态 DNS

1. 确认只有一个 TUN，Clash 的“DNS 覆写”关闭，保留 YAML 中 dns.enable。两处开关含义不同。
2. 打开“系统设置 → 网络 → Wi-Fi → 详细信息 → DNS”。先记录原顺序，区分手动项目和网络下发的灰色项目。公司内网、分域解析或 VPN 依赖的地址不要删。
3. 只有原本就希望使用自动分配时才运行下列命令。Empty 清掉手动条目，系统仍然会使用可用解析器。

```zsh
sudo networksetup -setdnsservers "Wi-Fi" Empty
networksetup -getdnsservers "Wi-Fi"
scutil --dns
```

等一会、切回 Clash 或重新连接 Wi-Fi 后复查。如果地址再次出现，查客户端日志和网络配置描述文件，不要写一个定时脚本循环删除。回滚时在 DNS 面板按原顺序逐项填回；原来使用自动分配则保持手动列表为空。

### Chrome 还可能自带一条 DNS 路径

在 Chrome 打开 `chrome://settings/security`，找到“使用安全 DNS”。如果要把解析交给本方案的系统与 TUN 路径，关闭这个浏览器开关。它不会关闭 Mihomo 内部配置的 DoH。受组织管理时到 `chrome://management` 和 `chrome://policy` 查来源，不要强行覆盖。

## 二、IPv6 查有没有实际公网路径

```zsh
networksetup -getinfo "Wi-Fi" | grep -i IPv6
scutil --nwi
route -n get -inet6 default
curl -q -6 --noproxy '*' --max-time 8 -fsS https://api64.ipify.org
```

最后一条会访问外部检测服务。严格 IPv4 方案预期无法成功取得公网 IPv6。失败也可能源于代理、DNS、服务不可用，需结合系统状态与浏览器检测判断。只有 AAAA 记录不代表完成了 IPv6 连接。

若出现意外公网 IPv6，先看是不是新接的 USB 网络、手机热点或其他 VPN，再按[系统篇](./02-system.md)对该服务单独关闭 IPv6。复查内核 ipv6、dns.ipv6 均为 false，基础规则含 `IP-CIDR6,::/0,REJECT,no-resolve`。检查开关后新建连接再测。若原网络依赖 IPv6，恢复原值并重新评估接入方式。

## 三、WebRTC 查候选地址从哪里来

WebRTC 为音视频寻找可用路径。DNS 检查通过并不表示浏览器的实时通信也使用同一出口。测试页可能显示多种候选。

| 观察到的内容 | 如何理解 |
| --- | --- |
| host、局域网地址或 .local 名称 | 本地候选或经 mDNS 隐藏的标识，不能直接当作公网泄漏 |
| srflx | 通常是 STUN 观察到的映射地址，要与预期公网地址比较 |
| relay | 中继服务器提供的候选，不能由此推出其他直连候选一定不存在 |
| 空白或测试失败 | 可能受 UDP、权限或站点限制，不能单独作为安全证明 |

### Chrome 的处理与回退

先完整退出 Chrome，运行只读命令记录原值。提示键不存在时要记下“原先未设置”，便于恢复。

```zsh
defaults read com.google.Chrome WebRtcIPHandling
defaults read com.google.Chrome DnsOverHttpsMode
```

案例技能尝试写入下面两项用户偏好。仅对个人管理的 Mac 使用。第一项限制非代理 UDP，WebRTC 仍可能通过其他路径工作。第二项请求 Chrome 关闭内置 DoH。

```zsh
defaults write com.google.Chrome WebRtcIPHandling -string "disable_non_proxied_udp"
defaults write com.google.Chrome DnsOverHttpsMode -string "off"
```

1. 重新打开 Chrome，进入 `chrome://policy`，点“重新加载政策”，分别搜索两个完整键，查看取值、来源、状态和错误。
2. 若显示未设置、忽略或有冲突，即使 defaults 能读回也不能声称生效。先核对 Google Chrome 与其他 Chromium 浏览器的区别。受管设备由管理员用支持的策略渠道配置，个人设备也可先在设置页检查安全 DNS。
3. 开新标签重跑 WebRTC 和 DNS 检测。若出现非预期公网地址，停止敏感会话，检查 TUN、UDP 规则、第三方扩展、独立浏览器配置和其他 VPN。
4. 在测试通话中确认音频与视频可用，必要时查看 `chrome://webrtc-internals` 的候选对。关闭摄像头或麦克风权限并不等于关闭全部 WebRTC 网络能力。网页正常但语音失败时，看 UDP 是否已被第 570 条拒绝。

**只在两个键原来都不存在时**，退出 Chrome 后可用下面的命令删除本次新增的偏好。原来有值就用原值恢复对应键。浏览器界面的安全 DNS 选项也要恢复到原状态。

```zsh
defaults delete com.google.Chrome WebRtcIPHandling
defaults delete com.google.Chrome DnsOverHttpsMode
```

参考 [Chromium 的 WebRtcIPHandling 定义](https://chromium.googlesource.com/chromium/src/+/main/components/policy/resources/templates/policy_definitions/WebRtc/WebRtcIPHandling.yaml)、[Chrome 策略目录](https://chromeenterprise.google/policies/)、[Mihomo DNS 文档](https://wiki.metacubex.one/config/dns/)。

---

[macOS 专题目录](./README.md)

上一篇 · [在 Mac 上写应用白名单与机场分流规则](./05-rules.md)

下一篇 · [安装 Santa，绑定 RouteGuard 固定双跳](./07-guard.md)
