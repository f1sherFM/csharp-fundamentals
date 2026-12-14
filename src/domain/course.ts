import { CATALOG, COURSE, POLICY, SCHEMA, unit, units } from './catalog'
import { calendarWeek, deadline, type Settings } from './calendar'
import {
  type Attempt,
  type Audit,
  type CourseState,
  type Item,
  type Legacy,
  type LocalOperation,
  type Policy,
  type Review,
  type Submit,
  settingsSchema,
  utc,
  uuid,
} from './contracts'
import { disqualifies, grade, history, limitFor, requireThat, variantError } from './integrity'

function emptyItems(settings: Settings): Record<string, Item> {
  const due = new Map<number, string>()
  return Object.fromEntries(
    units.map(({ id, week }) => {
      const date = due.get(week) ?? deadline(settings, week)
      due.set(week, date)
      return [
        id,
        {
          status: 'not_started',
          originalDueAt: date,
          effectiveDueAt: date,
          transfers: [],
          attempts: [],
          corrections: [],
        },
      ]
    }),
  )
}

export function createCourse(
  settings: Settings,
  at = new Date().toISOString(),
  id: string = crypto.randomUUID(),
): CourseState {
  const config = settingsSchema.parse(settings)
  return {
    courseId: COURSE,
    curriculumVersion: CATALOG,
    schemaVersion: SCHEMA,
    policyVersion: POLICY,
    stateId: uuid.parse(id),
    revision: 0,
    updatedAt: utc.parse(at),
    ...config,
    origin: { ...config, createdAt: at },
    items: emptyItems(config),
    auditLog: [],
    appliedPatchIds: [],
    weakTopics: [],
    nextAction: null,
  }
}
export function canConfigure(state: CourseState, now: string) {
  return (
    !state.origin.legacy &&
    calendarWeek(state, now) < 1 &&
    state.auditLog.every((e) => e.operations.every((o) => o.op === 'configure_course'))
  )
}
function validEvent(submittedAt: string, reviewedAt: string | null, at: string, previous?: Attempt) {
  requireThat(Date.parse(submittedAt) <= Date.parse(at), 'Сдача не может быть в будущем.')
  if (previous) {
    requireThat(previous.reviewedAt !== null, 'Сначала завершите предыдущую проверку.')
    requireThat(
      Date.parse(previous.reviewedAt) <= Date.parse(submittedAt),
      'Повторная сдача раньше предыдущей проверки.',
    )
  }
  if (reviewedAt !== null) {
    requireThat(Date.parse(submittedAt) <= Date.parse(reviewedAt), 'Проверка раньше сдачи.')
    requireThat(Date.parse(reviewedAt) <= Date.parse(at), 'Проверка не может быть в будущем.')
  }
}

function recordAttempt(state: CourseState, op: Submit | Review, at: string, policy: Policy) {
  const item = state.items[op.itemId]
  const kind = unit(op.itemId).kind
  const last = item.attempts.at(-1)
  const completing =
    op.op === 'review_attempt' && last?.reviewedAt === null && op.attemptId === last.attemptId
  if (completing) {
    requireThat(
      Date.parse(op.submittedAt) === Date.parse(last.submittedAt),
      'submittedAt не совпадает с исходной сдачей.',
    )
    if (last.op === 'submit_attempt' && op.score !== null) {
      requireThat(last.variantId === op.variantId, 'Нельзя сменить вариант при проверке сдачи.')
      requireThat(
        last.replacesAttemptId === op.replacesAttemptId,
        'Сохраните исходный replacesAttemptId.',
      )
      requireThat(
        limitFor(op.assistance) <= limitFor(last.assistance) &&
          !(last.assistance === 'substantial' && ['independent', 'conceptual'].includes(op.assistance)),
        'Нельзя снять заявленное ограничение при проверке. Для исправления предусмотрена апелляция.',
      )
    }
    requireThat(
      last.substantive || !op.substantive,
      'Пустая попытка не становится содержательной при проверке. Зафиксируйте возврат и новую сдачу.',
    )
    item.attempts.pop()
  } else {
    requireThat(
      !Object.values(state.items).some((i) => i.attempts.some((a) => a.attemptId === op.attemptId)),
      'Попытка с этим ID уже существует. Завершённые попытки нельзя изменять.',
    )
  }
  validEvent(op.submittedAt, op.op === 'review_attempt' ? op.reviewedAt : null, at, item.attempts.at(-1))
  const previous = history(kind, item)
  if (kind === 'lesson') {
    requireThat(
      !('variantId' in op || 'assistance' in op || 'replacesAttemptId' in op) &&
        (op.op === 'submit_attempt' || op.score === null),
      'У занятия нет оценки, варианта и уровня помощи.',
    )
  } else {
    requireThat(
      'variantId' in op && !!op.variantId && !!op.assistance,
      'Укажите variantId и уровень помощи для оцениваемой работы.',
    )
    requireThat(
      kind !== 'exam' || op.assistance !== 'substantial',
      'Помощь с реализацией на экзамене запрещена. Уточните классификацию у преподавателя.',
    )
    const problem = variantError(kind, previous, op)
    requireThat(!problem, problem ?? 'Неверный вариант.')
    requireThat(
      !disqualifies(op.assistance) || !op.substantive,
      'Готовое решение и списывание требуют substantive=false.',
    )
  }
  if (op.op === 'submit_attempt') {
    item.attempts.push({
      ...op,
      outcome: 'submitted',
      reviewedAt: null,
      score: null,
      verification: 'not_verified',
    })
    item.status = 'submitted'
    return
  }
  requireThat(
    op.verification !== 'executed' || op.executionEvidence,
    'Для executed укажите свидетельство запуска в executionEvidence.',
  )
  requireThat(op.outcome !== 'passed' || op.substantive, 'Несодержательная сдача не может быть зачтена.')
  if (op.score !== null) grade(kind, previous, op, policy)
  item.attempts.push({ ...op, policyVersion: policy })
  item.status = op.outcome
}

function applyOperation(state: CourseState, op: LocalOperation, entry: Audit) {
  const at = entry.at
  if (op.op === 'configure_course') {
    requireThat(
      entry.source === 'manual' && canConfigure(state, at),
      'После начала обучения используйте перенос срока.',
    )
    state.startDate = op.startDate
    state.timezone = op.timezone
    state.items = emptyItems(state)
    return
  }
  if (op.op === 'set_learning_notes') {
    state.weakTopics = op.weakTopics
    state.nextAction = op.nextAction
    return
  }
  const item = state.items[op.itemId]
  switch (op.op) {
    case 'start_item':
      requireThat(item.status === 'not_started', 'Работа уже начата.')
      item.status = 'in_progress'
      break
    case 'set_deadline':
      requireThat(
        Date.parse(op.dueAt) > Date.parse(item.effectiveDueAt),
        'Новый срок должен быть позже текущего.',
      )
      item.transfers.push({ at, from: item.effectiveDueAt, dueAt: op.dueAt, reason: op.reason })
      item.effectiveDueAt = op.dueAt
      break
    case 'submit_attempt':
    case 'review_attempt':
      recordAttempt(state, op, at, entry.policyVersion)
      break
    case 'correct_integrity': {
      requireThat(item.status !== 'submitted', 'Завершите текущую проверку перед апелляцией.')
      const kind = unit(op.itemId).kind
      const before = history(kind, item)
      const view = before.find((v) => v.attempt.attemptId === op.attemptId)
      requireThat(
        view?.attempt.op === 'review_attempt' && view.assistance,
        'Апелляция возможна только для завершённой проверки с классификацией.',
      )
      requireThat(view.assistance !== op.correctedAssistance, 'Апелляция не меняет классификацию.')
      requireThat(
        kind !== 'exam' || op.correctedAssistance !== 'substantial',
        'Помощь с реализацией не относится к разрешённым инструментам экзамена.',
      )
      entry.corrections.push({
        attemptId: op.attemptId,
        from: view.assistance,
        to: op.correctedAssistance,
      })
      item.corrections.push({ ...op })
      const after = history(kind, item)
      const withdrawn = after.flatMap((v, i) =>
        before[i].outcome === 'passed' && v.outcome !== 'passed' ? [v.attempt.attemptId] : [],
      )
      if (withdrawn.length) item.corrections.at(-1)!.withdrawn = withdrawn
      item.status = after.at(-1)!.outcome
    }
  }
}

// All operations are already schema-checked. Only touched items are copied, so a failed batch cannot leak any change.
export function transact(
  current: CourseState,
  input: Omit<Audit, 'revision' | 'corrections'>,
): CourseState {
  requireThat(
    Date.parse(input.at) >= Date.parse(current.updatedAt),
    'Дата изменения раньше последней записи. Проверьте часы устройства.',
  )
  requireThat(
    (input.source === 'teacher-patch') === (input.patchId !== null),
    'Неверный источник изменения.',
  )
  if (input.patchId)
    requireThat(!current.appliedPatchIds.includes(input.patchId), 'Повтор patchId в истории.')
  requireThat(
    input.operations.length === 1 || input.operations.every((o) => o.op !== 'configure_course'),
    'Изменение расписания до старта должно быть отдельной операцией.',
  )
  const { at, policyVersion, source, patchId, reason, operations } = input
  const entry: Audit = {
    at,
    revision: current.revision + 1,
    policyVersion,
    source,
    patchId,
    reason,
    operations,
    corrections: [],
  }
  const state = { ...current, items: { ...current.items } }
  for (const op of input.operations) {
    if ('itemId' in op && state.items[op.itemId] === current.items[op.itemId])
      state.items[op.itemId] = structuredClone(current.items[op.itemId])
    try {
      applyOperation(state, op, entry)
    } catch (error) {
      if (error instanceof Error && 'itemId' in op)
        throw new Error(op.itemId + ' · ' + error.message, { cause: error })
      throw error
    }
  }
  state.revision = entry.revision
  state.updatedAt = input.at
  state.auditLog = [...current.auditLog, entry]
  if (entry.patchId) state.appliedPatchIds = [...current.appliedPatchIds, entry.patchId]
  return state
}

export function fromLegacy(legacy: Legacy): CourseState {
  const { startDate, timezone, updatedAt, stateId, appliedPatchIds, weakTopics, nextAction } = legacy
  const course = createCourse({ startDate, timezone }, updatedAt, stateId)
  const seen = new Set<string>()
  requireThat(new Set(appliedPatchIds).size === appliedPatchIds.length, 'Повтор patchId в старой копии.')
  for (const [id, old] of Object.entries(legacy.items)) {
    const item = course.items[id]
    const lesson = unit(id).kind === 'lesson'
    for (const a of old.attempts) {
      requireThat(!seen.has(a.attemptId), 'Попытка v1 встречается дважды.')
      seen.add(a.attemptId)
      validEvent(a.submittedAt, a.reviewedAt, updatedAt, item.attempts.at(-1))
      requireThat(
        (a.reviewedAt === null) === (a.outcome === 'submitted') &&
          (a.score === null) === (lesson || a.reviewedAt === null),
        'Противоречивая попытка v1.',
      )
      requireThat(
        a.outcome !== 'passed' || (a.substantive && (lesson || (a.score ?? 0) >= 60)),
        'Неверный зачёт v1.',
      )
      requireThat(
        a.verification !== 'executed' || a.executionEvidence,
        'Не указано свидетельство запуска v1.',
      )
      item.attempts.push({ ...a, op: 'legacy_attempt', policyVersion: 'legacy' })
    }
    requireThat(
      old.attempts.length
        ? old.status === old.attempts.at(-1)?.outcome
        : ['in_progress', 'not_started'].includes(old.status),
      'Статус v1 не совпадает с историей.',
    )
    requireThat(
      !old.originalDueAt || old.originalDueAt === item.originalDueAt,
      'Неверный исходный срок v1.',
    )
    for (const t of old.transfers) {
      requireThat(
        t.from === item.effectiveDueAt &&
          Date.parse(t.dueAt) > Date.parse(t.from) &&
          Date.parse(t.at) <= Date.parse(updatedAt),
        'Неверная история переноса v1.',
      )
      item.effectiveDueAt = t.dueAt
      item.transfers.push(t)
    }
    requireThat(
      !old.effectiveDueAt || old.effectiveDueAt === item.effectiveDueAt,
      'Перенос v1 без истории.',
    )
    item.status = old.status
  }
  return {
    ...course,
    origin: { ...course.origin, legacy },
    revision: legacy.revision,
    appliedPatchIds,
    weakTopics,
    nextAction,
  }
}
