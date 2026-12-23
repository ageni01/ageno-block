---
title: 更换机场、前置和落地的三次独立练习
date: 2026-12-23
order: 4
category:
  - 网络配置
tag:
  - 订阅
  - 双跳
  - 配置迁移
---

# 更换机场、前置和落地的三次独立练习

旧机场到期、前置不稳、落地换 IP 是三种不同的维护任务。每次只改一个输入，就能用旧版和新版的差异定位问题。

<!-- more -->

## 给自己留一条回去的路

在 Clash 记下当前订阅名、PROXY 选择、机场节点和应用开关。导出一份旧配置到私有目录，另存原始输入文件。如果启用了保护，先保存工作、完全退出目标程序并按[保护篇](./05-guard.md)停止监控。开着监控直接改文件会触发完整性检查。

| 要变更什么 | 只替换哪一项 | 必须保持什么 |
| --- | --- | --- |
| 机场服务商 | airport.txt | 前置、落地、两组名称、规则顺序 |
| 前置服务器 | front.yaml | 落地参数、落地拨号目标名称、机场订阅 |
| 固定出口 | landing.yaml | 前置、机场、规则；保护模式需重新核实预期出口 |

在 WinRouteLab 下新建 inputs-v2 文件夹，复制原来的三份输入，修改其中一份。用编辑器直接写入私有文件，避免令牌进入终端命令历史。

```powershell
$W = Join-Path $env:LOCALAPPDATA 'WinRouteLab'
$Py = "$W\venv\Scripts\python.exe"
$V = Join-Path $W 'inputs-v2'
New-Item -ItemType Directory -Path $V -ErrorAction Stop | Out-Null
foreach ($file in 'airport.txt','front.yaml','landing.yaml') {
    Copy-Item -LiteralPath (Join-Path $W $file) -Destination $V -ErrorAction Stop
}
```

## 实验 A，订阅换了，为什么节点还是旧的

```yaml
proxy-providers:
  airport:
    type: http
    url: "https://provider.example/sub/REDACTED"
    path: ./providers/airport.yaml
    interval: 86400
    proxy: PROXY
    header:
      User-Agent: ["clash.meta"]
proxy-groups:
  # 这里只展示机场列表项，原 PROXY 仍要保留
  - name: 机场线路
    type: select
    use: [airport]
```

替换 `inputs-v2/airport.txt`。这个地址下载的内容必须含可解析的 proxies 节点。URL 查询参数保留普通的 &，不要复制 Markdown 的反斜杠。type 为 http 表示 HTTP 类订阅，实际 URL 仍应使用 HTTPS。

`proxy: PROXY` 决定下载订阅的路径。视频请求的出口由机场分组里选中的节点决定。更新失败时，先看 PROXY 能否联网、服务商返回的是节点还是登录页，再看 provider 的最后更新时间。客户端共用数据目录时，新建本地配置也可能读到同名缓存。在候选文件里可把 path 改为 `./providers/airport-v2.yaml`，随后重新校验；不要删除旧缓存作为第一步。

## 实验 B，换前置但保持落地

在 front.yaml 中一起核对 server、port、SNI 和认证字段。前置是 Hysteria2，TCP 端口测试成功不能证明 UDP 可用。若供应商只提供跳端口配置，先确认某个固定端口可用，再在副本中去掉 ports 和 hop-interval。不要用关闭证书校验的方法解决证书错误。

先临时选择前置节点测试一条无敏感信息的请求，再选回落地。前置能通、落地不通时，应检查前置到落地的可达性、SS 密码与加密方法。落地应继续写 `dialer-proxy: 前置节点`。只有供应商保证出口固定时，才把新旧公网 IP 一致当作通过条件。

## 实验 C，替换落地

保留 front.yaml。替换 landing.yaml 的服务器、端口、密码和 cipher，保持 type 为 ss。通过可信管理面板或服务商确认预期公网出口。落地服务器的接入 IP 和公网出口可能不同，不能看到一次陌生出口就把它加入可信绑定。保护配置必须用新的一组文件重新生成。

## 每次实验都执行的构建与回退

```powershell
$Core = 'C:\Tools\Mihomo\mihomo.exe'
$D2 = Join-Path $W ('candidate-' + (Get-Date -Format 'yyyyMMdd-HHmmss'))
$Inputs2 = @('--front', "$V\front.yaml", '--landing', "$V\landing.yaml",
             '--provider', "$V\airport.txt")
& $Py -B .\scripts\profile.py @Inputs2 --out $D2
if ($LASTEXITCODE) { throw '新输入解析失败' }
& $Py -B .\scripts\check.py $D2
if ($LASTEXITCODE) { throw '模板或绑定不匹配' }
& $Core -t -d $D2 -f "$D2\base.yaml"
if ($LASTEXITCODE) { throw '停止切换' }
```

1. 保留旧订阅，将新配置导入为“候选 B”。使用 Clash 的规则模式。检查 provider 节点列表和当前选择。
2. 分别新建默认出口、白名单和六个平台请求。显示节点名不代表可用，必须观察 HTTPS 结果及连接详情。
3. 若失败，切回旧配置、旧分组和旧选择，关闭练习产生的连接并重新发起。确认恢复后再排查新输入。不要把新旧密码贴进公开 diff。
4. 若成功，更新私有记录，注明下一次维护的输入目录。基础配置和保护配置必须来自同一版输入。

### 一次实际的替换记录

一次 Mac 端换机场时，新订阅解析出 46 个节点。首个香港节点在实际 TUN 中六项仅一项返回 200，换到日本节点后六项均返回 200。再看连接页，六个平台都命中机场线路，普通 IP 查询仍命中 PROXY。这个例子说明“订阅成功、节点可用、规则正确”是三项独立检查。不要把当时的节点顺序当成 Windows 上的可用性保证。

参考 [Mihomo 代理集合](https://wiki.metacubex.one/config/proxy-providers/)。

---

上一篇 · [用 Python 和 PowerShell 构建可验证的配置](./03-scripting.md)

[回到专题目录](./README.md)

下一篇 · [用独立 Mihomo 和 Windows 防火墙保护指定应用](./05-guard.md)
