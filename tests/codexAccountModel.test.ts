import { describe, expect, test } from 'bun:test';
import { accountWorkspaces } from '../src/features/oauth/codexAccountModel';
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
});
