import { useEffect, useRef, useState } from 'react';
import { pluginsApi } from '@/services/api';
import { codexAutologinApi, type ChallengeSnapshot } from '@/services/api/codexAutologin';
import { apiClient } from '@/services/api/client';
import type { AuthFileItem } from '@/types/authFile';
import type { CodexWorkspace } from '@/services/api/codexAutologin';

export function useCodexRecovery(files: AuthFileItem[], onCompleted: () => void): {
  credentials: Record<string, ChallengeSnapshot>;
  workspaces: Record<string, CodexWorkspace[]>;
} {
  const [recovery, setRecovery] = useState<Record<string, ChallengeSnapshot>>({});
  const [workspaces, setWorkspaces] = useState<Record<string, CodexWorkspace[]>>({});
  const emails = [...new Set(files.filter((file) =>
    String(file.type ?? file.provider).toLowerCase() === 'codex' && file.email)
    .map((file) => String(file.email).toLowerCase()))];
  const emailKey = emails.sort().join('|');
  const hasCodex = emailKey.length > 0;
  const completed = useRef(new Set<string>());
  const completion = useRef(onCompleted);
  useEffect(() => { completion.current = onCompleted; }, [onCompleted]);

  useEffect(() => {
    if (!hasCodex) return;
    const revision = apiClient.getConnectionRevision();
    let stopped = false;
    let timer: number | undefined;
    const current = () => !stopped && revision === apiClient.getConnectionRevision();
    const loadWorkspaces = async () => {
      const found = await Promise.all(emailKey.split('|').filter(Boolean).map(async (email) => {
        const result = await codexAutologinApi.workspaces(email).catch(() => ({ workspaces: [] }));
        return [email, result.workspaces] as const;
      }));
      if (current()) setWorkspaces(Object.fromEntries(found));
    };
    const refresh = async () => {
      try {
        const result = await codexAutologinApi.recovery();
        if (current()) {
          setRecovery(result.credentials);
          const finished = Object.values(result.credentials).filter((item) =>
            item.state === 'done' && !completed.current.has(item.id));
          for (const item of finished) completed.current.add(item.id);
          if (finished.length) {
            completion.current();
            void loadWorkspaces();
          }
        }
      } catch {
        if (current()) setRecovery({});
      }
    };
    void pluginsApi.list().then((plugins) => {
      if (!current() || !plugins.plugins.some((plugin) =>
        plugin.metadata?.name === 'codex-autologin' && plugin.effectiveEnabled)) return;
      void refresh();
      void loadWorkspaces();
      timer = window.setInterval(() => void refresh(), 3000);
    }).catch(() => undefined);
    return () => { stopped = true; if (timer !== undefined) window.clearInterval(timer); };
  }, [hasCodex, emailKey]);

  return { credentials: recovery, workspaces };
}
