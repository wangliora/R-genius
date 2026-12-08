import argparse
import json
from pathlib import Path

from .documents import CHAPTERS
from .store import catalog, import_document, search

COURSE = {
    "CH21认识R语言课件.pdf": (CHAPTERS[0], "2.1 认识 R 语言"),
    "CH22R语言安装课件.pdf": (CHAPTERS[0], "2.2 R 语言安装"),
    "CH23R语言实践小例子课件.pdf": (CHAPTERS[0], "2.3 R 语言实践小例子"),
    "CH3第01次课_类型审计与AI协作课件.pdf": (CHAPTERS[2], "第 3 章第 1 次课 · 类型审计与 AI 协作"),
    "第02次课_综合类型审计项目.pdf": (CHAPTERS[2], "第 3 章第 2 次课 · 综合类型审计项目"),
}
CRAN = "https://cran.r-project.org/doc/manuals/r-release/R-intro.html"
MANNING = "https://manning-content.s3.amazonaws.com/download/0/9858db3-2614-4a85-9363-816acb0a4f99/SampleChapter-01.pdf"


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--course", type=Path)
    parser.add_argument("--manual", type=Path)
    parser.add_argument("--book-sample", type=Path)
    parser.add_argument("--query")
    args = parser.parse_args()
    sources = []
    if args.course:
        sources.extend((args.course / name, name, chapter, section, "", False)
                       for name, (chapter, section) in COURSE.items())
    if args.manual:
        sources.append((args.manual, "R 官方手册 · An Introduction to R.html", CHAPTERS[0], "An Introduction to R", CRAN, True))
    if args.book_sample:
        sources.append((args.book_sample, "R in Action（第 2 版）公开样章.pdf", CHAPTERS[0], "Chapter 1 · Introduction to R", MANNING, False))
    for path, title, chapter, section, url, manual in sources:
        result = import_document(title, path.read_bytes(), chapter, section, url, manual=manual)
        print(json.dumps({"file": title, **result}, ensure_ascii=False))
    if args.query:
        hits = search(args.query)
        print(json.dumps([{key: value for key, value in hit.items() if key != "text"} for hit in hits],
                         ensure_ascii=False, indent=2))
    if not sources and not args.query:
        print(json.dumps(catalog(), ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
