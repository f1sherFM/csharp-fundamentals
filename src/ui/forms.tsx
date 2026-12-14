import { useState, type FormEvent, type ReactNode } from 'react'
import { prepareManual, type Change } from '../application/changes'
import { errorMessage } from '../application/validation'
import type { Result } from '../domain/assessment'
import { localInput, toUTC } from '../domain/calendar'
import {
  assistanceSchema,
  nonempty,
  outcomeSchema,
  verificationSchema,
  type Assistance,
  type LocalOperation,
  type Rubric,
} from '../domain/contracts'
import {
  assistanceLabels,
  caps,
  criteria,
  criterionKeys,
  disqualifies,
  newVariantRequired,
  rawPoints,
  weights,
} from '../domain/integrity'
import { useCourse } from './session'
import { Dialog, ErrorBox, verificationLabels } from './common'
import { Confirm } from './changes'

type Build = (data: FormData) => LocalOperation
const value = (data: FormData, key: string) => String(data.get(key) ?? '').trim()

export function ManualDialog({
  title,
  close,
  children,
  build,
  reasonLabel = 'Причина ручной записи',
}: {
  title: string
  close: () => void
  children: ReactNode
  build: Build
  reasonLabel?: string
}) {
  const { state } = useCourse()
  const [error, setError] = useState('')
  const [change, setChange] = useState<Change>()
  function preview(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const data = new FormData(e.currentTarget)
    try {
      setChange(prepareManual(state, [build(data)], value(data, 'reason')))
      setError('')
      e.currentTarget.closest('dialog')?.scrollTo(0, 0)
    } catch (err) {
      setError(errorMessage(err))
    }
  }
  return (
    <Dialog title={title} close={close} wide>
      <div hidden={!!change}>
        <form onSubmit={preview} className="stack">
          {children}
          <label>
            {reasonLabel}
            <input name="reason" required maxLength={8000} />
          </label>
          <ErrorBox message={error} />
          <div className="actions">
            <button className="btn primary" type="submit">
              Проверить запись
            </button>
            <button className="btn secondary" type="button" onClick={close}>
              Отмена
            </button>
          </div>
        </form>
      </div>
      {change && <Confirm change={change} done={close} cancel={() => setChange(undefined)} />}
    </Dialog>
  )
}

const assistOptions = (row: Result) =>
  assistanceSchema.options
    .filter((a) => row.kind !== 'exam' || a !== 'substantial')
    .map((a) => (
      <option key={a} value={a}>
        {assistanceLabels[a]}
      </option>
    ))
function DefenseFields({
  row,
  defense,
  setDefense,
}: {
  row: Result
  defense: string
  setDefense: (value: string) => void
}) {
  const isLab = row.kind === 'lab'
  return (
    <fieldset className="stack">
      <legend className="mb-2">
        <b>Защита</b>
      </legend>
      <p className="hint">
        {isLab
          ? 'Нужны воспроизводимые тесты, 2–3 контрольных вопроса и самостоятельное изменение программы или эквивалентная задача.'
          : row.kind === 'exam'
            ? 'Короткая защита после экзамена, без подсказок.'
            : 'Минимум один контрольный вопрос после сдачи решения.'}{' '}
        До окончания защиты оставьте работу на проверке.
      </p>
      <label>
        Результат защиты
        <select required value={defense} onChange={(e) => setDefense(e.target.value)}>
          <option value="">Выберите результат</option>
          <option value="demonstrated">Знания подтверждены</option>
          <option value="not_demonstrated">Не подтверждены</option>
        </select>
      </label>
      <label>
        Свидетельство защиты
        <textarea
          name="defenseEvidence"
          maxLength={4000}
          required
          placeholder="Что спросили и что объяснил студент. При отсутствии защиты — причина."
        />
      </label>
      {(isLab || row.kind === 'exam') && (
        <label>
          Практическая часть защиты
          <textarea
            name="practical"
            required
            maxLength={3800}
            placeholder="Результат изменения или задания, либо причина отсутствия"
          />
        </label>
      )}
    </fieldset>
  )
}

export function AttemptDialog({
  row,
  reviewing,
  close,
}: {
  row: Result
  reviewing: boolean
  close: () => void
}) {
  const { state } = useCourse()
  const { timezone } = state
  const lesson = row.kind === 'lesson'
  const pending = row.awaiting ? row.latest?.attempt : undefined
  const submitted = pending?.op === 'submit_attempt' ? pending : undefined
  const previous = pending ? row.attempts.slice(0, -1) : row.attempts
  const last = previous.at(-1)?.attempt
  const [assistance, setAssistance] = useState<Assistance | ''>(submitted?.assistance ?? '')
  const [defense, setDefense] = useState('')
  const [verification, setVerification] = useState('')
  const [outcome, setOutcome] = useState('')
  const [substantive, setSubstantive] = useState(pending ? (pending.substantive ? 'yes' : 'no') : '')
  const [rubric, setRubric] = useState<Partial<Rubric>>({})
  const [time] = useState(() => localInput(new Date().toISOString(), timezone))
  const failed = defense === 'not_demonstrated'
  const blocked = !!assistance && disqualifies(assistance)
  const limit = assistance
    ? caps(row.permanentCap, assistance, failed ? 'not_demonstrated' : 'demonstrated').scoreCap
    : row.permanentCap
  const total = criterionKeys.reduce((n, k) => n + (rubric[k] ?? 0), 0)
  const score = Math.min(limit, total)
  const canPass =
    substantive === 'yes' &&
    (lesson ||
      (!blocked &&
        defense === 'demonstrated' &&
        score >= 60 &&
        (row.permanentCap === 100 || assistance === 'independent')))
  const newVariant = newVariantRequired(row.kind, previous, assistance || undefined)
  const limits = weights(row.kind)
  const needPractice = row.kind === 'lab' || row.kind === 'exam'
  function build(data: FormData): LocalOperation {
    const identity = {
      itemId: row.id,
      attemptId: pending?.attemptId ?? crypto.randomUUID(),
      submittedAt: pending?.submittedAt ?? toUTC(value(data, 'submittedAt'), timezone),
      substantive: !blocked && value(data, 'substantive') === 'yes',
      feedback: value(data, 'feedback'),
    }
    const oldId = submitted ? submitted.replacesAttemptId : last?.attemptId
    const variant = () => ({
      variantId: submitted?.variantId ?? value(data, 'variantId'),
      assistance: assistanceSchema.parse(assistance),
      ...(oldId ? { replacesAttemptId: oldId } : {}),
    })
    if (!reviewing) return { ...identity, op: 'submit_attempt', ...(!lesson ? variant() : {}) }
    const review = {
      ...identity,
      op: 'review_attempt' as const,
      reviewedAt: toUTC(value(data, 'reviewedAt'), timezone),
      verification: verificationSchema.parse(verification),
      ...(verification === 'executed' ? { executionEvidence: value(data, 'executionEvidence') } : {}),
      outcome: outcomeSchema.parse(canPass ? outcome : 'revision_required'),
    }
    if (lesson) return { ...review, score: null }
    const breakdown: Rubric = {
      correctness: Number(data.get('correctness')),
      edgeCases: Number(data.get('edgeCases')),
      readability: Number(data.get('readability')),
      understanding: Number(data.get('understanding')),
    }
    return {
      ...review,
      ...variant(),
      rubric: breakdown,
      rawScore: rawPoints(breakdown),
      score,
      assistanceEvidence: value(data, 'assistanceEvidence'),
      defense: {
        outcome: failed ? 'not_demonstrated' : 'demonstrated',
        evidence:
          nonempty.parse(value(data, 'defenseEvidence')) +
          (needPractice ? '\nПрактика: ' + nonempty.parse(value(data, 'practical')) : ''),
      },
    }
  }
  return (
    <ManualDialog
      title={row.id + (reviewing ? ' · Внести проверку' : ' · Отметить сдачу')}
      close={close}
      build={build}
    >
      <p className="muted text-sm">
        {reviewing
          ? 'Перенесите фактическую проверку преподавателя. Для ожидающей защиты используйте сдачу без оценки.'
          : 'Запись фиксирует отправку преподавателю. Код передайте в учебном чате самостоятельно.'}{' '}
        Время — {timezone}.
      </p>
      <div className="field-pair">
        <label>
          Дата и время сдачи
          <input
            name="submittedAt"
            type="datetime-local"
            required
            step={1}
            readOnly={!!pending}
            defaultValue={pending ? localInput(pending.submittedAt, timezone) : time}
          />
        </label>
        {reviewing && (
          <label>
            Дата и время проверки
            <input name="reviewedAt" required type="datetime-local" step={1} defaultValue={time} />
          </label>
        )}
      </div>
      {!lesson && (
        <>
          <div className="field-pair">
            <label>
              ID варианта
              <input
                name="variantId"
                required
                maxLength={120}
                readOnly={!!submitted?.variantId}
                defaultValue={submitted?.variantId}
                placeholder={row.id + '-v' + (previous.length + 1)}
              />
            </label>
            <label>
              Уровень помощи
              <select
                value={assistance}
                required
                onChange={(e) => setAssistance(assistanceSchema.parse(e.target.value))}
              >
                <option disabled value="">
                  Выберите уровень
                </option>
                {assistOptions(row)}
              </select>
            </label>
          </div>
          {row.kind === 'exam' && (
            <p className="notice warning">
              На экзамене нельзя пользоваться подсказками. Учитывайте только заранее разрешённые
              инструменты. Запрещённую помощь фиксируйте при наличии подтверждения.
            </p>
          )}
          {newVariant && (
            <p className="notice warning">
              Нужен новый вариант с теми же целями. Ссылка на предыдущую попытку сохранится
              автоматически.
            </p>
          )}
          {row.permanentCap < 100 && (
            <p className="notice warning">
              Постоянный предел — {row.permanentCap}. Для зачёта требуется самостоятельная пересдача.
            </p>
          )}
          {assistance === 'confirmed_copy' && (
            <p className="notice warning">
              Нужно признание или проверяемое свидетельство с возможностью объяснения. Подозрение и
              провал защиты сами по себе не подтверждают списывание.
            </p>
          )}
          {blocked && (
            <p className="notice warning">
              Попытка не считается содержательной. Итог не выше 59, зачёт невозможен.
            </p>
          )}
          {reviewing && (
            <label>
              Основание классификации
              <input
                name="assistanceEvidence"
                required
                maxLength={8000}
                placeholder="Что сообщил студент или подтвердил преподаватель"
              />
            </label>
          )}
        </>
      )}
      {!blocked && (
        <label>
          Содержательность сдачи
          <select
            name="substantive"
            required
            value={substantive}
            onChange={(e) => setSubstantive(e.target.value)}
          >
            <option value="">Выберите вариант</option>
            <option value="yes" disabled={pending?.substantive === false}>
              Содержательная попытка
            </option>
            <option value="no">Пустая или несодержательная</option>
          </select>
        </label>
      )}
      {reviewing && !lesson && (
        <>
          <DefenseFields row={row} defense={defense} setDefense={setDefense} />
          <fieldset className="stack">
            <legend>
              <b>Баллы по рубрике</b>
            </legend>
            <div className="rubric-inputs">
              {criterionKeys.map((k) => (
                <label key={k}>
                  {criteria[k]}
                  <span className="flex items-center gap-2">
                    <input
                      type="number"
                      name={k}
                      required
                      min={0}
                      max={limits[k]}
                      step={1}
                      onChange={(e) => setRubric({ ...rubric, [k]: Number(e.target.value) })}
                    />
                    <span>из {limits[k]}</span>
                  </span>
                </label>
              ))}
            </div>
            <div className="notice" role="status">
              По рубрике {total} · Предел {limit} · Итог {score} / 100
            </div>
          </fieldset>
        </>
      )}
      {reviewing && (
        <>
          <label>
            Способ проверки
            <select value={verification} required onChange={(e) => setVerification(e.target.value)}>
              <option value="">Выберите способ</option>
              {verificationSchema.options.map((v) => (
                <option value={v} key={v}>
                  {verificationLabels[v]}
                </option>
              ))}
            </select>
          </label>
          {verification === 'executed' && (
            <label>
              Свидетельство запуска
              <input
                name="executionEvidence"
                required
                maxLength={8000}
                placeholder="Какие случаи запускались и что получено"
              />
            </label>
          )}
          <label>
            Решение преподавателя
            <select
              required
              value={canPass ? outcome : 'revision_required'}
              disabled={!canPass}
              onChange={(e) => setOutcome(e.target.value)}
            >
              <option value="">Выберите итог</option>
              <option value="passed">Зачтено</option>
              <option value="revision_required">На доработку</option>
            </select>
          </label>
          {lesson && canPass && outcome === 'passed' && (
            <label className="check">
              <input type="checkbox" required />
              Обсуждены теория, самостоятельная практика и контрольное объяснение. Задачи оцениваются
              отдельно.
            </label>
          )}
        </>
      )}
      <label>
        {reviewing ? 'Отзыв преподавателя' : 'Комментарий к сдаче (необязательно)'}
        <textarea name="feedback" required={reviewing} maxLength={8000} />
      </label>
    </ManualDialog>
  )
}

export function TransferDialog({ row, close }: { row: Result; close: () => void }) {
  const {
    state: { timezone },
  } = useCourse()
  return (
    <ManualDialog
      title={'Перенос срока · ' + row.id}
      reasonLabel="Причина переноса"
      close={close}
      build={(data) => ({
        op: 'set_deadline',
        itemId: row.id,
        dueAt: toUTC(value(data, 'deadline'), timezone),
        reason: value(data, 'reason'),
      })}
    >
      <p>Нужен согласованный более поздний срок. Исходная дата и все изменения останутся в истории.</p>
      <label>
        Новый срок · {timezone}
        <input
          name="deadline"
          type="datetime-local"
          step={1}
          required
          defaultValue={localInput(row.item.effectiveDueAt, timezone)}
        />
      </label>
    </ManualDialog>
  )
}

export function AppealDialog({ row, close }: { row: Result; close: () => void }) {
  const eligible = row.attempts.filter((v) => v.assistance && v.attempt.op === 'review_attempt')
  return (
    <ManualDialog
      title={'Апелляция · ' + row.id}
      reasonLabel="Причина исправления классификации"
      close={close}
      build={(data) => ({
        op: 'correct_integrity',
        itemId: row.id,
        attemptId: value(data, 'attemptId'),
        correctedAssistance: assistanceSchema.parse(value(data, 'assistance')),
        reason: value(data, 'reason'),
        evidence: value(data, 'evidence'),
      })}
    >
      <p className="notice warning">
        Только для ошибочной классификации. Попытки сохранятся, пределы и баллы этой работы будут
        пересчитаны. Для зачёта ранее незачтённой работы нужна новая проверка.
      </p>
      <label>
        Попытка
        <select name="attemptId">
          {eligible.map((v) => (
            <option key={v.attempt.attemptId} value={v.attempt.attemptId}>
              № {row.attempts.indexOf(v) + 1} · {assistanceLabels[v.assistance!]}
            </option>
          ))}
        </select>
      </label>
      <label>
        Исправленный уровень помощи
        <select name="assistance" required defaultValue="">
          <option value="">Выберите классификацию</option>
          {assistOptions(row)}
        </select>
      </label>
      <label>
        Свидетельство ошибки
        <textarea name="evidence" required maxLength={8000} />
      </label>
    </ManualDialog>
  )
}
