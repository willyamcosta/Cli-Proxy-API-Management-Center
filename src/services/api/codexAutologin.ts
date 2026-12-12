import { apiClient } from './client';

const base = '/v8/management/codex-autologin';
const route = (path: string) => apiClient.pluginPath(`${base}${path}`);
const accountQuery = (email: string) => `?email=${encodeURIComponent(email)}`;
const challengeQuery = (id: string) => `?id=${encodeURIComponent(id)}`;

export interface SavedCodexAccount {
  email: string;
  updated_at: string;
  has_password: boolean;
  has_totp: boolean;
  has_session: boolean;
  has_auth_session: boolean;
}

export interface CodexAccountStatus {
  email: string;
  name?: string;
  active: boolean;
  inactive_reason?: string;
  plan_type?: string;
  usage?: {
    rate_limit?: {
      limit_reached?: boolean;
      primary_window?: {
        used_percent: number;
        reset_after_seconds: number;
        limit_window_seconds: number;
      };
      secondary_window?: {
        used_percent: number;
        reset_after_seconds: number;
        limit_window_seconds: number;
      };
    };
    credits?: { has_credits: boolean; balance: string };
  };
}

export interface CodexWorkspace {
  id: string;
  kind: string;
  name?: string;
  plan_type?: string;
}

export type ChallengeAction = 'add' | 'login' | 'status';
export interface ChallengeSnapshot {
  id: string;
  action: ChallengeAction;
  email: string;
  workspace?: string;
  target_auth_index?: string;
  state: 'running' | 'waiting' | 'done' | 'error' | 'cancelled';
  attempted_at?: string;
  next_retry_at?: string;
  prompt_type?: 'email' | 'new_password' | 'email_otp' | 'email_otp_resend' | 'totp' | 'password' | 'account' | 'phone_country' | 'phone_number' | 'phone_delivery' | 'phone_code';
  prompt_message?: string;
  prompt_id?: number;
  error_code?: string;
  error_message?: string;
  recovery_codes?: string[];
  credential?: string;
}

export const challengePromptAllowsEmpty = (prompt: ChallengeSnapshot['prompt_type']): boolean =>
  prompt === 'email_otp_resend' || prompt === 'phone_delivery' || prompt === 'phone_number';

export const codexAutologinApi = {
  accounts: () => apiClient.get<{ accounts: SavedCodexAccount[] }>(route('/accounts')),
  recovery: () => apiClient.get<{
    credentials: Record<string, ChallengeSnapshot>;
    accounts: Record<string, ChallengeSnapshot>;
  }>(route('/accounts/recovery')),
  status: (email: string) =>
    apiClient.get<CodexAccountStatus>(route(`/accounts/status${accountQuery(email)}`)),
  workspaces: (email: string) =>
    apiClient.get<{ workspaces: CodexWorkspace[]; cached?: boolean }>(
      route(`/accounts/workspaces${accountQuery(email)}`)
    ),
  totp: (email: string) =>
    apiClient.get<{ code: string; remaining_seconds: number }>(
      route(`/accounts/2fa${accountQuery(email)}`)
    ),
  remove: (email: string) => apiClient.delete(route(`/accounts${accountQuery(email)}`)),
  start: (body: {
    action: ChallengeAction;
    email: string;
    enable_2fa?: boolean;
    add_password?: boolean;
    workspace?: string;
    no_cache?: boolean;
    fresh_session?: boolean;
    target_auth_index?: string;
  }) => apiClient.post<ChallengeSnapshot>(route('/challenges'), body),
  challenge: (id: string) =>
    apiClient.get<ChallengeSnapshot>(route(`/challenges${challengeQuery(id)}`)),
  answer: (id: string, prompt_id: number, value: string) =>
    apiClient.post<ChallengeSnapshot>(route(`/challenges/responses${challengeQuery(id)}`), {
      prompt_id,
      value,
    }),
  cancel: (id: string) => apiClient.delete(route(`/challenges${challengeQuery(id)}`)),
};
