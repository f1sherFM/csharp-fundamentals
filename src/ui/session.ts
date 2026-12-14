import { createContext, useContext } from 'react'
import type { Change, Confirmations } from '../application/changes'
import type { Report } from '../domain/assessment'
import type { CourseState } from '../domain/contracts'
import type { Settings } from '../domain/calendar'
import type { Repository, Snapshot } from '../persistence/database'

export interface Session {
  repository: Repository
  snapshot: Snapshot
  create: (settings: Settings) => Promise<void>
  restore: (input: unknown, confirmed: boolean) => Promise<void>
  save: (change: Change, confirmed?: Confirmations) => Promise<void>
  busy: boolean
  toggleTheme: () => void
  dark: boolean
  help: () => void
  notify: (message: string) => void
  offlineStatus: string
}
export interface Course {
  state: CourseState
  report: Report
  now: string
}
export const SessionContext = createContext<Session | null>(null)
export const CourseContext = createContext<Course | null>(null)
export function useSession() {
  const session = useContext(SessionContext)
  if (!session) throw new Error('Сессия недоступна')
  return session
}
export function useCourse() {
  const course = useContext(CourseContext)
  if (!course) throw new Error('Курс не настроен')
  return course
}
export const go = (path: string) => {
  location.hash = path
}
export function download(filename: string, content: string) {
  const href = URL.createObjectURL(
    new Blob([content], {
      type: filename.endsWith('.json')
        ? 'application/json'
        : filename.endsWith('.ics')
          ? 'text/calendar;charset=utf-8'
          : 'text/markdown;charset=utf-8',
    }),
  )
  const a = document.createElement('a')
  a.href = href
  a.download = filename
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(href), 30000)
}
export const localTime = (
  utc: string,
  zone: string,
  options: Intl.DateTimeFormatOptions = { dateStyle: 'short', timeStyle: 'short' },
) => new Intl.DateTimeFormat('ru-RU', { ...options, timeZone: zone }).format(new Date(utc))
export const shortDate = (utc: string, zone: string) =>
  localTime(utc, zone, { day: 'numeric', month: 'short' })
export const dateLabel = (date: string) =>
  new Date(date + 'T00:00:00Z').toLocaleDateString('ru-RU', { timeZone: 'UTC' })
