import asyncio
import logging
import shutil
import tempfile
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Literal
from uuid import UUID

logger = logging.getLogger(__name__)
IMAGE = "r-genius-runner:4.4.2"
OUTPUT_LIMIT = 64 * 1024
RUN_LIMIT = 20
MAX_ACTIVE = 2
MAX_RECORDS = 64
Status = Literal["running", "success", "error", "timeout", "stopped", "unavailable"]


@dataclass
class Run:
    id: UUID
    code: str
    status: Status = "running"
    stdout: str = ""
    stderr: str = ""
    exit_code: int | None = None
    elapsed_ms: int = 0
    truncated: bool = False
    message: str = ""
    created: float = field(default_factory=time.monotonic)
    stop: asyncio.Event = field(default_factory=asyncio.Event)
    task: asyncio.Task | None = None

    def result(self):
        return {key: getattr(self, key) for key in (
            "id", "status", "stdout", "stderr", "exit_code", "elapsed_ms", "truncated", "message"
        )}


def docker_command(docker: str, name: str) -> list[str]:
    return [
        docker, "run", "--rm", "--pull=never", "--name", name, "--interactive",
        "--network=none", "--read-only", "--cap-drop=ALL", "--security-opt=no-new-privileges",
        "--user=65532:65532", "--pids-limit=32", "--memory=256m", "--memory-swap=256m",
        "--cpus=0.5", "--tmpfs=/tmp:rw,noexec,nosuid,nodev,size=32m,mode=1777",
        "--shm-size=8m", "--log-driver=none", IMAGE,
    ]


async def cleanup(docker: str, name: str):
    try:
        process = await asyncio.create_subprocess_exec(
            docker, "rm", "-f", name, stdout=asyncio.subprocess.DEVNULL,
            stderr=asyncio.subprocess.DEVNULL,
        )
        try:
            await asyncio.wait_for(process.wait(), 4)
        except TimeoutError:
            if process.returncode is None:
                process.kill()
            await process.wait()
    except (OSError, NotImplementedError):
        logger.warning("R runner container cleanup could not contact the engine")


async def execute(run: Run):
    started = time.monotonic()
    docker = shutil.which("docker")
    name = f"rgenius-{run.id.hex}"
    buffers = [bytearray(), bytearray()]
    process = None
    workers = []
    status: Status = "unavailable"
    message = ""
    exit_code = None

    async def read(stream, buffer):
        while chunk := await stream.read(8192):
            available = OUTPUT_LIMIT - len(buffer)
            buffer.extend(chunk[:available])
            if len(chunk) > available:
                run.truncated = True

    async def send():
        try:
            process.stdin.write(script.read_bytes())
            await process.stdin.drain()
        except (BrokenPipeError, ConnectionResetError):
            pass
        finally:
            process.stdin.close()

    async def complete():
        await asyncio.gather(send(), read(process.stdout, buffers[0]),
                             read(process.stderr, buffers[1]), process.wait())

    try:
        if not docker:
            message = "找不到 Docker。请启动 Linux 容器引擎并构建 R 执行镜像。"
        elif run.stop.is_set():
            status = "stopped"
        else:
            with tempfile.TemporaryDirectory(prefix="rgenius-") as directory:
                script = Path(directory) / "submission.R"
                script.write_text(run.code, encoding="utf-8", newline="\n")
                process = await asyncio.create_subprocess_exec(
                    *docker_command(docker, name), stdin=asyncio.subprocess.PIPE,
                    stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE,
                )
                completed = asyncio.create_task(complete())
                stopped = asyncio.create_task(run.stop.wait())
                workers = [completed, stopped]
                done, _ = await asyncio.wait(workers, timeout=RUN_LIMIT, return_when=asyncio.FIRST_COMPLETED)
                if stopped in done:
                    status = "stopped"
                elif completed not in done:
                    status = "timeout"
                else:
                    completed.result()
                    exit_code = process.returncode
                    if exit_code in (125, 126, 127):
                        exit_code = None
                        message = "无法启动隔离容器。请检查 Docker Linux 引擎和 R 执行镜像。"
                    elif exit_code in (124, 137):
                        status = "timeout" if exit_code == 124 else "error"
                        message = "任务已达到时间或资源限制。" if exit_code == 137 else ""
                    else:
                        status = "success" if exit_code == 0 else "error"
    except (OSError, NotImplementedError):
        message = "R 执行环境不可用，请检查 Docker 和后端进程权限。"
    finally:
        for task in workers:
            if not task.done():
                task.cancel()
        if workers:
            await asyncio.gather(*workers, return_exceptions=True)
        if process is not None and process.returncode is None:
            try:
                process.kill()
            except ProcessLookupError:
                pass
            try:
                await asyncio.wait_for(process.communicate(), 2)
            except TimeoutError:
                logger.warning("Docker client pipes did not close after termination")
        if process is not None and status in ("stopped", "timeout", "unavailable"):
            await cleanup(docker, name)
        run.stdout = buffers[0].decode("utf-8", errors="replace")
        run.stderr = buffers[1].decode("utf-8", errors="replace") if status != "unavailable" else ""
        run.exit_code = exit_code
        run.elapsed_ms = round(1000 * (time.monotonic() - started))
        run.message = message
        run.status = status


