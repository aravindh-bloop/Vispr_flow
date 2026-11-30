/** The Express app (routes, security, static client). index.ts resolves engines and starts it. */
import express, { type NextFunction, type Request, type Response } from 'express';
import { requestId } from './http/context.js';
import { securityHeaders } from './http/security.js';
import { HttpError } from './http/upload.js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { VERSION, config, engines, llmModel } from './config.js';
import { engineStatus } from './engines/status.js';
import { db } from './db.js';
import { log } from './log.js';
import { transcribeRouter } from './routes/transcribe.js';
import { understandRouter } from './routes/understand.js';
import { profileRouter } from './routes/profile.js';
import { ttsRouter } from './routes/tts.js';
import { alertRouter } from './routes/alert.js';
import { conversationRouter } from './routes/conversation.js';
import { careRouter } from './routes/care.js';
import { localModelStatus } from './stt/local-whisper.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const clientDist = process.env.CLIENT_DIST ?? path.resolve(here, '../../client/dist');

export const app = express();
app.disable('x-powered-by');
if (config.trustProxy) app.set('trust proxy', /^\d+$/.test(config.trustProxy) ? Number(config.trustProxy) : config.trustProxy);
app.use(requestId);
app.use(securityHeaders);
// JSON bodies: 100 KB by default; a backup restore may be larger.
const jsonSmall = express.json({ limit: config.maxJsonBytes });
const jsonBackup = express.json({ limit: config.maxBackupBytes });
app.use((req, res, next) => (req.path === '/api/profile/import' ? jsonBackup : jsonSmall)(req, res, next));

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    version: VERSION,
    engines,
    models: {
      stt: engines.stt === 'wispr' ? 'wispr-flow' : config.whisperModel,
      decoder: engines.decoder === 'hybrid' ? `${config.llmProvider}:${llmModel()} + phonetic` : 'phonetic',
      tts: engines.tts === 'sarvam' ? `sarvam:${config.sarvamTtsModel}` : engines.tts === 'piper' ? `piper:${Object.values(config.piperVoices).join(',')}` : 'browser',
    },
    alerts: engineStatus().stages.alerts.engine,
    stages: engineStatus().stages,
    defaultCountryCode: config.defaultCountryCode,
    localStt: localModelStatus(),
    db: db.open ? 'ready' : 'closed',
  });
});

/** Readiness: engines resolved and the local speech model loaded (503 while it is still loading). */
app.get('/api/ready', (_req, res) => {
  const status = engineStatus();
  const stt = localModelStatus();
  const ready = Boolean(status.resolvedAt) && db.open && (engines.stt === 'wispr' || stt === 'ready');
  res.status(ready ? 200 : 503).json({ ok: ready, engines: status.stages, resolvedAt: status.resolvedAt, localStt: stt, db: db.open ? 'ready' : 'closed' });
});

app.use('/api', transcribeRouter);
app.use('/api', understandRouter);
app.use('/api', profileRouter);
app.use('/api', ttsRouter);
app.use('/api', alertRouter);
app.use('/api', conversationRouter);
app.use('/api', careRouter);

app.use('/api', (_req, res) => {
  res.status(404).json({ ok: false, error: 'not_found' });
});

if (fs.existsSync(clientDist)) {
  app.use(
    express.static(clientDist, {
      index: false,
      maxAge: '1h',
      // The service worker must always be revalidated so app updates reach phones.
      setHeaders: (res, file) => {
        if (file.endsWith('sw.js') || file.endsWith('index.html')) res.setHeader('Cache-Control', 'no-cache');
      },
    }),
  );
  app.get('*', (_req, res) => res.sendFile(path.join(clientDist, 'index.html'), { headers: { 'Cache-Control': 'no-cache' } }));
} else {
  log.warn('client_dist_missing', { clientDist });
  app.get('/', (_req, res) =>
    res.type('text').send('Vispr Flow server is running. Build the client (npm run build) to see the app.'),
  );
}

/**
 * Central error handler: a clear JSON error for client mistakes, a generic one (with the request ID to quote)
 * for server faults. Stack traces go to the log only, never to the client.
 */
app.use((err: Error & { code?: string; type?: string; status?: number }, req: Request, res: Response, next: NextFunction) => {
  if (res.headersSent) return next(err);
  const requestId = res.locals.requestId as string | undefined;
  const send = (status: number, error: string, detail?: string) => res.status(status).json({ ok: false, error, ...(detail ? { detail } : {}), requestId });
  if (err instanceof HttpError) return send(err.status, err.code, err.message);
  if (err.code === 'LIMIT_FILE_SIZE') return send(413, 'audio_too_large', `audio must be at most ${Math.round(config.maxAudioBytes / 1048576)} MB`);
  if (err.code?.startsWith('LIMIT_')) return send(400, 'bad_upload', err.message);
  if (err.type === 'entity.too.large') return send(413, 'payload_too_large', 'request body is too large');
  if (err.type === 'entity.parse.failed') return send(400, 'bad_json', 'request body is not valid JSON');
  log.error('unhandled', { path: req.path, method: req.method, message: err.message, stack: err.stack });
  send(500, 'internal_error', 'Something went wrong on the server. Quote the request ID if you report it.');
});
