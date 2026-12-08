import asyncio
import json
import os
import unittest
from unittest.mock import patch
from uuid import uuid4

import httpx

from backend.app import ai, lab_api, main
from backend.app.runner import Run


class KeyIsolationTests(unittest.IsolatedAsyncioTestCase):
    async def test_all_model_paths_use_request_key(self):
        transport = httpx.ASGITransport(app=main.app)
        client_factory = httpx.AsyncClient
        keys = {"A": "sk-fixture-A-only", "B": "sk-fixture-B-only"}
        seen = []

        async def upstream(request):
            body = json.loads(request.content)
            header = request.headers["Authorization"]
            key = header.removeprefix("Bearer ")
            self.assertIn(key, keys.values())
            self.assertNotIn(key, request.content.decode())
            message = body["messages"][-1]["content"]
            seen.append((key, body["stream"]))
            await asyncio.sleep(0.01)
            if body["stream"] and "待分析" in message or "以下仅作分析数据" in message:
                message = json.dumps(dict(explanation="R", category="无报错", location="", cause="", suggestion="", corrected_code=""))
            else:
                message = "OK"
            return httpx.Response(200, json={"model": "deepseek-flash", "choices": [{"message": {"content": message}}]})

        def upstream_client(**kwargs):
            return client_factory(transport=httpx.MockTransport(upstream), **kwargs)

        run_id = uuid4()
        run = Run(run_id, "mean(1:3)")
        run.status = "success"
        with patch.dict(lab_api.runs, {run_id: run}), patch.object(ai.httpx, "AsyncClient", upstream_client), patch.object(
            main, "course_context", return_value=({"status": "matched", "sources": []}, "Course", [{"text": "R"}])
        ):
            async with client_factory(transport=transport, base_url="https://test") as client:
                async def session(key):
                    headers = {"X-DeepSeek-Key": key}
                    endpoints = [
                        ("/api/model/test", {}),
                        ("/api/chat", {"question": "R 问答"}),
                        ("/api/chat", {"question": "R 代码", "mode": "code"}),
                        ("/api/chat", {"question": "请讲解练习题"}),
                        (f"/api/runs/{run_id}/analysis/diagnosis", {}),
                        (f"/api/runs/{run_id}/analysis/explain", {}),
                        ("/api/runs/webr/analysis", {"code": "mean(1:3)", "status": "success"}),
                    ]
                    for url, payload in endpoints:
                        response = await client.post(url, headers=headers, json=payload)
                        self.assertEqual(response.status_code, 200, url)
                        self.assertNotIn(key, response.text)
                        if url == "/api/chat":
                            self.assertIn('"done"', response.text)
                await asyncio.gather(*(session(key) for key in keys.values()))

        for key in keys.values():
            self.assertEqual(seen.count((key, False)), 1)
            self.assertEqual(seen.count((key, True)), 6)

    async def test_missing_key_ignores_legacy_environment_and_rejects_public_http(self):
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=main.app), base_url="https://test") as client:
            with patch.dict(os.environ, {"AI_API_KEY": "sk-legacy-fixture"}):
                response = await client.post("/api/chat", json={"question": "R"})
                self.assertEqual(response.status_code, 401)
            response = await client.post("http://test/api/model/test", headers={"X-DeepSeek-Key": "sk-fixture"})
            self.assertEqual(response.status_code, 403)
            self.assertNotIn("sk-fixture", response.text)

    async def test_stream_redacts_key_split_across_chunks(self):
        async def upstream(*args):
            yield "result sk-fix"
            yield "ture-A end"

        with patch.object(ai.TutorProvider, "_stream", side_effect=upstream):
            chunks = [chunk async for chunk in ai.TutorProvider().stream([], "ask", key="sk-fixture-A")]
        self.assertEqual("".join(chunks), "result [已隐藏] end")
