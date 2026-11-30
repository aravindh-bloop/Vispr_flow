import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { VERSION, config, engines, llmModel } from './config.js';
import { resolveEngines } from './engines/resolver.js';
import { engineStatus } from './engines/status.js';
import { db } from './db.js';
import { log } from './log.js';
import { transcribeRouter } from './routes/transcribe.js';
import { understandRouter } from './routes/understand.js';
import { profileRouter } from './routes/profile.js';
import { ttsRouter } from './routes/tts.js';
import { warmUpPiper } from './tts/piper.js';
import { alertRouter } from './routes/alert.js';
import { conversationRouter } from './routes/conversation.js';
import { careRouter } from './routes/care.js';
import { localModelStatus, warmUp } from './stt/local-whisper.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const clientDist = process.env.CLIENT_DIST ?? path.resolve(here, '../../client/dist');

const app = express();
app.use(express.json({ limit: '1mb' }));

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

app.use((err: Error & { code?: string }, _req: Request, res: Response, _next: NextFunction) => {
  if (err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ ok: false, error: 'audio_too_large' });
  log.error('unhandled', { message: err.message });
  res.status(500).json({ ok: false, error: 'internal_error' });
});

// Resolve every stage before taking traffic (≤ 5 s; never fails startup).
await resolveEngines();
app.listen(config.port, () => {
  log.info('server_listening', { port: config.port, version: VERSION, engines, localStt: localModelStatus() });
  warmUp();
  warmUpPiper();
});
