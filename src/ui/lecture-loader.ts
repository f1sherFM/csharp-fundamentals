import { createElement, lazy } from 'react'

const documents = import.meta.glob<string>('../../content/lectures/*.md', {
  import: 'default',
  query: '?raw',
})

const lectures = new Map(
  Object.entries(documents).map(([path, loadContent]) => {
    const id = path.split('/').at(-1)!.replace(/\.md$/, '')
    return [
      id,
      lazy(async () => {
        const [{ Lecture }, content] = await Promise.all([import('./lectures'), loadContent()])
        return { default: () => createElement(Lecture, { id, content }) }
      }),
    ] as const
  }),
)

export const findLecture = (id: string) => lectures.get(id)
