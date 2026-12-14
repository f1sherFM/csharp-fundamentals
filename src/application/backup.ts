import { z } from '../domain/zod'
import { CATALOG, COURSE, POLICY, SCHEMA, unit } from '../domain/catalog'
import {
  auditSchema,
  legacySchema,
  originSchema,
  uuid,
  versions,
  type CourseState,
} from '../domain/contracts'
import { createCourse, fromLegacy, transact } from '../domain/course'
import { disqualifies, requireThat } from '../domain/integrity'
import { BACKUP_LIMIT, checkSize, checkShape } from './validation'

// Snapshot and journal are redundant by design. Only data replayed from the strictly
// parsed origin and log is ever used. Also reject extra fields in the snapshot.
function same(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (
    !a ||
    !b ||
    typeof a !== 'object' ||
    typeof b !== 'object' ||
    Array.isArray(a) !== Array.isArray(b)
  )
    return false
  const keys = Object.keys(a)
  return (
    keys.length === Object.keys(b).length &&
    keys.every((k) => Object.hasOwn(b, k) && same(Reflect.get(a, k), Reflect.get(b, k)))
  )
}
const journal = z.object({
  stateId: uuid,
  origin: originSchema,
  auditLog: z.array(z.unknown()),
  policyVersion: z.enum(['1.1', '1.2']),
})
export function validateState(input: unknown): CourseState {
  const { stateId, origin, auditLog, policyVersion } = journal.parse(input)
  const { startDate, timezone, createdAt, legacy } = origin
  let result = legacy ? fromLegacy(legacy) : createCourse({ startDate, timezone }, createdAt, stateId)
  let currentPolicy = false
  for (const raw of auditLog) {
    const event = auditSchema.parse(raw)
    requireThat(
      !currentPolicy || event.policyVersion === POLICY,
      'История возвращается к устаревшей политике.',
    )
    currentPolicy = event.policyVersion === POLICY
    requireThat(
      !currentPolicy || policyVersion === POLICY,
      'Политика копии устарела относительно журнала.',
    )
    result = transact(result, event)
  }
  requireThat(
    same({ ...result, policyVersion }, input),
    'Снимок не совпадает с историей. Проверьте статусы, баллы, версии и журнал.',
  )
  return result
}
const envelope = z.strictObject({
  kind: z.literal('course-backup'),
  ...versions,
  policyVersion: z.enum(['1.1', '1.2']),
  state: z.unknown(),
})
const legacyEnvelope = z.strictObject({
  kind: z.literal('course-backup'),
  ...versions,
  schemaVersion: z.literal(1),
  policyVersion: z.literal('1.0').optional(),
  state: legacySchema,
})
export function backup(state: CourseState) {
  return {
    kind: 'course-backup' as const,
    schemaVersion: SCHEMA,
    courseId: COURSE,
    curriculumVersion: CATALOG,
    policyVersion: POLICY,
    state,
  }
}
export function serializeBackup(state: CourseState) {
  const text = JSON.stringify(backup(state))
  checkSize(text, BACKUP_LIMIT)
  return text
}
export function previewRestore(input: unknown) {
  requireThat(
    input !== null && typeof input === 'object' && 'kind' in input && input.kind === 'course-backup',
    'Ожидается полный файл course-backup.',
  )
  checkShape(input)
  checkSize(JSON.stringify(input), BACKUP_LIMIT)
  if ('schemaVersion' in input && input.schemaVersion === 1) {
    const { state } = legacyEnvelope.parse(input)
    return { state: fromLegacy(state), migration: 'v1' }
  }
  const parsed = envelope.parse(input)
  const version = parsed.policyVersion
  requireThat(
    parsed.state !== null &&
      typeof parsed.state === 'object' &&
      'policyVersion' in parsed.state &&
      parsed.state.policyVersion === version,
    'Версии политики не совпадают.',
  )
  return { state: validateState(parsed.state), migration: version === '1.1' ? '1.1' : null }
}

// A valid older export must not act as a reset button for an existing restriction.
// Compare original records, not effective caps: an appended appeal is legitimate.
export function lostRestrictions(known: CourseState, candidate: CourseState): string[] {
  if (known.stateId !== candidate.stateId) return []
  const protectedIds = new Set<string>()
  const records = (state: CourseState) => {
    const byItem = new Map<string, unknown[]>()
    for (const entry of state.auditLog) {
      for (const op of entry.operations) {
        if (!('attemptId' in op)) continue
        const list = byItem.get(op.itemId) ?? []
        list.push({ policyVersion: entry.policyVersion, op })
        byItem.set(op.itemId, list)
        if (
          state === known &&
          (unit(op.itemId).kind === 'exam' ||
            op.op === 'correct_integrity' ||
            ('assistance' in op && (disqualifies(op.assistance) || op.assistance === 'substantial')) ||
            ('defense' in op && op.defense.outcome === 'not_demonstrated'))
        )
          protectedIds.add(op.itemId)
      }
    }
    return byItem
  }
  const old = records(known)
  if (!protectedIds.size) return []
  const next = records(candidate)
  return [...protectedIds].filter((id) =>
    old.get(id)!.some((record, i) => !same(record, next.get(id)?.[i])),
  )
}
