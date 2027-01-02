import { describe, expect, it } from 'vitest';
import { CircuitBreaker } from '../../src/utils/circuitBreaker';
import { getLatencyStats } from '../../src/middleware/metrics';

describe('CircuitBreaker', () => {
  it('opens after reaching failure threshold and transitions to HALF_OPEN after cooldown', () => {
    const breaker = new CircuitBreaker(2, 1000);
    expect(breaker.getState(0)).toBe('CLOSED');
    expect(breaker.canExecute(0)).toBe(true);

    breaker.recordFailure(10);
    expect(breaker.getState(10)).toBe('CLOSED');

    breaker.recordFailure(20);
    expect(breaker.getState(20)).toBe('OPEN');
    expect(breaker.canExecute(500)).toBe(false);

    expect(breaker.getState(1025)).toBe('HALF_OPEN');
    expect(breaker.canExecute(1025)).toBe(true);

    breaker.recordSuccess();
    expect(breaker.getState(1030)).toBe('CLOSED');
  });
});

describe('getLatencyStats', () => {
  it('returns structured latency percentile fields safely', () => {
    const stats = getLatencyStats();
    expect(typeof stats.p50Ms).toBe('number');
    expect(typeof stats.p95Ms).toBe('number');
    expect(typeof stats.p99Ms).toBe('number');
    expect(typeof stats.totalRequests).toBe('number');
  });
});
