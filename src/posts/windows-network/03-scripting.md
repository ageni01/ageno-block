---
title: 用 Python 和 PowerShell 构建可验证的配置
date: 2026-12-23
order: 3
category:
  - 网络配置
tag:
  - Python
  - PowerShell
  - 自动化
---

# 用 Python 和 PowerShell 构建可验证的配置

把手工编辑 YAML 变成可以重跑的构建过程。先写一个只读检查器，故意放错一条规则，再用 PowerShell 阻止错误配置进入下一步。

<!-- more -->

## 先定输入和输出

从[源码包](../../assets/windows-network/windows-env-hardening.zip)解压目录开始。Python 负责把节点、规则和模板组合成字典，PowerShell 负责准备目录、调用原生程序并判断退出状态。先用虚构数据学习，暂时不用管理员权限。

```text
front.yaml + landing.yaml + airport.txt
                 ↓
scripts/profile.py ← assets/base.json + assets/windows-677.yaml
                 ↓
base.yaml → scripts/check.py → mihomo -t → 新建本地配置
```

阅读源码时先找 `pick()`。它从 proxies 列表或单节点映射中只选一条；如果有多条同名记录则拒绝。它还检查端口类型和协议。下一步 `compile_config()` 复制落地字段，写入前置名称，并将机场以 provider 形式挂到独立分组。最后才创建新目录写文件。这样校验失败不会覆盖正在工作的版本。

## 读懂生成器中最关键的几行

下面是可独立理解的最小函数。它演示怎样避免修改原始对象，不包含完整生成器的协议校验。

```python
from copy import deepcopy

def assemble(front, landing):
    a, b = deepcopy(front), deepcopy(landing)
    a["name"] = "前置节点"
    b["name"] = "落地节点"
    b["dialer-proxy"] = a["name"]
    group = {"name": "PROXY", "type": "select",
             "proxies": [b["name"], a["name"]]}
    return {"proxies": [a, b], "proxy-groups": [group]}
```

把落地放在列表首位只影响初始选择。启用 store-selected 时客户端可能记住上一次的选项，所以还要查当前选择。节点别名、分组名称和规则尾部的策略名必须完全一致。

## 从空文件写一个规则检查器

把下面的代码保存为解压目录下的 `verify_rules.py`。检查器只输出规则数量与异常类型，不打印订阅、密码和节点。它对照整张规则表，可以抓住“总数不变但顺序错误”的问题。

```python
from pathlib import Path
import argparse
import yaml

def rules(path):
    with path.open(encoding="utf-8-sig") as f:
        return yaml.safe_load(f)["rules"]

def verify(original, actual, practice=False):
    expected = original.copy()
    if len(expected) != 677 or expected[-1] != "MATCH,PROXY":
        raise ValueError("基线被改动")
    if practice:
        expected.insert(-1, "DOMAIN-SUFFIX,example.org,机场线路")
    if actual != expected:
        raise ValueError("出现未授权的规则变化或顺序错误")
    return len(actual)

if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("candidate", type=Path)
    parser.add_argument("--practice", action="store_true")
    args = parser.parse_args()
    baseline = Path(__file__).parent / "assets" / "windows-677.yaml"
    try:
        count = verify(rules(baseline), rules(args.candidate), args.practice)
    except (OSError, ValueError, TypeError, KeyError, yaml.YAMLError) as exc:
        raise SystemExit("检查失败 " + type(exc).__name__) from None
    print("PASS", count)
```

在同一目录保存 `test_order.py`。这里故意把新增规则移到 MATCH 后方，模拟 YAML 语法正确但逻辑无效的配置。

```python
from verify_rules import Path, rules, verify

base = rules(Path("assets/windows-677.yaml"))
ok = base[:-1] + ["DOMAIN-SUFFIX,example.org,机场线路", base[-1]]
print("基线", verify(base, base))
print("单项变更", verify(base, ok, True))
bad = ok[:-2] + [ok[-1], ok[-2]]
try:
    verify(base, bad, True)
except ValueError:
    print("成功拦住错误顺序")
else:
    raise SystemExit("负向测试失败")
```

## 用 PowerShell 把构建串起来

先按[第一篇](./01-build.md)安装依赖并填好三份输入。下面用数组传递带空格的路径。外部程序失败要立刻读 `$LASTEXITCODE`，不能等下一个命令把它覆盖。

```powershell
$ErrorActionPreference = 'Stop'
$W = Join-Path $env:LOCALAPPDATA 'WinRouteLab'
$Py = Join-Path $W 'venv\Scripts\python.exe'
$Core = 'C:\Tools\Mihomo\mihomo.exe'
$D = Join-Path $W ('build-' + (Get-Date -Format 'yyyyMMdd-HHmmss'))
$Inputs = @('--front', "$W\front.yaml", '--landing', "$W\landing.yaml",
            '--provider', "$W\airport.txt")
& $Py -B .\test_order.py
if ($LASTEXITCODE) { throw '规则单测失败' }
& $Py -B .\scripts\profile.py @Inputs --out $D
if ($LASTEXITCODE) { throw '节点或输出目录检查失败' }
& $Py -B .\scripts\check.py $D
if ($LASTEXITCODE) { throw '基础配置检查失败' }
& $Py -B .\verify_rules.py "$D\base.yaml"
if ($LASTEXITCODE) { throw '规则发生变化' }
& $Core -t -d $D -f "$D\base.yaml"
if ($LASTEXITCODE) { throw '内核拒绝配置' }
Write-Output '候选配置可供人工导入'
```

若只做离线实验，可单独执行 `& $Py -B .\test_order.py` 和 `& $Py -B .\tests\test_skill.py`。内核测试可能加载订阅和 GeoIP 数据，应使用可信来源。做第二篇的新增域名练习时，把副本命名为 practice.yaml，用以下命令单独检查。

```powershell
& $Py -B .\verify_rules.py "$D\practice.yaml" --practice
if ($LASTEXITCODE) { throw '练习配置不符合预期' }
& $Core -t -d $D -f "$D\practice.yaml"
```

这一版仍由人选择是否导入。只有能看清哪一步改了什么，才适合继续自动化。不要把包含节点的整个目录加入 Git。

---

上一篇 · [一条连接怎样命中 677 条规则](./02-routing.md)

[回到专题目录](./README.md)

下一篇 · [更换机场、前置和落地的三次独立练习](./04-replace.md)
