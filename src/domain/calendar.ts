import { Temporal } from '@js-temporal/polyfill'

export type Settings = { startDate: string; timezone: string }

export function isTimezone(zone: string) {
  if (!/^[A-Za-z][A-Za-z0-9._+/-]*$/.test(zone)) return false
  try {
    new Intl.DateTimeFormat('ru', { timeZone: zone })
    return true
  } catch {
    return false
  }
}

export function monday(date: string) {
  try {
    return Temporal.PlainDate.from(date).dayOfWeek === 1
  } catch {
    return false
  }
}

export function localDate(utc: string, zone: string) {
  return Temporal.Instant.from(utc).toZonedDateTimeISO(zone).toPlainDate()
}

export function calendarWeek({ startDate, timezone }: Settings, now: string) {
  const days = Temporal.PlainDate.from(startDate).until(localDate(now, timezone)).days
  return Math.floor(days / 7) + 1
}

export function weekStart(date: string, week: number) {
  return Temporal.PlainDate.from(date).add({ weeks: week - 1 })
}

// The entire final minute of Sunday belongs to the study week.
export function deadline({ startDate, timezone }: Settings, week: number) {
  return weekStart(startDate, week + 1)
    .toZonedDateTime(timezone)
    .subtract({ milliseconds: 1 })
    .toInstant()
    .toString()
}

export function localInput(utc: string, timezone: string) {
  return Temporal.Instant.from(utc)
    .toZonedDateTimeISO(timezone)
    .toPlainDateTime()
    .toString({ smallestUnit: 'second' })
}

export function toUTC(input: string, timezone: string) {
  try {
    return Temporal.PlainDateTime.from(input)
      .toZonedDateTime(timezone, { disambiguation: 'reject' })
      .toInstant()
      .toString()
  } catch {
    throw new Error('Укажите однозначное местное время. Проверьте дату и переход на летнее время.')
  }
}

export function addSevenDays(returned: string, timezone: string) {
  return Temporal.Instant.from(returned).toZonedDateTimeISO(timezone).add({ days: 7 }).epochMilliseconds
}
