/** Configuration is documented and validated: every variable the code reads is in .env.example and the README. */
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

const root = path.resolve(__dirname, '../..');
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');

function varsReadByCode(): string[] {
  const names = new Set<string>();
  for (const m of read('server/src/config.ts').matchAll(/read\(\s*'([A-Z0-9_]+)'/g)) names.add(m[1]);
  for (const f of fs.readdirSync(path.join(root, 'server/scripts'))) {
    for (const m of read(`server/scripts/${f}`).matchAll(/process\.env\.([A-Z0-9_]+)/g)) names.add(m[1]);
  }
  return [...names].sort();
}

describe('configuration docs', () => {
  const vars = varsReadByCode();
  it('the code reads a known set of variables (sanity)', () => {
    expect(vars).toContain('WISPR_API_KEY');
    expect(vars).toContain('CLIENT_DIST');
    expect(vars.length).toBeGreaterThan(40);
  });
  it('no other source file reads process.env directly', () => {
    const files = fs.readdirSync(path.join(root, 'server/src'), { recursive: true }) as string[];
    const offenders = files.filter((f) => f.endsWith('.ts') && f !== 'config.ts' && /process\.env/.test(read(`server/src/${f}`)));
    expect(offenders).toEqual([]);
  });
  it.each(vars)('%s is in .env.example and the README configuration table', (name) => {
    expect(read('.env.example')).toMatch(new RegExp(`^${name}=`, 'm'));
    expect(read('README.md')).toContain(`\`${name}\``);
  });
});

describe('config validation', () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
    vi.resetModules();
  });
  it('invalid values are reported and replaced by defaults; placeholders are unset; nothing throws', async () => {
    Object.assign(process.env, {
      PORT: 'abc',
      WISPR_TIMEOUT_MS: '5',
      LLM_PROVIDER: 'claude',
      APP_TIMEZONE: 'Mars/Base',
      WISPR_API_URL: 'ftp://x',
      GEMINI_API_KEY: 'your_gemini_key',
      SARVAM_API_KEY: 'changeme',
      ADMIN_TOKEN: 'short',
      ENGINE_PING: 'maybe',
    });
    vi.resetModules();
    const { config, configWarnings, configSummary } = await import('../src/config');
    expect(config.port).toBe(3000);
    expect(config.wisprTimeoutMs).toBe(12_000);
    expect(config.llmProvider).toBe('none');
    expect(config.timezone).toBe('Asia/Kolkata');
    expect(config.wisprApiUrl).toMatch(/^https:/);
    expect(config.geminiApiKey).toBeUndefined();
    expect(config.sarvamApiKey).toBeUndefined();
    expect(config.adminToken).toBeUndefined();
    expect(config.enginePing).toBe(true);
    const named = configWarnings.map((w) => w.split('=')[0]).sort();
    expect(named).toEqual(['ADMIN_TOKEN', 'APP_TIMEZONE', 'ENGINE_PING', 'LLM_PROVIDER', 'PORT', 'WISPR_API_URL', 'WISPR_TIMEOUT_MS']);
    // The startup summary never contains secret values.
    process.env.OPENAI_API_KEY = 'super-secret-openai-value';
    vi.resetModules();
    const again = await import('../src/config');
    expect(JSON.stringify(again.configSummary())).not.toContain('super-secret-openai');
    expect(again.configSummary()).toMatchObject({ keys: { OPENAI_API_KEY: 'set' } });
    expect(configSummary).toBeTypeOf('function');
  });
});
