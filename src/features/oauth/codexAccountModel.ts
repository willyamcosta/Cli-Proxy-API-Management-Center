import type { AuthFileItem } from '@/types/authFile';
import { normalizeRecentRequestBuckets, RECENT_REQUEST_BLOCK_DURATION_MS } from '@/utils/recentRequests';
import type {
  CodexAccountStatus,
  CodexWorkspace,
  SavedCodexAccount,
  ChallengeSnapshot,
} from '@/services/api/codexAutologin';
import { fileNeedsRecoverySignIn } from '@/features/authFiles/recoveryValue';

export type AccountDetails = {
  status?: CodexAccountStatus;
  workspaces?: CodexWorkspace[];
  statusError?: boolean;
  workspaceError?: boolean;
  cachedWorkspaces?: boolean;
};

export type AccountWorkspace = {
  id: string;
  label: string;
  kind: string;
  credential?: AuthFileItem;
  plan?: string;
};

const textField = (value: unknown): string =>
  typeof value === 'string' ? value.trim() : '';

export const codexCredentialWorkspaceID = (file: AuthFileItem): string => {
  const claims = file.id_token;
  if (claims && typeof claims === 'object' && !Array.isArray(claims)) {
    return textField((claims as Record<string, unknown>).chatgpt_account_id);
  }
  return textField(file.account);
};

const credentialPlan = (file: AuthFileItem): string => {
  const claims = file.id_token;
  if (claims && typeof claims === 'object' && !Array.isArray(claims)) {
    return textField((claims as Record<string, unknown>).plan_type);
  }
  return textField(file.plan_type);
};

export function accountWorkspaces(
  account: SavedCodexAccount,
  discovered: CodexWorkspace[] | undefined,
  files: AuthFileItem[]
): AccountWorkspace[] {
  const matching = files.filter(
    (file) =>
      String(file.type ?? file.provider).toLowerCase() === 'codex' &&
      textField(file.email).toLowerCase() === account.email.toLowerCase()
  );
  const byID = new Map<string, AccountWorkspace>();
  for (const workspace of discovered ?? []) {
    if (!workspace.id) continue;
    byID.set(workspace.id, {
      id: workspace.id,
      label: workspace.name || workspace.kind || workspace.id,
      kind: workspace.kind,
      plan: workspace.plan_type || undefined,
    });
  }
  for (const file of matching) {
    const id = codexCredentialWorkspaceID(file) || file.name;
    const current = byID.get(id);
    const fileLabel = textField(file.label);
    byID.set(id, {
      id,
      label: current?.label || (fileLabel.toLowerCase() === account.email.toLowerCase() ? '' : fileLabel) || id,
      kind: current?.kind || '',
      credential: file,
      plan: credentialPlan(file) || current?.plan,
    });
  }
  return [...byID.values()];
}

export function recentAccountActivity(file: AuthFileItem): { minutes: number; windowStartMs?: number } | null {
  const buckets = normalizeRecentRequestBuckets(file.recentRequests ?? file.recent_requests);
  for (let index = buckets.length - 1; index >= 0; index -= 1) {
    if (buckets[index].success + buckets[index].failed <= 0) continue;
    const minutes = (buckets.length - index) * RECENT_REQUEST_BLOCK_DURATION_MS / 60000;
    const timestamp = Date.parse(buckets[index].time || '');
    return Number.isFinite(timestamp) ? { minutes, windowStartMs: timestamp } : { minutes };
  }
  return null;
}

export const recentAccountActivityMinutes = (file: AuthFileItem): number | null =>
  recentAccountActivity(file)?.minutes ?? null;

export type VerificationTarget = {
  email: string;
  workspace?: string;
  authIndex?: string;
  snapshot?: ChallengeSnapshot;
};

const requiresVerification = (snapshot: ChallengeSnapshot): boolean =>
  snapshot.state === 'waiting' || snapshot.state === 'error' || snapshot.state === 'cancelled';

function credentialVerificationTargets(account: SavedCodexAccount, files: AuthFileItem[],
  snapshots: Record<string, ChallengeSnapshot>): VerificationTarget[] {
  return Object.entries(snapshots).filter(([, snapshot]) =>
    snapshot.email.toLowerCase() === account.email.toLowerCase() && requiresVerification(snapshot))
    .map(([authIndex, snapshot]) => {
      const file = files.find((item) => String(item.authIndex ?? '') === authIndex);
      return {
        email: account.email,
        workspace: snapshot.workspace || (file ? codexCredentialWorkspaceID(file) : ''),
        authIndex,
        snapshot,
      };
    });
}

export function collectVerificationTargets(accounts: SavedCodexAccount[],
  details: Record<string, AccountDetails>, files: AuthFileItem[],
  credentialSnapshots: Record<string, ChallengeSnapshot>,
  accountSnapshots: Record<string, ChallengeSnapshot>): VerificationTarget[] {
  return accounts.flatMap((account): VerificationTarget[] => {
    const credentialTargets = credentialVerificationTargets(account, files, credentialSnapshots);
    const accountTargets = Object.values(accountSnapshots).filter((snapshot) =>
      snapshot.email.toLowerCase() === account.email.toLowerCase() && requiresVerification(snapshot))
      .map((snapshot): VerificationTarget => ({
        email: account.email,
        workspace: snapshot.workspace,
        authIndex: snapshot.target_auth_index,
        snapshot,
      }));
    const workspaces = accountWorkspaces(account, details[account.email]?.workspaces, files);
    const missing = workspaces.filter((item) => item.credential &&
      fileNeedsRecoverySignIn(item.credential) && !credentialTargets.some((target) =>
        target.authIndex === String(item.credential?.authIndex ?? '')))
      .map((item): VerificationTarget => ({
        email: account.email, workspace: item.id,
        authIndex: String(item.credential?.authIndex ?? ''),
      }));
    const unactivated = workspaces.filter((item) =>
      !accountTargets.some((target) => !target.workspace) && !item.credential &&
      !accountTargets.some((target) => target.workspace === item.id))
      .map((item): VerificationTarget => ({ email: account.email, workspace: item.id }));
    const targets = [...credentialTargets, ...accountTargets, ...missing, ...unactivated];
    if (targets.length) return targets;
    return !details[account.email]?.status?.active && workspaces.length === 0
      ? [{ email: account.email }] : [];
  });
}

export function organizeCodexAccounts(accounts: SavedCodexAccount[],
  details: Record<string, AccountDetails>, files: AuthFileItem[],
  credentials: Record<string, ChallengeSnapshot>, accountAttempts: Record<string, ChallengeSnapshot>) {
  const enabled = (account: SavedCodexAccount) => accountWorkspaces(
    account, details[account.email]?.workspaces, files
  ).filter((workspace) => workspace.credential && !workspace.credential.disabled).length;
  const ordered = [...accounts].sort((left, right) => enabled(right) - enabled(left));
  return {
    orderedAccounts: ordered,
    pendingTargets: collectVerificationTargets(ordered, details, files, credentials, accountAttempts),
    undiscoveredAccounts: ordered.filter((account) =>
      accountWorkspaces(account, details[account.email]?.workspaces, files).length === 0),
  };
}
