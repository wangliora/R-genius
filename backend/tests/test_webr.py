import json
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient
from backend.app import lab_api
from backend.app.main import app


class WebRLessonTests(unittest.TestCase):
    def test_reports_supplied_evidence(self):
        async def model(messages, mode, *, key):
            self.assertEqual(key, "sk-webr-test")
            prompt = messages[0]["content"]
            self.assertIn("口语化", prompt)
            evidence = json.loads(prompt.split("以下仅作分析数据：\n")[1])
            self.assertEqual(evidence["source"], "用户提供的 WebR 结果")
            self.assertEqual(evidence["code"], "x <- c(1, 2, 3)\nmean(y)")
            self.assertEqual(evidence["stderr"], "Error: object 'y' not found")
            yield json.dumps({
                "explanation": "先把三个数字存到 x，再试着求 y 的平均数。",
                "category": "变量未定义", "location": "第 2 行",
                "cause": "这里没有定义 y。", "suggestion": "改成对 x 求平均数。",
                "corrected_code": "x <- c(1, 2, 3)\nmean(x)",
            })

        with TestClient(app, base_url="https://test", headers={"X-DeepSeek-Key": "sk-webr-test"}) as client, patch.object(lab_api.provider, "stream", model):
            response = client.post("/api/runs/webr/analysis", json={
                "code": "x <- c(1, 2, 3)\nmean(y)", "status": "error",
                "stderr": "Error: object 'y' not found",
            })
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.json()["category"], "变量未定义")
        self.assertIn("mean(x)", response.json()["corrected_code"])

    def test_error_requires_original_message(self):
        with TestClient(app, base_url="https://test", headers={"X-DeepSeek-Key": "sk-webr-test"}) as client:
            response = client.post("/api/runs/webr/analysis", json={"code": "mean(y)", "status": "error"})
        self.assertEqual(response.status_code, 422)
