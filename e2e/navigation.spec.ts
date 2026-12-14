import { test, expect } from '@playwright/test'
import {
  begin,
  button,
  commit,
  contextFor,
  exportFile,
  noOverflow,
  patchFor,
  preview,
  route,
  title,
} from './helpers'
import { review, task } from '../tests/fixtures'

test('обязательный понедельник, смена расписания до старта, локальные сроки', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-01T10:00:00Z'))
  await page.goto('./')
  await page.getByLabel('Дата начала').fill('2026-12-15')
  await expect(button(page, 'Начать курс')).toBeDisabled()
  await expect(page.getByText('Выберите понедельник', { exact: true })).toBeVisible()
  await page.getByLabel('Дата начала').fill('2026-12-14')
  await button(page, 'Начать курс').click()
  await expect(page.locator('.next-date')).toContainText('20 декабря')
  await route(page, 'settings')
  await page.getByLabel('Дата начала').fill('2026-12-21')
  await page.getByLabel('Часовой пояс').selectOption('America/New_York')
  await button(page, 'Сохранить расписание').click()
  await expect(page.locator('footer')).toHaveText(/r1/)
  const ctx = await contextFor(page)
  expect(ctx.items[0].effectiveDueAt).toBe('2026-12-28T04:59:59.999Z')
  await page.clock.setFixedTime(new Date('2026-12-22T00:00:00Z'))
  await route(page, 'settings')
  await expect(button(page, 'Сохранить расписание')).toHaveCount(0)
})
test('долги, фильтры, перенос с историей, месяц и экспорт ICS', async ({ page }) => {
  await begin(page, '2026-12-21T00:00:00Z')
  await page.getByRole('link', { name: /Задолженности · 9 из 222/ }).click()
  await expect(page.getByText('Найдено 9 из 222')).toBeVisible()
  await page.getByRole('searchbox').fill('p01')
  await expect(page.getByText('Найдено 1 из 222')).toBeVisible()
  await page.locator('.item-row').click()
  await button(page, 'Перенести срок').click()
  await page.getByLabel('Новый срок').fill('2026-12-25T18:00')
  await page.getByLabel('Причина переноса').fill('Перенос по согласованию')
  await button(page, 'Проверить запись').click()
  await expect(button(page, 'Подтвердить и применить')).toBeDisabled()
  await page.getByLabel(/Как администратор/).check()
  await commit(page)
  await page.reload()
  await expect(page.getByText(/Перенос по согласованию/)).toBeVisible()
  await route(page, 'calendar')
  await expect(page.getByText('Очередь задолженностей · 8')).toBeVisible()
  await button(page, 'Месяц').click()
  await page.getByRole('button', { name: /25.12.2026, сроков 1/ }).click()
  await expect(page.getByText('Сроки · 25.12.2026')).toBeVisible()
  const file = await exportFile(page, 'Скачать ICS')
  const text = file.buffer.toString()
  expect(text.match(/BEGIN:VEVENT/g)).toHaveLength(222)
  expect(text).toContain('DTSTART:20261225T180000Z')
  expect(text).not.toContain('Перенос по согласованию')
  expect(text.split('\r\n').every((line) => Buffer.byteLength(line) <= 75)).toBe(true)
})
test('программа всех модулей, статусы и поиск', async ({ page }) => {
  await begin(page)
  await route(page, 'program')
  const ids = new Set<string>()
  for (let i = 1; i <= 6; i++) {
    await page
      .locator('.module-tabs a')
      .nth(i - 1)
      .click()
    await expect(page.locator('.entry .row-title').first()).toContainText('M0' + i + '-L01')
    await expect(page.locator('.entry.practice')).toHaveCount(24)
    await expect(page.locator('.entry.lesson')).toHaveCount(8)
    await expect(page.locator('.entry.lab')).toHaveCount(4)
    await expect(page.locator('.entry.exam')).toHaveCount(1)
    await expect(page.locator('.entry button')).toHaveCount(37)
    for (const id of await page.locator('.entry .tiny').allTextContents()) ids.add(id)
  }
  expect(ids.size).toBe(222)
  await page.locator('.entry.exam a').click()
  await expect(title(page, 'Итоговая аттестация')).toBeVisible()
  await expect(page.getByText('Чат 08 · Экзамены')).toBeVisible()
  await expect(page.locator('footer')).toContainText('r0')
  await route(page, 'assignments')
  await page.getByLabel('Модуль').selectOption('M03')
  await page.getByRole('combobox', { name: 'Тип', exact: true }).selectOption('practice')
  await page.getByLabel('Статус').selectOption('not_started')
  await expect(page.getByText('Найдено 24 из 222')).toBeVisible()
  await page.getByRole('searchbox').fill('конструктор')
  await expect(page.getByText('Найдено 1 из 222')).toBeVisible()
  await page.reload()
  await expect(page.locator('.item-row')).toHaveCount(1)
  await button(page, 'Сбросить').click()
  await expect(page.locator('.item-row')).toHaveCount(222)
})
test('предпросмотр и отмена замены, локальная копия перед перезаписью', async ({ page }) => {
  await begin(page)
  await route(page, 'settings')
  const before = await exportFile(page, 'Скачать копию')
  await route(page, 'unit/' + task)
  await button(page, 'Начать работу').click()
  await expect(page.locator('footer')).toContainText('r1')
  await route(page, 'settings')
  await button(page, 'Восстановить из копии').click()
  const file = page.getByLabel(/Файл course-backup/)
  await file.setInputFiles({
    name: 'invalid.json',
    buffer: Buffer.from('{}'),
    mimeType: 'application/json',
  })
  await expect(page.getByRole('alert')).toBeVisible()
  await expect(button(page, 'Восстановить')).toBeDisabled()
  await file.setInputFiles(before)
  await expect(page.getByText(/Разные ревизии/)).toBeVisible()
  await button(page, 'Отмена').click()
  await expect(page.locator('footer')).toContainText('r1')
  await button(page, 'Восстановить из копии').click()
  await file.setInputFiles(before)
  await page.getByLabel(/Подтверждаю замену/).check()
  await button(page, 'Восстановить').click()
  await expect(page.locator('footer')).toContainText('r0')
  await route(page, 'settings')
  await page.getByText(/Локальный архив · 1/).click()
  const previous = await exportFile(page, 'Скачать')
  expect(JSON.parse(previous.buffer.toString()).state.items[task].status).toBe('in_progress')
})
test('учебные заметки, Markdown и попытки в аналитике', async ({ page }) => {
  await begin(page)
  const ctx = await contextFor(page)
  await preview(
    page,
    patchFor(ctx, review(), {
      op: 'set_learning_notes',
      weakTopics: ['Потоки вывода'],
      nextAction: 'M01-L02',
    }),
  )
  await commit(page)
  await route(page, 'analytics')
  await expect(page.locator('.trend')).toContainText('100/100')
  await expect(page.getByText('Потоки вывода')).toBeVisible()
  await button(page, 'Учебные заметки').click()
  await page.getByLabel('Слабые темы,').fill('Форматирование')
  await page.getByLabel('Причина ручной записи').fill('Еженедельная ревизия')
  await button(page, 'Проверить запись').click()
  await commit(page)
  await contextFor(page)
  await button(page, 'Markdown').click()
  const exported = await exportFile(page, 'Скачать контекст')
  expect(exported.name).toMatch(/\.md$/)
  expect(exported.buffer.toString()).toContain('Форматирование')
  expect(exported.buffer.toString()).toContain('score 100')
})
test('клавиатура и возврат фокуса, мобильная навигация, смена темы', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 })
  await begin(page)
  const menu = button(page, 'Открыть меню')
  await menu.focus()
  await page.keyboard.press('Enter')
  await expect(button(page, 'Закрыть')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(menu).toBeFocused()
  await page.keyboard.press('Enter')
  await page.keyboard.press('Tab')
  await expect(page.getByRole('link', { name: 'Обзор', exact: true })).toBeFocused()
  await page.keyboard.press('Tab')
  await page.keyboard.press('Enter')
  await expect(title(page, 'Программа')).toBeVisible()
  await button(page, 'Тёмная тема').click()
  await page.reload()
  await expect(button(page, 'Светлая тема')).toBeVisible()
  await page.getByRole('link', { name: 'Импортировать отчёт' }).click()
  await expect(page.getByLabel('JSON отчёта')).toBeVisible()
})
for (const width of [360, 768, 1060, 1440])
  test('нет горизонтальной прокрутки · ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 })
    await page.goto('./')
    await expect(title(page, 'Настройка курса')).toBeVisible()
    await noOverflow(page)
    await begin(page)
    if (width === 768) await button(page, 'Тёмная тема').click()
    for (const path of [
      'overview',
      'program/M05',
      'assignments',
      'calendar',
      'unit/M06-LAB04',
      'grades',
      'analytics',
      'exchange',
      'exchange/import',
      'settings',
    ]) {
      await route(page, path)
      await expect(page.locator('h1')).toHaveText(
        (
          {
            overview: 'Обзор',
            'program/M05': 'Программа',
            assignments: 'Задания',
            calendar: 'Календарь',
            'unit/M06-LAB04': 'Итоговый CLI-менеджер задач с файлами и тестами',
            grades: 'Журнал оценок',
            analytics: 'Аналитика',
            exchange: 'Обмен',
            'exchange/import': 'Обмен',
            settings: 'Настройки',
          } as Record<string, string>
        )[path],
      )
      await noOverflow(page)
    }
  })
