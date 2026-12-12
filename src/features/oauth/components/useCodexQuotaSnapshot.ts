import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { AuthFileItem } from '@/types/authFile';
import { CODEX_CONFIG, type CodexQuotaData } from '@/features/quota/providers/codex/data';
import { apiClient } from '@/services/api/client';
import { getErrorMessage } from '@/utils/helpers';

export type CodexQuotaSnapshot = {
  state: 'loading' | 'refreshing' | 'ready' | 'error';
  quota?: CodexQuotaData;
  error?: string;
  fetchedAtMs?: number;
};

export const codexQuotaKey = (file: AuthFileItem): string => `${String(file.authIndex ?? '')}:${file.name}`;
let quotaCache: { revision: number; values: Record<string, CodexQuotaSnapshot> } = {
  revision: -1, values: {},
};

export function useCodexQuotaSnapshot() {
  const { t } = useTranslation();
  const revision = apiClient.getConnectionRevision();
  const [quotas, setQuotas] = useState<Record<string, CodexQuotaSnapshot>>(
    () => quotaCache.revision === revision ? quotaCache.values : {}
  );
  useEffect(() => {
    quotaCache = { revision, values: quotas };
  }, [revision, quotas]);

  const refreshOne = useCallback(async (file: AuthFileItem) => {
    const revision = apiClient.getConnectionRevision();
    const key = codexQuotaKey(file);
    setQuotas((current) => ({ ...current, [key]: current[key]?.quota
      ? { ...current[key], state: 'refreshing' } : { state: 'loading' } }));
    try {
      const quota = await CODEX_CONFIG.fetchQuota(file, t);
      if (revision === apiClient.getConnectionRevision())
        setQuotas((current) => ({ ...current, [key]: { state: 'ready', quota, fetchedAtMs: Date.now() } }));
    } catch (cause) {
      if (revision === apiClient.getConnectionRevision())
        setQuotas((current) => ({ ...current, [key]: {
          state: 'error',
          quota: current[key]?.quota,
          fetchedAtMs: current[key]?.fetchedAtMs,
          error: getErrorMessage(cause, t('codex_accounts.quota_load_error')),
        } }));
    }
  }, [t]);

  const refreshAll = useCallback(async (files: AuthFileItem[]) => {
    const pending = files.filter((file) =>
      String(file.type ?? file.provider).toLowerCase() === 'codex' && file.authIndex);
    const queue = [...pending];
    await Promise.all(Array.from({ length: Math.min(4, queue.length) }, async () => {
      let file = queue.shift();
      while (file) {
        await refreshOne(file);
        file = queue.shift();
      }
    }));
  }, [refreshOne]);

  return { quotas, refreshAll, refreshOne };
}
