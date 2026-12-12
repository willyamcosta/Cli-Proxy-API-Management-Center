import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { challengePromptAllowsEmpty, codexAutologinApi, type ChallengeSnapshot } from '@/services/api/codexAutologin';
import { apiClient } from '@/services/api/client';
import { getErrorMessage } from '@/utils/helpers';

type Props = {
  email: string;
  workspaceID: string;
  workspaceLabel: string;
  credentialName: string;
  authIndex: string;
  revision: number;
  onClose: () => void;
  onRefresh: () => void;
};

export function CodexAutologinRecoveryDialog(props: Props) {
  const { email, workspaceID, workspaceLabel, credentialName, authIndex, revision, onClose, onRefresh } = props;
  const { t } = useTranslation();
  const [challenge, setChallenge] = useState<ChallengeSnapshot | null>(null);
  const [answer, setAnswer] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [run, setRun] = useState(0);
  const [pollRetry, setPollRetry] = useState(0);
  const [freshRetry, setFreshRetry] = useState(false);
  const [operation, setOperation] = useState<'login' | 'password'>('login');
  const activeID = useRef('');
  const ownedID = useRef('');
  const activeState = useRef('');
  const refresh = useRef(onRefresh);
  useEffect(() => { refresh.current = onRefresh; }, [onRefresh]);
  const current = useCallback(() => revision === apiClient.getConnectionRevision(), [revision]);

  useEffect(() => {
    let stopped = false;
    const timer = window.setTimeout(async () => {
      try {
        const existing = run === 0 && operation === 'login' ? await codexAutologinApi.recovery().then((result) =>
          result.credentials[authIndex]).catch(() => undefined) : undefined;
        const attached = Boolean(existing && (existing.state === 'running' || existing.state === 'waiting'));
        const next = attached && existing
          ? existing : await codexAutologinApi.start(operation === 'password'
            ? { action: 'add', email, add_password: true }
            : {
            action: 'login', email, workspace: workspaceID, fresh_session: freshRetry,
            target_auth_index: authIndex,
          });
        if (stopped || !current()) {
          if (!attached) void codexAutologinApi.cancel(next.id);
          return;
        }
        activeID.current = next.id;
        ownedID.current = attached ? '' : next.id;
        activeState.current = next.state;
        setChallenge(next);
      } catch (cause) {
        if (!stopped && current()) setError(getErrorMessage(cause, t('codex_accounts.challenge_error')));
      }
    }, 0);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      if (ownedID.current && (activeState.current === 'running' || activeState.current === 'waiting'))
        void codexAutologinApi.cancel(ownedID.current);
      ownedID.current = '';
      activeID.current = '';
    };
  }, [email, workspaceID, authIndex, revision, run, t, current, freshRetry, operation]);

  const finish = useCallback((next: ChallengeSnapshot) => {
    activeState.current = next.state;
    setChallenge(next);
    if (next.state !== 'done') return;
    if (operation === 'password') {
      setOperation('login');
      setChallenge(null);
      setRun((value) => value + 1);
      return;
    }
    refresh.current();
  }, [operation]);

  useEffect(() => {
    if (challenge?.state !== 'running' && challenge?.state !== 'waiting') return;
    const timer = window.setTimeout(async () => {
      try {
        const next = await codexAutologinApi.challenge(challenge.id);
        if (!current() || activeID.current !== next.id) return;
        setError('');
        setPollRetry(0);
        finish(next);
        if (next.state === 'cancelled') setError(next.prompt_type
          ? t('codex_accounts.expired_prompt', {
            input: t(`codex_accounts.prompt_${next.prompt_type}`),
          }) : t('codex_accounts.verification_expired'));
      } catch (cause) {
        if (current()) {
          setError(getErrorMessage(cause, t('codex_accounts.verification_expired')));
          setPollRetry((value) => value + 1);
        }
      }
    }, pollRetry ? 3000 : 750);
    return () => window.clearTimeout(timer);
  }, [challenge, revision, current, t, pollRetry, finish]);

  const submit = async (value = answer) => {
    if (!challenge?.prompt_id || busy) return;
    setBusy(true);
    setError('');
    try {
      const next = await codexAutologinApi.answer(challenge.id, challenge.prompt_id, value);
      if (!current()) return;
      setAnswer('');
      finish(next);
    } catch (cause) {
      if (current()) setError(getErrorMessage(cause, t('codex_accounts.challenge_error')));
    } finally {
      if (current()) setBusy(false);
    }
  };

  const retry = () => {
    setFreshRetry(challenge?.error_code === 'session_rejected');
    if (ownedID.current) void codexAutologinApi.cancel(ownedID.current);
    ownedID.current = '';
    activeID.current = '';
    setChallenge(null);
    setAnswer('');
    setError('');
    setRun((value) => value + 1);
  };

  const setPassword = () => {
    if (ownedID.current) void codexAutologinApi.cancel(ownedID.current);
    ownedID.current = '';
    activeID.current = '';
    setOperation('password');
    setFreshRetry(false);
    setChallenge(null);
    setAnswer('');
    setError('');
    setRun((value) => value + 1);
  };

  const prompt = challenge?.prompt_type;
  const failure = challenge?.error_code;
  return (
    <Modal open onClose={onClose} title={t(operation === 'password'
      ? 'codex_accounts.set_password' : 'recovery.sign_in')}>
      <p>{email} · {workspaceLabel}<br /><small>{credentialName}</small></p>
      {operation === 'password' && <p>{t('codex_accounts.password_action_hint')}</p>}
      <p role="status">{challenge?.state === 'waiting' && prompt
        ? t('codex_accounts.input_for', { input: t(`codex_accounts.prompt_${prompt}`) })
        : t(`codex_accounts.state_${challenge?.state || 'running'}`)}</p>
      {challenge?.state === 'waiting' && prompt === 'password' &&
        <p>{t('codex_accounts.password_save_hint')}</p>}
      {error && <p role="alert">{error}</p>}
      {failure && <p role="alert">{challenge?.error_message || t(`codex_accounts.error_${failure}`, {
        defaultValue: t('codex_accounts.error_helper_failed'),
      })}</p>}
      {challenge?.state === 'waiting' && prompt && (
        <form onSubmit={(event) => { event.preventDefault(); void submit(); }}>
          <Input
            label={prompt === 'phone_country' ? t('codex_accounts.prompt_phone_country')
              : challenge?.prompt_message || t(`codex_accounts.prompt_${prompt}`)}
            type={prompt === 'password' || prompt === 'new_password' ? 'password' : 'text'}
            inputMode={prompt === 'phone_number' || prompt === 'phone_code' ? 'tel' : undefined}
            autoComplete={prompt === 'email_otp' || prompt === 'email_otp_resend' || prompt === 'totp' || prompt === 'phone_code' ? 'one-time-code' : 'off'}
            value={answer}
            onChange={(event) => setAnswer(event.target.value)}
          />
          <Button type="submit" loading={busy}
            disabled={!answer && (prompt === 'email_otp_resend' || !challengePromptAllowsEmpty(prompt))}>
            {t('common.confirm')}
          </Button>
          {prompt === 'email_otp_resend' && <Button type="button" variant="secondary"
            loading={busy} onClick={() => void submit('')}>{t('codex_accounts.resend_code')}</Button>}
        </form>
      )}
      {(failure || error) && failure !== 'password_reset_required' &&
        <Button variant="secondary" onClick={retry}>{t('codex_accounts.restart_sign_in')}</Button>}
      {failure === 'password_reset_required' && operation === 'login' &&
        <Button onClick={setPassword}>{t('codex_accounts.set_password')}</Button>}
      {challenge?.state === 'done' && <Button variant="secondary" onClick={onClose}>{t('common.close')}</Button>}
    </Modal>
  );
}
