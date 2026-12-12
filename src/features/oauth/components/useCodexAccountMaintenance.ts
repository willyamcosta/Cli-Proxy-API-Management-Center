import { useState, type Dispatch, type SetStateAction } from 'react';
import { authFilesApi } from '@/services/api';
import { codexAutologinApi } from '@/services/api/codexAutologin';
import type { AuthFileItem } from '@/types/authFile';
import { getErrorMessage } from '@/utils/helpers';
import { useTotpCountdown } from './useTotpCountdown';

type Maintenance = {
  updating: string;
  deleteEmail: string;
  setDeleteEmail: Dispatch<SetStateAction<string>>;
  totp: ReturnType<typeof useTotpCountdown>[0];
  setTotp: ReturnType<typeof useTotpCountdown>[1];
  remove: () => Promise<void>;
  showTotp: (email: string) => Promise<void>;
  toggleCredential: (file: AuthFileItem) => Promise<void>;
};

export function useCodexAccountMaintenance(
  t: (key: string) => string,
  setError: Dispatch<SetStateAction<string>>,
  setBusy: Dispatch<SetStateAction<boolean>>,
  setCredentials: Dispatch<SetStateAction<AuthFileItem[]>>,
  load: () => Promise<void>
): Maintenance {
  const [updating, setUpdating] = useState('');
  const [deleteEmail, setDeleteEmail] = useState('');
  const [totp, setTotp] = useTotpCountdown();

  const remove = async () => {
    if (!deleteEmail) return;
    setBusy(true);
    try {
      await codexAutologinApi.remove(deleteEmail);
      setDeleteEmail('');
      await load();
    } catch (cause) {
      setError(getErrorMessage(cause, t('codex_accounts.delete_error')));
    } finally {
      setBusy(false);
    }
  };

  const showTotp = async (accountEmail: string) => {
    setError('');
    try {
      const result = await codexAutologinApi.totp(accountEmail);
      setTotp({ email: accountEmail, code: result.code, remaining: result.remaining_seconds });
    } catch (cause) {
      setError(getErrorMessage(cause, t('codex_accounts.totp_error')));
    }
  };

  const toggleCredential = async (file: AuthFileItem) => {
    setUpdating(file.name);
    setError('');
    try {
      await authFilesApi.setStatus(
        file.name,
        !file.disabled,
        String(file.authIndex ?? '') || undefined
      );
      const updated = await authFilesApi.list();
      setCredentials(updated.files);
    } catch (cause) {
      setError(getErrorMessage(cause, t('codex_accounts.activation_error')));
    } finally {
      setUpdating('');
    }
  };

  return { updating, deleteEmail, setDeleteEmail, totp, setTotp,
    remove, showTotp, toggleCredential };
}
