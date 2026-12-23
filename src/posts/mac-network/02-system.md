---
title: 设置 Mac 时区、定位、系统代理与 IPv6
date: 2026-12-23
order: 2
category:
  - 网络配置
tag:
  - 时区
  - IPv6
  - macOS
---

# 设置 Mac 时区、定位、系统代理与 IPv6

把系统时间、时区、定位、网络代理和 IPv6 分开处理。每项先记录，再修改，再看系统是否真的采用，最后写清恢复办法。

<!-- more -->

## 1. 时间要准，时区要按实际需要选

同一时刻，上海和洛杉矶的墙上时间不同。手动把系统时钟拨慢十几个小时会影响证书验证、登录和日志。保留“自动设置时间与日期”，只调整“使用当前位置自动设定时区”。

```zsh
date '+%F %T %Z %z'
date -u '+%F %T UTC'
readlink /etc/localtime
defaults read /Library/Preferences/com.apple.timezone.auto Active
```

在「系统设置 → 通用 → 日期与时间」关闭按当前位置自动选时区。案例选择 Los Angeles，时区名为 `America/Los_Angeles`，系统会随夏令时调整。只想看另一时区的日志时，用下面第一条就够了。第二条会修改全机设置，只在确定需要时执行。

```zsh
TZ=America/Los_Angeles date '+%F %T %Z %z'
sudo systemsetup -settimezone "America/Los_Angeles"
```

复查 `readlink /etc/localtime` 的末尾以及系统设置里的开关。读不到 Active 键表示没有从这里获得结论。网络地址库里的时区只是估计值，先核实是否选错出口，别让一个网站的地理库自动决定系统设置。恢复时选择原城市或重新打开自动时区。[Apple 日期与时间说明](https://support.apple.com/zh-cn/guide/mac-help/mchlp1124/mac)

## 2. 定位、地区和电源各自控制什么

| 目标 | 如何设置 | 如何复核和恢复 |
| --- | --- | --- |
| 限制应用获取位置 | 系统设置 → 隐私与安全性 → 定位服务。按应用关闭，或按严格方案关闭总开关 | 查看下方 CoreLocation 结果；需要地图、查找等功能时按原记录恢复 |
| 语言和地区 | 通用 → 语言与地区。案例英文优先、地区美国、繁中备用 | `defaults read -g AppleLanguages` 与 `defaults read -g AppleLocale`，必要时重开应用 |
| Siri 和诊断 | 在系统设置搜索 Siri、分析与改进、Apple 广告，按需关个性化与共享 | 逐一对照原开关，受管理的项目交由管理员处理 |
| 临时防休眠 | 在终端执行 `caffeinate -i`，结束时按 Control + C | `pmset -g assertions` 检查阻止空闲休眠的程序 |

```zsh
open "x-apple.systempreferences:com.apple.preference.security?Privacy_LocationServices"
swift -e 'import CoreLocation; print(CLLocationManager.locationServicesEnabled())'
pmset -g | grep -i SleepDisabled
```

总开关关闭时 CoreLocation 应返回 false。定位关掉后，网站仍可根据公网 IP 推断大致地区。技能案例还用过 `sudo pmset -a disablesleep 1` 全局关闭休眠；它会改变电池与插电行为，笔记本装包前应留意发热。若原值为 0，用 `sudo pmset -a disablesleep 0` 恢复。语言、定位和防休眠均不会自动改变代理出口。

## 3. 为什么关掉系统代理后，PAC 还会回来

Clash 可以同时使用系统代理和 TUN。案例只需要 TUN。先在 Clash Verge 的设置页关闭“系统代理”，确认“虚拟网卡模式”仍开着；检查“系统代理”齿轮里的 PAC 和守护选项。其他客户端也可能不断回写设置。

```zsh
svc="Wi-Fi"
networksetup -getautoproxyurl "$svc"
scutil --proxy | grep -E 'HTTPEnable|HTTPSEnable|SOCKSEnable|ProxyAutoConfigEnable|ProxyAutoDiscoveryEnable'
```

如果没有企业代理要求，原值已备份，且确认切换不会让当前会话失联，才处理残留项。命令中的 Wi-Fi 要替换为实际网络服务名。

```zsh
networksetup -setwebproxystate "$svc" off
networksetup -setsecurewebproxystate "$svc" off
networksetup -setsocksfirewallproxystate "$svc" off
networksetup -setautoproxystate "$svc" off
```

等待一个守护周期再查。若某项从 0 变回 1，回到客户端找写入源。另查“自动代理发现”是否被管理。恢复时只对原先启用的项改回 on，原 PAC 地址如有变化按备份填写。

## 4. IPv6 要查三层

| 层次 | 看什么 | 能回答什么 |
| --- | --- | --- |
| 网络服务 | `networksetup -getinfo "Wi-Fi"` | 这一项是 Off、Automatic、Link-local 还是手动 |
| 实际网络 | `scutil --nwi`、`route -n get -inet6 default` | 当前是否存在活动的 IPv6 路径 |
| 代理内核 | ipv6、dns.ipv6、第一条 IP-CIDR6 | 内核是否会返回 AAAA 或接受已接管的 IPv6 流量 |

若要复现案例，先确认当前网络不依赖 IPv6 或 NAT64。只针对第一篇已记录、需要关闭的网络服务逐一执行。界面提示权限不足时由本机管理员处理。

```zsh
networksetup -listallnetworkservices
svc="Wi-Fi"
networksetup -getinfo "$svc"
sudo networksetup -setv6off "$svc"
networksetup -getinfo "$svc" | grep -i IPv6
scutil --nwi
```

雷雳网桥、USB 网卡、手机 USB 热点是独立服务。换线后重查。不要把 `fe80::` 链路本地地址当成公网出口。案例期望服务显示 Off、活动列表无 IPv6，浏览器实际检测见第 6 篇。

**恢复**：如果原来是自动，运行 `sudo networksetup -setv6automatic "$svc"`。原来是仅本地链路时用 `sudo networksetup -setv6LinkLocal "$svc"`；手动地址必须按记录恢复地址、前缀长度与路由器。用 `networksetup -help` 核对当前系统支持的参数。不要把所有服务一律恢复为自动。

---

[macOS 专题目录](./README.md)

上一篇 · [先看一条连接，再给 Mac 做网络体检](./01-baseline.md)

下一篇 · [用脚本把 Hysteria2 前置和 Shadowsocks 落地串起来](./03-chain.md)
