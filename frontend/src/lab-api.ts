import { keyHeaders } from './model-session'
export type RunStatus = 'running' | 'success' | 'error' | 'timeout' | 'stopped' | 'unavailable'
export type Run = {
  id: string; status: RunStatus; stdout: string; stderr: string
  exit_code: number | null; elapsed_ms: number; truncated: boolean; message: string
}
export type AnalysisMode = 'diagnosis' | 'explain'
export type Analysis = { explanation: string; category: string; location: string; cause: string; suggestion: string; corrected_code: string }

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  let response: Response
  try { response = await fetch('/api/runs' + path, options) }
  catch { throw new Error('无法连接实验室后端，请检查本地服务后重试。') }
  const body = await response.json().catch(() => null)
  if (!response.ok || !body) {
    throw new Error(typeof body?.detail === 'string' ? body.detail : '实验室请求失败，请重试。')
  }
  return body as T
}

export const submitRun = (id: string, code: string) => request<Run>('', {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, code }),
})
export const getRun = (id: string, signal: AbortSignal) => request<Run>('/' + id, { signal })
export const stopRun = (id: string) => request<Run>('/' + id, { method: 'DELETE' })
export const analyzeRun = (key: string, id: string, mode: AnalysisMode, signal: AbortSignal) =>
  request<Analysis>('/' + id + '/analysis/' + mode, { method: 'POST', headers: keyHeaders(key), signal })

export type WebRSubmission = { code: string; stdout: string; stderr: string; status: 'success' | 'error' }
export const analyzeWebR = (key: string, submission: WebRSubmission, signal: AbortSignal) =>
  request<Analysis>('/webr/analysis', {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...keyHeaders(key) }, body: JSON.stringify(submission), signal,
  })
