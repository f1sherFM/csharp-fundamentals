import { z } from '../domain/zod'
import { requireThat } from '../domain/integrity'

export const PATCH_LIMIT = 5 * 1024 * 1024
export const BACKUP_LIMIT = 32 * 1024 * 1024
export function checkSize(value: string, limit: number) {
  requireThat(
    new TextEncoder().encode(value).length <= limit,
    'Превышен размер файла (' + limit / 1024 / 1024 + ' МиБ).',
  )
}
export function parseJSON(text: string, limit: number): unknown {
  checkSize(text, limit)
  try {
    return JSON.parse(text)
  } catch {
    throw new Error('Не удалось прочитать JSON. Проверьте файл и уберите разметку Markdown.')
  }
}
export async function readFile(file: File, limit: number) {
  requireThat(file.size <= limit, 'Слишком большой файл. Максимум ' + limit / 1024 / 1024 + ' МиБ.')
  return new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
}
function issueMessage(issue: z.core.$ZodIssue): string {
  const key = issue.path.join('.')
  if (issue.code === 'invalid_union') {
    // Prefer the branch matching op and with the fewest invalid fields.
    const sorted = issue.errors.slice().sort((a, b) => {
      const rank = (list: z.core.$ZodIssue[]) =>
        list.length + 100 * Number(list.some((i) => i.path.at(-1) === 'op'))
      return rank(a) - rank(b)
    })
    const sub = sorted[0]?.[0]
    if (sub) return [key, issueMessage(sub)].filter(Boolean).join('.')
  }
  let message = issue.message
  if (issue.code === 'unrecognized_keys') message = 'Неизвестные поля — ' + issue.keys.join(', ')
  else if (issue.code === 'invalid_type') message = 'Отсутствует значение или неверный тип'
  else if (issue.code === 'invalid_value') message = 'Допустимо — ' + issue.values.join(', ')
  else if (issue.code === 'invalid_format') message = 'Неверный формат (' + issue.format + ')'
  else if (issue.code === 'too_big') message = 'Максимум — ' + String(issue.maximum)
  else if (issue.code === 'too_small') message = 'Минимум — ' + String(issue.minimum)
  return [key, message].filter(Boolean).join(' · ')
}
export function errorMessage(error: unknown): string {
  if (error instanceof z.ZodError)
    return 'Проверьте данные. ' + error.issues.slice(0, 3).map(issueMessage).join('. ')
  if (error instanceof Error) return error.message
  return 'Операция не выполнена. Данные не сохранены.'
}
