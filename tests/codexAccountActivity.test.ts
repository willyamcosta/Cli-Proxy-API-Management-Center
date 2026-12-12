import { expect, test } from 'bun:test';
import type { AuthFileItem } from '@/types/authFile';
import { recentAccountActivity } from '@/features/oauth/codexAccountModel';

const credential = (recentRequests: AuthFileItem['recentRequests']): AuthFileItem => ({
  name: 'credential.json',
  recentRequests,
});

test('reports the last request window without treating the bucket as an exact request time', () => {
  expect(recentAccountActivity(credential([
    { time: '2026-12-12T10:00:00Z', success: 2, failed: 0 },
    { time: '2026-12-12T10:10:00Z', success: 0, failed: 0 },
  ]))).toEqual({ minutes: 20, windowStartMs: Date.parse('2026-12-12T10:00:00Z') });
});

test('keeps a relative activity estimate when the server omits bucket time', () => {
  expect(recentAccountActivity(credential([{ success: 0, failed: 1 }]))).toEqual({ minutes: 10 });
  expect(recentAccountActivity(credential([{ success: 0, failed: 0 }]))).toBeNull();
});
