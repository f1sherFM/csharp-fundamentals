import { POLICY } from '../domain/catalog'
import {
  manualSchema,
  patchSchema,
  utc,
  type CourseState,
  type LocalOperation,
} from '../domain/contracts'
import { transact } from '../domain/course'
import { requireThat } from '../domain/integrity'
import { checkSize, PATCH_LIMIT } from './validation'

export interface Change {
  before: CourseState
  after: CourseState
  operations: LocalOperation[]
  admin: boolean
  duplicate: boolean
}
function change(before: CourseState, after: CourseState, operations: LocalOperation[]): Change {
  return {
    before,
    after,
    operations,
    admin: operations.some((o) => o.op === 'set_deadline' || o.op === 'correct_integrity'),
    duplicate: before === after,
  }
}
export function prepareManual(
  state: CourseState,
  operations: LocalOperation[],
  reason: string,
  at = new Date().toISOString(),
) {
  const validated = manualSchema.parse({ operations, reason })
  const after = transact(state, {
    ...validated,
    source: 'manual',
    at: utc.parse(at),
    policyVersion: POLICY,
    patchId: null,
  })
  return change(state, after, validated.operations)
}
export function preparePatch(state: CourseState, input: unknown, at = new Date().toISOString()) {
  requireThat(input !== null && typeof input === 'object', 'Нужен объект teacher-patch.')
  checkSize(JSON.stringify(input), PATCH_LIMIT)
  requireThat(
    'kind' in input && input.kind === 'teacher-patch',
    'Ожидается teacher-patch. Для копии используйте восстановление.',
  )
  requireThat(
    'schemaVersion' in input &&
      input.schemaVersion === 2 &&
      (!('policyVersion' in input) || input.policyVersion === POLICY),
    'Нужны schemaVersion 2 и политика 1.2. Передайте преподавателю свежий Teacher Context.',
  )
  const patch = patchSchema.parse(input)
  requireThat(patch.stateId === state.stateId, 'Этот патч подготовлен для другого профиля (stateId).')
  if (state.appliedPatchIds.includes(patch.patchId)) return change(state, state, [])
  requireThat(
    patch.baseRevision === state.revision,
    'Конфликт версий. В патче r' +
      patch.baseRevision +
      ', в кабинете r' +
      state.revision +
      '. Подготовьте новый Teacher Context.',
  )
  const { patchId, operations } = patch
  const after = transact(state, {
    source: 'teacher-patch',
    at: utc.parse(at),
    patchId,
    operations,
    policyVersion: POLICY,
    reason: 'Подтверждён отчёт преподавателя',
  })
  return change(state, after, operations)
}
export function confirmChange(change: Change, admin: boolean) {
  requireThat(!change.admin || admin, 'Требуется подтверждение администратора курса.')
  return change.after
}
