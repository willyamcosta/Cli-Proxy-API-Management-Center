import { useEffect, useState } from 'react';
import { quotaRanksApi } from '@/services/api/quotaRanks';
import type { QuotaAwareRanks } from '@/types/routing';

/** Matches the backend's quota probe cadence; responses refresh scores more often than this. */
const REFRESH_MS = 60_000;

/**
 * Quota-aware ranks while the strategy is selected, refreshed every minute and whenever
 * `reloadToken` changes. Ranks are advisory: a failed fetch keeps the previous ranks.
 */
export function useQuotaAwareRanks(enabled: boolean, reloadToken: unknown): QuotaAwareRanks | null {
  const [ranks, setRanks] = useState<QuotaAwareRanks | null>(null);

  useEffect(() => {
    if (!enabled) return undefined;
    let cancelled = false;
    const refresh = () => {
      quotaRanksApi
        .get()
        .then((next) => {
          if (!cancelled) setRanks(next);
        })
        .catch(() => undefined);
    };
    refresh();
    const timer = window.setInterval(refresh, REFRESH_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [enabled, reloadToken]);

  return enabled ? ranks : null;
}
