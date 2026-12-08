import asyncio
import shutil
import subprocess
import unittest
from uuid import uuid4

from backend.app.runner import IMAGE, Run, execute
from test_r_samples import CASES


def image_available():
    if not shutil.which("docker"):
        return False
    try:
        return subprocess.run(["docker", "image", "inspect", IMAGE], capture_output=True,
                              timeout=5, check=False).returncode == 0
    except (OSError, subprocess.TimeoutExpired):
        return False


@unittest.skipUnless(image_available(), "Linux Docker runner image unavailable")
class IsolatedRTests(unittest.IsolatedAsyncioTestCase):
    async def test_course_scripts(self):
        for code, expected, error in CASES:
            with self.subTest(code=code):
                run = Run(uuid4(), code)
                await execute(run)
                if error:
                    self.assertEqual(run.status, "error", run.message)
                    self.assertIn(error, run.stderr)
                else:
                    self.assertEqual(run.status, "success", run.message)
                    self.assertEqual(run.stdout.strip(), expected)

    async def test_stop(self):
        run = Run(uuid4(), "Sys.sleep(30)")
        task = asyncio.create_task(execute(run))
        await asyncio.sleep(1)
        run.stop.set()
        await asyncio.wait_for(task, 10)
        self.assertEqual(run.status, "stopped", run.message)

    async def test_timeout(self):
        run = Run(uuid4(), "Sys.sleep(30)")
        await asyncio.wait_for(execute(run), 28)
        self.assertEqual(run.status, "timeout", run.message)
