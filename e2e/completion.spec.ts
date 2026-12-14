import { test, expect, devices } from '@playwright/test'
import { units } from '../src/domain/catalog'
import type { Review } from '../src/domain/contracts'
import { exam, lesson, review, retry } from '../tests/fixtures'
import {
  begin,
  button,
  commit,
  contextFor,
  fixed,
  noOverflow,
  patchFor,
  preview,
  route,
  title,
} from './helpers'

test('222 зачёта, повторная проверка экзамена и восстановление допуска к следующим модулям', async ({
  page,
}) => {
  test.setTimeout(90000)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await begin(page)
  const context = await contextFor(page, lesson)
  const firstExam = review({ itemId: exam })
  const results: Review[] = units.map(({ id: itemId, kind }) => {
    if (itemId === exam) return firstExam
    if (kind !== 'lesson') return review({ itemId })
    return {
      op: 'review_attempt',
      itemId,
      attemptId: crypto.randomUUID(),
      submittedAt: fixed,
      reviewedAt: fixed,
      feedback: 'Синтетический контроль занятия',
      substantive: true,
      verification: 'self_report',
      score: null,
      outcome: 'passed',
    }
  })
  await preview(page, patchFor(context, ...results))
  await expect(page.locator('.diff')).toHaveCount(222)
  await expect(button(page, 'Подтвердить и применить')).toBeDisabled()
  await page.getByLabel(/В свидетельстве защиты/).check()
  await commit(page)
  await route(page, 'overview')
  await page.reload()
  await expect(page.getByText('Курс завершён')).toBeVisible()
  await expect(page.getByText('222 из 222')).toBeVisible()
  await route(page, 'grades/M06')
  await expect(page.getByText(/Зачтено модулей · 6 из 6 · Итог курса 100,0/)).toBeVisible()
  await expect(page.getByText('Модуль зачтён', { exact: true })).toBeVisible()
  const complete = await contextFor(page, exam)
  expect(complete.progress.passed).toBe(222)
  expect(complete.grades.every((g) => g.credited && g.final && g.earned === 100)).toBe(true)
  const failed = retry(firstExam, 59, {
    outcome: 'revision_required',
    defense: { outcome: 'not_demonstrated', evidence: 'Не смог объяснить и изменить программу' },
  })
  await preview(page, patchFor(complete, failed))
  const impact = page.getByRole('region', { name: 'Влияние на курс' })
  await expect(impact).toContainText('222 → 221 из 222')
  await expect(impact.getByText(/Зачёт модуля будет снят/)).toHaveCount(6)
  await expect(impact).toContainText('Не зачтён предыдущий модуль')
  await expect(page.locator('footer')).toContainText('r1')
  await page.getByLabel(/В свидетельстве защиты/).check()
  await commit(page)
  await route(page, 'grades/M02')
  await expect(page.getByText('Не зачтён предыдущий модуль')).toBeVisible()
  const blocked = await contextFor(page, exam)
  expect(blocked.progress.passed).toBe(221)
  expect(blocked.grades.every((g) => !g.credited)).toBe(true)
  await preview(page, patchFor(blocked, retry(failed, 100, { variantId: firstExam.variantId })))
  await expect(page.getByRole('alert')).toContainText('новый вариант')
  await preview(page, patchFor(blocked, retry(failed, 100)))
  await page.getByLabel(/В свидетельстве защиты/).check()
  await commit(page)
  const saved = await contextFor(page, exam)
  expect(saved.revision).toBe(3)
  expect(saved.items[0].history).toHaveLength(3)
  expect(saved.grades.every((g) => g.credited)).toBe(true)
  await route(page, 'analytics')
  await expect(page.getByText('Курс сдан', { exact: true })).toBeVisible()
  await expect(page.locator('.trend')).toHaveCount(176)
  expect(errors).toEqual([])
})

test.describe('Android · Pixel 7', () => {
  const { defaultBrowserType, ...pixel } = devices['Pixel 7']
  test.use(pixel)
  test('сенсорная навигация, ручная проверка занятия и сохранение офлайн', async ({
    page,
    context,
    browserName,
  }) => {
    expect(browserName).toBe(defaultBrowserType)
    await begin(page)
    expect(await page.evaluate(() => navigator.maxTouchPoints)).toBeGreaterThan(0)
    await page.waitForFunction(() => navigator.serviceWorker.controller?.state === 'activated')
    await context.setOffline(true)
    await page.getByRole('link', { name: 'Открыть занятие', exact: true }).tap()
    await expect(title(page, 'C#, .NET и первая программа')).toBeVisible()
    await button(page, 'Внести проверку').tap()
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByLabel('ID варианта')).toHaveCount(0)
    await expect(dialog.getByText('Баллы по рубрике')).toHaveCount(0)
    await dialog.getByLabel('Содержательность').selectOption('yes')
    await dialog.getByLabel('Способ проверки').selectOption('self_report')
    await dialog.getByLabel('Решение преподавателя').selectOption('passed')
    const acknowledgement = dialog.getByLabel(/Обсуждены теория/)
    await expect(acknowledgement).toBeVisible()
    await dialog.getByLabel('Отзыв преподавателя').fill('Контрольное объяснение принято')
    await dialog.getByLabel('Причина ручной записи').fill('Результат занятия')
    await button(page, 'Проверить запись').tap()
    await expect(acknowledgement).toBeFocused()
    await acknowledgement.check()
    await button(page, 'Проверить запись').tap()
    await noOverflow(page)
    await button(page, 'Подтвердить и применить').tap()
    await expect(page.locator('footer')).toContainText('r1')
    await page.reload()
    await button(page, 'Открыть меню').tap()
    await page.getByRole('link', { name: 'Обзор', exact: true }).tap()
    await expect(page.getByText('1 из 222')).toBeVisible()
    await noOverflow(page)
    const result = await contextFor(page, lesson)
    expect(result.items[0]).toMatchObject({ status: 'passed', score: null })
    expect(result.progress.passed).toBe(1)
  })
})
