import { expect, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import type { TeacherContext } from '../src/application/teacher'
import type { Operation, Patch } from '../src/domain/contracts'

export const fixed = '2026-12-16T10:00:00Z'
export const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
export const title = (page: Page, name: string) =>
  page.getByRole('heading', { name, exact: true, level: 1 })
export async function begin(page: Page, clock = fixed) {
  await page.clock.setFixedTime(new Date(clock))
  await page.goto('./')
  await expect(title(page, 'Настройка курса')).toBeVisible()
  await expect(page.getByLabel('Дата начала')).toHaveValue('2026-12-14')
  await page.getByLabel('Часовой пояс').selectOption('UTC')
  await button(page, 'Начать курс').click()
  await expect(title(page, 'Обзор')).toBeVisible()
}
export async function route(page: Page, path: string) {
  await page.goto('./#' + path)
  await expect(page.locator('main#content')).toBeVisible()
}
export async function contextFor(page: Page, id = 'M01-P01'): Promise<TeacherContext> {
  await route(page, 'exchange/' + id)
  const area = page.getByLabel('Содержимое контекста')
  await expect(area).toContainText(id)
  return JSON.parse(await area.inputValue())
}
export function patchFor(ctx: TeacherContext, ...operations: Operation[]): Patch {
  const { courseId, curriculumVersion, stateId, revision } = ctx
  return {
    kind: 'teacher-patch',
    courseId,
    curriculumVersion,
    schemaVersion: 2,
    policyVersion: '1.2',
    stateId,
    baseRevision: revision,
    patchId: crypto.randomUUID(),
    operations,
  }
}
export async function preview(page: Page, patch: unknown) {
  await route(page, 'exchange/import')
  await page.getByLabel('JSON отчёта').fill(JSON.stringify(patch))
  await button(page, 'Проверить отчёт').click()
}
export async function commit(page: Page) {
  await button(page, 'Подтвердить и применить').click()
  await expect(button(page, 'Подтвердить и применить')).toHaveCount(0)
}
export async function exportFile(page: Page, label: string) {
  const event = page.waitForEvent('download')
  await button(page, label).click()
  const download = await event
  const file = await download.path()
  return {
    name: download.suggestedFilename(),
    buffer: await readFile(file),
    mimeType: 'application/json',
  }
}
export async function noOverflow(page: Page) {
  await page.evaluate(() => document.fonts.ready)
  const overflow = await page.evaluate(() => {
    const elements = [
      document.documentElement,
      ...document.querySelectorAll(
        'dialog[open], main, .panel, .item-row, .setup-card, .dialog-content',
      ),
    ]
    return elements
      .filter((el) => el.clientWidth && el.scrollWidth > el.clientWidth + 1)
      .map((el) => [el.tagName, el.className, el.clientWidth, el.scrollWidth])
  })
  expect(overflow).toEqual([])
}
