import {
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  ChevronRight,
  Clock3,
  Layers3,
  TriangleAlert,
} from 'lucide-react'
import { counts, displayScore, type Result } from '../domain/assessment'
import { weekStart } from '../domain/calendar'
import { kinds, type Kind } from '../domain/catalog'
import { useCourse, dateLabel, localTime, shortDate } from './session'
import { Heading, ItemRow, Progress, icons } from './common'

function CourseProgress() {
  const {
    report: { totals, rows },
  } = useCourse()
  const percent = (100 * totals.passed) / totals.total
  return (
    <section className="panel progress-panel">
      <h2>Прогресс курса</h2>
      <div className="course-progress">
        <div className="course-ring">
          <svg viewBox="0 0 120 120" aria-hidden="true">
            <circle cx="60" cy="60" r="52" stroke="var(--line)" />
            <circle
              cx="60"
              cy="60"
              r="52"
              pathLength="100"
              stroke="var(--primary)"
              strokeDasharray={percent + ' 100'}
              strokeLinecap={percent ? 'round' : 'butt'}
            />
          </svg>
          <div>
            <b>{percent.toLocaleString('ru-RU', { maximumFractionDigits: 1 })}%</b>
            <span>
              {totals.passed} из {totals.total}
            </span>
          </div>
        </div>
        <div className="breakdown">
          {(['lesson', 'practice', 'lab', 'exam'] as Kind[]).map((kind, i) => {
            const Icon = icons[kind]
            const c = counts(rows.filter((r) => r.kind === kind))
            return (
              <a key={kind} href={'#assignments/type=' + kind} className="between">
                <span className="flex items-center gap-2">
                  <Icon />
                  {['Занятия', 'Задачи', 'Лабораторные', 'Экзамены'][i]}
                </span>
                <b>
                  {c.passed}/{c.total}
                </b>
              </a>
            )
          })}
        </div>
      </div>
      <a className="link" href="#analytics">
        Вся аналитика <ArrowRight />
      </a>
    </section>
  )
}

function Focus({ row }: { row?: Result }) {
  const { state, report } = useCourse()
  const due = report.upcoming[0]
  const title = !row
    ? 'Курс завершён'
    : row.awaiting
      ? 'Ожидает проверки'
      : row.debt
        ? 'Закройте долг'
        : row.passed
          ? 'Улучшите результат'
          : row.item.status === 'revision_required'
            ? 'Следующая доработка'
            : row.kind === 'lesson'
              ? 'Следующее занятие'
              : 'Следующий шаг'
  return (
    <section className="focus-panel">
      <img src={import.meta.env.BASE_URL + 'course.svg'} alt="" />
      <div className="relative">
        <div className="focus-meta">
          {title}
          {row && <span>{row.id}</span>}
        </div>
        <h2>{row?.title ?? 'Все модули зачтены'}</h2>
        {row && (
          <div className="focus-sub">
            <span>
              <Layers3 />
              {row.moduleId} · Неделя {row.week}
            </span>
            {row.minutes && (
              <span>
                <Clock3 />
                {row.minutes} мин
              </span>
            )}
          </div>
        )}
        <a className="btn" href={row ? '#unit/' + row.id : '#grades'}>
          {row ? (row.kind === 'lesson' ? 'Открыть занятие' : 'Открыть работу') : 'К оценкам'}
          <ArrowRight />
        </a>
      </div>
      {due && (
        <a href="#calendar" className="next-date">
          <CalendarClock />
          Ближайший срок ·{' '}
          {localTime(due.item.effectiveDueAt, state.timezone, {
            day: 'numeric',
            month: 'long',
            hour: '2-digit',
            minute: '2-digit',
          })}
          <ChevronRight />
        </a>
      )}
    </section>
  )
}
export function Dashboard() {
  const { state, report } = useCourse()
  const { debts, active, week, focusWeek, weekly, next, nextLesson, totals } = report
  const start = weekStart(state.startDate, focusWeek)
  const done = counts(weekly).passed
  const w =
    week < 1
      ? 'Старт ' + dateLabel(state.startDate)
      : week > 24
        ? 'Плановый срок завершён'
        : 'Неделя ' + week + ' из 24'
  return (
    <>
      <Heading title="Обзор" detail={w + ' · ' + state.timezone} />
      {debts.length > 0 && (
        <a className="notice warning" href="#assignments/due=debt">
          <TriangleAlert />
          <span className="grow">
            <b>
              Задолженности · {debts.length} из {totals.total}
            </b>
            <br />
            {debts
              .slice(0, 5)
              .map((u) => u.id)
              .join(', ')}
            {debts.length > 5 ? ' и ещё ' + (debts.length - 5) : ''}
          </span>
          <ChevronRight />
        </a>
      )}
      <div className="dash-grid">
        <Focus row={next} />
        <CourseProgress />
        <section className="panel week-panel">
          <div className="between">
            <h2>План на неделю</h2>
            <a href="#calendar" className="link">
              Календарь <ChevronRight />
            </a>
          </div>
          <div className="between muted text-sm mt-2">
            <span>
              {dateLabel(start.toString())} – {dateLabel(start.add({ days: 6 }).toString())}
            </span>
            <b>
              {done} из {weekly.length}
            </b>
          </div>
          <Progress n={done} total={weekly.length} label="Выполнение недельной нормы" />
          <div className="mt-4">
            {weekly.map((r) => (
              <ItemRow key={r.id} row={r} compact />
            ))}
          </div>
        </section>
        <div className="stack dash-side">
          <section className="panel stack">
            <div className="between">
              <h2>{report.credited ? 'Последний модуль' : 'Текущий модуль'}</h2>
              <span className="tag">{active.id}</span>
            </div>
            <a className="module-title" href={'#program/' + active.id}>
              {active.title}
              <ChevronRight />
            </a>
            <div className="grid gap-3 text-sm">
              <div className="between">
                <span className="muted">Зачтено</span>
                <b>
                  {active.passed} из {active.total}
                </b>
              </div>
              <Progress n={active.passed} total={active.total} label={active.title} />
              <div className="between">
                <span className="muted">На проверке</span>
                <b>
                  {active.waiting} из {active.total}
                </b>
              </div>
              <div className="between">
                <span className="muted">{active.final ? 'Итог' : 'Набрано'}</span>
                <b>{displayScore(active.score)} / 100</b>
              </div>
            </div>
            <a className="link self-start" href={'#grades/' + active.id}>
              Журнал оценок <ArrowRight />
            </a>
          </section>
          <section className="panel stack">
            <h2>Ближайшие сроки</h2>
            {Array.from(new Set(report.upcoming.map((r) => r.due)))
              .slice(0, 3)
              .map((due) => {
                const list = report.upcoming.filter((r) => r.due === due)
                return (
                  <a className="due-link" key={due} href={'#assignments/at=' + due}>
                    <CalendarClock />
                    <div className="grow">
                      <b>
                        {localTime(list[0].item.effectiveDueAt, state.timezone, {
                          day: 'numeric',
                          month: 'long',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </b>
                      <p className="tiny">
                        {list.length === 1
                          ? list[0].id
                          : 'К сдаче · ' +
                            list.length +
                            ' из ' +
                            report.rows.filter((r) => r.due === due).length}
                      </p>
                    </div>
                    <ChevronRight />
                  </a>
                )
              })}
            {!report.upcoming.length && <p className="muted">Нет предстоящих сдач.</p>}
            {!debts.length && (
              <p className="positive flex items-center gap-2 text-sm">
                <CheckCircle2 />
                Нет задолженностей
              </p>
            )}
          </section>
          {nextLesson && nextLesson.id !== next?.id && (
            <section className="panel stack">
              <h2>Следующее занятие</h2>
              <a className="module-title" href={'#unit/' + nextLesson.id}>
                {nextLesson.id} · {nextLesson.title}
                <ChevronRight />
              </a>
              <p className="muted text-sm">
                {kinds.lesson} до {shortDate(nextLesson.item.effectiveDueAt, state.timezone)}
              </p>
            </section>
          )}
        </div>
      </div>
    </>
  )
}
