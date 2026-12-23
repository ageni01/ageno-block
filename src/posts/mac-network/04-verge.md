---
title: Clash Verge Rev 导入、TUN 接管与换线
date: 2026-12-23
order: 4
category:
  - 网络配置
tag:
  - Clash Verge
  - TUN
  - 订阅
---

# Clash Verge Rev 导入、TUN 接管与换线

把配置导入 Clash Verge Rev 后，怎样知道现在运行的是它？从服务模式、系统代理和 TUN 三个开关开始，最后用同一组请求验收每一次换线。

<!-- more -->

## 1. 下载、校验和备份

从 [Clash Verge Rev 发布页](https://github.com/clash-verge-rev/clash-verge-rev/releases)选择对应芯片的 macOS 版本。核对来源、发布摘要与签名，把应用放到“应用程序”。若已有可用版本，先检查，没必要为教程强制重装。使用技能时对应的安装入口是 `"$SK/scripts/download_deps.sh" clash`，执行第三方安装脚本前应审阅来源和安装动作。

```zsh
APP="/Applications/Clash Verge.app"
codesign --verify --deep --strict "$APP"
spctl --assess --type execute -vv "$APP"
CORE="$APP/Contents/MacOS/verge-mihomo"
"$CORE" -v
```

示例以 2.6.0 的目录为准。校验失败先停止，别关闭 Gatekeeper。备份原本地配置、当前策略组选项和旧代理的登录项设置。已有 RouteGuard 的机器先退出保护目标并确认暂停，再切换主配置。

沿用上一章的 D 和 candidate.yaml。内核检测可能读取机场订阅或下载 GeoIP 文件，应当只使用可信 URL。

```zsh
"$CORE" -t -d "$D" -f "$D/candidate.yaml"
```

若缺少 Country.mmdb，检查官方内核的数据文件；已经有可信副本时，可将其复制到候选目录再测。用原技能版本时将文件名换为 single-group.yaml。只有退出码 0 才继续。

## 2. 在界面逐项设置

| 操作位置 | 建议值 | 为什么 |
| --- | --- | --- |
| 订阅 → 新建 → 类型 | 本地 | 选择 candidate.yaml，命名“Mac 双跳 A”，保存后点击卡片激活 |
| 设置 → 服务模式 | 安装并启用 | 需要本机授权；出现“卸载服务”时不要误点 |
| 设置 → 虚拟网卡模式 | 开 | 让系统路由进入 TUN |
| 设置 → 系统代理 | 关 | 避免 PAC、HTTP 代理与 TUN 同时干预 |
| Clash 设置 → DNS 覆写 | 关 | 使用配置中的 DNS 块，切换订阅后再核对 |
| IPv6、局域网连接 | 关 | 与本案例的协议和监听范围一致 |
| 代理 → 规则 | PROXY 选落地节点 | 保留链式拨号。机场组另选通过测试的线路 |
| 开机自启、静默启动 | 按需开 | 不要同时启用旧客户端的登录启动 |
| 切换节点断开旧连接 | 本例开 | 防止用旧会话判断新线路，切换会影响下载和通话 |

## 3. 验证三份状态

**配置文件**决定你想加载什么，**运行配置**包含客户端覆写，**实际连接**告诉你内核怎样处理请求。三者不一定一致。

```zsh
C="$HOME/Library/Application Support/io.github.clash-verge-rev.clash-verge-rev"
grep '^current:' "$C/profiles.yaml"
grep -E '^enable_(tun_mode|system_proxy|dns_settings):' "$C/verge.yaml"
grep -E '^(mode|ipv6|allow-lan|find-process-mode):' "$C/clash-verge.yaml"
test -S "/var/run/clash-verge-service/users/$(id -u)/verge-mihomo.sock" && echo "服务接口存在"
ifconfig -a | awk '/^utun[0-9]+:/ {dev=$1} /inet 198[.]18[.]0[.]1 / {print dev,$2}'
scutil --proxy | grep Enable
```

案例期望 TUN 开、系统代理与 DNS 覆写关、rule、ipv6 false、allow-lan false、find-process-mode always。不同版本的套接字路径、虚拟地址和 utun 编号可能变化。只看到 198.18.0.1 不能证明是哪一个客户端创建了它。不要手工覆盖 clash-verge.yaml，重新激活时可能被重建。

在连接页输入目标域名过滤。保持规则模式，另开终端发起请求，检查匹配规则、进程和代理链。外部检测站会收到此次出口地址。

```zsh
curl -q --noproxy '*' -fsS --max-time 12 https://ipinfo.io/json
```

`--noproxy` 排除 curl 的显式代理，TUN 仍可接管。先确认 Match → PROXY → 落地节点，确认出口地址符合预期。再检查 YouTube 主域和视频 CDN 是否走机场。对原始文件进行清理前，从 Clash 打开本地配置，确认已保存副本，保留一份受限备份。副本、订阅缓存、日志与剪贴板都可能含令牌。

## 4. 做三次互相独立的换线练习

把第一篇与第三篇保留的输入放在自己的受限目录。下面复制到全新的目录，只在副本上动手。

```zsh
umask 077
NEXT="$(mktemp -d "$HOME/Downloads/route-next.XXXXXXXX")"
cp "$D/front.json" "$D/landing.json" "$D/airport.txt" "$NEXT/"
open "$NEXT"
```

| 练习 | 只改哪一份 | 新建连接后核对 |
| --- | --- | --- |
| 换机场 | airport.txt 内一条 HTTPS 地址 | 节点列表与最近更新时间、六个平台、原 PROXY 出口 |
| 换前置 | front.json 的地址、端口、SNI 与认证材料 | 普通双跳能否访问原落地；先测单跳会向检测方显示前置出口 |
| 换落地 | landing.json 的地址、密码、端口与 cipher | 向服务商确认新出口，再重新绑定 RouteGuard |

在脚本所在目录执行：

```zsh
/usr/bin/python3 -B build.py "$NEXT" "$NEXT/candidate.yaml" &&
  "$CORE" -t -d "$NEXT" -f "$NEXT/candidate.yaml"
```

用新名字“Mac 双跳 B”导入，保留 A。如果多个本地配置复用相同 provider 缓存，给 B 配置中的 `./providers/airport.yaml` 换成一个新的相对文件名再检查。不要直接编辑下载缓存。失败时选回 A，恢复原分组选项，重新发起请求。曾有一次订阅能解析 46 个节点，第一条只有一个网站返回成功，换到另一条后六项才全部成功。订阅下载、节点可达和分流正确是三个独立结论。

::: warning 保护开启时
切换前先保存工作、退出目标、在“线路保护”点击暂停并确认 PAUSED。重新生成时，别把运行时保护规则写回原配置。前置或落地发生变化后，独立通道也需重新检查，不能只测主内核。
:::

---

[macOS 专题目录](./README.md)

上一篇 · [用脚本把 Hysteria2 前置和 Shadowsocks 落地串起来](./03-chain.md)

下一篇 · [在 Mac 上写应用白名单与机场分流规则](./05-rules.md)
