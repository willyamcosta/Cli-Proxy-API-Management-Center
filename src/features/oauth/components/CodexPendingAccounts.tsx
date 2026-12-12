import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import type { ChallengeSnapshot, SavedCodexAccount } from '@/services/api/codexAutologin';
import { formatInstantShort } from '@/utils/quota';
import type { VerificationTarget } from '../codexAccountModel';
import styles from './CodexAccounts.module.scss';

type Props = {
  accounts: SavedCodexAccount[];
  targets: VerificationTarget[];
  onContinue: (email: string) => void;
  onPassword: (email: string) => void;
  onDelete: (email: string) => void;
};

type PendingAccount = { account: SavedCodexAccount; snapshot?: ChallengeSnapshot };

export function CodexPendingAccounts(props: Props) {
  const { t } = useTranslation();
  const [choosingDelete, setChoosingDelete] = useState(false);
  const groups = Array.from(props.accounts.reduce((result, account) => {
    const snapshot = props.targets.find((target) => target.email === account.email && !target.workspace)?.snapshot;
    const reason = snapshot?.prompt_type ? `prompt:${snapshot.prompt_type}`
      : snapshot?.error_code ? `error:${snapshot.error_code}` : 'other';
    result.set(reason, [...(result.get(reason) || []), { account, snapshot }]);
    return result;
  }, new Map<string, PendingAccount[]>()).entries());

  if (!props.accounts.length) return null;
  return <div className={styles.pendingGroup}>
    <div className={styles.pendingTopLine}>
      <p className={styles.pendingHint}>{t('codex_accounts.pending_details_after_signin')}</p>
      <Button size="sm" variant="ghost" onClick={() => setChoosingDelete(true)}>
        {t('codex_accounts.delete_saved_account')}</Button>
    </div>
    {groups.map(([reason, entries]) => {
      const input = reason.startsWith('prompt:')
        ? t(`codex_accounts.prompt_${reason.slice(7)}`, { defaultValue: '' }) : '';
      const label = input ? t('codex_accounts.input_for', { input })
        : reason.startsWith('error:') ? t(`codex_accounts.error_title_${reason.slice(6)}`, {
          defaultValue: t('codex_accounts.state_error'),
        }) : t('codex_accounts.sign_in_required');
      const firstAttempt = entries[0].snapshot?.attempted_at;
      const firstAttemptLabel = firstAttempt ? formatInstantShort(Date.parse(firstAttempt)) : '';
      const sharedAttempt = firstAttemptLabel && entries.every((entry) => entry.snapshot?.attempted_at &&
        formatInstantShort(Date.parse(entry.snapshot.attempted_at)) === firstAttemptLabel) ? firstAttemptLabel : '';
      const allWaiting = entries.every((entry) => entry.snapshot?.state === 'waiting');
      const allExpired = entries.every((entry) => entry.snapshot?.state === 'cancelled');
      return <section className={styles.pendingCategory} key={reason}>
        <div className={styles.pendingSummary}>
          <h3>{label} <span>({entries.length})</span></h3>
          {allWaiting && <p>{t('codex_accounts.automatic_waiting_for_input')}</p>}
          {allExpired && input && <p>{t('codex_accounts.expired_prompt', { input })}</p>}
          {sharedAttempt && <p>{t('codex_accounts.last_attempt', { date: sharedAttempt })}</p>}
        </div>
        <ul className={styles.pendingAccounts}>
          {entries.map(({ account, snapshot }) => {
            const resetRequired = snapshot?.error_code === 'password_reset_required';
            const action = resetRequired ? props.onPassword : props.onContinue;
            return <li key={account.email}>
              <Button size="sm" variant="secondary" className={styles.pendingEmail}
                onClick={() => action(account.email)}
                aria-label={`${account.email}: ${t(resetRequired ? 'codex_accounts.set_password'
                  : snapshot?.state === 'waiting' ? 'codex_accounts.continue_sign_in'
                    : snapshot ? 'codex_accounts.restart_sign_in' : 'codex_accounts.start_sign_in')}`}>
                {account.email}</Button>
              {!sharedAttempt && snapshot?.attempted_at && <small>{t('codex_accounts.last_attempt', {
                date: formatInstantShort(Date.parse(snapshot.attempted_at)),
              })}</small>}
              {snapshot?.next_retry_at && <small>{t('codex_accounts.automatic_retry_after', {
                date: formatInstantShort(Date.parse(snapshot.next_retry_at)),
              })}</small>}
              {account.has_password && <small>{t('codex_accounts.password_stored')}</small>}
              {account.has_totp && <small>{t('codex_accounts.totp_stored')}</small>}
              {snapshot?.error_message && <small>{snapshot.error_message}</small>}
            </li>;
          })}
        </ul>
      </section>;
    })}
    <Modal open={choosingDelete} title={t('codex_accounts.delete_saved_account')}
      onClose={() => setChoosingDelete(false)}>
      <p className={styles.pendingHint}>{t('codex_accounts.choose_delete_account')}</p>
      <div className={styles.deleteChoices}>
        {props.accounts.map((account) => <Button key={account.email} size="sm" variant="secondary"
          onClick={() => { setChoosingDelete(false); props.onDelete(account.email); }}>
          {account.email}</Button>)}
      </div>
    </Modal>
  </div>;
}
