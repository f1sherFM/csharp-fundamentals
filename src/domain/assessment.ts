import { calendarWeek, addSevenDays } from './calendar'
import { modules, units, type Unit, type Kind } from './catalog'
import type { CourseState, Item } from './contracts'
import { history, permanent, type AttemptView } from './integrity'

function timelyChain(views: AttemptView[], due: number, zone: string) {
  let eligible = false
  let returned: string | null = null
  for (const view of views) {
    const submitted = Date.parse(view.attempt.submittedAt)
    eligible =
      view.substantive &&
      (submitted <= due || (eligible && returned !== null && submitted <= addSevenDays(returned, zone)))
    returned = view.outcome === 'revision_required' ? view.attempt.reviewedAt : null
  }
  return eligible
}

function assessUnit(u: Unit, item: Item, now: number, zone: string) {
  const attempts = history(u.kind, item)
  const latest = attempts.at(-1)
  const lastGrade = attempts.findLast((a) => a.score !== null)
  const due = Date.parse(item.effectiveDueAt)
  const expired = due < now
  const passed = item.status === 'passed'
  const eligible = timelyChain(attempts, due, zone)
  const awaiting = item.status === 'submitted'
  const debt = expired && !passed && !(awaiting && eligible)
  return {
    ...u,
    item,
    attempts,
    latest,
    score: lastGrade?.score ?? null,
    permanentCap: permanent(attempts),
    due,
    expired,
    passed,
    awaiting,
    debt,
    timely: passed && eligible,
    graceUntil:
      eligible && latest?.outcome === 'revision_required' && latest.attempt.reviewedAt
        ? addSevenDays(latest.attempt.reviewedAt, zone)
        : null,
  }
}
export type Result = ReturnType<typeof assessUnit>
export function result(state: CourseState, u: Unit, now: string) {
  return assessUnit(u, state.items[u.id], Date.parse(now), state.timezone)
}

export function counts(rows: Result[]) {
  const passed = rows.filter((u) => u.passed).length
  const timely = rows.filter((u) => u.timely).length
  const due = rows.filter((u) => u.expired)
  return {
    passed,
    total: rows.length,
    timely,
    due: due.length,
    timelyDue: due.filter((u) => u.timely).length,
    debts: rows.filter((u) => u.debt).length,
    waiting: rows.filter((u) => u.awaiting).length,
  }
}
export function mark(score: number) {
  return score >= 90 ? 'Отлично' : score >= 75 ? 'Хорошо' : score >= 60 ? 'Удовлетворительно' : 'Не сдан'
}
export function displayScore(value: number | null) {
  return value === null
    ? '—'
    : value.toLocaleString('ru-RU', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
}

// A common denominator keeps exact thresholds independent of floating point summation.
const denominator = 24 * 100 * 37
export function modulePoints(practiceSum: number, labSum: number, exam: number, timely: number) {
  return (
    (25 * practiceSum * 37 + 35 * labSum * 6 * 37 + 30 * exam * 24 * 37 + 10 * timely * 2400) /
    denominator
  )
}
function moduleReport(m: (typeof modules)[number], rows: Result[], previousPassed: boolean) {
  const totals = counts(rows)
  const ofKind = (kind: Kind) => rows.filter((r) => r.kind === kind)
  const practices = ofKind('practice'),
    labs = ofKind('lab'),
    lessons = ofKind('lesson'),
    exam = ofKind('exam')[0]
  const sum = (items: Result[]) => items.reduce((n, r) => n + (r.score ?? 0), 0)
  const score = modulePoints(sum(practices), sum(labs), exam.score ?? 0, totals.timely)
  const blockers: string[] = []
  if (!previousPassed) blockers.push('Не зачтён предыдущий модуль')
  if (score < 60) blockers.push('Набрано меньше 60 баллов')
  if (!exam.passed || (exam.score ?? 0) < 60) blockers.push('Нет зачёта экзамена от 60 баллов')
  for (const [name, list] of [
    ['Занятия', lessons],
    ['Задачи', practices],
    ['Лабораторные', labs],
  ] as const) {
    const n = list.filter((r) => !r.passed).length
    if (n) blockers.push(name + ' без зачёта — ' + n + ' из ' + list.length)
  }
  return {
    ...m,
    rows,
    ...totals,
    score,
    blockers,
    previousPassed,
    credited: blockers.length === 0,
    final: totals.passed === totals.total || (totals.due === totals.total && !totals.waiting),
    components: {
      practice: (25 * sum(practices)) / 2400,
      lab: (35 * sum(labs)) / 400,
      exam: (30 * (exam.score ?? 0)) / 100,
      timing: (10 * totals.timely) / 37,
    },
  }
}

export function assess(state: CourseState, now: string) {
  const rows = units.map((u) => result(state, u, now))
  const index = new Map(rows.map((r) => [r.id, r]))
  const reports: ReturnType<typeof moduleReport>[] = []
  for (const m of modules)
    reports.push(
      moduleReport(
        m,
        rows.filter((r) => r.moduleId === m.id),
        reports.at(-1)?.credited ?? true,
      ),
    )
  const active = reports.find((r) => !r.credited) ?? reports[reports.length - 1]
  const ordered = rows.filter((r) => !r.passed).sort((a, b) => a.due - b.due)
  const debts = ordered.filter((r) => r.debt)
  const week = calendarWeek(state, now)
  const focusWeek = Math.max(1, Math.min(24, week))
  const weekly = rows.filter((r) => r.week === focusWeek)
  const recommended = state.nextAction ? index.get(state.nextAction) : undefined
  const open = ordered.filter((r) => !r.awaiting)
  // All 37 units can pass individually but the weighted total can still be below 60.
  // Prefer a retake with room to improve, accounting for the permanent cap on that ID.
  const potential = (r: Result) => {
    const weight = r.kind === 'exam' ? 30 : r.kind === 'lab' ? 35 / 4 : 25 / 24
    return r.score === null ? 0 : (r.permanentCap - r.score) * weight
  }
  const retake =
    !active.credited && active.passed === active.total
      ? active.rows.filter((r) => potential(r) > 0).sort((a, b) => potential(b) - potential(a))[0]
      : undefined
  const next =
    open.find((r) => r.debt) ??
    open.find((r) => r.item.status === 'revision_required') ??
    retake ??
    (recommended && !recommended.passed && !recommended.awaiting ? recommended : undefined) ??
    open[0] ??
    ordered[0]
  const upcoming = ordered.filter((r) => !r.expired && !r.awaiting)
  const nextLesson = open.find((r) => r.kind === 'lesson')
  const credited = reports.every((r) => r.credited)
  return {
    rows,
    index,
    reports,
    week,
    focusWeek,
    weekly,
    debts,
    active,
    upcoming,
    next,
    nextLesson,
    credited,
    totals: counts(rows),
    finalScore: reports.every((r) => r.final)
      ? reports.reduce((n, m) => n + m.score, 0) / reports.length
      : null,
  }
}
export type Report = ReturnType<typeof assess>
export type ModuleReport = Report['reports'][number]
