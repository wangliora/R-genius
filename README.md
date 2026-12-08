# R-Genius

面向高校应用统计专业学生的 R 语言课程 AI 助教。问答与代码生成通过服务端连接 OpenAI 兼容模型。实验室通过 Linux 容器运行 R。课程知识库提供文件入库、语义检索与课程引用。代码题判分目前仍为界面演示。

## 本地开发（PowerShell）

要求 Node.js、npm 和 Python 3.11 或更新版本。从项目根目录安装后端依赖并准备配置：

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
Copy-Item .env.example .env
```

模型服务固定为 DeepSeek。服务端可以通过 `AI_MODEL` 选择模型，默认为 `deepseek-flash`。用户在网页「模型配置」中输入自己的 Key，测试成功后点击保存。刷新会清空配置。生产访问使用 HTTPS，在 Uvicorn 中仅信任实际反向代理的转发头，并确保代理日志排除 `X-DeepSeek-Key`。本机回环地址支持开发测试。

启动后端。配置改动后需重启 FastAPI：

```powershell
.\.venv\Scripts\python.exe -m uvicorn backend.app.main:app --host 127.0.0.1 --port 8000
```

另开终端启动前端：

```powershell
cd frontend
npm.cmd ci
npm.cmd run dev
```

打开 [前端工作台](http://127.0.0.1:5173/)。Vite 将 `/api` 转发给端口 8000。后端的 `GET /api/health` 显示服务商、模型和用户凭证要求。登录前无需服务端密钥，模型可用性在网页中测试。

## 生产构建与本机预览

在 `frontend` 运行 `npm.cmd run build`，然后从项目根目录重启上述 FastAPI 命令。打开 [本机预览](http://127.0.0.1:8000/)，FastAPI 同时提供构建后的前端与 API。

## 问答验证

1. 提问「用 R 的 mtcars 拟合 mpg 对 wt 的简单线性回归。请给出完整 R 代码，并解释斜率的单位和实际意义。」
2. 在同一会话追问「刚才斜率的单位换成每 100 磅后，如何解释？」检查回答是否沿用 `mtcars` 中 `wt` 的单位。
3. 从回答中的 R 代码块复制代码，或直接在实验室打开。刷新浏览器，检查已完成的回答仍在原会话中。
4. 已完成对话保存在当前浏览器，每次请求最多发送最近 20 轮成功的问答，服务端还按字符预算保留最近的完整轮次。第一阶段的预设记录可查看，但不会作为模型回答发给供应商。

## 代码结构

- `frontend/src/main.tsx` 导航、工作台和会话存储
- `frontend/src/Tutor.tsx` 聊天、Markdown 与 R 代码块
- `frontend/src/chat-api.ts` 流式请求和浏览器错误处理
- `frontend/src/Lab.tsx` 隔离运行交互与 AI 诊断
- `frontend/src/Library.tsx` 课程资料导入与语义检索
- `frontend/src/pages.tsx` 练习和学习中心
- `backend/app/main.py` FastAPI、上下文整理及 NDJSON 流
- `backend/app/ai.py` OpenAI 兼容客户端、教学提示词及供应商错误处理

后端适配器回归测试：

```powershell
.\.venv\Scripts\python.exe -m unittest discover -s backend/tests -v
```


## R 代码实验室

准备能运行 Linux 容器的 Docker 引擎。从项目根目录构建隔离镜像：

```powershell
docker info --format '{{.OSType}}'
docker build -t r-genius-runner:4.4.2 ./runner
```

第一条命令应输出 `linux`。启动 FastAPI 和前端后打开 [R 代码实验室](http://127.0.0.1:5173/lab)。容器关闭网络，以非 root 用户运行，根文件系统只读，只有限额临时空间可写。Docker Engine 和课程文件均未挂入容器。后端限制并发数、代码大小、每路输出大小和执行时间。运行使用提交当时的代码快照，编辑器里的后续改动只影响下次运行。

本地 Rscript 用于运行仓库中的三段固定验证脚本。网页的执行需要 Docker 镜像。容器未准备好时，实验室返回执行环境错误。当前后端使用单进程内存保存最近运行，重启后记录会清空。保持默认的 127.0.0.1 监听以供本机使用。

成功运行可点击「解释本次结果」或「诊断本次运行」。R 报错后页面自动请求 AI 诊断。原始代码和本次 stdout/stderr 摘录会通过后端发送给配置的模型供应商。AI 解释使用当前用户在网页配置的密钥，R 执行独立于模型配置。

运行固定 R 样例和容器测试：

```powershell
.\.venv\Scripts\python.exe -m unittest discover -s backend/tests -v
```

未构建 Docker 镜像时，容器测试会显示跳过。三段脚本预期分别得到 3、对象 y 未定义、3.75。若第三段的目标是求均值，正确分母是 5，建议改用 `mean(x)`。

### 用 WebR 结果做课堂讲解

在实验室编辑器放入原始 R 代码，然后在「WebR 课堂讲解」选择运行状态，粘贴 WebR 的输出或报错原文，点击「讲解 WebR 结果」。接口 `POST /api/runs/webr/analysis` 接收 `code`、`status`（`success` 或 `error`）、`stdout` 和 `stderr`。报错状态需要 `stderr`。这条路径直接分析提交的结果，无需启动 Docker，模型配置与 AI 问答相同。


## 课程知识库与 RAG

索引保存在 `backend/data/knowledge.sqlite3`。SQLite 的 sqlite-vec 扩展保存 256 维向量并用余弦相似度检索。文档解析、向量索引和 RAG 上下文分别在 `backend/app/knowledge/documents.py`、`store.py` 和 `rag.py`。

- PDF 按页、官方手册按小节、DOCX 按段落、TXT 按正文切片，长段约 850 字符，重叠 120 字符。保存文件、课程章节、原书小节和页码或段落位置。
- 从网页的课程知识库选择章节并导入 PDF、DOCX 或 UTF-8 TXT。PDF 需要有可提取文本。文件内容相同且章节相同会去重，同名资料更新时会替换原索引。
- 本地 Model2Vec 多语言嵌入不需要 API Key。首次使用会下载 `minishlab/potion-multilingual-128M`，或从 `backend/data/embedding-model` 加载已保存的模型。可在后端进程环境设置 `RAG_MIN_SIMILARITY` 调整门槛（默认为 0.44）。
- 问答先检索再调用模型。相关片段作为资料数据传入，模型按编号引用。无充分命中或索引故障时，聊天界面会明确标注。实际模型问答仍需要已有的服务端 AI 配置。启用模型后，命中的课程片段会随问题发送至配置的供应商。

### 重建初始索引

从项目根目录运行，下列下载对象为 R 官方手册及出版社公开的《R语言实战》第 2 版第一章样章。课件目录需要包含本次提供的五个文件。

```powershell
New-Item -ItemType Directory -Force work/knowledge-source | Out-Null
curl.exe -fL https://cran.r-project.org/doc/manuals/r-release/R-intro.html -o work/knowledge-source/R-intro.html
curl.exe -fL https://manning-content.s3.amazonaws.com/download/0/9858db3-2614-4a85-9363-816acb0a4f99/SampleChapter-01.pdf -o work/knowledge-source/R-in-Action-2e-sample-ch1.pdf
.\.venv\Scripts\python.exe -m backend.app.knowledge.cli --course '<五份课件所在目录>' --manual work/knowledge-source/R-intro.html --book-sample work/knowledge-source/R-in-Action-2e-sample-ch1.pdf
.\.venv\Scripts\python.exe -m backend.app.knowledge.cli --query '怎么核查刚导入表格的字段类型？'
```
