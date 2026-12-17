import data from '../../content/practice/m01.json'
import { Copy } from './common'

type PracticeBrief = { task: string; checks: string[]; starter?: string }
const briefs: Record<string, PracticeBrief> = data
export const hasPracticeBrief = (id: string) => Object.hasOwn(briefs, id)

export function PracticeBrief({ id }: { id: string }) {
  const brief = briefs[id]
  if (!brief) return null
  return (
    <section className="panel stack">
      <h2>Условие задачи</h2>
      <p>{brief.task}</p>
      {brief.starter && (
        <div className="stack">
          <pre className="summary-box">
            <code>{brief.starter}</code>
          </pre>
          <Copy text={brief.starter} label="Скопировать заготовку" />
        </div>
      )}
      <h3>Как проверить результат</h3>
      <ul className="list-disc ml-5">
        {brief.checks.map((check) => (
          <li key={check}>{check}</li>
        ))}
      </ul>
    </section>
  )
}
