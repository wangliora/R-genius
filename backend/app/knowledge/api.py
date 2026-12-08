import logging
from pathlib import PurePath

from fastapi import APIRouter, File, Form, HTTPException, Query, UploadFile
from starlette.concurrency import run_in_threadpool

from .documents import CHAPTERS, MAX_BYTES
from .store import catalog, import_document, search

router = APIRouter(prefix="/api/knowledge")
logger = logging.getLogger(__name__)


@router.get("")
def documents():
    return catalog()


@router.get("/search")
def find(q: str = Query(min_length=1, max_length=1000), chapter: str = ""):
    if chapter and chapter not in CHAPTERS:
        raise HTTPException(422, "请选择有效章节。")
    try:
        hits = search(q, chapter, limit=8)
        for hit in hits:
            if hit["url"].startswith("https://manning-content.s3.amazonaws.com/"):
                hit["text"] = "出版社公开样章，点击来源查看原页。"
        return hits
    except Exception:
        logger.exception("Course search failed")
        raise HTTPException(503, "向量检索暂时不可用，请检查后端嵌入模型。") from None


@router.post("/documents", status_code=201)
async def upload(file: UploadFile = File(), chapter: str = Form()):
    if chapter not in CHAPTERS:
        raise HTTPException(422, "请选择有效章节。")
    name = PurePath((file.filename or "").replace("\\", "/")).name
    if PurePath(name).suffix.lower() not in {".pdf", ".docx", ".txt"}:
        raise HTTPException(422, "支持 PDF、DOCX 和 UTF-8 TXT。")
    try:
        data = await file.read(MAX_BYTES + 1)
        if len(data) > MAX_BYTES:
            raise HTTPException(413, "单个文件最多 15 MB。")
        return await run_in_threadpool(import_document, name, data, chapter, PurePath(name).stem)
    except ValueError as error:
        raise HTTPException(422, str(error)) from None
    except HTTPException:
        raise
    except Exception:
        logger.exception("Unable to index course file")
        raise HTTPException(422, "无法索引此文件，请检查文件是否损坏或嵌入模型是否可用。") from None
    finally:
        await file.close()

