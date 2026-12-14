import { useState } from 'react'
import { ArrowRight, ChevronDown, PenLine } from 'lucide-react'
import { displayScore, mark, type ModuleReport, type Result } from '../domain/assessment'
import { units } from '../domain/catalog'
import { assistanceLabels } from '../domain/integrity'
import { useCourse, localTime } from './session'
import { Badge, Empty, Heading, Progress } from './common'
import { ModuleTabs } from './catalog'
import { ManualDialog } from './forms'
import { Attempts } from './unit'

function Metrics({ values }: { values: [string, string][] }) {
  return (
    <dl className="metrics panel">
      {values.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  )
}
function ModuleScore({ m }: { m: ModuleReport }) {
  const { practice, lab, exam, timing } = m.components
  return (
    <section className="panel stack">
      <div className="between">
        <h2>
          {m.id} · {m.title}
        </h2>
        <span className={'badge ' + (m.credited ? 'passed' : 'in_progress')}>
          {m.credited ? 'Модуль зачтён' : 'Нет зачёта'}
        </span>
      </div>
      <div className="score-grid">
        <div>
          <p className="muted text-sm">{m.final ? 'Итог модуля' : 'Набрано за модуль'}</p>
          <div className="score-big">
            {displayScore(m.score)} <small>/ 100</small>
          </div>
          {m.final && <p>{mark(m.score)} по баллам</p>}
          <p className="muted text-sm mt-2">Цель · 90 / 100</p>
        </div>
        <div className="component-list">
          {(
            [
              ['Задачи', practice, 25],
              ['Лабораторные', lab, 35],
              ['Экзамен', exam, 30],
              ['Своевременность', timing, 10],
            ] as const
          ).map(([label, n, max]) => (
            <div key={label}>
              <span>{label}</span>
              <Progress label={label} n={n} total={max} />
              <b>
                {displayScore(n)} / {max}
              </b>
            </div>
          ))}
        </div>
      </div>
      {m.blockers.length > 0 && (
        <div className="summary-box text-sm">
          <b>До зачёта</b>
          <ul className="list-disc ml-5 mt-2">
            {m.blockers.map((b) => (
              <li key={b}>{b}</li>
            ))}
          </ul>
        </div>
      )}
      <p className="muted text-sm">
        Своевременно по истёкшим срокам · {m.due ? m.timelyDue + ' из ' + m.due : '—'}. Задолженности ·{' '}
        {m.debts} из {m.total}.
      </p>
      <details className="text-sm">
        <summary>Формула и условия зачёта</summary>
        <p>
          25 × средний балл 24 задач / 100 + 35 × средний балл 4 лабораторных / 100 + 30 × экзамен / 100
          + 10 × своевременно зачтённые единицы / 37.
        </p>
        <p className="mt-2">
          Учитывается последняя итоговая оценка, отсутствующая даёт 0. Округление только для вывода.
          Нужны все 8 занятий, зачёт каждой работы и экзамена от 60, итог от 60 и зачёт предыдущего
          модуля.
        </p>
        <p className="mt-2">
          От 90 — отлично, от 75 — хорошо, от 60 — удовлетворительно. Итог курса — среднее шести итогов.
          Для сдачи нужны все шесть зачётов.
        </p>
      </details>
    </section>
  )
}

function GradeRow({ row }: { row: Result }) {
  const [open, setOpen] = useState(false)
  const { state } = useCourse()
  const latest = row.latest
  const attempt = latest?.attempt
  return (
    <div className="border-row">
      <div className="grade-row">
        <a className="row-title" href={'#unit/' + row.id}>
          <span className="tiny">
            {row.id} · до {localTime(row.item.effectiveDueAt, state.timezone)}
          </span>
          <strong>{row.title}</strong>
          {latest?.assistance && (
            <span className="tiny">
              {assistanceLabels[latest.assistance]} ·{' '}
              {attempt?.op === 'review_attempt' && attempt.score !== null
                ? attempt.defense.outcome === 'demonstrated'
                  ? 'Защищено'
                  : 'Не защищено'
                : 'Ожидает защиты'}
            </span>
          )}
        </a>
        <Badge status={row.item.status} debt={row.debt} />
        {row.kind !== 'lesson' ? (
          <div className="grade-stats">
            <span>
              Исходный{' '}
              <b>
                {attempt?.op === 'review_attempt' && attempt.score !== null ? attempt.rawScore : '—'}
              </b>
            </span>
            <span>
              Итог <b>{row.score ?? '—'}</b>
            </span>
            <span>
              Предел ID <b>{row.permanentCap}</b>
            </span>
          </div>
        ) : (
          <span className="tiny">Без баллов</span>
        )}
        {attempt ? (
          <button
            className="btn quiet"
            onClick={() => setOpen(!open)}
            aria-expanded={open}
            aria-label={'История ' + row.id}
          >
            {row.attempts.length}
            <ChevronDown />
          </button>
        ) : (
          <a className="icon-btn" href={'#unit/' + row.id} aria-label={'Открыть ' + row.id}>
            <ArrowRight />
          </a>
        )}
      </div>
      {open && (
        <div className="grade-history">
          <Attempts row={row} />
        </div>
      )}
    </div>
  )
}
export function Gradebook({ moduleId }: { moduleId: string }) {
  const { report } = useCourse()
  const m = report.reports.find((r) => r.id === moduleId) ?? report.active
  const [filter, setFilter] = useState('all')
  const rows = m.rows.filter(
    (r) =>
      filter === 'all' ||
      (filter === 'graded' && r.attempts.length > 0) ||
      (filter === 'open' && !r.passed),
  )
  return (
    <>
      <Heading
        title="Журнал оценок"
        detail={
          'Зачтено модулей · ' +
          report.reports.filter((r) => r.credited).length +
          ' из 6 · Итог курса ' +
          displayScore(report.finalScore) +
          (report.finalScore !== null ? ' / 100' : '')
        }
      />
      <ModuleTabs active={m} path="grades" />
      <ModuleScore m={m} />
      <section className="panel">
        <div className="between mb-3">
          <h2>Работы · {rows.length} из 37</h2>
          <div className="segmented">
            {Object.entries({ all: 'Все', graded: 'С попытками', open: 'Без зачёта' }).map(
              ([id, name]) => (
                <button key={id} onClick={() => setFilter(id)} aria-pressed={filter === id}>
                  {name}
                </button>
              ),
            )}
          </div>
        </div>
        {rows.map((r) => (
          <GradeRow row={r} key={r.id} />
        ))}
        {!rows.length && <Empty>По этому фильтру нет работ.</Empty>}
      </section>
    </>
  )
}

function Notes({ close }: { close: () => void }) {
  const { state } = useCourse()
  return (
    <ManualDialog
      title="Учебные заметки"
      close={close}
      build={(data) => ({
        op: 'set_learning_notes',
        weakTopics: String(data.get('topics'))
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean),
        nextAction: String(data.get('next')) || null,
      })}
    >
      <label>
        Слабые темы, по одной на строке
        <textarea name="topics" rows={5} defaultValue={state.weakTopics.join('\n')} />
      </label>
      <label>
        Следующий шаг
        <select name="next" defaultValue={state.nextAction ?? ''}>
          <option value="">По плану</option>
          {units.map((r) => (
            <option key={r.id} value={r.id}>
              {r.id} · {r.title}
            </option>
          ))}
        </select>
      </label>
    </ManualDialog>
  )
}
export function Analytics() {
  const { state, report } = useCourse()
  const [notes, setNotes] = useState(false)
  const { totals } = report
  const grades = report.rows
    .flatMap((row) =>
      row.attempts.flatMap((v) =>
        v.score !== null && v.attempt.reviewedAt
          ? [{ row, score: v.score, time: v.attempt.reviewedAt, attemptId: v.attempt.attemptId }]
          : [],
      ),
    )
    .sort((a, b) => Date.parse(b.time) - Date.parse(a.time))
  return (
    <>
      <Heading
        title="Аналитика"
        detail={report.credited ? 'Курс сдан' : 'Результаты по фактическим сдачам и проверкам'}
      />
      <Metrics
        values={[
          ['Прогресс', totals.passed + ' / ' + totals.total],
          ['В срок из истёкших', totals.due ? totals.timelyDue + ' / ' + totals.due : '—'],
          ['Долги', totals.debts + ' / ' + totals.total],
          ['Итог курса', report.finalScore === null ? '—' : displayScore(report.finalScore) + ' / 100'],
        ]}
      />
      <section className="panel">
        <h2 className="mb-3">Прогресс по модулям</h2>
        {report.reports.map((m) => (
          <a key={m.id} href={'#grades/' + m.id} className="analysis-row border-row">
            <div>
              <b>
                {m.id} · {m.title}
              </b>
              <p className="muted text-sm">
                {m.credited ? 'Зачёт' : 'Без зачёта'} · Долги {m.debts}/37 · В срок{' '}
                {m.due ? m.timelyDue + '/' + m.due : '—'}
              </p>
            </div>
            <div className="grid gap-2">
              <span className="tiny">Зачтено {m.passed}/37</span>
              <Progress label={m.id} n={m.passed} total={37} />
            </div>
            <div>
              <p className="tiny">{m.final ? 'Итог' : 'Набрано'}</p>
              <b>{displayScore(m.score)} / 100</b>
            </div>
          </a>
        ))}
      </section>
      <div className="detail-grid">
        <section className="panel">
          <h2>Динамика оценок</h2>
          <p className="muted text-sm mt-2">Итоговые баллы попыток по дате проверки, сначала новые.</p>
          {!grades.length && <Empty>Оценок пока нет. Здесь появятся баллы после первой проверки.</Empty>}
          {grades.map((g) => (
            <a className="trend border-row" key={g.attemptId} href={'#unit/' + g.row.id}>
              <div>
                <b>{g.row.id}</b>
                <p className="tiny">{localTime(g.time, state.timezone)}</p>
              </div>
              <Progress n={g.score} total={100} label={g.row.id} />
              <b>{g.score}/100</b>
            </a>
          ))}
        </section>
        <section className="panel stack">
          <div className="between">
            <h2>Слабые темы</h2>
            <button
              className="icon-btn"
              onClick={() => setNotes(true)}
              title="Учебные заметки"
              aria-label="Учебные заметки"
            >
              <PenLine />
            </button>
          </div>
          {state.weakTopics.length ? (
            <ul className="ml-5 list-disc">
              {state.weakTopics.map((topic, i) => (
                <li key={i}>{topic}</li>
              ))}
            </ul>
          ) : (
            <p className="muted">
              Нет записей. Темы можно добавить вручную или из отчёта преподавателя.
            </p>
          )}
          {state.nextAction && (
            <a href={'#unit/' + state.nextAction} className="link self-start">
              Рекомендация · {state.nextAction} <ArrowRight />
            </a>
          )}
          <hr />
          <h3>На доработку</h3>
          {!report.rows.some((r) => r.item.status === 'revision_required') ? (
            <p className="muted">Нет возвращённых работ.</p>
          ) : (
            report.rows
              .filter((r) => r.item.status === 'revision_required')
              .map((r) => (
                <a href={'#unit/' + r.id} key={r.id} className="accent">
                  {r.id} · {r.title}
                </a>
              ))
          )}
        </section>
      </div>
      {notes && <Notes close={() => setNotes(false)} />}
    </>
  )
}
