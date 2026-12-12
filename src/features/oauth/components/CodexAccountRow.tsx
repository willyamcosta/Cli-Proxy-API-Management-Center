import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { ToggleSwitch } from '@/components/ui/ToggleSwitch';
import { IconTrash2 } from '@/components/ui/icons';
import { CodexQuotaBody } from '@/features/quota/providers/codex/CodexQuotaBody';
import { CODEX_CONFIG } from '@/features/quota/providers/codex/data';
import { bindQuotaClasses } from '@/features/quota/types';
import nativeQuotaStyles from '@/features/authFiles/components/AuthFileQuota.module.scss';
import type { AuthFileItem } from '@/types/authFile';
import type { ChallengeSnapshot, SavedCodexAccount } from '@/services/api/codexAutologin';
import { recentAccountActivity, type AccountDetails, type AccountWorkspace } from '../codexAccountModel';
import type { CodexQuotaSnapshot } from './useCodexQuotaSnapshot';
import { codexQuotaKey } from './useCodexQuotaSnapshot';
import { fileNeedsRecoverySignIn } from '@/features/authFiles/recoveryValue';
import { formatDateTimeValue } from '@/utils/format';
import { formatInstantShort } from '@/utils/quota';
import styles from './CodexAccounts.module.scss';

type Props = {
  account: SavedCodexAccount;
  details?: AccountDetails;
  workspaces: AccountWorkspace[];
  automatic?: ChallengeSnapshot;
  recoveries: Record<string, ChallengeSnapshot>;
  quotas: Record<string, CodexQuotaSnapshot>;
  updating: string;
  onActivate: (workspaceID: string) => void;
  onActivateAll: () => void;
  onToggle: (file: AuthFileItem) => void;
  onAnswer: () => void;
  onAnswerRecovery: (snapshot: ChallengeSnapshot) => void;
  onRetryCheck: () => void;
  onRepair: () => void;
  onPassword: () => void;
  onEnroll: () => void;
  onShowCode: () => void;
  onDelete: () => void;
};

function workspaceState(file: AuthFileItem | undefined, recovery: ChallengeSnapshot | undefined,
  t: ReturnType<typeof useTranslation>['t']): string {
  if (recovery?.state === 'waiting') return recovery.prompt_type
    ? t('codex_accounts.input_for', { input: t(`codex_accounts.prompt_${recovery.prompt_type}`) })
    : t('codex_accounts.input_needed');
  if (recovery?.state === 'running') return t('codex_accounts.refreshing_credential');
  if (recovery?.state === 'error') return recovery.error_message || t(`codex_accounts.error_${recovery.error_code || 'helper_failed'}`, {
    defaultValue: t('codex_accounts.error_helper_failed'),
  });
  if (recovery?.state === 'cancelled') return recovery.prompt_type
    ? t('codex_accounts.expired_prompt', { input: t(`codex_accounts.prompt_${recovery.prompt_type}`) })
    : t('codex_accounts.verification_expired');
  if (file && fileNeedsRecoverySignIn(file)) return t('codex_accounts.sign_in_required');
  return file ? t(file.disabled ? 'codex_accounts.deactivated' : 'codex_accounts.active')
    : t('codex_accounts.not_activated');
}

export function CodexAccountRow(props: Props) {
  const { t, i18n } = useTranslation();
  const enabled = props.workspaces.filter((item) => item.credential && !item.credential.disabled).length;
  const pending = props.automatic;
  const pendingAction = pending?.state === 'waiting' ? props.onAnswer
    : pending?.state === 'error' || pending?.state === 'cancelled' ? props.onRetryCheck
      : pending?.state === 'running' ? undefined
        : !props.details?.status?.active ? props.onRepair : undefined;
  const pendingLabel = pending?.state === 'error' || pending?.state === 'cancelled'
    ? t('codex_accounts.restart_sign_in') : t('codex_accounts.continue_sign_in');

  const pendingReason = pending?.state === 'error'
    ? pending.error_message || t(`codex_accounts.error_${pending.error_code || 'helper_failed'}`, {
      defaultValue: t('codex_accounts.error_helper_failed'),
    })
    : pending?.state === 'cancelled' ? pending.prompt_type
      ? t('codex_accounts.expired_prompt', { input: t(`codex_accounts.prompt_${pending.prompt_type}`) })
      : t('codex_accounts.verification_expired')
      : pending?.state === 'waiting' && pending.prompt_type
        ? t('codex_accounts.input_for', { input: t(`codex_accounts.prompt_${pending.prompt_type}`) })
        : pending?.state === 'running' ? t('codex_accounts.checking') : '';
  const emptyReason = pendingReason || (props.details?.statusError
    ? t('codex_accounts.status_unavailable')
    : props.details?.status?.inactive_reason || t('codex_accounts.no_workspaces_yet'));
  const attemptMs = pending?.attempted_at ? Date.parse(pending.attempted_at) : NaN;

  return <section className={`${styles.account} ${!props.workspaces.length ? styles.accountPending : ''}`}
    aria-label={props.account.email}>
    <header className={styles.accountHeader}>
      <div className={styles.accountIdentity}>
        <h3>{props.account.email}</h3>
        {props.workspaces.length > 0
          ? <span>{t('codex_accounts.enabled_count', { enabled, total: props.workspaces.length })}</span>
          : <span>{emptyReason}{Number.isFinite(attemptMs) && <small>
            {' · '}{t('codex_accounts.last_attempt', { date: formatInstantShort(attemptMs) })}
          </small>}</span>}
        {props.details?.cachedWorkspaces && <span>{t('codex_accounts.last_known_workspaces')}</span>}
        {props.workspaces.length > 0 && props.workspaces.every((item) =>
          !item.credential || recentAccountActivity(item.credential) === null) &&
          <span>{t('codex_accounts.no_recent_activity')}</span>}
        {(props.account.has_password || props.account.has_totp) && <span className={styles.savedFactors}>
          {[props.account.has_password ? t('codex_accounts.password_stored') : '',
            props.account.has_totp ? t('codex_accounts.totp_stored') : ''].filter(Boolean).join(' · ')}
        </span>}
      </div>
      <div className={styles.accountToolbar}>
        {pendingAction && <Button size="sm" variant="ghost" className={styles.recoveryAction}
          onClick={pendingAction}>{pendingLabel}</Button>}
        {props.workspaces.length > 0 && !props.account.has_password &&
          <Button size="sm" variant="secondary" onClick={props.onPassword}>
            {t('codex_accounts.save_existing_password')}</Button>}
        {props.workspaces.length > 0 && !props.account.has_totp && <Button size="sm" variant="secondary"
          onClick={props.onEnroll}>{t('codex_accounts.enroll_2fa')}</Button>}
        {props.workspaces.length > 0 && props.account.has_totp && <Button size="sm" variant="secondary"
          onClick={props.onShowCode}>{t('codex_accounts.show_code')}</Button>}
        <Button size="sm" variant="ghost" className={styles.dangerAction} onClick={props.onDelete}
          aria-label={t('codex_accounts.delete_account', { email: props.account.email })}
          title={t('common.delete')}><IconTrash2 size={14} /></Button>
      </div>
    </header>
    {props.workspaces.length > 0 && pendingReason && <p className={styles.accountNotice} role="status">
      {pendingReason}{pending?.next_retry_at && ` · ${t('codex_accounts.automatic_retry_after', {
        date: formatInstantShort(Date.parse(pending.next_retry_at)),
      })}`}
    </p>}
    {props.workspaces.length ? <div className={styles.workspaceTable} role="list" aria-label={t('codex_accounts.workspace')}>
      {props.workspaces.map((workspace) => {
        const file = workspace.credential;
        const recovery = file?.authIndex ? props.recoveries[String(file.authIndex)] : undefined;
        const snapshot = file ? props.quotas[codexQuotaKey(file)] : undefined;
        const quota = snapshot?.quota;
        const plan = quota?.planType || workspace.plan || t('codex_accounts.plan_unknown');
        const quotaState = quota ? CODEX_CONFIG.buildSuccessState({ ...quota, planType: plan }) : null;
        const activity = file ? recentAccountActivity(file) : null;
        return <div className={styles.workspaceRow} role="listitem" key={workspace.id}>
          <div className={styles.workspaceName} data-label={t('codex_accounts.workspace')}>
            <strong>{workspace.label}</strong>
            {workspace.kind && workspace.kind !== 'workspace' &&
              workspace.kind.toLowerCase() !== workspace.label.toLowerCase() &&
              workspace.kind.toLowerCase() !== plan.toLowerCase() && <span>{workspace.kind}</span>}
          </div>
          <div className={nativeQuotaStyles.quotaSection}>
            {quotaState ? <CodexQuotaBody quota={quotaState}
                classes={bindQuotaClasses(nativeQuotaStyles, 'AuthFileQuota.module.scss')} />
              : <><div className={nativeQuotaStyles.codexPlan}>
                <span className={nativeQuotaStyles.codexPlanItem} data-quota-plan="">
                  <span className={nativeQuotaStyles.codexPlanLabel}>{t('codex_accounts.plan')}</span>
                  <span className={nativeQuotaStyles.codexPlanValue}>{plan}</span>
                </span>
              </div>
                <span className={nativeQuotaStyles.quotaMessage}>{snapshot?.state === 'loading'
                  ? t('common.loading') : snapshot?.state === 'error'
                    ? t('codex_accounts.quota_error_short') : t('codex_accounts.quota_not_loaded')}</span>
              </>}
            {snapshot?.state === 'refreshing' && <span className={nativeQuotaStyles.quotaMessage}>
              {t('codex_accounts.quota_refreshing')}</span>}
            {snapshot?.state === 'error' && quota && <span className={styles.quotaFailure} title={snapshot.error}>
              {t('codex_accounts.quota_stale', {
                date: formatDateTimeValue(snapshot.fetchedAtMs, i18n.language),
              })}</span>}
          </div>
          {activity !== null && <div className={styles.activityCell}>
            {activity.windowStartMs ? t('codex_accounts.activity_window', {
              date: formatDateTimeValue(activity.windowStartMs, i18n.language),
            }) : `${t('codex_accounts.last_activity')}: ${t('codex_accounts.activity_within', {
              minutes: activity.minutes,
            })}`}
          </div>}
          <div className={styles.stateCell} data-label={t('codex_accounts.status')}>
            {(!file || file.disabled || recovery || fileNeedsRecoverySignIn(file)) &&
              <span className={styles.stateLabel} data-tone={recovery?.state === 'waiting' ||
                recovery?.state === 'error' || (file && fileNeedsRecoverySignIn(file))
                  ? 'warning' : 'muted'}>
                {workspaceState(file, recovery, t)}
              </span>}
            {recovery?.state === 'waiting' && <Button size="sm" variant="secondary"
              onClick={() => props.onAnswerRecovery(recovery)}>{t('codex_accounts.continue_sign_in')}</Button>}
            {file ? <span className={styles.toggleWrap}>
              <span className={styles.toggleLabel}>{t('auth_files.status_toggle_label')}</span>
              <ToggleSwitch
              ariaLabel={t('codex_accounts.workspace_toggle', { workspace: workspace.label })}
              checked={!file.disabled}
              disabled={props.updating === file.name}
              onChange={() => props.onToggle(file)}
            /></span> : <Button size="sm" variant="secondary" onClick={() => props.onActivate(workspace.id)}>
              {t('codex_accounts.activate')}</Button>}
          </div>
        </div>;
      })}
    </div> : null}
    {enabled < props.workspaces.length && props.workspaces.length > 1 &&
      <div className={styles.accountFooter}><Button size="sm" variant="ghost" onClick={props.onActivateAll}>
        {t('codex_accounts.activate_all')}</Button></div>}
  </section>;
}
