import unittest
from unittest.mock import patch

import httpx

from backend.app.ai import TutorError, TutorProvider


class TutorProviderTests(unittest.IsolatedAsyncioTestCase):
    async def stream(self, handler):
        client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
        with patch("backend.app.ai.model_config", return_value=("https://fixture.test/v1/chat/completions", "test")), patch(
            "backend.app.ai.httpx.AsyncClient", return_value=client
        ):
            return [delta async for delta in TutorProvider().stream(
                [{"role": "user", "content": "如何用 R 求均值？"}], "ask", key="sk-test"
            )]

    async def test_provider_timeout(self):
        def timeout(request):
            raise httpx.ReadTimeout("fixture timeout", request=request)

        with self.assertRaisesRegex(TutorError, "响应超时"):
            await self.stream(timeout)

    async def test_connection_failure(self):
        def offline(request):
            raise httpx.ConnectError("fixture offline", request=request)

        with self.assertRaisesRegex(TutorError, "无法连接"):
            await self.stream(offline)

    async def test_authentication_error_hides_provider_message(self):
        def unauthorized(_):
            return httpx.Response(401, json={"error": "private upstream details"})

        with self.assertRaisesRegex(TutorError, "拒绝授权") as failure:
            await self.stream(unauthorized)
        self.assertNotIn("private upstream details", str(failure.exception))

    async def test_non_streaming_compatible_response(self):
        def json_response(_):
            return httpx.Response(200, json={"choices": [{"message": {"content": "使用 mean(x)。"}}]})

        self.assertEqual(await self.stream(json_response), ["使用 mean(x)。"])
