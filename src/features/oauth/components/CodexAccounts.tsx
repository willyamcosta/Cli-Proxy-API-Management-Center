import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { pluginsApi } from '@/services/api';
import {
  codexAutologinApi,
  type ChallengeAction,
  type ChallengeSnapshot,
  type CodexAccountStatus,
  type CodexWorkspace,
  type SavedCodexAccount,
} from '@/services/api/codexAutologin';
import { apiClient } from '@/services/api/client';
import { getErrorMessage } from '@/utils/helpers';
import styles from './CodexAccounts.module.scss';

type AccountDetails = {
  status?: CodexAccountStatus;
  workspaces?: CodexWorkspace[];
  statusError?: boolean;
  workspaceError?: boolean;
};
type AccountOperation = 'add' | 'login' | 'refresh' | 'status' | 'password' | 'enroll';

const usageWindow = (seconds: number | undefined): string => {
  if (!seconds || seconds < 1) return '';
  return seconds >= 3600 ? `${seconds / 3600} h` : `${seconds / 60} min`;
};

export function CodexAccounts() {
  const { t } = useTranslation();
  const [available, setAvailable] = useState(false);
  const [accounts, setAccounts] = useState<SavedCodexAccount[]>([]);
  const [details, setDetails] = useState<Record<string, AccountDetails>>({});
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
      const result = await codexAutologinApi.accounts();
      if (revision.current !== current) return;
      setAccounts(result.accounts);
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

  useEffect(() => {
    void load();
    return () => {
      revision.current = -1;
    };
  }, [load]);

  useEffect(() => {
    if (!challenge || !['running', 'waiting'].includes(challenge.state)) return;
    if (challenge.state === 'waiting') return;
    const timer = window.setTimeout(async () => {
      try {
        const next = await codexAutologinApi.challenge(challenge.id);
        setChallenge((current) => (current?.id === next.id ? next : current));
        if (next.state === 'done') void load();
      } catch (cause) {
        setError(getErrorMessage(cause, t('codex_accounts.challenge_error')));
      }
    }, 750);
    return () => window.clearTimeout(timer);
  }, [challenge, load, t]);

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

  const open = (next: AccountOperation, accountEmail = '') => {
    setOperation(next);
    setEmail(accountEmail);
    setWorkspace('');
    setAnswer('');
    setChallenge(null);
    setError('');
  };

  const close = () => {
    if (challenge && ['running', 'waiting'].includes(challenge.state)) {
      void codexAutologinApi.cancel(challenge.id);
    }
    setOperation(null);
    setChallenge(null);
    setAnswer('');
  };

  const start = async () => {
    if (!operation || !email.trim()) return;
    const action: ChallengeAction =
      operation === 'refresh'
        ? 'login'
        : operation === 'enroll' || operation === 'password'
          ? 'add'
          : operation;
    setBusy(true);
    setError('');
    try {
      const next = await codexAutologinApi.start({
        action,
        email: email.trim(),
        enable_2fa: operation === 'enroll',
        add_password: operation === 'password',
        workspace: workspace || undefined,
        no_cache: operation === 'refresh',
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
      setChallenge(next);
      if (next.state === 'done') void load();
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
          <Button variant="secondary" size="sm" onClick={() => void load()} disabled={loading}>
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
        {accounts.map((account) => {
          const info = details[account.email];
          const status = info?.status;
          const workspaces = info?.workspaces;
          const primary = status?.usage?.rate_limit?.primary_window;
          const secondary = status?.usage?.rate_limit?.secondary_window;
          return (
            <article className={styles.account} key={account.email}>
              <div className={styles.accountHeading}>
                <div>
                  <h3>{account.email}</h3>
                  <p>
                    {!account.has_session
                      ? t('codex_accounts.no_session')
                      : info?.statusError
                        ? t('codex_accounts.status_unavailable')
                        : status?.active
                          ? t('codex_accounts.active')
                          : t('codex_accounts.inactive')}
                  </p>
                </div>
                <span className={styles.plan}>
                  {t('codex_accounts.plan')}: {status?.plan_type || t('codex_accounts.unavailable')}
                </span>
              </div>
              <dl className={styles.facts}>
                <div>
                  <dt>{t('codex_accounts.workspace')}</dt>
                  <dd>
                    {workspaces?.length
                      ? workspaces.map((item) => item.name || item.kind || item.id).join(', ')
                      : !account.has_auth_session
                        ? t('codex_accounts.no_auth_session')
                        : info?.workspaceError
                          ? t('codex_accounts.status_unavailable')
                          : t('codex_accounts.unavailable')}
                  </dd>
                </div>
                <div>
                  <dt>
                    {t('codex_accounts.usage')}
                    {primary?.limit_window_seconds
                      ? ` (${usageWindow(primary.limit_window_seconds)})`
                      : ''}
                  </dt>
                  <dd>{primary ? `${primary.used_percent}%` : t('codex_accounts.unavailable')}</dd>
                </div>
                <div>
                  <dt>
                    {t('codex_accounts.secondary_usage')}
                    {secondary?.limit_window_seconds
                      ? ` (${usageWindow(secondary.limit_window_seconds)})`
                      : ''}
                  </dt>
                  <dd>
                    {secondary ? `${secondary.used_percent}%` : t('codex_accounts.unavailable')}
                  </dd>
                </div>
                <div>
                  <dt>{t('codex_accounts.password')}</dt>
                  <dd>{account.has_password ? t('common.yes') : t('common.no')}</dd>
                </div>
                <div>
                  <dt>{t('codex_accounts.two_factor')}</dt>
                  <dd>{account.has_totp ? t('common.yes') : t('common.no')}</dd>
                </div>
              </dl>
              <div className={styles.actions}>
                <Button size="sm" onClick={() => open('login', account.email)}>
                  {t('codex_accounts.login')}
                </Button>
                <details className={styles.more}>
                  <summary>{t('codex_accounts.more_actions')}</summary>
                  <div className={styles.actions}>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => open('refresh', account.email)}
                    >
                      {t('codex_accounts.renew')}
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => open('status', account.email)}
                    >
                      {t('common.status')}
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => open('password', account.email)}
                    >
                      {t('codex_accounts.set_password')}
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => open('enroll', account.email)}
                    >
                      {t('codex_accounts.enroll_2fa')}
                    </Button>
                    {account.has_totp && (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => void showTotp(account.email)}
                      >
                        {t('codex_accounts.show_code')}
                      </Button>
                    )}
                    <Button
                      variant="danger"
                      size="sm"
                      onClick={() => {
                        setError('');
                        setDeleteEmail(account.email);
                      }}
                    >
                      {t('common.delete')}
                    </Button>
                  </div>
                </details>
              </div>
            </article>
          );
        })}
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
            {(operation === 'login' || operation === 'refresh') && (
              <label className={styles.selectLabel}>
                {t('codex_accounts.workspace')}
                <select
                  className="input"
                  value={workspace}
                  onChange={(event) => setWorkspace(event.target.value)}
                >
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
                {t('codex_accounts.challenge_failed', { reason: challenge.error_code })}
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
