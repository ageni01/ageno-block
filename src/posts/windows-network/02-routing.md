---
title: 一条连接怎样命中 677 条规则
date: 2026-12-23
order: 2
category:
  - 网络配置
tag:
  - 分流规则
  - DNS
  - TUN
---

# 一条连接怎样命中 677 条规则

以 YouTube 播放、微信内打开 X 和 Discord 通话为例，跟踪 TUN 收包、DNS 映射、规则命中和分组选择。文末可以把一个域名加进机场分流。

<!-- more -->

## 同一个网址，先猜三次

想象有三条新连接。第一条是浏览器访问 x.com，第二条是微信内置页面访问 x.com，第三条是浏览器向 x.com 发送 UDP。假设内核拿到了目标域名、微信进程路径识别正确，且没有其他覆写。

| 发起者 | 第一条符合条件的基础规则 | 结果 |
| --- | --- | --- |
| 浏览器 TCP | x.com 的域名后缀 | 机场线路 |
| 微信主进程 TCP | 第 6 条进程路径 | DIRECT |
| 浏览器 UDP | 第 570 条 NETWORK | REJECT |

从这里能看出，**进程、目标、协议**缺一不可。微信将网页交给外部浏览器时，实际进程变了，就应按浏览器重新推断。前面的 UDP 拦截也不会阻止 Hysteria2 自身用 QUIC 建立底层隧道。若上游网络本身阻断 UDP，前置仍可能失败。

## 动手试一次

<script setup>
import RouteLab from "@source/.vuepress/components/RouteLab.vue";
</script>

<RouteLab />

先保持 x.com 不变，依次切换微信和 Chrome，再将协议改成 UDP。最后用 Chrome、TCP、example.org 切换 PROXY 选项，看同一条 MATCH 规则如何产生两条路径。

这个练习只从本站加载规则表。输入的域名在浏览器本地匹配，不会访问目标网站，也不会改动系统配置。它模拟三个示例程序的普通域名请求，假定进程路径可见。直接 IP、Docker、DNS 解析和保护模式的四条优先规则不在模拟范围内。

## TUN 怎么知道域名

```yaml
tun:
  enable: true
  device: WinRoute
  stack: mixed
  auto-route: true
  auto-detect-interface: true
  strict-route: true
  dns-hijack: [any:53, tcp://any:53]
dns:
  enable: true
  enhanced-mode: fake-ip
  fake-ip-range: 198.18.0.1/16
  nameserver:
    - https://1.1.1.1/dns-query#PROXY
```

1. 应用尝试解析 www.youtube.com。如果请求走系统 DNS，且被 TUN 在 53 端口接管，内核可以返回一个临时地址，例如 198.18.0.23。
2. 应用连接这个地址，内核依据缓存找回域名，再比较规则。这个临时地址既不是 YouTube 的真实服务器，也不是公网出口。
3. 主域名命中机场组。开始播放后另查 googlevideo.com、ytimg.com，因为网页、视频和封面可能是不同的连接。
4. 主 DNS 走 PROXY，业务连接却可以走机场。节点本身的域名由配置里的直连 DoH 解析，以免先连代理才能知道代理服务器在哪里。

在 PowerShell 运行 `Resolve-DnsName www.youtube.com -Type A`。看到虚拟地址只能说明这次系统查询的情况。浏览器自带 DoH、Fake-IP 排除列表、缓存和多网卡都会影响结果。Chrome 可在“设置 → 隐私和安全 → 安全”检查安全 DNS，在 `chrome://policy` 查看管理策略。受管设备不要覆盖组织设置。Windows 严格路由可能与其他 VPN 冲突，先对照[内核 TUN 说明](https://wiki.metacubex.one/config/inbound/tun/)和 [DNS 参数](https://wiki.metacubex.one/config/dns/)。

## 打开原表找优先级

[下载原始 Windows 分流段](../../assets/windows-network/windows-677.yaml)。下表的数字从第一条规则计数，不计 YAML 标题和注释。



基础 677 条来自本系列的 Mac 分流清单。原版与迁移版按行对应，662 条逐字一致。两份 YAML 只含 rules。基础策略计数为 568 DIRECT、2 REJECT、106 机场线路、1 PROXY。保护版另加 2 条拒绝和 2 条固定网关规则。

|基础编号|Windows 规则与注意事项|
|---|---|
|1–5|拒绝 IPv6 地址，回环和私有 IPv4 直连|
|6–16|Windows 路径正则依次匹配 WeChat/Weixin、QQ、DingTalk、wemeetapp/TencentMeeting、VooVMeeting、BaiduNetdisk、QuarkCloudDrive、JianyingPro、UURemote、ToDesk、SunloginClient/AweSun|
|17–19|限 com.docker.backend.exe 的两个 IPv4 和 CN GeoIP 条件，WSL2 未必由该进程代发|
|20–42|Apple 相关域名，42 是 Windows 传统 Apple 组件 APSDaemon.exe 的近似映射|
|43–569|白名单后缀，保留原顺序；无全局中国 IP 直连|
|570|拒绝未先匹配的 UDP，语音和游戏可能受影响|
|571–676|Telegram、Discord、X/Twitter、YouTube、Facebook、Instagram。Telegram IPv4 段来自当时快照；根据服务变化复核|
|677|MATCH,PROXY|

以上进程为常见候选名，不是签名识别。对照任务管理器与 Clash 实际连接详情后再使用；同名 exe 可能误直连，建议在副本把宽路径收窄为可信安装路径。未识别到的辅助程序会继续匹配后续规则。Apple 推送没有与 macOS apsd 完全对应的 Windows 组件。Windows 规则使用 [Mihomo 规则语法](https://wiki.metacubex.one/config/rules/)。


## 练习一，给一个域名加规则

在候选副本里搜索这两个锚点。下例只展示相对位置，原来 106 条机场规则全部保留。

```yaml
  - NETWORK,udp,REJECT
  # 此处保留原有机场规则
  - DOMAIN-SUFFIX,example.org,机场线路
  - MATCH,PROXY
```

`DOMAIN-SUFFIX` 匹配 example.org 和 a.example.org，不匹配 anexample.org。只想匹配一个主机就写 `DOMAIN,www.example.org,机场线路`。如果把规则插在 MATCH 后面，永远轮不到它。如果放在 UDP 拦截前面，还会改变 UDP 的路径。

先用旧配置访问 example.org，记录 Match。新建练习配置，执行内核语法检查，导入后关闭旧连接再访问一次，查是否命中 DomainSuffix。练习版现在有 678 条，严格对照 677 条原表的检查器会报告差异。保留旧版作基线，下一篇演示怎样只允许这一项变化。

## 练习二，只让指定程序走机场

先用“任务管理器 → 详细信息 → 打开文件所在的位置”确定发起联网的可执行文件，再到 Clash 的连接详情核对路径。启动器和真正发请求的子进程可能不同。

```yaml
# 在副本里试验。单引号保留 Windows 路径中的反斜杠
- 'PROCESS-PATH,C:\Tools\DemoPlayer\Player.exe,机场线路'
```

放在第 570 条之后，只影响未被前序规则处理的流量。要让它优先于域名直连且仍拒绝该程序的 UDP，可以在私网规则之后、域名规则之前成对插入以下片段。两种练习选一种，不要叠加。

```yaml
- 'AND,((PROCESS-PATH,C:\Tools\DemoPlayer\Player.exe),(NETWORK,udp)),REJECT'
- 'PROCESS-PATH,C:\Tools\DemoPlayer\Player.exe,机场线路'
```

不要随意把所有浏览器进程放在白名单上方，否则同一浏览器里登录的其他服务也会改变出口。使用浏览器时优先按域名划分。只在测试副本练习，完成后切回原配置。

---

上一篇 · [从零搭建 Windows 双跳与机场分流](./01-build.md)

[回到专题目录](./README.md)

下一篇 · [用 Python 和 PowerShell 构建可验证的配置](./03-scripting.md)
