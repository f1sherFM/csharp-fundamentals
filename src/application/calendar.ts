import type { Result } from '../domain/assessment'

const stamp = (time: string) =>
  new Date(time)
    .toISOString()
    .replaceAll(/[-:]/g, '')
    .replace(/\.\d+Z/, 'Z')
function fold(line: string) {
  const encoder = new TextEncoder()
  let bytes = 0
  let text = ''
  for (const char of line) {
    const n = encoder.encode(char).length
    if (bytes + n > 75) {
      text += '\r\n '
      bytes = 1
    }
    text += char
    bytes += n
  }
  return text
}
export function ics(rows: Result[], now: string) {
  const entries = rows.flatMap((row) => [
    'BEGIN:VEVENT',
    'UID:' + row.id + '@csharp-fundamentals.local',
    'DTSTAMP:' + stamp(now),
    'SEQUENCE:' + row.item.transfers.length,
    'DTSTART:' + stamp(row.item.effectiveDueAt),
    'SUMMARY:Срок ' + row.id + ' · ' + row.title.replace(/[\\,;]/g, '\\$&').replace(/\r?\n/g, '\\n'),
    'TRANSP:TRANSPARENT',
    'END:VEVENT',
  ])
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//CSharp Fundamentals//LMS//RU',
    ...entries,
    'END:VCALENDAR',
    '',
  ]
    .map(fold)
    .join('\r\n')
}
