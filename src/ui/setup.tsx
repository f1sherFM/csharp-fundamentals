import { useState, type FormEvent } from 'react'
import { ArrowRight, CalendarDays, ChevronDown, Globe2, HardDrive, Upload } from 'lucide-react'
import { defaultStart } from '../domain/catalog'
import { monday, weekStart, type Settings } from '../domain/calendar'
import { errorMessage } from '../application/validation'
import { dateLabel, download, useSession } from './session'
import { HelpButton, Logo, ErrorBox, ThemeButton } from './common'
import { Restore } from './backup'

const systemZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
export function SetupForm({
  initial,
  save,
}: {
  initial?: Settings
  save: (settings: Settings) => Promise<void>
}) {
  const { busy } = useSession()
  const [startDate, setStart] = useState(initial?.startDate ?? defaultStart)
  const [timezone, setZone] = useState(initial?.timezone ?? systemZone)
  const [error, setError] = useState('')
  const zones = [
    ...new Set([
      systemZone,
      'UTC',
      ...(initial ? [initial.timezone] : []),
      ...Intl.supportedValuesOf('timeZone'),
    ]),
  ]
  const isMonday = monday(startDate)
  async function submit(e: FormEvent) {
    e.preventDefault()
    try {
      await save({ startDate, timezone })
    } catch (err) {
      setError(errorMessage(err))
    }
  }
  return (
    <form className="setup-form stack" onSubmit={submit}>
      <label>
        Дата начала
        <span className="field-icon date-control">
          <CalendarDays />
          <input
            aria-label="Дата начала"
            required
            type="date"
            min="0001-01-01"
            max="9998-12-31"
            value={startDate}
            onChange={(e) => setStart(e.target.value)}
            aria-invalid={!isMonday}
            aria-describedby="monday"
          />
          {startDate && (
            <span className="local-date" aria-hidden>
              {dateLabel(startDate)}
            </span>
          )}
          <ChevronDown className="caret" />
        </span>
        <span className={'hint ' + (!isMonday ? 'negative' : '')} id="monday">
          {isMonday
            ? 'Первый срок — ' +
              dateLabel(weekStart(startDate, 1).add({ days: 6 }).toString()) +
              ' в 23:59'
            : 'Выберите понедельник'}
        </span>
      </label>
      <label>
        Часовой пояс
        <span className="field-icon">
          <Globe2 />
          <select aria-label="Часовой пояс" value={timezone} onChange={(e) => setZone(e.target.value)}>
            {zones.map((zone) => (
              <option key={zone} value={zone}>
                {zone.replaceAll('_', ' ')}
              </option>
            ))}
          </select>
          <ChevronDown className="caret" />
        </span>
      </label>
      {!initial ? (
        <div className="notice local-notice">
          <HardDrive />
          <p>Прогресс хранится только в этом браузере. Регулярно сохраняйте резервную копию.</p>
        </div>
      ) : (
        <p className="muted">
          {isMonday ? 'Новая дата старта подтверждается сразу. ' : ''}Все сроки будут пересчитаны.
        </p>
      )}
      <ErrorBox message={error} />
      <button className="btn primary large" disabled={!isMonday || busy}>
        {initial ? 'Сохранить расписание' : 'Начать курс'}
        <ArrowRight />
      </button>
    </form>
  )
}

export function Setup() {
  const { create, snapshot } = useSession()
  const [restore, setRestore] = useState(!!snapshot.pendingMigration)
  return (
    <div className="setup">
      <header className="setup-head between">
        <Logo />
        <div className="flex items-center gap-3">
          <HelpButton />
          <ThemeButton />
        </div>
      </header>
      <main className="setup-main">
        <div className="setup-card">
          <section className="cover">
            <img src={import.meta.env.BASE_URL + 'course.svg'} alt="" />
            <div className="cover-info">
              <h2>C# с нуля</h2>
              <p>От первой программы до самостоятельной разработки консольных приложений.</p>
              <dl className="cover-stats">
                {[
                  ['6', 'модулей'],
                  ['48', 'занятий'],
                  ['24', 'недели'],
                ].map(([n, label]) => (
                  <div key={n}>
                    <dt>{label}</dt>
                    <dd>{n}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </section>
          <section className="setup-right">
            {snapshot.pendingMigration ? (
              <>
                <h1>Обновление профиля</h1>
                <p className="muted">
                  Обнаружены данные прежней версии. Сохраните исходный файл и проверьте снимок перед
                  обновлением.
                </p>
                <button className="btn primary" onClick={() => setRestore(true)}>
                  Обновить данные курса
                </button>
                <button
                  className="btn secondary"
                  onClick={() =>
                    download(
                      'course-backup-before-migration.json',
                      JSON.stringify(snapshot.pendingMigration),
                    )
                  }
                >
                  Скачать исходные данные
                </button>
              </>
            ) : (
              <>
                <h1>Настройка курса</h1>
                <p className="muted">
                  Выберите понедельник для старта и подтвердите часовой пояс для расчёта сроков сдачи.
                </p>
                <SetupForm save={create} />
                <button className="btn quiet restore" onClick={() => setRestore(true)}>
                  <Upload />
                  Восстановить из копии
                </button>
              </>
            )}
          </section>
        </div>
      </main>
      {restore && <Restore close={() => setRestore(false)} />}
    </div>
  )
}
