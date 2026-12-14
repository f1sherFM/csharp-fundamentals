import 'fake-indexeddb/auto'
import Dexie from 'dexie'
import { describe, expect, it, vi } from 'vitest'
import { assess } from '../src/domain/assessment'
import { assistanceSchema, type Operation } from '../src/domain/contracts'
import { caps, history } from '../src/domain/integrity'
import { units } from '../src/domain/catalog'
import { preparePatch, prepareManual } from '../src/application/changes'
import { lostRestrictions, backup, previewRestore, serializeBackup } from '../src/application/backup'
import { parseJSON, PATCH_LIMIT } from '../src/application/validation'
import { Repository } from '../src/persistence/database'
import { at, profile, review, record, start, task, submit, patch, copied, retry } from './fixtures'

describe('Проверки инвариантов', () => {
  it('все комбинации уровней помощи, защиты и постоянного предела', () => {
    const limits = {
      independent: 100,
      conceptual: 100,
      substantial: 85,
      full_solution: 59,
      confirmed_copy: 59,
    }
    for (const previous of [74, 85, 100]) {
      for (const a of assistanceSchema.options) {
        for (const outcome of ['demonstrated', 'not_demonstrated'] as const) {
          const result = caps(previous, a, outcome)
          const permanent = Math.min(
            previous,
            a === 'confirmed_copy' ? 74 : a === 'full_solution' ? 85 : 100,
          )
          const integrity = Math.min(permanent, limits[a])
          expect(result).toEqual({
            permanentCap: permanent,
            integrityCap: integrity,
            scoreCap: Math.min(integrity, outcome === 'demonstrated' ? 100 : 59),
          })
        }
      }
    }
  })
  it('отклоняет несовместимые пакеты до разворачивания ошибок на каждый элемент', () => {
    const s = profile()
    expect(() => preparePatch(s, { ...patch(s), operations: Array(501).fill({}) }, at)).toThrow('500')
    const invalid = parseJSON('{"kind":"teacher-patch","__proto__":{"revision":9}}', PATCH_LIMIT)
    expect(() => preparePatch(s, invalid, at)).toThrow('имя поля')
    const nested = parseJSON('['.repeat(32) + '0' + ']'.repeat(32), PATCH_LIMIT)
    expect(() => preparePatch(s, { ...patch(s), operations: nested }, at)).toThrow('вложенность')
  })
  it('отзывает зависимый зачёт при ошибочном повторном использовании варианта', () => {
    const first = review({ outcome: 'revision_required' })
    const later = review()
    const state = record(profile(), first, later, {
      op: 'correct_integrity',
      itemId: task,
      attemptId: first.attemptId,
      correctedAssistance: 'full_solution',
      reason: 'Исправление',
      evidence: 'Пояснения преподавателя',
    })
    expect(history('practice', state.items[task]).at(-1)).toMatchObject({
      outcome: 'revision_required',
      score: 85,
      substantive: false,
    })
    expect(previewRestore(backup(state)).state.items[task].status).toBe('revision_required')
  })
  it('не принимает коррекцию незавершённой попытки и обход через апелляцию в пакете', () => {
    const first = copied()
    const s = record(profile(), submit(first))
    const appeal = {
      op: 'correct_integrity',
      itemId: task,
      attemptId: first.attemptId,
      correctedAssistance: 'independent',
      reason: 'Исправление',
      evidence: 'Пояснения преподавателя',
    } as const
    expect(() => record(s, appeal)).toThrow()
    const restored = record(s, first)
    expect(() =>
      preparePatch(restored, patch(restored, { ...appeal, evidence: '  ' }, retry(first, 100)), at),
    ).toThrow()
    expect(restored.items[task].attempts).toHaveLength(1)
  })
  it('история полного курса из 666 отдельных ревизий переносится без потерь', () => {
    let state = profile()
    for (const u of units) {
      const work = review({ itemId: u.id })
      const {
        itemId,
        attemptId,
        submittedAt,
        reviewedAt,
        feedback,
        outcome,
        substantive,
        verification,
      } = work
      const submission: Operation =
        u.kind === 'lesson'
          ? { op: 'submit_attempt', itemId, attemptId, submittedAt, substantive }
          : submit(work)
      const result: Operation =
        u.kind === 'lesson'
          ? {
              op: 'review_attempt',
              itemId,
              attemptId,
              submittedAt,
              substantive,
              reviewedAt,
              feedback,
              outcome,
              verification,
              score: null,
            }
          : work
      state = record(state, { op: 'start_item', itemId: u.id })
      state = record(state, submission)
      state = preparePatch(state, patch(state, result), at).after
    }
    const transfer = serializeBackup(state)
    const restored = previewRestore(JSON.parse(transfer)).state
    expect(restored.revision).toBe(666)
    expect(restored.appliedPatchIds).toHaveLength(222)
    expect(assess(restored, at).credited).toBe(true)
    expect(serializeBackup(restored)).toEqual(transfer)
  })
})

describe('Транзакции хранилища', () => {
  it('отказ записи профиля откатывает и локальную копию', async () => {
    const db = new Repository(crypto.randomUUID())
    const snapshot = await db.create(start)
    const put = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementationOnce(() => {
      throw new DOMException('Место исчерпано', 'QuotaExceededError')
    })
    try {
      await expect(db.restore(snapshot, backup(profile()), true)).rejects.toThrow('Место исчерпано')
      expect(put).toHaveBeenCalledOnce()
    } finally {
      put.mockRestore()
    }
    expect(await db.archives()).toEqual([])
    expect(await db.load()).toEqual(snapshot)
    db.close()
  })
  it('гонка двух вкладок допускает ровно одну запись', async () => {
    const name = crypto.randomUUID()
    const one = new Repository(name),
      two = new Repository(name)
    const snapshot = await one.create(start)
    const write = (db: Repository, itemId: string) =>
      db.save(snapshot, prepareManual(snapshot.state!, [{ op: 'start_item', itemId }], 'Старт'))
    const writes = await Promise.allSettled([write(one, 'M01-L01'), write(two, 'M01-L02')])
    expect(writes.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected'])
    const final = await one.load()
    expect(final.state?.revision).toBe(1)
    expect(Object.values(final.state!.items).filter((i) => i.status === 'in_progress')).toHaveLength(1)
    one.close()
    two.close()
  })
})

describe('Восстановление не заменяет апелляцию', () => {
  it.each([
    copied(),
    copied({ assistance: 'full_solution' }),
    review({ assistance: 'substantial', score: 85 }),
    review({
      outcome: 'revision_required',
      score: 59,
      defense: { outcome: 'not_demonstrated', evidence: 'Не смог объяснить' },
    }),
    review({ itemId: 'M01-EXAM' }),
  ])('не удаляет событие $itemId · $assistance · $score через старую копию', (op) => {
    const earlier = profile()
    const known = record(earlier, op)
    expect(lostRestrictions(known, earlier)).toEqual([op.itemId])
    expect(lostRestrictions(known, previewRestore(backup(known)).state)).toEqual([])
    expect(lostRestrictions(earlier, known)).toEqual([])
    const other = record(profile(), review({ itemId: op.itemId, attemptId: op.attemptId }))
    if (op.itemId !== 'M01-EXAM') expect(lostRestrictions(known, other)).toEqual([op.itemId])
  })
  it('проверяет активный профиль и локальный архив даже после смены профиля', async () => {
    const db = new Repository(crypto.randomUUID())
    const initial = await db.create(start)
    const violation = copied({
      submittedAt: initial.state!.updatedAt,
      reviewedAt: initial.state!.updatedAt,
    })
    const known = await db.save(initial, prepareManual(initial.state!, [violation], 'Признание'), {
      copy: true,
    })
    const original = backup(initial.state!)
    await expect(db.restore(known, original, true)).rejects.toThrow('теряет историю')
    expect(await db.archives()).toHaveLength(0)
    const different = await db.restore(known, backup(profile()), true)
    await expect(db.restore(different, original, true)).rejects.toThrow('теряет историю')
    expect(await db.load()).toEqual(different)
    const corrected = prepareManual(
      known.state!,
      [
        {
          op: 'correct_integrity',
          itemId: task,
          attemptId: violation.attemptId,
          correctedAssistance: 'independent',
          reason: 'Исправление',
          evidence: 'Перепутаны решения',
        },
      ],
      'Исправление',
    ).after
    const saved = await db.restore(different, backup(corrected), true)
    expect(saved.state).toMatchObject({ revision: 2, stateId: initial.state!.stateId })
    expect(saved.state!.items[task].corrections).toHaveLength(1)
    await expect(db.restore(saved, backup(known.state!), true)).rejects.toThrow('теряет историю')
    db.close()
  })
})

describe('Физическая миграция Dexie', () => {
  it('добавляет токен к v1, сохраняет оригинал до согласия и архивирует его один раз', async () => {
    const name = crypto.randomUUID()
    const old = new Dexie(name)
    old.version(1).stores({ profiles: 'id' })
    const { stateId, courseId, curriculumVersion, updatedAt } = profile()
    const v1 = { schemaVersion: 1, courseId, curriculumVersion }
    const data = {
      kind: 'course-backup',
      ...v1,
      state: { ...v1, stateId, updatedAt, ...start, revision: 0, items: {} },
    }
    await old.table('profiles').put({ id: 'current', data })
    old.close()
    const db = new Repository(name)
    const snapshot = await db.load()
    expect(snapshot.token).toBeTruthy()
    expect(snapshot.state).toBeNull()
    expect(snapshot.pendingMigration).toEqual(data)
    await expect(db.restore(snapshot, snapshot.pendingMigration, false)).rejects.toThrow('Подтвердите')
    expect((await db.raw())?.data).toEqual(data)
    expect(await db.archives()).toHaveLength(0)
    await expect(db.create(start)).rejects.toThrow('вкладке')
    const migrated = await db.restore(snapshot, snapshot.pendingMigration, true)
    expect(migrated.state).toMatchObject({
      stateId,
      revision: 0,
      schemaVersion: 2,
      policyVersion: '1.2',
    })
    expect(migrated.token).not.toEqual(snapshot.token)
    expect((await db.archives()).map((a) => a.data)).toEqual([data])
    expect(await db.load()).toEqual(migrated)
    db.close()
  })
})
