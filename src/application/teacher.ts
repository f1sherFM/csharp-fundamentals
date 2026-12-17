import type { CourseState } from '../domain/contracts'
import { modules, type Unit } from '../domain/catalog'
import { assess, displayScore, type Result } from '../domain/assessment'
import { requireThat } from '../domain/integrity'

function selectedItem(row: Result, feedback: boolean) {
  const { latest, item } = row
  const last = latest?.attempt
  return {
    itemId: row.id,
    status: item.status,
    effectiveDueAt: item.effectiveDueAt,
    permanentCap: row.permanentCap,
    score: row.score,
    latest:
      last && latest
        ? {
            attemptId: last.attemptId,
            submittedAt: last.submittedAt,
            reviewedAt: last.reviewedAt,
            outcome: latest.outcome,
            score: latest.score,
            substantive: latest.substantive,
            verification: last.verification,
            assistance: latest.assistance,
            defense:
              last.op === 'review_attempt' && last.score !== null ? last.defense.outcome : undefined,
            rawScore: last.op === 'review_attempt' && last.score !== null ? last.rawScore : undefined,
            feedback: feedback ? last.feedback : undefined,
          }
        : null,
    history: row.attempts.map(({ attempt, assistance }) => ({
      attemptId: attempt.attemptId,
      variantId: 'variantId' in attempt ? attempt.variantId : undefined,
      replacesAttemptId: 'replacesAttemptId' in attempt ? attempt.replacesAttemptId : undefined,
      assistance,
      policyVersion: 'policyVersion' in attempt ? attempt.policyVersion : undefined,
      defense:
        attempt.op === 'review_attempt' && attempt.score !== null ? attempt.defense.outcome : undefined,
    })),
  }
}
export function teacherContext(
  state: CourseState,
  now: string,
  moduleId: string,
  ids: string[],
  feedback = false,
) {
  const report = assess(state, now)
  const selected = report.reports.find((m) => m.id === moduleId)
  requireThat(
    selected && ids.length > 0 && ids.every((id) => selected.rows.some((r) => r.id === id)),
    'Выберите работы одного модуля.',
  )
  const {
    courseId,
    curriculumVersion,
    schemaVersion,
    policyVersion,
    stateId,
    revision,
    startDate,
    timezone,
    weakTopics,
    nextAction,
  } = state
  const brief = (r: Result) => ({ itemId: r.id, dueAt: r.item.effectiveDueAt })
  return {
    kind: 'teacher-context',
    courseId,
    curriculumVersion,
    schemaVersion,
    policyVersion,
    stateId,
    revision,
    exportedAt: now,
    startDate,
    timezone,
    activeModule: report.active.id,
    selectedModule: moduleId,
    progress: report.totals,
    grades: report.reports.map((r) => ({
      moduleId: r.id,
      earned: r.score,
      final: r.final,
      credited: r.credited,
      passed: r.passed,
    })),
    upcoming: report.upcoming.slice(0, 10).map(brief),
    debts: report.debts.map(brief),
    weakTopics,
    nextAction: nextAction ?? report.next?.id ?? null,
    items: selected.rows.filter((r) => ids.includes(r.id)).map((r) => selectedItem(r, feedback)),
  }
}
export type TeacherContext = ReturnType<typeof teacherContext>
const safeText = (s: string) => s.replace(/[\n\r]/g, ' ').replace(/[\\#\x60|<>[\]*_!]/g, '\\$&')
export function markdown(c: TeacherContext) {
  const list = (rows: TeacherContext['upcoming']) =>
    rows.map((r) => r.itemId + ' (' + r.dueAt + ')').join(', ') || '—'
  return [
    '# Teacher Context · ' + c.courseId,
    'Каталог ' +
      c.curriculumVersion +
      ' · schemaVersion ' +
      c.schemaVersion +
      ' · policyVersion ' +
      c.policyVersion,
    'stateId: ' + c.stateId + ' · revision: ' + c.revision + ' · ' + c.exportedAt,
    'Старт ' +
      c.startDate +
      ' · ' +
      c.timezone +
      ' · активный модуль ' +
      c.activeModule +
      ' · выбрано ' +
      c.selectedModule,
    'Прогресс ' +
      c.progress.passed +
      '/' +
      c.progress.total +
      ' · своевременно по истёкшим срокам ' +
      (c.progress.due ? c.progress.timelyDue + '/' + c.progress.due : '—'),
    'Ближайшие сроки UTC — ' + list(c.upcoming),
    'Долги — ' + list(c.debts),
    'Слабые темы — ' + (c.weakTopics.map(safeText).join(', ') || '—'),
    'Далее — ' + (c.nextAction ?? '—'),
    '## Баллы',
    c.grades
      .map(
        (g) =>
          '- ' +
          g.moduleId +
          ' · ' +
          g.passed +
          '/37 · ' +
          displayScore(g.earned) +
          '/100 · ' +
          (g.final ? 'итог' : 'набрано') +
          ' · ' +
          (g.credited ? 'зачтён' : 'не зачтён'),
      )
      .join('\n'),
    '## Выбранные работы',
    ...c.items.map((r) =>
      [
        '### ' + r.itemId + ' · ' + r.status,
        'Срок ' + r.effectiveDueAt + ' · потолок ' + r.permanentCap + ' · балл ' + (r.score ?? '—'),
        r.latest
          ? 'Последняя попытка: ' +
            r.latest.attemptId +
            ' · сдача ' +
            r.latest.submittedAt +
            ' · проверка ' +
            (r.latest.reviewedAt ?? '—') +
            ' · ' +
            r.latest.verification +
            ' · substantive=' +
            r.latest.substantive +
            ' · rawScore ' +
            (r.latest.rawScore ?? '—') +
            ' · score ' +
            (r.latest.score ?? '—')
          : '',
        r.latest?.feedback ? 'Отзыв: ' + safeText(r.latest.feedback) : '',
        ...r.history.map(
          (h) =>
            '- ' +
            [
              h.attemptId,
              h.variantId && safeText(h.variantId),
              h.assistance,
              h.defense,
              h.policyVersion,
              h.replacesAttemptId && 'замена ' + h.replacesAttemptId,
            ]
              .filter(Boolean)
              .join(' · '),
        ),
      ]
        .filter(Boolean)
        .join('\n\n'),
    ),
  ].join('\n\n')
}

export function chatFor(u: Unit) {
  return u.kind === 'lab'
    ? '07 · Лабораторные'
    : u.kind === 'exam'
      ? '08 · Экзамены'
      : u.moduleId.slice(1) + ' · ' + modules.find((m) => m.id === u.moduleId)?.title
}
export function promptFor(row: Result, hasLocalMaterial = false) {
  const item = row.id + ' «' + row.title + '»'
  const role = {
    lesson:
      'Преподаватель модуля ' +
      row.moduleId +
      '. Проведи занятие ' +
      item +
      ' с нуля. Объясни цель, теорию и примеры, затем дай три задачи по одной.',
    practice:
      'Преподаватель модуля ' +
      row.moduleId +
      '. Дай задачу ' +
      item +
      ' из урока ' +
      row.lessonId +
      ', ограничения, примеры и критерии без решения.',
    lab:
      'Преподаватель лабораторных. Выдай условие ' + item + ', критерии и тестовые примеры без решения.',
    exam:
      'Экзаменатор. Подготовь новый вариант ' +
      item +
      '. До начала зафиксируй время (' +
      row.minutes +
      ' мин), условия, инструменты и критерии. Без ИИ, подсказок и чужих решений.',
  }[row.kind]
  const verification = {
    lesson: 'Проверь обсуждение теории, практику и контрольное объяснение. Задачи оцени отдельно.',
    practice: 'После сдачи задай минимум один контрольный вопрос.',
    lab: 'Проверь код и воспроизводимые тесты. Проведи защиту (2–3 вопроса и самостоятельное изменение или эквивалентная задача). В defense.evidence зафиксируй и практический результат.',
    exam: 'После сдачи проведи короткую защиту, укажи практический результат в defense.evidence и зафиксируй соблюдение правил экзамена.',
  }[row.kind]
  return [
    row.awaiting
      ? 'Проверь сданную работу ' +
        item +
        '. Сохрани attemptId, submittedAt и данные варианта из контекста.'
      : hasLocalMaterial
        ? 'Изучаю ' +
          item +
          ' по материалам LMS. Условие или вопрос и мою попытку приложу отдельно. Помоги разобраться и подготовиться к проверке без готового решения.'
        : role,
    verification,
    !row.awaiting && row.latest && row.kind !== 'lesson'
      ? 'Это повторная сдача. Проверь историю и постоянный предел, при необходимости дай новый вариант и укажи replacesAttemptId.'
      : '',
    'Следуй CHAT_WORKFLOW, ASSESSMENT, ACADEMIC_INTEGRITY 1.2 и AI_PROTOCOL v2. Не подсказывай на защите. Зафиксируй помощь, основания, рубрику и фактический способ проверки для оцениваемых работ. Не выдумывай запуск.',
    'После проверки подготовь отзыв и teacher-patch (schemaVersion 2, policyVersion "1.2") для свежего teacher-context. При verification=executed укажи executionEvidence. Если контекста или времени события нет, сначала запроси их.',
  ]
    .filter(Boolean)
    .join('\n')
}
