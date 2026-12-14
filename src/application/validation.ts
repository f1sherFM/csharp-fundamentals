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
// Reject structurally impossible files before a validator can allocate an error
// for every element of an oversized array. Legitimate records are at most 10 levels deep.
export function checkShape(value: unknown, key = '', depth = 0): void {
  if (value === null || typeof value !== 'object') return
  requireThat(depth < 16, 'Слишком глубокая вложенность JSON.')
  if (Array.isArray(value)) {
    if (key === 'operations')
      requireThat(value.length <= 500, 'В одном пакете допустимо до 500 операций.')
    if (key === 'weakTopics') requireThat(value.length <= 100, 'Допустимо до 100 слабых тем.')
    for (const v of value) checkShape(v, '', depth + 1)
  } else {
    const keys = Object.keys(value)
    requireThat(keys.length <= 222, 'Слишком много полей в объекте JSON.')
    for (const name of keys) {
      requireThat(
        !['__proto__', 'constructor', 'prototype'].includes(name),
        'Недопустимое имя поля JSON.',
      )
      checkShape(Reflect.get(value, name), name, depth + 1)
    }
  }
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
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
  } catch (error) {
    throw new Error('Не удалось прочитать файл. Используйте JSON в кодировке UTF-8.', { cause: error })
  }
}
function unknownOperation(branch: z.core.$ZodIssue[]): boolean {
  return branch.some(
    (issue) =>
      issue.path.at(-1) === 'op' ||
      (issue.code === 'invalid_union' &&
        issue.errors.length > 0 &&
        issue.errors.every(unknownOperation)),
  )
}
function issueMessage(issue: z.core.$ZodIssue): string {
  const key = issue.path.join('.')
  if (issue.code === 'invalid_union') {
    if (issue.errors.every(unknownOperation))
      return [key, 'Неизвестная операция. Проверьте поле op и версию протокола.']
        .filter(Boolean)
        .join(' · ')
    // Prefer the branch matching op and with the fewest invalid fields.
    const sorted = issue.errors.slice().sort((a, b) => {
      const rank = (list: z.core.$ZodIssue[]) => list.length + 100 * Number(unknownOperation(list))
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
  else if (issue.code === 'too_small')
    message =
      issue.origin === 'string' && issue.minimum === 1
        ? 'Заполните поле'
        : 'Минимум — ' + String(issue.minimum)
  return [key, message].filter(Boolean).join(' · ')
}
export function errorMessage(error: unknown): string {
  if (error instanceof z.ZodError)
    return 'Проверьте данные. ' + error.issues.slice(0, 3).map(issueMessage).join('. ')
  if (error instanceof Error) return error.message
  return 'Операция не выполнена. Данные не сохранены.'
}
