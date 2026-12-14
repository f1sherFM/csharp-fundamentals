import { useState } from 'react'
import { ArrowRight, Download, FileUp, History, LockKeyhole, ShieldCheck } from 'lucide-react'
import { prepareManual, preparePatch, type Change } from '../application/changes'
import { markdown, teacherContext } from '../application/teacher'
import { errorMessage, parseJSON, PATCH_LIMIT, readFile } from '../application/validation'
import { modules } from '../domain/catalog'
import { canConfigure } from '../domain/course'
import { assistanceLabels } from '../domain/integrity'
import { Copy, Empty, ErrorBox, Heading, ProjectFiles, WeeklyReview } from './common'
import { Confirm, OperationInfo, operationLabels } from './changes'
import { BackupPanel } from './backup'
import { SetupForm } from './setup'
import { dateLabel, download, localTime, useCourse, useSession } from './session'

function ExportContext({ id }: { id: string }) {
  const { state, report, now } = useCourse()
  const focus = report.index.get(id)
  const [moduleId, setModule] = useState(focus?.moduleId ?? report.active.id)
  const rows = report.rows.filter((r) => r.moduleId === moduleId)
  const [ids, setIds] = useState<string[]>(() => (focus ? [id] : rows.map((r) => r.id)))
  const [feedback, setFeedback] = useState(false)
  const [format, setFormat] = useState('json')
  const ctx = ids.length ? teacherContext(state, now, moduleId, ids, feedback) : null
  const text = ctx ? (format === 'json' ? JSON.stringify(ctx, null, 2) : markdown(ctx)) : ''
  return (
    <section className="panel stack">
      <h2>Teacher Context</h2>
      <ProjectFiles />
      <p>
        Перед занятием или проверкой передайте преподавателю свежий снимок. В нём будут сводка курса,
        сроки, долги, заметки и история помощи по выбранным ID.
      </p>
      <label>
        Модуль
        <select
          value={moduleId}
          onChange={(e) => {
            const id = e.target.value
            setModule(id)
            setIds(report.rows.filter((r) => r.moduleId === id).map((r) => r.id))
          }}
        >
          {modules.map((m) => (
            <option key={m.id} value={m.id}>
              {m.id} · {m.title}
            </option>
          ))}
        </select>
      </label>
      <details>
        <summary>
          Выбрать работы · {ids.length} из {rows.length}
        </summary>
        <div className="actions mb-3">
          <button className="btn secondary" onClick={() => setIds(rows.map((r) => r.id))}>
            Все
          </button>
          <button
            className="btn secondary"
            onClick={() => setIds(rows.filter((r) => r.awaiting).map((r) => r.id))}
          >
            На проверке
          </button>
          <button className="btn quiet" onClick={() => setIds([])}>
            Снять выбор
          </button>
        </div>
        <div className="checks">
          {rows.map((r) => (
            <label key={r.id} className="check">
              <input
                type="checkbox"
                checked={ids.includes(r.id)}
                onChange={(e) =>
                  setIds(e.target.checked ? [...ids, r.id] : ids.filter((i) => i !== r.id))
                }
              />
              {r.id} · {r.title}
            </label>
          ))}
        </div>
      </details>
      <label className="check">
        <input type="checkbox" checked={feedback} onChange={(e) => setFeedback(e.target.checked)} />
        Включить отзывы последних попыток
      </label>
      <div className="notice">
        <LockKeyhole />
        Проверьте заметки и текст перед передачей. Кабинет сам не отправляет данные в ChatGPT.
      </div>
      <div className="segmented self-start">
        {['json', 'md'].map((f) => (
          <button key={f} aria-pressed={format === f} onClick={() => setFormat(f)}>
            {f === 'json' ? 'JSON' : 'Markdown'}
          </button>
        ))}
      </div>
      {ctx ? (
        <>
          <textarea className="json" aria-label="Содержимое контекста" rows={8} readOnly value={text} />
          <div className="actions">
            <button
              className="btn primary"
              onClick={() =>
                download('teacher-context-' + moduleId + '-r' + state.revision + '.' + format, text)
              }
            >
              <Download />
              Скачать контекст
            </button>
            <Copy text={text} label="Скопировать контекст" />
          </div>
          <WeeklyReview />
        </>
      ) : (
        <p className="negative">Выберите хотя бы одну работу.</p>
      )}
    </section>
  )
}

function ImportPatch() {
  const { state } = useCourse()
  const [input, setInput] = useState('')
  const [error, setError] = useState('')
  const [change, setChange] = useState<Change>()
  const [reading, setReading] = useState(false)
  const [success, setSuccess] = useState(false)
  function reset() {
    setError('')
    setSuccess(false)
    setChange(undefined)
  }
  async function file(file: File) {
    reset()
    setReading(true)
    setInput('')
    try {
      setInput(await readFile(file, PATCH_LIMIT))
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setReading(false)
    }
  }
  function preview() {
    reset()
    try {
      setChange(preparePatch(state, parseJSON(input, PATCH_LIMIT)))
    } catch (e) {
      setError(errorMessage(e))
    }
  }
  return (
    <section className="panel stack">
      <h2>Teacher Patch</h2>
      <p>
        Загрузите JSON или вставьте отчёт без разметки Markdown. Нужна схема v2, политика 1.2 и
        актуальная ревизия r{state.revision}. Изменения применятся только после подтверждения.
      </p>
      <label>
        Файл отчёта · до 5 МиБ
        <input
          type="file"
          accept=".json,application/json"
          disabled={reading}
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) void file(f)
            e.target.value = ''
          }}
        />
      </label>
      <label>
        JSON отчёта
        <textarea
          className="json"
          spellCheck={false}
          rows={7}
          value={input}
          disabled={reading}
          placeholder="Вставьте teacher-patch"
          onChange={(e) => {
            reset()
            setInput(e.target.value)
          }}
        />
      </label>
      <ErrorBox message={error} />
      {success && (
        <p role="status" className="notice success">
          <ShieldCheck />
          Отчёт применён. Для следующей проверки передайте новый контекст.
        </p>
      )}
      {!change && (
        <button className="btn primary self-start" disabled={reading || !input.trim()} onClick={preview}>
          <FileUp />
          Проверить отчёт
        </button>
      )}
      {change && (
        <Confirm
          change={change}
          done={() => {
            setInput('')
            setChange(undefined)
            setSuccess(true)
          }}
          cancel={() => setChange(undefined)}
        />
      )}
    </section>
  )
}

function AuditLog() {
  const { state } = useCourse()
  const [patches, setPatches] = useState(false)
  const entries = state.auditLog.filter((e) => !patches || e.source === 'teacher-patch').reverse()
  return (
    <section className="panel stack">
      <div className="between">
        <h2 className="flex items-center gap-2">
          <History />
          История изменений
        </h2>
        <label className="check">
          <input type="checkbox" checked={patches} onChange={(e) => setPatches(e.target.checked)} />
          Только импорты
        </label>
      </div>
      {!entries.length && <Empty>Пока нет записей</Empty>}
      <div>
        {entries.map((e) => (
          <details className="border-row" key={e.revision}>
            <summary>
              r{e.revision} · {e.patchId ? 'Teacher Patch' : 'Вручную'} ·{' '}
              {localTime(e.at, state.timezone)} · {operationLabels[e.operations[0].op]}
              {e.operations.length > 1 ? ' и ещё ' + (e.operations.length - 1) : ''}
            </summary>
            <p>
              {e.reason} · Политика {e.policyVersion}
            </p>
            {e.patchId && <code>{e.patchId}</code>}
            {e.corrections.map((c, i) => (
              <p key={i}>
                {assistanceLabels[c.from]} → {assistanceLabels[c.to]}
              </p>
            ))}
            {e.operations.map((o, i) => (
              <OperationInfo op={o} zone={state.timezone} key={i} />
            ))}
          </details>
        ))}
      </div>
      {!patches && state.origin.legacy && (
        <details>
          <summary>Журнал v1</summary>
          <pre>{JSON.stringify(state.origin.legacy.auditLog, null, 2)}</pre>
        </details>
      )}
    </section>
  )
}
export function Exchange({ tab }: { tab: string }) {
  const { state } = useCourse()
  const active = ['import', 'history'].includes(tab) ? tab : 'context'
  return (
    <>
      <Heading title="Обмен" detail={'Связь с преподавателем · ревизия ' + state.revision} />
      <div className="segmented self-start">
        {Object.entries({ context: 'Контекст', import: 'Импорт отчёта', history: 'История' }).map(
          ([id, title]) => (
            <a href={'#exchange/' + id} key={id} aria-current={active === id ? 'page' : undefined}>
              {title}
            </a>
          ),
        )}
      </div>
      {active === 'context' ? (
        <ExportContext id={tab} />
      ) : active === 'import' ? (
        <ImportPatch />
      ) : (
        <AuditLog />
      )}
    </>
  )
}
export function SettingsPage() {
  const { state, now } = useCourse()
  const { save, offlineStatus, help } = useSession()
  return (
    <>
      <Heading title="Настройки" />
      <BackupPanel />
      <div className="detail-grid">
        <section className="panel stack">
          <h2>Расписание</h2>
          {canConfigure(state, now) ? (
            <SetupForm
              initial={{ startDate: state.startDate, timezone: state.timezone }}
              save={(settings) =>
                save(
                  prepareManual(
                    state,
                    [{ op: 'configure_course', ...settings }],
                    'Изменение расписания до старта',
                  ),
                )
              }
            />
          ) : (
            <>
              <p>
                Старт · {dateLabel(state.startDate)}
                <br />
                Часовой пояс · {state.timezone}
                <br />
                Дедлайн · воскресенье, 23:59
              </p>
              <p className="muted text-sm">
                После начала курса сроки можно менять в карточках работ. Отдельно настройте напоминания в
                календаре устройства. Кабинет не присылает фоновых уведомлений.
              </p>
              <a className="link self-start" href="#calendar">
                В календарь <ArrowRight />
              </a>
            </>
          )}
        </section>
        <section className="panel stack">
          <h2>Об этом кабинете</h2>
          <p>{offlineStatus}</p>
          <p className="muted text-sm">
            Каталог {state.curriculumVersion} · Политика {state.policyVersion}
            <br />
            Схема {state.schemaVersion} · Ревизия {state.revision}
            <br />
            Обновлено {localTime(state.updatedAt, state.timezone)}
          </p>
          <code>{state.stateId}</code>
          <a className="link self-start" href="#exchange/history">
            История изменений <ArrowRight />
          </a>
          <button className="btn secondary" onClick={help}>
            Как это работает
          </button>
        </section>
      </div>
    </>
  )
}
