import { useState } from 'react'
import { ArrowRight, ShieldCheck } from 'lucide-react'
import type { Change } from '../application/changes'
import { errorMessage } from '../application/validation'
import { unit } from '../domain/catalog'
import { result } from '../domain/assessment'
import { assistanceLabels, criteria, criterionKeys, weights } from '../domain/integrity'
import type { LocalOperation, Review, Verification } from '../domain/contracts'
import { ErrorBox, statusLabels, verificationLabels } from './common'
import { localTime, useSession } from './session'

export const operationLabels: Record<LocalOperation['op'], string> = {
  start_item: 'Начать работу',
  submit_attempt: 'Сдача',
  review_attempt: 'Проверка',
  correct_integrity: 'Апелляция',
  set_deadline: 'Перенос срока',
  set_learning_notes: 'Учебные заметки',
  configure_course: 'Параметры курса',
}
export function VerificationInfo({ method, evidence }: { method: Verification; evidence?: string }) {
  return (
    <p>
      Проверка · {verificationLabels[method]}
      {evidence ? ' · ' + evidence : ''}
    </p>
  )
}
export function ReviewInfo({ review }: { review: Review }) {
  const limits = weights(unit(review.itemId).kind)
  return (
    <div className="review-info">
      {review.score !== null && (
        <>
          <div className="rubric-list">
            {criterionKeys.map((k) => (
              <div className="between" key={k}>
                <span>{criteria[k]}</span>
                <b>
                  {review.rubric[k]} / {limits[k]}
                </b>
              </div>
            ))}
            <div className="between">
              <b>По рубрике</b>
              <b>{review.rawScore} / 100</b>
            </div>
          </div>
          <p>
            <b>Вариант</b> · {review.variantId}
          </p>
          <p>
            <b>Помощь</b> · {assistanceLabels[review.assistance]}
            <br />
            {review.assistanceEvidence}
          </p>
          <p>
            <b>Защита</b> · {review.defense.outcome === 'demonstrated' ? 'Пройдена' : 'Не пройдена'}
            <br />
            {review.defense.evidence}
          </p>
        </>
      )}
      <VerificationInfo method={review.verification} evidence={review.executionEvidence} />
      <p>
        <b>Отзыв</b>
        <br />
        {review.feedback}
      </p>
    </div>
  )
}

export function OperationInfo({ op, zone }: { op: LocalOperation; zone: string }) {
  const date = (at: string) => localTime(at, zone, { dateStyle: 'short', timeStyle: 'medium' })
  return (
    <div className="operation">
      <b>
        {'itemId' in op && op.itemId + ' · '}
        {operationLabels[op.op]}
      </b>
      {'attemptId' in op && (
        <p>
          <code>{op.attemptId}</code>
        </p>
      )}
      {'submittedAt' in op && (
        <p>
          Сдача · {date(op.submittedAt)} · {op.substantive ? 'Содержательная' : 'Несодержательная'}
        </p>
      )}
      {'replacesAttemptId' in op && op.replacesAttemptId && (
        <p>
          После <code>{op.replacesAttemptId}</code>
        </p>
      )}
      {op.op === 'review_attempt' && (
        <>
          <p>
            {date(op.reviewedAt)} · {statusLabels[op.outcome]}
            {op.score !== null ? ' · ' + op.score + ' / 100' : ''}
          </p>
          <ReviewInfo review={op} />
        </>
      )}
      {op.op === 'submit_attempt' && (
        <>
          {op.assistance && (
            <p>
              {op.variantId} · {assistanceLabels[op.assistance]}
            </p>
          )}
          {op.feedback && <p>{op.feedback}</p>}
        </>
      )}
      {op.op === 'correct_integrity' && (
        <p>
          {assistanceLabels[op.correctedAssistance]} · {op.reason}
          <br />
          {op.evidence}
        </p>
      )}
      {op.op === 'set_deadline' && (
        <p>
          {date(op.dueAt)} · {op.reason}
        </p>
      )}
      {op.op === 'set_learning_notes' && (
        <p>
          Слабые темы · {op.weakTopics.join(', ') || '—'}
          <br />
          Следующий шаг · {op.nextAction ?? '—'}
        </p>
      )}
      {op.op === 'configure_course' && (
        <p>
          {op.startDate} · {op.timezone}
        </p>
      )}
    </div>
  )
}

function Differences({ change }: { change: Change }) {
  const { before, after, operations } = change
  const ids = [...new Set(operations.flatMap((o) => ('itemId' in o ? [o.itemId] : [])))]
  return (
    <>
      {ids.map((id) => {
        const u = unit(id)
        const prev = result(before, u, after.updatedAt),
          next = result(after, u, after.updatedAt)
        return (
          <div key={id} className="diff">
            <strong>
              {id} · {u.title}
            </strong>
            <div className="diff-row">
              <span>{statusLabels[prev.item.status]}</span>
              <ArrowRight />
              <b>{statusLabels[next.item.status]}</b>
            </div>
            {u.kind !== 'lesson' && (
              <>
                <div className="diff-row">
                  <span>Балл {prev.score ?? '—'}</span>
                  <ArrowRight />
                  <b>{next.score ?? '—'}</b>
                </div>
                <div className="diff-row">
                  <span>Предел ID {prev.permanentCap}</span>
                  <ArrowRight />
                  <b>{next.permanentCap}</b>
                </div>
                {next.latest?.scoreCap !== undefined && (
                  <p>Предел попытки · {next.latest.scoreCap} / 100</p>
                )}
                {next.latest?.reasons.map((reason) => (
                  <p className="muted" key={reason}>
                    {reason}
                  </p>
                ))}
              </>
            )}
            {prev.due !== next.due && (
              <div className="diff-row">
                <span>{localTime(prev.item.effectiveDueAt, before.timezone)}</span>
                <ArrowRight />
                <b>{localTime(next.item.effectiveDueAt, after.timezone)}</b>
              </div>
            )}
            {next.attempts.map((v, i) => {
              const old = prev.attempts[i]
              if (
                !old ||
                old.attempt.reviewedAt === null ||
                (old.score === v.score && old.assistance === v.assistance && old.outcome === v.outcome)
              )
                return null
              return (
                <p key={i}>
                  Попытка {i + 1} · {old.assistance && assistanceLabels[old.assistance]} ({old.score},{' '}
                  {statusLabels[old.outcome]}) → {v.assistance && assistanceLabels[v.assistance]} (
                  {v.score}, {statusLabels[v.outcome]})
                </p>
              )
            })}
          </div>
        )
      })}
      {operations.some((o) => o.op === 'set_learning_notes') && (
        <p>
          Заметки · {before.weakTopics.join(', ') || '—'} → {after.weakTopics.join(', ') || '—'}
          <br />
          Далее · {before.nextAction ?? '—'} → {after.nextAction ?? '—'}
        </p>
      )}
    </>
  )
}

export function Confirm({
  change,
  done,
  cancel,
}: {
  change: Change
  done: () => void
  cancel: () => void
}) {
  const { save, busy } = useSession()
  const [error, setError] = useState('')
  const [admin, setAdmin] = useState(false)
  const [evidence, setEvidence] = useState(false)
  const entry = change.after.auditLog.at(-1)
  const checkEvidence = change.operations.some(
    (op) => op.op === 'review_attempt' && ['lab', 'exam'].includes(unit(op.itemId).kind),
  )
  async function apply() {
    try {
      await save(change, admin)
      done()
    } catch (e) {
      setError(errorMessage(e))
    }
  }
  if (change.duplicate)
    return (
      <div className="notice success">
        <ShieldCheck />
        Этот патч уже применён. Изменений нет.
      </div>
    )
  return (
    <div className="stack">
      <div>
        <h2>Проверка изменений</h2>
        <p className="muted text-sm">
          r{change.before.revision} → r{change.after.revision} · {entry?.reason}
        </p>
        {entry?.patchId && (
          <p>
            Патч <code>{entry.patchId}</code>
          </p>
        )}
      </div>
      <Differences change={change} />
      <section className="summary-box text-sm">
        {change.operations.map((op, i) => (
          <OperationInfo op={op} key={i} zone={change.before.timezone} />
        ))}
      </section>
      {checkEvidence && (
        <label className="check">
          <input type="checkbox" checked={evidence} onChange={(e) => setEvidence(e.target.checked)} />В
          свидетельстве защиты указан результат практической части или причина её отсутствия.
        </label>
      )}
      {change.admin && (
        <label className="check">
          <input type="checkbox" checked={admin} onChange={(e) => setAdmin(e.target.checked)} />
          Как администратор курса подтверждаю основания и последствия изменений.
        </label>
      )}
      <ErrorBox message={error} />
      <div className="actions">
        <button
          className="btn primary"
          disabled={busy || (change.admin && !admin) || (checkEvidence && !evidence)}
          onClick={apply}
        >
          Подтвердить и применить
        </button>
        <button className="btn secondary" disabled={busy} onClick={cancel}>
          Назад
        </button>
      </div>
    </div>
  )
}
