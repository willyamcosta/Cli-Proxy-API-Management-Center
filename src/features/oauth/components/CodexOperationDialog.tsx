import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import type { ChallengeSnapshot, CodexWorkspace } from '@/services/api/codexAutologin';
import styles from './CodexAccounts.module.scss';

export type AccountOperation = 'add' | 'login' | 'status' | 'password' | 'enroll';

type Props = {
  operation: AccountOperation | null;
  error: string;
  challenge: ChallengeSnapshot | null;
  email: string;
  workspace: string;
  workspaceChoices: CodexWorkspace[];
  answer: string;
  busy: boolean;
  onClose: () => void;
  onEmailChange: (value: string) => void;
  onWorkspaceChange: (value: string) => void;
  onAnswerChange: (value: string) => void;
  onStart: () => void;
  onSubmitAnswer: () => void;
};

function OperationStartForm(props: Props) {
  const { t } = useTranslation();
  return (
    <div className={styles.form}>
      <Input
        label={t('codex_accounts.email')}
        type="email"
        value={props.email}
        onChange={(event) => props.onEmailChange(event.target.value)}
        disabled={props.operation !== 'add'}
      />
      {props.operation === 'login' && (
        <label className={styles.selectLabel}>
          {t('codex_accounts.workspace')}
          <select
            className="input"
            value={props.workspace}
            onChange={(event) => props.onWorkspaceChange(event.target.value)}
          >
            <option value="__all__">{t('codex_accounts.all_workspaces')}</option>
            <option value="">{t('codex_accounts.default_workspace')}</option>
            {props.workspaceChoices.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name || item.kind || item.id}
              </option>
            ))}
          </select>
        </label>
      )}
      <Button onClick={props.onStart} disabled={!props.email.trim()} loading={props.busy}>
        {t('common.confirm')}
      </Button>
    </div>
  );
}

function ChallengeProgress(props: Props & { challenge: ChallengeSnapshot }) {
  const { t } = useTranslation();
  const prompt = props.challenge.prompt_type;
  return (
    <div className={styles.form}>
      <p role="status">{t(`codex_accounts.state_${props.challenge.state}`)}</p>
      {prompt && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            props.onSubmitAnswer();
          }}
        >
          <Input
            label={t(`codex_accounts.prompt_${prompt}`)}
            type={prompt === 'password' || prompt === 'new_password' ? 'password' : 'text'}
            value={props.answer}
            onChange={(event) => props.onAnswerChange(event.target.value)}
            autoComplete="off"
          />
          <Button
            type="submit"
            loading={props.busy}
            disabled={!props.answer && prompt !== 'email_otp'}
          >
            {t('common.confirm')}
          </Button>
        </form>
      )}
      {props.challenge.error_code && (
        <p role="alert">
          {t(`codex_accounts.error_${props.challenge.error_code}`, {
            defaultValue: t('codex_accounts.error_helper_failed'),
          })}
        </p>
      )}
      {props.challenge.recovery_codes?.length ? (
        <div>
          <strong>{t('codex_accounts.recovery_codes')}</strong>
          <pre>{props.challenge.recovery_codes.join('\n')}</pre>
        </div>
      ) : null}
      {props.challenge.state === 'done' && (
        <Button variant="secondary" onClick={props.onClose}>
          {t('common.close')}
        </Button>
      )}
    </div>
  );
}

export function CodexOperationDialog(props: Props) {
  const { t } = useTranslation();
  return (
    <Modal
      open={props.operation !== null}
      title={t('codex_accounts.operation_title')}
      onClose={props.onClose}
    >
      {props.error && (
        <p className={styles.error} role="alert">
          {props.error}
        </p>
      )}
      {props.challenge ? (
        <ChallengeProgress {...props} challenge={props.challenge} />
      ) : (
        <OperationStartForm {...props} />
      )}
    </Modal>
  );
}
