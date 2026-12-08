import { ModelRequired, useModel } from './model-session'
import type { Retrieval } from './knowledge-api'
import { Children, isValidElement, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { ArrowRight, ArrowUp, Code2, Copy, FlaskConical, Sparkles, Square } from 'lucide-react'
import { streamTutor, type ChatMode } from './chat-api'
import { prompts, type Conversation } from './data'

type CopyText = (text: string) => Promise<void>

function MarkdownAnswer({ answer, copy, openCode }: { answer: string; copy: CopyText; openCode: (code: string) => void }) {
  return <div className="markdown-answer"><ReactMarkdown remarkPlugins={[remarkGfm]} skipHtml components={{
    pre({ children }) {
      const child = Children.toArray(children)[0]
      if (!isValidElement<{ children?: ReactNode; className?: string }>(child)) return <pre>{children}</pre>
      const code = String(child.props.children ?? '').replace(/\n$/, '')
      const language = child.props.className?.replace(/^language-/, '') ?? ''
      return <div className="chat-code"><div className="code-toolbar"><span>{language.toLowerCase() === 'r' ? 'R' : language || '代码'}</span><div>
        {language.toLowerCase() === 'r' && <button type="button" onClick={() => openCode(code)}><FlaskConical size={15}/> 在实验室打开</button>}
        <button type="button" onClick={() => copy(code)}><Copy size={14}/> 复制代码</button>
      </div></div><pre>{children}</pre></div>
    },
  }}>{answer}</ReactMarkdown></div>
}

export function Tutor({ threads, save, log, copy, openCode }: {
  threads: Conversation[]; save: (threads: Conversation[]) => void; log: (q: string, id: string) => void; copy: CopyText; openCode: (code: string) => void
}) {
  const { config } = useModel()
  const [params, setParams] = useSearchParams()
  const [input, setInput] = useState(params.get('question') ?? '')
  const [mode, setMode] = useState<ChatMode>(params.get('mode') === 'code' ? 'code' : 'ask')
  const [pending, setPending] = useState<{ question: string; answer: string; retrieval?: Retrieval }>()
  const [error, setError] = useState('')
  const active = threads.find(t => t.id === params.get('chat'))
  const end = useRef<HTMLDivElement>(null)
  const viewport = useRef<HTMLDivElement>(null)
  const keepBottom = useRef(true)
  const controller = useRef<AbortController | null>(null)
  useEffect(() => () => {
    const current = controller.current
    controller.current = null
    current?.abort()
  }, [])
  useEffect(() => {
    if (keepBottom.current) end.current?.scrollIntoView({ block: 'nearest' })
  }, [pending, active?.messages.length, error])

  async function submit(event: FormEvent) {
    event.preventDefault()
    const question = input.trim()
    if (!config || !question || controller.current) return
    const request = new AbortController()
    controller.current = request
    keepBottom.current = true
    setError('')
    setPending({ question, answer: '' })
    setInput('')
    let timedOut = false
    const timer = window.setTimeout(() => { timedOut = true; request.abort() }, 135000)
    try {
      const history = (active?.messages ?? []).flatMap(m => m.answer ? [{ question: m.question, answer: m.answer }] : []).slice(-20)
      let retrieval: Retrieval | undefined
      const answer = await streamTutor(
        config.key, question, history, mode, request.signal,
        text => { if (!request.signal.aborted) setPending({ question, answer: text, retrieval }) },
        result => { retrieval = result; if (!request.signal.aborted) setPending({ question, answer: '', retrieval }) },
      )
      request.signal.throwIfAborted()
      const id = active?.id ?? crypto.randomUUID()
      save([{ id, messages: [...(active?.messages ?? []), { question, answer, retrieval }] }, ...threads.filter(t => t.id !== id)])
      log(question, id)
      if (!active) setParams({ chat: id, ...(mode === 'code' ? { mode } : {}) }, { replace: true })
    } catch (failure) {
      if (controller.current !== request) return
      setInput(question)
      setError(timedOut ? '问答请求超时，请重试。' : request.signal.aborted ? '已停止生成。你可以编辑问题后重新发送。' : failure instanceof Error ? failure.message : '生成失败，请重试。')
    } finally {
      clearTimeout(timer)
      if (controller.current === request) {
        controller.current = null
        setPending(undefined)
      }
    }
  }

  function stop() {
    const request = controller.current
    if (!request || !pending) return
    controller.current = null
    request.abort()
    setInput(pending.question)
    setPending(undefined)
    setError('已停止生成。你可以编辑问题后重新发送。')
  }

  function exchange(question: string, answer: string, key: string | number, example = false, streaming = false, retrieval?: Retrieval) {
    return <article className="exchange" key={key}><div className="user-message">{question}</div><div className="assistant-message"><span className="tile-icon purple"><Sparkles size={17}/></span><div><b>R-Genius {example && <small className="demo-badge">第一阶段演示记录</small>}</b>
      {retrieval?.status === 'no_match' && <p className="subtle">没有检索到足够相关的课程资料，以下使用通用 R 知识。</p>}
      {retrieval?.status === 'unavailable' && <p className="subtle">课程检索暂时不可用，以下使用通用 R 知识。</p>}
      {answer && <MarkdownAnswer answer={answer} copy={copy} openCode={openCode}/>}
      {!!retrieval?.sources.length && <details className="course-citations">
        <summary>本次检索到的课程资料（{retrieval.sources.length}）</summary>
        <ul>{retrieval.sources.map(source => <li key={source.number}>
          [资料{source.number}] {source.url ? <a href={source.url} target="_blank" rel="noreferrer">{source.file}</a> : source.file}
          <small>{source.chapter} · {source.section}{source.locator !== source.section && ' · ' + source.locator}</small>
        </li>)}</ul>
      </details>}
      {streaming ? <span className="subtle" role="status">{answer ? '正在生成…' : '等待模型响应…'}</span> : answer && <button className="text-button" onClick={() => copy(answer)}><Copy size={15}/> 复制回答</button>}
    </div></div></article>
  }

  return <div className="chat-view">
    <div className="chat-header"><span><Sparkles size={19}/> R-Genius 助教</span><span className="subtle">{mode === 'code' ? 'R 代码生成' : 'R 课程问答'}</span></div>
    {!config && <ModelRequired/>}
    <div className="chat-scroll" ref={viewport} onScroll={() => { const el = viewport.current; if (el) keepBottom.current = el.scrollHeight - el.clientHeight - el.scrollTop < 80 }}>
      {!active && !pending && !error && <div className="chat-empty"><span className="tile-icon purple"><Sparkles size={28}/></span><h1>今天想学习什么？</h1><p>询问 R 语法、统计概念，或描述你想用 R 完成的分析。</p><div className="prompt-grid">{prompts.map(p => <button className="prompt-row" key={p.title} onClick={() => setInput(p.title)}><span>{p.title}</span><ArrowRight size={16}/></button>)}</div></div>}
      {active?.messages.map((m, i) => {
        const example = m.example == null ? undefined : prompts[m.example]
        const answer = m.answer ?? (example ? example.answer + '\n\n' + '~~~r\n' + example.code + '\n~~~' : '这条演示消息没有模型回答。')
        return exchange(m.question, answer, i, !m.answer, false, m.retrieval)
      })}
      {pending && exchange(pending.question, pending.answer, 'pending', false, true, pending.retrieval)}
      {error && <div className="chat-error notice" role="alert">{error}</div>}
      <div ref={end}/>
    </div>
    <form className="composer" onSubmit={submit}><label className="sr-only" htmlFor="question">输入问题</label><textarea id="question" value={input} disabled={!!pending} maxLength={4000} onChange={e => setInput(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); e.currentTarget.form?.requestSubmit() } }} placeholder={mode === 'code' ? '描述你想用 R 完成的分析任务…' : '输入你的 R 语言问题…'}/><div><button className="secondary" type="button" disabled={!!pending} aria-pressed={mode === 'code'} onClick={() => setMode(mode === 'ask' ? 'code' : 'ask')}><Code2 size={16}/>{mode === 'code' ? '代码生成模式' : '问答模式'}</button>{pending ? <button key="stop" type="button" className="secondary" aria-label="停止生成" onClick={stop}><Square size={15}/> 停止生成</button> : <button key="send" type="submit" className="primary send" aria-label="发送问题" disabled={!config || !input.trim()}><ArrowUp size={19}/></button>}</div></form>
  </div>
}
