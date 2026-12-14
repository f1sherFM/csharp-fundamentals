import { Component, StrictMode, useEffect, useRef, useState, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { Repository, type Snapshot } from './persistence/database'
import { errorMessage } from './application/validation'
import { SessionContext, go, download, type Session } from './ui/session'
import { Guide, Logo } from './ui/common'
import { ArchiveList } from './ui/backup'
import { Setup } from './ui/setup'
import { Cabinet } from './ui/cabinet'
import './ui/base.css'
import './ui/setup.css'
import './ui/cabinet.css'

const repository = new Repository()
class Recovery extends Component<{ children: ReactNode }, { error: string }> {
  override state = { error: '' }
  static getDerivedStateFromError(err: unknown) {
    return { error: errorMessage(err) }
  }
  override render() {
    return this.state.error ? <Failure error={this.state.error} /> : this.props.children
  }
}
function Failure({ error }: { error: string }) {
  const [problem, setProblem] = useState('')
  async function rescue() {
    try {
      const row = await repository.raw()
      if (!row) throw new Error('В этом браузере нет доступной копии.')
      download('course-backup-recovery.json', JSON.stringify(row.data))
    } catch (e) {
      setProblem(errorMessage(e))
    }
  }
  return (
    <main className="splash">
      <div className="panel stack">
        <Logo />
        <h1>Не удалось открыть кабинет</h1>
        <p>
          Проверьте доступ к IndexedDB, свободное место и разрешения сайта. Запустите приложение через
          HTTPS или localhost. Не очищайте данные браузера до сохранения копии.
        </p>
        <p role="alert" className="negative">
          {error}
        </p>
        <div className="actions">
          <button className="btn primary" onClick={() => location.reload()}>
            Повторить
          </button>
          <button className="btn outline" onClick={rescue}>
            Скачать исходные данные
          </button>
        </div>
        {problem && <p role="alert">{problem}</p>}
        <p className="muted text-sm">
          Если доступен архив, скачайте последнюю исправную копию. Откройте кабинет в другом профиле
          браузера и выберите «Восстановить из копии».
        </p>
        <ArchiveList repository={repository} />
      </div>
    </main>
  )
}

function useOffline() {
  const [status, setStatus] = useState('Подготовка офлайн-режима…')
  useEffect(() => {
    if (!import.meta.env.PROD) {
      setStatus('Режим разработки')
      return
    }
    if (!('serviceWorker' in navigator)) {
      setStatus('Офлайн-режим недоступен')
      return
    }
    let active = true
    navigator.serviceWorker
      .register(import.meta.env.BASE_URL + 'sw.js', { scope: import.meta.env.BASE_URL })
      .then((reg) => {
        const update = () => {
          if (!active) return
          if (reg.waiting && reg.active)
            setStatus('Обновление готово. Закройте все вкладки кабинета и откройте снова.')
          else if (reg.active) setStatus('Доступно офлайн')
          else if (!reg.installing && !reg.waiting) setStatus('Не удалось подготовить офлайн-режим')
        }
        update()
        const installing = () => reg.installing?.addEventListener('statechange', update)
        installing()
        reg.addEventListener('updatefound', installing)
        navigator.serviceWorker.ready.then(update)
      })
      .catch(() => setStatus('Ошибка офлайн-режима. Проверьте подключение и перезагрузите страницу.'))
    return () => {
      active = false
    }
  }, [])
  return status
}
function App() {
  const [snapshot, setSnapshot] = useState<Snapshot>()
  const [error, setError] = useState('')
  const [guide, setGuide] = useState(false)
  const [busy, setBusy] = useState(false)
  const [dark, setDark] = useState(() => {
    try {
      return (
        (localStorage.getItem('csharp-theme') ??
          (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')) === 'dark'
      )
    } catch {
      return false
    }
  })
  const [toast, setToast] = useState('')
  const timer = useRef<number>(0)
  const lock = useRef(false)
  const offlineStatus = useOffline()
  useEffect(() => {
    if (!window.isSecureContext || !crypto.randomUUID) {
      setError('Нужно защищённое соединение для создания уникальных ID.')
      return
    }
    repository
      .load()
      .then(setSnapshot)
      .catch((e) => setError(errorMessage(e)))
  }, [])
  useEffect(() => {
    const theme = dark ? 'dark' : 'light'
    document.documentElement.dataset.theme = theme
    try {
      localStorage.setItem('csharp-theme', theme)
    } catch {
      /* Theme remains available for this tab. */
    }
  }, [dark])
  if (error) return <Failure error={error} />
  if (!snapshot)
    return (
      <main className="splash" role="status">
        Открываем кабинет…
      </main>
    )
  const notify = (message: string) => {
    setToast(message)
    clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setToast(''), 3600)
  }
  async function write(operation: () => Promise<Snapshot>, message: string, home = false) {
    if (lock.current) throw new Error('Дождитесь сохранения.')
    setBusy(true)
    lock.current = true
    try {
      const saved = await operation()
      if (home) go('overview')
      setSnapshot(saved)
      notify(message)
    } catch (e) {
      throw new Error('Изменения не сохранены. ' + errorMessage(e), { cause: e })
    } finally {
      setBusy(false)
      lock.current = false
    }
  }
  const session: Session = {
    repository,
    snapshot,
    dark,
    toggleTheme: () => setDark(!dark),
    help: () => setGuide(true),
    busy,
    notify,
    offlineStatus,
    create: (settings) => write(() => repository.create(settings), 'Курс настроен', true),
    restore: (input, confirmed) =>
      write(() => repository.restore(snapshot, input, confirmed), 'Профиль восстановлен', true),
    save: (change, confirmed) =>
      write(() => repository.save(snapshot, change, confirmed), 'Изменения сохранены'),
  }
  return (
    <SessionContext.Provider value={session}>
      {snapshot.state ? <Cabinet state={snapshot.state} /> : <Setup />}
      {guide && <Guide close={() => setGuide(false)} />}
      <div role="status" aria-live="polite">
        {toast && <div className="toast">{toast}</div>}
      </div>
    </SessionContext.Provider>
  )
}
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Recovery>
      <App />
    </Recovery>
  </StrictMode>,
)
