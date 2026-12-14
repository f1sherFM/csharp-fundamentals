import { test, expect } from '@playwright/test'
import { once } from 'node:events'
import { pagesServer } from './static'
import { begin, button, route, title, contextFor } from './helpers'
import { task } from '../tests/fixtures'

test('Pages · манифест, ресурсы, scope, навигация, чтение и запись без сети', async ({
  page,
  context,
  baseURL,
  request,
}) => {
  const errors: string[] = []
  const assets: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  page.on('response', (r) => {
    if (r.status() >= 400) errors.push(r.url())
  })
  page.on('request', (req) => assets.push(req.url()))
  expect((await request.get('/')).status()).toBe(404)
  await begin(page)
  const manifest = await page
    .locator('link[rel=manifest]')
    .evaluate((el) => (el as HTMLLinkElement).href)
  const info = await (await request.get(manifest)).json()
  expect(new URL(info.start_url, manifest).href).toBe(baseURL)
  expect(new URL(info.scope, manifest).href).toBe(baseURL)
  expect(info.display).toBe('standalone')
  const licenses = await (await request.get('LICENSES.txt')).text()
  for (const term of [
    'Golos Text Project Authors',
    'Lucide Icons',
    'Dexie.js',
    'react-dom',
    'Apache License',
    'SIL Open Font License',
  ])
    expect(licenses).toContain(term)
  for (const icon of info.icons)
    expect((await request.get(new URL(icon.src, manifest).href)).ok()).toBe(true)
  await page.waitForFunction(() => navigator.serviceWorker.controller?.state === 'activated')
  expect(await page.evaluate(async () => (await navigator.serviceWorker.ready).scope)).toBe(baseURL)
  await route(page, 'unit/' + task)
  await expect(button(page, 'Начать работу')).toBeVisible()
  await context.setOffline(true)
  await page.reload()
  await expect(page.getByText(/Вы офлайн/)).toBeVisible()
  await button(page, 'Начать работу').click()
  await expect(page.locator('.badge').first()).toHaveText('В работе')
  await page.reload()
  await expect(page.locator('.badge').first()).toHaveText('В работе')
  const ctx = await contextFor(page)
  expect(ctx.items[0].status).toBe('in_progress')
  expect(assets.filter((a) => !a.startsWith(baseURL!))).toEqual([])
  expect(errors).toEqual([])
})
test('обновление service worker сохраняет IndexedDB и кэши соседних сайтов', async ({
  context,
  page,
}) => {
  let version = 0
  const server = pagesServer(() => version).listen(0, '127.0.0.1')
  await once(server, 'listening')
  try {
    const addr = server.address()
    if (!addr || typeof addr === 'string') throw new Error('Нет локального порта')
    const url = 'http://127.0.0.1:' + addr.port + '/csharp-fundamentals/'
    await page.goto(url)
    await button(page, 'Начать курс').click()
    await expect(title(page, 'Обзор')).toBeVisible()
    await page.waitForFunction(() => navigator.serviceWorker.controller?.state === 'activated')
    await page.goto(url + '#unit/' + task)
    await button(page, 'Начать работу').click()
    await expect(page.locator('footer')).toContainText('r1')
    await page.evaluate(async () => {
      await caches.open('other-site')
    })
    version = 1
    await page.evaluate(async () => {
      await (await navigator.serviceWorker.ready).update()
    })
    await expect
      .poll(() => page.evaluate(async () => (await navigator.serviceWorker.ready).waiting?.state))
      .toBe('installed')
    // An unrelated project on the same origin can observe activation without holding the old client open.
    const observer = await context.newPage()
    await observer.route('**/another-site/', (request) =>
      request.fulfill({ contentType: 'text/html', body: 'Other project' }),
    )
    await observer.goto(new URL('/another-site/', url).href)
    await page.close()
    await expect
      .poll(() =>
        observer.evaluate(async () =>
          (await caches.keys()).filter((k) => k.startsWith('csharp-fundamentals:')),
        ),
      )
      .toEqual([expect.stringContaining('update1-')])
    const reopened = await context.newPage()
    await reopened.goto(url + '#unit/' + task)
    await expect(reopened.locator('.badge').first()).toHaveText('В работе')
    await expect
      .poll(async () =>
        reopened.evaluate(async () =>
          (await caches.keys()).filter((k) => k.startsWith('csharp-fundamentals:')),
        ),
      )
      .toEqual([expect.stringContaining('update1-')])
    expect(await reopened.evaluate(() => caches.keys())).toContain('other-site')
    await context.setOffline(true)
    await reopened.reload()
    await expect(reopened.locator('footer')).toContainText('r1')
  } finally {
    server.closeAllConnections()
    server.close()
  }
})
test('недоступная IndexedDB не маскируется пустым профилем', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(window, 'indexedDB', { value: undefined }))
  await page.goto('./')
  await expect(title(page, 'Не удалось открыть кабинет')).toBeVisible()
  await expect(button(page, 'Начать курс')).toHaveCount(0)
})
