---
title: 从连接记录定位故障与离线恢复
date: 2026-12-23
order: 6
category:
  - 网络配置
tag:
  - 网络排障
  - DNS
  - 故障恢复
---

# 从连接记录定位故障与离线恢复

先用一次请求确定故障位置，再动手修改。下面从“整个系统断网”和“只有一个应用异常”两条路径入手，最后做一次能安全退出的恢复演练。

<!-- more -->

## 已经断网时，先找回控制权

如果正在通过远程桌面操作，先安排本地恢复途径。不要重置整台电脑的防火墙。保存工作，退出受保护的目标应用；如果不能接受普通直连，先断开物理网络。只用了 Clash 基础模式的读者不需要操作保护脚本。

1. **基础模式**。用 Clash 切回已验证的本地配置，恢复原选项。如果准备关闭 TUN，先确认系统代理与 PAC 没有指向一个即将关闭的端口。对照安装前的快照恢复 DNS。
2. **脚本保护模式**。窗口 B 按 Ctrl+C，确认 RELAY_CLOSED，窗口 A 再停止本次启动的主内核。防火墙规则仍然存在。按[保护篇第 4 节](./05-guard.md)在本地管理员终端只清理本工具自己的规则。
3. 恢复后不要立刻打开敏感应用。先看网卡、解析、普通网页、默认出口和机场分流。保护场景需单独重新核验。

## 用五分钟收集证据

在 PowerShell 运行以下只读命令。共享输出前打码用户名、网卡地址、域名、IP 和订阅令牌。

```powershell
Get-NetAdapter | Select-Object Name,Status,ifIndex
Get-NetRoute -AddressFamily IPv4 |
    Where-Object DestinationPrefix -in '0.0.0.0/0','0.0.0.0/1','128.0.0.0/1' |
    Select-Object DestinationPrefix,InterfaceAlias,RouteMetric
Get-DnsClientServerAddress -AddressFamily IPv4
Get-NetTCPConnection -State Listen |
    Where-Object LocalPort -in 7897,19791,19792,19793 |
    Select-Object LocalAddress,LocalPort,OwningProcess
Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Internet Settings' |
    Select-Object ProxyEnable,@{Name='HasPAC';Expression={[bool]$_.AutoConfigURL}}
```

单看默认路由无法证明 TUN 接管。更具体的路由也可能生效。先检查适配器处于 Up，再看新请求是否出现在 Clash 连接页。基础模式通常有 7897；保护模式主配置关闭 mixed-port，缺少 7897 是预期结果。

## 症状一，配置加载成功，网页却打不开

| 证据 | 优先检查 | 下一步 |
| --- | --- | --- |
| 没有新连接 | 内核未运行、其他 TUN 抢路由、系统代理残留 | 核对服务模式，确认只有一个 TUN 接管者 |
| 有连接，域名查不到 | 上游 DNS、节点地址解析、Fake-IP 排除项 | 比较系统查询和浏览器安全 DNS，核对时间与证书 |
| 前置和落地都失败 | 前置端口、SNI、UDP 网络条件 | 换一个已知可用网络交叉验证，保留证书验证 |
| 前置能通，只有落地失败 | SS 参数、链路拨号和服务端网络 | 按换线篇保持前置不变，回退旧落地 |
| 网页可用但机场组为空 | 订阅格式、过期、下载策略和缓存 | 确认返回代理列表，再刷新 provider |
| 核心缺少 Country.mmdb | Docker 的 GEOIP 规则需要数据库 | 通过可信来源准备与当前内核相容的数据文件再测试 |

## 症状二，网页能看，视频或语音不通

以 Discord 为例。先同时搜索 discord.com 和 discord.media，分别记录网页与通话的协议和命中规则。看到网页走机场、UDP 被第 570 条拒绝，说明规则按设计生效。保护模式下该基础规则的运行序号会后移四条。若确实需要 UDP，先评估节点与落地是否支持，再在隔离副本验证最小范围例外；不要整条删除拒绝策略。

YouTube 首页可打开但画面转圈时，按时间定位播放产生的 googlevideo.com 请求。若策略正确但只有一个节点失败，保持相同网站、协议和目标分组，只切换机场节点。若换节点后恢复，优先调查节点，不要同时改 DNS、系统时区和防火墙。

## 症状三，只有受保护应用无法联网

- **19791 缺失**。主内核可能加载了 base.yaml，或者管理接口端口被占用。检查进程归属，勿开放外网管理接口。
- **19792 存在但仍被拒绝**。监听早于出口验证。检查是否出现 RELAY_OPEN、两家探测是否成功、上联网卡是否变化。
- **19793 缺失**。检查独立内核是否退出、sidecar 配置能否通过内核测试，以及端口是否被其他程序使用。
- **程序更新后异常**。核对实际 exe 路径和签名。旧防火墙规则不会自动跟到新路径。目标未覆盖时先停止使用，在维护窗口重新绑定。
- **FENCE_PRESENT 仍打不开**。检查 ActiveStore 中的程序路径、接口与目标地址过滤范围。Windows 过滤层看到真实 IP 时可能过度阻断。不要加一条宽泛的 Allow 来抵消 Block。

## 最后做一次负向测试

在离线副本中先运行第三篇的错误顺序测试。涉及真实断网的测试仅限可本地恢复的测试机，使用授权的无敏感数据应用和受控目标，不能拿正在使用的业务连接试错。



|步骤|通过条件|
|---|---|
|离线|运行 tests/test_skill.py、check.py、三个候选的 mihomo -t；没有异常或解析错误|
|普通流量|在连接页核对新建 HTTPS 请求。ipinfo.io 命中 PROXY 且公网 IPv4 符合预期，www.apple.com 命中 DIRECT。检测站能看到该次出口|
|机场|telegram.org、discord.com、x.com、www.youtube.com、www.facebook.com、www.instagram.com 均命中机场；另测 googlevideo.com 视频、CLI 和语音。不要把网页成功当语音可用|
|DNS 与浏览器|查看 Get-DnsClientServerAddress、Resolve-DnsName example.org、chrome://policy。检查目标浏览器 DNS、WebRTC、IPv6 实测，区分虚拟 IP、解析器 IP 和真实公网 IP。企业策略或浏览器自带 DoH 可影响结果|
|保护正常|核对 exe 身份、网卡、四条 ActiveStore 规则、两处出口、运行规则及实际连接链。主内核直接切换普通 PROXY 不应该把受保护目标改到普通出口|
|出口不符|在隔离测试副本设置已知不匹配的预期 IP，仅测试非敏感会话。预期监控拒绝开放，不能自动接受不匹配值|
|故障演练|本机可恢复、无敏感数据且获准后，分别测试关闭侧车、主内核退出、睡眠恢复、换网。用测试目标和受控端点核对无意外直连。未测标未测，若失效退出目标并回滚|
|恢复|按 [保护篇](./05-guard.md)第 4 节关闭，确认专属防火墙规则已清除、其他规则未改、正常代理恢复|

## 已验证和待验证的部分

在 macOS 上用虚构节点测试规则、配置结构和失败路径；本机 Mihomo 解析基础、保护、侧车配置，并在隔离实例关闭 TUN 和 DNS、以模拟机场节点加载 681 条规则。PowerShell 采用语法解析和模拟网络命令。没有在 Windows 真机验证 TUN 驱动、真实防火墙、应用身份、上下游路由、认证代理、断网恢复或服务商连通性。不能宣称已获得 Mac 版 25 项保护功能。

## 留下一份能重现的记录

```text
配置版本      candidate-02
现象          Discord 网页正常，语音失败
实际连接      浏览器 TCP 命中机场，通话 UDP 命中 REJECT
本轮唯一改动  只换机场节点
对照结果      两个节点的 UDP 都命中同一条拒绝规则
下一步        保留正式策略，在副本评估通话需求
恢复证据      原配置已选中，默认出口与机场请求分别通过
```

这是示范记录。最有用的字段是“本轮唯一改动”。如果一次改了三个开关，即使网络恢复，也很难知道下次应该从哪里查起。

---

上一篇 · [用独立 Mihomo 和 Windows 防火墙保护指定应用](./05-guard.md)

[回到专题目录](./README.md)
