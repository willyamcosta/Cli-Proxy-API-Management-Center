import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { challengePromptAllowsEmpty, type ChallengeSnapshot, type CodexWorkspace } from '@/services/api/codexAutologin';
import styles from './CodexAccounts.module.scss';

export type AccountOperation = 'add' | 'login' | 'status' | 'password' | 'enroll' | 'repair' | 'save_password';
export type QueueResult = {
  completed: number;
  skipped: number;
  entries: { email: string; outcome: 'completed' | 'skipped'; workspaces: number;
    workspaceDetails: { name: string; plan?: string }[] }[];
};

type Props = {
  operation: AccountOperation | null;
  error: string;
  challenge: ChallengeSnapshot | null;
  email: string;
  workspace: string;
  workspaceChoices: CodexWorkspace[];
  answer: string;
  busy: boolean;
  remainingAccounts: number;
  queueTotal: number;
  queueResult: QueueResult | null;
  passwordCheck: 'checking' | 'saved' | 'not_saved' | 'unconfirmed' | null;
  onClose: () => void;
  onSkip: () => void;
  onSetPassword: () => void;
  onEmailChange: (value: string) => void;
  onAnswerChange: (value: string) => void;
  onStart: () => void;
  onSubmitAnswer: () => void;
  onResendCode: () => void;
};

function OperationStartForm(props: Props) {
  const { t } = useTranslation();
  return (
    <form className={styles.form} onSubmit={(event) => { event.preventDefault(); props.onStart(); }}>
      {props.queueTotal > 1 && <p className={styles.queueProgress}>
        {t('codex_accounts.queue_position', {
          current: props.queueTotal - props.remainingAccounts, total: props.queueTotal,
        })}
      </p>}
      {props.operation === 'add' ? <Input
        label={t('codex_accounts.email')}
        type="email"
        value={props.email}
        onChange={(event) => props.onEmailChange(event.target.value)}
      /> : <p>{props.email}</p>}
      {props.operation === 'password' && <p className={styles.passwordHint}>
        {t('codex_accounts.password_action_hint')}
      </p>}
      {props.operation === 'save_password' && <p className={styles.passwordHint}>
        {t('codex_accounts.save_existing_password_hint')}
      </p>}
      {props.operation === 'enroll' && <p className={styles.passwordHint}>
        {t('codex_accounts.enroll_action_hint')}
      </p>}
      <Button type="submit" disabled={!props.email.trim()} loading={props.busy}>
        {t(props.operation === 'repair' ? 'codex_accounts.continue_sign_in'
          : props.operation === 'save_password' ? 'codex_accounts.start_sign_in' : 'common.confirm')}
      </Button>
    </form>
  );
}

export function ChallengeProgress(props: Props & { challenge: ChallengeSnapshot }) {
  const { t } = useTranslation();
  const prompt = props.challenge.prompt_type;
  const failedAfterChallenge = props.challenge.state === 'done' && Boolean(props.error);
  const chosenWorkspace = props.workspaceChoices.find((item) => item.id === props.workspace);
  const workspaceLabel = chosenWorkspace?.name || chosenWorkspace?.kind || props.workspace;
  return (
    <div className={styles.form}>
      <p className={styles.dialogContext}>{props.email}{workspaceLabel ? ` · ${workspaceLabel}` : ''}</p>
      {props.queueTotal > 1 && <p className={styles.queueProgress}>
        {t('codex_accounts.queue_position', {
          current: props.queueTotal - props.remainingAccounts, total: props.queueTotal,
        })}
      </p>}
      <p role={failedAfterChallenge || props.challenge.state === 'done' && props.operation === 'save_password' &&
        (props.passwordCheck === 'not_saved' || props.passwordCheck === 'unconfirmed') ? 'alert' : 'status'}>
        {failedAfterChallenge ? t('codex_accounts.state_error')
        : props.challenge.state === 'done' && props.operation === 'save_password'
        ? t(`codex_accounts.password_${props.passwordCheck === 'saved' ? 'saved'
          : props.passwordCheck === 'not_saved' ? 'not_saved'
            : props.passwordCheck === 'unconfirmed' ? 'save_unconfirmed' : 'save_checking'}`)
        : props.challenge.state === 'waiting' && prompt
        ? t('codex_accounts.input_for', { input: t(`codex_accounts.prompt_${prompt}`) })
        : t(`codex_accounts.state_${props.challenge.state}`)}</p>
      {props.challenge.state === 'waiting' && prompt === 'password' &&
        <p className={styles.passwordHint}>{t('codex_accounts.password_save_hint')}</p>}
      {props.challenge.state === 'waiting' && prompt && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            props.onSubmitAnswer();
          }}
        >
          <Input
            label={prompt === 'phone_country' ? t('codex_accounts.prompt_phone_country')
              : props.challenge.prompt_message || t(`codex_accounts.prompt_${prompt}`)}
            type={prompt === 'password' || prompt === 'new_password' ? 'password' : 'text'}
            inputMode={prompt === 'phone_number' || prompt === 'phone_code' ? 'tel' : undefined}
            value={props.answer}
            onChange={(event) => props.onAnswerChange(event.target.value)}
            autoComplete={prompt === 'email_otp' || prompt === 'email_otp_resend' || prompt === 'totp' || prompt === 'phone_code'
              ? 'one-time-code' : prompt === 'password' ? 'current-password' : 'off'}
          />
          <Button
            type="submit"
            loading={props.busy}
            disabled={!props.answer && (prompt === 'email_otp_resend' || !challengePromptAllowsEmpty(prompt))}
          >
            {t('common.confirm')}
          </Button>
          {prompt === 'email_otp_resend' && <Button type="button" variant="secondary"
            loading={props.busy} onClick={props.onResendCode}>{t('codex_accounts.resend_code')}</Button>}
        </form>
      )}
      {props.challenge.error_code && (
        <p role="alert">
          {props.challenge.error_message || t(`codex_accounts.error_${props.challenge.error_code}`, {
            defaultValue: t('codex_accounts.error_helper_failed'),
          })}
        </p>
      )}
      {props.challenge.error_code === 'password_reset_required' &&
        <Button variant="secondary" onClick={props.onSetPassword}>
          {t('codex_accounts.set_password')}
        </Button>}
      {props.challenge.recovery_codes?.length ? (
        <div>
          <strong>{t('codex_accounts.recovery_codes')}</strong>
          <pre>{props.challenge.recovery_codes.join('\n')}</pre>
        </div>
      ) : null}
      {props.error && props.challenge.state === 'done' && (
        <Button variant="secondary" onClick={props.onStart} loading={props.busy}>
          {t('codex_accounts.restart_sign_in')}
        </Button>
      )}
      {props.challenge.state === 'done' && (
        <>
        {props.operation === 'save_password' && props.passwordCheck === 'not_saved' &&
          <Button variant="secondary" onClick={props.onSetPassword}>
            {t('codex_accounts.set_password')}
          </Button>}
        <Button variant="secondary" onClick={props.onClose}>
          {t('common.close')}
        </Button>
        </>
      )}
      {props.queueTotal > 1 && !props.queueResult && props.challenge.state !== 'done' &&
        <Button variant="ghost" onClick={props.onSkip}>
        {t('codex_accounts.skip_sign_in')}
      </Button>}
      {(props.challenge.state === 'error' || props.challenge.state === 'cancelled') && (
        <>
        {props.challenge.state === 'cancelled' && <p role="alert">{props.challenge.prompt_type
          ? t('codex_accounts.expired_prompt', {
            input: t(`codex_accounts.prompt_${props.challenge.prompt_type}`),
          }) : t('codex_accounts.verification_expired')}</p>}
        {props.challenge.error_code !== 'password_reset_required' &&
          <Button variant="secondary" onClick={props.onStart} loading={props.busy}>
            {t('codex_accounts.restart_sign_in')}
          </Button>}
        </>
      )}
    </div>
  );
}

export function CodexOperationDialog(props: Props) {
  const { t } = useTranslation();
  return (
    <Modal
      open={props.operation !== null}
      title={t(props.queueResult ? 'codex_accounts.queue_results_title'
        : props.operation === 'add' ? 'codex_accounts.add'
        : props.operation === 'login' ? 'codex_accounts.sign_in_workspace'
        : props.operation === 'password' ? 'codex_accounts.set_password'
        : props.operation === 'save_password' ? 'codex_accounts.save_existing_password'
        : props.operation === 'enroll' ? 'codex_accounts.enroll_2fa'
        : 'codex_accounts.continue_sign_in')}
      onClose={props.onClose}
    >
      {props.queueResult ? <div className={styles.form}>
        <p role="status">{props.queueTotal > 1 ? t('codex_accounts.queue_result', {
          completed: props.queueResult.completed, skipped: props.queueResult.skipped,
        }) : t('codex_accounts.queue_completed_workspaces', {
          count: props.queueResult.entries[0]?.workspaces || 0,
        })}</p>
        <ul className={styles.queueResults}>
          {props.queueResult.entries.map((entry, index) => <li key={`${entry.email}-${index}`}>
            <strong>{entry.email}</strong>
            {(entry.outcome === 'skipped' || props.queueTotal > 1) && <span>{entry.outcome === 'skipped'
              ? t('codex_accounts.queue_skipped')
              : t('codex_accounts.queue_completed_workspaces', { count: entry.workspaces })}</span>}
            {entry.workspaceDetails.length > 0 && <ul className={styles.queueWorkspaceList}>
              {entry.workspaceDetails.map((workspace, workspaceIndex) => <li key={`${workspace.name}-${workspaceIndex}`}>
                {workspace.name}{workspace.plan && <span> · {t('codex_accounts.plan')}: <span
                  className={styles.queueWorkspacePlan}>{workspace.plan}</span></span>}
              </li>)}
            </ul>}
          </li>)}
        </ul>
        <Button variant="secondary" onClick={props.onClose}>{t('common.close')}</Button>
      </div> : props.error && (
        <p className={styles.error} role="alert">
          {props.error}
        </p>
      )}
      {!props.queueResult && (props.challenge ? (
        <ChallengeProgress {...props} challenge={props.challenge} />
      ) : (
        <>
          <OperationStartForm {...props} />
          {props.queueTotal > 1 && !props.queueResult && <Button variant="ghost" onClick={props.onSkip}>
            {t('codex_accounts.skip_sign_in')}
          </Button>}
        </>
      ))}
    </Modal>
  );
}
