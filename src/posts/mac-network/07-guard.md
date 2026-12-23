---
title: 安装 Santa，绑定 RouteGuard 固定双跳
date: 2026-12-23
order: 7
category:
  - 网络配置
tag:
  - Santa
  - RouteGuard
  - PF
---

# 安装 Santa，绑定 RouteGuard 固定双跳

设置了双跳，为什么还需要线路保护？想象正在下载文件时主代理退出，系统恢复普通网络。本篇拆开来看谁负责转发、谁控制网络、谁决定应用能否启动。

<!-- more -->

## 先判断自己需不需要

普通双跳只要主内核工作、PROXY 选中落地就能使用。RouteGuard 是额外的固定出口保护。若只需要日常分流，可以跳过本篇，进入[基础验收](./08-recovery.md)。如果某个程序一旦换出口就应停止联网，再考虑部署保护。

这里使用的是**线路保护**。它识别应用进程、关联程序和部分域名，并没有给每个 CPU 线程分配独立公网地址。

| 组件 | 实际作用 | 限制 |
| --- | --- | --- |
| 主 Mihomo | TUN 接管，按优先规则把目标交给本机网关 | 进程识别、匹配顺序和规则完整性都很重要 |
| 独立 Mihomo | 保留另一份前置、落地和拨号关系 | 两个核心仍可能依赖同一台物理服务器 |
| PF | 通过 macOS 数据包过滤规则限制物理接口出站 | 可能影响整台机器，部分系统、局域网和 DHCP 流量有例外 |
| Santa | 根据实际执行策略控制程序启动 | 不负责代理；已运行程序的停止由保护后台另行协调 |
| 后台服务 | 检查出口、线路、配置和网络变化，异常时执行限制 | 自检有覆盖边界，不代表所有路径永远不会失败 |

## 1. 安装前判断来源和权限

案例为 Apple Silicon 和 macOS 14 以上。先装 Chrome，保留作浏览器探测工具；准备好确实要保护的应用。日常系统有组织管理或已安装其他端点控制工具时，先向管理员确认兼容性。

- [Chrome 官方下载](https://www.google.com/chrome/)：安装到“应用程序”，完成上篇的浏览器核对。
- [Santa 官方发行包](https://github.com/northpolesec/santa/releases)：核对包的来源、开发者签名与公证状态。
- [RouteGuard 项目](https://github.com/CharloChan/RouteGuard)：核对对应版本的源码、发布说明、摘要与签名。选择独立分发版，不能把依赖原开发目录的 App 拷到另一台机器。

原技能在此阶段提供 `download_deps.sh post-proxy` 批量入口。涉及高权限组件，本文按单个安装包逐一核验。以下示例把文件名换成本机对应版本。有任何一步无法确认时先停下。

```zsh
PKG="$HOME/Downloads/santa-2026.11.pkg"
DMG="$HOME/Downloads/RouteGuard-1.0.2-arm64.dmg"
shasum -a 256 "$PKG" "$DMG"
pkgutil --check-signature "$PKG"
hdiutil verify "$DMG"
spctl --status
```

发布方提供的 SHA-256 与下载文件一致可以检查内容差异。hdiutil verify 只检查镜像完整性。双击挂载可信镜像后，在 Finder 中将 App 拖到终端取得实际路径，打开程序前检查。下面以已拷贝到应用程序目录为例。

```zsh
RG="/Applications/线路保护.app"
codesign --verify --deep --strict "$RG"
codesign -dv --verbose=4 "$RG" 2>&1 | grep -E 'Authority|Signature|TeamIdentifier'
spctl --assess --type execute -vv "$RG"
test ! -e "$RG/Contents/Resources/tools/source-root" && echo "未见开发目录标记"
```

::: warning 必须看懂签名输出
案例所用 RouteGuard 1.0.2 显示 Signature=adhoc，TeamIdentifier 未设置。当时系统评估已关闭，显示 accepted 同时伴有 override=security disabled。这个结果不能证明开发者身份可信。工具会请求管理员常驻服务并修改 PF 和应用启动策略。不能独立确认来源和风险时，先停在基础版。不要关闭 Gatekeeper 或批量移除隔离标记来解决报错。
:::

## 2. 安装 Santa 并确认两处独立授权

确认可信后双击 pkg 使用系统安装器。也可以在核对文件路径、签名和目标磁盘后选择下列命令，二选一。密码只在本机输入。

```zsh
sudo /usr/sbin/installer -pkg "$PKG" -target /
```

安装器报路径无效时，先检查 `test -r "$PKG"`、文件名、下载是否完成及终端对下载目录的权限。不要把安装器报错理解成已安装。

1. 打开“系统设置 → 通用 → 登录项与扩展 → 端点安全扩展”，允许 Santa。部分 macOS 版本在“隐私与安全性”下显示系统扩展批准提示。
2. 打开“隐私与安全性 → 完全磁盘访问权限”，确认 Santa 已授权。只授权需要的组件，不要给整个终端额外权限。
3. 等守护进程加载后复查。若 macOS 提示需要重启，保存工作后按系统提示处理。

```zsh
systemextensionsctl list | grep -i santa
/Applications/Santa.app/Contents/MacOS/santactl status --json
```

第一条应看到 activated enabled。第二条应得到含 daemon 的有效响应。曾遇到扩展已经启用，但 santactl 仍无法通信，补齐完全磁盘访问权限后恢复。通信失败也可能是服务尚未启动，可对照 [Santa 官方排障文档](https://northpole.dev/deployment/troubleshooting/) 和[应用执行授权说明](https://northpole.dev/features/binary-authorization/)。

## 3. 准备线路保护后台

在已经核验过来源的 App 中打开“环境准备”。先确认 Xcode 命令行工具、Clash Verge 的 TUN 与服务模式、Santa 系统扩展、Santa 完全磁盘访问、Chrome 五项。代理一栏要核对来源，旧客户端的 TUN 不计作目标配置。

```zsh
/usr/bin/python3 "/Applications/线路保护.app/Contents/Resources/tools/preflight.py" --json
```

本例首次返回 ready=false，但五项都已通过，只有 daemon=false。点“安装后台保护服务”，确认系统授权，再检查第六项。六项通过是环境就绪，还没有启用固定出口。若不使用空闲自动退出等额外功能，无需为了通过基础检查授予输入监控。

## 4. 绑定并只保存，不启动

在“前置节点 → 更换前置”中选本地配置的 Hysteria2，点“设为前置”。在“落地节点 → 更换落地”中选 SS，点“设为落地”。

点击“检查配置”。拿实际公网 IPv4 与事先核验的出口对照，不能只看国家和城市。点“确认并保存配置”。此时应看到 PAUSED 或待命。需要暂时只保存线路的用户到这里即可。

```text
普通连接 → 主内核 → PROXY → 前置 → 落地
受保护连接 → 主内核优先规则 → GUARD_FIXED_V4 本机 SOCKS5
           → 独立内核 → GUARD_FRONT → GUARD_EXIT → 目标站点
```

独立内核内部给 GUARD_EXIT 设置 dialer-proxy 为 GUARD_FRONT。两个远程节点加一个本地网关，仍然是两跳。普通分组手动切到前置时，受保护通道在健康状态下仍按保存的绑定工作。若软件检测到与保护冲突的变化，也可能进入异常处理。

## 5. 添加目标并启用

保存目标应用的工作并完全退出。点击“受保护应用或 CLI”，选择 Claude.app，确认路径和身份，保存目标列表。Chrome 用作探测，不勾选。需要保护 CLI 时单独核对实际二进制和支持情况，不能由桌面端勾选推断 CLI 也已覆盖。

点击“检查并启用”。等待后台确认防火墙、主内核、独立核心、路由、出口、启动策略、浏览器等项目。只有显示 GUARDED、预期目标正确且无失败项时才打开目标。仅在本例的 Claude 单目标快照中，四条新增优先规则可概括为：

```text
Claude 包内匹配的进程 + UDP   → REJECT
Claude 包内匹配的进程         → GUARD_FIXED_V4
claude.ai 及其子域 + UDP     → REJECT
claude.ai 及其子域           → GUARD_FIXED_V4
其余连接                     → 原来的 677 条规则
```

因此浏览器访问 claude.ai 也可能命中固定网关。其他域名、应用和 CLI 需要看实际连接，不能推断全部获保护。

## 6. 日常顺序

开始使用前先确认 TUN、双跳和保护状态，结束时先退出目标再暂停。更换节点、调整规则、升级被保护应用时，先暂停再操作，核验身份与新出口，再恢复保护。暂停后，普通 PROXY 仍可以走双跳，异常断网拦截不应再被视为有效。

---

[macOS 专题目录](./README.md)

上一篇 · [逐项检测和处理 DNS、IPv6 与 WebRTC](./06-leaks.md)

下一篇 · [验收、换网、故障排查与离线恢复](./08-recovery.md)
