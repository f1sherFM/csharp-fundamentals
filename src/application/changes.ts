import { POLICY, unit } from '../domain/catalog'
import {
  manualSchema,
  patchSchema,
  utc,
  type CourseState,
  type LocalOperation,
} from '../domain/contracts'
import { transact } from '../domain/course'
import { requireThat } from '../domain/integrity'
import { checkSize, PATCH_LIMIT, checkShape } from './validation'

export const confirmationLabels = {
  practical: 'В свидетельстве защиты указан результат практической части или причина её отсутствия.',
  copy: 'Списание подтверждено признанием либо проверяемым свидетельством с возможностью дать объяснение. Одного подозрения или провала защиты недостаточно.',
  admin: 'Как администратор курса подтверждаю основания и последствия изменений.',
}
type Requirement = keyof typeof confirmationLabels
export type Confirmations = Partial<Record<Requirement, boolean>>
export interface Change {
  before: CourseState
  after: CourseState
  operations: LocalOperation[]
  requires: Requirement[]
  duplicate: boolean
}
function change(before: CourseState, after: CourseState, operations: LocalOperation[]): Change {
  const requires = new Set<Requirement>()
  for (const op of operations) {
    if (op.op === 'set_deadline' || op.op === 'correct_integrity') requires.add('admin')
    if (op.op === 'review_attempt' && ['exam', 'lab'].includes(unit(op.itemId).kind))
      requires.add('practical')
    if (
      ('assistance' in op && op.assistance === 'confirmed_copy') ||
      (op.op === 'correct_integrity' && op.correctedAssistance === 'confirmed_copy')
    )
      requires.add('copy')
  }
  return { before, after, operations, requires: [...requires], duplicate: before === after }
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
  checkShape(input)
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
export function confirmChange(change: Change, confirmed: Confirmations = {}) {
  for (const key of change.requires) {
    requireThat(confirmed[key] === true, 'Требуется подтверждение. ' + confirmationLabels[key])
  }
  return change.after
}
