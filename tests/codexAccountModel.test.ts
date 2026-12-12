import { describe, expect, test } from 'bun:test';
import { accountWorkspaces, collectVerificationTargets, recentAccountActivityMinutes } from '../src/features/oauth/codexAccountModel';
import type { SavedCodexAccount } from '../src/services/api/codexAutologin';
import type { AuthFileItem } from '../src/types/authFile';

const account: SavedCodexAccount = {
  email: 'member@example.test',
  updated_at: '2026-01-01T00:00:00Z',
  has_password: false,
  has_totp: false,
  has_session: true,
  has_auth_session: true,
};

describe('Codex account workspaces', () => {
  test('shows each discovered plan before activation', () => {
    const result = accountWorkspaces(account, [
      { id: 'team-id', kind: 'workspace', name: 'Workspace', plan_type: 'team' },
      { id: 'personal-id', kind: 'personal', plan_type: 'plus' },
    ], []);
    expect(result.map(({ id, plan }) => [id, plan])).toEqual([
      ['team-id', 'team'],
      ['personal-id', 'plus'],
    ]);
  });

  test('keeps both workspaces and their separate plans and activation states', () => {
    const files: AuthFileItem[] = [
      {
        name: 'personal.json',
        type: 'codex',
        email: account.email,
        disabled: false,
        id_token: { chatgpt_account_id: 'personal-id', plan_type: 'plus' },
      },
      {
        name: 'team.json',
        type: 'codex',
        email: account.email,
        disabled: true,
        id_token: { chatgpt_account_id: 'team-id', plan_type: 'team' },
      },
      {
        name: 'other.json',
        type: 'codex',
        email: 'other@example.test',
      },
    ];
    const result = accountWorkspaces(
      account,
      [
        { id: 'personal-id', kind: 'personal', name: 'Personal' },
        { id: 'team-id', kind: 'team', name: 'Workspace' },
      ],
      files
    );
    expect(result.map(({ id, plan, credential }) => [id, plan, credential?.disabled])).toEqual([
      ['personal-id', 'plus', false],
      ['team-id', 'team', true],
    ]);
  });

  test('shows a connected workspace even when discovery is unavailable', () => {
    const result = accountWorkspaces(account, undefined, [
      {
        name: 'connected.json',
        type: 'codex',
        email: account.email,
        id_token: { chatgpt_account_id: 'connected-id', plan_type: 'pro' },
      },
    ]);
    expect(result).toHaveLength(1);
    expect(result[0].plan).toBe('pro');
  });

  test('retains discovered plan when the saved credential omits it', () => {
    const result = accountWorkspaces(account, [
      { id: 'team-id', kind: 'team', name: 'Team', plan_type: 'team' },
    ], [{
      name: 'team.json', type: 'codex', email: account.email,
      id_token: { chatgpt_account_id: 'team-id' },
    }]);
    expect(result[0].plan).toBe('team');
  });

  test('does not mistake the account email for a workspace name', () => {
    const result = accountWorkspaces(account, undefined, [{
      name: 'connected.json', type: 'codex', email: account.email, label: account.email,
      id_token: { chatgpt_account_id: 'team-id', plan_type: 'team' },
    }]);
    expect(result[0].label).toBe('team-id');
  });

  test('finds recent activity in the server ten-minute bucket format', () => {
    const buckets = Array.from({ length: 20 }, (_, index) => ({
      time: '14:00-14:10', success: index === 17 ? 1 : 0, failed: 0,
    }));
    expect(recentAccountActivityMinutes({ name: 'team.json', recentRequests: buckets })).toBe(30);
  });

  test('verification queue retains waiting credential targets alongside account prompts', () => {
    const credential: AuthFileItem = {
      name: 'team.json', type: 'codex', email: account.email, authIndex: 'team-auth',
      id_token: { chatgpt_account_id: 'team-id', plan_type: 'team' },
    };
    const waitingCredential = {
      id: 'credential-wait', action: 'login' as const, email: account.email,
      workspace: 'team-id', state: 'waiting' as const, prompt_type: 'totp' as const,
    };
    const second = { ...account, email: 'second@example.test' };
    const waitingAccount = {
      id: 'account-wait', action: 'status' as const, email: second.email,
      state: 'waiting' as const, prompt_type: 'email_otp' as const,
    };
    const targets = collectVerificationTargets([account, second], {}, [credential],
      { 'team-auth': waitingCredential }, { [second.email]: waitingAccount });
    expect(targets.map(({ email, workspace, authIndex, snapshot }) =>
      [email, workspace, authIndex, snapshot?.id])).toEqual([
      [account.email, 'team-id', 'team-auth', 'credential-wait'],
      [second.email, undefined, undefined, 'account-wait'],
    ]);
  });

  test('verification queue includes a discovered workspace without a credential', () => {
    const targets = collectVerificationTargets([account], {
      [account.email]: { status: { active: true }, workspaces: [
        { id: 'team-id', kind: 'team', name: 'Team', plan_type: 'team' },
      ] },
    }, [], {}, {});
    expect(targets.map(({ workspace, authIndex }) => [workspace, authIndex]))
      .toEqual([['team-id', undefined]]);
  });

  test('verification queue preserves workspace identity after a failed activation', () => {
    const snapshot = {
      id: 'failed-workspace', action: 'login' as const, email: account.email,
      workspace: 'team-id', state: 'error' as const, error_code: 'session_rejected',
    };
    const targets = collectVerificationTargets([account], {
      [account.email]: { status: { active: true }, workspaces: [
        { id: 'team-id', kind: 'team', name: 'Team', plan_type: 'team' },
      ] },
    }, [], {}, { [account.email]: snapshot });
    expect(targets.map(({ workspace, snapshot: previous }) => [workspace, previous?.id]))
      .toEqual([['team-id', snapshot.id]]);
  });
});
