---
title: 从零搭建 Windows 双跳与机场分流
date: 2026-12-23
order: 1
category:
  - 网络配置
tag:
  - Windows 11
  - Mihomo
  - Clash Verge Rev
---

# 从零搭建 Windows 双跳与机场分流

在 Windows 11 上把 Hysteria2 前置、Shadowsocks 落地和独立机场接入同一个 Clash。先做出能撤销的最小配置，再验证 TUN、应用和出口。

<!-- more -->

## 1. 先画出三条路

假设你有一台前置服务器和一台运行 Shadowsocks 的 VPS。VPS 可以来自 DMIT 或其他服务商。仅购买 VPS 不会自动获得可用的 Shadowsocks 服务，先确认两端已经提供可用的协议参数。

```text
发起连接 → Windows 路由 → TUN → Mihomo 按顺序匹配
  ├─ 命中白名单    → DIRECT → 本地互联网
  ├─ 命中视频域名  → 机场线路 → 当前机场节点
  ├─ 命中拒绝      → REJECT → 结束
  └─ 其余 TCP      → PROXY 选落地 → 前置 → 落地 → 网站
```

Clash Verge Rev 是管理配置和开关的客户端，Mihomo 是收包、分流、拨号的内核。所谓“机场”在这里指由订阅维护的一组代理节点。先看生成后的两个位置。

```yaml
# 节选，只展示依赖关系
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

选择“落地节点”时，内核尝试连接落地服务器，读到 `dialer-proxy` 后先经前置拨号。选“前置节点”时只有一跳。单纯把两个节点写到 select 列表里不会串联它们。也不要把落地的拨号目标改成包含其自身的 PROXY。

## 2. 建立工作目录并保留旧配置

[下载配套源码](../../assets/windows-network/windows-env-hardening.zip)，用 `Get-FileHash .\windows-env-hardening.zip -Algorithm SHA256` 对照[专题首页](./README.md)的摘要。先读脚本，尤其是会改变网络状态的部分。首轮只用基础配置，无需执行防火墙脚本。

若使用 Codex，可将 ZIP 解压到 skills 目录，确认文件位置为 `%USERPROFILE%\.codex\skills\windows-env-hardening\SKILL.md`。若指定 CODEX_HOME，就使用其 skills 目录。存在旧版先备份，避免重复嵌套。新开会话输入「用 $windows-env-hardening 先做只读体检」。不用 Codex 时直接解压到自己的工作目录。下面的 PowerShell 命令均从含 SKILL.md 的目录执行。

准备 Windows 11、Python 3.11 或 3.12、可信版 [Clash Verge Rev](https://github.com/clash-verge-rev/clash-verge-rev/releases) 和 [Mihomo](https://github.com/MetaCubeX/mihomo/releases)。确认发布者与摘要，勿用不可信镜像。基础配置可通过 Clash 管理；实验保护建议使用独立的官方 Mihomo 可执行文件。PowerShell 策略禁止运行时遵守管理要求，不绕过。

```powershell
.\scripts\audit.ps1
$W = Join-Path $env:LOCALAPPDATA 'WinRouteLab'
if (Test-Path $W) { throw '请先检查已有目录，换用新的私有目录' }
New-Item -ItemType Directory -Path $W -ErrorAction Stop | Out-Null
$sid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
icacls $W /inheritance:r /grant:r "*${sid}:(OI)(CI)F" '*S-1-5-18:(OI)(CI)F'
if ($LASTEXITCODE) { throw 'ACL 未设置成功' }
py -3 -m venv "$W\venv"
$Py = "$W\venv\Scripts\python.exe"
& $Py -m pip install -r .\scripts\requirements.txt
& $Py -B .\tests\test_skill.py
```

后续会话重新设置 `$W`、`$Py`、`$D` 和 `$Core`。不要复用公共下载目录。此目录中的配置、订阅缓存及客户端导入副本都含明文凭证，需保留账户访问限制。安装依赖前确认软件源。

## 3. 准备三份私有输入

在 `$W` 下使用本地编辑器创建三个 UTF-8 文件。不要把真实地址或令牌放到命令行参数。front.yaml 和 landing.yaml 各接受单节点映射，也可读取包含 proxies 列表的本地 Clash 文件，多节点用 --front-name 和 --landing-name 精确选名。若 Mac 当前使用的是本地配置，安全转移它的副本后只提取这两项，去掉原落地的 dialer-proxy 字段，由生成器重建。禁止挪用运行时 overlay、缓存或将整个 Mac 配置直接套用。前置支持固定单端口 Hysteria2，落地支持普通 Shadowsocks；不解析 URI、Base64 或插件。端口、加密方式、SNI 必须由服务商核实。

```yaml
# front.yaml 结构示意，实际 server 和 sni 按供应商填写
type: hysteria2
server: front.example
port: 443
password: "替换为前置密码"
sni: front.example
skip-cert-verify: false
```
```yaml
# landing.yaml
type: ss
server: exit.example
port: 443
cipher: aes-256-gcm
password: "替换为落地密码"
```

airport.txt 只放当前机场的完整 HTTPS Clash 订阅链接一行。保留 & 参数，去除 Markdown 外壳和反斜杠。不要使用原先明文 HTTP 链接；建议轮换已暴露的订阅凭证。机场订阅通过 PROXY 拉取，默认每 86400 秒刷新。若节点支持不同客户端格式，确认 clash.meta 返回有效 proxies 列表。

## 4. 生成与测试候选配置

```powershell
$Core = 'C:\Tools\Mihomo\mihomo.exe'  # 修改为可信内核的实际路径
$D = Join-Path $W 'candidate-01'
$Inputs = @('--front',"$W\front.yaml",'--landing',"$W\landing.yaml",'--provider',"$W\airport.txt")
& $Py -B .\scripts\profile.py @Inputs --out $D
if ($LASTEXITCODE) { throw '生成失败' }
& $Py -B .\scripts\check.py $D
if ($LASTEXITCODE) { throw '校验失败' }
& $Core -t -d $D -f "$D\base.yaml"
if ($LASTEXITCODE) { throw 'Mihomo 校验失败' }
```

候选目录必须尚不存在，避免误覆盖。内核可能首次下载 Country.mmdb 或节点，网络受限时从可信的同版内核数据目录复制 Country.mmdb。-t 不等于订阅可用。若首次启动 provider 为空，确认 PROXY 已选落地且能拉取订阅，再刷新。日志可能出现 URL，请在本地查看。

## 5. 从界面切换线路

1. 从 Clash 导出旧配置或在订阅页备份当前文件，记录原分组选择。先备好本地恢复方式，再暂停冲突代理。不要在远程会话中贸然切网。
2. 打开「订阅 → 新建」，类型选「本地」，填写名称“Windows 双跳 A”。选择刚生成的 base.yaml，保存后点击配置卡片激活。不要将节点订阅 URL 再填到这个入口。
3. 在「设置」中检查服务模式。若提示安装服务，请先核对软件来源，再用系统窗口授权。打开虚拟网卡模式，关闭系统代理和自动配置脚本 PAC。到 Windows「设置 → 网络和 Internet → 代理」复查；已有企业代理的设备先咨询管理人员。
4. 在 Clash 设置里关闭局域网连接、DNS 覆写和内核 IPv6。这里不更改 Windows 全局 IPv6 绑定。进入「代理」选规则模式，确认有两个分组。不同版本的菜单名称可能略有区别。
5. PROXY 中落地节点通过 dialer-proxy 使用前置；前置节点选项是单跳。机场线路单独选择，复现原 Mac 时优先测试日本 Y01，名称、流量倍率和可用性依供应商变化，未写死。订阅过期不应自动把平台流量改成直连。
6. 检查运行配置。TUN 使用 WinRoute、mixed、auto-route、strict-route、DNS 端口 53 接管。Windows 严格路由可能影响其他 VPN 和虚拟化。Fake-IP 198.18.0.1/16；普通上游 Cloudflare DoH 走 PROXY，节点域名、部分国内域名及直连解析可能走直连 DoH。系统 IPv6、独立 DoH、其他隧道仍须单测。基础 UDP 规则位于机场之前。
7. 按照文末的验收表验证新连接。新配置不正常时，在目标应用关闭状态下切回原配置、原代理和 DNS。切换新的机场时换新候选目录，不把含凭证的旧 provider 缓存当成新订阅成功的证据。

参考 [Mihomo 拨号代理](https://wiki.metacubex.one/config/proxies/dialer-proxy/)、[TUN](https://wiki.metacubex.one/config/inbound/tun/)、[代理集合](https://wiki.metacubex.one/config/proxy-providers/)。

## 6. 用同一条请求做前后对照

在浏览器关闭旧标签，打开 Clash 的“连接”页。保持规则模式，执行下面的请求。外部检测服务会看到这次访问的出口。

```powershell
curl.exe -q --noproxy "*" --max-time 12 -fsS https://ipinfo.io/ip
```

这里的 `--noproxy` 排除了 curl 显式 HTTP 代理，系统路由接管仍然生效。依次测试，记录结果但不要公开 IP。

| 操作 | 应看到什么 | 不符合时先查 |
| --- | --- | --- |
| 选择落地，新建请求 | Match → PROXY，地址符合预期落地出口 | 规则模式和落地的 dialer-proxy |
| 仅在允许暴露前置出口时切前置，再发请求 | 仍匹配 PROXY，选中节点变为前置 | 是否复用旧连接，分组是否已切换 |
| 恢复落地，打开 YouTube | 主域名命中机场线路 | provider 是否有节点，是否被更早的进程规则命中 |

两个出口地址可能一样。用分组选择、实际连接链、节点定义三项交叉验证。日常只需要分流时，到这里就能用，不必启动实验性保护。

---

[回到专题目录](./README.md)

下一篇 · [一条连接怎样命中 677 条规则](./02-routing.md)
