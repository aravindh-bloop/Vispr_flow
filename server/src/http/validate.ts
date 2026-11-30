/**
 * Request validation with zod. Every route parses its body / query / params through a schema; a failure is a
 * 400 with a clear JSON error: { ok: false, error: 'bad_request', detail, issues: [{ path, message }] }.
 */
import type { Request, Response } from 'express';
import { z } from 'zod';

export function parseOr400<S extends z.ZodType>(schema: S, data: unknown, res: Response): z.infer<S> | null {
  const r = schema.safeParse(data ?? {});
  if (r.success) return r.data;
  const issues = r.error.issues.map((i) => ({ path: i.path.join('.') || '(root)', message: i.message }));
  res.status(400).json({ ok: false, error: 'bad_request', detail: issues.map((i) => `${i.path}: ${i.message}`).join('; '), issues });
  return null;
}

export const body = <S extends z.ZodType>(schema: S, req: Request, res: Response) => parseOr400(schema, req.body, res);
export const query = <S extends z.ZodType>(schema: S, req: Request, res: Response) => parseOr400(schema, req.query, res);
export const params = <S extends z.ZodType>(schema: S, req: Request, res: Response) => parseOr400(schema, req.params, res);

// ---- shared field types ----

/** Empty string / null → undefined, so optional multipart fields can be sent blank. */
const blank = (v: unknown) => (v === '' || v === null ? undefined : v);

export const Id = z.coerce.number().int().positive();
export const OptId = z.preprocess(blank, Id.optional());
export const Lang = z.enum(['ta', 'hi', 'en']);
export const OptLang = z.preprocess(blank, Lang.optional());
export const ProfileLang = z.enum(['ta', 'hi', 'en', 'te', 'kn', 'ml']);
export const SessionId = z.string().trim().min(1).max(100);
export const OptSessionId = z.preprocess(blank, SessionId.optional());
export const HHMM = z.string().regex(/^\d{1,2}:\d{2}$/, 'expected HH:MM');
export const OptHHMM = z.preprocess(blank, HHMM.optional());
export const IsoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'expected YYYY-MM-DD');
export const IdParam = z.object({ id: Id });
export const text = (max: number) => z.string().trim().max(max);
