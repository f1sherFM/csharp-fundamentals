import { z } from './zod'
import { byId, CATALOG, COURSE, POLICY, SCHEMA } from './catalog'
import { isTimezone, monday } from './calendar'

export const nonempty = z
  .string()
  .trim()
  .min(1, 'Заполните поле')
  .max(8000)
  .refine(
    (text) => text.length === 0 || /[^\s\p{Cf}]/u.test(text),
    'Поле не может состоять из пробелов или скрытых символов',
  )
export const uuid = z.uuid().toLowerCase()
export const utc = z.iso
  .datetime()
  .refine(
    (value) => /^\d{4}-.*:\d\d:\d\d(\.\d{1,3})?Z$/.test(value) && Number.isFinite(Date.parse(value)),
    'Укажите дату и время UTC с секундами и Z',
  )
export const itemId = z.string().refine((id) => byId.has(id), 'Неизвестный ID учебной единицы')
export const settingsSchema = z.strictObject({
  startDate: z.iso
    .date()
    .refine(monday, 'Дата старта должна приходиться на понедельник')
    .refine((v) => v >= '0001-01-01' && v <= '9998-12-31', 'Некорректный год'),
  timezone: z.string().max(100).refine(isTimezone, 'Выберите часовой пояс IANA'),
})
export const versions = {
  courseId: z.literal(COURSE),
  curriculumVersion: z.literal(CATALOG),
  schemaVersion: z.literal(SCHEMA),
}
export const assistanceSchema = z.enum([
  'independent',
  'conceptual',
  'substantial',
  'full_solution',
  'confirmed_copy',
])
export const verificationSchema = z.enum(['static_review', 'executed', 'self_report', 'not_verified'])
export const outcomeSchema = z.enum(['passed', 'revision_required'])
export const points = z.int().min(0).max(100)
export const rubricSchema = z.strictObject({
  correctness: points,
  edgeCases: points,
  readability: points,
  understanding: points,
})
const identity = { itemId, attemptId: uuid, submittedAt: utc, substantive: z.boolean() }
const variant = {
  variantId: nonempty.max(120),
  assistance: assistanceSchema,
  replacesAttemptId: uuid.optional(),
}
export const submitSchema = z.strictObject({
  op: z.literal('submit_attempt'),
  ...identity,
  feedback: z.string().max(8000).optional(),
  ...variant,
  variantId: variant.variantId.optional(),
  assistance: assistanceSchema.optional(),
})
const reviewFields = {
  op: z.literal('review_attempt'),
  ...identity,
  reviewedAt: utc,
  feedback: nonempty,
  verification: verificationSchema,
  executionEvidence: nonempty.optional(),
  outcome: outcomeSchema,
}
const lessonReview = z.strictObject({ ...reviewFields, score: z.null() })
const gradedReview = z.strictObject({
  ...reviewFields,
  ...variant,
  score: points,
  rawScore: points,
  rubric: rubricSchema,
  assistanceEvidence: nonempty,
  defense: z.strictObject({ outcome: z.enum(['demonstrated', 'not_demonstrated']), evidence: nonempty }),
})
const reviewSchema = z.union([lessonReview, gradedReview])
const correctionSchema = z.strictObject({
  op: z.literal('correct_integrity'),
  itemId,
  attemptId: uuid,
  correctedAssistance: assistanceSchema,
  reason: nonempty,
  evidence: nonempty,
})
const transferSchema = z.strictObject({
  op: z.literal('set_deadline'),
  itemId,
  dueAt: utc,
  reason: nonempty,
})
const startSchema = z.strictObject({ op: z.literal('start_item'), itemId })
export const notesFields = {
  weakTopics: z.array(nonempty.max(300)).max(100),
  nextAction: itemId.nullable(),
}
const notesSchema = z.strictObject({ op: z.literal('set_learning_notes'), ...notesFields })
const operationSchema = z.union([
  startSchema,
  submitSchema,
  reviewSchema,
  correctionSchema,
  transferSchema,
  notesSchema,
])
export const patchSchema = z.strictObject({
  kind: z.literal('teacher-patch'),
  ...versions,
  policyVersion: z.literal(POLICY).optional(),
  stateId: uuid,
  baseRevision: z.int().nonnegative(),
  patchId: uuid,
  operations: z.array(operationSchema).min(1).max(500),
})
const configureSchema = z.strictObject({ op: z.literal('configure_course'), ...settingsSchema.shape })
export const manualSchema = z.strictObject({
  reason: nonempty,
  operations: z
    .array(z.union([operationSchema, configureSchema]))
    .min(1)
    .max(500),
})
export const auditSchema = z.strictObject({
  at: utc,
  revision: z.int().positive(),
  policyVersion: z.enum(['1.1', '1.2']),
  source: z.enum(['manual', 'teacher-patch']),
  patchId: uuid.nullable(),
  ...manualSchema.shape,
  corrections: z.array(
    z.strictObject({ attemptId: uuid, from: assistanceSchema, to: assistanceSchema }),
  ),
})

export type Assistance = z.infer<typeof assistanceSchema>
export type Verification = z.infer<typeof verificationSchema>
export type Rubric = z.infer<typeof rubricSchema>
export type Submit = z.infer<typeof submitSchema>
export type GradedReview = z.infer<typeof gradedReview>
export type Review = z.infer<typeof reviewSchema>
export type Correction = z.infer<typeof correctionSchema>
export type Operation = z.infer<typeof operationSchema>
export type LocalOperation = Operation | z.infer<typeof configureSchema>
export type Patch = z.infer<typeof patchSchema>
export type Audit = z.infer<typeof auditSchema>
export type Policy = Audit['policyVersion']
export type Status = 'not_started' | 'in_progress' | 'submitted' | 'passed' | 'revision_required'

// Version 1 had no proof of assistance or defence. Never fabricate it during migration.
export const legacyAttemptSchema = z.strictObject({
  attemptId: uuid,
  submittedAt: utc,
  reviewedAt: utc.nullable(),
  score: points.nullable(),
  outcome: z.enum(['passed', 'revision_required', 'submitted']),
  substantive: z.boolean(),
  feedback: z.string().max(8000),
  verification: verificationSchema,
  executionEvidence: nonempty.optional(),
})
export const transferRecord = z.strictObject({ at: utc, from: utc, dueAt: utc, reason: nonempty })
export const legacySchema = z.strictObject({
  ...versions,
  schemaVersion: z.literal(1),
  policyVersion: z.literal('1.0').optional(),
  stateId: uuid,
  revision: z.int().nonnegative(),
  updatedAt: utc,
  ...settingsSchema.shape,
  items: z.record(
    itemId,
    z.strictObject({
      status: z.enum(['not_started', 'in_progress', 'submitted', 'passed', 'revision_required']),
      attempts: z.array(legacyAttemptSchema),
      originalDueAt: utc.optional(),
      effectiveDueAt: utc.optional(),
      transfers: z.array(transferRecord).default([]),
    }),
  ),
  auditLog: z
    .array(z.strictObject({ at: utc, source: nonempty, change: nonempty, reason: nonempty }))
    .default([]),
  appliedPatchIds: z.array(uuid).default([]),
  weakTopics: notesFields.weakTopics.default([]),
  nextAction: itemId.nullable().default(null),
})
export type Legacy = z.infer<typeof legacySchema>
export type LegacyAttempt = z.infer<typeof legacyAttemptSchema> & {
  op: 'legacy_attempt'
  policyVersion: 'legacy'
}
export type Attempt =
  | LegacyAttempt
  | (Submit & { reviewedAt: null; score: null; outcome: 'submitted'; verification: 'not_verified' })
  | (Review & { policyVersion: Policy })
export interface Item {
  status: Status
  originalDueAt: string
  effectiveDueAt: string
  transfers: z.infer<typeof transferRecord>[]
  attempts: Attempt[]
  corrections: (Correction & { withdrawn?: string[] })[]
}
export const originSchema = z.strictObject({
  ...settingsSchema.shape,
  createdAt: utc,
  legacy: legacySchema.optional(),
})
export interface CourseState extends z.infer<typeof settingsSchema> {
  origin: z.infer<typeof originSchema>
  courseId: typeof COURSE
  curriculumVersion: typeof CATALOG
  schemaVersion: typeof SCHEMA
  policyVersion: typeof POLICY
  stateId: string
  revision: number
  updatedAt: string
  items: Record<string, Item>
  auditLog: Audit[]
  appliedPatchIds: string[]
  weakTopics: string[]
  nextAction: string | null
}
