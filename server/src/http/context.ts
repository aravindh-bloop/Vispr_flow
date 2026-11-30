/** Per-request context (request ID) carried through async calls, so every log line can include it. */
import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

type Ctx = { requestId: string };
const store = new AsyncLocalStorage<Ctx>();

export function currentRequestId(): string | undefined {
  return store.getStore()?.requestId;
}

/** Accepts a sane incoming X-Request-Id (e.g. from a proxy) or makes one; echoes it on every response. */
export function requestId(req: Request, res: Response, next: NextFunction): void {
  const incoming = req.get('x-request-id');
  const id = incoming && /^[\w.-]{1,64}$/.test(incoming) ? incoming : randomUUID();
  res.setHeader('X-Request-Id', id);
  res.locals.requestId = id;
  store.run({ requestId: id }, next);
}
