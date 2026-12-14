import { z } from '../domain/zod'
import { CATALOG, COURSE, POLICY, SCHEMA } from '../domain/catalog'
import {
  auditSchema,
  legacySchema,
  originSchema,
  uuid,
  versions,
  type CourseState,
} from '../domain/contracts'
import { createCourse, fromLegacy, transact } from '../domain/course'
import { requireThat } from '../domain/integrity'
import { BACKUP_LIMIT, checkSize } from './validation'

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
  auditLog: z.array(auditSchema),
  policyVersion: z.enum(['1.1', '1.2']),
})
export function validateState(input: unknown): CourseState {
  const { stateId, origin, auditLog, policyVersion } = journal.parse(input)
  const { startDate, timezone, createdAt, legacy } = origin
  let result = legacy ? fromLegacy(legacy) : createCourse({ startDate, timezone }, createdAt, stateId)
  let currentPolicy = false
  for (const event of auditLog) {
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
