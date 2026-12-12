import type { AuthFileItem } from '@/types/authFile';
import type { ChallengeSnapshot, SavedCodexAccount } from '@/services/api/codexAutologin';
import { fileNeedsRecoverySignIn } from '@/features/authFiles/recoveryValue';
import { accountWorkspaces, type AccountDetails } from '../codexAccountModel';
import { CodexAccountRow } from './CodexAccountRow';
import type { AccountOperation } from './CodexOperationDialog';
import type { CodexQuotaSnapshot } from './useCodexQuotaSnapshot';

type Props = {
  accounts: SavedCodexAccount[];
  details: Record<string, AccountDetails>;
  credentials: AuthFileItem[];
  background: Record<string, ChallengeSnapshot>;
  backgroundAccounts: Record<string, ChallengeSnapshot>;
  quotas: Record<string, CodexQuotaSnapshot>;
  updating: string;
  onStart: (operation: AccountOperation, email: string, workspace?: string,
    targetAuthIndex?: string, freshSession?: boolean) => void;
  onAttach: (email: string, snapshot: ChallengeSnapshot, targetAuthIndex: string) => void;
  onOpen: (operation: AccountOperation, email: string) => void;
  onToggle: (file: AuthFileItem) => void;
  onShowCode: (email: string) => void;
  onDelete: (email: string) => void;
};

const priority: Record<ChallengeSnapshot['state'], number> = {
  waiting: 0, error: 1, cancelled: 2, running: 3, done: 4,
};

export function CodexActiveAccounts(props: Props) {
  return <>{props.accounts.map((account) => {
    const candidates = Object.entries(props.background).filter(([, item]) =>
      item.email.toLowerCase() === account.email.toLowerCase() && item.state !== 'done');
    candidates.push(...Object.values(props.backgroundAccounts).filter((item) =>
      item.email.toLowerCase() === account.email.toLowerCase() && item.state !== 'done')
      .map((item): [string, ChallengeSnapshot] => ['', item]));
    candidates.sort((left, right) => priority[left[1].state] - priority[right[1].state]);
    const [visibleTarget = '', visibleChallenge] = candidates[0] ?? [];
    const workspaces = accountWorkspaces(account, props.details[account.email]?.workspaces, props.credentials);
    if (!workspaces.length) return null;
    const retryCheck = () => {
      if (visibleChallenge?.action === 'login') {
        props.onStart('login', account.email, visibleChallenge.workspace || '',
          visibleTarget || visibleChallenge.target_auth_index || '',
          visibleChallenge.error_code === 'session_rejected');
        return;
      }
      if (visibleChallenge?.action === 'status' &&
        (visibleChallenge.state === 'cancelled' || visibleChallenge.state === 'error')) {
        props.onStart('repair', account.email);
        return;
      }
      const expired = workspaces.find((item) => item.credential &&
        fileNeedsRecoverySignIn(item.credential) && item.credential.authIndex);
      if (expired?.credential) {
        props.onStart('login', account.email, expired.id, String(expired.credential.authIndex));
        return;
      }
      props.onStart('repair', account.email);
    };
    return <CodexAccountRow
      key={account.email}
      account={account}
      details={props.details[account.email]}
      workspaces={workspaces}
      automatic={visibleChallenge}
      recoveries={props.background}
      quotas={props.quotas}
      updating={props.updating}
      onActivate={(id) => props.onStart('login', account.email, id)}
      onActivateAll={() => props.onStart('login', account.email, '__all__')}
      onToggle={props.onToggle}
      onAnswer={() => {
        if (visibleChallenge) props.onAttach(account.email, visibleChallenge, visibleTarget);
      }}
      onAnswerRecovery={(snapshot) => props.onAttach(account.email, snapshot,
        snapshot.target_auth_index || '')}
      onRetryCheck={retryCheck}
      onRepair={() => props.onStart('repair', account.email)}
      onPassword={() => props.onOpen('save_password', account.email)}
      onEnroll={() => props.onOpen('enroll', account.email)}
      onShowCode={() => props.onShowCode(account.email)}
      onDelete={() => props.onDelete(account.email)}
    />;
  })}</>;
}
