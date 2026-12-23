---
title: 先看一条连接，再给 Mac 做网络体检
date: 2026-12-23
order: 1
category:
  - 网络配置
tag:
  - macOS
  - TUN
  - 网络诊断
---

# 先看一条连接，再给 Mac 做网络体检

先别急着导入订阅。用十分钟查清现在是谁在转发、系统有没有残留代理、出问题时怎样回去。后面每次改动都和这份记录对照。

<!-- more -->

## 一次访问经过哪些组件

以 Chrome 新开一个 HTTPS 页面为例。系统选路决定它能否进入虚拟网卡。Clash Verge Rev 管理配置和服务，Mihomo 接管数据包并按顺序选规则。分组选中哪个节点，又决定下一段怎么连。

```text
Mac 应用 → 系统路由 → TUN → 主 Mihomo
                            ├─ 受保护目标 → 本机网关 → 独立双跳
                            ├─ 白名单 → DIRECT → 本地网络
                            ├─ 其余 UDP → REJECT
                            ├─ 六个平台 → 机场线路 → 所选节点
                            └─ 其余 TCP → PROXY → 前置 → 落地
```

最后一条假设 PROXY 选中落地。所谓“机场线路”是从独立订阅加载的节点集合。它和前置、落地两份节点参数分开维护。TUN 负责收包，链式代理负责拨号，线路保护负责在异常时执行预设限制。单开 TUN 无法保证内核退出后继续阻断连接。

| 场景 | 观察点 | 容易误判的地方 |
| --- | --- | --- |
| Chrome 访问普通 IP 查询站 | MATCH 与 PROXY 的选择 | 这个出口只代表该请求 |
| 同一浏览器播放 YouTube | 主域名和视频 CDN 的连接 | 网站首页能开不代表视频流走同一路 |
| 微信内打开 X | 真正发起网络连接的进程路径 | 跳到外部浏览器后规则可能不同 |
| Claude 桌面端 | 应用路径、保护状态和独立出口 | 桌面端、CLI 和浏览器是不同目标 |

## 先给原环境拍一张快照

下列命令在 Mac 的「终端」中运行。只在当前用户的私有目录里建立记录。不要把日志原文贴到网上，里面可能有公司 DNS、网卡地址、代理地址和个人路径。

```zsh
umask 077
LAB="$(mktemp -d "$HOME/Downloads/mac-network.XXXXXXXX")"
printf '记录目录 %s\n' "$LAB"
{
  sw_vers
  uname -m
  xcode-select -p
  date '+%F %T %Z %z'
  readlink /etc/localtime
  defaults read -g AppleLocale
  defaults read -g AppleLanguages
  pmset -g
  networksetup -listallnetworkservices
  route -n get default
  scutil --nwi
  scutil --proxy
  scutil --dns
} > "$LAB/before.txt" 2>&1
```

后面沿用同一个终端的 `LAB` 变量。重新开窗口后用 `LAB="实际记录目录"` 恢复变量。检查 `before.txt` 有没有权限错误。命令行工具缺失时运行 `xcode-select --install`，完成系统安装后再用 `xcode-select -p` 和 `/usr/bin/python3 --version` 复核。

还要记录每个网络服务的原值。系统当前解析器可能来自 DHCP 或 VPN，单看 scutil 无法还原原先手动填了哪些地址。

```zsh
networksetup -listallnetworkservices | tail -n +2 |
while IFS= read -r svc; do
  [[ -z "$svc" || "$svc" == \** ]] && continue
  printf '\n[%s]\n' "$svc"
  for cmd in getinfo getdnsservers getwebproxy getsecurewebproxy getsocksfirewallproxy getautoproxyurl; do
    networksetup "-$cmd" "$svc"
  done
done > "$LAB/services-before.txt" 2>&1
```

## 排除两个代理抢同一条路

1. 在「应用程序」和「系统设置 → 通用 → 登录项与扩展」查找 FlClash、ClashX、Clash Party、Surge 等。装过某个客户端和它正在接管流量是两件事。
2. 如果准备迁移，先保存旧配置、分组选择、系统代理与自动启动状态。确认有本机控制权，先退出需要固定出口的应用。旧客户端中关 TUN、系统代理、开机自启，再用 Command + Q 退出。保留应用方便回退。
3. 查看实际进程与虚拟接口，避免根据一个 utun 就断定是 Clash。系统 VPN 也能创建虚拟网卡。

```zsh
ps -axo pid,comm | grep -Ei '[F]lClash|[C]lash Verge|[M]ihomo|[S]urge'
ifconfig -a | grep -E '^utun|198[.]18[.]0[.]1'
scutil --proxy | grep Enable
```

技能工作流还可以执行下面的只读体检。初次安装看到 Santa 未安装、服务未启动很正常。基础版使用 basic；full 会额外检查线路保护。脚本未开严格模式时，返回码 0 也可能伴随 FAIL。

```zsh
SK="$HOME/.codex/skills/mac-env-hardening"
"$SK/scripts/audit_env.sh" --mode full
```

## 本轮验收

至少能说清正在使用的物理网络服务、是否有双 TUN、旧 DNS 和 PAC 怎么恢复、哪个应用需要固定出口。不要把管理员密码、私钥和订阅链接写到体检清单里。没有脱离远程桌面的恢复入口时，先做第 3 篇的离线构建，暂缓改动网络。

---

[macOS 专题目录](./README.md)

下一篇 · [设置 Mac 时区、定位、系统代理与 IPv6](./02-system.md)
