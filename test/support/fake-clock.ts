/**
 * Fake clock + sleep for createServer({ clock, sleep }). `sleep(ms)` never waits for
 * real: it records the call, advances the clock by `ms` and resolves on the next
 * microtask. `advance(ms)` moves time forward explicitly (e.g. past a cache TTL).
 */
export class FakeClock {
  private current: number;
  /** Every sleep requested by the server, in ms, in call order. */
  readonly sleeps: number[] = [];

  constructor(start = Date.UTC(2026, 10, 20, 12, 0, 0)) {
    this.current = start;
  }

  now = (): number => this.current;

  advance(ms: number): void {
    this.current += ms;
  }

  sleep = async (ms: number): Promise<void> => {
    this.sleeps.push(ms);
    this.current += Math.max(0, ms);
    await Promise.resolve();
  };
}
