import { test, expect, type Page } from '@playwright/test'
import { AxeBuilder } from '@axe-core/playwright'
import { begin, button, route, title } from './helpers'

async function audit(page: Page, name: string) {
  const result = await new AxeBuilder({ page }).analyze()
  expect
    .soft(
      result.violations.map((v) => ({
        rule: v.id,
        nodes: v.nodes.slice(0, 3).map((n) => ({ element: n.target, message: n.failureSummary })),
      })),
      name,
    )
    .toEqual([])
}
test('axe · первичная настройка, обзор, диалог проверки и тёмная тема', async ({ page }) => {
  test.setTimeout(90000)
  await page.goto('./')
  await expect(title(page, 'Настройка курса')).toBeVisible()
  await audit(page, 'Настройка курса')
  await begin(page)
  await audit(page, 'Обзор')
  await route(page, 'unit/M01-LAB01')
  await button(page, 'Внести проверку').click()
  await audit(page, 'Диалог проверки')
  await button(page, 'Закрыть').click()
  await button(page, 'Тёмная тема').click()
  await route(page, 'overview')
  await expect(title(page, 'Обзор')).toBeVisible()
  await audit(page, 'Тёмный обзор')
  await route(page, 'unit/M01-L04')
  await expect(page.getByRole('article', { name: 'Лекция' })).toBeVisible()
  await audit(page, 'Лекция в тёмной теме')
})
test('axe · узкий экран, программа, календарь и управление данными', async ({ page }) => {
  test.setTimeout(90000)
  await page.setViewportSize({ width: 360, height: 800 })
  await begin(page)
  for (const path of [
    'program',
    'calendar',
    'exchange/import',
    'analytics',
    'settings',
    'grades',
    'assignments/type=exam',
  ]) {
    await route(page, path)
    await expect(page.locator('.sidebar nav a[aria-current]')).toHaveAttribute(
      'href',
      '#' + path.split('/')[0],
    )
    await audit(page, path)
  }
  await route(page, 'unit/M01-L04')
  await expect(page.getByRole('article', { name: 'Лекция' })).toBeVisible()
  await audit(page, 'Лекция на узком экране')
})
