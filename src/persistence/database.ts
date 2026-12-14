import Dexie, { type Table } from 'dexie'
import { lostRestrictions, previewRestore, serializeBackup, validateState } from '../application/backup'
import { confirmChange, type Change, type Confirmations } from '../application/changes'
import { createCourse } from '../domain/course'
import { requireThat } from '../domain/integrity'
import type { CourseState } from '../domain/contracts'
import type { Settings } from '../domain/calendar'

export interface Snapshot {
  token: string | null
  state: CourseState | null
  pendingMigration?: unknown
}
type Row = { id: 'current'; token: string; data: unknown }
type Archive = { id: string; at: string; data: unknown; reason: string }

class CourseDB extends Dexie {
  declare profiles: Table<Row, string>
  declare archives: Table<Archive, string>
  constructor(name: string) {
    super(name)
    this.version(1).stores({ profiles: 'id' })
    // Preserve old bytes. Semantic changes require an explicit, previewed restore.
    this.version(2)
      .stores({ archives: 'id,at' })
      .upgrade(async (tx) => {
        // v1 rows may predate the cross-tab token. Do not touch the actual profile.
        const table = tx.table<Partial<Row>, string>('profiles')
        await table.toCollection().modify((row) => {
          if (!row.token) row.token = crypto.randomUUID()
        })
      })
  }
}
export class Repository {
  private db: CourseDB
  constructor(name = 'csharp-fundamentals') {
    this.db = new CourseDB(name)
  }
  close() {
    this.db.close()
  }
  async raw() {
    return this.db.profiles.get('current')
  }
  async load(): Promise<Snapshot> {
    const row = await this.raw()
    if (!row) return { token: null, state: null }
    const parsed = previewRestore(row.data)
    return parsed.migration
      ? { token: row.token, state: null, pendingMigration: row.data }
      : { token: row.token, state: parsed.state }
  }
  async archives() {
    return this.db.archives.orderBy('at').reverse().toArray()
  }
  async create(settings: Settings): Promise<Snapshot> {
    return this.write(null, createCourse(settings))
  }
  async save(snapshot: Snapshot, change: Change, confirmed?: Confirmations): Promise<Snapshot> {
    requireThat(snapshot.state === change.before, 'Предпросмотр устарел. Повторите операцию.')
    if (change.duplicate) return snapshot
    const state = confirmChange(change, confirmed)
    return this.write(snapshot.token, state)
  }
  async restore(snapshot: Snapshot, input: unknown, confirmed: boolean): Promise<Snapshot> {
    requireThat(confirmed, 'Подтвердите восстановление после просмотра.')
    const { state, migration } = previewRestore(input)
    const ensureContinuity = (known: CourseState) => {
      const lost = lostRestrictions(known, state)
      requireThat(
        !lost.length,
        'Копия этого профиля теряет историю ограничений или вариантов (' +
          lost.join(', ') +
          '). Выберите копию с сохранённой историей. Классификацию можно исправить через апелляцию.',
      )
    }
    if (snapshot.state) ensureContinuity(snapshot.state)
    // After switching profiles the most recent local history is in the archive.
    if (snapshot.state?.stateId !== state.stateId) {
      for (const row of await this.archives()) {
        const data = row.data
        if (
          data &&
          typeof data === 'object' &&
          'state' in data &&
          data.state &&
          typeof data.state === 'object' &&
          'stateId' in data.state &&
          data.state.stateId === state.stateId
        ) {
          ensureContinuity(previewRestore(data).state)
        }
      }
    }
    // A migration of the open database already saves its original via stored.data.
    return this.write(snapshot.token, state, {
      source: input,
      migration: input === snapshot.pendingMigration ? null : migration,
    })
  }
  private async write(
    expected: string | null,
    state: CourseState,
    replacement?: { source: unknown; migration: string | null },
  ): Promise<Snapshot> {
    const data: unknown = JSON.parse(serializeBackup(state))
    const token = crypto.randomUUID()
    const verified = validateState(state)
    return this.db.transaction('rw', this.db.profiles, this.db.archives, async () => {
      const stored = await this.raw()
      // Token also changes on replacement, even for equal stateId + revision.
      requireThat(
        (stored?.token ?? null) === expected,
        'Данные изменились в другой вкладке. Обновите страницу и повторите действие.',
      )
      if (replacement) {
        const at = new Date().toISOString()
        if (stored)
          await this.db.archives.add({
            id: crypto.randomUUID(),
            at,
            data: stored.data,
            reason: 'Перед восстановлением',
          })
        if (replacement.migration)
          await this.db.archives.add({
            id: crypto.randomUUID(),
            at,
            data: replacement.source,
            reason: 'До миграции ' + replacement.migration,
          })
      }
      await this.db.profiles.put({ id: 'current', token, data })
      return { token, state: verified }
    })
  }
}
