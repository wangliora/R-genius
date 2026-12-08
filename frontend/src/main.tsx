import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Link, NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { Activity as ActivityIcon, ArrowRight, BookOpen, ChevronRight, CircleHelp, Code2, FlaskConical, House, Menu, MessageSquare, Plus, Settings2, Sparkles, Target, X } from 'lucide-react'
import { type Activity, type Conversation, prompts, sample, useStored } from './data'
import { Tutor } from './Tutor'
import { Lab } from './Lab'
import { Library } from './Library'
import { Practice, History } from './pages'
import { ModelSettings } from './ModelSettings'
import { MODEL_PATH, ModelProvider, ModelRequired, useModel } from './model-session'
import './styles.css'

const navigation = [
  { to: '/', label: '工作台', icon: House },
  { to: '/tutor', label: 'AI 智能问答', icon: MessageSquare },
  { to: '/lab', label: 'R 代码实验室', icon: FlaskConical },
  { to: '/knowledge', label: '课程知识库', icon: BookOpen },
  { to: '/practice', label: '智能练习', icon: Target },
  { to: MODEL_PATH, label: '模型配置', icon: Settings2 },
  { to: '/activity', label: '学习中心', icon: ActivityIcon },
]

function Home({ ask }: { ask: (question: string) => void }) {
  const { config } = useModel()
  const tools = [
    { to: '/tutor', label: 'AI 智能问答', detail: '理解 R 语法和统计概念，从一个问题开始。', icon: MessageSquare, tone: 'purple' },
    { to: '/tutor?mode=code', label: 'R 代码生成', detail: '把分析思路转化为带中文注释的 R 代码。', icon: Code2, tone: 'blue' },
    { to: '/lab', label: 'R 代码实验室', detail: '编辑 R 脚本，查看输出与运行状态。', icon: FlaskConical, tone: 'mint' },
    { to: '/lab#diagnosis', label: '错误诊断', detail: '定位代码问题，理解原因和修改方法。', icon: CircleHelp, tone: 'amber' },
    { to: '/knowledge', label: '课程知识库', detail: '按章节查找 R 语言课程资料和概念。', icon: BookOpen, tone: 'blue' },
    { to: '/practice', label: '智能练习', detail: '通过选择题、判断题与代码题巩固知识。', icon: Target, tone: 'purple' },
  ]
  return <>
    {!config && <ModelRequired welcome/>}
    <section className="hero">
      <div className="hero-copy">
        <span className="hero-tag"><Sparkles size={14}/> R 语言学习工作台</span>
        <h1>让 R 语言学习<br/>从一个好问题开始<span>。</span></h1>
        <p>R-Genius 是你的 R 语言 AI 助教。<br className="desktop-break"/>从理解统计概念到编写分析代码，把每一步学明白。</p>
        <div className="actions"><Link className="primary hero-cta" to="/tutor">开始提问 <ArrowRight size={17}/></Link><Link className="hero-link" to="/lab"><Code2 size={18}/> 打开代码实验室</Link></div>
      </div>
      <div className="hero-art" aria-hidden="true">
        <div className="orbit orbit-one"/><div className="orbit orbit-two"/>
        <div className="hero-code">
          <div className="code-title"><i/><i/><i/><span>analysis.R</span></div>
          <div className="hero-code-body"><div><small>01</small><em># Explore your data</em></div><div><small>02</small><strong>model</strong> <b>&lt;-</b> <mark>lm</mark>(mpg ~ wt,</div><div><small>03</small>  data = mtcars)</div><div><small>04</small><mark>summary</mark>(model)</div></div>
        </div>
        <div className="art-r">R<span>.</span></div>
        <div className="art-spark"><Sparkles size={20}/></div>
      </div>
    </section>
    <section className="home-section"><div className="section-heading"><div><h2>学习工具</h2><p>从概念理解到动手分析，选择你现在需要的工具。</p></div></div>
      <div className="tool-grid">{tools.map(({to,label,detail,icon: Icon,tone}) => <Link className="tool-card" key={label} to={to}><span className={'tile-icon '+tone}><Icon size={21}/></span><ArrowRight className="tile-arrow" size={17}/><h3>{label}</h3><p>{detail}</p></Link>)}</div>
    </section>
    <section className="home-section prompt-section"><div className="section-heading"><div><h2>试着问问</h2><p>从 R 课程中的常见问题开始。</p></div></div><div className="prompt-grid">{prompts.map(p => <button className="prompt-row" key={p.title} onClick={() => ask(p.title)}><MessageSquare size={16}/><span><b>{p.title}</b><small>{p.detail}</small></span><ChevronRight size={16}/></button>)}</div></section>
  </>
}

function App() {
  const [drawer, setDrawer] = useState(false)
  const [notice, setNotice] = useState('')
  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(''), 3500)
    return () => window.clearTimeout(timer)
  }, [notice])
  const [code, setCode] = useStored('code', sample)
  const [threads, setThreads] = useStored<Conversation[]>('threads', [])
  const [activity, setActivity] = useStored<Activity[]>('activity', [])
  const location = useLocation()
  const navigate = useNavigate()
  useEffect(() => { if (!location.hash) window.scrollTo(0, 0) }, [location.pathname, location.hash])
  const path = location.pathname.replace(/\/$/, '') || '/'
  const current = navigation.find(item => item.to === path)
  function log(kind: Activity['kind'], title: string, chatId?: string) {
    setActivity([{ id: crypto.randomUUID(), kind, title, chatId, date: new Date().toISOString() }, ...activity].slice(0, 100))
  }
  function ask(question: string) { navigate('/tutor?' + new URLSearchParams({ question })) }
  function openCode(source: string) { setCode(source); navigate('/lab') }
  async function copy(value: string) {
    try { await navigator.clipboard.writeText(value); setNotice('已复制到剪贴板') }
    catch { setNotice('无法访问剪贴板，请选中文本后手动复制。') }
  }
  return <div className="shell">
    {drawer && <button className="overlay" aria-label="关闭导航" onClick={() => setDrawer(false)}/>}
    <aside className={'sidebar' + (drawer ? ' sidebar-open' : '')}>
      <Link to="/" className="brand" onClick={() => setDrawer(false)}><span className="brand-mark">R<span>.</span></span><span><strong>R-Genius</strong><small>YOUR INTELLIGENT R TUTOR</small></span></Link>
      <Link className="new-chat" to="/tutor" onClick={() => setDrawer(false)}><Plus size={18}/> 新建对话</Link>
      <nav aria-label="主导航"><p className="nav-caption">学习空间</p>{navigation.map(({to,label,icon: Icon}) => <NavLink key={to} to={to} end onClick={() => setDrawer(false)}><Icon size={19}/>{label}</NavLink>)}</nav>
      {threads.length > 0 && <div className="recent"><p className="nav-caption">最近对话</p>{threads.slice(0, 4).map(t => <Link key={t.id} to={'/tutor?chat='+t.id} onClick={() => setDrawer(false)}><MessageSquare size={14}/><span>{t.messages[0]?.question}</span></Link>)}</div>}
      <div className="sidebar-footer"><span className="avatar">R</span><span><strong>本地学习空间</strong><small>记录保存在当前浏览器</small></span></div>
    </aside>
    <div className="frame">
      <header className="topbar"><div className="breadcrumbs"><button className="icon-button menu-button" aria-label="打开导航" onClick={() => setDrawer(true)}><Menu size={22}/></button><span>学习空间</span><ChevronRight size={14}/><strong>{current?.label ?? '页面'}</strong></div><span className="demo-badge"><i/> {path === '/tutor' ? 'AI 问答' : '本地学习空间'}</span></header>
      <main className={'main ' + (path === '/tutor' ? 'tutor-main' : '')}>
        <Routes>
          <Route path="/" element={<Home ask={ask}/>}/>
          <Route path="/tutor" element={<Tutor key={location.key} threads={threads} save={setThreads} log={(q, id) => log('问答', q, id)} copy={copy} openCode={openCode}/>}/>
          <Route path="/lab" element={<Lab code={code} setCode={setCode} copy={copy} log={title => log('实验室', title)}/>}/>
          <Route path="/knowledge" element={<Library/>}/>
          <Route path="/practice" element={<Practice openCode={openCode} log={q => log('练习',q)}/>}/>
          <Route path={MODEL_PATH} element={<ModelSettings/>}/>
          <Route path="/activity" element={<History activity={activity} threads={threads}/>}/>
          <Route path="*" element={<section className="panel"><h1>找不到此页面</h1><Link className="primary" to="/">返回工作台</Link></section>}/>
        </Routes>
      </main>
    </div>
    {notice && <div className="toast" role="status">{notice}<button className="icon-button" aria-label="关闭通知" onClick={() => setNotice('')}><X size={17}/></button></div>}
  </div>
}
createRoot(document.getElementById('root')!).render(<StrictMode><BrowserRouter><ModelProvider><App/></ModelProvider></BrowserRouter></StrictMode>)
