import { prepareManual } from '../src/application/changes'
import { createCourse } from '../src/domain/course'
import { unit } from '../src/domain/catalog'
import type { CourseState, GradedReview, Operation, Patch, Submit } from '../src/domain/contracts'
import { weights } from '../src/domain/integrity'

export const start = { startDate: '2026-12-14', timezone: 'UTC' }
export const profile = () =>
  createCourse(start, '2026-12-01T10:00:00Z', '11111111-1111-4111-8111-111111111111')
export const now = '2026-12-16T12:00:00Z'
export const at = '2027-01-15T12:00:00Z'
export const task = 'M01-P01'
export const lesson = 'M01-L01'
export const lab = 'M01-LAB01'
export const exam = 'M01-EXAM'
export function review(overrides: Partial<GradedReview> = {}): GradedReview {
  const id = overrides.itemId ?? task
  return {
    op: 'review_attempt',
    itemId: id,
    attemptId: crypto.randomUUID(),
    submittedAt: '2026-12-15T10:00:00Z',
    reviewedAt: '2026-12-15T10:00:00Z',
    outcome: 'passed',
    variantId: id + '-v1',
    feedback: 'Тестовая запись',
    assistance: 'independent',
    assistanceEvidence: 'Самоотчёт студента',
    verification: 'static_review',
    substantive: true,
    defense: { outcome: 'demonstrated', evidence: 'Дал объяснение. Практика: изменил условие.' },
    rubric: weights(unit(id).kind),
    rawScore: 100,
    score: 100,
    ...overrides,
  }
}
export function submit(r = review()): Submit {
  const { itemId, attemptId, submittedAt, substantive, variantId, assistance, replacesAttemptId } = r
  return {
    op: 'submit_attempt',
    itemId,
    attemptId,
    submittedAt,
    substantive,
    variantId,
    assistance,
    ...(replacesAttemptId ? { replacesAttemptId } : {}),
  }
}
export function patch(state: CourseState, ...operations: Operation[]): Patch {
  return {
    kind: 'teacher-patch',
    schemaVersion: 2,
    courseId: 'csharp-fundamentals',
    curriculumVersion: '1.0.0',
    stateId: state.stateId,
    patchId: crypto.randomUUID(),
    baseRevision: state.revision,
    operations,
  }
}
export function record(state: CourseState, ...operations: Operation[]) {
  return prepareManual(state, operations, 'Синтетическая проверка', at).after
}
export function copied(extra: Partial<GradedReview> = {}) {
  return review({
    assistance: 'confirmed_copy',
    assistanceEvidence: 'Зафиксировано признание',
    score: 59,
    substantive: false,
    outcome: 'revision_required',
    ...extra,
  })
}
export function retry(first: GradedReview, score = 74, extra: Partial<GradedReview> = {}) {
  return review({
    itemId: first.itemId,
    variantId: first.variantId + 'b',
    replacesAttemptId: first.attemptId,
    score,
    ...extra,
  })
}
