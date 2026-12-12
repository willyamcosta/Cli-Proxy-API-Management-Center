/**
 * Quota-aware ranks from the backend's quota runway, keyed by credential file name.
 */

import { apiClient } from './client';
import type { QuotaAwareRank, QuotaAwareRanks } from '@/types/routing';
import { isRecord } from '@/utils/helpers';

const EMPTY_RANKS: QuotaAwareRanks = { active: false, byName: {} };

const readNumber = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null;

function readRank(raw: unknown): QuotaAwareRank | null {
  if (!isRecord(raw)) return null;
  const score = readNumber(raw.score);
  const rank = readNumber(raw.rank);
  if (score === null || rank === null) return null;
  return {
    score,
    decidingWindowMinutes: readNumber(raw.deciding_window_minutes),
    belowFloor: raw.below_floor === true,
    unavailable: raw.unavailable === true,
    rank,
    nextPick: raw.next_pick === true,
  };
}

export function normalizeQuotaAwareRanks(raw: unknown): QuotaAwareRanks {
  if (!isRecord(raw) || !Array.isArray(raw.credentials)) return EMPTY_RANKS;
  const byName: Record<string, QuotaAwareRank> = {};
  for (const credential of raw.credentials) {
    if (!isRecord(credential)) continue;
    const name = typeof credential.name === 'string' ? credential.name.trim() : '';
    const rank = readRank(credential.quota_aware);
    if (name && rank) byName[name] = rank;
  }
  return { active: raw.quota_aware_active === true, byName };
}

export const quotaRanksApi = {
  async get(): Promise<QuotaAwareRanks> {
    return normalizeQuotaAwareRanks(await apiClient.get<unknown>('/routing/quota-runway'));
  },
};
