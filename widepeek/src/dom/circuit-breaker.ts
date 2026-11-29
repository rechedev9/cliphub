export interface CircuitBreakerOptions {
  maxTriggers: number;
  windowMs: number;
  now?: () => number;
}

export class RouteCircuitBreaker {
  private readonly maxTriggers: number;
  private readonly windowMs: number;
  private readonly now: () => number;
  private routeKey = '';
  private timestamps: number[] = [];
  private tripped = false;

  constructor(options: Partial<CircuitBreakerOptions> = {}) {
    this.maxTriggers = options.maxTriggers ?? 35;
    this.windowMs = options.windowMs ?? 3000;
    this.now = options.now ?? (() => Date.now());
  }

  setRoute(routeKey: string): void {
    if (routeKey !== this.routeKey) {
      this.routeKey = routeKey;
      this.timestamps = [];
      this.tripped = false;
    }
  }

  isTripped(): boolean {
    return this.tripped;
  }

  recordAndAllow(): boolean {
    if (this.tripped) {
      return false;
    }
    const current = this.now();
    const cutoff = current - this.windowMs;
    this.timestamps = this.timestamps.filter((ts) => ts >= cutoff);
    this.timestamps.push(current);
    if (this.timestamps.length > this.maxTriggers) {
      this.tripped = true;
      return false;
    }
    return true;
  }

  reset(): void {
    this.timestamps = [];
    this.tripped = false;
  }
}
