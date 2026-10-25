/**
 * The sync API's wire format as zod schemas (plan X3: "API contract tests generated from the zod
 * schemas"). `contract/*.schema.json` is generated from these (`npm run contract`) and the Python
 * API's tests validate real requests and responses against those files, so both sides agree.
 */
import { z } from 'zod';
import { LessonSchema } from '@keysutra/timeline-schema';
import { KINDS } from './protocol';

const KindSchema = z.enum(KINDS as [string, ...string[]]);
const FieldValueSchema = z.object({ v: z.unknown(), hlc: z.string().regex(/^\d{15}-\d{5}-[\w.-]+$/) });

export const OpSchema = z.object({
  opId: z.string().min(1).max(120),
  kind: KindSchema,
  id: z.string().min(1).max(200),
  baseRev: z.number().int().nonnegative().optional(),
  baseOp: z.string().max(120).optional(),
  data: z.unknown().optional(),
  deleted: z.boolean().optional(),
  fields: z.record(z.string(), FieldValueSchema).optional(),
});

export const PushRequestSchema = z.object({ ops: z.array(OpSchema).max(500) });

export const ServerDocSchema = z.object({
  kind: KindSchema,
  id: z.string(),
  rev: z.number().int().nonnegative(),
  seq: z.number().int().nonnegative(),
  data: z.unknown().optional(),
  deleted: z.boolean().optional(),
  fields: z.record(z.string(), FieldValueSchema).optional(),
  lastOp: z.string().optional(),
});

export const OpResultSchema = z.discriminatedUnion('status', [
  z.object({ opId: z.string(), status: z.literal('accepted'), rev: z.number().int() }),
  z.object({ opId: z.string(), status: z.literal('duplicate'), rev: z.number().int() }),
  z.object({ opId: z.string(), status: z.literal('conflict'), server: ServerDocSchema }),
]);

export const PushResponseSchema = z.object({ results: z.array(OpResultSchema) });
export const PullResponseSchema = z.object({ changes: z.array(ServerDocSchema), cursor: z.number().int().nonnegative(), more: z.boolean() });

/** the schemas written to contract/ */
export const CONTRACT = {
  'push-request': PushRequestSchema,
  'push-response': PushResponseSchema,
  'pull-response': PullResponseSchema,
  /** a synced lesson document's data (C6.1 lesson package) */
  lesson: LessonSchema,
} as const;

export function contractJson(): Record<string, unknown> {
  return Object.fromEntries(Object.entries(CONTRACT).map(([k, s]) => [k, z.toJSONSchema(s, { target: 'draft-2020-12', unrepresentable: 'any' })]));
}
