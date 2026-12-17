import { useEffect, useLayoutEffect, useId, useRef, useState, type ReactNode } from 'react'
import {
  AlertCircle,
  BookOpen,
  CalendarClock,
  Check,
  ChevronRight,
  CircleHelp,
  Clipboard,
  CodeXml,
  FileCheck2,
  FlaskConical,
  GraduationCap,
  Moon,
  Sun,
  X,
} from 'lucide-react'
import workflow from '../../docs/CHAT_WORKFLOW.md?raw'
import type { Result } from '../domain/assessment'
import type { Status, Verification } from '../domain/contracts'
import { useCourse, useSession, localTime } from './session'

export const statusLabels: Record<Status, string> = {
  not_started: 'Не начато',
  in_progress: 'В работе',
  submitted: 'На проверке',
  revision_required: 'На доработку',
  passed: 'Зачтено',
}
export const verificationLabels: Record<Verification, string> = {
  static_review: 'Статический анализ',
  executed: 'Код запущен',
  self_report: 'Самоотчёт',
  not_verified: 'Не проверено',
}
export const icons = { lesson: BookOpen, practice: CodeXml, lab: FlaskConical, exam: GraduationCap }
export function Logo() {
  return (
    <a className="brand" href="#overview">
      <img width="35" height="35" alt="" src={import.meta.env.BASE_URL + 'brand.svg'} />
      C# Fundamentals
    </a>
  )
}
export function ThemeButton() {
  const { dark, toggleTheme } = useSession()
  const label = dark ? 'Светлая тема' : 'Тёмная тема'
  return (
    <button
      type="button"
      className="icon-btn theme"
      onClick={toggleTheme}
      title={label}
      aria-label={label}
    >
      {dark ? <Sun /> : <Moon />}
    </button>
  )
}
export function HelpButton() {
  const { help } = useSession()
  return (
    <button type="button" className="btn quiet help-button" onClick={help} aria-label="Как это работает">
      <CircleHelp />
      <span>Как это работает</span>
    </button>
  )
}
export function Dialog({
  title,
  children,
  close,
  wide = false,
}: {
  title: string
  children: ReactNode
  close: () => void
  wide?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  useLayoutEffect(() => {
    const dialog = ref.current!
    const trigger = document.activeElement
    dialog.showModal()
    return () => {
      dialog.close()
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true })
    }
  }, [])
  return (
    <dialog
      className={wide ? 'wide' : ''}
      ref={ref}
      aria-labelledby={id}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
    >
      <header className="between">
        <h2 id={id}>{title}</h2>
        <button className="icon-btn" type="button" aria-label="Закрыть" onClick={close}>
          <X />
        </button>
      </header>
      <div className="dialog-content stack">{children}</div>
    </dialog>
  )
}
export function ErrorBox({ message }: { message: string }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (message) ref.current?.focus()
  }, [message])
  return message ? (
    <div ref={ref} role="alert" tabIndex={-1} className="notice danger">
      <AlertCircle />
      <span>{message}</span>
    </div>
  ) : null
}
export function Copy({
  text,
  label = 'Скопировать',
  small = false,
}: {
  text: string
  label?: string
  small?: boolean
}) {
  const [manual, setManual] = useState(false)
  const { notify } = useSession()
  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
      notify('Скопировано в буфер обмена')
    } catch {
      setManual(true)
    }
  }
  return (
    <>
      <button
        type="button"
        className={small ? 'icon-btn' : 'btn secondary'}
        onClick={copy}
        aria-label={label}
        title={label}
      >
        <Clipboard />
        {!small && label}
      </button>
      {manual && (
        <Dialog title="Скопируйте текст вручную" close={() => setManual(false)}>
          <p>Браузер не разрешил доступ к буферу обмена. Выделите текст и скопируйте его.</p>
          <textarea
            aria-label="Текст для копирования"
            readOnly
            rows={8}
            onFocus={(e) => e.target.select()}
            value={text}
          />
        </Dialog>
      )}
    </>
  )
}
export function Badge({ status, debt = false }: { status: Status; debt?: boolean }) {
  return (
    <span className="flex flex-wrap gap-1">
      <span className={'badge ' + status}>
        {status === 'passed' ? <Check /> : <span className="dot" />}
        {statusLabels[status]}
      </span>
      {debt && (
        <span className="badge debt">
          <CalendarClock />
          Долг
        </span>
      )}
    </span>
  )
}
export function Progress({ n, total, label }: { n: number; total: number; label: string }) {
  return <progress aria-label={label} value={n} max={total} />
}
export function ItemRow({
  row,
  grade = false,
  compact = false,
}: {
  row: Result
  grade?: boolean
  compact?: boolean
}) {
  const { state } = useCourse()
  const Icon = icons[row.kind]
  return (
    <a className={'item-row ' + (compact ? 'compact' : '')} href={'#unit/' + row.id}>
      <span className={'type-icon ' + row.kind}>
        <Icon />
      </span>
      <span className="row-title">
        <span className="tiny">{row.id}</span>
        <strong>{row.title}</strong>
      </span>
      <span className="row-date">{localTime(row.item.effectiveDueAt, state.timezone)}</span>
      {grade && row.score !== null && (
        <span className="row-score">{row.score === null ? '—' : row.score + ' / 100'}</span>
      )}
      <Badge status={row.item.status} debt={row.debt} />
      <ChevronRight className="chevron" />
    </a>
  )
}
export function Empty({ children }: { children: ReactNode }) {
  return (
    <div className="empty">
      <FileCheck2 />
      {children}
    </div>
  )
}
export function Heading({
  title,
  detail,
  children,
}: {
  title: string
  detail?: string
  children?: ReactNode
}) {
  return (
    <div className="page-heading between">
      <div>
        <h1>{title}</h1>
        {detail && <p className="muted">{detail}</p>}
      </div>
      {children}
    </div>
  )
}
// Explicit allowlist. Personal snapshots and engineering documents never enter the bundle.
const references = import.meta.glob<string>(
  [
    '../../docs/SYLLABUS.md',
    '../../docs/COURSE_RULES.md',
    '../../docs/ASSESSMENT.md',
    '../../docs/ACADEMIC_INTEGRITY.md',
    '../../docs/SCHEDULE.md',
    '../../docs/AI_PROTOCOL.md',
    '../../docs/CHAT_WORKFLOW.md',
    '../../content/curriculum.json',
  ],
  { query: '?url&no-inline', eager: true, import: 'default' },
)
export function WeeklyReview() {
  const request = workflow
    .split('## Еженедельная ревизия')[1]
    ?.trim()
    .split('\n')[0]
    .replace(/^>\s*/, '')
    .trim()
  return request ? (
    <details>
      <summary>Еженедельная ревизия · чат 00</summary>
      <p className="text-sm mb-3">
        Выберите модуль текущей недели и все его работы. Передайте контекст и запрос в чат администрации.
      </p>
      <Copy text={request} label="Скопировать запрос на ревизию" />
    </details>
  ) : null
}
export function ProjectFiles() {
  const instruction = workflow
    .split('## Общая инструкция проекта')[1]
    ?.split('\n')
    .slice(1)
    .join('\n')
    .split('## ')[0]
    .trim()
  return (
    <details>
      <summary>Файлы для проекта ChatGPT</summary>
      <div className="stack">
        <p className="muted text-sm">
          Добавьте семь файлов Markdown в проект преподавателя. JSON нужен для доступа к машинному
          каталогу. Личная резервная копия преподавателю не нужна.
        </p>
        <div className="reference-files">
          {Object.entries(references).map(([path, url]) => {
            const filename = path.split('/').at(-1)!
            return (
              <a key={filename} className="link" href={url} download={filename}>
                {filename}
              </a>
            )
          })}
        </div>
        {instruction && <Copy label="Скопировать инструкцию проекта" text={instruction} />}
      </div>
    </details>
  )
}
export function Guide({ close }: { close: () => void }) {
  return (
    <Dialog title="Как проходит обучение" close={close}>
      <ol className="guide">
        <li>
          <b>Настройте курс</b>
          <p>
            Выберите понедельник и часовой пояс. На каждую неделю запланированы два занятия, шесть задач
            и лабораторная. Каждые четыре недели проходит экзамен.
          </p>
        </li>
        <li>
          <b>Откройте занятие</b>
          <p>
            Изучите лекцию и откройте задачи занятия. Для консультации или проверки приложите Teacher
            Context из раздела «Обмен». В проект преподавателя добавьте общие файлы курса из списка ниже.
          </p>
        </li>
        <li>
          <b>Выполните задание в своей IDE</b>
          <p>
            Передайте код преподавателю и пройдите защиту. Отметьте сдачу в кабинете и передайте
            обновлённый контекст перед проверкой. Не используйте ИИ на экзамене.
          </p>
        </li>
        <li>
          <b>Сохраните результат</b>
          <p>
            В «Обмене» проверьте Teacher Patch и подтвердите изменения. Без патча внесите отчёт вручную в
            карточке работы. Зачёт требует минимум 60 баллов и успешной защиты.
          </p>
        </li>
        <li>
          <b>Берегите прогресс</b>
          <p>
            Кабинет работает локально. Регулярно скачивайте резервную копию в «Настройках», особенно
            перед сменой браузера или устройства.
          </p>
        </li>
      </ol>
      <ProjectFiles />
    </Dialog>
  )
}
