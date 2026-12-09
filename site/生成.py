"""从仓库里的 目录.md 和各章文件生成离线网页 site/index.html。仅使用 Python 标准库。

用法：在仓库根目录运行  python site/生成.py
"""
import hashlib
import html
import json
import posixpath
import re
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import quote, unquote, urlsplit

OUT = Path(__file__).resolve().parent
ROOT = OUT.parent
FOLDERS = {"01": "01-product-methods", "02": "02-data", "03": "03-llm-principles",
           "04": "04-agent-development", "05": "05-ai-product-methods",
           "06": "06-industry-frontier", "07": "07-ai-engineering-practice"}
ESC = html.escape
POINT = re.compile(r"^(\d{2}(?:\.\d+)+)(?![\d.])")
HEADING = re.compile(r"^(#{1,6})\s+(.+)$")
QUESTION = re.compile(r"^\*\*Q\s*\d+.*?[：:].*?\*\*")
FENCE = re.compile(r"^\s*(`{3,}|~{3,})(.*)$")
ITEM = re.compile(r"^( *)([-+*]|\d+[.)])\s+(.*)$")
RULE = re.compile(r"^\s*(?:-{3,}|\*{3,}|_{3,})\s*$")
INLINE = re.compile(
    r"(?P<code>(`+)(?!`)(.+?)\2(?!`))"
    r"|(?P<link>\[([^\]\n]+)\]\(([^()\n]*(?:\([^()\n]*\)[^()\n]*)*)\))"
    r"|(?P<bold>\*\*(.+?)\*\*|__(.+?)__)"
    r"|(?P<em>\*(?![\s*])([^*]+?)(?<!\s)\*|(?<!\w)_(?![\s_])([^_]+?)(?<!\s)_(?!\w))"
)


class TextReader(HTMLParser):
    def __init__(self):
        super().__init__()
        self.parts = []

    def handle_data(self, data):
        self.parts.append(data)


def plain(markup):
    parser = TextReader()
    parser.feed(markup)
    return "".join(parser.parts)


def cells(line):
    return [s.strip().replace(r"\|", "|") for s in
            re.split(r"(?<!\\)\|", line.strip().strip("|"))]


def is_table(lines, i):
    return (i + 1 < len(lines) and "|" in lines[i] and "|" in lines[i+1]
            and all(re.fullmatch(r":?-{2,}:?", c) for c in cells(lines[i+1])))


def read_points(source):
    points = []
    lines = source.splitlines()
    for i, line in enumerate(lines):
        if not is_table(lines, i):
            continue
        headers = cells(line)
        if not {"知识点", "能力域", "一句话", "所在章"} <= set(headers):
            continue
        for row in lines[i+2:]:
            if not row.strip().startswith("|"):
                break
            fields = dict(zip(headers, cells(row)))
            label = fields["知识点"]
            match = POINT.match(label)
            if not match:
                raise ValueError(f"知识点缺少编号：{label}")
            points.append(dict(id=match[1], name=label[match.end():].strip(),
                               domain=fields["能力域"], brief=fields.get("一句话", "")))
    if not points or len({p["id"] for p in points}) != len(points):
        raise ValueError("请核对 目录.md 的表头和知识点编号")
    return points


class Markdown:
    def __init__(self, routes):
        self.routes = routes
        self.base = ""          # 当前文档所在文件夹，用来解析相对链接

    def href(self, dest):
        url = urlsplit(unquote(dest))
        if url.scheme:
            return dest if url.scheme.lower() in ("https", "http", "mailto") else "#"
        name = posixpath.normpath(posixpath.join(self.base, url.path))
        if name in ("README.md", "目录.md"):
            return "#home"
        if name in self.routes:
            target = self.routes[name]
            if url.fragment:
                target += "/" + quote(url.fragment, safe="")
            return target
        if url.path:
            return "#source/" + quote(name, safe="")
        return "#" + quote(url.fragment, safe="")

    def inline(self, source):
        def token(m):
            if m["code"]:
                return "<code>" + ESC(m[3]) + "</code>"
            if m["link"]:
                url = self.href(m[6])
                attrs = ' target="_blank" rel="noopener noreferrer"' if url.startswith(("http:", "https:")) else ""
                return f'<a href="{ESC(url)}"{attrs}>{self.inline(m[5])}</a>'
            if m["bold"]:
                return "<strong>" + self.inline(m[8] or m[9]) + "</strong>"
            return "<em>" + self.inline(m[11] or m[12]) + "</em>"
        parts = []
        start = 0
        for m in INLINE.finditer(source):
            parts.extend([ESC(source[start:m.start()]), token(m)])
            start = m.end()
        return "".join(parts) + ESC(source[start:])

    def blocks(self, lines):
        i = 0
        while i < len(lines):
            line = lines[i]
            i += 1
            if not line.strip():
                continue
            fence = FENCE.match(line)
            if fence:
                start = i
                close = re.compile(r"^\s*" + fence[1][0] + "{" + str(len(fence[1])) + r",}\s*$")
                while i < len(lines) and not close.match(lines[i]):
                    i += 1
                yield "block", "<pre><code>" + ESC("\n".join(lines[start:i])) + "</code></pre>"
                i += 1
            elif HEADING.match(line):
                level, title = HEADING.match(line).groups()
                yield "heading", (len(level), self.inline(title))
            elif QUESTION.match(line):
                yield "question", self.inline(line)
            elif RULE.match(line):
                yield "rule", "<hr>"
            elif is_table(lines, i-1):
                def row(text, tag):
                    return "<tr>" + "".join(f"<{tag}>{self.inline(c)}</{tag}>" for c in cells(text)) + "</tr>"
                rows = [row(line, "th"), "</thead><tbody>"]
                i += 1
                while i < len(lines) and lines[i].strip().startswith("|"):
                    rows.append(row(lines[i], "td"))
                    i += 1
                yield "block", '<div class="tw"><table><thead>' + "".join(rows) + "</tbody></table></div>"
            elif line.lstrip().startswith(">"):
                group = [line]
                while i < len(lines) and lines[i].lstrip().startswith(">"):
                    group.append(lines[i])
                    i += 1
                inside = [re.sub(r"^\s*> ?", "", s) for s in group]
                yield "block", "<blockquote>" + self.fragment(inside) + "</blockquote>"
            elif ITEM.match(line):
                markup, i = self.list_block(lines, i-1)
                yield "block", markup
            else:
                group = [line]
                while i < len(lines):
                    s = lines[i]
                    if (not s.strip() or HEADING.match(s) or QUESTION.match(s) or RULE.match(s)
                            or FENCE.match(s) or ITEM.match(s) or s.lstrip().startswith(">") or is_table(lines, i)):
                        break
                    group.append(s)
                    i += 1
                yield "block", "<p>" + "<br>\n".join(self.inline(s) for s in group) + "</p>"

    def list_block(self, lines, i):
        indent, mark, _ = ITEM.match(lines[i]).groups()
        ordered = mark[0].isdigit()
        tag = "ol" if ordered else "ul"
        rows = []
        while i < len(lines):
            match = ITEM.match(lines[i])
            if not match or match[1] != indent or match[2][0].isdigit() != ordered:
                break
            first = match[3]
            attr = f' value="{int(match[2][:-1])}"' if ordered else ""
            inner = []
            i += 1
            while i < len(lines):
                s = lines[i]
                if not s.strip():
                    j = i + 1
                    while j < len(lines) and not lines[j].strip():
                        j += 1
                    if j == len(lines) or len(lines[j])-len(lines[j].lstrip()) <= len(indent):
                        break
                elif len(s) - len(s.lstrip()) <= len(indent):
                    break
                inner.append(s[len(indent)+1:])
                i += 1
            rows.append(f"<li{attr}>" + self.inline(first) + self.fragment(inner) + "</li>")
        return f"<{tag}>" + "".join(rows) + f"</{tag}>", i

    def fragment(self, lines):
        result = []
        for kind, data in self.blocks(lines):
            if kind == "heading":
                level, title = data
                result.append(f"<h{level}>{title}</h{level}>")
            else:
                result.append(data)
        return "".join(result)

    def document(self, source, quiz=False):
        """折叠只加外壳，不删不改原文：
        meta：一级标题后、第一个二级标题前的版本和过程说明，默认收起；
        qa：面试题的答案；selftest：面试题页的“自测”小节。"""
        markup, toc, search = [], [], []
        point = question = section = ""
        opened = []          # 已打开的折叠，按打开顺序
        seen_h1 = seen_h2 = False
        anchors = {}

        def close(*kinds):
            while opened and opened[-1] in kinds:
                opened.pop()
                markup.append("</details>")

        for n, (kind, data) in enumerate(self.blocks(source.expandtabs(4).splitlines())):
            anchor = "b" + str(n)
            if kind in ("heading", "question"):
                close("qa")
            if kind == "heading":
                close("selftest")
                close("qa", "selftest", "meta")   # 版本说明只收到一级标题后的第一个标题为止
            if (seen_h1 and not seen_h2 and "meta" not in opened and kind != "heading"):
                markup.append('<details class="meta"><summary class="ui">版本说明</summary>')
                opened.append("meta")
            if kind == "heading":
                level, title = data
                seen_h1 = seen_h1 or level == 1
                seen_h2 = seen_h2 or level >= 2
                section = plain(title)
                m = POINT.match(section)
                if m:
                    point = m[1]
                    anchors.setdefault(point, anchor)
                elif level <= 2:
                    point = ""
                question = ""
                toc.append([level, section, anchor])
                if quiz and level >= 3 and section.startswith("自测"):
                    block = f'<details class="selftest" id="{anchor}"><summary>{title}</summary>'
                    opened.append("selftest")
                else:
                    block = f'<h{level} id="{anchor}">{title}</h{level}>'
            elif kind == "question" and quiz:
                question = plain(data)
                markup.append(f'<details class="qa" id="{anchor}"><summary>{data}</summary>')
                opened.append("qa")
                search.append([anchor, question, section, point, question])
                continue
            else:
                if kind == "question":
                    data = "<p>" + data + "</p>"
                block = data.replace(">", f' id="{anchor}">', 1)
            markup.append(block)
            if kind != "rule":
                search.append([anchor, plain(block), section, point, question])
        close("qa", "selftest", "meta")
        return dict(html="\n".join(markup), toc=toc, anchors=anchors, search=search)


def build():
    points = read_points((ROOT / "目录.md").read_text(encoding="utf-8-sig"))
    chapters, routes = {}, {}
    for key, folder in FOLDERS.items():
        d = ROOT / folder
        body, = sorted(p for p in d.glob(f"{key}_*.md") if p.name != key+"_面试题.md")
        questions = d / (key + "_面试题.md")
        mapfile = d / (key + "_知识地图.html")
        for file, tab in [(body, "body"), (questions, "quiz"), (mapfile, "map")]:
            routes[folder + "/" + file.name] = f"#{key}/{tab}"
        chapters[key] = dict(id=key, name=next(p["domain"] for p in points if p["id"].startswith(key+".")),
                             points=[p for p in points if p["id"].startswith(key+".")],
                             bodyfile=body.name, quizfile=questions.name, mapfile=mapfile.name)
    md = Markdown(routes)
    intros = read_intros(OUT / "章节简介.md")
    for key, ch in chapters.items():
        d = ROOT / FOLDERS[key]
        md.base = FOLDERS[key]
        for tab in ("body", "quiz"):
            file = d / ch[tab+"file"]
            source = file.read_text(encoding="utf-8-sig") if file.exists() else "暂无"
            ch[tab] = md.document(source, quiz=tab=="quiz")
            if tab == "body":
                ch["about"] = (intros.get(key) or chapter_about(md, source)
                               or map_lede(d / ch["mapfile"]))
        for p in ch["points"]:
            if p["id"] not in ch["body"]["anchors"]:
                raise ValueError(f'{p["id"]} 未找到对应的正文标题')
        mapfile = ch["mapfile"]
        source = offline_shell((d / mapfile).read_text(encoding="utf-8-sig"))
        def map_link(m):
            dest = html.unescape(m[1])
            if dest.endswith(".md"):
                return f'<a target="_top" href="index.html{ESC(md.href(dest))}"'
            return m[0]
        source = re.sub(r'<a\s+href="([^"]+)"', map_link, source)
        (OUT / mapfile).write_text(source, encoding="utf-8")
    data = json.dumps(chapters, ensure_ascii=False, separators=(",", ":")).replace("<", r"\u003c")
    shell = (OUT / "页面模板.html").read_text(encoding="utf-8")
    # 样式、脚本地址带内容指纹，改了就换地址，浏览器不会用旧缓存
    for asset in ("阅读.css", "阅读.js"):
        digest = hashlib.sha1((OUT / asset).read_bytes()).hexdigest()[:8]
        shell = shell.replace(f'"{asset}"', f'"{asset}?v={digest}"')
    (OUT / "index.html").write_text(shell.replace("<!--DATA-->", data), encoding="utf-8")


def chapter_about(md, source):
    """首页卡片用：原样取本章一页纸“这章讲什么”的第一句，没有就留空。"""
    m = re.search(r"\*\*这章讲什么\*\*[：:](.*)", source)
    if not m:
        return ""
    text = plain(md.inline(m[1].strip()))
    end = text.find("。")
    return text[:end+1] if end >= 0 else text


def read_intros(path):
    """首页卡片简介（site/章节简介.md）：每章“## 章号 章名”下面一段，原样取用。"""
    intros, key = {}, None
    if not path.exists():
        return intros
    for line in path.read_text(encoding="utf-8-sig").splitlines():
        m = re.match(r"^##\s+(\d{2})\b", line)
        if m:
            key = m[1]
        elif key and line.strip() and not line.startswith(("#", ">")):
            intros[key] = (intros[key] + "\n" if key in intros else "") + line.strip()
    return intros


def map_lede(path):
    """正文没有“这章讲什么”时，原样取该章知识地图开头那段。"""
    if not path.exists():
        return ""
    m = re.search(r'<p class="lede"[^>]*>(.*?)</p>', path.read_text(encoding="utf-8-sig"), re.S)
    return re.sub(r"\s+", " ", plain(m[1])).strip() if m else ""


def offline_shell(source):
    return re.sub(r'<link\b[^>]*(?:href=["\'](?:https?:)?//)[^>]*>', "", source, flags=re.I)


if __name__ == "__main__":
    build()
