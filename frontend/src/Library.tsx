import { useEffect, useRef, useState } from 'react'
import { BookOpen, FileText, Search, Upload } from 'lucide-react'
import { chapters } from './data'
import { importKnowledge, listDocuments, searchKnowledge, type DocumentInfo, type Hit } from './knowledge-api'

export function Library() {
  const [query, setQuery] = useState('')
  const [chapter, setChapter] = useState('')
  const [uploadChapter, setUploadChapter] = useState(chapters[0])
  const [documents, setDocuments] = useState<DocumentInfo[]>([])
  const [hits, setHits] = useState<Hit[]>([])
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(true)
  const [searching, setSearching] = useState(false)
  const [catalogError, setCatalogError] = useState('')
  const [searchError, setSearchError] = useState('')
  const [feedback, setFeedback] = useState('')
  const [refresh, setRefresh] = useState(0)
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const task = new AbortController()
    listDocuments(task.signal).then(setDocuments).catch(() => {
      if (!task.signal.aborted) setCatalogError('暂时无法加载资料列表，请检查后端服务。')
    }).finally(() => { if (!task.signal.aborted) setLoading(false) })
    return () => task.abort()
  }, [refresh])

  useEffect(() => {
    setHits([])
    setSearchError('')
    if (!query.trim()) { setSearching(false); return }
    const task = new AbortController()
    setSearching(true)
    const timer = window.setTimeout(async () => {
      try {
        const found = await searchKnowledge(query.trim(), chapter, task.signal)
        if (!task.signal.aborted) setHits(found)
      } catch (error) {
        if (!task.signal.aborted) setSearchError(error instanceof Error ? error.message : '检索失败。')
      } finally { if (!task.signal.aborted) setSearching(false) }
    }, 300)
    return () => { window.clearTimeout(timer); task.abort() }
  }, [query, chapter, refresh])

  async function upload(file: File) {
    setBusy(true)
    setFeedback('')
    try {
      const result = await importKnowledge(file, uploadChapter)
      setFeedback(result.duplicate ? '该章节已收录这份资料。' : '已建立索引，共 ' + result.chunks + ' 个知识片段。')
      setCatalogError('')
      setRefresh(value => value + 1)
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : '文件导入失败。')
    } finally { setBusy(false) }
  }

  const visible = documents.filter(doc => !chapter || doc.chapters.includes(chapter))
  return <>
    <div className="page-heading"><h1>课程知识库</h1><p>按章节查看资料，或用自然语言搜索原文片段。</p></div>
    <section className="upload-banner">
      <span className="tile-icon purple"><Upload size={24}/></span>
      <div><h2>导入课程资料</h2><p>支持 PDF、DOCX、UTF-8 TXT，每份最多 15 MB。</p>
        <label className="upload-chapter">归入章节 <select value={uploadChapter} disabled={busy} onChange={e => setUploadChapter(e.target.value)}>{chapters.map(c => <option key={c}>{c}</option>)}</select></label>
      </div>
      <button className="primary" disabled={busy} onClick={() => input.current?.click()}><Upload size={16}/> {busy ? '正在导入…' : '选择文件'}</button>
      <input hidden ref={input} type="file" accept=".pdf,.docx,.txt" onChange={e => {
        const file = e.target.files?.[0]
        if (file) void upload(file)
        e.target.value = ''
      }}/>
    </section>
    {feedback && <p className="notice" role="status">{feedback}</p>}
    <div className="library-grid">
      <aside className="panel chapter-list"><h2>课程章节</h2>{['', ...chapters].map(c => <button key={c} className={c === chapter ? 'selected' : ''} aria-pressed={c === chapter} onClick={() => setChapter(c)}>{c || '全部章节'}</button>)}</aside>
      <section className="panel materials">
        <label className="search"><Search size={18}/><input aria-label="搜索知识点" placeholder="例如：怎么检查导入的数据类型？" value={query} maxLength={1000} onChange={e => setQuery(e.target.value)}/></label>
        <h2>{query.trim() ? '语义检索结果' : chapter || '全部资料'}</h2>
        {query.trim() ? <>
          {searching && <p role="status">正在检索…</p>}
          {searchError && <p role="alert">{searchError}</p>}
          {!searching && !searchError && !hits.length && <div className="empty"><Search size={24}/><p>没有找到足够相关的课程片段。</p></div>}
          {hits.map(hit => <article className="material knowledge-hit" key={hit.id}><b>{hit.section}</b>
            <small>{hit.url ? <a href={hit.url} target="_blank" rel="noreferrer">{hit.file}</a> : hit.file} · {hit.locator} · {hit.chapter}</small><p>{hit.text}</p></article>)}
        </> : <>
          {loading && <p role="status">正在加载资料…</p>}
          {catalogError && <p role="alert">{catalogError}</p>}
          {!loading && !catalogError && !visible.length && <div className="empty"><BookOpen size={25}/><p>该章节还没有已索引的课程资料。</p></div>}
          {visible.map(doc => <article className="material pending" key={doc.id}><span className="tile-icon blue"><FileText size={19}/></span><span>
            <b>{doc.url ? <a href={doc.url} target="_blank" rel="noreferrer">{doc.file}</a> : doc.file}</b>
            <small>{doc.chapters.join('、')} · {doc.chunks} 个片段</small></span></article>)}
        </>}
      </section>
    </div>
  </>
}
