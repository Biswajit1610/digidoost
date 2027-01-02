import { describe, expect, it, vi } from 'vitest';

vi.mock('@capacitor/core', () => ({
  Capacitor: {
    isNativePlatform: () => true,
  },
}));

import { getApiBaseUrl, getApiOrigin } from '../../src/services/api';

describe('native API base URL resolution (OTA safety)', () => {
  it('resolves relative /api/v1 to https://digidoost.com/api/v1 on Capacitor Android/iOS', () => {
    expect(getApiBaseUrl()).toBe('https://digidoost.com/api/v1');
    expect(getApiOrigin()).toBe('https://digidoost.com');
  });
});
