import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { authFilesApi } from '@/services/api';
import { codexAutologinApi, type ChallengeAction, type ChallengeSnapshot } from '@/services/api/codexAutologin';
import { getErrorMessage } from '@/utils/helpers';
import { accountWorkspaces, codexCredentialWorkspaceID, organizeCodexAccounts,
  type VerificationTarget } from '../codexAccountModel';
import { CodexActiveAccounts } from './CodexActiveAccounts';
import { CodexPendingAccounts } from './CodexPendingAccounts';
import { useCodexAccountCatalog } from './useCodexAccountCatalog';
import { CodexAccountAuxDialogs } from './CodexAccountAuxDialogs';
import { CodexOperationDialog, type AccountOperation, type QueueResult } from './CodexOperationDialog';
import { useCodexAccountMaintenance } from './useCodexAccountMaintenance';
import styles from './CodexAccounts.module.scss';

type WorkspaceTarget = { id: string; authIndex?: string };

export function CodexAccounts({ onAvailabilityChange, addRequest = 0 }:
  { onAvailabilityChange?: (available: boolean) => void; addRequest?: number }) {
  const { t } = useTranslation();
  const [error, setError] = useState('');
  const [catalogError, setCatalogError] = useState('');
  const { available, accounts, details, credentials, setCredentials, background,
    backgroundAccounts, quotas, loading, load } = useCodexAccountCatalog(setCatalogError, onAvailabilityChange);
  const [operation, setOperation] = useState<AccountOperation | null>(null);
  const [email, setEmail] = useState('');
  const [workspace, setWorkspace] = useState('');
  const [challenge, setChallenge] = useState<ChallengeSnapshot | null>(null);
  const [answer, setAnswer] = useState('');
  const [busy, setBusy] = useState(false);
  const { updating, deleteEmail, setDeleteEmail, totp, setTotp, remove, showTotp, toggleCredential } =
    useCodexAccountMaintenance(t, setError, setBusy, setCredentials, load);
  const [remainingAccounts, setRemainingAccounts] = useState(0);
  const [queueTotal, setQueueTotal] = useState(0);
  const [queueResult, setQueueResult] = useState<QueueResult | null>(null);
  const [passwordCheck, setPasswordCheck] = useState<'checking' | 'saved' | 'not_saved' | 'unconfirmed' | null>(null);
  const [pollRetry, setPollRetry] = useState(0);
  const queuedWorkspaces = useRef<WorkspaceTarget[]>([]);
  const queuedAccounts = useRef<VerificationTarget[]>([]);
  const queueSize = useRef(0);
  const queueCounts = useRef<QueueResult>({ completed: 0, skipped: 0, entries: [] });
  const completedWorkspaceIDs = useRef(new Set<string>());
  const workspaceResultDetails = useRef(new Map<string, { name: string; plan?: string }>());
  const dialogRun = useRef(0);
  const activeManualID = useRef('');
  const attachedBackgroundID = useRef('');
  const manualTargetAuthIndex = useRef('');
  const manualFreshSession = useRef(false);
  const completedChallengeIDs = useRef(new Set<string>());

  const beginVerification = useCallback(async (target: VerificationTarget, run: number) => {
    const snapshot = target.snapshot?.state === 'waiting' ? target.snapshot : undefined;
    const action = target.workspace ? 'login' : snapshot?.action === 'login' ? 'login' : 'repair';
    setOperation(action);
    setEmail(target.email);
    setWorkspace(target.workspace || '');
    attachedBackgroundID.current = snapshot?.id || '';
    manualTargetAuthIndex.current = target.authIndex || '';
    const known = details[target.email]?.workspaces?.find((item) => item.id === target.workspace);
    if (known && target.workspace) workspaceResultDetails.current.set(target.workspace, {
      name: known.name || known.kind || target.workspace, plan: known.plan_type,
    });
    setChallenge(null);
    setAnswer('');
    setError('');
    if (snapshot) {
      setChallenge(snapshot);
      return;
    }
    try {
      const next = await codexAutologinApi.start({
        action: target.workspace ? 'login' : 'add',
        email: target.email,
        workspace: target.workspace,
        target_auth_index: target.authIndex,
        fresh_session: target.snapshot?.error_code === 'session_rejected',
      });
      if (run !== dialogRun.current) {
        void codexAutologinApi.cancel(next.id);
        return;
      }
      setChallenge(next);
    } catch (cause) {
      if (run === dialogRun.current)
        setError(getErrorMessage(cause, t('codex_accounts.challenge_error')));
    }
  }, [details, t]);

  const continueQueuedAccount = useCallback(async (
    run: number, outcome: 'completed' | 'skipped'
  ): Promise<boolean> => {
    queuedWorkspaces.current = [];
    if (queueSize.current || completedWorkspaceIDs.current.size) {
      queueCounts.current[outcome] += 1;
      const ids = [...completedWorkspaceIDs.current];
      queueCounts.current.entries.push({ email, outcome, workspaces: ids.length,
        workspaceDetails: ids.map((id) => workspaceResultDetails.current.get(id) || { name: id }),
      });
    }
    completedWorkspaceIDs.current.clear();
    workspaceResultDetails.current.clear();
    const next = queuedAccounts.current.shift();
    if (!next) {
      if (queueCounts.current.entries.length)
        setQueueResult({ ...queueCounts.current, entries: [...queueCounts.current.entries] });
      return false;
    }
    setRemainingAccounts(queuedAccounts.current.length);
    await beginVerification(next, run);
    return true;
  }, [beginVerification, email]);

  const finishChallenge = useCallback(
    async (next: ChallengeSnapshot, run: number) => {
      if (run !== dialogRun.current) {
        if (next.state === 'running' || next.state === 'waiting') void codexAutologinApi.cancel(next.id);
        return;
      }
      if (next.state !== 'done') {
        setChallenge(next);
        return;
      }
      if (completedChallengeIDs.current.has(next.id)) return;
      completedChallengeIDs.current.add(next.id);
      if (operation === 'save_password') {
        let result: 'saved' | 'not_saved' | 'unconfirmed';
        try {
          const saved = await codexAutologinApi.accounts();
          if (run !== dialogRun.current) return;
          result = saved.accounts.some((account) => account.email.toLowerCase() === email.toLowerCase() &&
            account.has_password) ? 'saved' : 'not_saved';
        } catch {
          result = 'unconfirmed';
        }
        setChallenge(next);
        await load();
        if (run === dialogRun.current) setPasswordCheck(result);
        return;
      }
      if (operation === 'add' || operation === 'repair' || operation === 'password' ||
        operation === 'enroll') {
        let targets: WorkspaceTarget[];
        try {
          const discovered = await codexAutologinApi.workspaces(email);
          if (run !== dialogRun.current) return;
          if (!discovered.workspaces.length) throw new Error(t('codex_accounts.workspace_discovery_failed'));
          for (const item of discovered.workspaces) workspaceResultDetails.current.set(item.id, {
            name: item.name || item.kind || item.id, plan: item.plan_type,
          });
          targets = discovered.workspaces.map((item): WorkspaceTarget | null => {
            const existing = credentials.find((file) =>
              file.email?.toLowerCase() === email.toLowerCase() &&
              codexCredentialWorkspaceID(file) === item.id
            );
            if (!item.id || existing?.disabled) return null;
            return { id: item.id, authIndex: existing?.authIndex ? String(existing.authIndex) : undefined };
          }).filter((item): item is WorkspaceTarget => item !== null);
          if (!targets.length) {
            setChallenge(next);
            void continueQueuedAccount(run, 'completed');
            void load();
            return;
          }
        } catch {
          setError(t('codex_accounts.workspace_discovery_failed'));
          setChallenge(next);
          void load();
          return;
        }
        queuedWorkspaces.current = targets.slice(1);
        setOperation('login');
        setWorkspace(targets[0].id);
        manualTargetAuthIndex.current = targets[0].authIndex || '';
        try {
          const first = await codexAutologinApi.start({ action: 'login', email, workspace: targets[0].id,
            ...(targets[0].authIndex ? { target_auth_index: targets[0].authIndex } : {}),
          });
          if (run !== dialogRun.current) { void codexAutologinApi.cancel(first.id); return; }
          setChallenge(first);
        } catch (cause) {
          setError(getErrorMessage(cause, t('codex_accounts.challenge_error')));
          setChallenge(next);
          void load();
        }
        return;
      }
      if (operation === 'login' && queuedWorkspaces.current.length) {
        if (workspace) completedWorkspaceIDs.current.add(workspace);
        const target = queuedWorkspaces.current[0];
        setWorkspace(target.id);
        manualTargetAuthIndex.current = target.authIndex || '';
        try {
          const following = await codexAutologinApi.start({
            action: 'login',
            email,
            workspace: target.id,
            ...(target.authIndex ? { target_auth_index: target.authIndex } : {}),
          });
          if (run !== dialogRun.current) { void codexAutologinApi.cancel(following.id); return; }
          queuedWorkspaces.current.shift();
          setChallenge(following);
        } catch (cause) {
          setError(getErrorMessage(cause, t('codex_accounts.challenge_error')));
          setChallenge(next);
          void load();
        }
        return;
      }
      if (operation === 'login' && workspace) completedWorkspaceIDs.current.add(workspace);
      if (await continueQueuedAccount(run, 'completed')) {
        void load();
        return;
      }
      setChallenge(next);
      void load();
    },
    [continueQueuedAccount, credentials, email, load, operation, t, workspace]
  );

  useEffect(() => () => {
    dialogRun.current += 1;
    if (activeManualID.current && activeManualID.current !== attachedBackgroundID.current)
      void codexAutologinApi.cancel(activeManualID.current);
  }, []);

  useEffect(() => {
    if (challenge?.state === 'done' && !completedChallengeIDs.current.has(challenge.id))
      void finishChallenge(challenge, dialogRun.current);
  }, [challenge, finishChallenge]);

  useEffect(() => {
    activeManualID.current = challenge && (challenge.state === 'running' || challenge.state === 'waiting')
      ? challenge.id : '';
  }, [challenge]);

  useEffect(() => {
    if (!challenge || !['running', 'waiting'].includes(challenge.state)) return;
    const run = dialogRun.current;
    const timer = window.setTimeout(async () => {
      try {
        const next = await codexAutologinApi.challenge(challenge.id);
        if (run === dialogRun.current && challenge.id === next.id) {
          setError('');
          setPollRetry(0);
          await finishChallenge(next, run);
        }
      } catch (cause) {
        if (run === dialogRun.current) {
          setError(getErrorMessage(cause, t('codex_accounts.challenge_error')));
          setPollRetry((value) => value + 1);
        }
      }
    }, pollRetry ? 3000 : challenge.state === 'waiting' ? 3000 : 750);
    return () => window.clearTimeout(timer);
  }, [challenge, finishChallenge, t, pollRetry]);

  const open = useCallback((next: AccountOperation, accountEmail = '', workspaceID = '') => {
    dialogRun.current += 1;
    attachedBackgroundID.current = '';
    manualTargetAuthIndex.current = '';
    manualFreshSession.current = false;
    setOperation(next);
    setEmail(accountEmail);
    setWorkspace(workspaceID);
    queuedWorkspaces.current = [];
    queuedAccounts.current = [];
    queueSize.current = 0;
    queueCounts.current = { completed: 0, skipped: 0, entries: [] };
    completedWorkspaceIDs.current.clear();
    completedChallengeIDs.current.clear();
    workspaceResultDetails.current.clear();
    setQueueResult(null);
    setPasswordCheck(next === 'save_password' ? 'checking' : null);
    setRemainingAccounts(0);
    setQueueTotal(0);
    setAnswer('');
    setChallenge(null);
    setError('');
  }, []);

  const handledAddRequest = useRef(0);
  useEffect(() => {
    if (addRequest <= handledAddRequest.current) return;
    handledAddRequest.current = addRequest;
    open('add');
  }, [addRequest, open]);

  const close = () => {
    dialogRun.current += 1;
    if (challenge && challenge.id !== attachedBackgroundID.current && ['running', 'waiting'].includes(challenge.state)) {
      void codexAutologinApi.cancel(challenge.id);
    }
    setOperation(null);
    queuedWorkspaces.current = [];
    queuedAccounts.current = [];
    queueSize.current = 0;
    queueCounts.current = { completed: 0, skipped: 0, entries: [] };
    completedWorkspaceIDs.current.clear();
    completedChallengeIDs.current.clear();
    workspaceResultDetails.current.clear();
    setQueueResult(null);
    setPasswordCheck(null);
    setRemainingAccounts(0);
    setQueueTotal(0);
    setChallenge(null);
    activeManualID.current = '';
    attachedBackgroundID.current = '';
    manualTargetAuthIndex.current = '';
    setAnswer('');
    void load();
  };

  const start = async (requestedOperation = operation, requestedEmail = email,
    requestedWorkspace = workspace, preserveQueue = false, freshSession = false) => {
    if (!requestedOperation || !requestedEmail.trim()) return;
    const run = dialogRun.current;
    const action: ChallengeAction =
      requestedOperation === 'enroll' || requestedOperation === 'password' ||
      requestedOperation === 'repair' || requestedOperation === 'save_password'
        ? 'add' : requestedOperation;
    setBusy(true);
    if (requestedOperation === 'save_password') setPasswordCheck('checking');
    setError('');
    try {
      let workspaceTargets: WorkspaceTarget[] = [{ id: requestedWorkspace }];
      if (requestedWorkspace === '__all__') {
        const account = accounts.find((item) => item.email === requestedEmail);
        if (!account) throw new Error(t('codex_accounts.load_error'));
        const visible = accountWorkspaces(account, details[requestedEmail]?.workspaces, credentials);
        const disabled = visible.filter((item) => item.credential?.disabled);
        for (const item of disabled) {
          const file = item.credential;
          if (!file) continue;
          await authFilesApi.setStatus(file.name, false, String(file.authIndex ?? '') || undefined);
        }
        workspaceTargets = visible.filter((item) => !item.credential).map((item) => ({ id: item.id }));
        if (!workspaceTargets.length) {
          await load();
          setOperation(null);
          return;
        }
      }
      if (!preserveQueue) queuedWorkspaces.current = action === 'login' ? workspaceTargets.slice(1) : [];
      if (action === 'login') setWorkspace(workspaceTargets[0]?.id || '');
      for (const target of workspaceTargets) {
        const known = details[requestedEmail]?.workspaces?.find((item) => item.id === target.id);
        if (known) workspaceResultDetails.current.set(target.id, {
          name: known.name || known.kind || target.id, plan: known.plan_type,
        });
      }
      const next = await codexAutologinApi.start({
        action,
        email: requestedEmail.trim(),
        enable_2fa: requestedOperation === 'enroll',
        add_password: requestedOperation === 'password',
        workspace: workspaceTargets[0]?.id || undefined,
        fresh_session: freshSession,
        ...(manualTargetAuthIndex.current ? {
          target_auth_index: manualTargetAuthIndex.current,
        } : {}),
      });
      if (run !== dialogRun.current) { void codexAutologinApi.cancel(next.id); return; }
      if (preserveQueue && queuedWorkspaces.current[0]?.id === workspaceTargets[0]?.id)
        queuedWorkspaces.current.shift();
      setChallenge(next);
    } catch (cause) {
      if (run === dialogRun.current)
        setError(getErrorMessage(cause, t('codex_accounts.challenge_error')));
    } finally {
      if (run === dialogRun.current) setBusy(false);
    }
  };

  const submitAnswer = async (value = answer) => {
    if (!challenge?.prompt_id) return;
    const run = dialogRun.current;
    setBusy(true);
    try {
      const next = await codexAutologinApi.answer(challenge.id, challenge.prompt_id, value);
      if (run !== dialogRun.current) { void codexAutologinApi.cancel(next.id); return; }
      setAnswer('');
      await finishChallenge(next, run);
    } catch (cause) {
      if (run === dialogRun.current)
        setError(getErrorMessage(cause, t('codex_accounts.challenge_error')));
    } finally {
      if (run === dialogRun.current) setBusy(false);
    }
  };

  const workspaceChoices = details[email]?.workspaces ?? [];
  const { orderedAccounts, pendingTargets, undiscoveredAccounts } = organizeCodexAccounts(
    accounts, details, credentials, background, backgroundAccounts);
  const selectPendingAccount = (accountEmail: string) => {
    const snapshot = pendingTargets.find((target) =>
      target.email === accountEmail && !target.workspace)?.snapshot;
    if (snapshot?.state !== 'waiting') {
      open('repair', accountEmail);
      const fresh = snapshot?.error_code === 'session_rejected';
      manualFreshSession.current = fresh;
      void start('repair', accountEmail, '', false, fresh);
      return;
    }
    dialogRun.current += 1;
    attachedBackgroundID.current = snapshot.id;
    manualTargetAuthIndex.current = '';
    setOperation('repair');
    setEmail(accountEmail);
    setWorkspace('');
    setAnswer('');
    setError('');
    setChallenge(snapshot);
  };

  const continueAll = () => {
    const [first, ...remaining] = pendingTargets;
    if (!first) return;
    open('repair', first.email, first.workspace || '');
    queuedAccounts.current = remaining;
    queueSize.current = pendingTargets.length;
    queueCounts.current = { completed: 0, skipped: 0, entries: [] };
    completedWorkspaceIDs.current.clear();
    setQueueResult(null);
    setRemainingAccounts(remaining.length);
    setQueueTotal(pendingTargets.length);
    void beginVerification(first, dialogRun.current);
  };
  const skipVerification = () => {
    if (challenge && (challenge.state === 'running' || challenge.state === 'waiting') &&
      challenge.id !== attachedBackgroundID.current)
      void codexAutologinApi.cancel(challenge.id);
    dialogRun.current += 1;
    queuedWorkspaces.current = [];
    void continueQueuedAccount(dialogRun.current, 'skipped');
  };

  if (!available && !loading) return null;

  return (
    <section className={styles.section} aria-labelledby="codex-accounts-title">
      <div className={styles.heading}>
        <div>
          <h2 id="codex-accounts-title" tabIndex={-1}>{t('codex_accounts.title')}</h2>
          <p>{t('codex_accounts.description')}</p>
        </div>
        <div className={styles.actions}>
          {pendingTargets.length > 1 && <Button variant="secondary" size="sm" onClick={continueAll}>
            {t('codex_accounts.continue_all', { count: pendingTargets.length })}
          </Button>}
        </div>
      </div>
      {(error || catalogError) && !operation && !deleteEmail && !totp && (
        <p className={styles.error} role="alert">
          {error || catalogError}
        </p>
      )}
      {loading && !accounts.length ? <p>{t('common.loading')}</p> : null}
      {!loading && !accounts.length ? <p>{t('codex_accounts.empty')}</p> : null}
      {accounts.length > 0 && <div className={styles.list}>
        <CodexActiveAccounts
          accounts={orderedAccounts}
          details={details}
          credentials={credentials}
          background={background}
          backgroundAccounts={backgroundAccounts}
          quotas={quotas}
          updating={updating}
          onStart={(next, accountEmail, workspaceID = '', targetAuthIndex = '', freshSession = false) => {
            open(next, accountEmail, workspaceID);
            manualTargetAuthIndex.current = targetAuthIndex;
            void start(next, accountEmail, workspaceID, false, freshSession);
          }}
          onAttach={(accountEmail, snapshot, targetAuthIndex) => {
            dialogRun.current += 1;
            attachedBackgroundID.current = snapshot.id;
            manualTargetAuthIndex.current = targetAuthIndex;
            setOperation(snapshot.action === 'login' ? 'login'
              : targetAuthIndex || snapshot.workspace ? 'status' : 'repair');
            setEmail(accountEmail);
            setWorkspace(snapshot.workspace || '');
            setAnswer('');
            setError('');
            setChallenge(snapshot);
          }}
          onOpen={(next, accountEmail) => open(next, accountEmail)}
          onToggle={(file) => void toggleCredential(file)}
          onShowCode={(accountEmail) => void showTotp(accountEmail)}
          onDelete={setDeleteEmail}
        />
        <CodexPendingAccounts
          accounts={undiscoveredAccounts}
          targets={pendingTargets}
          onContinue={selectPendingAccount}
          onPassword={(accountEmail) => open('password', accountEmail)}
          onDelete={setDeleteEmail}
        />
      </div>}
      <CodexOperationDialog
        operation={operation}
        error={error}
        challenge={challenge}
        email={email}
        workspace={workspace}
        workspaceChoices={workspaceChoices}
        answer={answer}
        busy={busy}
        remainingAccounts={remainingAccounts}
        queueTotal={queueTotal}
        queueResult={queueResult}
        passwordCheck={passwordCheck}
        onSkip={skipVerification}
        onSetPassword={() => {
          dialogRun.current += 1;
          setOperation('password');
          setChallenge(null);
          setError('');
        }}
        onClose={close}
        onEmailChange={setEmail}
        onAnswerChange={setAnswer}
        onStart={() => void start(operation, email, workspace, Boolean(challenge),
          challenge?.error_code === 'session_rejected' || manualFreshSession.current)}
        onSubmitAnswer={() => void submitAnswer()}
        onResendCode={() => void submitAnswer('')}
      />
      <CodexAccountAuxDialogs
        deleteEmail={deleteEmail}
        totp={totp}
        error={error}
        busy={busy}
        onDeleteCancel={() => setDeleteEmail('')}
        onRemove={() => void remove()}
        onTotpClose={() => setTotp(null)}
        onTotpRefresh={(value) => void showTotp(value)}
      />
    </section>
  );
}
