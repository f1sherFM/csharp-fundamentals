import { useId, useRef } from 'react'
import { createLowlight } from 'lowlight'
import csharp from 'highlight.js/lib/languages/csharp'
import Markdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { Copy } from './common'
import './lectures.css'

const highlighter = createLowlight({ csharp })

const theoryMinutes: Record<string, string> = {
  M01: '25–30',
  M02: '30–35',
  M03: '35–40',
  M04: '35–45',
  M05: '30–40',
  M06: '35–45',
}

const components: Components = {
  h3: ({ children }) => <h4>{children}</h4>,
  table: ({ children }) => (
    <div className="lecture-table">
      <table>{children}</table>
    </div>
  ),
  pre: ({ node, children }) => {
    const code = node?.children[0]
    if (code?.type !== 'element' || code.tagName !== 'code') return <pre>{children}</pre>
    const language = code.properties.className
    const source = code.children
      .map((child) => (child.type === 'text' ? child.value : ''))
      .join('')
      .replace(/\n$/, '')
    if (!Array.isArray(language) || !language.includes('language-csharp')) {
      const caption =
        Array.isArray(language) &&
        (language.includes('language-output')
          ? 'Ожидаемый вывод'
          : language.includes('language-stdin')
            ? 'Входные данные'
            : language.includes('language-sh')
              ? 'Команды терминала'
              : null)
      return (
        <figure className="lecture-output">
          {caption && <figcaption>{caption}</figcaption>}
          <pre>{children}</pre>
        </figure>
      )
    }

    return <CodeExample source={source} />
  },
}

function CodeExample({ source }: { source: string }) {
  const count = source.split('\n').length
  const side = count >= 5 ? Array.from({ length: count }, (_, line) => line + 1).join('\n') : null
  return (
    <figure className="lecture-example">
      <figcaption className="between">
        <b>C#</b>
        <Copy label="Скопировать код" text={source} />
      </figcaption>
      <div className="lecture-code" tabIndex={0} role="group" aria-label="Пример кода C#">
        {side && (
          <pre className="lecture-line-numbers" aria-hidden="true">
            {side}
          </pre>
        )}
        <pre>
          <code>
            {highlighter.highlight('csharp', source).children.map((token, i) => {
              if (token.type === 'text') return token.value
              if (token.type === 'element') {
                return <Highlighted key={i} token={token} />
              }
              return null
            })}
          </code>
        </pre>
      </div>
    </figure>
  )
}

type Token = Extract<ReturnType<typeof highlighter.highlight>['children'][number], { type: 'element' }>
function Highlighted({ token }: { token: Token }) {
  const classes = token.properties.className
  return (
    <span className={Array.isArray(classes) ? classes.join(' ') : undefined}>
      {token.children.map((child, i) =>
        child.type === 'text' ? (
          child.value
        ) : child.type === 'element' ? (
          <Highlighted key={i} token={child} />
        ) : null,
      )}
    </span>
  )
}

function Text({ children }: { children: string }) {
  return (
    <Markdown skipHtml remarkPlugins={[remarkGfm]} components={components}>
      {children}
    </Markdown>
  )
}

export function Lecture({ id, content }: { id: string; content: string }) {
  const sections = content
    .trim()
    .split(/^## /m)
    .filter(Boolean)
    .map((section) => {
      const [heading, ...lines] = section.split('\n')
      const [body, answers] = lines.join('\n').split(/^### Ответы\s*$/m)
      return { heading, body, answers }
    })
  const headingId = useId()
  const headings = useRef<(HTMLHeadingElement | null)[]>([])

  return (
    <article className="panel lecture" aria-labelledby={headingId}>
      <div className="lecture-header">
        <h2 id={headingId}>Лекция</h2>
        <p className="muted text-sm">
          {theoryMinutes[id.slice(0, 3)]} минут на теорию и разбор примеров
        </p>
      </div>
      <nav className="lecture-toc" aria-label="Разделы лекции">
        <ul>
          {sections.map(({ heading }, i) => (
            <li key={heading}>
              <button type="button" className="link" onClick={() => headings.current[i]?.focus()}>
                {heading}
              </button>
            </li>
          ))}
        </ul>
      </nav>
      <div className="lecture-body">
        {sections.map(({ heading, body, answers }, i) => (
          <section className="lecture-section" key={heading}>
            <h3
              ref={(element) => {
                headings.current[i] = element
              }}
              tabIndex={-1}
            >
              {heading}
            </h3>
            <Text>{body}</Text>
            {answers && (
              <details className="lecture-answers">
                <summary>Проверить ответы</summary>
                <Text>{answers}</Text>
              </details>
            )}
          </section>
        ))}
      </div>
    </article>
  )
}
