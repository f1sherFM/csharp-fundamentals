import { Suspense, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  CalendarClock,
  FilePenLine,
  MessageSquareText,
  Play,
  Send,
} from 'lucide-react'
import { prepareManual } from '../application/changes'
import { errorMessage } from '../application/validation'
import { chatFor, promptFor } from '../application/teacher'
import type { Result } from '../domain/assessment'
import { kinds } from '../domain/catalog'
import { assistanceLabels, criteria, weights, criterionKeys } from '../domain/integrity'
import { useCourse, useSession, localTime } from './session'
import { Badge, Copy, Empty, ErrorBox, ItemRow, icons } from './common'
import { findLecture } from './lecture-loader'
import { hasPracticeBrief, PracticeBrief } from './practice'
import { ReviewInfo, VerificationInfo } from './changes'
import { AppealDialog, AttemptDialog, TransferDialog } from './forms'

export function Attempts({ row }: { row: Result }) {
  const { state } = useCourse()
  const entry = state.auditLog
  const when = (date: string) =>
    localTime(date, state.timezone, { dateStyle: 'short', timeStyle: 'medium' })
  if (!row.attempts.length)
    return <Empty>Сдач пока нет. После отправки преподавателю зафиксируйте первую попытку.</Empty>
  return (
    <>
      {row.attempts
        .map((v, i) => {
          const a = v.attempt
          const submission = entry
            .flatMap((e) => e.operations)
            .find((o) => o.op === 'submit_attempt' && o.attemptId === a.attemptId)
          return (
            <article className="attempt border-row stack" key={a.attemptId}>
              <div className="between">
                <strong>
                  Попытка {i + 1}
                  {v.score !== null ? ' · ' + v.score + ' / 100' : ''}
                </strong>
                <Badge status={v.outcome} />
              </div>
              <div className="text-sm">
                <p>
                  Сдача · {when(a.submittedAt)} · {v.substantive ? 'Содержательная' : 'Несодержательная'}
                </p>
                <p>Проверка · {a.reviewedAt ? when(a.reviewedAt) : 'Ожидается'}</p>
                <p className="muted">
                  <code>{a.attemptId}</code>
                </p>
                {'replacesAttemptId' in a && a.replacesAttemptId && (
                  <p>
                    После <code>{a.replacesAttemptId}</code>
                  </p>
                )}
                {submission?.op === 'submit_attempt' && (
                  <p>
                    При сдаче · {submission.assistance && assistanceLabels[submission.assistance]}{' '}
                    {submission.feedback}
                  </p>
                )}
              </div>
              {a.op === 'review_attempt' && (
                <>
                  {a.score !== null && (
                    <div className="summary-box text-sm">
                      <b>
                        По рубрике {a.rawScore} · Предел попытки {v.scoreCap} · Итог {v.score} / 100
                      </b>
                      <p>
                        Предел с учётом помощи · {v.integrityCap}. Предел ID после попытки ·{' '}
                        {v.permanentCap}.
                      </p>
                      {v.reasons.map((reason) => (
                        <p key={reason}>{reason}</p>
                      ))}
                    </div>
                  )}
                  <div>
                    <h3 className="mb-2">
                      Исходная проверка · политика {a.policyVersion}
                      {a.score !== null ? ' · ' + a.score + '/100' : ''}
                    </h3>
                    <ReviewInfo review={a} />
                  </div>
                  {row.item.corrections
                    .filter((o) => o.attemptId === a.attemptId)
                    .map((o, j) => (
                      <div className="notice" key={j}>
                        Апелляция → {assistanceLabels[o.correctedAssistance]} · {o.reason} · {o.evidence}
                      </div>
                    ))}
                </>
              )}
              {a.op === 'legacy_attempt' && (
                <div>
                  <p>Историческая запись v1. Помощь и защита неизвестны.</p>
                  <VerificationInfo method={a.verification} evidence={a.executionEvidence} />
                  <p>{a.feedback}</p>
                </div>
              )}
              {a.op === 'submit_attempt' && a.variantId && (
                <p>Вариант {a.variantId} · защита ожидается</p>
              )}
            </article>
          )
        })
        .reverse()}
    </>
  )
}
export function UnitPage({ id }: { id: string }) {
  const { state, report, now } = useCourse()
  const { busy, save } = useSession()
  const row = report.index.get(id)
  const [dialog, setDialog] = useState('')
  const [error, setError] = useState('')
  const close = () => setDialog('')
  if (!row)
    return (
      <section className="panel">
        <h1>Работа не найдена</h1>
        <a className="link" href="#program">
          Вернуться к программе
        </a>
      </section>
    )
  const { kind, moduleId, attempts, item } = row
  const Icon = icons[kind]
  const lesson = kind === 'lesson'
  const LocalLecture = lesson ? findLecture(id) : undefined
  const localPractice = (kind === 'practice' || kind === 'lab') && hasPracticeBrief(id)
  const module = report.reports.find((m) => m.id === moduleId)!
  const prompt = promptFor(row, Boolean(LocalLecture) || localPractice)
  const date = (utc: string) => localTime(utc, state.timezone)
  async function start() {
    try {
      await save(prepareManual(state, [{ op: 'start_item', itemId: id }], 'Студент начал работу'))
    } catch (e) {
      setError(errorMessage(e))
    }
  }
  return (
    <>
      <div className="between">
        <a className="link" href={'#program/' + moduleId}>
          <ArrowLeft />
          Программа · {moduleId}
        </a>
        <a className="link" href={'#exchange/' + id}>
          Контекст работы <ArrowRight />
        </a>
      </div>
      <section className="panel stack">
        <div className="between">
          <span className="flex items-center gap-3">
            <span className={'type-icon ' + kind}>
              <Icon />
            </span>
            {id} · {kinds[kind]}
          </span>
          <Badge status={item.status} debt={row.debt} />
        </div>
        <h1>{row.title}</h1>
        <p className="muted">
          Неделя {row.week}
          {LocalLecture ? ' · 60–80 мин с практикой' : row.minutes ? ' · ' + row.minutes + ' мин' : ''} ·
          Сдать до {date(item.effectiveDueAt)} · {state.timezone}
        </p>
        {row.scope && (
          <p>
            {row.scope}. Экзамен проходит без подсказок и ИИ. Используйте отдельный чат для каждого
            варианта.
          </p>
        )}
        {row.lessonId && (
          <a href={'#unit/' + row.lessonId} className="link self-start">
            К занятию · {row.lessonId}
          </a>
        )}
        {!module.previousPassed && (
          <p className="notice warning">Официальный зачёт модуля требует завершения предыдущего.</p>
        )}
        {row.graceUntil && row.graceUntil >= Date.parse(now) ? (
          <p className="notice warning">
            Для сохранения своевременности сдайте исправление до{' '}
            {date(new Date(row.graceUntil).toISOString())}.
          </p>
        ) : null}
        {row.awaiting && (
          <p className="notice">
            Передайте обновлённый Teacher Context преподавателю. После проверки импортируйте отчёт или
            перенесите его вручную.
          </p>
        )}
        {!lesson && (
          <div className="summary-box between">
            <span>
              Текущий балл · <b>{row.score === null ? '—' : row.score + ' / 100'}</b>
            </span>
            <span>
              Постоянный предел · <b>{row.permanentCap} / 100</b>
            </span>
          </div>
        )}
        <div className="actions">
          {item.status === 'not_started' && (
            <button className="btn primary" disabled={busy} onClick={start}>
              <Play />
              {lesson ? 'Начать занятие' : 'Начать работу'}
            </button>
          )}
          {!row.awaiting && (
            <button
              className={'btn ' + (item.status === 'not_started' ? 'secondary' : 'primary')}
              onClick={() => setDialog('submit')}
            >
              <Send />
              {attempts.length ? 'Сдать повторно' : 'Отметить сдачу'}
            </button>
          )}
          <button
            className={'btn ' + (row.awaiting ? 'primary' : 'secondary')}
            onClick={() => setDialog('review')}
          >
            <FilePenLine />
            Внести проверку
          </button>
          <a className="link" href="#exchange/import">
            Импорт отчёта <ArrowRight />
          </a>
        </div>
        <ErrorBox message={error} />
      </section>
      {LocalLecture && (
        <Suspense fallback={<p role="status">Загружаем лекцию…</p>}>
          <LocalLecture />
        </Suspense>
      )}
      <div className="detail-grid">
        <div className="stack">
          {lesson && (
            <section className="panel">
              <h2>Практика занятия</h2>
              {module.rows
                .filter((r) => r.lessonId === id)
                .map((r) => (
                  <ItemRow key={r.id} row={r} compact />
                ))}
            </section>
          )}
          {localPractice && <PracticeBrief id={id} />}
          <section className="panel stack">
            <h2 className="flex items-center gap-2">
              <MessageSquareText />
              {LocalLecture || localPractice ? 'Консультация и проверка · ' : 'Чат '}
              {chatFor(row)}
            </h2>
            <p className="muted text-sm">
              Приложите свежий Teacher Context. Код и тестовые примеры передавайте только в выбранном
              чате.
            </p>
            <details>
              <summary>Посмотреть запрос</summary>
              <p className="text-sm whitespace-pre-line">{prompt}</p>
            </details>
            <Copy label="Скопировать запрос" text={prompt} />
          </section>
          <section className="panel">
            <h2>История попыток · {attempts.length}</h2>
            <Attempts row={row} />
            {!row.awaiting && attempts.some((a) => a.assistance) && (
              <button className="btn secondary mt-4" onClick={() => setDialog('appeal')}>
                Апелляция по уровню помощи
              </button>
            )}
          </section>
        </div>
        <div className="stack">
          <section className="panel stack">
            <h2>Условия зачёта</h2>
            {lesson ? (
              <p>
                Теория, самостоятельная практика и контрольное объяснение. Каждая из трёх задач
                оценивается отдельно.
              </p>
            ) : (
              <>
                <p>
                  Минимум 60 из 100 и успешная защита.{' '}
                  {kind === 'lab'
                    ? 'Предъявите код, воспроизводимые тесты, ответы на 2–3 вопроса и самостоятельную модификацию или эквивалентную задачу.'
                    : kind === 'exam'
                      ? 'Требуется короткая защита после экзамена.'
                      : 'Ответьте минимум на один контрольный вопрос.'}
                </p>
                <div className="rubric-list text-sm">
                  {criterionKeys.map((k) => (
                    <div key={k} className="between">
                      <span>{criteria[k]}</span>
                      <b>{weights(kind)[k]}</b>
                    </div>
                  ))}
                </div>
                <details className="text-sm">
                  <summary>Помощь и пересдачи</summary>
                  <p>
                    Самостоятельно или с разрешённой теорией — до 100, существенная помощь — до 85. После
                    существенной помощи вернуть 100 можно на новом самостоятельном варианте.
                  </p>
                  <p className="mt-2">
                    Готовое решение и подтверждённое списывание — до 59, без зачёта. На новом
                    самостоятельном варианте предел ID — 85 и 74 соответственно. После провала защиты и
                    при пересдаче экзамена тоже нужен новый вариант.
                  </p>
                </details>
              </>
            )}
          </section>
          <section className="panel stack">
            <h2>Срок сдачи</h2>
            <p>
              Исходный · {date(item.originalDueAt)}
              <br />
              Текущий · {date(item.effectiveDueAt)}
            </p>
            {item.transfers.map((t, i) => (
              <div key={i} className="summary-box text-sm">
                <p>
                  {date(t.from)} → {date(t.dueAt)}
                </p>
                <p>
                  {t.reason} · {date(t.at)}
                </p>
              </div>
            ))}
            <button className="btn secondary" onClick={() => setDialog('transfer')}>
              <CalendarClock />
              Перенести срок
            </button>
          </section>
        </div>
      </div>
      {(dialog === 'review' || dialog === 'submit') && (
        <AttemptDialog row={row} reviewing={dialog === 'review'} close={close} />
      )}
      {dialog === 'transfer' && <TransferDialog row={row} close={close} />}
      {dialog === 'appeal' && <AppealDialog row={row} close={close} />}
    </>
  )
}
