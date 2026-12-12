import type { AuthFileItem } from '@/types/authFile';
import type {
  CodexAccountStatus,
  CodexWorkspace,
  SavedCodexAccount,
} from '@/services/api/codexAutologin';

export type AccountDetails = {
  status?: CodexAccountStatus;
  workspaces?: CodexWorkspace[];
  statusError?: boolean;
  workspaceError?: boolean;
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
    byID.set(id, {
      id,
      label: current?.label || textField(file.label) || id,
      kind: current?.kind || '',
      credential: file,
      plan: credentialPlan(file) || undefined,
    });
  }
  return [...byID.values()];
}
