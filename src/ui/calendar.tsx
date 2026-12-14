import { useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, Download } from 'lucide-react'
import { counts } from '../domain/assessment'
import { localDate, weekStart } from '../domain/calendar'
import { ics } from '../application/calendar'
import { dateLabel, download, useCourse } from './session'
import { Empty, Heading, ItemRow } from './common'

export function Calendar() {
  const { report, state, now } = useCourse()
  const { timezone, startDate } = state
  const [monthMode, setMonthMode] = useState(false)
  const [cursor, setCursor] = useState(() => weekStart(startDate, report.focusWeek).add({ days: 6 }))
  const [selected, setSelected] = useState('')
  const today = localDate(now, timezone)
  const month = cursor.with({ day: 1 })
  const first = monthMode
    ? month.subtract({ days: month.dayOfWeek - 1 })
    : cursor.subtract({ days: cursor.dayOfWeek - 1 })
  const length = monthMode ? Math.ceil((month.daysInMonth + month.dayOfWeek - 1) / 7) * 7 : 7
  const last = first.add({ days: length - 1 })
  const week = Math.floor(weekStart(startDate, 1).until(first).days / 7) + 1
  const byDay = useMemo(() => {
    const map = new Map<string, typeof report.rows>()
    for (const row of report.rows) {
      const d = localDate(row.item.effectiveDueAt, timezone).toString()
      const list = map.get(d) ?? []
      list.push(row)
      map.set(d, list)
    }
    return map
  }, [report, timezone])
  const days = Array.from({ length }, (_, i) => first.add({ days: i }))
  const rows = days
    .filter((day) => (selected ? day.toString() === selected : !monthMode || day.month === month.month))
    .flatMap((d) => byDay.get(d.toString()) ?? [])
  const c = counts(rows)
  const planned = report.rows.filter((r) => r.week === week)
  const minutes = planned.reduce((n, r) => n + (r.minutes ?? 0), 0)
  function move(direction: number) {
    setCursor(
      direction === 0
        ? weekStart(startDate, report.focusWeek).add({ days: 6 })
        : cursor.add(monthMode ? { months: direction } : { weeks: direction }),
    )
    setSelected('')
  }
  const title = monthMode
    ? month.toLocaleString('ru-RU', { month: 'long', year: 'numeric' })
    : dateLabel(first.toString()) + ' – ' + dateLabel(last.toString())
  return (
    <>
      <Heading title="Календарь" detail={'Срок недели — воскресенье, 23:59 · ' + timezone}>
        <button
          className="btn secondary"
          onClick={() => download('csharp-deadlines.ics', ics(report.rows, now))}
        >
          <Download />
          Скачать ICS
        </button>
      </Heading>
      <section className="panel stack">
        <div className="between">
          <div className="segmented">
            {['Неделя', 'Месяц'].map((label, i) => (
              <button
                key={label}
                aria-pressed={monthMode === !!i}
                onClick={() => {
                  setMonthMode(!!i)
                  setSelected('')
                }}
              >
                {label}
              </button>
            ))}
          </div>
          <button className="link" onClick={() => move(0)}>
            К учебной неделе
          </button>
        </div>
        <div className="between cal-controls">
          <button className="icon-btn" aria-label="Назад" onClick={() => move(-1)}>
            <ChevronLeft />
          </button>
          <h2>{title}</h2>
          <button className="icon-btn" aria-label="Вперёд" onClick={() => move(1)}>
            <ChevronRight />
          </button>
        </div>
        <div className="calendar-grid">
          {['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'].map((d) => (
            <b key={d}>{d}</b>
          ))}
          {days.map((day) => {
            const key = day.toString(),
              items = byDay.get(key) ?? [],
              debt = items.filter((r) => r.debt).length
            return (
              <button
                aria-pressed={selected === key}
                key={key}
                className={[
                  day.equals(today) ? 'today' : '',
                  monthMode && day.month !== month.month ? 'outside' : '',
                  items.length ? 'has-due' : '',
                  debt ? 'has-debt' : '',
                ].join(' ')}
                onClick={() => setSelected(selected === key ? '' : key)}
              >
                <span>{day.day}</span>
                {items.length > 0 && (
                  <small>
                    {debt ? '! ' : ''}
                    {items.length}
                    <span> к сроку</span>
                  </small>
                )}
                <span className="sr-only">
                  {dateLabel(key) + ', сроков ' + items.length + ', долгов ' + debt}
                </span>
              </button>
            )
          })}
        </div>
        {!monthMode && planned.length > 0 && (
          <p className="muted text-sm">
            Неделя {week} из 24 · 2 занятия, 6 задач, 1 лабораторная
            {planned.length === 10 ? ', экзамен' : ''}. Ориентир — {minutes} мин с практикой.
          </p>
        )}
        <p className="tiny">
          Числа под датами обозначают все сроки сдачи, «!» — долг. Перенос оформляется в карточке
          конкретной работы.
        </p>
      </section>
      <section className="panel">
        <div className="between mb-3">
          <h2>{selected ? 'Сроки · ' + dateLabel(selected) : 'Сроки за период'}</h2>
          {selected && (
            <button className="link" onClick={() => setSelected('')}>
              Весь период
            </button>
          )}
        </div>
        {rows.length ? (
          <>
            <p className="muted">
              Зачтено {c.passed} из {c.total}
            </p>
            {rows.map((r) => (
              <ItemRow row={r} key={r.id} />
            ))}
          </>
        ) : (
          <Empty>На эти даты нет сроков сдачи.</Empty>
        )}
      </section>
      <section className="panel">
        <h2>Очередь задолженностей · {report.debts.length}</h2>
        {report.debts.length ? (
          report.debts.map((r) => <ItemRow key={r.id} row={r} />)
        ) : (
          <Empty>Задолженностей нет</Empty>
        )}
      </section>
    </>
  )
}
