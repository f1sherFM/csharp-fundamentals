import { readFileSync } from 'node:fs'
import { describe, it, expect } from 'vitest'
import { units, modules, unit, byId } from '../src/domain/catalog'
import { assess, result, mark, modulePoints, displayScore } from '../src/domain/assessment'
import { calendarWeek, deadline, addSevenDays, localInput, toUTC } from '../src/domain/calendar'
import { createCourse } from '../src/domain/course'
import { prepareManual } from '../src/application/changes'
import { at, profile, record, review, start, task, submit, now, copied, retry } from './fixtures'
import type { Operation } from '../src/domain/contracts'

describe('Каталог и формулы', () => {
  it('222 уникальные работы, 8/24/4/1 в модуле и по три задачи на урок', () => {
    expect(units).toHaveLength(222)
    expect(byId.size).toBe(222)
    expect(modules).toHaveLength(6)
    const syllabus = readFileSync('docs/SYLLABUS.md', 'utf8')
    for (const u of units) {
      expect(syllabus).toContain(u.id)
      if (u.kind === 'lesson') expect(units.filter((r) => r.lessonId === u.id)).toHaveLength(3)
      if (u.kind === 'practice') expect(unit(u.lessonId!).kind).toBe('lesson')
    }
    for (const m of modules) {
      expect(
        ['lesson', 'practice', 'lab', 'exam'].map(
          (kind) => units.filter((u) => u.kind === kind && u.moduleId === m.id).length,
        ),
      ).toEqual([8, 24, 4, 1])
    }
  })
  it('пустой профиль без фиктивных оценок', () => {
    const r = assess(profile(), now)
    expect(r.totals).toMatchObject({ passed: 0, total: 222, due: 0, waiting: 0, debts: 0 })
    expect(r.next?.id).toBe('M01-L01')
    expect(r.finalScore).toBeNull()
    expect(r.rows.every((row) => row.score === null)).toBe(true)
  })
  it('проверяет веса и пороги до округления', () => {
    expect(modulePoints(2400, 400, 100, 37)).toBe(100)
    expect(modulePoints(1920, 360, 70, 0)).toBe(72.5)
    expect(modulePoints(0, 0, 0, 1)).toBe(10 / 37)
    expect(displayScore(59.99)).toBe('60,0')
    expect([59.99, 60, 74.99, 75, 89.99, 90].map(mark)).toEqual([
      'Не сдан',
      'Удовлетворительно',
      'Удовлетворительно',
      'Хорошо',
      'Хорошо',
      'Отлично',
    ])
  })
  const complete: Operation[] = units.map((u) =>
    u.kind === 'lesson'
      ? {
          op: 'review_attempt',
          itemId: u.id,
          attemptId: crypto.randomUUID(),
          outcome: 'passed',
          score: null,
          submittedAt: now,
          reviewedAt: now,
          substantive: true,
          verification: 'self_report',
          feedback: 'Контрольный пример',
        }
      : review({ itemId: u.id }),
  )
  it('все модули, 222 зачёта, средний балл курса', () => {
    const r = assess(record(profile(), ...complete), at)
    expect(r.totals.passed).toBe(222)
    expect(r.reports.every((m) => m.credited && m.timely === 37)).toBe(true)
    expect(r.credited).toBe(true)
    expect(r.finalScore).toBe(100)
    expect(r.next).toBeUndefined()
  })
  it.each([
    [575, false],
    [576, true],
  ] as const)('порог 60 при 37 поздних зачётах, надбавка %i', (gain, credited) => {
    let extra: number = gain
    const late: Operation[] = complete.slice(0, 37).map((op) => {
      if (op.op !== 'review_attempt') throw new Error('В примере ожидается проверка')
      const times = { submittedAt: at, reviewedAt: at }
      if (op.score === null) return { ...op, ...times }
      const kind = unit(op.itemId).kind
      const bonus = kind === 'practice' ? Math.min(extra, 40) : 0
      extra -= bonus
      const rubric =
        kind === 'lab' ? { ...op.rubric, correctness: 0 } : { ...op.rubric, correctness: 10 + bonus }
      return { ...op, ...times, score: 60 + bonus, rawScore: 60 + bonus, rubric }
    })
    const summary = assess(record(profile(), ...late), at)
    const m = summary.reports[0]
    expect(displayScore(m.score)).toBe('60,0')
    expect(m).toMatchObject({ passed: 37, timely: 0, final: true, credited })
    expect(summary.active.id).toBe(credited ? 'M02' : 'M01')
    expect(summary.next?.id).toBe(credited ? 'M02-L01' : 'M01-EXAM')
  })
  it('высокий средний не закрывает долг, блокировка следующего модуля', () => {
    const r = assess(
      record(profile(), ...complete.filter((o) => 'itemId' in o && o.itemId !== task)),
      at,
    )
    expect(r.reports[0].score).toBeGreaterThan(98)
    expect(r.reports[1]).toMatchObject({ score: 100, previousPassed: false })
    expect(r.reports.every((m) => !m.credited)).toBe(true)
    expect(r.debts.map((u) => u.id)).toEqual([task])
  })
  it('учитывает последнюю итоговую оценку, а не максимум и не rawScore', () => {
    const s = record(
      profile(),
      review(),
      review({ assistance: 'substantial', score: 85 }),
      submit(review({ variantId: 'new', assistance: 'substantial' })),
    )
    const report = assess(s, at)
    expect(report.index.get(task)?.score).toBe(85)
    expect(report.active.score).toBe(modulePoints(85, 0, 0, 0))
  })
})

describe('Календарь', () => {
  const due = '2026-12-20T23:59:59.999Z'
  it('последняя миллисекунда недели, смена года и конец курса', () => {
    expect(deadline(start, 1)).toBe(due)
    expect(assess(profile(), due).debts).toHaveLength(0)
    expect(assess(profile(), '2026-12-21T00:00:00Z').debts).toHaveLength(9)
    expect(deadline(start, 3)).toBe('2027-01-03T23:59:59.999Z')
    expect(deadline(start, 24)).toBe('2027-05-30T23:59:59.999Z')
    expect(calendarWeek(start, '2026-12-13T23:59:59Z')).toBe(0)
  })
  it('выбор понедельника и пересчёт до старта', () => {
    expect(() => createCourse({ ...start, startDate: '2026-12-15' })).toThrow()
    expect(() => createCourse({ ...start, timezone: '+04:00' })).toThrow()
    const op = { op: 'configure_course', startDate: '2026-12-21', timezone: 'Asia/Kolkata' } as const
    const s = prepareManual(profile(), [op], 'Выбор старта', '2026-12-05T00:00:00Z').after
    expect(s.items[task].originalDueAt).toBe('2026-12-27T18:29:59.999Z')
    expect(() => prepareManual(profile(), [op], 'Поздняя смена', now)).toThrow()
  })
  it('DST — календарные недели и 7 локальных дней', () => {
    const timezone = 'America/New_York'
    const spring = { startDate: '2027-03-08', timezone }
    expect(deadline(spring, 1)).toBe('2027-03-15T03:59:59.999Z')
    expect(deadline({ ...spring, startDate: '2027-11-01' }, 1)).toBe('2027-11-08T04:59:59.999Z')
    expect(addSevenDays('2027-03-10T12:00:00Z', timezone)).toBe(Date.parse('2027-03-17T11:00:00Z'))
    expect(() => toUTC('2027-03-14T02:05', timezone)).toThrow()
    expect(() => toUTC('2027-11-07T01:05', timezone)).toThrow()
    expect(localInput('2027-03-15T03:59:00Z', timezone)).toBe('2027-03-14T23:59:00')
  })
  it('перенос сохраняет оригинал и требует основания', () => {
    const op = { op: 'set_deadline', itemId: task, dueAt: at, reason: 'Согласован перенос' } as const
    const moved = record(profile(), op)
    expect(moved.items[task]).toMatchObject({
      originalDueAt: due,
      effectiveDueAt: at,
      transfers: [{ reason: op.reason, from: due }],
    })
    expect(result(moved, unit(task), at).debt).toBe(false)
    expect(() => record(profile(), { ...op, reason: ' ' })).toThrow()
    expect(() => record(moved, op)).toThrow()
  })
  const returned = '2026-12-22T11:00:00Z',
    boundary = '2026-12-29T11:00:00Z'
  const first = review({ submittedAt: due, reviewedAt: returned, outcome: 'revision_required' })
  it('поздняя проверка не штрафует, возврат открывает долг', () => {
    const pending = record(profile(), submit(first))
    expect(result(pending, unit(task), at)).toMatchObject({ debt: false, awaiting: true })
    expect(result(record(pending, { ...first, outcome: 'passed' }), unit(task), at).timely).toBe(true)
    expect(result(record(pending, first), unit(task), at)).toMatchObject({
      debt: true,
      graceUntil: Date.parse(boundary),
    })
  })
  it.each([
    [boundary, true],
    ['2026-12-29T11:00:00.001Z', false],
  ] as const)('повторные возвраты, исправление %s', (submittedAt, timely) => {
    const second = review({
      submittedAt,
      reviewedAt: '2026-12-30T10:00:00Z',
      outcome: 'revision_required',
    })
    const last = review({ submittedAt: '2027-01-06T10:00:00Z', reviewedAt: at })
    const s = record(profile(), first, second, last)
    expect(result(s, unit(task), at)).toMatchObject({ timely, passed: true })
  })
  it('пустая сдача и списывание не дают отсрочки', () => {
    for (const f of [
      { ...first, substantive: false },
      copied({ submittedAt: due, reviewedAt: returned }),
    ]) {
      const s = record(
        profile(),
        f,
        retry(f, f.assistance === 'confirmed_copy' ? 74 : 100, {
          submittedAt: boundary,
          reviewedAt: at,
        }),
      )
      expect(result(s, unit(task), at).timely).toBe(false)
    }
  })
})
