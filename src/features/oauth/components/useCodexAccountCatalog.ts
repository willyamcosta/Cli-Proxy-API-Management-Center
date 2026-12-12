import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { useTranslation } from 'react-i18next';
import { authFilesApi, pluginsApi } from '@/services/api';
import { codexAutologinApi, type ChallengeSnapshot, type SavedCodexAccount } from '@/services/api/codexAutologin';
import { apiClient } from '@/services/api/client';
import type { AuthFileItem } from '@/types/authFile';
import { getErrorMessage } from '@/utils/helpers';
import type { AccountDetails } from '../codexAccountModel';
import { useCodexQuotaSnapshot } from './useCodexQuotaSnapshot';

type Catalog = {
  available: boolean;
  accounts: SavedCodexAccount[];
  details: Record<string, AccountDetails>;
  credentials: AuthFileItem[];
  setCredentials: Dispatch<SetStateAction<AuthFileItem[]>>;
  background: Record<string, ChallengeSnapshot>;
  backgroundAccounts: Record<string, ChallengeSnapshot>;
  quotas: ReturnType<typeof useCodexQuotaSnapshot>['quotas'];
  loading: boolean;
  load: () => Promise<void>;
};

export function useCodexAccountCatalog(
  setError: Dispatch<SetStateAction<string>>,
  onAvailabilityChange?: (available: boolean) => void
): Catalog {
  const { t } = useTranslation();
  const [available, setAvailable] = useState(false);
  const [accounts, setAccounts] = useState<SavedCodexAccount[]>([]);
  const [details, setDetails] = useState<Record<string, AccountDetails>>({});
  const [credentials, setCredentials] = useState<AuthFileItem[]>([]);
  const [background, setBackground] = useState<Record<string, ChallengeSnapshot>>({});
  const [backgroundAccounts, setBackgroundAccounts] = useState<Record<string, ChallengeSnapshot>>({});
  const [loading, setLoading] = useState(true);
  const { quotas, refreshAll } = useCodexQuotaSnapshot();
  const revision = useRef(apiClient.getConnectionRevision());
  const seenCompletedRecovery = useRef(new Set<string>());

  const load = useCallback(async () => {
    const current = apiClient.getConnectionRevision();
    revision.current = current;
    setLoading(true);
    try {
      const plugins = await pluginsApi.list();
      if (revision.current !== current) return;
      const enabled = plugins.plugins.some(
        (plugin) => plugin.metadata?.name === 'codex-autologin' && plugin.effectiveEnabled
      );
      setAvailable(enabled);
      onAvailabilityChange?.(enabled);
      if (!enabled) return;
      const [result, credentialResult, recoveryResult] = await Promise.all([
        codexAutologinApi.accounts(),
        authFilesApi.list(),
        codexAutologinApi.recovery().catch(() => ({ credentials: {}, accounts: {} })),
      ]);
      if (revision.current !== current) return;
      for (const snapshot of [...Object.values(recoveryResult.credentials), ...Object.values(recoveryResult.accounts)]) {
        if (snapshot.state === 'done') seenCompletedRecovery.current.add(snapshot.id);
      }
      const entries = await Promise.all(
        result.accounts.map(async (account): Promise<[string, AccountDetails]> => {
          const [status, workspaces] = await Promise.allSettled([
            codexAutologinApi.status(account.email),
            codexAutologinApi.workspaces(account.email),
          ]);
          return [
            account.email,
            {
              ...(status.status === 'fulfilled' ? { status: status.value } : { statusError: true }),
              ...(workspaces.status === 'fulfilled'
                ? { workspaces: workspaces.value.workspaces, cachedWorkspaces: workspaces.value.cached }
                : { workspaceError: true }),
            },
          ];
        })
      );
      if (revision.current !== current) return;
      setDetails((previous) => Object.fromEntries(entries.map(([email, next]) => [
        email,
        next.workspaceError && previous[email]?.workspaces
          ? { ...next, workspaces: previous[email].workspaces, cachedWorkspaces: true }
          : next,
      ])));
      setAccounts(result.accounts);
      setCredentials(credentialResult.files);
      setBackground(recoveryResult.credentials);
      setBackgroundAccounts(recoveryResult.accounts);
      setError('');
    } catch (cause) {
      if (revision.current === current)
        setError(getErrorMessage(cause, t('codex_accounts.load_error')));
    } finally {
      if (revision.current === current) setLoading(false);
    }
  }, [onAvailabilityChange, setError, t]);

  useEffect(() => {
    void load();
    return () => { revision.current = -1; };
  }, [load]);

  useEffect(() => {
    if (!available) return;
    const current = revision.current;
    const timer = window.setInterval(() => {
      void codexAutologinApi.recovery().then((result) => {
        if (revision.current !== current) return;
        setBackground(result.credentials);
        setBackgroundAccounts(result.accounts);
        const completed = [...Object.values(result.credentials), ...Object.values(result.accounts)]
          .filter((snapshot) => snapshot.state === 'done' && !seenCompletedRecovery.current.has(snapshot.id));
        for (const snapshot of completed) seenCompletedRecovery.current.add(snapshot.id);
        if (completed.length) void load();
      }).catch(() => undefined);
    }, 3000);
    return () => window.clearInterval(timer);
  }, [available, load]);

  useEffect(() => {
    if (!available) return;
    const timer = window.setInterval(() => { void load(); }, 120000);
    return () => window.clearInterval(timer);
  }, [available, load]);

  const quotaFilesKey = credentials.filter((file) =>
    String(file.type ?? file.provider).toLowerCase() === 'codex' && file.authIndex)
    .map((file) => String(file.authIndex)).sort().join('|');
  useEffect(() => {
    if (quotaFilesKey) void refreshAll(credentials);
  }, [quotaFilesKey, credentials, refreshAll]);

  return { available, accounts, details, credentials, setCredentials,
    background, backgroundAccounts, quotas, loading, load };
}
