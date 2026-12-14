import data from '../../content/curriculum.json' with { type: 'json' }

export const COURSE = 'csharp-fundamentals'
export const CATALOG = '1.0.0'
export const POLICY = '1.2'
export const SCHEMA = 2
export const modules = data.modules
export const defaultStart = data.defaultStartDate
export type Kind = 'lesson' | 'practice' | 'lab' | 'exam'
export interface Unit {
  id: string
  title: string
  kind: Kind
  moduleId: string
  week: number
  lessonId?: string
  minutes?: number
  scope?: string
}
export const units: Unit[] = modules.flatMap((m) =>
  m.weeks.flatMap((w) => {
    const base = { moduleId: m.id, week: w.absoluteWeek }
    const entries: Unit[] = []
    for (const lesson of w.lessons) {
      entries.push({
        ...base,
        kind: 'lesson',
        id: lesson.id,
        title: lesson.title,
        minutes: lesson.estimatedMinutes,
      })
      for (const task of lesson.practice)
        entries.push({ ...base, ...task, kind: 'practice', lessonId: lesson.id })
    }
    entries.push({
      ...base,
      kind: 'lab',
      id: w.lab.id,
      title: w.lab.title,
      minutes: w.lab.estimatedMinutes,
    })
    if (w.number === m.exam.week)
      entries.push({
        ...base,
        kind: 'exam',
        id: m.exam.id,
        title: m.exam.title,
        minutes: m.exam.minutes,
        scope: m.exam.scope,
      })
    return entries
  }),
)
export const byId = new Map(units.map((u) => [u.id, u]))
export function unit(id: string): Unit {
  const entry = byId.get(id)
  if (!entry) throw new Error('В программе нет ID ' + id)
  return entry
}
export const kinds: Record<Kind, string> = {
  lesson: 'Занятие',
  practice: 'Задача',
  lab: 'Лабораторная',
  exam: 'Экзамен',
}
