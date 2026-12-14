import { useEffect, useState } from 'react'
import { Archive, Download, FileUp, ShieldAlert } from 'lucide-react'
import { lostRestrictions, previewRestore, serializeBackup } from '../application/backup'
import { BACKUP_LIMIT, errorMessage, parseJSON, readFile } from '../application/validation'
import type { Repository } from '../persistence/database'
import { units } from '../domain/catalog'
import { history, permanent } from '../domain/integrity'
import { assess } from '../domain/assessment'
import { useSession, download, dateLabel } from './session'
import { Dialog, ErrorBox } from './common'

export function Restore({ close }: { close: () => void }) {
  const { snapshot, restore, busy } = useSession()
  const [input, setInput] = useState<unknown>()
  const [error, setError] = useState('')
  const [preview, setPreview] = useState<ReturnType<typeof previewRestore>>()
  const [confirmed, setConfirmed] = useState(false)
  const [reading, setReading] = useState(false)
  const { state: current, pendingMigration } = snapshot
  const lost = preview && current ? lostRestrictions(current, preview.state) : []
  const risk =
    preview && current
      ? units.flatMap((u) => {
          const old = current.items[u.id],
            fresh = preview.state.items[u.id]
          const from = permanent(history(u.kind, old)),
            to = permanent(history(u.kind, fresh))
          if (from !== to) return [u.id + ' · предел ' + from + ' → ' + to]
          if (
            old.attempts.some(
              (a) =>
                !fresh.attempts.some(
                  (b) => b.attemptId === a.attemptId && b.reviewedAt === a.reviewedAt,
                ),
            )
          )
            return [u.id + ' · в копии нет части попыток или проверок']
          return []
        })
      : []
  useEffect(() => {
    if (pendingMigration) {
      setInput(pendingMigration)
      setPreview(previewRestore(pendingMigration))
    }
  }, [pendingMigration])
  async function choose(file: File) {
    setPreview(undefined)
    setError('')
    setConfirmed(false)
    setReading(true)
    try {
      const data = parseJSON(await readFile(file, BACKUP_LIMIT), BACKUP_LIMIT)
      setInput(data)
      setPreview(previewRestore(data))
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setReading(false)
    }
  }
  async function apply() {
    try {
      await restore(input, confirmed)
      close()
    } catch (e) {
      setError(errorMessage(e))
    }
  }
  return (
    <Dialog title={pendingMigration ? 'Обновление данных' : 'Восстановление из копии'} close={close}>
      {!pendingMigration && (
        <label>
          Файл course-backup · JSON до 32 МиБ
          <input
            type="file"
            accept=".json,application/json"
            disabled={reading || busy}
            onChange={(e) => {
              const file = e.target.files?.[0]
              if (file) void choose(file)
              e.target.value = ''
            }}
          />
        </label>
      )}
      {reading && <p role="status">Проверяем историю…</p>}
      {preview && (
        <>
          <div className="notice warning">
            <ShieldAlert />
            <div>
              {preview.migration && (
                <p>
                  Миграция {preview.migration} → схема 2, политика 1.2. Старые оценки сохранятся,
                  исходник останется в локальном архиве.
                </p>
              )}
              {current ? (
                <>
                  <strong>
                    {current.stateId !== preview.state.stateId
                      ? 'Другой профиль. '
                      : current.revision !== preview.state.revision
                        ? 'Разные ревизии. '
                        : ''}
                    Данные будут заменены полностью.
                  </strong>{' '}
                  Слияния нет. Текущая версия останется в локальном архиве.
                </>
              ) : (
                <span>Проверьте профиль и дату перед восстановлением.</span>
              )}
            </div>
          </div>
          <div className="grid gap-3">
            {[current, preview.state].map(
              (s, i) =>
                s && (
                  <div className="summary-box" key={i}>
                    <b>
                      {i ? 'Из файла' : 'На устройстве'} · r{s.revision}
                    </b>
                    <p>
                      {dateLabel(s.startDate)} · {s.timezone} · Зачтено{' '}
                      {assess(s, new Date().toISOString()).totals.passed}/222
                    </p>
                    <p>Обновлено {new Date(s.updatedAt).toLocaleString('ru-RU')}</p>
                    <code>{s.stateId}</code>
                  </div>
                ),
            )}
          </div>
          {risk.length > 0 && (
            <div className="notice warning">
              <div>
                <b>Различия в учебной истории · {risk.length}</b>
                <p>
                  Проверьте, что выбрана нужная копия. Текущие записи сохранятся только в локальном
                  архиве.
                </p>
                <ul className="mt-2">
                  {risk.map((detail) => (
                    <li key={detail}>{detail}</li>
                  ))}
                </ul>
              </div>
            </div>
          )}
          {lost.length > 0 ? (
            <p className="notice danger" role="alert">
              Копия этого профиля теряет историю ограничений или вариантов по {lost.join(', ')}.
              Восстановление заблокировано. Выберите более полную копию. Ошибочную классификацию можно
              исправить через апелляцию.
            </p>
          ) : (
            <label className="check">
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(e) => setConfirmed(e.target.checked)}
              />
              {current
                ? 'Подтверждаю замену данных на этом устройстве'
                : 'Подтверждаю восстановление профиля'}
            </label>
          )}
        </>
      )}
      <ErrorBox message={error} />
      <div className="actions">
        <button type="button" className="btn secondary" onClick={close}>
          Отмена
        </button>
        <button
          type="button"
          className="btn primary"
          disabled={!preview || !confirmed || busy || reading || lost.length > 0}
          onClick={apply}
        >
          Восстановить
        </button>
      </div>
    </Dialog>
  )
}

export function ArchiveList({ repository }: { repository: Repository }) {
  const [error, setError] = useState('')
  const [archives, setArchives] = useState<Awaited<ReturnType<typeof repository.archives>>>([])
  useEffect(() => {
    repository
      .archives()
      .then(setArchives)
      .catch((e) => setError(errorMessage(e)))
  }, [repository])
  return (
    <>
      {archives.length > 0 && (
        <details>
          <summary>Локальный архив · {archives.length}</summary>
          {archives.map((a, i) => (
            <div className="between border-row" key={a.id}>
              <span>
                {a.reason} · {new Date(a.at).toLocaleString('ru-RU')}
              </span>
              <button
                className="btn secondary"
                onClick={() => download('course-backup-archive-' + i + '.json', JSON.stringify(a.data))}
              >
                <Archive />
                Скачать
              </button>
            </div>
          ))}
        </details>
      )}
      <ErrorBox message={error} />
    </>
  )
}

export function BackupPanel() {
  const { repository, snapshot } = useSession()
  const state = snapshot.state!
  const [open, setOpen] = useState(false)
  return (
    <section className="panel stack">
      <h2>Резервная копия</h2>
      <p>
        Храните файл в надёжном месте. Он содержит оценки, отзывы, историю и настройки. Удаление данных
        сайта очистит и локальный архив. Синхронизации между устройствами нет.
      </p>
      <div className="actions">
        <button
          className="btn primary"
          onClick={() => download('course-backup-r' + state.revision + '.json', serializeBackup(state))}
        >
          <Download />
          Скачать копию
        </button>
        <button className="btn secondary" onClick={() => setOpen(true)}>
          <FileUp />
          Восстановить из копии
        </button>
      </div>
      <ArchiveList repository={repository} key={snapshot.token} />
      {open && <Restore close={() => setOpen(false)} />}
    </section>
  )
}
