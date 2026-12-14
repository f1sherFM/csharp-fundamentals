import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeftRight,
  BookOpen,
  CalendarDays,
  ChartNoAxesCombined,
  ClipboardList,
  CloudOff,
  Database,
  FileInput,
  GraduationCap,
  LayoutDashboard,
  Menu,
  Settings2,
  ShieldCheck,
} from 'lucide-react'
import type { CourseState } from '../domain/contracts'
import { assess } from '../domain/assessment'
import { CourseContext, localTime, useSession } from './session'
import { Dialog, HelpButton, Logo, ThemeButton } from './common'
import { Dashboard } from './dashboard'
import { Assignments, Program } from './catalog'
import { UnitPage } from './unit'
import { Calendar } from './calendar'
import { Analytics, Gradebook } from './grades'
import { Exchange, SettingsPage } from './exchange'

const pages = [
  ['overview', 'Обзор', LayoutDashboard],
  ['program', 'Программа', BookOpen],
  ['assignments', 'Задания', ClipboardList],
  ['calendar', 'Календарь', CalendarDays],
  ['grades', 'Журнал оценок', GraduationCap],
  ['analytics', 'Аналитика', ChartNoAxesCombined],
  ['exchange', 'Обмен', ArrowLeftRight],
  ['settings', 'Настройки', Settings2],
] as const
function Navigation({ active, close }: { active: string; close?: () => void }) {
  const { offlineStatus } = useSession()
  return (
    <>
      <nav aria-label="Основная навигация">
        {pages.map(([id, label, Icon]) => (
          <a key={id} href={'#' + id} aria-current={active === id ? 'page' : undefined} onClick={close}>
            <Icon />
            {label}
          </a>
        ))}
      </nav>
      <div className="storage-state">
        <div>
          <Database />
          <span>Локальные данные</span>
        </div>
        <p>{offlineStatus}</p>
      </div>
    </>
  )
}
function page(path: string, param: string) {
  switch (path) {
    case 'program':
      return <Program moduleId={param} />
    case 'assignments':
      return <Assignments query={param} />
    case 'calendar':
      return <Calendar />
    case 'grades':
      return <Gradebook moduleId={param} />
    case 'analytics':
      return <Analytics />
    case 'unit':
      return <UnitPage id={param} />
    case 'exchange':
      return <Exchange tab={param} />
    case 'settings':
      return <SettingsPage />
    default:
      return <Dashboard />
  }
}
export function Cabinet({ state }: { state: CourseState }) {
  const [hash, setHash] = useState(location.hash)
  const [menu, setMenu] = useState(false)
  const [online, setOnline] = useState(navigator.onLine)
  const [now, setNow] = useState(() => new Date().toISOString())
  const [path, param = ''] = hash.slice(1).split('/')
  const report = useMemo(() => assess(state, now), [state, now])
  const label = pages.find(([id]) => id === path)?.[1] ?? (path === 'unit' ? param : 'Обзор')
  const main = useRef<HTMLElement>(null)
  useEffect(() => {
    const tick = () => {
      setNow(new Date().toISOString())
      setOnline(navigator.onLine)
    }
    const route = () => {
      setHash(location.hash)
      setMenu(false)
      tick()
    }
    const timer = setInterval(tick, 15000)
    addEventListener('hashchange', route)
    addEventListener('online', tick)
    addEventListener('offline', tick)
    document.addEventListener('visibilitychange', tick)
    return () => {
      removeEventListener('hashchange', route)
      removeEventListener('online', tick)
      removeEventListener('offline', tick)
      document.removeEventListener('visibilitychange', tick)
      clearInterval(timer)
    }
  }, [])
  useEffect(() => {
    document.title = label + ' · C# Fundamentals'
    main.current?.focus({ preventScroll: true })
    window.scrollTo(0, 0)
  }, [hash, label])
  const active = path === 'unit' ? 'assignments' : path || 'overview'
  return (
    <CourseContext.Provider value={{ state, report, now }}>
      <a
        className="skip"
        href="#content"
        onClick={(e) => {
          e.preventDefault()
          main.current?.focus()
        }}
      >
        К содержанию
      </a>
      <aside className="sidebar">
        <Logo />
        <Navigation active={active} />
      </aside>
      <div className="workspace">
        <header className="topbar between">
          <div className="desktop-day flex items-center gap-2">
            <CalendarDays />
            <span>
              {localTime(now, state.timezone, {
                weekday: 'long',
                day: 'numeric',
                month: 'long',
                year: 'numeric',
              })}
            </span>
          </div>
          <div className="mobile-menu flex items-center gap-2">
            <button className="icon-btn" onClick={() => setMenu(true)} aria-label="Открыть меню">
              <Menu />
            </button>
            <Logo />
          </div>
          <div className="top-actions flex items-center">
            <HelpButton />
            <ThemeButton />
            <a className="btn secondary import" href="#exchange/import" aria-label="Импортировать отчёт">
              <FileInput />
              <span>Импортировать отчёт</span>
            </a>
          </div>
        </header>
        <main className="content stack" tabIndex={-1} ref={main} id="content">
          {!online && (
            <p className="notice">
              <CloudOff />
              Вы офлайн. Изменения сохраняются в этом браузере.
            </p>
          )}
          <div className="stack page" key={hash}>
            {page(path, param)}
          </div>
        </main>
        <footer className="between">
          <span>C# Fundamentals</span>
          <span className="flex items-center gap-1">
            <ShieldCheck />
            Политика 1.2 · r{state.revision}
          </span>
        </footer>
      </div>
      {menu && (
        <Dialog title="Учебный кабинет" close={() => setMenu(false)}>
          <Navigation active={active} close={() => setMenu(false)} />
        </Dialog>
      )}
    </CourseContext.Provider>
  )
}
