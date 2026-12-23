---
title: 用独立 Mihomo 和 Windows 防火墙保护指定应用
date: 2026-12-23
order: 5
category:
  - 网络配置
tag:
  - Windows 防火墙
  - 固定出口
  - Mihomo
---

# 用独立 Mihomo 和 Windows 防火墙保护指定应用

这个实验把一个 Windows 可执行文件送进独立双跳。先理解一次出口探测能证明什么，再看临时关闭窗口为什么不会自动撤销防火墙规则。

<!-- more -->

## 一条受保护连接的去向

```text
Claude.exe 发出 TCP → 主 Mihomo 命中 PROCESS-PATH
    → GUARD_FIXED_V4 → 127.0.0.1:19792 验证门
    → 127.0.0.1:19793 独立内核
    → GUARD_FRONT → GUARD_EXIT → 网站
```

主内核原有 677 条基础规则之前，依次加上目标进程 UDP 拒绝、进程固定转发、claude.ai UDP 拒绝、域名固定转发。总计 681 条。按进程匹配时，桌面端请求其他域名也可能命中；按域名匹配时，浏览器也可能走固定通道。独立内核绕开普通分组的选择，普通分组和保护通道仍可能共用同一台远程服务器。

## 从源码读懂失败路径

打开配套包的 `scripts/guard.py`，沿着 `watch → measure → probe` 阅读。探测时直接通过 19793 请求公网地址，所以即使探测成功，也仍需验证应用确实进入了 19792。再看 `Gate.relay` 和 `Gate.close`，前者判断是否允许转发，后者使许可失效并关闭已跟踪的连接。

这是按 Mac 上的 Claude Desktop 场景重写的前台监控和防火墙工具。不能运行 macOS 的 PF、Santa 或 RouteGuard。此版本没有签名驱动、Windows Service、开机守护、Santa 式启动拦截、强杀应用、子进程自动发现或浏览器防泄漏自检。不要把它作为高风险环境中的唯一安全措施。先在可本地恢复的测试机上验证，禁止直接在生产环境或只有远程桌面时试用。

- protected.yaml 把目标完整路径与 claude.ai 的 UDP 拒绝、固定转发放在 677 条基础规则之前，共 681 条。主内核关闭通用 mixed-port，独立配置使用 127.0.0.1:19791 带随机密钥的管理接口。不能与 Clash 的 TUN 并行。不要开放管理端口。
- GUARD_FIXED_V4 → 本机 19792 TCP 转发门 → 19793 带认证的独立 Mihomo → GUARD_FRONT → GUARD_EXIT。独立内核不启动 TUN，配置物理接口。只使用固定公网 IPv4 节点并保留前置证书 SNI。转发门在本机传递 SOCKS5，独立内核校验账号。不要把侧车端口提供给其他应用。
- guard.py 在放行前检查主内核模式、关键规则、配置文件和目标程序摘要、防火墙与网卡，分别通过独立内核向 api.ipify.org 和 ipinfo.io 查询出口。两者都会看到出口地址。只有两个结果都符合用户事先核实的 IPv4 才打开转发。每轮间隔约 10 秒加检查时间，存在检测窗口。发现异常时关闭本地转发及已有中继连接，停止自己启动的独立内核，保持防火墙规则。不会自动恢复或更换出口。强制结束监控时子进程可能残留，需核对端口归属。
- 防火墙只按目标 exe 绝对路径封锁 UDP、IPv6、当前物理接口和绝大多数真实 IPv4 目的地址；保留 IPv4 回环和 198.18.0.0/16 虚拟段供 TUN 使用。这依赖 Windows 过滤层实际看到的目的地址，某些环境会过度阻断。直接 IP、局域网、部分本地服务可能不可用。其他本地代理、系统代发 DNS、未登记的辅助进程、路径更新、特殊网卡及规则被修改都可能突破假设。监控不是原子防火墙，不保证绝对阻断。只有主内核运行时才有 claude.ai 域名规则，防火墙本身不保护其他浏览器。
- 保持专用私有目录，使用普通用户权限生成配置。管理员执行前独立检查脚本、主程序、Python 环境和文件 ACL；勿在可由其他账户写入的目录运行提升权限的代码。不要关闭 Defender 或调整 AppLocker。防火墙脚本只管理 WinRoute-7e94-v1 组下的四个固定名称，本版限一个目标。

## 1 · 准备

先完成[第一篇](./01-build.md)的基础测试。保存工作并退出 Claude 及其辅助进程。用任务管理器确认实际发起连接的 exe 路径，检查是否有多个程序代发。只支持单个传统 Win32 exe；若商店版使用包身份、进程自动更新、路径含括号或辅助进程无法覆盖，停止保护部署。不要对浏览器、系统服务或整个目录套用。通过 Get-NetAdapter -Physical 核实上联网卡。确定两跳服务器实际 IP 和供应商确认的落地公网出口，二者可能不同。按实填写，以下参数只作示意。若使用第四篇的新输入，下面三个输入文件都要指向已验收的新版目录。

```powershell
$W = Join-Path $env:LOCALAPPDATA 'WinRouteLab'
$Py = "$W\venv\Scripts\python.exe"
$Core = 'C:\Tools\Mihomo\mihomo.exe'
$Inputs = @('--front', "$W\front.yaml", '--landing', "$W\landing.yaml", '--provider', "$W\airport.txt")
$D = Join-Path $W 'guard-01'
$App = Read-Host 'Claude.exe 完整路径，不加引号'
$IP = Read-Host '已独立确认的固定公网 IPv4'
$Nic = Read-Host '当前物理网卡别名'
& $Py -B .\scripts\profile.py @Inputs --out $D --exe $App --expected $IP --interface $Nic
if ($LASTEXITCODE) { throw '生成失败' }
& $Py -B .\scripts\check.py $D
if ($LASTEXITCODE) { throw '绑定检查失败' }
foreach ($name in 'protected.yaml','sidecar.yaml') {
    & $Core -t -d $D -f (Join-Path $D $name)
    if ($LASTEXITCODE) { throw '内核检查失败' }
}
.\scripts\firewall.ps1 -Action Plan -Folder $D
```

核对输出和范围。以官方发布校验信息建立对内核的信任后再记录解压后的 exe 哈希。不要把压缩包摘要当成 exe 摘要。确认端口 19791–19793 空闲、没有其他 TUN 或控制器，备好第 4 节的命令。

## 2 · 加载保护配置

使用两个独立 PowerShell 窗口，均从技能根目录执行，分别重新设置 $D、$Core、$Py 的绝对路径。所有前台窗口保持打开。仅在获得本轮防火墙授权后运行 Arm，管理员权限仅用于系统需要的操作。

在两个窗口先分别设置下列变量。以下以默认目录为例，若版本名改变请同步修改。

```powershell
$W = Join-Path $env:LOCALAPPDATA 'WinRouteLab'
$D = Join-Path $W 'guard-01'
$Py = "$W\venv\Scripts\python.exe"
$Core = 'C:\Tools\Mihomo\mihomo.exe'
```

```powershell
# 窗口 A，管理员。先关闭现有 Clash TUN 并退出客户端
.\scripts\firewall.ps1 -Action Arm -Folder $D
# 若出现红色错误或未显示 FENCE_PRESENT，停止，执行恢复核查
.\scripts\firewall.ps1 -Action Check -Folder $D
& $Core -d $D -f "$D\protected.yaml"
```

```powershell
# 窗口 B。主内核就绪后运行这两行
$Hash = (Get-FileHash -Algorithm SHA256 -LiteralPath $Core).Hash
& $Py -B .\scripts\guard.py --folder $D --core $Core --sha256 $Hash
```

窗口 B 需要读取 ActiveStore，权限不足时停止检查原因。每次生成的控制器口令均不同；不能把不同目录的 main、sidecar、binding 混用。若主内核报端口冲突或 TUN 不可用，先停下，不能启动目标。

## 3 · 验收

窗口 A 和 B 均在前台运行。另开窗口 C，先用上面的初始化块设置变量，再执行本节的只读查询。

看到 RELAY_OPEN 只表示最近一次出口和策略检查通过。在测试账户先用无敏感数据的目标发出新请求，验证主内核规则命中和独立内核外联，确认访问不会走主代理或直连。可用下列本地检查，只输出目标连接的链路名。没有匹配时检查路径和连接寿命，不能作为成功证据。

```powershell
$Binding = Get-Content -LiteralPath "$D\binding.json" -Encoding UTF8 -Raw | ConvertFrom-Json
$line = Get-Content -LiteralPath "$D\protected.yaml" -Encoding UTF8 | Where-Object { $_ -match '^secret: ' }
$token = ($line -replace '^secret: ','').Trim().Trim("'")
$reply = Invoke-RestMethod -Uri 'http://127.0.0.1:19791/connections' -Headers @{Authorization="Bearer $token"}
$reply.connections | Where-Object { $_.metadata.processPath -eq $Binding.exe } | Select-Object rule,chains
Remove-Variable token,line,reply
```

必须在目标 Windows 主机上做断开实验，见[排障篇](./06-debug.md)。失败时先退出目标程序并保持其关闭，不能改为默认放行。日常只有在监控持续健康、确认程序路径未变化时才打开目标。

## 4 · 暂停、回退、离线恢复

1. 保存工作，完全退出受保护应用。窗口 B 按 Ctrl+C，核对 RELAY_CLOSED。关闭主内核窗口 A 的前台进程。确认 19791–19793 不再被本次进程占用。不要终止其他应用同名进程。
2. 此时四条出站阻断仍会跨重启保留。若要恢复普通模式，先确认目标仍已退出，再用管理员 PowerShell 运行下列命令。Remove 不需要配置文件，也不删除别人的规则。

```powershell
.\scripts\firewall.ps1 -Action Remove
Get-NetFirewallRule -Group 'WinRoute-7e94-v1' -ErrorAction SilentlyContinue
```

3. 若脚本不可用，在 wf.msc 的出站规则里核对分组和目标程序，只移除 WinRoute-7e94-v1-real、-v6、-udp、-nic 四条同组规则。不要重设系统防火墙。重新导入旧配置或 base.yaml，恢复原来的代理、DNS 与网卡状态。重新测试。故障恢复前不要使用敏感应用。
4. 节点、订阅、网卡、应用版本或路径变化时重新生成新目录并重新验证，不要直接修改运行文件。监控停止后不会自行重启。

官方机制参考 [Windows 防火墙规则优先级](https://learn.microsoft.com/en-us/windows/security/operating-system-security/network-security/windows-firewall/rules) 和 [New-NetFirewallRule](https://learn.microsoft.com/en-us/powershell/module/netsecurity/new-netfirewallrule)。没有创建全局阻断或依靠 Allow 覆盖显式 Block。

---

上一篇 · [更换机场、前置和落地的三次独立练习](./04-replace.md)

[回到专题目录](./README.md)

下一篇 · [从连接记录定位故障与离线恢复](./06-debug.md)
