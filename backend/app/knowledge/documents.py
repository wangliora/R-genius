import io
import re
from dataclasses import dataclass
from html.parser import HTMLParser
from pathlib import Path

from docx import Document
from pypdf import PdfReader

CHAPTERS = ("R 语言基础", "数据结构", "数据导入与清洗", "数据可视化",
            "描述性统计", "概率分布", "统计推断", "回归分析")
MAX_BYTES = 15 * 1024 * 1024


@dataclass(frozen=True)
class Passage:
    chapter: str
    section: str
    locator: str
    text: str
    anchor: str = ""


def chunks(text: str, size=850, overlap=120):
    text = re.sub(r"\n{3,}", "\n\n", text.replace("\x00", "")).strip()
    while text:
        end = len(text)
        if end > size:
            boundary = max(text.rfind(mark, size // 2, size) for mark in ("\n", "。", "！", ". ", "；"))
            end = boundary + 1 if boundary >= 0 else size
        yield text[:end].strip()
        if end == len(text):
            return
        text = text[end - overlap:].lstrip()


class ManualParser(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.sections = []
        self.text = []
        self.heading = "导言"
        self.pending_anchor = ""
        self.anchor = ""
        self.in_heading = False
        self.hidden = False

    def flush(self):
        self.sections.append((self.heading, self.anchor, "".join(self.text)))
        self.text = []

    def handle_starttag(self, tag, attrs):
        attr = dict(attrs)
        if tag in ("head", "script", "style"):
            self.hidden = True
        if self.hidden:
            return
        if tag in ("div", "span") and attr.get("id"):
            self.pending_anchor = attr["id"]
        if tag in ("h1", "h2", "h3", "h4"):
            self.flush()
            self.in_heading = True
            self.anchor = attr.get("id", self.pending_anchor)
        if tag in ("p", "li", "pre", "br"):
            self.text.append("\n")

    def handle_endtag(self, tag):
        if tag in ("head", "script", "style"):
            self.hidden = False
        if tag in ("h1", "h2", "h3", "h4"):
            self.heading = "".join(self.text).replace("¶", "").strip()
            self.text = []
            self.in_heading = False

    def handle_data(self, data):
        if not self.hidden:
            self.text.append(data)


def manual_chapter(heading):
    title = heading.lower()
    for words, chapter in (
        (("graphics", "plot"), CHAPTERS[3]), (("probability", "distribution"), CHAPTERS[5]),
        (("regression", "linear model", "statistical model"), CHAPTERS[7]),
        (("reading data", "data file", "import"), CHAPTERS[2]),
        (("tests", "inference"), CHAPTERS[6]), (("mean", "summary"), CHAPTERS[4]),
        (("vector", "matrix", "matrices", "data frame", "arrays", "lists", "factors"), CHAPTERS[1]),
    ):
        if any(word in title for word in words):
            return chapter
    top = title.split(maxsplit=1)[0].split(".")[0]
    return {**dict.fromkeys(("2", "3", "4", "5", "6"), CHAPTERS[1]),
            "7": CHAPTERS[2], "8": CHAPTERS[5], "11": CHAPTERS[7],
            "12": CHAPTERS[3]}.get(top, CHAPTERS[0])


def parse_document(name: str, data: bytes, chapter: str, section: str, *, manual=False) -> list[Passage]:
    suffix = Path(name).suffix.lower()
    if len(data) > MAX_BYTES:
        raise ValueError("单个文件最多 15 MB。")
    if suffix == ".pdf":
        reader = PdfReader(io.BytesIO(data))
        if len(reader.pages) > 500:
            raise ValueError("单个 PDF 最多 500 页。")
        pages = [(section, f"第 {i} 页", page.extract_text() or "", "")
                 for i, page in enumerate(reader.pages, 1)]
    elif suffix == ".docx":
        doc = Document(io.BytesIO(data))
        title = section
        pages = []
        for i, paragraph in enumerate(doc.paragraphs, 1):
            if paragraph.style and paragraph.style.name.startswith("Heading"):
                title = paragraph.text or title
            pages.append((title, f"第 {i} 段", paragraph.text, ""))
    elif suffix == ".txt":
        pages = [(section, "正文", data.decode("utf-8-sig"), "")]
    elif suffix == ".html" and manual:
        parser = ManualParser()
        parser.feed(data.decode("utf-8"))
        parser.flush()
        pages = [(title, title, text, anchor) for title, anchor, text in parser.sections
                 if re.match(r"^\d+(?:\.\d+)*\s", title)]
    else:
        raise ValueError("支持 PDF、DOCX 和 UTF-8 TXT。")
    passages = [
        Passage(manual_chapter(title) if manual else chapter, title, locator, part, anchor)
        for title, locator, text, anchor in pages for part in chunks(text) if len(part) >= 18
    ]
    if not passages:
        raise ValueError("未找到可以索引的文本。扫描版 PDF 需要先做 OCR。")
    return passages

