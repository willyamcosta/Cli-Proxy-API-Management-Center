import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { codexAutologinApi, type ChallengeSnapshot } from '@/services/api/codexAutologin';
import { apiClient } from '@/services/api/client';
import { getErrorMessage } from '@/utils/helpers';

type Props = {
  email: string;
  workspaceID: string;
  authIndex: string;
  revision: number;
  onClose: () => void;
  onRefresh: () => void;
};

export function CodexAutologinRecoveryDialog(props: Props) {
  const { email, workspaceID, authIndex, revision, onClose, onRefresh } = props;
  const { t } = useTranslation();
  const [challenge, setChallenge] = useState<ChallengeSnapshot | null>(null);
  const [answer, setAnswer] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [run, setRun] = useState(0);
  const activeID = useRef('');
  const refresh = useRef(onRefresh);
  useEffect(() => { refresh.current = onRefresh; }, [onRefresh]);
  const current = useCallback(() => revision === apiClient.getConnectionRevision(), [revision]);

  useEffect(() => {
    let stopped = false;
    const timer = window.setTimeout(async () => {
      try {
        const next = await codexAutologinApi.start({
          action: 'login', email, workspace: workspaceID, fresh_session: true,
          target_auth_index: authIndex,
        });
        if (stopped || !current()) {
          void codexAutologinApi.cancel(next.id);
          return;
        }
        activeID.current = next.id;
        setChallenge(next);
      } catch (cause) {
        if (!stopped && current()) setError(getErrorMessage(cause, t('codex_accounts.challenge_error')));
      }
    }, 0);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      if (activeID.current) void codexAutologinApi.cancel(activeID.current);
      activeID.current = '';
    };
  }, [email, workspaceID, authIndex, revision, run, t, current]);

  useEffect(() => {
    if (challenge?.state !== 'running') return;
    const timer = window.setTimeout(async () => {
      try {
        const next = await codexAutologinApi.challenge(challenge.id);
        if (!current() || activeID.current !== next.id) return;
        setChallenge(next);
        if (next.state === 'done') refresh.current();
      } catch (cause) {
        if (current()) setError(getErrorMessage(cause, t('codex_accounts.challenge_error')));
      }
    }, 750);
    return () => window.clearTimeout(timer);
  }, [challenge, revision, current, t]);

  const submit = async () => {
    if (!challenge?.prompt_id || busy) return;
    setBusy(true);
    setError('');
    try {
      const next = await codexAutologinApi.answer(challenge.id, challenge.prompt_id, answer);
      if (!current()) return;
      setAnswer('');
      setChallenge(next);
      if (next.state === 'done') refresh.current();
    } catch (cause) {
      if (current()) setError(getErrorMessage(cause, t('codex_accounts.challenge_error')));
    } finally {
      if (current()) setBusy(false);
    }
  };

  const retry = () => {
    if (activeID.current) void codexAutologinApi.cancel(activeID.current);
    activeID.current = '';
    setChallenge(null);
    setAnswer('');
    setError('');
    setRun((value) => value + 1);
  };

  const prompt = challenge?.prompt_type;
  const failure = challenge?.error_code;
  return (
    <Modal open onClose={onClose} title={t('recovery.sign_in')}>
      <p>{email}</p>
      <p role="status">{t(`codex_accounts.state_${challenge?.state || 'running'}`)}</p>
      {error && <p role="alert">{error}</p>}
      {failure && <p role="alert">{t(`codex_accounts.error_${failure}`, {
        defaultValue: t('codex_accounts.error_helper_failed'),
      })}</p>}
      {prompt && (
        <form onSubmit={(event) => { event.preventDefault(); void submit(); }}>
          <Input
            label={t(`codex_accounts.prompt_${prompt}`)}
            type={prompt === 'password' || prompt === 'new_password' ? 'password' : 'text'}
            autoComplete={prompt === 'email_otp' || prompt === 'totp' ? 'one-time-code' : 'off'}
            value={answer}
            onChange={(event) => setAnswer(event.target.value)}
          />
          <Button type="submit" loading={busy} disabled={!answer && prompt !== 'email_otp'}>
            {t('common.confirm')}
          </Button>
        </form>
      )}
      {(failure || error) && <Button variant="secondary" onClick={retry}>{t('codex_accounts.retry_check')}</Button>}
      {challenge?.state === 'done' && <Button variant="secondary" onClick={onClose}>{t('common.close')}</Button>}
    </Modal>
  );
}
