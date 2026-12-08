export type Source = { number: number; file: string; chapter: string; section: string; locator: string; url: string }
export type Retrieval = { status: 'matched' | 'no_match' | 'unavailable'; sources: Source[] }
export type DocumentInfo = { id: number; file: string; url: string; chapters: string[]; chunks: number }
export type Hit = Omit<Source, 'number'> & { id: number; text: string; score: number }

async function request<T>(suffix = '', options?: RequestInit): Promise<T> {
  const response = await fetch('/api/knowledge' + suffix, options)
  const body = await response.json().catch(() => null)
  if (!response.ok || !body) throw new Error(typeof body?.detail === 'string' ? body.detail : '课程知识库暂时不可用。')
  return body as T
}
export const listDocuments = (signal?: AbortSignal) => request<DocumentInfo[]>('', { signal })
export const searchKnowledge = (q: string, chapter: string, signal: AbortSignal) =>
  request<Hit[]>('/search?' + new URLSearchParams({ q, chapter }), { signal })
export function importKnowledge(file: File, chapter: string) {
  const body = new FormData()
  body.set('file', file)
  body.set('chapter', chapter)
  return request<{ chunks: number; duplicate: boolean }>('/documents', { method: 'POST', body })
}
