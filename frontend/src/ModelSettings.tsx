import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ExternalLink, Eye, EyeOff, LoaderCircle } from 'lucide-react'
import { keyHeaders, useModel } from './model-session'

type Result = { provider: string; model: string }
const tutorial = [
  <>打开 <a href="https://platform.deepseek.com/" target="_blank" rel="noreferrer">DeepSeek 开放平台</a>，登录或注册账号。</>,
  <>在左侧导航打开 <a href="https://platform.deepseek.com/api_keys" target="_blank" rel="noreferrer">API keys</a> 管理页。</>,
  <>点击「创建 API key」，填写便于识别的名称，如 R-Genius。</>,
  <>复制密钥并妥善保管。密钥是个人凭证，请勿分享。遗失后可重新创建。</>,
  <>返回 R-Genius，粘贴密钥并点击「测试连接」。</>,
  <>连接成功后点击「保存配置」，即可在当前页面会话中使用 AI 功能。</>,
]

export function ModelSettings() {
  const { config, setConfig } = useModel()
  const [draft, setDraft] = useState('')
  const [shown, setShown] = useState(false)
  const [verified, setVerified] = useState<Result>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const task = useRef<AbortController | null>(null)
  useEffect(() => {
    function discardDraft() {
      task.current?.abort()
      task.current = null
      setDraft('')
      setVerified(undefined)
      setError('')
      setBusy(false)
      setShown(false)
    }
    window.addEventListener('pagehide', discardDraft)
    return () => {
      window.removeEventListener('pagehide', discardDraft)
      task.current?.abort()
      task.current = null
    }
  }, [])

  async function test(event: FormEvent) {
    event.preventDefault()
    if (!draft.trim() || task.current) return
    const request = new AbortController()
    task.current = request
    setBusy(true)
    setVerified(undefined)
    setError('')
    try {
      const response = await fetch('/api/model/test', {
        method: 'POST', headers: keyHeaders(draft.trim()), signal: request.signal,
      })
      const result = await response.json().catch(() => null)
      if (!response.ok || !result?.model) throw new Error(typeof result?.detail === 'string' ? result.detail : '连接测试失败，请稍后重试。')
      if (!request.signal.aborted) setVerified(result)
    } catch (failure) {
      if (!request.signal.aborted) setError(failure instanceof Error ? failure.message : '无法连接，请检查网络。')
    } finally {
      if (task.current === request) {
        task.current = null
        setBusy(false)
      }
    }
  }

  function resetDraft() {
    task.current?.abort()
    task.current = null
    setBusy(false)
    setShown(false)
    setDraft('')
    setVerified(undefined)
    setError('')
  }

  return <>
    <div className="page-heading"><h1>模型配置</h1><p>使用你自己的 DeepSeek API Key 连接 AI 助教。配置仅在当前页面会话中有效。</p></div>
    <section className="panel model-settings">
      <h2>DeepSeek</h2>
      <p className="subtle">当前模型服务商为 DeepSeek{(verified || config) && ' · 模型 ' + (verified?.model ?? config?.model)}</p>
      {config && <p>已保存 · sk-****{config.key.length >= 8 ? config.key.slice(-4) : ""}</p>}
      <form onSubmit={test} className="model-form" autoComplete="off">
        <label htmlFor="deepseek-key">DeepSeek API Key</label>
        <div className="model-key-row">
          <input id="deepseek-key" type={shown ? 'text' : 'password'} value={draft} maxLength={256} spellCheck={false}
            autoComplete="off" placeholder="粘贴以 sk- 开头的 API Key" disabled={busy}
            onChange={event => { setDraft(event.target.value); setVerified(undefined); setError('') }}/>
          <button type="button" className="secondary" aria-label={shown ? '隐藏密钥' : '显示密钥'} onClick={() => setShown(!shown)}>{shown ? <EyeOff size={17}/> : <Eye size={17}/>}</button>
        </div>
        <div className="actions">
          <button className="primary" type="submit" disabled={busy || !draft.trim()}>{busy && <LoaderCircle className="animate-spin" size={16}/>}测试连接</button>
          <button className="secondary" type="button" disabled={busy || !verified} onClick={() => {
            if (!verified) return
            setConfig({ key: draft.trim(), model: verified.model })
            resetDraft()
          }}>保存配置</button>
          <button className="secondary" type="button" disabled={!config && !draft && !busy} onClick={() => { setConfig(null); resetDraft() }}>清除配置</button>
        </div>
      </form>
      <p role="status" className="subtle">{busy ? '正在验证API Key，请稍候……' : verified ? 'DeepSeek连接成功，AI助教已经准备就绪。请点击保存配置。' : config ? 'DeepSeek连接成功，AI助教已经准备就绪。' : '尚未配置AI模型，请填写自己的DeepSeek API Key。'}</p>
      {error && <p className="notice" role="alert">{error}</p>}
      <p className="subtle">测试连接会发出一次短请求，可能产生少量 API 调用费用。</p>
    </section>
    <section className="panel model-settings model-tutorial">
      <h2>如何获取 DeepSeek API Key？</h2>
      <ol>{tutorial.map((step, i) => <li key={i}>{step}</li>)}</ol>
      <p>API 调用费用由你的 DeepSeek 账号承担。价格、余额、用量和密钥申请规则以开放平台为准。</p>
      <a className="secondary" href="https://platform.deepseek.com/" target="_blank" rel="noreferrer">前往DeepSeek开放平台 <ExternalLink size={15}/></a>
    </section>
  </>
}
