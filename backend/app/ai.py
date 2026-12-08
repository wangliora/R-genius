import asyncio
import json
import os
import re
from collections.abc import AsyncIterator
from contextlib import aclosing

import httpx
from dotenv import dotenv_values
from fastapi import HTTPException, Request
from pathlib import Path

configured_model = dotenv_values(Path(__file__).resolve().parents[2] / ".env").get("AI_MODEL")
KEY_HEADER = "X-DeepSeek-Key"
KEY_REQUIRED = "请先配置你自己的 DeepSeek API Key，才能使用AI助教功能。"

SYSTEM_PROMPT = """你是一名专业的 R 语言课程 AI 助教，面向高校应用统计专业学生。
你的职责包括解释 R 语言知识、讲解函数、编写 R 代码、逐行解释代码、诊断代码错误、解释统计分析结果。
保证专业性和准确性。先解释概念，再给出代码示例。代码尽量完整、可运行，并用中文注释关键代码。
讲解函数时说明语法、参数和示例；统计学问题需要解释实际意义和适用条件。
不确定时明确说明。你未调用 R 执行器，不得编造运行结果或声称已运行代码。
采用循序渐进的教学方式。使用 Markdown 格式，并用语言标签 r 标记 R 代码块。"""


class TutorError(Exception):
    """An error safe to display to the learner."""


def model_config() -> tuple[str, str]:
    model = os.getenv("AI_MODEL", configured_model or "").strip()
    return "https://api.deepseek.com/chat/completions", model or "deepseek-flash"


def request_key(request: Request) -> str:
    # Uvicorn only trusts forwarded protocol headers from the configured proxy.
    loopback = {"127.0.0.1", "::1", "localhost"}
    local = request.client and request.client.host in loopback and request.url.hostname in loopback
    if request.url.scheme != "https" and not local:
        raise HTTPException(403, "请使用 HTTPS 发送 DeepSeek API Key。")
    key = request.headers.get(KEY_HEADER, "")
    if not key:
        raise HTTPException(401, KEY_REQUIRED)
    if not re.fullmatch(r"sk-[A-Za-z0-9_-]{1,253}", key):
        raise HTTPException(400, "API Key 格式不正确，请从 DeepSeek 平台重新复制。")
    return key


def check_status(status: int):
    messages = {
        401: "DeepSeek 拒绝授权，请检查 API Key 是否正确。",
        403: "DeepSeek 拒绝授权，请检查 API Key 和账户权限。",
        402: "DeepSeek 账户余额不足或计费异常，请检查账户账单。",
        429: "DeepSeek 请求频率受限，请稍后重试。",
    }
    if status >= 300:
        raise TutorError(messages.get(status, f"DeepSeek 调用失败（HTTP {status}），请稍后重试。"))


class TutorProvider:
    async def test(self, key: str) -> str:
        endpoint, model = model_config()
        try:
            async with asyncio.timeout(25):
                async with httpx.AsyncClient(timeout=httpx.Timeout(20, connect=8)) as client:
                    response = await client.post(
                        endpoint, headers={"Authorization": f"Bearer {key}"}, json={
                            "model": model, "max_tokens": 8, "stream": False,
                            "thinking": {"type": "disabled"},
                            "messages": [{"role": "user", "content": "Reply OK."}],
                        },
                    )
                    check_status(response.status_code)
                    body = response.json()
                    if body.get("error") or not body.get("choices"):
                        raise TutorError("DeepSeek 未返回有效的连接测试结果。")
                    actual = body.get("model")
                    return actual if isinstance(actual, str) and actual and key not in actual else model
        except (TimeoutError, httpx.TimeoutException):
            raise TutorError("模型响应超时，请重试。") from None
        except httpx.RequestError:
            raise TutorError("无法连接 DeepSeek，请检查网络后重试。") from None
        except (ValueError, AttributeError):
            raise TutorError("DeepSeek 返回了无法解析的响应。") from None

    async def stream(self, messages: list[dict[str, str]], mode: str, course_context: str = "",
                     *, key: str) -> AsyncIterator[str]:
        # Retain only a possible credential prefix across streaming chunks.
        pending = ""

        async with aclosing(self._stream(messages, mode, course_context, key)) as upstream:
            async for chunk in upstream:
                pending = (pending + chunk).replace(key, "[已隐藏]")
                tail = min(len(pending), len(key) - 1)
                while tail and not key.startswith(pending[-tail:]):
                    tail -= 1
                if len(pending) > tail:
                    yield pending[:len(pending) - tail]
                pending = pending[-tail:] if tail else ""
        if pending:
            yield pending

    async def _stream(self, messages: list[dict[str, str]], mode: str, course_context: str, key: str) -> AsyncIterator[str]:
        endpoint, model = model_config()
        system = SYSTEM_PROMPT
        if mode == "code":
            system += "\n当前是代码生成模式。先简述解决思路，再给出完整 R 代码，最后逐行解释关键语句。"
        if course_context:
            system += "\n\n" + course_context
        payload = {
            "model": model, "stream": True, "thinking": {"type": "disabled"},
            "messages": [{"role": "system", "content": system}, *messages],
        }
        received = False
        finished = False
        try:
            async with asyncio.timeout(120):
                async with httpx.AsyncClient(timeout=httpx.Timeout(45, connect=10)) as client:
                    async with client.stream("POST", endpoint, json=payload,
                                             headers={"Authorization": f"Bearer {key}"}) as response:
                        check_status(response.status_code)
                        if "application/json" in response.headers.get("content-type", ""):
                            body = json.loads(await response.aread())
                            choice = (body.get("choices") or [{}])[0]
                            content = choice.get("message", {}).get("content")
                            if isinstance(content, str) and content.strip():
                                yield content
                                return
                            raise TutorError("模型服务未返回可显示的回答。")
                        async for line in response.aiter_lines():
                            if not line.startswith("data:"):
                                continue
                            data = line[5:].strip()
                            if data == "[DONE]":
                                finished = True
                                break
                            event = json.loads(data)
                            if event.get("error"):
                                raise TutorError("模型生成过程中返回错误，请重试。")
                            for choice in (event.get("choices") or [])[:1]:
                                delta = choice.get("delta", {}).get("content")
                                if isinstance(delta, str) and delta:
                                    received = True
                                    yield delta
                                if choice.get("finish_reason"):
                                    finished = True
        except (TimeoutError, httpx.TimeoutException):
            raise TutorError("模型响应超时，请重试。") from None
        except httpx.RequestError:
            raise TutorError("无法连接模型服务，请检查服务端网络和模型地址。") from None
        except (ValueError, AttributeError, TypeError, IndexError):
            raise TutorError("模型服务返回了无法解析的响应，请检查兼容接口配置。") from None
        if not received:
            raise TutorError("模型服务未返回可显示的回答。")
        if not finished:
            raise TutorError("模型连接提前结束，回答可能不完整。请重试。")
