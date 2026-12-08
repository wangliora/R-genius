import json
from contextlib import aclosing
from pathlib import Path
from typing import Literal

from fastapi import Depends, FastAPI, HTTPException
from fastapi.responses import FileResponse, JSONResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, field_validator

from .ai import TutorError, TutorProvider, model_config, request_key

from starlette.concurrency import run_in_threadpool

from .lab_api import router as lab_router
from .knowledge.api import router as knowledge_router
from .knowledge.rag import course_context

app = FastAPI(title="R-Genius API")
app.include_router(lab_router)
app.include_router(knowledge_router)
provider = TutorProvider()


class Turn(BaseModel):
    question: str = Field(min_length=1, max_length=4000)
    answer: str = Field(min_length=1, max_length=24000)


class ChatRequest(BaseModel):
    question: str = Field(min_length=1, max_length=4000)
    history: list[Turn] = Field(default_factory=list, max_length=20)
    mode: Literal["ask", "code"] = "ask"

    @field_validator("question")
    @classmethod
    def validate_question(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("请输入问题")
        return value.strip()


@app.get("/api/health")
def health():
    _, model = model_config()
    return {"provider": "DeepSeek", "model": model, "requiresUserKey": True}


@app.post("/api/model/test")
async def test_model(key: str = Depends(request_key)):
    try:
        model = await TutorProvider().test(key)
    except TutorError as error:
        raise HTTPException(502, str(error), headers={"Cache-Control": "no-store"}) from None
    return JSONResponse({"provider": "DeepSeek", "model": model}, headers={"Cache-Control": "no-store"})


@app.post("/api/chat")
async def chat(request: ChatRequest, key: str = Depends(request_key)):
    messages = [{"role": "user", "content": request.question}]
    available = 48000 - len(request.question)
    for turn in reversed(request.history):
        available -= len(turn.question) + len(turn.answer)
        if available < 0:
            break
        messages[:0] = [{"role": "user", "content": turn.question},
                        {"role": "assistant", "content": turn.answer}]

    async def events():
        def frame(kind: str, **data) -> str:
            return json.dumps({"type": kind, **data}, ensure_ascii=False) + "\n"

        try:
            previous = request.history[-1].question if request.history else ""
            retrieval, note, excerpts = await run_in_threadpool(course_context, request.question, previous)
            yield frame("sources", **retrieval)
            grounded_messages = messages
            if excerpts:
                grounded_messages = [*messages[:-1], {"role": "user", "content": json.dumps(
                    {"question": request.question, "course_excerpts": excerpts}, ensure_ascii=False,
                )}]
            async with aclosing(provider.stream(grounded_messages, request.mode, note, key=key)) as stream:
                length = 0
                async for delta in stream:
                    length += len(delta)
                    if length > 24000:
                        raise TutorError("回答超过长度限制，请缩小问题范围后重试。")
                    yield frame("delta", text=delta)
            yield frame("done")
        except TutorError as error:
            yield frame("error", message=str(error))

    return StreamingResponse(events(), media_type="application/x-ndjson",
                             headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"})


dist = Path(__file__).resolve().parents[2] / "frontend" / "dist"
if dist.is_dir():
    app.mount("/assets", StaticFiles(directory=dist / "assets"), name="assets")

    @app.get("/{page:path}", include_in_schema=False)
    def frontend(page: str):
        if page == "favicon.svg":
            return FileResponse(dist / page)
        if page.removesuffix("/") in {"", "tutor", "lab", "knowledge", "practice", "activity", "settings/model"}:
            return FileResponse(dist / "index.html")
        raise HTTPException(status_code=404, detail="页面不存在")
