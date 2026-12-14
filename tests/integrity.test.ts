import { describe, it, expect } from 'vitest'
import { prepareManual, preparePatch, confirmChange } from '../src/application/changes'
import { unit } from '../src/domain/catalog'
import { result } from '../src/domain/assessment'
import { history } from '../src/domain/integrity'
import { backup, previewRestore } from '../src/application/backup'
import { at, copied, exam, lab, patch, profile, record, retry, review, submit, task } from './fixtures'

describe('Политика 1.2', () => {
  const rubric96 = { correctness: 46, edgeCases: 20, readability: 15, understanding: 15 }
  const failed = {
    outcome: 'not_demonstrated' as const,
    evidence: 'Не смог объяснить результат, требуется повторная защита',
  }
  it.each(['independent', 'conceptual', 'substantial'] as const)('96, %s', (assistance) => {
    const score = assistance === 'substantial' ? 85 : 96
    const r = review({ assistance, score, rawScore: 96, rubric: rubric96 })
    expect(record(profile(), r).items[task].status).toBe('passed')
  })
  it('существенная помощь — восстановление 96 только с новым вариантом', () => {
    const first = review({ assistance: 'substantial', score: 85 })
    const second = retry(first, 96, { rawScore: 96, rubric: rubric96 })
    expect(() => record(profile(), first, { ...second, variantId: first.variantId })).toThrow(
      'новый вариант',
    )
    expect(record(profile(), first, second).items[task].attempts.at(-1)?.score).toBe(96)
  })
  it.each([
    ['full_solution', 85],
    ['confirmed_copy', 74],
  ] as const)('постоянный предел %s', (assistance, cap) => {
    const first = copied({ assistance })
    const next = retry(first, cap, { rawScore: 96, rubric: rubric96 })
    const third = retry(next, cap)
    const state = record(profile(), first, next, third, review({ itemId: 'M01-P02' }))
    expect(history('practice', state.items[task]).map((v) => v.score)).toEqual([59, cap, cap])
    expect(result(state, unit(task), at).permanentCap).toBe(cap)
    expect(result(state, unit('M01-P02'), at).permanentCap).toBe(100)
    expect(() => record(state, retry(third, cap + 1))).toThrow('score')
    expect(previewRestore(JSON.parse(JSON.stringify(backup(state)))).state).toEqual(state)
  })
  it('40 остаётся 40, завышение до 59 невозможно в обоих каналах', () => {
    const weak = copied({
      rubric: { correctness: 40, edgeCases: 0, understanding: 0, readability: 0 },
      rawScore: 40,
      score: 40,
    })
    expect(record(profile(), weak).items[task].attempts[0].score).toBe(40)
    const elevated = { ...weak, score: 59 }
    expect(() => record(profile(), elevated)).toThrow('40')
    expect(() => preparePatch(profile(), patch(profile(), elevated), at)).toThrow('40')
  })
  it('провал защиты не классифицируется как списывание', () => {
    const first = review({ defense: failed, score: 59, outcome: 'revision_required' })
    const state = record(profile(), first)
    expect(result(state, unit(task), at).permanentCap).toBe(100)
    expect(() => record(state, review())).toThrow('новый вариант')
    expect(record(state, retry(first, 100)).items[task].status).toBe('passed')
  })
  it.each([task, lab, exam])('проверяет защиту и доказательства для %s', (itemId) => {
    const r = review({ itemId })
    const validate = (defense: unknown) =>
      preparePatch(profile(), { ...patch(profile()), operations: [{ ...r, defense }] }, at)
    expect(() => validate(undefined)).toThrow()
    expect(() => validate({ ...failed, outcome: 'pending' })).toThrow()
    expect(() => validate({ ...failed, evidence: ' ' })).toThrow()
    expect(() => validate(failed)).toThrow()
    expect(() => record(profile(), { ...r, assistanceEvidence: ' ' })).toThrow()
    expect(record(profile(), submit(r)).items[itemId].status).toBe('submitted')
  })
  it('подтверждение факта списывания обязательно отдельно от защиты и полномочий', () => {
    const first = copied({ itemId: lab })
    const plan = preparePatch(profile(), patch(profile(), first), at)
    expect(() => confirmChange(plan, { admin: true, practical: true })).toThrow('Списание подтверждено')
    expect(() => confirmChange(plan, { copy: true })).toThrow('практической')
    const done = confirmChange(plan, { copy: true, practical: true })
    expect(done.items[lab].status).toBe('revision_required')
    const manual = prepareManual(profile(), [submit(first)], 'Сообщение студента', at)
    expect(() => confirmChange(manual)).toThrow('Списание подтверждено')
    const prior = review()
    const corrected = prepareManual(
      record(profile(), prior),
      [
        {
          op: 'correct_integrity',
          itemId: task,
          attemptId: prior.attemptId,
          correctedAssistance: 'confirmed_copy',
          reason: 'Исправление',
          evidence: 'Признание',
        },
      ],
      'Исправление',
      at,
    )
    expect(() => confirmChange(corrected, { admin: true })).toThrow('Списание подтверждено')
    expect(() => confirmChange(corrected, { copy: true })).toThrow('администратор')
    expect(confirmChange(corrected, { admin: true, copy: true }).items[task].status).toBe(
      'revision_required',
    )
  })
  it('защита не отменяет списывание, содержательность запрещена', () => {
    expect(() => record(profile(), copied({ outcome: 'passed' }))).toThrow()
    expect(() => record(profile(), copied({ substantive: true }))).toThrow()
    expect(() => record(profile(), copied({ score: 0 }))).toThrow()
  })
  it('обязательны новая задача и корректная ссылка, включая повторный экзамен', () => {
    const first = copied(),
      next = retry(first)
    expect(() => record(profile(), first, { ...next, replacesAttemptId: undefined })).toThrow(
      'replacesAttemptId',
    )
    expect(() => record(profile(), first, { ...next, replacesAttemptId: crypto.randomUUID() })).toThrow()
    expect(() =>
      record(profile(), first, submit({ ...next, variantId: first.variantId.toUpperCase() })),
    ).toThrow()
    expect(() =>
      record(profile(), first, next, retry(next, 74, { variantId: first.variantId })),
    ).toThrow()
    expect(() => record(profile(), review({ itemId: exam }), review({ itemId: exam }))).toThrow()
  })
  it('заявленную помощь нельзя снять проверкой, постоянный предел действует при импорте', () => {
    const first = copied()
    const pending = record(profile(), submit(first))
    expect(() => record(pending, review({ attemptId: first.attemptId }))).toThrow('апелляция')
    const s = record(pending, first)
    expect(() => preparePatch(s, patch(s, retry(first, 100)), at)).toThrow('74')
    expect(() => record(s, retry(first, 74, { assistance: 'substantial' }))).toThrow('самостоятельная')
  })
  it('порог 60 по рубрике, можно вернуть на доработку с высоким баллом', () => {
    const r = review({ score: 60, rawScore: 60, rubric: { ...rubric96, correctness: 10 } })
    expect(record(profile(), r).items[task].status).toBe('passed')
    expect(() =>
      record(profile(), { ...r, score: 59, rawScore: 59, rubric: { ...rubric96, correctness: 9 } }),
    ).toThrow()
    expect(record(profile(), review({ outcome: 'revision_required' })).items[task].status).toBe(
      'revision_required',
    )
  })
  it('запрещает превышение веса и подмену суммы', () => {
    expect(() =>
      record(profile(), review({ rubric: { ...rubric96, correctness: 51, edgeCases: 19 } })),
    ).toThrow('50')
    expect(() => record(profile(), review({ itemId: lab, rubric: rubric96 }))).toThrow('40')
    expect(() => record(profile(), review({ rubric: rubric96 }))).toThrow('rawScore')
  })
  it('отдельная апелляция пересчитывает потолок, не зачитывает провал задним числом', () => {
    const first = copied({ defense: failed }),
      state = record(profile(), first)
    const appeal = {
      op: 'correct_integrity',
      itemId: task,
      attemptId: first.attemptId,
      correctedAssistance: 'independent',
      reason: 'Ошибка классификации',
      evidence: 'Представлены исходники и объяснение',
    } as const
    const plan = prepareManual(state, [appeal], appeal.reason, at)
    expect(() => confirmChange(plan, { admin: false })).toThrow()
    const corrected = confirmChange(plan, { admin: true })
    expect(corrected.items[task].attempts).toEqual(state.items[task].attempts)
    expect(corrected.auditLog[1].corrections[0]).toMatchObject({
      from: 'confirmed_copy',
      to: 'independent',
    })
    expect(result(corrected, unit(task), at)).toMatchObject({
      permanentCap: 100,
      score: 59,
      passed: false,
    })
    expect(record(corrected, retry(first, 100)).items[task].status).toBe('passed')
    expect(() => record(corrected, appeal)).toThrow()
  })
  it('ошибочный зачёт может быть отозван, история не редактируется', () => {
    const first = review()
    const s = record(profile(), first, {
      op: 'correct_integrity',
      itemId: task,
      attemptId: first.attemptId,
      correctedAssistance: 'confirmed_copy',
      evidence: 'Признание',
      reason: 'Новые данные',
    })
    expect(result(s, unit(task), at)).toMatchObject({ passed: false, score: 59, permanentCap: 74 })
    expect(s.items[task].attempts[0].score).toBe(100)
  })
})

describe('Проверки путей обхода', () => {
  it('повторная апелляция не возобновляет отозванный зачёт', () => {
    const initial = review()
    const appeal = {
      op: 'correct_integrity',
      itemId: task,
      attemptId: initial.attemptId,
      correctedAssistance: 'confirmed_copy',
      reason: 'Исправление',
      evidence: 'Факты проверки',
    } as const
    const revoked = record(profile(), initial, appeal)
    const corrected = record(revoked, { ...appeal, correctedAssistance: 'independent' })
    const restored = previewRestore(backup(corrected)).state
    expect(result(restored, unit(task), at)).toMatchObject({
      score: 100,
      passed: false,
      permanentCap: 100,
    })
    expect(record(restored, retry(initial, 100)).items[task].status).toBe('passed')
  })
  it('апелляция на раннюю попытку пересчитывает более поздние оценки, оставляя исходные', () => {
    const first = review({ outcome: 'revision_required' })
    const last = retry(first, 100)
    const corrected = record(profile(), first, last, {
      op: 'correct_integrity',
      itemId: task,
      attemptId: first.attemptId,
      correctedAssistance: 'confirmed_copy',
      reason: 'Признание',
      evidence: 'Запись проверки',
    })
    const views = history('practice', corrected.items[task])
    expect(views.map((v) => v.score)).toEqual([59, 74])
    expect(views.map((v) => v.attempt.score)).toEqual([100, 100])
    expect(views.at(-1)?.outcome).toBe('passed')
  })
  it('запрещает повторить готовый вариант через невидимые символы', () => {
    const first = copied()
    expect(() =>
      record(profile(), first, retry(first, 74, { variantId: first.variantId + '\u200b' })),
    ).toThrow('новый вариант')
    expect(() => record(profile(), review({ assistanceEvidence: '\u200d' }))).toThrow()
  })
  it('на экзамене нельзя согласовать помощь с реализацией', () => {
    expect(() =>
      record(profile(), review({ itemId: exam, assistance: 'substantial', score: 85 })),
    ).toThrow('запрещена')
  })
  it('декларация ограничивает ID сразу', () => {
    const pending = record(profile(), submit(copied()))
    expect(result(pending, unit(task), at)).toMatchObject({
      permanentCap: 74,
      awaiting: true,
      debt: true,
    })
  })
  it('пустая сдача не становится содержательной при проверке', () => {
    const r = review()
    expect(() => record(profile(), { ...submit(r), substantive: false }, r)).toThrow('Пустая попытка')
  })
  it('невозможно очистить попытки настройкой календаря в одном пакете', () => {
    expect(() =>
      prepareManual(
        profile(),
        [
          copied({ submittedAt: '2026-12-01T10:00:00Z', reviewedAt: '2026-12-01T10:00:00Z' }),
          { op: 'configure_course', startDate: '2026-12-21', timezone: 'UTC' },
        ],
        'Смена',
        '2026-12-02T10:00:00Z',
      ),
    ).toThrow('отдельной операцией')
  })
  it.each([lab, exam])('практическая часть %s подтверждается при финализации', (itemId) => {
    const plan = preparePatch(profile(), patch(profile(), review({ itemId })), at)
    expect(() => confirmChange(plan, { practical: false })).toThrow('практической')
    expect(confirmChange(plan, { practical: true }).items[itemId].status).toBe('passed')
  })
})
