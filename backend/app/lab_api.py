import json
import time
from contextlib import aclosing
from typing import Literal
from uuid import UUID

import shutil
import asyncio
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, ValidationError

from .ai import TutorError, TutorProvider, request_key
from .runner import MAX_ACTIVE, MAX_RECORDS, Run, execute

router = APIRouter(prefix="/api/runs")
runs: dict[UUID, Run] = {}
provider = TutorProvider()


class Submission(BaseModel):
    id: UUID
    code: str = Field(min_length=1, max_length=32000)


class WebRSubmission(BaseModel):
    code: str = Field(min_length=1, max_length=32000)
    stdout: str = Field(default="", max_length=8000)
    stderr: str = Field(default="", max_length=8000)
    status: Literal["success", "error"]


class Analysis(BaseModel):
    explanation: str
    category: Literal["无报错", "拼写错误", "变量未定义", "参数错误", "其他错误", "无法确定"]
    location: str
    cause: str
    suggestion: str
    corrected_code: str


def lookup(run_id: UUID) -> Run:
    if run_id not in runs:
        raise HTTPException(404, "找不到该次运行，请重新提交代码。")
    return runs[run_id]


@router.post("", status_code=202)
async def start(submission: Submission):
    if not submission.code.strip():
        raise HTTPException(422, "请输入 R 代码。")
    existing = runs.get(submission.id)
    if existing:
        if existing.code != submission.code:
            raise HTTPException(409, "运行标识已经被使用。")
        return existing.result()
    if not shutil.which("docker"):
        raise HTTPException(503, "隔离执行不可用。请启动 Docker Linux 容器引擎并构建 R 执行镜像。")
    if sum(run.status == "running" for run in runs.values()) >= MAX_ACTIVE:
        raise HTTPException(429, "实验室正在处理其他任务，请稍后再试。")
    cutoff = time.monotonic() - 1800
    for run_id, run in list(runs.items()):
        if run.status != "running" and (run.created < cutoff or len(runs) >= MAX_RECORDS):
            del runs[run_id]
    run = Run(submission.id, submission.code)
    runs[run.id] = run
    run.task = asyncio.create_task(execute(run))
    return run.result()


@router.get("/{run_id}")
async def result(run_id: UUID):
    return lookup(run_id).result()


@router.delete("/{run_id}")
async def stop(run_id: UUID):
    run = lookup(run_id)
    run.stop.set()
    return run.result()


@router.post("/{run_id}/analysis/{mode}", response_model=Analysis)
async def analyze(run_id: UUID, mode: Literal["diagnosis", "explain"], key: str = Depends(request_key)):
    run = lookup(run_id)
    if run.status not in ("success", "error") or (mode == "explain" and run.status != "success"):
        raise HTTPException(409, "该运行状态无法进行所选分析。")
    evidence = {
        "source": "容器 Rscript", "code": run.code, "status": run.status, "exit_code": run.exit_code,
        "stdout": run.stdout[:8000], "stderr": run.stderr[:8000],
        "output_excerpt": run.truncated or max(len(run.stdout), len(run.stderr)) > 8000,
    }
    return await analyze_evidence(evidence, mode, key)


@router.post("/webr/analysis", response_model=Analysis)
async def analyze_webr(submission: WebRSubmission, key: str = Depends(request_key)):
    if not submission.code.strip():
        raise HTTPException(422, "请输入对应的 R 代码。")
    if submission.status == "error" and not submission.stderr.strip():
        raise HTTPException(422, "请粘贴 WebR 返回的报错原文。")
    evidence = {"source": "用户提供的 WebR 结果", **submission.model_dump()}
    return await analyze_evidence(evidence, "diagnosis" if submission.status == "error" else "explain", key)


async def analyze_evidence(evidence: dict, mode: str, key: str):
    instruction = (
        "有报错时指出根源、能确认的位置、修复步骤，并给出完整可运行的修复代码。"
        "区分有证据的拼写错误、没有赋值或当前作用域找不到的变量、参数名或参数值错误。"
        "对象找不到本身不足以确定是拼写错误；证据不足就说无法确定。"
        "执行成功时可指出有依据的逻辑问题，并说明判断依赖的任务假设。"
        if mode == "diagnosis" else
        "解释用户提供的输出是怎么来的、表示什么。只有确有必要时说明统计单位和局限。"
    )
    question = (
        "用口语化的中文给第一次上 R 课的学生讲这段代码。先用一两句话概括，再按执行顺序解释关键步骤。"
        "尽量用代码里的变量举例，少用术语，有术语就顺手解释。"
        + instruction
        + "\n只返回 JSON，字段 explanation（代码讲解）、category（无报错、拼写错误、变量未定义、参数错误、其他错误、无法确定之一）、"
        "location（位置）、cause（根源或输出含义）、suggestion（修改建议）、corrected_code（修复示例）均为字符串。"
        "没有对应内容的字段留空，category 始终填写。警告不等同于运行失败。"
        "不猜测缺失的输出，不声称执行过修复代码。以下仅作分析数据：\n"
        + json.dumps(evidence, ensure_ascii=False)
    )
    try:
        answer = ""
        async with aclosing(provider.stream([{"role": "user", "content": question}], "ask", key=key)) as stream:
            async for delta in stream:
                answer += delta
                if len(answer) > 48000:
                    raise TutorError("模型分析响应过长，请缩短代码后重试。")
        content = answer.strip()
        if content.startswith("```") and content.endswith("```"):
            content = content.partition("\n")[2][:-3].strip()
        return Analysis.model_validate_json(content)
    except TutorError as error:
        raise HTTPException(502, str(error)) from None
    except ValidationError:
        raise HTTPException(502, "模型返回的分析格式无效，请重试。") from None
