import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { authFilesApi, pluginsApi } from '@/services/api';
import {
  codexAutologinApi,
  type ChallengeAction,
  type ChallengeSnapshot,
  type CodexWorkspace,
  type SavedCodexAccount,
} from '@/services/api/codexAutologin';
import { apiClient } from '@/services/api/client';
import type { AuthFileItem } from '@/types/authFile';
import { fileNeedsRecoverySignIn } from '@/features/authFiles/recoveryValue';
import { getErrorMessage } from '@/utils/helpers';
import { accountWorkspaces, codexCredentialWorkspaceID, type AccountDetails } from '../codexAccountModel';
import { CodexAccountCard } from './CodexAccountCard';
import styles from './CodexAccounts.module.scss';

type AccountOperation = 'add' | 'login' | 'status' | 'password' | 'enroll';

export function CodexAccounts() {
  const { t } = useTranslation();
  const [available, setAvailable] = useState(false);
  const [accounts, setAccounts] = useState<SavedCodexAccount[]>([]);
  const [details, setDetails] = useState<Record<string, AccountDetails>>({});
  const [credentials, setCredentials] = useState<AuthFileItem[]>([]);
  const [automatic, setAutomatic] = useState<Record<string, ChallengeSnapshot>>({});
  const [updating, setUpdating] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [operation, setOperation] = useState<AccountOperation | null>(null);
  const [email, setEmail] = useState('');
  const [workspace, setWorkspace] = useState('');
  const [challenge, setChallenge] = useState<ChallengeSnapshot | null>(null);
  const [answer, setAnswer] = useState('');
  const [busy, setBusy] = useState(false);
  const [deleteEmail, setDeleteEmail] = useState('');
  const [totp, setTotp] = useState<{ email: string; code: string; remaining: number } | null>(null);
  const revision = useRef(apiClient.getConnectionRevision());
  const checked = useRef(new Set<string>());
  const recoveryTried = useRef(new Set<string>());
  const queuedWorkspaces = useRef<string[]>([]);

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
      if (!enabled) return;
      const [result, credentialResult] = await Promise.all([
        codexAutologinApi.accounts(),
        authFilesApi.list(),
      ]);
      if (revision.current !== current) return;
      setAccounts(result.accounts);
      setCredentials(credentialResult.files);
      setError('');
      const entries = await Promise.all(
        result.accounts.map(async (account): Promise<[string, AccountDetails]> => {
          const [status, workspaces] = await Promise.allSettled([
            codexAutologinApi.status(account.email),
            account.has_auth_session
              ? codexAutologinApi.workspaces(account.email)
              : Promise.resolve({ workspaces: [] as CodexWorkspace[] }),
          ]);
          return [
            account.email,
            {
              ...(status.status === 'fulfilled' ? { status: status.value } : { statusError: true }),
              ...(workspaces.status === 'fulfilled'
                ? { workspaces: workspaces.value.workspaces }
                : { workspaceError: true }),
            },
          ];
        })
      );
      if (revision.current === current) setDetails(Object.fromEntries(entries));
    } catch (cause) {
      if (revision.current === current)
        setError(getErrorMessage(cause, t('codex_accounts.load_error')));
    } finally {
      if (revision.current === current) setLoading(false);
    }
  }, [t]);

  const finishChallenge = useCallback(async (next: ChallengeSnapshot) => {
    if (next.state !== 'done') {
      setChallenge(next);
      return;
    }
    if (operation === 'add') {
      let targets: string[];
      try {
        const discovered = await codexAutologinApi.workspaces(email);
        targets = discovered.workspaces.map((item) => item.id).filter(Boolean);
        if (!targets.length) throw new Error(t('codex_accounts.workspace_discovery_failed'));
      } catch {
        setError(t('codex_accounts.workspace_discovery_failed'));
        setChallenge(next);
        void load();
        return;
      }
      queuedWorkspaces.current = targets.slice(1);
      setOperation('login');
      try {
        setChallenge(await codexAutologinApi.start({ action: 'login', email, workspace: targets[0] }));
      } catch (cause) {
        setError(getErrorMessage(cause, t('codex_accounts.challenge_error')));
        setChallenge(next);
        void load();
      }
      return;
    }
    if (operation === 'login' && queuedWorkspaces.current.length) {
      const target = queuedWorkspaces.current[0];
      try {
        const following = await codexAutologinApi.start({ action: 'login', email, workspace: target });
        queuedWorkspaces.current.shift();
        setChallenge(following);
      } catch (cause) {
        setError(getErrorMessage(cause, t('codex_accounts.challenge_error')));
        setChallenge(next);
        void load();
      }
      return;
    }
    setChallenge(next);
    void load();
  }, [email, load, operation, t]);

  useEffect(() => {
    void load();
    return () => {
      revision.current = -1;
    };
  }, [load]);

  useEffect(() => {
    if (loading || !available) return;
    const currentRevision = revision.current;
    for (const account of accounts) {
      if (['running', 'waiting'].includes(automatic[account.email]?.state ?? '')) continue;
      if (details[account.email]?.status?.active) {
        const expired = accountWorkspaces(account, details[account.email]?.workspaces, credentials)
          .find((item) => item.credential && codexCredentialWorkspaceID(item.credential)
            && String(item.credential.authIndex ?? '').trim()
            && fileNeedsRecoverySignIn(item.credential));
        if (!expired?.credential) continue;
        const key = `${account.email}:${expired.credential.name}`;
        if (recoveryTried.current.has(key)) continue;
        recoveryTried.current.add(key);
        void codexAutologinApi.start({ action: 'login', email: account.email,
          workspace: expired.id, fresh_session: true,
          target_auth_index: String(expired.credential.authIndex) })
          .then((next) => {
            if (currentRevision === revision.current)
              setAutomatic((current) => ({ ...current, [account.email]: next }));
            else void codexAutologinApi.cancel(next.id);
          })
          .catch(() => {
            if (currentRevision !== revision.current) return;
            setAutomatic((current) => ({ ...current, [account.email]: {
              id: '', action: 'login', email: account.email,
              state: 'error', error_code: 'credential_refresh_failed',
            } }));
          });
        continue;
      }
      if (checked.current.has(account.email)) continue;
      checked.current.add(account.email);
      void codexAutologinApi.start({ action: 'status', email: account.email })
        .then((next) => {
          if (currentRevision === revision.current)
            setAutomatic((current) => ({ ...current, [account.email]: next }));
          else void codexAutologinApi.cancel(next.id);
        })
        .catch(() => {
          if (currentRevision !== revision.current) return;
          setAutomatic((current) => ({
            ...current,
            [account.email]: { id: '', action: 'status', email: account.email,
              state: 'error', error_code: 'status_check_failed' },
          }));
        });
    }
  }, [accounts, automatic, available, credentials, details, loading]);

  useEffect(() => {
    const running = Object.values(automatic).filter((item) => item.state === 'running');
    if (!running.length) return;
    const currentRevision = revision.current;
    const timer = window.setTimeout(() => {
      for (const item of running) {
        void codexAutologinApi.challenge(item.id)
          .then((next) => {
            if (currentRevision !== revision.current) return;
            setAutomatic((current) => ({ ...current, [next.email]: next }));
            if (next.state === 'done') void load();
          })
          .catch(() => {
            if (currentRevision !== revision.current) return;
            setAutomatic((current) => ({ ...current, [item.email]: {
              ...item, state: 'error', error_code: item.action === 'login'
                ? 'credential_refresh_failed' : 'status_check_failed',
            } }));
          });
      }
    }, 750);
    return () => window.clearTimeout(timer);
  }, [automatic, load]);

  useEffect(() => {
    if (!challenge || !['running', 'waiting'].includes(challenge.state)) return;
    if (challenge.state === 'waiting') return;
    const timer = window.setTimeout(async () => {
      try {
        const next = await codexAutologinApi.challenge(challenge.id);
        if (challenge.id === next.id) await finishChallenge(next);
      } catch (cause) {
        setError(getErrorMessage(cause, t('codex_accounts.challenge_error')));
      }
    }, 750);
    return () => window.clearTimeout(timer);
  }, [challenge, finishChallenge, t]);

  useEffect(() => {
    if (!totp || totp.remaining === 0) return;
    const timer = window.setTimeout(() => {
      setTotp((current) =>
        current ? { ...current, remaining: Math.max(0, current.remaining - 1) } : null
      );
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [totp]);

  if (!available && !loading) return null;

  const open = (next: AccountOperation, accountEmail = '', workspaceID = '') => {
    setOperation(next);
    setEmail(accountEmail);
    setWorkspace(workspaceID);
    queuedWorkspaces.current = [];
    setAnswer('');
    setChallenge(null);
    setError('');
  };

  const close = () => {
    if (challenge && ['running', 'waiting'].includes(challenge.state)) {
      void codexAutologinApi.cancel(challenge.id);
    }
    setOperation(null);
    queuedWorkspaces.current = [];
    setChallenge(null);
    setAnswer('');
    void load();
  };

  const start = async () => {
    if (!operation || !email.trim()) return;
    const action: ChallengeAction = operation === 'enroll' || operation === 'password' ? 'add' : operation;
    setBusy(true);
    setError('');
    try {
      let workspaceTargets = [workspace];
      if (workspace === '__all__') {
        const account = accounts.find((item) => item.email === email);
        if (!account) throw new Error(t('codex_accounts.load_error'));
        const visible = accountWorkspaces(
          account, details[email]?.workspaces, credentials
        );
        const disabled = visible.filter((item) => item.credential?.disabled);
        for (const item of disabled) {
          const file = item.credential;
          if (!file) continue;
          await authFilesApi.setStatus(file.name, false, String(file.authIndex ?? '') || undefined);
        }
        workspaceTargets = visible.filter((item) => !item.credential).map((item) => item.id);
        if (!workspaceTargets.length) {
          await load();
          setOperation(null);
          return;
        }
      }
      queuedWorkspaces.current = action === 'login' ? workspaceTargets.slice(1) : [];
      const next = await codexAutologinApi.start({
        action,
        email: email.trim(),
        enable_2fa: operation === 'enroll',
        add_password: operation === 'password',
        workspace: workspaceTargets[0] || undefined,
      });
      setChallenge(next);
    } catch (cause) {
      setError(getErrorMessage(cause, t('codex_accounts.challenge_error')));
    } finally {
      setBusy(false);
    }
  };

  const submitAnswer = async () => {
    if (!challenge?.prompt_id) return;
    setBusy(true);
    try {
      const next = await codexAutologinApi.answer(challenge.id, challenge.prompt_id, answer);
      setAnswer('');
      await finishChallenge(next);
    } catch (cause) {
      setError(getErrorMessage(cause, t('codex_accounts.challenge_error')));
    } finally {
      setBusy(false);
    }
  };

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
      await authFilesApi.setStatus(file.name, !file.disabled, String(file.authIndex ?? '') || undefined);
      await load();
    } catch (cause) {
      setError(getErrorMessage(cause, t('codex_accounts.activation_error')));
    } finally {
      setUpdating('');
    }
  };

  const prompt = challenge?.prompt_type;
  const promptInputType = prompt === 'password' || prompt === 'new_password' ? 'password' : 'text';
  const workspaceChoices = details[email]?.workspaces ?? [];

  return (
    <section className={styles.section} aria-labelledby="codex-accounts-title">
      <div className={styles.heading}>
        <div>
          <h2 id="codex-accounts-title">{t('codex_accounts.title')}</h2>
          <p>{t('codex_accounts.description')}</p>
        </div>
        <div className={styles.actions}>
          <Button variant="secondary" size="sm" onClick={() => {
            checked.current.clear();
            void load();
          }} disabled={loading}>
            {t('common.refresh')}
          </Button>
          <Button size="sm" onClick={() => open('add')}>
            {t('codex_accounts.add')}
          </Button>
        </div>
      </div>
      {error && !operation && !deleteEmail && !totp && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
      {loading && !accounts.length ? <p>{t('common.loading')}</p> : null}
      {!loading && !accounts.length ? <p>{t('codex_accounts.empty')}</p> : null}
      <div className={styles.list}>
        {accounts.map((account) => (
          <CodexAccountCard
            key={account.email}
            account={account}
            details={details[account.email]}
            workspaces={accountWorkspaces(account, details[account.email]?.workspaces, credentials)}
            automatic={automatic[account.email]}
            updating={updating}
            onActivate={(id) => open('login', account.email, id)}
            onActivateAll={() => open('login', account.email, '__all__')}
            onToggle={(file) => void toggleCredential(file)}
            onAnswer={() => {
              setOperation(automatic[account.email]?.action === 'login' ? 'login' : 'status');
              setEmail(account.email);
              setChallenge(automatic[account.email]);
              setAutomatic((current) => {
                const next = { ...current };
                delete next[account.email];
                return next;
              });
            }}
            onRetryCheck={() => {
              checked.current.delete(account.email);
              for (const key of recoveryTried.current) {
                if (key.startsWith(`${account.email}:`)) recoveryTried.current.delete(key);
              }
              setAutomatic((current) => {
                const next = { ...current };
                delete next[account.email];
                return next;
              });
              void load();
            }}
            onPassword={() => open('password', account.email)}
            onEnroll={() => open('enroll', account.email)}
            onShowCode={() => void showTotp(account.email)}
            onDelete={() => setDeleteEmail(account.email)}
          />
        ))}
      </div>
      <Modal open={operation !== null} title={t('codex_accounts.operation_title')} onClose={close}>
        {error && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}
        {!challenge ? (
          <div className={styles.form}>
            <Input
              label={t('codex_accounts.email')}
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              disabled={operation !== 'add'}
            />
            {operation === 'login' && (
              <label className={styles.selectLabel}>
                {t('codex_accounts.workspace')}
                <select
                  className="input"
                  value={workspace}
                  onChange={(event) => setWorkspace(event.target.value)}
                >
                  <option value="__all__">{t('codex_accounts.all_workspaces')}</option>
                  <option value="">{t('codex_accounts.default_workspace')}</option>
                  {workspaceChoices.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name || item.kind || item.id}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <Button onClick={() => void start()} disabled={!email.trim()} loading={busy}>
              {t('common.confirm')}
            </Button>
          </div>
        ) : (
          <div className={styles.form}>
            <p role="status">{t(`codex_accounts.state_${challenge.state}`)}</p>
            {prompt && (
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  void submitAnswer();
                }}
              >
                <Input
                  label={t(`codex_accounts.prompt_${prompt}`)}
                  type={promptInputType}
                  value={answer}
                  onChange={(event) => setAnswer(event.target.value)}
                  autoComplete="off"
                />
                <Button type="submit" loading={busy} disabled={!answer && prompt !== 'email_otp'}>
                  {t('common.confirm')}
                </Button>
              </form>
            )}
            {challenge.error_code && (
              <p role="alert">
                {t(`codex_accounts.error_${challenge.error_code}`, {
                  defaultValue: t('codex_accounts.error_helper_failed'),
                })}
              </p>
            )}
            {challenge.recovery_codes?.length ? (
              <div>
                <strong>{t('codex_accounts.recovery_codes')}</strong>
                <pre>{challenge.recovery_codes.join('\n')}</pre>
              </div>
            ) : null}
            {challenge.state === 'done' && (
              <Button variant="secondary" onClick={close}>
                {t('common.close')}
              </Button>
            )}
          </div>
        )}
      </Modal>
      <Modal
        open={Boolean(deleteEmail)}
        title={t('codex_accounts.delete_title')}
        onClose={() => setDeleteEmail('')}
      >
        <p>{t('codex_accounts.delete_confirm', { email: deleteEmail })}</p>
        {error && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}
        <div className={styles.actions}>
          <Button variant="secondary" onClick={() => setDeleteEmail('')}>
            {t('common.cancel')}
          </Button>
          <Button variant="danger" onClick={() => void remove()} loading={busy}>
            {t('common.delete')}
          </Button>
        </div>
      </Modal>
      <Modal
        open={Boolean(totp)}
        title={t('codex_accounts.two_factor')}
        onClose={() => setTotp(null)}
      >
        <p>{totp?.email}</p>
        {error && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}
        {totp && totp.remaining > 0 ? (
          <>
            <p className={styles.code}>{totp.code}</p>
            <p>{t('codex_accounts.code_remaining', { seconds: totp.remaining })}</p>
          </>
        ) : (
          <p>{t('codex_accounts.code_expired')}</p>
        )}
        {totp && (
          <Button variant="secondary" onClick={() => void showTotp(totp.email)}>
            {t('common.refresh')}
          </Button>
        )}
      </Modal>
    </section>
  );
}
