/**
 * Small load test (no dependencies): N concurrent clients for D seconds per scenario, then p50/p95/p99 latency
 * and throughput. Creates a throwaway speaker and deletes it afterwards.
 *
 *   npx tsx server/scripts/load-test.ts --url http://localhost:3000 --duration 20 --concurrency 8
 *
 * The app rate-limits speech endpoints to 60/min per IP: run the target with e.g.
 * RATE_LIMIT_SPEECH_PER_MIN=100000 when load testing, or most requests will (correctly) get 429.
 */
const arg = (name: string, fallback: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? (process.argv[i + 1] ?? fallback) : fallback;
};
const BASE = arg('url', 'http://localhost:3000');
const DURATION_S = Number(arg('duration', '20'));
const CONCURRENCY = Number(arg('concurrency', '8'));
const headers = { 'content-type': 'application/json', origin: BASE };

type Result = { name: string; ok: number; failed: number; statuses: Record<string, number>; latencies: number[]; seconds: number };

async function run(name: string, request: (i: number) => Promise<Response>): Promise<Result> {
  const latencies: number[] = [];
  const statuses: Record<string, number> = {};
  let ok = 0;
  let failed = 0;
  let n = 0;
  const end = Date.now() + DURATION_S * 1000;
  const started = Date.now();
  const worker = async () => {
    while (Date.now() < end) {
      const i = n++;
      const t0 = performance.now();
      try {
        const res = await request(i);
        await res.arrayBuffer();
        latencies.push(performance.now() - t0);
        statuses[res.status] = (statuses[res.status] ?? 0) + 1;
        if (res.ok) ok++;
        else failed++;
      } catch {
        failed++;
        statuses.network = (statuses.network ?? 0) + 1;
      }
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  return { name, ok, failed, statuses, latencies, seconds: (Date.now() - started) / 1000 };
}

const pct = (sorted: number[], p: number) =>
  sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))] : NaN;

function row(r: Result): string {
  const s = [...r.latencies].sort((a, b) => a - b);
  const f = (x: number) => (Number.isFinite(x) ? x.toFixed(1) : '–');
  return `| ${r.name} | ${r.ok + r.failed} | ${(r.ok / r.seconds).toFixed(1)} | ${f(pct(s, 50))} | ${f(pct(s, 95))} | ${f(pct(s, 99))} | ${r.failed} |`;
}

async function main() {
  const created = await fetch(`${BASE}/api/profile`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ name: 'Load Test', languages: ['ta', 'en'], family: [], routine: [] }),
  });
  if (!created.ok) throw new Error(`could not create the test speaker: HTTP ${created.status}`);
  const profileId = ((await created.json()) as { profile: { id: number } }).profile.id;
  const utterances = [
    'sleep me',
    'thanni venum please',
    'I want water',
    'coffee me',
    'நான் தூங்கு இப்போ',
    'tv on',
    'call doctor',
    'I am going to the market',
  ];
  const form = (text: string) => {
    const f = new FormData();
    f.append('text', text);
    f.append('profileId', String(profileId));
    f.append('spokenLang', 'en');
    f.append('replyLang', 'en');
    return f;
  };
  try {
    const results = [
      await run('POST /api/understand (text)', (i) =>
        fetch(`${BASE}/api/understand`, { method: 'POST', body: form(utterances[i % utterances.length]) }),
      ),
      await run('POST /api/tts (repeated phrase, cached)', () =>
        fetch(`${BASE}/api/tts`, { method: 'POST', headers, body: JSON.stringify({ text: 'I want water', lang: 'en' }) }),
      ),
      await run('POST /api/tts (new text each time, Piper)', (i) =>
        fetch(`${BASE}/api/tts`, { method: 'POST', headers, body: JSON.stringify({ text: `Reading number ${i} please`, lang: 'en' }) }),
      ),
    ];
    console.log(`\nLoad test: ${BASE}, ${CONCURRENCY} concurrent clients, ${DURATION_S} s per scenario\n`);
    console.log('| Scenario | Requests | Throughput (req/s) | p50 (ms) | p95 (ms) | p99 (ms) | Errors |');
    console.log('|---|---|---|---|---|---|---|');
    for (const r of results) console.log(row(r));
    for (const r of results) if (r.failed) console.log(`  ${r.name}: statuses ${JSON.stringify(r.statuses)}`);
  } finally {
    await fetch(`${BASE}/api/profile/${profileId}`, { method: 'DELETE', headers });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
