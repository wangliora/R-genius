import { ModelRequired, useModel } from './model-session'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Copy, Sparkles } from 'lucide-react'
import { analyzeWebR, type Analysis, type WebRSubmission } from './lab-api'

export function LessonReport({ report, copy, apply }: {
  report: Analysis; copy: (code: string) => Promise<void>; apply: (code: string) => void
}) {
  return <div className="analysis-report">
    {report.explanation && <p><b>代码在做什么</b> {report.explanation}</p>}
    {report.category && report.category !== '无报错' && <p><b>错误类型</b> {report.category}</p>}
    {report.location && <p><b>位置</b> {report.location}</p>}
    {report.cause && <p><b>原因或结果含义</b> {report.cause}</p>}
    {report.suggestion && <p><b>下一步怎么做</b> {report.suggestion}</p>}
    {report.corrected_code && <div className="chat-code">
      <div className="code-toolbar"><span>R · 修复示例</span><div>
        <button type="button" onClick={() => copy(report.corrected_code)}><Copy size={15}/> 复制</button>
        <button type="button" onClick={() => apply(report.corrected_code)}>应用到编辑器</button>
      </div></div><pre>{report.corrected_code}</pre>
    </div>}
  </div>
}

export function WebRLesson({ code, copy, apply }: {
  code: string; copy: (code: string) => Promise<void>; apply: (code: string) => void
}) {
  const { config } = useModel()
  const [stdout, setStdout] = useState('')
  const [stderr, setStderr] = useState('')
  const [status, setStatus] = useState<WebRSubmission['status']>('success')
  const [result, setResult] = useState<{ report: Analysis; input: WebRSubmission }>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const task = useRef<AbortController | null>(null)
  useEffect(() => () => task.current?.abort(), [])
  const input = { code, stdout, stderr, status }
  const matchesInput = result && Object.keys(input).every(key => input[key as keyof WebRSubmission] === result.input[key as keyof WebRSubmission])

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!config || task.current) return
    const request = new AbortController()
    task.current = request
    setBusy(true)
    setError('')
    setResult(undefined)
    try {
      const report = await analyzeWebR(config.key, input, request.signal)
      if (!request.signal.aborted) setResult({ report, input })
    } catch (failure) {
      if (!request.signal.aborted) setError(failure instanceof Error ? failure.message : '无法获取讲解。')
    } finally {
      task.current = null
      if (!request.signal.aborted) setBusy(false)
    }
  }

  return <section className="panel lab-support" id="webr-lesson">
    <div className="panel-bar"><b><Sparkles size={16}/> WebR 课堂讲解</b><span className="demo-badge">用户提供的结果</span></div>
    <div className="support-body">
      <p>把实际运行过的 R 代码放到上方编辑器，再粘贴 WebR 的原始输出。助教会结合这两部分讲解。</p>
      {!config && <ModelRequired/>}
      <form className="webr-form" onSubmit={submit}>
        <label>运行状态<select value={status} onChange={e => setStatus(e.target.value as WebRSubmission['status'])}><option value="success">运行成功</option><option value="error">运行报错</option></select></label>
        <div className="webr-fields">
          <label>WebR 标准输出<textarea value={stdout} onChange={e => setStdout(e.target.value)} maxLength={8000} placeholder="例如 [1] 3"/></label>
          <label>WebR 报错或警告<textarea value={stderr} onChange={e => setStderr(e.target.value)} required={status === 'error'} maxLength={8000} placeholder="粘贴控制台里的原始提示"/></label>
        </div>
        <button className="primary" disabled={!config || busy || !code.trim() || code.length > 32000 || (status === 'error' && !stderr.trim())}>{busy ? '正在讲解…' : '讲解 WebR 结果'}</button>
      </form>
      {error && <p role="alert" className="notice lab-error">{error}</p>}
      {matchesInput && <LessonReport report={result.report} copy={copy} apply={apply}/>}
    </div>
  </section>
}
