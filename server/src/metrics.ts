/**
 * Minimal Prometheus metrics (text exposition format 0.0.4), no dependency.
 * Counters and histograms keyed by label set; rendered by GET /api/metrics.
 * https://prometheus.io/docs/instrumenting/exposition_formats/
 */
type Labels = Record<string, string>;

const key = (labels: Labels) =>
  Object.keys(labels)
    .sort()
    .map((k) => `${k}="${String(labels[k]).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n')}"`)
    .join(',');

class Counter {
  private values = new Map<string, number>();
  constructor(
    readonly name: string,
    readonly help: string,
  ) {}
  inc(labels: Labels = {}, by = 1): void {
    const k = key(labels);
    this.values.set(k, (this.values.get(k) ?? 0) + by);
  }
  get(labels: Labels = {}): number {
    return this.values.get(key(labels)) ?? 0;
  }
  render(): string {
    const lines = [`# HELP ${this.name} ${this.help}`, `# TYPE ${this.name} counter`];
    for (const [k, v] of this.values) lines.push(`${this.name}${k ? `{${k}}` : ''} ${v}`);
    return lines.join('\n');
  }
  reset(): void {
    this.values.clear();
  }
}

/** Latency buckets in seconds: 10 ms … 60 s (local Whisper on CPU can take several seconds). */
const BUCKETS = [0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30, 60];

class Histogram {
  private series = new Map<string, { counts: number[]; sum: number; count: number }>();
  constructor(
    readonly name: string,
    readonly help: string,
    readonly buckets = BUCKETS,
  ) {}
  observe(labels: Labels, seconds: number): void {
    const k = key(labels);
    const s = this.series.get(k) ?? { counts: this.buckets.map(() => 0), sum: 0, count: 0 };
    this.buckets.forEach((b, i) => {
      if (seconds <= b) s.counts[i]++;
    });
    s.sum += seconds;
    s.count++;
    this.series.set(k, s);
  }
  render(): string {
    const lines = [`# HELP ${this.name} ${this.help}`, `# TYPE ${this.name} histogram`];
    for (const [k, s] of this.series) {
      const pre = k ? `${k},` : '';
      this.buckets.forEach((b, i) => lines.push(`${this.name}_bucket{${pre}le="${b}"} ${s.counts[i]}`));
      lines.push(`${this.name}_bucket{${pre}le="+Inf"} ${s.count}`);
      lines.push(`${this.name}_sum${k ? `{${k}}` : ''} ${Number(s.sum.toFixed(6))}`);
      lines.push(`${this.name}_count${k ? `{${k}}` : ''} ${s.count}`);
    }
    return lines.join('\n');
  }
  reset(): void {
    this.series.clear();
  }
}

export const metrics = {
  requests: new Counter('vispr_http_requests_total', 'HTTP requests by method, route and status code.'),
  requestSeconds: new Histogram('vispr_http_request_duration_seconds', 'HTTP request latency by route.'),
  stageSeconds: new Histogram('vispr_stage_duration_seconds', 'Per-stage latency of an utterance (stt, lang_detect, decode, tts).'),
  fallbacks: new Counter('vispr_engine_fallbacks_total', 'Requests where a cloud engine failed and the local engine answered.'),
  errors: new Counter('vispr_errors_total', 'Errors by kind.'),
};

/** Seconds since a Date.now() start, for histograms. */
export const since = (startedMs: number) => (Date.now() - startedMs) / 1000;

export function renderMetrics(): string {
  return `${Object.values(metrics)
    .map((m) => m.render())
    .join('\n\n')}\n`;
}

export function resetMetrics(): void {
  Object.values(metrics).forEach((m) => m.reset());
}
