import {
  createContext,
  useContext,
  useEffect,
  useState,
  useCallback,
  type ReactNode,
} from 'react';

import { AppState } from 'react-native';
import {
  transitionWorkspaceLifecycle,
  invalidateWorkspaceEligibility,
  canInteractWithWorkspace,
} from '../lib/workspaceLifecycle';
import type { Session, User } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import {
  assertSessionScope,
  createScopedSupabase,
} from '../lib/sessionScope';

export type AccountStatus =
  | 'active'
  | 'suspended'
  | 'deactivated'
  | 'unknown';

type Account = {
  id: string;
  status: AccountStatus;
  created_at: string;
};

type Eligibility = {
  subject: string;
  token: string;
  revision: number;
  account: Account | null;
  error: string | null;
};

type AuthContextValue = {
  session: Session | null;
  user: User | null;
  account: Account | null;
  accountStatus: AccountStatus;
  initialising: boolean;
  checkingEligibility: boolean;
  previouslyVerifiedActive: boolean;
  eligible: boolean;
  applicationActive: boolean;
  workspaceInteractive: boolean;
  error: string | null;
  eligibilityError: string | null;
  refreshEligibility: () => void;
  signOut: () => Promise<void>;
};

const AuthContext =
  createContext<AuthContextValue | undefined>(undefined);

function getErrorMessage(error: unknown): string {
  if (
    error &&
    typeof error === 'object' &&
    'message' in error
  ) {
    return String(error.message);
  }

  return String(error);
}

export function AuthProvider({
  children,
}: {
  children: ReactNode;
}) {
  const [session, setSession] =
    useState<Session | null>(null);

  const [initialising, setInitialising] =
    useState(true);

  const [error, setError] =
    useState<string | null>(null);

  const [eligibility, setEligibility] =
    useState<Eligibility | null>(null);

  const [lifecycle, setLifecycle] = useState(() => ({
    applicationActive: AppState.currentState === 'active',
    revision: 0,
  }));

  const { applicationActive, revision } = lifecycle;

  const refreshEligibility = useCallback(() => {
    setLifecycle(invalidateWorkspaceEligibility);
  }, []);

  useEffect(() => {
    let mounted = true;
    let authEventReceived = false;

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange(
      (_event, currentSession) => {
        if (!mounted) return;

        authEventReceived = true;
        setSession(currentSession);
        setError(null);
        setInitialising(false);

        if (!currentSession) {
          setEligibility(null);
        }
      }
    );

    async function restoreSession() {
      try {
        const { data, error: sessionError } =
          await supabase.auth.getSession();

        if (sessionError) throw sessionError;

        if (mounted && !authEventReceived) {
          setSession(data.session);
        }
      } catch (restoreError) {
        if (mounted && !authEventReceived) {
          setSession(null);
          setError(getErrorMessage(restoreError));
        }
      } finally {
        if (mounted) {
          setInitialising(false);
        }
      }
    }

    void restoreSession();

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, []);

  const subject = session?.user.id;
  const token = session?.access_token;

  // Foreground visibility and eligibility invalidation
  // must occur within the same state transition.

  useEffect(() => {
    function updateApplicationState(active: boolean) {
      setLifecycle(previous =>
        transitionWorkspaceLifecycle(previous, active)
      );
    }

    const subscription = AppState.addEventListener(
      'change',
      state => {
        updateApplicationState(state === 'active');
      }
    );

    updateApplicationState(
      AppState.currentState === 'active'
    );

    return () => subscription.remove();
  }, []);

  // Retrieve account eligibility outside the auth callback.

  useEffect(() => {
    if (!subject || !token) {
      console.log('[AUTH] Missing session credentials');
      return;
    }

    let cancelled = false;
    const controller = new AbortController();

    const authSubject = subject;
    const accessToken = token;

    const timeout = setTimeout(
      () => {
        console.warn('[AUTH] Account verification timed out');
        controller.abort();
      },
      15000
    );

    async function checkAccount() {
      console.log('[AUTH] Starting account verification', {
        revision,
        timestamp: new Date().toISOString(),
      });
      try {
        const scope = Object.freeze({
          userId: authSubject,
          accessToken,
        });

        await assertSessionScope(scope);

        if (cancelled) return;

        if (controller.signal.aborted) {
          throw new Error('Account verification timed out.');
        }

        const client = createScopedSupabase(scope);

        const { data, error: accountError } =
          await client
            .from('users')
            .select('id, status, created_at')
            .eq('auth_subject', authSubject)
            .abortSignal(controller.signal)
            .single();

        console.log('[AUTH] Account query completed', {
          status: data?.status,
          error: accountError?.message,
          code: accountError?.code,
        });

        await assertSessionScope(scope);

        if (cancelled) return;

        if (controller.signal.aborted) {
          throw new Error('Account verification timed out.');
        }

        if (accountError) throw accountError;

        if (!data) {
          throw new Error('Account record not found.');
        }

        const status = data.status;

        if (
          status !== 'active' &&
          status !== 'suspended' &&
          status !== 'deactivated'
        ) {
          throw new Error('Unrecognised account status.');
        }

        if (cancelled) return;

        setEligibility({
          subject: authSubject,
          token: accessToken,
          revision,
          account: {
            id: data.id,
            status,
            created_at: data.created_at,
          },
          error: null,
        });
      } catch (verificationError) {
        console.error(
          '[AUTH] Verification failed:',
          getErrorMessage(verificationError)
        );
        if (cancelled) return;

        setEligibility({
          subject: authSubject,
          token: accessToken,
          revision,
          account: null,
          error: 'Unable to verify your account. Please try again.',
        });
      } finally {
        clearTimeout(timeout);
      }
    }

    void checkAccount();

    return () => {
      cancelled = true;
      clearTimeout(timeout);
      controller.abort();
    };
  }, [subject, token, revision]);

  // Never reuse an eligibility result from another session.

  const currentEligibility =
    session &&
    eligibility &&
    eligibility.subject === subject &&
    eligibility.token === token &&
    eligibility.revision === revision
      ? eligibility
      : null;

  const previouslyVerifiedActive =
    Boolean(
      session &&
      eligibility &&
      eligibility.subject === subject &&
      eligibility.account?.status === 'active' &&
      !eligibility.error
    );

  const account = currentEligibility?.account ?? null;

  const accountStatus: AccountStatus =
    account?.status ?? 'unknown';

  const checkingEligibility =
    Boolean(session && !currentEligibility);

  const eligible =
    Boolean(session) &&
    !initialising &&
    !checkingEligibility &&
    accountStatus === 'active';

  const workspaceInteractive =
    canInteractWithWorkspace(applicationActive, eligible);

  async function signOut(): Promise<void> {
    const { error: signOutError } =
      await supabase.auth.signOut({
        scope: 'local',
      });

    if (signOutError) {
      throw signOutError;
    }

    setSession(null);
    setEligibility(null);
  }

  return (
    <AuthContext.Provider
      value={{
        session,
        user: session?.user ?? null,
        account,
        accountStatus,
        initialising,
        checkingEligibility,
        previouslyVerifiedActive,
        eligible,
        applicationActive,
        workspaceInteractive,
        error,
        eligibilityError:
          currentEligibility?.error ?? null,
        refreshEligibility,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);

  if (!context) {
    throw new Error(
      'useAuth must be used within AuthProvider.'
    );
  }

  return context;
}
