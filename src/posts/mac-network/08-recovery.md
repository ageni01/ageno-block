---
title: 验收、换网、故障排查与离线恢复
date: 2026-12-23
order: 8
category:
  - 网络配置
tag:
  - 故障恢复
  - 验收
  - Shell
---

# 验收、换网、故障排查与离线恢复

网页能打开，只能证明那次访问成功。把普通分流、固定通道、浏览器隐私和故障恢复分开验收，才能知道下一次换网或升级后该从哪里查。

<!-- more -->

## 正在断网？先看这里

1. 在 Mac 本机操作，先保存故障时间、最近失败项和当前网络。保存工作并退出受保护的应用。若不希望恢复时出现直连，先断开物理网络。不要在仅剩的一条远程桌面连接上直接停服务。
2. 基础模式下，在 Clash 里选回已知可用的本地配置，核对分组与 TUN。如果准备退出代理，先核对系统代理和 PAC 是否仍指向本地已关闭的端口，再按备份恢复原设置。
3. 若因 RouteGuard 异常锁住网络，优先使用“线路保护 → 偏好设置 → 通用 → 维护与恢复 → 紧急恢复网络”。不同版本的文字可能变化。
4. 只有应用打不开、确认本机脚本来源可信且接受解除保护时，再使用下方离线入口。它会请求管理员授权。

```zsh
"/Applications/线路保护.app/Contents/Resources/tools/emergency_recover.command"
```

案例版本的脚本说明会停止保护后台、恢复原 Clash 磁盘配置并清理它自己的 PF 与 Santa 启动锁。这不是普通重连操作。无需重置整机 PF 或删系统扩展数据库。要彻底卸载时，另外查阅对应版本的卸载说明，紧急恢复和卸载是不同操作。

恢复后按“物理网卡 → DNS → 唯一 TUN → 普通双跳 → 机场 → 固定出口”逐项验收。保护没有恢复前不要打开目标应用。

## 先判定当前应该通过哪些检查

| 当前目标 | 必查 | 不该误判 |
| --- | --- | --- |
| 只用双跳和分流 | TUN、规则模式、PROXY 选项、实际出口、浏览器测试 | 未安装 Santa 不影响普通分流 |
| 只保存固定线路 | 上述项目与后台可响应、PAUSED、已绑定出口 | 未启动保护时没有“保护中”保证 |
| 完整保护 | 目标列表、GUARDED、出口、后台检查、实际连接链 | ready=true 只是环境准备完成 |

## 只读查询保护状态

以下脚本只向本机 Unix 套接字发送 status，不输出口令、预期公网 IP 或完整进程路径。无响应时先核对服务是否已安装、当前用户和终端权限，不要为了读到状态而将套接字设成所有人可写。

```zsh
/usr/bin/python3 - <<'PY'
import json, socket
with socket.socket(socket.AF_UNIX) as s:
    s.settimeout(3)
    s.connect('/var/run/local.routeguard/control.sock')
    s.sendall(b'{"action":"status"}\n')
    state = json.loads(s.makefile().readline())
items = state.get('checks') or []
print('状态', state.get('phase'))
print('目标', [a.get('name') for a in state.get('protectedApps') or []])
print('已保存预期出口', bool(state.get('expectedIP')))
print('通过数', sum(c.get('status') == 'passed' for c in items), '/', len(items))
print('其余项目', [(c.get('id'), c.get('status')) for c in items
                   if c.get('status') != 'passed'])
PY
```

一次实际快照中，只有 Claude，GUARDED，25 项 passed。另一次暂停后，仍保存同一目标，25 项变成 inactive。两种状态不矛盾，不能把保存目标和保护已开启混为一谈。检查数会随版本变化。本文没有通过强杀系统服务或物理拔网模拟所有故障。

## 技能的严格验收

需要本机已安装并信任 mac-env-hardening。先查看脚本，确认愿意将请求发送给出口检测服务。按照实际选择修改时区参数。basic 与 full 二选一。

```zsh
SK="$HOME/.codex/skills/mac-env-hardening"
MODE=basic
ZONE=America/Los_Angeles
"$SK/scripts/audit_env.sh" --mode "$MODE" --strict --expected-tz "$ZONE" --check-ip
rc=$?
printf '退出码 %s\n' "$rc"
```

完整保护时设置 `MODE=full`。技能要求退出码 0 且 FAIL=0。原脚本还检查定位、时区和语言等个人偏好。主动保留原时区或定位时，需区分“没有按模板设置”和“网络故障”，不要擅自把未通过改成通过。留有 FlClash 或系统 DNS 列表出现国内解析器时，逐项说明 WARN。若执行环境限制 networksetup、scutil、santactl 或套接字访问，应标为未验证。

## 通过新连接验收分流

打开 Clash 的连接页面，逐条访问，按域名过滤。外部网站会获得该请求的出口信息。测试前结束旧请求；同一个浏览器内的不同标签可能共用连接。

| 访问对象 | 预期路径 | 最容易漏的检查 |
| --- | --- | --- |
| 普通浏览器访问 IP 查询站 | MATCH → PROXY → 落地 | 只代表普通请求，不能代替独立通道探测 |
| 普通浏览器访问 www.apple.com | 默认白名单 DIRECT | 关闭 Apple 直连模板时预期不同 |
| telegram.org、discord.com、x.com | 机场线路 | 应用可能还使用直连 IP 或 UDP |
| www.youtube.com、www.facebook.com、www.instagram.com | 机场线路 | 再看视频、图片、登录域名 |
| Claude 桌面端 | 仅在已启用且目标命中时经 GUARD_FIXED_V4 | 同时核对后台预期出口 |
| 浏览器网络检测 | DNS、IPv6、WebRTC 各自符合第 6 篇选定的目标 | 不用单个网站的分数评价整机 |

## 依据症状选择下一步

| 现象 | 证据 | 下一步 |
| --- | --- | --- |
| 有 utun 却打不开网页 | 看服务套接字、主进程与新连接 | 排除其他 VPN、双 TUN、旧系统代理和本机端口冲突 |
| 系统代理几秒后重新开启 | 比较 scutil 与 Verge 的系统代理守护 | 在写回源关闭，再查一次，避免反复写系统设置 |
| Wi-Fi DNS 清空又出现 | 对照系统解析器和实际 dig 返回 | 按第 6 篇区分手工 DNS、网络下发与 TUN 劫持 |
| 前置可用，落地失败 | 观察单跳与双跳差异 | 只核 SS 参数、前置到落地路径和 dialer-proxy |
| 机场列表为空或仍是旧节点 | 看 provider 更新时间、PROXY 和缓存文件 | 恢复下载线路，确认订阅返回节点，再用不同缓存路径测试 |
| 网页能看，语音失败 | 查 UDP 拒绝记录 | 评估应用能否回退，不能为了通话删除全局限制 |
| 自检卡在 Santa | 核对系统扩展与 santactl 输出 | 分别检查扩展、完全磁盘访问和后台；升级后复查签名 |
| 刚唤醒或换成 USB 热点后异常 | 看新接口、DNS、IPv6、最近故障 | 网络稳定后先复检，必要时暂停、重新绑定接口和出口 |
| 更新应用后被拦截 | 对照目标签名、路径和实际 Helper | 保存工作，暂停并重新核验应用，避免全局关闭 Santa |
| 固定出口变化 | 区分普通查询、独立出口和预期地址 | 停用敏感会话，先向服务商核实，不能自动信任陌生地址 |

## 怎样记录一次有效排查

```text
条件      规则模式，PROXY 选落地，机场选 A
现象      视频页面打开，播放转圈
证据      主站和视频 CDN 均命中机场，只有视频请求超时
唯一改动  保持规则、DNS、前置与落地不变，机场切到 B
复测      记录同一视频新连接的策略与加载结果
回退      选回 A，确认原始现象能否复现
```

这是一份练习记录。每次只换一个条件。提交问题时保留版本、时间、错误类型与脱敏规则，删除订阅链接、节点口令、UUID、Cookie、控制器密钥及真实地址。

---

[macOS 专题目录](./README.md)

上一篇 · [安装 Santa，绑定 RouteGuard 固定双跳](./07-guard.md)
