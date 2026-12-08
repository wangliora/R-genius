import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'

export const MODEL_PATH = '/settings/model'
export const KEY_REQUIRED = '请先配置你自己的 DeepSeek API Key，才能使用AI助教功能。'
export const KEY_HEADER = 'X-DeepSeek-Key'
type Config = { key: string; model: string }
const ModelContext = createContext<{ config: Config | null; setConfig: (config: Config | null) => void } | null>(null)

export function ModelProvider({ children }: { children: ReactNode }) {
  const [config, setConfig] = useState<Config | null>(null)
  useEffect(() => {
    function clear() { setConfig(null) }
    window.addEventListener('pagehide', clear)
    window.addEventListener('pageshow', clear)
    return () => {
      window.removeEventListener('pagehide', clear)
      window.removeEventListener('pageshow', clear)
    }
  }, [])
  return <ModelContext.Provider value={{ config, setConfig }}>{children}</ModelContext.Provider>
}

export function useModel() {
  const value = useContext(ModelContext)
  if (!value) throw new Error('Missing model provider')
  return value
}

export function ModelRequired({ welcome = false }: { welcome?: boolean }) {
  return <div className="notice model-notice">
    <span>{welcome ? '欢迎使用 R-Genius。配置自己的 DeepSeek API Key 后，即可使用 AI 助教。' : KEY_REQUIRED}</span>
    <Link className="secondary" to={MODEL_PATH}>立即配置</Link>
  </div>
}

export function keyHeaders(key: string) {
  if (!window.isSecureContext) throw new Error('请通过 HTTPS 使用 DeepSeek API Key。')
  return { [KEY_HEADER]: key }
}
