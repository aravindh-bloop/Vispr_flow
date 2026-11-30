/** Entry point: resolve engines (≤ 5 s), then listen. */
import { app } from './app.js';
import { VERSION, config, engines } from './config.js';
import { resolveEngines } from './engines/resolver.js';
import { log } from './log.js';
import { localModelStatus, warmUp } from './stt/local-whisper.js';
import { warmUpPiper } from './tts/piper.js';

// Resolve every stage before taking traffic (≤ 5 s; never fails startup).
await resolveEngines();
app.listen(config.port, () => {
  log.info('server_listening', { port: config.port, version: VERSION, engines, localStt: localModelStatus() });
  warmUp();
  warmUpPiper();
});
