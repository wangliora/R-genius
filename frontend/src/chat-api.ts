import { keyHeaders } from './model-session'
import type { Retrieval } from './knowledge-api'
export type ChatMode = 'ask' | 'code'
export type Turn = { question: string; answer: string }
type Frame = ({ type: 'sources' } & Retrieval) | { type: 'delta'; text: string } | { type: 'done' } | { type: 'error'; message: string }

export async function streamTutor(key: string, question: string, history: Turn[], mode: ChatMode, signal: AbortSignal, onDelta: (text: string) => void, onSources: (result: Retrieval) => void) {
  let response: Response
  try {
    response = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...keyHeaders(key) },
      body: JSON.stringify({ question, history, mode }),
      signal,
    })
  } catch {
    throw new Error('无法连接问答后端，请检查 FastAPI 服务后重试。')
  }
  if (!response.ok) {
    const body = await response.json().catch(() => null)
    throw new Error(typeof body?.detail === 'string' ? body.detail : `问答服务请求失败（HTTP ${response.status}），请重试。`)
  }
  if (!response.body || !response.headers.get('content-type')?.includes('application/x-ndjson')) {
    throw new Error('未收到有效的问答响应，请检查 FastAPI 服务。')
  }

  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  let buffer = ''
  let answer = ''
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) throw new Error('问答连接提前结束，请重试。')
      buffer += value
      const lines = buffer.split('\n')
      buffer = lines.pop() ?? ''
      for (const line of lines) {
        if (!line.trim()) continue
        const event = JSON.parse(line) as Frame
        if (event.type === 'sources') onSources({ status: event.status, sources: event.sources })
        if (event.type === 'error') throw new Error(event.message)
        if (event.type === 'done') {
          if (!answer.trim()) throw new Error('模型没有返回可显示的回答，请重试。')
          return answer
        }
        if (event.type === 'delta') {
          answer += event.text
          onDelta(answer)
        }
      }
    }
  } finally {
    await reader.cancel().catch(() => undefined)
    reader.releaseLock()
  }
}
