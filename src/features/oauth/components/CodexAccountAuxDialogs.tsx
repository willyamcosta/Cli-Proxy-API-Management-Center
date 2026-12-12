import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import styles from './CodexAccounts.module.scss';
import type { TotpView } from './useTotpCountdown';

type Props = {
  deleteEmail: string;
  totp: TotpView;
  error: string;
  busy: boolean;
  onDeleteCancel: () => void;
  onRemove: () => void;
  onTotpClose: () => void;
  onTotpRefresh: (email: string) => void;
};

function DeleteAccountDialog(props: Props) {
  const { t } = useTranslation();
  return (
    <Modal
      open={Boolean(props.deleteEmail)}
      title={t('codex_accounts.delete_title')}
      onClose={props.onDeleteCancel}
    >
      <p>{t('codex_accounts.delete_confirm', { email: props.deleteEmail })}</p>
      <p>{t('codex_accounts.delete_keeps_credentials')}</p>
      {props.error && (
        <p className={styles.error} role="alert">
          {props.error}
        </p>
      )}
      <div className={styles.actions}>
        <Button variant="secondary" onClick={props.onDeleteCancel}>
          {t('common.cancel')}
        </Button>
        <Button variant="danger" onClick={props.onRemove} loading={props.busy}>
          {t('common.delete')}
        </Button>
      </div>
    </Modal>
  );
}

function TotpDialog(props: Props) {
  const { t } = useTranslation();
  const current = props.totp;
  return (
    <Modal
      open={Boolean(current)}
      title={t('codex_accounts.two_factor')}
      onClose={props.onTotpClose}
    >
      <p>{current?.email}</p>
      {props.error && (
        <p className={styles.error} role="alert">
          {props.error}
        </p>
      )}
      {current && current.remaining > 0 ? (
        <>
          <p className={styles.code}>{current.code}</p>
          <p>{t('codex_accounts.code_remaining', { seconds: current.remaining })}</p>
        </>
      ) : (
        <p>{t('codex_accounts.code_expired')}</p>
      )}
      {current && (
        <Button variant="secondary" onClick={() => props.onTotpRefresh(current.email)}>
          {t('common.refresh')}
        </Button>
      )}
    </Modal>
  );
}

export function CodexAccountAuxDialogs(props: Props) {
  return (
    <>
      <DeleteAccountDialog {...props} />
      <TotpDialog {...props} />
    </>
  );
}
