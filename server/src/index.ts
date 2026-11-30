/** Entry point: resolve engines (≤ 5 s), then listen. */
import { app } from './app.js';
import { VERSION, config, configSummary, configWarnings, engines } from './config.js';
import { resolveEngines } from './engines/resolver.js';
import { captureError, initErrorTracking } from './error-tracking.js';
import { log } from './log.js';
import { localModelStatus, warmUp } from './stt/local-whisper.js';
import { warmUpPiper } from './tts/piper.js';

await initErrorTracking();
process.on('unhandledRejection', (reason) => {
  log.error('unhandled_rejection', { reason: reason instanceof Error ? reason.message : String(reason) });
  captureError(reason);
});
log.info('config', configSummary());
for (const w of configWarnings) log.warn('config_invalid', { detail: w });
// Resolve every stage before taking traffic (≤ 5 s; never fails startup).
await resolveEngines();
app.listen(config.port, () => {
  log.info('server_listening', { port: config.port, version: VERSION, engines, localStt: localModelStatus() });
  warmUp();
  warmUpPiper();
});
