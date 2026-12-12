import { beforeAll, expect, test } from 'bun:test';
import { createElement, type ComponentProps } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ChallengeProgress } from '@/features/oauth/components/CodexOperationDialog';
import i18n from '@/i18n';

beforeAll(async () => {
  await i18n.changeLanguage('en');
});

const props: ComponentProps<typeof ChallengeProgress> = {
  operation: 'add',
  error: 'Could not discover this account’s workspaces.',
  challenge: { id: 'challenge-1', action: 'add', email: 'user@example.test', state: 'done' },
  email: 'user@example.test',
  workspace: '',
  workspaceChoices: [],
  answer: '',
  busy: false,
  remainingAccounts: 0,
  queueTotal: 0,
  queueResult: null,
  passwordCheck: null,
  onClose: () => {},
  onSkip: () => {},
  onSetPassword: () => {},
  onEmailChange: () => {},
  onAnswerChange: () => {},
  onStart: () => {},
  onSubmitAnswer: () => {},
  onResendCode: () => {},
};

test('a finished sign-in is not called completed when workspace discovery fails', () => {
  const markup = renderToStaticMarkup(createElement(ChallengeProgress, props));

  expect(markup).toContain('Failed');
  expect(markup).not.toContain('Completed');
  expect(markup).toContain('Restart sign-in');
});

test('a finished sign-in without a follow-up error is completed', () => {
  const markup = renderToStaticMarkup(createElement(ChallengeProgress, { ...props, error: '' }));

  expect(markup).toContain('Completed');
  expect(markup).not.toContain('Restart sign-in');
});
