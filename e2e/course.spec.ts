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
import { copied, retry, review, task, lesson, lab } from '../tests/fixtures'

test('сдача → контекст → Teacher Patch → журнал → восстановление на новом устройстве', async ({
  page,
  browser,
  baseURL,
}) => {
  await begin(page)
  await expect(page.getByText('0 из 222')).toBeVisible()
  await page.getByRole('link', { name: 'Открыть занятие' }).click()
  await expect(title(page, 'C#, .NET и первая программа')).toBeVisible()
  await page.locator('.item-row').filter({ hasText: task }).click()
  await button(page, 'Отметить сдачу').click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('ID варианта').fill(task + '-v1')
  await dialog.getByLabel('Уровень помощи').selectOption('independent')
  await dialog.getByLabel('Содержательность').selectOption('yes')
  await dialog.getByLabel('Причина ручной записи').fill('Отправлено на проверку')
  await button(page, 'Проверить запись').click()
  await expect(dialog.getByText('Проверка изменений')).toBeVisible()
  await expect(page.locator('footer')).toContainText('r0')
  await commit(page)
  await expect(page.locator('main .badge').first()).toHaveText('На проверке')
  await page.reload()
  await expect(page.locator('main .badge').first()).toHaveText('На проверке')
  await page.getByRole('link', { name: 'Контекст работы' }).click()
  const exported = await exportFile(page, 'Скачать контекст')
  expect(exported.name).toMatch(/teacher-context-M01-r1.json/)
  const ctx = await contextFor(page)
  expect(ctx.items).toHaveLength(1)
  const latest = ctx.items[0].latest!
  expect(latest.outcome).toBe('submitted')
  const r = review({
    attemptId: latest.attemptId,
    submittedAt: latest.submittedAt,
    reviewedAt: latest.submittedAt,
    rubric: { correctness: 50, edgeCases: 15, readability: 10, understanding: 10 },
    rawScore: 85,
    score: 85,
    feedback: 'Синтетический отзыв',
  })
  const patch = patchFor(ctx, r)
  await page.getByRole('link', { name: 'Импортировать отчёт' }).click()
  await page.getByLabel('Файл отчёта').setInputFiles({
    name: 'report.json',
    buffer: Buffer.from(JSON.stringify(patch)),
    mimeType: 'application/json',
  })
  await button(page, 'Проверить отчёт').click()
  await expect(page.locator('.diff')).toContainText('Зачтено')
  await expect(page.locator('footer')).toContainText('r1')
  await commit(page)
  await expect(page.getByText(/Отчёт применён/)).toBeVisible()
  await preview(page, patch)
  await expect(page.getByText(/уже применён/)).toBeVisible()
  await expect(page.locator('footer')).toContainText('r2')
  await route(page, 'grades')
  await button(page, 'История ' + task).click()
  await expect(page.locator('.grade-history')).toContainText('Синтетический отзыв')
  await expect(page.locator('.grade-history')).toContainText('Итог 85 / 100')
  await route(page, 'settings')
  const backup = await exportFile(page, 'Скачать копию')
  const second = await browser.newPage({ baseURL })
  await second.goto('./')
  await button(second, 'Восстановить из копии').click()
  await second.getByLabel(/Файл course-backup/).setInputFiles(backup)
  await expect(button(second, 'Восстановить')).toBeDisabled()
  await second.getByLabel(/Подтверждаю восстановление/).check()
  await button(second, 'Восстановить').click()
  await expect(second.getByText('1 из 222')).toBeVisible()
  await second.reload()
  expect((await contextFor(second)).items[0].score).toBe(85)
  await second.close()
})
test('списывание 59 → новый вариант 74, повторный вариант и завышение отклонены', async ({ page }) => {
  await begin(page)
  const first = copied(),
    ctx = await contextFor(page)
  await preview(page, patchFor(ctx, first))
  await expect(page.locator('.diff')).toContainText('На доработку')
  await expect(button(page, 'Подтвердить и применить')).toBeDisabled()
  await page.getByLabel(/Списание подтверждено/).check()
  await commit(page)
  const after = await contextFor(page)
  expect(after.items[0]).toMatchObject({ score: 59, permanentCap: 74, status: 'revision_required' })
  await preview(page, patchFor(after, retry(first, 74, { variantId: first.variantId })))
  await expect(page.getByRole('alert')).toContainText('Нужен новый вариант')
  await preview(page, patchFor(after, retry(first, 96)))
  await expect(page.getByRole('alert')).toContainText('74')
  await preview(page, patchFor(after, retry(first)))
  await commit(page)
  await route(page, 'grades')
  await button(page, 'История ' + task).click()
  const attempts = page.locator('.grade-history .attempt')
  await expect(attempts).toHaveCount(2)
  await expect(attempts.first()).toContainText('Итог 74 / 100')
  await expect(attempts.first()).toContainText('Зачтено')
  await expect(attempts.last()).toContainText('Итог 59 / 100')
  await expect(attempts.last()).toContainText('Подтверждённое списывание')
  await route(page, 'exchange/history')
  await expect(page.locator('details')).toHaveCount(2)
})
test('неизвестное поле, неверный ID, размер, повреждение, устаревшая ревизия и безопасный текст', async ({
  page,
}) => {
  await begin(page)
  const ctx = await contextFor(page)
  await route(page, 'exchange/import')
  await page.getByLabel('JSON отчёта').fill('{malformed')
  await button(page, 'Проверить отчёт').click()
  await expect(page.getByRole('alert')).toContainText('JSON')
  await page.getByLabel('Файл отчёта').setInputFiles({
    name: 'oversize.json',
    buffer: Buffer.alloc(5 * 1024 * 1024 + 1),
    mimeType: 'application/json',
  })
  await expect(page.getByRole('alert')).toContainText('большой файл')
  const batch = patchFor(ctx, { op: 'start_item', itemId: lesson }, review({ itemId: 'M01-P01' }))
  await preview(page, { ...batch, extra: true })
  await expect(page.getByRole('alert')).toContainText('extra')
  await preview(page, {
    ...batch,
    operations: [...batch.operations, { op: 'start_item', itemId: 'M01-P25' }],
  })
  await expect(page.getByRole('alert')).toContainText('Неизвестный ID')
  await preview(page, { ...batch, operations: [{ op: 'delete_item', itemId: task }] })
  await expect(page.getByRole('alert')).toContainText('Неизвестная операция')
  await expect(page.locator('footer')).toContainText('r0')
  await preview(page, patchFor(ctx, review({ feedback: '<img src=x onerror=alert(1)>' })))
  await commit(page)
  await preview(page, batch)
  await expect(page.getByRole('alert')).toContainText('Конфликт версий')
  expect((await contextFor(page, lesson)).items[0].status).toBe('not_started')
  await route(page, 'unit/' + task)
  await expect(page.getByText('<img src=x onerror=alert(1)>')).toBeVisible()
  await expect(page.locator('img[src=x]')).toHaveCount(0)
})
test('ручной ввод защиты лабораторной и обязательное подтверждение', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 })
  await begin(page)
  await route(page, 'unit/' + lab)
  await button(page, 'Внести проверку').click()
  const dialog = page.getByRole('dialog')
  await noOverflow(page)
  await dialog.getByLabel('ID варианта').fill(lab + '-v1')
  await dialog.getByLabel('Уровень помощи').selectOption('substantial')
  await dialog.getByLabel('Основание классификации').fill('Помощь с реализацией')
  await dialog.getByLabel('Содержательность').selectOption('yes')
  await dialog.getByLabel('Результат защиты').selectOption('demonstrated')
  await dialog.getByLabel('Свидетельство защиты').fill('Ответил на два вопроса')
  for (const [key, n] of Object.entries({
    correctness: 40,
    edgeCases: 25,
    readability: 20,
    understanding: 15,
  }))
    await dialog.locator('[name=' + key + ']').fill(String(n))
  await expect(dialog.getByRole('status')).toContainText('Итог 85')
  await dialog.getByLabel('Способ проверки').selectOption('executed')
  await dialog.getByLabel('Свидетельство запуска').fill('Проверены тестовые случаи')
  await dialog.getByLabel('Решение преподавателя').selectOption('passed')
  await dialog.getByLabel('Отзыв преподавателя').fill('Защита состоялась')
  await dialog.getByLabel('Причина ручной записи').fill('Получен текстовый отчёт')
  await button(page, 'Проверить запись').click()
  await expect(dialog.getByLabel('Практическая часть защиты')).toBeFocused()
  await dialog.getByLabel('Практическая часть защиты').fill('Выполнена модификация программы')
  await button(page, 'Проверить запись').click()
  await expect(button(page, 'Подтвердить и применить')).toBeDisabled()
  await dialog.getByLabel(/В свидетельстве/).check()
  await noOverflow(page)
  await commit(page)
  const after = await contextFor(page, lab)
  expect(after.items[0]).toMatchObject({ status: 'passed', score: 85 })
})
test('нельзя внести чужую работу с оценкой 100 вручную, апелляция с аудитом', async ({ page }) => {
  await begin(page)
  await route(page, 'unit/' + task)
  await button(page, 'Внести проверку').click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('ID варианта').fill('a')
  await dialog.getByLabel('Уровень помощи').selectOption('confirmed_copy')
  await dialog.getByLabel('Основание классификации').fill('Признание')
  await dialog.getByLabel('Результат защиты').selectOption('not_demonstrated')
  await dialog.getByLabel('Свидетельство защиты').fill('Не проводилась')
  for (const [key, n] of Object.entries({
    correctness: 50,
    edgeCases: 20,
    readability: 15,
    understanding: 15,
  }))
    await dialog.locator('[name=' + key + ']').fill(String(n))
  await expect(dialog.getByRole('status')).toContainText('Итог 59')
  await expect(dialog.getByLabel('Решение преподавателя')).toBeDisabled()
  await dialog.getByLabel('Способ проверки').selectOption('static_review')
  await dialog.getByLabel('Отзыв преподавателя').fill('Назначить новый вариант')
  await dialog.getByLabel('Причина ручной записи').fill('Получен текстовый отчёт')
  await button(page, 'Проверить запись').click()
  await expect(button(page, 'Подтвердить и применить')).toBeDisabled()
  await dialog.getByLabel(/Списание подтверждено/).check()
  await commit(page)
  await button(page, 'Апелляция по уровню помощи').click()
  await dialog.getByLabel('Исправленный уровень помощи').selectOption('independent')
  await dialog.getByLabel('Свидетельство ошибки').fill('Подтверждение преподавателя')
  await dialog.getByLabel('Причина исправления классификации').fill('Перепутаны решения')
  await button(page, 'Проверить запись').click()
  await expect(dialog.locator('.diff')).toContainText('Предел ID 74')
  await expect(button(page, 'Подтвердить и применить')).toBeDisabled()
  await dialog.getByLabel(/Как администратор/).check()
  await commit(page)
  const after = await contextFor(page)
  expect(after.items[0]).toMatchObject({ status: 'revision_required', permanentCap: 100, score: 59 })
  await route(page, 'exchange/history')
  await page.getByText(/r2 · Вручную/).click()
  await expect(page.getByText('Подтверждённое списывание → Самостоятельно')).toBeVisible()
})
