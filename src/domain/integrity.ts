import type { Kind } from './catalog'
import type {
  Assistance,
  Attempt,
  GradedReview,
  Item,
  Policy,
  Rubric,
  Status,
  Submit,
} from './contracts'

export function requireThat(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}

export const assistanceLabels: Record<Assistance, string> = {
  independent: 'Самостоятельно',
  conceptual: 'Теория и документация',
  substantial: 'Помощь с кодом',
  full_solution: 'Раскрыто готовое решение',
  confirmed_copy: 'Подтверждённое списывание',
}
export const criteria: Record<keyof Rubric, string> = {
  correctness: 'Корректность и требования',
  edgeCases: 'Границы, валидация и тесты',
  readability: 'Читаемость и структура',
  understanding: 'Объяснение и владение темой',
}
export const criterionKeys = Object.keys(criteria) as (keyof Rubric)[]
export function weights(kind: Kind): Rubric {
  return kind === 'lab'
    ? { correctness: 40, edgeCases: 25, readability: 20, understanding: 15 }
    : { correctness: 50, edgeCases: 20, readability: 15, understanding: 15 }
}
export function rawPoints(rubric: Rubric) {
  return criterionKeys.reduce((sum, key) => sum + rubric[key], 0)
}
export function disqualifies(assistance?: Assistance) {
  return assistance === 'full_solution' || assistance === 'confirmed_copy'
}
export function limitFor(assistance?: Assistance) {
  return assistance === 'confirmed_copy' ? 74 : assistance === 'full_solution' ? 85 : 100
}
export function caps(
  priorLimit: number,
  assistance: Assistance,
  defense: GradedReview['defense']['outcome'],
  policy: Policy = '1.2',
) {
  const permanentCap = Math.min(priorLimit, limitFor(assistance))
  const integrityCap = Math.min(
    permanentCap,
    disqualifies(assistance) ? (policy === '1.1' ? 0 : 59) : assistance === 'substantial' ? 85 : 100,
  )
  const scoreCap = Math.min(integrityCap, defense === 'not_demonstrated' ? 59 : 100)
  return { integrityCap, scoreCap, permanentCap }
}
export type AttemptView = {
  attempt: Attempt
  outcome: Extract<Status, 'submitted' | 'passed' | 'revision_required'>
  score: number | null
  substantive: boolean
  assistance?: Assistance
  permanentCap: number
  integrityCap?: number
  scoreCap?: number
  reasons: string[]
}
export function permanent(views: AttemptView[]) {
  return views.at(-1)?.permanentCap ?? 100
}

type Variant = Pick<Submit, 'variantId' | 'assistance' | 'replacesAttemptId'>
const variantKey = (id?: string) =>
  id
    ?.normalize('NFKC')
    .replace(/\p{Cf}/gu, '')
    .trim()
    .toLowerCase()
export function newVariantRequired(kind: Kind, previous: AttemptView[], assistance?: Assistance) {
  const last = previous.at(-1)
  return (
    last !== undefined &&
    (kind === 'exam' ||
      disqualifies(last.assistance) ||
      (last.attempt.op === 'review_attempt' &&
        last.attempt.score !== null &&
        last.attempt.defense.outcome === 'not_demonstrated') ||
      (last.assistance === 'substantial' &&
        (assistance === 'independent' || assistance === 'conceptual')))
  )
}
export function variantError(
  kind: Kind,
  previous: AttemptView[],
  candidate: Variant,
): string | undefined {
  const last = previous.at(-1)
  const required = newVariantRequired(kind, previous, candidate.assistance)
  if (candidate.replacesAttemptId && last?.attempt.attemptId !== candidate.replacesAttemptId)
    return 'replacesAttemptId должен указывать на предыдущую попытку этой работы.'
  const used = previous.filter(
    (v) =>
      v.attempt.op !== 'legacy_attempt' &&
      'variantId' in v.attempt &&
      variantKey(v.attempt.variantId) === variantKey(candidate.variantId),
  )
  if (
    (required && used.length) ||
    used.some(
      (v) =>
        disqualifies(v.assistance) ||
        (v.attempt.op === 'review_attempt' &&
          v.attempt.score !== null &&
          v.attempt.defense.outcome === 'not_demonstrated') ||
        (v.assistance === 'substantial' &&
          (candidate.assistance === 'independent' || candidate.assistance === 'conceptual')),
    )
  )
    return 'Нужен новый вариант. Этот variantId уже использован.'
  if (required && !candidate.replacesAttemptId)
    return 'Укажите связь с предыдущей попыткой в replacesAttemptId.'
  return undefined
}

export function grade(
  kind: Kind,
  previous: AttemptView[],
  review: GradedReview,
  policy: Policy = '1.2',
) {
  const limits = weights(kind)
  for (const key of criterionKeys)
    requireThat(review.rubric[key] <= limits[key], criteria[key] + ': максимум ' + limits[key])
  const rawScore = rawPoints(review.rubric)
  requireThat(rawScore === review.rawScore, 'rawScore не совпадает с суммой рубрики (' + rawScore + ').')
  const { scoreCap } = caps(permanent(previous), review.assistance, review.defense.outcome, policy)
  const expected = Math.min(rawScore, scoreCap)
  requireThat(
    review.score === expected,
    'Итог score должен равняться ' + expected + ' при потолке ' + scoreCap + '.',
  )
  if (disqualifies(review.assistance)) {
    requireThat(
      !review.substantive && review.outcome === 'revision_required',
      'Готовое решение или списывание требует доработки и substantive=false.',
    )
  }
  if (review.outcome === 'passed') {
    requireThat(
      review.defense.outcome === 'demonstrated' && expected >= 60,
      'Для зачёта нужны успешная защита и минимум 60 баллов.',
    )
    requireThat(
      permanent(previous) === 100 || review.assistance === 'independent',
      'После готового решения или списывания нужна самостоятельная пересдача.',
    )
  }
}

// Replaying an appeal may remove a pass. It can never create one without a fresh review.
export function history(kind: Kind, item: Item): AttemptView[] {
  const corrections = new Map(item.corrections.map((c) => [c.attemptId, c.correctedAssistance]))
  const withdrawn = new Set(item.corrections.flatMap((c) => c.withdrawn ?? []))
  const views: AttemptView[] = []
  for (const attempt of item.attempts) {
    const prior = permanent(views)
    const { outcome, score, substantive } = attempt
    const base = { attempt, outcome, score, substantive, permanentCap: prior, reasons: [] }
    if (attempt.op === 'submit_attempt') {
      views.push({
        ...base,
        assistance: attempt.assistance,
        permanentCap: Math.min(prior, limitFor(attempt.assistance)),
      })
    } else if (attempt.op === 'legacy_attempt' || attempt.score === null) {
      views.push(base)
    } else {
      const assistance = corrections.get(attempt.attemptId) ?? attempt.assistance
      const calculated = caps(prior, assistance, attempt.defense.outcome, attempt.policyVersion)
      const effectiveScore = Math.min(attempt.rawScore, calculated.scoreCap)
      // Submission already validated variant reuse. Only appeals can change that verdict.
      const problem = corrections.size
        ? variantError(kind, views, { ...attempt, assistance })
        : undefined
      const independentRequired = prior < 100 && assistance !== 'independent'
      const reasons: string[] = []
      if (calculated.permanentCap < 100)
        reasons.push('Постоянный предел ID — ' + calculated.permanentCap)
      if (assistance === 'substantial' || disqualifies(assistance))
        reasons.push(assistanceLabels[assistance])
      if (attempt.defense.outcome === 'not_demonstrated') reasons.push('Защита не пройдена')
      if (problem) reasons.push(problem)
      if (independentRequired) reasons.push('Нужна самостоятельная пересдача')
      if (withdrawn.has(attempt.attemptId)) reasons.push('Зачёт отозван. Нужна новая проверка')
      const pass =
        outcome === 'passed' &&
        !withdrawn.has(attempt.attemptId) &&
        effectiveScore >= 60 &&
        !problem &&
        !independentRequired &&
        !disqualifies(assistance) &&
        attempt.defense.outcome === 'demonstrated'
      views.push({
        ...base,
        ...calculated,
        assistance,
        score: effectiveScore,
        reasons,
        substantive: substantive && !disqualifies(assistance) && !problem,
        outcome: pass ? 'passed' : 'revision_required',
      })
    }
  }
  return views
}
