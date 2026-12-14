import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import {
  begin,
  button,
  contextFor,
  commit,
  exportFile,
  fixed,
  noOverflow,
  patchFor,
  preview,
  route,
  title,
} from './helpers'
import { transact } from '../src/domain/course'
import { backup } from '../src/application/backup'
import { copied, lab, task, profile, retry } from '../tests/fixtures'

test('общие материалы без сети, инструкция проекта и адресный запрос не меняют прогресс', async ({
  context,
  page,
}) => {
  await context.grantPermissions(['clipboard-write', 'clipboard-read'])
  await begin(page)
  await page.waitForFunction(() => navigator.serviceWorker.controller?.state === 'activated')
  await context.setOffline(true)
  await route(page, 'exchange')
  await page.getByText('Файлы для проекта ChatGPT').click()
  const files = [
    'SYLLABUS',
    'COURSE_RULES',
    'ASSESSMENT',
    'ACADEMIC_INTEGRITY',
    'SCHEDULE',
    'AI_PROTOCOL',
    'CHAT_WORKFLOW',
  ].map((name) => 'docs/' + name + '.md')
  files.push('content/curriculum.json')
  await expect(page.locator('.reference-files a')).toHaveCount(files.length)
  for (const path of files) {
    const name = path.split('/').at(-1)!
    const event = page.waitForEvent('download')
    await page.getByRole('link', { name, exact: true }).click()
    const file = await event
    expect(file.suggestedFilename()).toBe(name)
    expect((await readFile(await file.path())).equals(await readFile(path))).toBe(true)
  }
  await button(page, 'Скопировать инструкцию проекта').click()
  const clip = () => page.evaluate(() => navigator.clipboard.readText())
  await expect.poll(clip).toContain('Ты преподаватель курса')
  expect(await readFile('docs/CHAT_WORKFLOW.md', 'utf8')).toContain(await clip())
  await page.getByText('Еженедельная ревизия · чат 00').click()
  await button(page, 'Скопировать запрос на ревизию').click()
  await expect.poll(clip).toContain('Роль: администратор')
  expect(await readFile('docs/CHAT_WORKFLOW.md', 'utf8')).toContain(await clip())
  await route(page, 'program')
  await button(page, 'Скопировать запрос · ' + lab + ' · 07 · Лабораторные').click()
  await expect.poll(clip).toContain(lab)
  expect(await clip()).toContain('2–3 вопроса')
  const ctx = await contextFor(page, lab)
  expect(ctx.revision).toBe(0)
  expect(ctx.progress.passed).toBe(0)
})

test('миграция v1 из файла сохраняет отзыв и балл без вымышленной защиты, исходник доступен в архиве', async ({
  page,
}) => {
  const versions = { courseId: 'csharp-fundamentals', curriculumVersion: '1.0.0', schemaVersion: 1 }
  const old = {
    kind: 'course-backup',
    ...versions,
    state: {
      ...versions,
      stateId: crypto.randomUUID(),
      revision: 1,
      updatedAt: fixed,
      startDate: '2026-12-14',
      timezone: 'UTC',
      items: {
        [task]: {
          status: 'passed',
          attempts: [
            {
              attemptId: crypto.randomUUID(),
              submittedAt: fixed,
              reviewedAt: fixed,
              score: 83,
              outcome: 'passed',
              substantive: true,
              feedback: 'Исторический отзыв',
              verification: 'static_review',
            },
          ],
        },
      },
    },
  }
  await page.setViewportSize({ width: 360, height: 800 })
  await page.clock.setFixedTime(new Date(fixed))
  await page.goto('./')
  await button(page, 'Восстановить из копии').click()
  await page.locator('dialog input[type=file]').setInputFiles({
    name: 'legacy.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(old)),
  })
  await expect(page.getByText(/Миграция v1/)).toBeVisible()
  await noOverflow(page)
  await expect(button(page, 'Восстановить')).toBeDisabled()
  await page.getByLabel('Подтверждаю восстановление профиля').check()
  await button(page, 'Восстановить').click()
  await expect(title(page, 'Обзор')).toBeVisible()
  await page.reload()
  const ctx = await contextFor(page)
  expect(ctx).toMatchObject({
    stateId: old.state.stateId,
    policyVersion: '1.2',
    revision: 1,
    progress: { passed: 1 },
  })
  expect(ctx.items[0].latest?.score).toBe(83)
  expect(ctx.items[0].latest?.defense).toBeUndefined()
  expect(ctx.items[0].latest?.assistance).toBeUndefined()
  await route(page, 'unit/' + task)
  await expect(page.getByText(/Помощь и защита неизвестны/)).toBeVisible()
  await expect(page.getByText('Исторический отзыв')).toBeVisible()
  await route(page, 'settings')
  await page.getByText(/Локальный архив · 1/).click()
  expect(JSON.parse((await exportFile(page, 'Скачать')).buffer.toString())).toEqual(old)
})

test('конфликт вкладок при подтверждении preview исключает потерю более новой записи', async ({
  page,
  context,
}) => {
  await begin(page)
  const ctx = await contextFor(page)
  await preview(
    page,
    patchFor(ctx, {
      op: 'set_deadline',
      itemId: task,
      dueAt: '2026-12-28T15:00:00Z',
      reason: 'Согласованный перенос',
    }),
  )
  await expect(button(page, 'Подтвердить и применить')).toBeDisabled()
  await page.getByLabel(/Как администратор курса/).check()
  const second = await context.newPage()
  await second.clock.setFixedTime(new Date(fixed))
  await second.goto('./#unit/' + task)
  await button(second, 'Начать работу').click()
  await expect(second.locator('footer')).toContainText('r1')
  await button(page, 'Подтвердить и применить').click()
  await expect(page.getByRole('alert')).toContainText('в другой вкладке')
  await page.reload()
  const saved = await contextFor(page)
  expect(saved.revision).toBe(1)
  expect(saved.items[0].status).toBe('in_progress')
  expect(saved.items[0].effectiveDueAt).toBe(ctx.items[0].effectiveDueAt)
})

test('ранняя копия того же профиля не снимает предел 74 и не теряет историю', async ({ page }) => {
  await begin(page)
  await route(page, 'settings')
  const before = await exportFile(page, 'Скачать копию')
  const ctx = await contextFor(page)
  await preview(page, patchFor(ctx, copied()))
  await page.getByLabel(/Списание подтверждено/).check()
  await commit(page)
  await route(page, 'settings')
  await button(page, 'Восстановить из копии').click()
  await page.locator('dialog input[type=file]').setInputFiles(before)
  await expect(page.getByRole('alert')).toContainText('теряет историю')
  await expect(page.getByText(task + ' · предел 74 → 100')).toBeVisible()
  await expect(button(page, 'Восстановить')).toBeDisabled()
  await button(page, 'Отмена').click()
  await page.reload()
  const after = await contextFor(page)
  expect(after.items[0].permanentCap).toBe(74)
  expect(after.items[0].score).toBe(59)
})

test('повреждённая запись IndexedDB не перезаписывается, последнюю копию можно спасти из архива', async ({
  page,
}) => {
  await begin(page)
  await route(page, 'settings')
  const good = await exportFile(page, 'Скачать копию')
  await button(page, 'Восстановить из копии').click()
  await page.locator('dialog input[type=file]').setInputFiles(good)
  await page.getByLabel(/Подтверждаю замену/).check()
  await button(page, 'Восстановить').click()
  await expect(title(page, 'Обзор')).toBeVisible()
  // Simulate storage damage in this isolated test context only.
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('csharp-fundamentals')
        open.onerror = () => reject(open.error)
        open.onsuccess = () => {
          const db = open.result
          const tx = db.transaction('profiles', 'readwrite')
          const table = tx.objectStore('profiles')
          const record = table.get('current')
          record.onsuccess = () => {
            const row = record.result
            delete row.data.state.items['M01-P01']
            table.put(row)
          }
          tx.oncomplete = () => {
            db.close()
            resolve()
          }
          tx.onabort = () => reject(tx.error)
        }
      }),
  )
  await page.reload()
  await expect(title(page, 'Не удалось открыть кабинет')).toBeVisible()
  await expect(button(page, 'Начать курс')).toHaveCount(0)
  const recovery = await exportFile(page, 'Скачать исходные данные')
  expect(JSON.parse(recovery.buffer.toString()).state.items[task]).toBeUndefined()
  await page.getByText('Локальный архив · 1').click()
  const archive = await exportFile(page, 'Скачать')
  expect(archive.buffer.equals(good.buffer)).toBe(true)
  await button(page, 'Повторить').click()
  await expect(title(page, 'Не удалось открыть кабинет')).toBeVisible()
})

test('первая загрузка БД v1 с оценкой по политике 1.1 требует подтверждения и сохраняет исторический ноль', async ({
  page,
}) => {
  const attempt = copied({ score: 0 })
  const state = transact(profile(), {
    at: fixed,
    source: 'manual',
    patchId: null,
    operations: [attempt],
    policyVersion: '1.1',
    reason: 'Синтетический перенос истории',
  })
  const saved = { ...backup(state), policyVersion: '1.1', state: { ...state, policyVersion: '1.1' } }
  await page.clock.setFixedTime(new Date(fixed))
  // Create the pre-upgrade object store, without mounting the app first.
  await page.goto('./brand.svg')
  await page.evaluate(
    (data) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('csharp-fundamentals', 10)
        open.onerror = () => reject(open.error)
        open.onupgradeneeded = () => {
          open.result.createObjectStore('profiles', { keyPath: 'id' }).add({ id: 'current', data })
        }
        open.onsuccess = () => {
          open.result.close()
          resolve()
        }
      }),
    saved,
  )
  await page.goto('./')
  await expect(page.getByText(/Миграция 1.1/)).toBeVisible()
  await expect(button(page, 'Восстановить')).toBeDisabled()
  await button(page, 'Отмена').click()
  expect(JSON.parse((await exportFile(page, 'Скачать исходные данные')).buffer.toString())).toEqual(
    saved,
  )
  await expect(button(page, 'Начать курс')).toHaveCount(0)
  await page.reload()
  await page.getByLabel('Подтверждаю восстановление профиля').check()
  await button(page, 'Восстановить').click()
  await expect(title(page, 'Обзор')).toBeVisible()
  const current = await contextFor(page)
  expect(current.items[0]).toMatchObject({ score: 0, permanentCap: 74, status: 'revision_required' })
  expect(current.items[0].history[0].policyVersion).toBe('1.1')
  await preview(page, patchFor(current, retry(attempt, 74)))
  await commit(page)
  const updated = await contextFor(page)
  expect(updated.items[0]).toMatchObject({ score: 74, permanentCap: 74, status: 'passed' })
  expect(updated.items[0].history.map((o) => o.policyVersion)).toEqual(['1.1', '1.2'])
  await route(page, 'settings')
  await page.getByText('Локальный архив · 1').click()
  expect(JSON.parse((await exportFile(page, 'Скачать')).buffer.toString())).toEqual(saved)
})
