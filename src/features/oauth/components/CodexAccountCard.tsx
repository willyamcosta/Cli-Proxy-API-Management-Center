import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import type { AuthFileItem } from '@/types/authFile';
import type { ChallengeSnapshot, SavedCodexAccount } from '@/services/api/codexAutologin';
import type { AccountDetails, AccountWorkspace } from '../codexAccountModel';
import { fileNeedsRecoverySignIn } from '@/features/authFiles/recoveryValue';
import styles from './CodexAccounts.module.scss';

type Props = {
  account: SavedCodexAccount;
  details?: AccountDetails;
  workspaces: AccountWorkspace[];
  automatic?: ChallengeSnapshot;
  updating: string;
  onActivate: (workspaceID: string) => void;
  onActivateAll: () => void;
  onToggle: (file: AuthFileItem) => void;
  onAnswer: () => void;
  onRetryCheck: () => void;
  onRepair: () => void;
  onPassword: () => void;
  onEnroll: () => void;
  onShowCode: () => void;
  onDelete: () => void;
};

export function CodexAccountCard(props: Props) {
  const { t } = useTranslation();
  const { account, details, workspaces, automatic } = props;
  const checking = automatic?.state === 'running';
  const needsAnswer = automatic?.state === 'waiting';
  const failed = automatic?.state === 'error';
  const repairStatus = failed && automatic?.action === 'status' && automatic.error_code !== 'network_timeout';
  const failureCode = automatic?.action === 'status' &&
    ['login_failed', 'helper_failed'].includes(automatic.error_code ?? '')
    ? 'status_check_failed' : automatic?.error_code || 'helper_failed';
  const status = details?.status;
  const primary = status?.usage?.rate_limit?.primary_window;
  const secondary = status?.usage?.rate_limit?.secondary_window;
  const inactiveReason = status?.inactive_reason === 'no saved session'
    ? t('codex_accounts.no_session')
    : status?.inactive_reason || (account.has_session ? '' : t('codex_accounts.no_session'));
  const enabledCount = workspaces.filter((item) => item.credential && !item.credential.disabled).length;
  const canActivateAll = workspaces.length > 1 && enabledCount < workspaces.length;
  const needsRepair = workspaces.some((item) => item.credential && fileNeedsRecoverySignIn(item.credential));
  const canRetry = (!status?.active || !workspaces.length || needsRepair) && !checking && !needsAnswer && !failed;

  return (
    <article className={styles.account}>
      <div className={styles.accountHeading}>
        <div>
          <h3>{account.email}</h3>
          <p>
            {checking
              ? t(automatic?.action === 'login'
                  ? 'codex_accounts.refreshing_credential'
                  : 'codex_accounts.checking')
              : needsAnswer
                ? t('codex_accounts.input_needed')
                : details?.statusError
                  ? t('codex_accounts.error_status_check_failed')
                : status?.active
                  ? t('codex_accounts.saved_sign_in_active')
                  : inactiveReason || t('codex_accounts.inactive')}
          </p>
        </div>
        {workspaces.length > 0 && (
          <span className={styles.summary}>
            {t('codex_accounts.enabled_count', { enabled: enabledCount, total: workspaces.length })}
          </span>
        )}
      </div>

      {needsAnswer && <Button size="sm" onClick={props.onAnswer}>{t('codex_accounts.continue_sign_in')}</Button>}
      {failed && (
        <div className={styles.notice} role="alert">
          <span>{t(`codex_accounts.error_${failureCode}`, {
            defaultValue: t('codex_accounts.error_helper_failed'),
          })}</span>
          <Button size="sm" variant="secondary" onClick={repairStatus ? props.onRepair : props.onRetryCheck}>
            {t(repairStatus ? 'codex_accounts.continue_sign_in' : 'codex_accounts.retry_check')}
          </Button>
        </div>
      )}
      {canRetry && (
        <Button size="sm" variant="secondary" onClick={props.onRetryCheck}>
          {t('codex_accounts.retry_check')}
        </Button>
      )}

      <div className={styles.workspaceList}>
        {workspaces.map((workspace) => {
          const file = workspace.credential;
          const enabled = Boolean(file && !file.disabled);
          return (
            <div className={styles.workspace} key={workspace.id}>
              <div>
                <strong>{workspace.label}</strong>
                <span className={styles.workspaceMeta}>
                  {workspace.plan
                    ? t('codex_accounts.workspace_plan', { plan: workspace.plan })
                    : t('codex_accounts.plan_after_activation')}
                  {file?.statusMessage ? ` · ${file.statusMessage}` : ''}
                </span>
              </div>
              <Button
                size="sm"
                variant={enabled ? 'secondary' : 'primary'}
                loading={props.updating === (file?.name || workspace.id)}
                onClick={() => file ? props.onToggle(file) : props.onActivate(workspace.id)}
              >
                {enabled ? t('codex_accounts.deactivate') : t('codex_accounts.activate')}
              </Button>
            </div>
          );
        })}
        {!workspaces.length && !checking && !needsAnswer && (
          <p className={styles.emptyWorkspaces}>
            {details?.workspaceError
              ? t('codex_accounts.workspace_check_failed')
              : t('codex_accounts.no_workspaces_yet')}
          </p>
        )}
      </div>

      {canActivateAll && (
        <Button size="sm" variant="secondary" onClick={props.onActivateAll}>
          {t('codex_accounts.activate_all')}
        </Button>
      )}
      {(primary || secondary) && (
        <p className={styles.usage}>
          {t('codex_accounts.account_usage')}: {primary && `${primary.used_percent}% / ${Math.round(primary.limit_window_seconds / 3600)}h`}
          {primary && secondary ? ' · ' : ''}
          {secondary && `${secondary.used_percent}% / ${Math.round(secondary.limit_window_seconds / 86400)}d`}
        </p>
      )}

      <details className={styles.more}>
        <summary>{t('codex_accounts.account_settings')}</summary>
        <div className={styles.actions}>
          <span>{t('codex_accounts.password_stored')}: {account.has_password ? t('common.yes') : t('common.no')}</span>
          <span>{t('codex_accounts.totp_stored')}: {account.has_totp ? t('common.yes') : t('common.no')}</span>
          <Button size="sm" variant="secondary" onClick={props.onPassword}>{t('codex_accounts.set_password')}</Button>
          <Button size="sm" variant="secondary" onClick={props.onEnroll}>{t('codex_accounts.enroll_2fa')}</Button>
          {account.has_totp && <Button size="sm" variant="secondary" onClick={props.onShowCode}>{t('codex_accounts.show_code')}</Button>}
          <Button size="sm" variant="danger" onClick={props.onDelete}>{t('common.delete')}</Button>
        </div>
      </details>
    </article>
  );
}
