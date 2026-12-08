import type { Retrieval } from './knowledge-api'
import { useState } from 'react'

export const sample = '# 使用内置数据集拟合线性回归\nmodel <- lm(mpg ~ wt, data = mtcars)\nsummary(model)'
export const chapters = ['R 语言基础', '数据结构', '数据导入与清洗', '数据可视化', '描述性统计', '概率分布', '统计推断', '回归分析']
export const prompts = [
  { title: '如何理解 R 中的向量？', detail: '认识 R 的基础数据结构', code: 'scores <- c(85, 92, 78)\nmean(scores)', answer: '向量是一组同类型的值。用 c() 将值组合成向量后，可以直接对整个向量求均值，也可以用 scores[1] 取出第一个值。' },
  { title: '如何用 ggplot2 绘制散点图？', detail: '从数据到可视化', code: 'library(ggplot2)\nggplot(mtcars, aes(x = wt, y = mpg)) +\n  geom_point()', answer: 'aes() 指定变量和坐标轴的映射，geom_point() 将每行数据画成一个点。此示例需要预先安装 ggplot2。' },
  { title: '如何解读线性回归结果？', detail: '读懂系数、p 值和 R²', code: sample, answer: 'lm() 用公式 mpg ~ wt 描述响应变量与解释变量的关系。先看 wt 的系数方向，再看模型假设、置信区间和 R²。' },
  { title: '如何处理数据中的缺失值？', detail: '掌握 NA 与常用处理方法', code: 'x <- c(2, NA, 4)\nis.na(x)\nmean(x, na.rm = TRUE)', answer: '使用 is.na() 标记缺失值。na.rm = TRUE 让 mean() 在计算时跳过缺失值。解释结果时要考虑缺失机制。' },
]
export type Exchange = { question: string; example?: number | null; answer?: string; retrieval?: Retrieval }
export type Conversation = { id: string; messages: Exchange[] }
export type Activity = { id: string; kind: '问答' | '实验室' | '练习'; title: string; date: string; chatId?: string }
export function useStored<T>(key: string, initial: T) {
  const [value, setValue] = useState<T>(() => {
    try {
      const stored = localStorage.getItem('r-genius:' + key)
      return stored === null ? initial : JSON.parse(stored) as T
    } catch { return initial }
  })
  function update(next: T) {
    setValue(next)
    try { localStorage.setItem('r-genius:' + key, JSON.stringify(next)) } catch { /* Keep the current session usable. */ }
  }
  return [value, update] as const
}


