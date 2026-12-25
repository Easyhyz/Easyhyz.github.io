"""校验 personal-site 的所有 HTML：解析、标签闭合、内部链接。"""
from __future__ import annotations

import sys
from pathlib import Path

from lxml import html as lh

ROOT = Path(__file__).resolve().parent.parent
VOID = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link",
        "meta", "param", "source", "track", "wbr"}

problems: list[str] = []
checked = 0

# 可选：只校验指定目录或 HTML 文件，例如 `python tools/validate.py textbook-lens`
cli_targets = [Path(arg).resolve() for arg in sys.argv[1:]]
if cli_targets:
    html_files: list[Path] = []
    for target in cli_targets:
        if target.is_dir():
            html_files.extend(sorted(target.rglob("*.html")))
        elif target.suffix.lower() == ".html" and target.exists():
            html_files.append(target)
else:
    html_files = sorted(ROOT.rglob("*.html"))

for f in html_files:
    checked += 1
    raw = f.read_text(encoding="utf-8")
    doc = lh.fromstring(raw)
    # 1. 标题和描述
    if doc.xpath("//title"):
        pass
    else:
        problems.append(f"{f.name}: 缺少 <title>")
    if not doc.xpath('//meta[@name="viewport"]') and f.name != "404.html":
        pass
    # 2. 内部链接
    for el in doc.xpath("//*[@href or @src]"):
        url = el.get("href") or el.get("src")
        if not url or url.startswith(("http:", "https:", "mailto:", "#", "data:")):
            continue
        clean_url = url.split("#")[0].split("?")[0]
        # 站点根相对路径（如构建产物里的 /genshin-chronicle/assets/...）按仓库根解析。
        base = ROOT if clean_url.startswith("/") else f.parent
        target = (base / clean_url.lstrip("/")).resolve()
        if not target.exists():
            problems.append(f"{f.relative_to(ROOT)}: 悬空链接 {url}")
    # 3. 图片必须带 alt 属性（装饰图可留空 alt=""）
    for img in doc.xpath("//img"):
        if img.get("alt") is None:
            problems.append(f"{f.relative_to(ROOT)}: 图片缺少 alt 属性 ({img.get('src')})")
    # 4. 非 void 标签的朴素闭合检查（用正则做逐标签栈）
    import re
    stack: list[str] = []
    for m in re.finditer(r"<(/?)([a-zA-Z][a-zA-Z0-9]*)\b[^>]*?(/?)>", raw):
        closing, tag, selfclose = m.group(1), m.group(2).lower(), m.group(3)
        if tag in VOID or selfclose or tag in {"!doctype"}:
            continue
        if closing:
            if not stack or stack[-1] != tag:
                problems.append(
                    f"{f.relative_to(ROOT)}: 标签不匹配 </{tag}>，栈顶={stack[-1] if stack else None}")
            else:
                stack.pop()
        else:
            stack.append(tag)
    if stack:
        problems.append(f"{f.relative_to(ROOT)}: 未闭合标签 {stack}")

if sys.stdout.encoding and sys.stdout.encoding.lower() not in ("utf-8", "utf8"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

print(f"检查了 {checked} 个 HTML 文件")
if problems:
    print(f"发现 {len(problems)} 个问题：")
    for p in problems:
        print("  -", p)
    sys.exit(1)
print("全部通过：HTML 可解析、链接有效、标签闭合、图片有 alt")
