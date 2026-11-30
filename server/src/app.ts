/** The Express app (routes, security, static client). index.ts resolves engines and starts it. */
import express, { type NextFunction, type Request, type Response } from 'express';
import { requestId } from './http/context.js';
import { securityHeaders } from './http/security.js';
import { HttpError } from './http/upload.js';
import { captureError } from './error-tracking.js';
import { metrics, renderMetrics, since } from './metrics.js';
import fs from 'node:fs';
import path from 'node:path';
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

const clientDist = config.clientDist;

export const app = express();
app.disable('x-powered-by');
if (config.trustProxy) app.set('trust proxy', /^\d+$/.test(config.trustProxy) ? Number(config.trustProxy) : config.trustProxy);
app.use(requestId);
app.use(securityHeaders);

// Access log + request metrics. The route label is the matched pattern (/api/phrases/:id), never the raw URL.
app.use((req, res, next) => {
  const started = Date.now();
  res.on('finish', () => {
    // req.path is rewritten inside mounted routers; originalUrl is what the client asked for.
    if (!req.originalUrl.startsWith('/api/')) return;
    const route = req.route ? `${req.baseUrl}${String(req.route.path)}` : 'unmatched';
    metrics.requests.inc({ method: req.method, route, status: String(res.statusCode) });
    metrics.requestSeconds.observe({ method: req.method, route }, since(started));
    const quiet = route === '/api/health' || route === '/api/ready' || route === '/api/metrics';
    log[quiet ? 'debug' : 'info']('http', { method: req.method, route, status: res.statusCode, ms: Date.now() - started });
  });
  next();
});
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
      tts:
        engines.tts === 'sarvam'
          ? `sarvam:${config.sarvamTtsModel}`
          : engines.tts === 'piper'
            ? `piper:${Object.values(config.piperVoices).join(',')}`
            : 'browser',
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
  res
    .status(ready ? 200 : 503)
    .json({ ok: ready, engines: status.stages, resolvedAt: status.resolvedAt, localStt: stt, db: db.open ? 'ready' : 'closed' });
});

/** Prometheus metrics: request counts and latency, per-stage latency, engine fallbacks, errors. */
app.get('/api/metrics', (_req, res) => {
  res.type('text/plain; version=0.0.4').send(renderMetrics());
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
  app.get('/', (_req, res) => res.type('text').send('Vispr Flow server is running. Build the client (npm run build) to see the app.'));
}

/**
 * Central error handler: a clear JSON error for client mistakes, a generic one (with the request ID to quote)
 * for server faults. Stack traces go to the log only, never to the client.
 */
app.use((err: Error & { code?: string; type?: string; status?: number }, req: Request, res: Response, next: NextFunction) => {
  if (res.headersSent) return next(err);
  const requestId = res.locals.requestId as string | undefined;
  const send = (status: number, error: string, detail?: string) => {
    metrics.errors.inc({ kind: error });
    return res.status(status).json({ ok: false, error, ...(detail ? { detail } : {}), requestId });
  };
  if (err instanceof HttpError) return send(err.status, err.code, err.message);
  if (err.code === 'LIMIT_FILE_SIZE')
    return send(413, 'audio_too_large', `audio must be at most ${Math.round(config.maxAudioBytes / 1048576)} MB`);
  if (err.code?.startsWith('LIMIT_')) return send(400, 'bad_upload', err.message);
  if (err.type === 'entity.too.large') return send(413, 'payload_too_large', 'request body is too large');
  if (err.type === 'entity.parse.failed') return send(400, 'bad_json', 'request body is not valid JSON');
  log.error('unhandled', { path: req.path, method: req.method, message: err.message, stack: err.stack });
  captureError(err, { route: req.path, requestId: requestId ?? '' });
  send(500, 'internal_error', 'Something went wrong on the server. Quote the request ID if you report it.');
});
