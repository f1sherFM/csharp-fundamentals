import 'fake-indexeddb/auto'
import { readFileSync } from 'node:fs'
import { describe, it, expect } from 'vitest'
import { preparePatch, prepareManual } from '../src/application/changes'
import { backup, previewRestore, validateState } from '../src/application/backup'
import { parseJSON, PATCH_LIMIT } from '../src/application/validation'
import { markdown, teacherContext, promptFor } from '../src/application/teacher'
import { Repository } from '../src/persistence/database'
import { result } from '../src/domain/assessment'
import { unit } from '../src/domain/catalog'
import { transact } from '../src/domain/course'
import {
  at,
  profile,
  record,
  patch,
  task,
  lesson,
  review,
  submit,
  copied,
  retry,
  start,
} from './fixtures'

describe('Teacher Patch', () => {
  it('применяет пример AI_PROTOCOL, повтор — no-op', () => {
    const example = JSON.parse(
      readFileSync('docs/AI_PROTOCOL.md', 'utf8').split('```json')[1].split('```')[0],
    )
    const s = preparePatch(profile(), example, at).after
    expect(s.revision).toBe(1)
    expect(s.items[task].attempts[0]).toMatchObject({ score: 85, policyVersion: '1.2' })
    expect(preparePatch(s, example, at).after).toBe(s)
  })
  it.each([
    { schemaVersion: 1 },
    { policyVersion: '1.1' },
    { stateId: crypto.randomUUID() },
    { baseRevision: 1 },
    { curriculumVersion: '2.0.0' },
    { courseId: 'other' },
    { unknown: true },
    { operations: [] },
    { operations: [{ op: 'delete_item', itemId: task }] },
  ])('отклоняет чужие версии и неизвестные поля %j', (bad) => {
    const s = profile()
    expect(() => preparePatch(s, { ...patch(s, review()), ...bad }, at)).toThrow()
  })
  it.each([
    { itemId: 'M01-P25' },
    { itemId: '__proto__' },
    { itemId: 'M02' },
    { score: 101 },
    { score: 89.5 },
    { assistance: 'suspicion' },
    { feedback: '  ' },
    { reviewedAt: '2026-02-30T00:00:00Z' },
    { reviewedAt: '2026-12-01T10:00:00Z' },
    { foo: 'bar' },
    { verification: 'executed' },
  ])('отклоняет неверную операцию %j', (bad) => {
    const s = profile()
    expect(() => preparePatch(s, { ...patch(s), operations: [{ ...review(), ...bad }] }, at)).toThrow()
  })
  it('пакет с ошибкой атомарен, итоговая попытка неизменяема', () => {
    const s = profile(),
      r = review()
    expect(() => preparePatch(s, patch(s, { op: 'start_item', itemId: task }, r, r), at)).toThrow()
    expect(s.items[task]).toMatchObject({ status: 'not_started', attempts: [] })
    const done = record(s, r)
    expect(() => record(done, { ...r, feedback: 'Подмена' })).toThrow()
    expect(() => record(done, { ...r, itemId: 'M02-P01' })).toThrow()
  })
  it('только одна открытая сдача, та же дата и вариант, свидетельство запуска', () => {
    const r = review({ verification: 'executed', executionEvidence: 'Проверены тестовые данные' })
    const pending = record(profile(), submit(r))
    expect(() => record(pending, submit())).toThrow()
    expect(() => record(pending, { ...r, variantId: 'new' })).toThrow()
    expect(() => record(pending, { ...r, submittedAt: '2026-12-14T12:00:00Z' })).toThrow()
    expect(record(pending, r).items[task].attempts).toHaveLength(1)
  })
  it('занятие без оценки и рубрики', () => {
    const r = review({ itemId: lesson })
    expect(() => record(profile(), r)).toThrow()
    expect(() => record(profile(), { ...review(), score: null })).toThrow()
    const { submittedAt, attemptId, itemId, reviewedAt, feedback, verification, outcome, substantive } =
      r
    expect(
      record(profile(), {
        op: 'review_attempt',
        itemId,
        attemptId,
        submittedAt,
        reviewedAt,
        feedback,
        verification,
        outcome,
        score: null,
        substantive,
      }).items[lesson].status,
    ).toBe('passed')
  })
  it('не исполняет введённый текст и не отправляет отзыв по умолчанию', () => {
    const state = record(profile(), copied({ feedback: '<script>тест</script>' }), {
      op: 'set_learning_notes',
      weakTopics: ['Формат'],
      nextAction: task,
    })
    const ctx = teacherContext(state, at, 'M01', [task])
    expect(ctx.items).toHaveLength(1)
    expect(ctx.items[0].permanentCap).toBe(74)
    expect(JSON.stringify(ctx)).not.toContain('script>')
    expect(markdown(ctx)).toContain('confirmed_copy')
    expect(markdown(teacherContext(state, at, 'M01', [task], true))).not.toContain('<script>')
    expect(() => teacherContext(state, at, 'M02', [task])).toThrow()
  })
  it('запрос на проверку ожидающего экзамена не выдаёт следующий вариант', () => {
    const itemId = 'M01-EXAM'
    const state = record(profile(), submit(review({ itemId })))
    const prompt = promptFor(result(state, unit(itemId), at))
    expect(prompt).not.toContain('Подготовь новый вариант')
    expect(prompt).toContain('Сохрани attemptId')
    expect(prompt).toContain('защиту')
    expect(prompt).toContain('executionEvidence')
  })
  it('до первого срока в Markdown нет неопределённой доли 0/0', () => {
    const text = markdown(teacherContext(profile(), '2026-12-17T00:00:00Z', 'M01', [task]))
    expect(text).toContain('по истёкшим срокам —')
    expect(text).not.toContain('0/0')
  })
  it('битый JSON, лимит в байтах', () => {
    expect(() => parseJSON('{"ops"', PATCH_LIMIT)).toThrow()
    expect(() => parseJSON('"абв"', 6)).toThrow()
  })
})
describe('Копии и миграции', () => {
  it('не принимает подмену оценок, статусов, апелляций и журнала', () => {
    const valid = record(profile(), copied())
    const tamper = (fn: (s: typeof valid) => void) => {
      const mutated = structuredClone(valid)
      fn(mutated)
      expect(() => previewRestore(backup(mutated))).toThrow()
    }
    tamper((s) => (s.items[task].attempts[0].score = 100))
    tamper((s) => (s.items[task].status = 'passed'))
    tamper((s) => s.auditLog.pop())
    tamper((s) =>
      s.items[task].corrections.push({
        op: 'correct_integrity',
        itemId: task,
        attemptId: crypto.randomUUID(),
        correctedAssistance: 'independent',
        reason: 'x',
        evidence: 'x',
      }),
    )
    tamper((s) => s.revision++)
    tamper((s) => s.appliedPatchIds.push(crypto.randomUUID()))
    expect(() => previewRestore({ ...backup(valid), schemaVersion: 99 })).toThrow()
  })
  it('v1 хранит прежние оценки без выдуманной рубрики или защиты', () => {
    const { stateId, courseId, curriculumVersion } = profile()
    const attempt = {
      attemptId: crypto.randomUUID(),
      submittedAt: at,
      reviewedAt: at,
      outcome: 'passed',
      score: 83,
      substantive: true,
      feedback: 'Старая запись',
      verification: 'static_review',
    }
    const version = { schemaVersion: 1, courseId, curriculumVersion }
    const input = {
      kind: 'course-backup',
      ...version,
      state: {
        ...version,
        stateId,
        revision: 3,
        ...start,
        updatedAt: at,
        items: { [task]: { status: 'passed', attempts: [attempt] } },
      },
    }
    const migrated = previewRestore(input)
    expect(migrated.migration).toBe('v1')
    expect(migrated.state.items[task].attempts[0]).toEqual({
      ...attempt,
      op: 'legacy_attempt',
      policyVersion: 'legacy',
    })
    expect(validateState(migrated.state)).toEqual(migrated.state)
    expect(() =>
      record(migrated.state, review({ submittedAt: at, reviewedAt: at, score: 80 })),
    ).toThrow()
    attempt.score = 59
    expect(() => previewRestore(input)).toThrow()
  })
  it('1.1 — сохраняет исторический 0, новые попытки ограничены 74, новые нарушения 59', () => {
    const first = copied({ score: 0 })
    const old = transact(profile(), {
      operations: [first],
      policyVersion: '1.1',
      at,
      patchId: null,
      reason: 'Старая проверка',
      source: 'manual',
    })
    const { state } = previewRestore({
      ...backup(old),
      policyVersion: '1.1',
      state: { ...old, policyVersion: '1.1' },
    })
    const updated = record(state, retry(first), copied({ variantId: 'new' }))
    expect(validateState(updated).items[task].attempts.map((a) => a.score)).toEqual([0, 74, 59])
  })
})
describe('Dexie и конкурирующие изменения', () => {
  it('запись, повторное открытие, защита от устаревшей вкладки, копия перед заменой', async () => {
    const name = crypto.randomUUID()
    const db = new Repository(name)
    const first = await db.create(start)
    const stale = await db.load()
    const change = prepareManual(first.state!, [{ op: 'start_item', itemId: task }], 'Старт')
    const saved = await db.save(first, change)
    db.close()
    const reopened = new Repository(name)
    expect(await reopened.load()).toEqual(saved)
    await expect(
      reopened.save(stale, prepareManual(stale.state!, [{ op: 'start_item', itemId: lesson }], 'Старт')),
    ).rejects.toThrow('вкладке')
    await expect(reopened.restore(saved, backup(first.state!), false)).rejects.toThrow()
    expect(await reopened.archives()).toHaveLength(0)
    const replacement = await reopened.restore(saved, backup(first.state!), true)
    expect(replacement.state).toEqual(first.state)
    await expect(reopened.save(first, change)).rejects.toThrow('вкладке')
    expect((await reopened.archives())[0].data).toEqual(backup(saved.state!))
    reopened.close()
  })
  it('ошибка восстановления не трогает профиль и архив', async () => {
    const db = new Repository(crypto.randomUUID())
    const current = await db.create(start)
    await expect(db.restore(current, { kind: 'course-backup' }, true)).rejects.toThrow()
    expect(await db.load()).toEqual(current)
    expect(await db.archives()).toEqual([])
    db.close()
  })
})
