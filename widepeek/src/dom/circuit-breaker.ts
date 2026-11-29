export interface CircuitBreakerOptions {
  maxTriggers: number;
  windowMs: number;
  cooldownMs: number;
  now?: () => number;
}

export class RouteCircuitBreaker {
  private readonly maxTriggers: number;
  private readonly windowMs: number;
  private readonly cooldownMs: number;
  private readonly now: () => number;
  private routeKey = '';
  private timestamps: number[] = [];
  private tripped = false;
  private trippedAt = 0;

  constructor(options: Partial<CircuitBreakerOptions> = {}) {
    this.maxTriggers = options.maxTriggers ?? 35;
    this.windowMs = options.windowMs ?? 3000;
    this.cooldownMs = options.cooldownMs ?? 15000;
    this.now = options.now ?? (() => Date.now());
  }

  setRoute(routeKey: string): void {
    if (routeKey !== this.routeKey) {
      this.routeKey = routeKey;
      this.reset();
    }
  }

  private maybeRecover(current: number): void {
    if (this.tripped && this.cooldownMs > 0 && current - this.trippedAt >= this.cooldownMs) {
      this.reset();
    }
  }

  isTripped(): boolean {
    this.maybeRecover(this.now());
    return this.tripped;
  }

  recordAndAllow(): boolean {
    const current = this.now();
    this.maybeRecover(current);
    if (this.tripped) {
      return false;
    }
    const cutoff = current - this.windowMs;
    this.timestamps = this.timestamps.filter((ts) => ts >= cutoff);
    this.timestamps.push(current);
    if (this.timestamps.length > this.maxTriggers) {
      this.tripped = true;
      this.trippedAt = current;
      return false;
    }
    return true;
  }

  reset(): void {
    this.timestamps = [];
    this.tripped = false;
    this.trippedAt = 0;
  }
}
