/**
 * Speaker backup: everything needed to move a speaker to another device — profile, phrases (all languages),
 * and every learned speech form. Learned bandit reliabilities are rebuilt from use and are not exported.
 */
import { z } from 'zod';

export const BACKUP_FORMAT = 'vispr-flow-backup';
export const BACKUP_VERSION = 1;

const variant = z.object({
  heardText: z.string().min(1).max(500),
  confirmedCount: z.number().int().min(0).max(100000),
  rejectedCount: z.number().int().min(0).max(100000).default(0),
  source: z.string().max(40).default('backup'),
});
const phrase = z.object({
  meaningEn: z.string().min(1).max(200),
  textNative: z.string().max(200).nullable(),
  lang: z.string().regex(/^[a-z]{2}$/),
  category: z.string().max(40).nullable().default('custom'),
  icon: z.string().max(16).nullable(),
  isEmergency: z.boolean().default(false),
  useCount: z.number().int().min(0).default(0),
  translations: z.object({ ta: z.string().max(200).optional(), hi: z.string().max(200).optional() }).default({}),
  variants: z.array(variant).max(5000).default([]),
});
export const backupSchema = z.object({
  format: z.literal(BACKUP_FORMAT),
  version: z.literal(BACKUP_VERSION),
  exportedAt: z.string(),
  profile: z.object({
    name: z.string().min(1).max(100),
    family: z.array(z.object({ name: z.string().max(100), relation: z.string().max(60) })).max(50),
    languages: z
      .array(z.string().regex(/^[a-z]{2}$/))
      .min(1)
      .max(6),
    replyLang: z.string().regex(/^[a-z]{2}$/),
    region: z.string().max(100).nullable().default(null),
    routine: z
      .array(
        z.object({
          type: z.enum(['meal', 'medicine']),
          time: z.string().regex(/^\d{2}:\d{2}$/),
          label: z.string().max(60).optional(),
          name: z.string().max(60).optional(),
        }),
      )
      .max(50),
    caregiverName: z.string().max(100).nullable().default(null),
    caregiverPhone: z.string().max(40).nullable().default(null),
  }),
  phrases: z.array(phrase).max(2000),
});
export type Backup = z.infer<typeof backupSchema>;

/** Validate an uploaded backup; returns a readable reason instead of throwing. */
export function parseBackup(input: unknown): { ok: true; backup: Backup } | { ok: false; error: string } {
  const r = backupSchema.safeParse(input);
  if (r.success) return { ok: true, backup: r.data };
  const first = r.error.issues[0];
  return { ok: false, error: `${first.path.join('.') || 'file'}: ${first.message}` };
}
