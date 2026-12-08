import { ModelRequired, useModel } from './model-session'
import { streamTutor } from './chat-api'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, BookOpen, CheckCircle2, FlaskConical, History as HistoryIcon, Sparkles, Target, Trash2, Upload } from 'lucide-react'
import { chapters, sample, type Activity, type Conversation, useStored } from './data'

type CopyText = (value: string) => Promise<void>
const REditor = lazy(() => import('./REditor'))

function Heading({ title, detail }: { title: string; detail: string }) {
  return <div className="page-heading"><h1>{title}</h1><p>{detail}</p></div>
}

const questions = [
  {type:'选择题',chapter:chapters[1],title:'以下哪个表达式返回长度为 3、没有维度属性的数值向量？', options:['c(1, 2, 3)','list(1, 2, 3)','matrix(1:3, ncol = 1)'],answer:0,explanation:'c() 合并同类型的元素，返回普通数值向量。list() 返回列表，matrix() 为向量添加维度属性。'},
  {type:'判断题',chapter:chapters[4],title:'默认情况下，对包含 NA 的数值向量调用 mean() 会返回 NA。',options:['正确','错误'],answer:0,explanation:'mean() 的 na.rm 默认是 FALSE。设为 TRUE 可以在计算时排除缺失值。'},
  {type:'代码题',chapter:chapters[7],title:'使用 mtcars 数据拟合 mpg 对 wt 的线性回归，并查看结果摘要。',options:[],answer:0,explanation:sample},
]
export function Practice({openCode,log}:{openCode:(code:string)=>void;log:(q:string)=>void}) {
  const { config } = useModel()
  const [lesson, setLesson] = useState('')
  const [lessonError, setLessonError] = useState('')
  const [explaining, setExplaining] = useState(false)
  const lessonTask = useRef<AbortController | null>(null)
  useEffect(() => () => lessonTask.current?.abort(), [])
  const [index,setIndex]=useState(0)
  const [choice,setChoice]=useState<number>()
  const [submitted,setSubmitted]=useState(false)
  const [draft,setDraft]=useStored('practice-code','')
  const q=questions[index]
  function select(i:number) {
    lessonTask.current?.abort()
    lessonTask.current = null
    setExplaining(false)
    setLesson('')
    setLessonError('')
    setIndex(i)
    setChoice(undefined)
    setSubmitted(false)
  }
  async function explain() {
    if (!config || lessonTask.current) return
    const task = new AbortController()
    lessonTask.current = task
    setExplaining(true)
    setLesson('')
    setLessonError('')
    const prompt = '请用中文讲解这道 R 练习及参考答案。题目：' + q.title +
      '\n参考答案：' + (q.options[q.answer] ?? q.explanation) +
      '\n参考解析：' + q.explanation
    try {
      await streamTutor(config.key, prompt, [], 'ask', task.signal, text => {
        if (!task.signal.aborted) setLesson(text)
      }, () => {})
    } catch (failure) {
      if (!task.signal.aborted) setLessonError(failure instanceof Error ? failure.message : '讲解失败，请重试。')
    } finally {
      if (lessonTask.current === task) {
        lessonTask.current = null
        setExplaining(false)
      }
    }
  }
  function submit() { setSubmitted(true);log(q.title) }
  return <><Heading title="智能练习" detail="使用预设课程题目复习知识点，提交后查看答案解析。"/><div className="practice-grid"><aside className="panel chapter-list"><h2>示例题库</h2>{questions.map((item,i)=><button key={item.type} aria-pressed={index===i} className={index===i?'selected':''} onClick={()=>select(i)}><Target size={16}/>{item.type} · {item.chapter}</button>)}</aside><section className="panel question"><div className="actions"><span className="demo-badge">预设演示</span><span className="subtle">{q.chapter} · {q.type}</span></div><h2>{q.title}</h2>{q.options.length ? <fieldset className="options"><legend className="sr-only">选择答案</legend>{q.options.map((option,i)=><label className={choice===i?'checked':''} key={option}><input type="radio" name="answer" checked={choice===i} disabled={submitted} onChange={()=>setChoice(i)}/>{option}</label>)}</fieldset> : <><Suspense fallback={<div className="editor-loading" role="status">正在加载编辑器…</div>}><REditor label="练习代码编辑器" height="170px" value={draft} onChange={setDraft}/></Suspense><p className="subtle">代码判分尚未接入，可以编辑草稿和查看参考答案。</p></>}
    <div className="actions question-actions"><button className="primary" disabled={submitted||(q.options.length>0&&choice===undefined)} onClick={submit}>{q.options.length?'提交答案':'查看参考代码'}</button>{!q.options.length&&<button className="secondary" disabled={!draft.trim()} onClick={()=>openCode(draft)}>在实验室打开草稿 <ArrowRight size={16}/></button>}{submitted&&<button className="text-button" onClick={()=>select((index+1)%questions.length)}>下一题 <ArrowRight size={16}/></button>}</div>
    {submitted&&<div className="answer" role="status"><b><CheckCircle2 size={17}/>{q.options.length ? (choice===q.answer?'回答正确':'正确答案：'+q.options[q.answer]) : '参考代码'}</b>{q.options.length ? <p>{q.explanation}</p> : <pre>{q.explanation}</pre>}
      {config ? <button className="secondary" onClick={explain} disabled={explaining}>{explaining ? '正在讲解…' : 'AI 讲解'}</button> : <ModelRequired/>}
      {lesson && <p className="practice-ai-answer">{lesson}</p>}
      {lessonError && <p role="alert">{lessonError}</p>}
    </div>}</section></div></>
}

export function History({activity,threads}:{activity:Activity[];threads:Conversation[]}) {
  const [filter,setFilter]=useState('全部')
  const filtered=activity.filter(a=>filter==='全部'||filter===a.kind)
  return <><Heading title="学习中心" detail="回顾这个浏览器中的对话、实验室运行和练习记录。"/><div className="stats">{([{kind:'问答',icon:Sparkles},{kind:'实验室',icon:FlaskConical},{kind:'练习',icon:Target}] as const).map(({kind,icon:Icon})=><button className="panel stat" key={kind} onClick={()=>setFilter(kind)}><span className="tile-icon purple"><Icon size={20}/></span><span>{kind}<strong>{activity.filter(a=>a.kind===kind).length}</strong></span></button>)}</div><section className="panel history"><div className="tabs">{['全部','问答','实验室','练习'].map(f=><button key={f} aria-pressed={filter===f} className={f===filter?'selected':''} onClick={()=>setFilter(f)}>{f}</button>)}</div>{filtered.length ? <ul>{filtered.map(a=>{const thread=threads.find(t=>a.chatId ? t.id===a.chatId : t.messages.some(m=>m.question===a.title));const path=a.kind==='实验室'?'/lab':a.kind==='练习'?'/practice':thread?'/tutor?chat='+thread.id:'/tutor';return <li key={a.id}><Link to={path}><span><b>{a.title}</b><small>{a.kind} · {new Date(a.date).toLocaleString('zh-CN')}</small></span><ArrowRight size={16}/></Link></li>})}</ul> : <div className="empty"><HistoryIcon size={27}/><b>暂无{filter==='全部'?'学习':filter}记录</b><Link className="text-button" to="/">探索学习工具 <ArrowRight size={16}/></Link></div>}</section></>
}
