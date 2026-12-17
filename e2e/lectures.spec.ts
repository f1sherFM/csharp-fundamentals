import { test, expect } from '@playwright/test'
import { begin, button, route, contextFor, noOverflow } from './helpers'

test('лекции и обязательные задания M01 читаются без сети и не меняют прогресс', async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 360, height: 800 })
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await begin(page)
  await page.waitForFunction(() => navigator.serviceWorker.controller?.state === 'activated')
  await context.setOffline(true)
  for (const [id, text] of [
    ['M01-L01', 'Читаем первую инструкцию'],
    ['M01-L02', 'Когда переменная получает значение'],
    ['M01-L03', '2. Преобразование до деления'],
    ['M01-L04', 'Два результата разбора'],
    ['M01-L05', '3. Сокращённое вычисление'],
    ['M01-L06', '4. Обработка конца ввода'],
    ['M01-L07', '2. Тест после действия'],
    ['M01-L08', '3. Остановка проверки одной группы'],
  ]) {
    await route(page, 'unit/' + id)
    await expect(page.getByRole('heading', { name: text })).toBeVisible()
    await noOverflow(page)
  }

  await page.reload()
  const toc = page.getByRole('navigation', { name: 'Разделы лекции' })
  await toc.getByRole('button', { name: 'Самопроверка', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Самопроверка', exact: true })).toBeFocused()
  const answers = page.locator('.lecture-answers')
  await expect(answers).not.toHaveAttribute('open')
  await answers.getByText('Проверить ответы').click()
  await expect(answers).toHaveAttribute('open')
  await expect(page.locator('.lecture-line-numbers').first()).toBeVisible()
  await expect(page.locator('.lecture-code .hljs-keyword').first()).toBeVisible()
  await button(page, 'Скопировать код').first().click()
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain('int zone')
  expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/^for \(/)

  for (const id of ['M01-P02', 'M01-P24', 'M01-LAB04']) {
    await route(page, 'unit/' + id)
    await expect(page.getByRole('heading', { name: 'Условие задачи' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Как проверить результат' })).toBeVisible()
    await noOverflow(page)
  }
  await route(page, 'unit/M01-EXAM')
  await expect(page.getByRole('heading', { name: 'Условие задачи' })).toHaveCount(0)

  const state = await contextFor(page, 'M01-L04')
  expect(state.revision).toBe(0)
  expect(state.progress.passed).toBe(0)
})
