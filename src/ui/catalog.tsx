import { useState } from 'react'
import { BookOpen, ChevronRight, Search, SlidersHorizontal } from 'lucide-react'
import { counts, type ModuleReport, type Result } from '../domain/assessment'
import { addSevenDays } from '../domain/calendar'
import { kinds, modules } from '../domain/catalog'
import { chatFor, promptFor } from '../application/teacher'
import { findLecture } from './lecture-loader'
import { hasPracticeBrief } from './practice'
import { useCourse, shortDate, localTime } from './session'
import { Copy, Heading, Progress, ItemRow, statusLabels, Empty } from './common'

export function ModuleTabs({ active, path }: { active: ModuleReport; path: string }) {
  const { report } = useCourse()
  return (
    <div className="module-tabs" aria-label="Выбор модуля">
      {report.reports.map((m) => (
        <a
          key={m.id}
          href={'#' + path + '/' + m.id}
          aria-current={m.id === active.id ? 'page' : undefined}
          title={m.title}
        >
          <div className="between">
            <b>{m.id}</b>
            <span>{m.passed}/37</span>
          </div>
          <Progress n={m.passed} total={37} label={m.title} />
        </a>
      ))}
    </div>
  )
}

function CurriculumEntry({ row }: { row: Result }) {
  return (
    <div className={'entry ' + row.kind}>
      <ItemRow row={row} />
      <Copy
        small
        label={'Скопировать запрос · ' + row.id + ' · ' + chatFor(row)}
        text={promptFor(row, Boolean(findLecture(row.id)) || hasPracticeBrief(row.id))}
      />
    </div>
  )
}
export function Program({ moduleId }: { moduleId: string }) {
  const { report, state } = useCourse()
  const active = report.reports.find((m) => m.id === moduleId) ?? report.active
  return (
    <>
      <Heading title="Программа" detail="6 модулей · 24 недели · 222 обязательные единицы">
        <a className="link" href={'#grades/' + active.id}>
          К оценкам <ChevronRight />
        </a>
      </Heading>
      <ModuleTabs active={active} path="program" />
      <section className="panel stack">
        <div className="flex items-start gap-4">
          <span className="type-icon">
            <BookOpen />
          </span>
          <div>
            <h2>
              {active.id} · {active.title}
            </h2>
            <p className="muted mt-2">{active.outcome}</p>
          </div>
        </div>
        {!active.previousPassed && (
          <p className="notice warning">
            Материалы доступны. Для зачёта этого модуля нужно закрыть предыдущий.
          </p>
        )}
        <p className="muted text-sm">
          Откройте работу, чтобы прочитать материалы. Кнопка справа копирует запрос для консультации или
          получения задания, если условие ещё не добавлено.
        </p>
      </section>
      {active.weeks.map((week) => {
        const rows = active.rows.filter((r) => r.week === week.absoluteWeek)
        const c = counts(rows)
        return (
          <section className="panel" key={week.absoluteWeek}>
            <div className="between mb-3">
              <h2>Неделя {week.absoluteWeek}</h2>
              <span className="muted text-sm">
                Зачтено {c.passed}/{c.total} · до {shortDate(rows[0].item.originalDueAt, state.timezone)}
              </span>
            </div>
            {week.lessons.map((l) => (
              <div key={l.id}>
                <CurriculumEntry row={report.index.get(l.id)!} />
                <div className="practices">
                  {l.practice.map((p) => (
                    <CurriculumEntry key={p.id} row={report.index.get(p.id)!} />
                  ))}
                </div>
              </div>
            ))}
            <CurriculumEntry row={report.index.get(week.lab.id)!} />
            {rows
              .filter((r) => r.kind === 'exam')
              .map((r) => (
                <CurriculumEntry key={r.id} row={r} />
              ))}
          </section>
        )
      })}
    </>
  )
}

export function Assignments({ query }: { query: string }) {
  const { report, state, now } = useCourse()
  const [filters, setFilters] = useState(() => new URLSearchParams(query))
  function update(key: string, value: string) {
    const next = key ? new URLSearchParams(filters) : new URLSearchParams()
    if (key && value) next.set(key, value)
    else next.delete(key)
    if (key === 'due') next.delete('at')
    setFilters(next)
    history.replaceState(null, '', '#assignments' + (next.size ? '/' + next.toString() : ''))
  }
  const filter = (key: string, label: string, options: Record<string, string>) => (
    <label>
      {label}
      <select value={filters.get(key) ?? ''} onChange={(e) => update(key, e.target.value)}>
        <option value="">Все</option>
        {Object.entries(options).map(([v, name]) => (
          <option key={v} value={v}>
            {name}
          </option>
        ))}
      </select>
    </label>
  )
  const search = (filters.get('q') ?? '').trim().toLowerCase()
  const at = Number(filters.get('at'))
  const match = (name: string, value: string) => !filters.get(name) || filters.get(name) === value
  const nextWeek = filters.get('due') === 'soon' ? addSevenDays(now, state.timezone) : 0
  const list = report.rows.filter((r) => {
    if (at && r.due !== at) return false
    if (!match('module', r.moduleId) || !match('type', r.kind) || !match('status', r.item.status))
      return false
    if (!(r.id + ' ' + r.title).toLowerCase().includes(search)) return false
    switch (filters.get('due')) {
      case 'debt':
        return r.debt
      case 'upcoming':
        return !r.expired && !r.passed && !r.awaiting
      case 'week':
        return r.week === report.focusWeek
      case 'soon':
        return !r.expired && !r.passed && r.due <= nextWeek
      case 'moved':
        return r.item.transfers.length > 0
      default:
        return true
    }
  })
  if (filters.get('due')) list.sort((a, b) => a.due - b.due)
  return (
    <>
      <Heading title="Задания" detail="Занятия и оцениваемые работы по всей программе" />
      <section className="panel stack">
        <div className="between">
          <label className="grow">
            <span className="sr-only">Поиск по ID или названию</span>
            <span className="field-icon">
              <Search />
              <input
                type="search"
                placeholder="Поиск по ID или названию"
                value={filters.get('q') ?? ''}
                onChange={(e) => update('q', e.target.value)}
              />
            </span>
          </label>
          <button className="btn quiet" onClick={() => update('', '')} disabled={!filters.size}>
            <SlidersHorizontal />
            Сбросить
          </button>
        </div>
        <div className="filters">
          {filter('module', 'Модуль', Object.fromEntries(modules.map((m) => [m.id, m.id])))}
          {filter('type', 'Тип', kinds)}
          {filter('status', 'Статус', statusLabels)}
          {filter('due', 'Срок', {
            week: 'Неделя ' + report.focusWeek,
            soon: 'В течение 7 дней',
            debt: 'Задолженности',
            upcoming: 'Предстоит',
            moved: 'Перенесён',
          })}
        </div>
        {!!at && Number.isFinite(new Date(at).getTime()) && (
          <button className="link self-start" onClick={() => update('at', '')}>
            Срок {localTime(new Date(at).toISOString(), state.timezone)} ×
          </button>
        )}
      </section>
      <section className="panel">
        <h2 className="mb-2" aria-live="polite">
          Найдено {list.length} из {report.rows.length}
        </h2>
        {list.map((r) => (
          <ItemRow key={r.id} row={r} grade />
        ))}
        {!list.length && <Empty>По заданным условиям работ нет. Попробуйте изменить фильтры.</Empty>}
      </section>
    </>
  )
}
