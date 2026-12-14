import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import {
  readFileSync,
  readdirSync,
  existsSync,
  mkdtempSync,
  writeFileSync,
  mkdirSync,
  rmSync,
  copyFileSync,
} from 'node:fs'
import { dirname, resolve, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import data from '../content/curriculum.json' with { type: 'json' }
import { CATALOG, COURSE, POLICY, SCHEMA, defaultStart, units } from '../src/domain/catalog'
import { deadline, localDate, weekStart } from '../src/domain/calendar'
import { profile } from './fixtures'

const read = (file: string) => readFileSync(file, 'utf8')

describe('Целостность материалов курса', () => {
  it('проверяет комплект документов и их относительные Markdown-ссылки', () => {
    const required = [
      'AGENTS',
      'README',
      'MASTER_SPECIFICATION',
      'IMPLEMENTATION_PROMPT',
      'INTEGRITY_UPDATE_PROMPT',
      'SPECIFICATION_PACKAGE',
      ...[
        'SYLLABUS',
        'COURSE_RULES',
        'ASSESSMENT',
        'ACADEMIC_INTEGRITY',
        'SCHEDULE',
        'PROGRESS',
        'AI_PROTOCOL',
        'CHAT_WORKFLOW',
      ].map((name) => 'docs/' + name),
    ]
    for (const name of required) expect(read(name + '.md').trim().length, name).toBeGreaterThan(0)
    const files = ['.', 'docs'].flatMap((dir) =>
      readdirSync(dir)
        .filter((file) => file.endsWith('.md'))
        .map((file) => resolve(dir, file)),
    )
    for (const file of files) {
      for (const [, link] of read(file).matchAll(/\]\(([^)]+)\)/g)) {
        if (link.startsWith('#') || /^https?:/.test(link)) continue
        const destination = resolve(dirname(file), decodeURIComponent(link.split('#')[0]))
        expect(existsSync(destination), file + ' → ' + destination).toBe(true)
      }
    }
  })
  it('версии каталога и протокола согласованы со снимком и учебными документами', () => {
    expect(data).toMatchObject({ courseId: COURSE, curriculumVersion: CATALOG, schemaVersion: 1 })
    const state = profile()
    expect(state).toMatchObject({
      courseId: COURSE,
      curriculumVersion: CATALOG,
      schemaVersion: SCHEMA,
      policyVersion: POLICY,
    })
    const progress = read('docs/PROGRESS.md')
    for (const line of [
      'Course ID: ' + COURSE,
      'Curriculum version: ' + CATALOG,
      'Policy version: ' + POLICY,
      'Schema version: ' + SCHEMA,
    ])
      expect(progress).toContain(line)
    for (const file of [
      'MASTER_SPECIFICATION',
      'docs/ASSESSMENT',
      'docs/ACADEMIC_INTEGRITY',
      'docs/COURSE_RULES',
    ])
      expect(read(file + '.md').split('\n')[0]).toContain('v' + POLICY)
    expect(read('docs/AI_PROTOCOL.md')).toContain('policyVersion ' + POLICY)
  })
  it('название каждого ID и структура недель совпадают с программой', () => {
    const syllabus = read('docs/SYLLABUS.md')
    expect(syllabus).toContain('Версия ' + CATALOG)
    for (const u of units)
      expect(syllabus).toContain(u.id + (u.kind === 'exam' ? ':** ' : ': ') + u.title)
    for (let i = 1; i <= 24; i++) {
      const week = units.filter((u) => u.week === i)
      const id = 'M0' + Math.ceil(i / 4)
      expect(week.every((u) => u.moduleId === id)).toBe(true)
      expect(
        ['lesson', 'practice', 'lab', 'exam'].map((kind) => week.filter((u) => u.kind === kind).length),
      ).toEqual([2, 6, 1, i % 4 === 0 ? 1 : 0])
    }
  })
  it('все 24 даты из SCHEDULE воспроизводятся в разных зонах IANA', () => {
    const schedule = read('docs/SCHEDULE.md')
    const format = (day: string) => day.split('-').reverse().join('.')
    for (const timezone of [
      'UTC',
      'Europe/Moscow',
      'Asia/Kathmandu',
      'America/New_York',
      'Pacific/Auckland',
    ]) {
      for (let week = 1; week <= 24; week++) {
        const monday = format(weekStart(defaultStart, week).toString())
        const sunday = format(
          localDate(deadline({ startDate: defaultStart, timezone }, week), timezone).toString(),
        )
        expect(schedule).toContain(
          '| M0' +
            Math.ceil(week / 4) +
            ' | ' +
            week +
            ' | ' +
            monday +
            ' – ' +
            sunday +
            ' | ' +
            sunday +
            ' |',
        )
      }
    }
  })
})

describe('Публикация', () => {
  it('сборка отказывает при попадании постороннего JSON в статические ресурсы', () => {
    const work = mkdtempSync(join(tmpdir(), 'course-publication-'))
    try {
      mkdirSync(join(work, 'scripts'))
      mkdirSync(join(work, 'dist'))
      copyFileSync('scripts/worker.js.txt', join(work, 'scripts', 'worker.js.txt'))
      writeFileSync(join(work, 'dist', 'course-backup-r7.json'), '{}')
      const run = spawnSync(process.execPath, [resolve('scripts/offline.mjs')], {
        cwd: work,
        encoding: 'utf8',
      })
      expect(run.status).toBe(1)
      expect(run.stderr).toContain('посторонний файл')
      expect(existsSync(join(work, 'dist', 'sw.js'))).toBe(false)
    } finally {
      rmSync(work, { force: true, recursive: true })
    }
  })
})
