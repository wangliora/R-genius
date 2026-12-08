import hashlib
import os
import re
import sqlite3
from contextlib import contextmanager
from functools import lru_cache
from pathlib import Path

import sqlite_vec
from model2vec import StaticModel

from .documents import parse_document

ROOT = Path(__file__).resolve().parents[3]
DATA = ROOT / "backend" / "data"
MODEL_ID = "minishlab/potion-multilingual-128M"
QUERY_TERMS = {
    "回归": "linear regression linear models lm",
    "缺失值": "missing values NA is.na",
    "散点图": "scatter plot plot",
    "csv": "CSV comma separated data files read.csv read.table",
    "数据框": "data frame data.frame",
    "均值": "arithmetic mean mean",
}


def query_text(question):
    lowered = question.lower()
    terms = [words for key, words in QUERY_TERMS.items() if key in lowered]
    return question + ("\n" + " ".join(terms) if terms else "")


@lru_cache(maxsize=1)
def model():
    local = DATA / "embedding-model"
    return StaticModel.from_pretrained(local if local.is_dir() else MODEL_ID)


@contextmanager
def database():
    DATA.mkdir(parents=True, exist_ok=True)
    con = sqlite3.connect(DATA / "knowledge.sqlite3", timeout=15)
    con.row_factory = sqlite3.Row
    try:
        con.enable_load_extension(True)
        sqlite_vec.load(con)
        con.enable_load_extension(False)
        con.executescript("""
            CREATE TABLE IF NOT EXISTS documents(
                id INTEGER PRIMARY KEY, file TEXT NOT NULL, digest TEXT UNIQUE NOT NULL,
                chapter TEXT NOT NULL, url TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS passages(
                id INTEGER PRIMARY KEY, document INTEGER NOT NULL REFERENCES documents(id),
                chapter TEXT NOT NULL, section TEXT NOT NULL, locator TEXT NOT NULL,
                text TEXT NOT NULL, anchor TEXT NOT NULL);
            CREATE VIRTUAL TABLE IF NOT EXISTS embeddings USING vec0(
                embedding float[256] distance_metric=cosine);
        """)
        with con:
            yield con
    finally:
        con.close()


def import_document(name, data, chapter, section, url="", *, manual=False):
    digest = hashlib.sha256(data + b"\0" + chapter.encode() + (b"\0manual-v2" if manual else b"")).hexdigest()
    with database() as con:
        existing = con.execute("SELECT id FROM documents WHERE digest=?", (digest,)).fetchone()
        if existing:
            return {"id": existing["id"], "chunks": 0, "duplicate": True}
    passages = parse_document(name, data, chapter, section, manual=manual)
    vectors = model().encode([p.section + "\n" + p.text for p in passages], batch_size=64)
    with database() as con:
        con.execute("BEGIN IMMEDIATE")
        previous = con.execute("SELECT id FROM documents WHERE file=? AND chapter=? AND digest<>?",
                               (name, chapter, digest)).fetchall()
        for old in previous:
            con.execute("DELETE FROM embeddings WHERE rowid IN (SELECT id FROM passages WHERE document=?)",
                        (old["id"],))
            con.execute("DELETE FROM passages WHERE document=?", (old["id"],))
            con.execute("DELETE FROM documents WHERE id=?", (old["id"],))
        row = con.execute("INSERT OR IGNORE INTO documents(file,digest,chapter,url) VALUES(?,?,?,?)",
                          (name, digest, chapter, url))
        if not row.rowcount:
            existing = con.execute("SELECT id FROM documents WHERE digest=?", (digest,)).fetchone()
            return {"id": existing["id"], "chunks": 0, "duplicate": True}
        doc_id = row.lastrowid
        for p, vector in zip(passages, vectors, strict=True):
            cursor = con.execute("""INSERT INTO passages(document,chapter,section,locator,text,anchor)
                                    VALUES(?,?,?,?,?,?)""",
                                 (doc_id, p.chapter, p.section, p.locator, p.text, p.anchor))
            con.execute("INSERT INTO embeddings(rowid,embedding) VALUES(?,?)",
                        (cursor.lastrowid, sqlite_vec.serialize_float32(vector)))
    return {"id": doc_id, "chunks": len(passages), "duplicate": False}


def catalog():
    with database() as con:
        rows = con.execute("""SELECT d.id,d.file,d.url,count(*) AS chunks,
                              group_concat(DISTINCT p.chapter) AS chapters
                              FROM documents d JOIN passages p ON p.document=d.id
                              GROUP BY d.id ORDER BY d.id""").fetchall()
    return [{**dict(row), "chapters": row["chapters"].split(",")} for row in rows]


def search(query, chapter="", limit=5, minimum=None):
    if not query.strip():
        return []
    with database() as con:
        count = con.execute("SELECT count(*) FROM passages").fetchone()[0]
    if not count:
        return []
    vector = model().encode([query_text(query)])[0]
    threshold = float(os.getenv("RAG_MIN_SIMILARITY", "0.44")) if minimum is None else minimum
    with database() as con:
        rows = con.execute("""
            SELECT p.id, p.chapter, p.section, p.locator, p.text, d.file, d.url, p.anchor,
                   (1.0 - e.distance) AS score
            FROM embeddings e JOIN passages p ON p.id=e.rowid
            JOIN documents d ON d.id=p.document
            WHERE e.embedding MATCH ? AND k=? AND e.distance <= ? AND (?='' OR p.chapter=?)
            ORDER BY e.distance
        """, (sqlite_vec.serialize_float32(vector), count if chapter else min(48, count),
              1.0 - threshold, chapter, chapter)).fetchall()
    results = []
    locations = set()
    for row in rows:
        hit = dict(row)
        if hit["url"].endswith(".pdf") and (page := re.fullmatch(r"第 (\d+) 页", hit["locator"])):
            hit["url"] += "#page=" + page.group(1)
        elif hit["url"] and hit["anchor"]:
            hit["url"] += "#" + hit["anchor"]
        location = (hit["file"], hit["locator"])
        if location in locations:
            continue
        locations.add(location)
        results.append(hit)
        if len(results) == limit:
            break
    return results


