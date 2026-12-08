import { ModelRequired, useModel } from './model-session'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { BookOpen, Code2, Copy, Play, Sparkles, Square, Terminal, Trash2 } from 'lucide-react'
import { sample } from './data'
import { LessonReport, WebRLesson } from './WebRLesson'
import { analyzeRun, getRun, stopRun, submitRun, type Analysis, type AnalysisMode, type Run } from './lab-api'

const REditor = lazy(() => import('./REditor'))
const statusLabels: Record<Run['status'], string> = {
  running: '运行中', success: '运行成功', error: '运行失败', timeout: '运行超时',
  stopped: '已停止', unavailable: '环境不可用',
}

export function Lab({ code, setCode, copy, log }: {
  code: string; setCode: (code: string) => void; copy: (text: string) => Promise<void>; log: (title: string) => void
}) {
  const { config } = useModel()
  const [result, setResult] = useState<Run>()
  const [busy, setBusy] = useState(false)
  const [accepted, setAccepted] = useState(false)
  const [stopping, setStopping] = useState(false)
  const [error, setError] = useState('')
  const [tab, setTab] = useState<AnalysisMode>('diagnosis')
  const [analysis, setAnalysis] = useState<Partial<Record<AnalysisMode, Analysis>>>({})
  const [analysisError, setAnalysisError] = useState<Partial<Record<AnalysisMode, string>>>({})
  const [analyzing, setAnalyzing] = useState<AnalysisMode>()
  const runTask = useRef<AbortController | null>(null)
  const analysisTask = useRef<AbortController | null>(null)
  const activeId = useRef<string | null>(null)
  const {hash} = useLocation()

  useEffect(() => {
    if (hash === '#diagnosis') document.getElementById('diagnosis')?.scrollIntoView({block:'nearest'})
  }, [hash])

  useEffect(() => () => {
    runTask.current?.abort()
    analysisTask.current?.abort()
    if (activeId.current) void stopRun(activeId.current).catch(() => undefined)
  }, [])

  async function requestAnalysis(run: Run, mode: AnalysisMode) {
    if (!config) return
    analysisTask.current?.abort()
    const request = new AbortController()
    analysisTask.current = request
    setAnalyzing(mode)
    setAnalysisError(previous => ({ ...previous, [mode]: '' }))
    try {
      const response = await analyzeRun(config.key, run.id, mode, request.signal)
      if (!request.signal.aborted) setAnalysis(previous => ({ ...previous, [mode]: response }))
    } catch (failure) {
      if (!request.signal.aborted) setAnalysisError(previous => ({
        ...previous, [mode]: failure instanceof Error ? failure.message : '无法获取 AI 分析。',
      }))
    } finally {
      if (analysisTask.current === request && !request.signal.aborted) {
        analysisTask.current = null
        setAnalyzing(undefined)
      }
    }
  }

  async function runCode() {
    if (runTask.current || !code.trim()) return
    const request = new AbortController()
    runTask.current = request
    const id = crypto.randomUUID()
    activeId.current = id
    setBusy(true)
    setAccepted(false)
    setStopping(false)
    setResult(undefined)
    setError('')
    analysisTask.current?.abort()
    setAnalyzing(undefined)
    setAnalysis({})
    setAnalysisError({})
    try {
      let latest = await submitRun(id, code)
      if (request.signal.aborted) {
        await stopRun(id)
        return
      }
      setAccepted(true)
      setResult(latest)
      while (latest.status === 'running' && !request.signal.aborted) {
        await new Promise(resolve => window.setTimeout(resolve, 350))
        if (request.signal.aborted) return
        latest = await getRun(id, request.signal)
        if (!request.signal.aborted) setResult(latest)
      }
      if (request.signal.aborted) return
      if (latest.status !== 'unavailable') log('R 代码 · ' + statusLabels[latest.status])
      if (latest.status === 'error') {
        setTab('diagnosis')
        void requestAnalysis(latest, 'diagnosis')
      }
    } catch (failure) {
      if (!request.signal.aborted) {
        setResult(undefined)
        setError(failure instanceof Error ? failure.message : '运行请求失败。')
        if (id === activeId.current) void stopRun(id).catch(() => undefined)
      }
    } finally {
      if (runTask.current === request) {
        runTask.current = null
        activeId.current = null
        if (!request.signal.aborted) {
          setBusy(false)
          setAccepted(false)
          setStopping(false)
        }
      }
    }
  }

  async function stop() {
    if (!activeId.current || stopping) return
    setStopping(true)
    try { await stopRun(activeId.current) }
    catch (failure) {
      setError(failure instanceof Error ? failure.message : '停止请求失败，可再次尝试。')
      setStopping(false)
    }
  }

  const report = analysis[tab]
  const canAnalyze = result && (result.status === 'success' || (result.status === 'error' && tab === 'diagnosis')) && !busy
  return <>
    <div className="page-heading"><h1>R 代码实验室</h1><p>在隔离环境运行 R 脚本，查看输出并分析结果。</p></div>
    <div className="lab-grid">
      <section className="panel editor">
        <div className="panel-bar"><b><Code2 size={17}/> analysis.R</b><div className="actions">
          <button className="icon-button" aria-label="复制代码" title="复制代码" onClick={() => copy(code)} disabled={!code}><Copy size={16}/></button>
          <button className="icon-button" aria-label="清空代码" title="清空代码" onClick={() => setCode('')} disabled={!code}><Trash2 size={16}/></button>
          {busy ? <button className="secondary" disabled={!accepted || stopping} onClick={stop}><Square size={15}/> {stopping ? '正在停止' : '停止'}</button> : <button className="primary" disabled={!code.trim() || code.length > 32000} onClick={runCode}><Play size={15}/> 运行</button>}
        </div></div>
        <Suspense fallback={<div className="editor-loading" role="status">正在加载编辑器…</div>}>
          <REditor label="R 代码编辑器" value={code} onChange={setCode} height="360px"/>
        </Suspense>
        <div className="editor-footer"><span>{code.length > 32000 ? '代码超出长度限制' : 'R · 运行时使用代码快照'}</span><button className="text-button" onClick={() => setCode(sample)}>载入回归示例</button></div>
      </section>
      <section className="panel output">
        <div className="panel-bar"><b><Terminal size={17}/> 运行结果</b>{(result || busy) && <span className="demo-badge">{result ? statusLabels[result.status] : '正在提交'}</span>}</div>
        {error && <p className="notice lab-error" role="alert">{error}</p>}
        {result && result.status !== 'running' ? <div className="output-body">
          <p>{result.elapsed_ms} ms{result.exit_code !== null && ' · 退出码 ' + result.exit_code}</p>
          {result.message && <p role="status">{result.message}</p>}
          {result.truncated && <p>部分输出超过长度上限，已截断。</p>}
          {result.stdout && <><h2>标准输出</h2><pre>{result.stdout}</pre></>}
          {result.stderr && <><h2>标准错误</h2><pre className="stderr">{result.stderr}</pre></>}
          {!result.stdout && !result.stderr && <p>没有捕获到标准输出或标准错误。</p>}
        </div> : !error && <div className="empty" role="status"><Terminal size={29}/><b>{busy ? '正在运行 R 脚本' : '等待运行代码'}</b><p>标准输出与标准错误会分别显示。</p></div>}
      </section>
    </div>
    <section className="panel lab-support" id="diagnosis">
      <div className="tabs">
        <button className={tab === 'diagnosis' ? 'selected' : ''} aria-pressed={tab === 'diagnosis'} onClick={() => setTab('diagnosis')}><Sparkles size={16}/> AI 诊断</button>
        <button className={tab === 'explain' ? 'selected' : ''} aria-pressed={tab === 'explain'} onClick={() => setTab('explain')}><BookOpen size={16}/> AI 结果解释</button>
      </div>
      <div className="support-body">
        {!config ? <ModelRequired/> : canAnalyze ? <button className="secondary" disabled={!!analyzing} onClick={() => requestAnalysis(result, tab)}>{analyzing ? '正在分析…' : report ? '重新分析' : tab === 'diagnosis' ? '诊断本次运行' : '解释本次结果'}</button> : <p>运行代码后可分析运行错误、潜在逻辑问题与统计结果。</p>}
        {analysisError[tab] && <p className="notice lab-error" role="alert">{analysisError[tab]}</p>}
        {report && <LessonReport report={report} copy={copy} apply={setCode}/>}
      </div>
    </section>
    <WebRLesson code={code} copy={copy} apply={setCode}/>
  </>
}
