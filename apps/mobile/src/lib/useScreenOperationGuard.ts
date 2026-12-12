import { useCallback, useLayoutEffect, useState } from 'react';
import { AppState } from 'react-native';
import { useIsFocused, useNavigation } from '@react-navigation/native';
import { useAuth } from '../context/AuthContext';
import { supabase } from './supabase';
import { assertSessionScope } from './sessionScope';
import {
  createScreenOperationGuard,
  type ScreenOperation,
} from './screenOperationGuard';

export function useScreenOperationGuard() {
  const { session, workspaceInteractive } = useAuth();
  const focused = useIsFocused();
  const navigation = useNavigation();

  const [guard] = useState(createScreenOperationGuard);

  const userId = session?.user.id;
  const accessToken = session?.access_token;

  const interactive = Boolean(
    focused &&
    workspaceInteractive &&
    userId &&
    accessToken
  );

  useLayoutEffect(() => {
    const appSubscription = AppState.addEventListener(
      'change',
      state => {
        if (state !== 'active') {
          guard.invalidate();
        }
      }
    );

    const unsubscribeBlur = navigation.addListener(
      'blur',
      () => guard.invalidate()
    );

    const {
      data: { subscription: authSubscription },
    } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (
        event === 'SIGNED_OUT' ||
        nextSession?.user.id !== userId ||
        nextSession?.access_token !== accessToken
      ) {
        guard.invalidate();
      }
    });

    guard.synchronise(
      userId && accessToken
        ? { userId, accessToken }
        : null,
      interactive &&
        AppState.currentState === 'active' &&
        navigation.isFocused()
    );

    return () => {
      guard.invalidate();
      appSubscription.remove();
      unsubscribeBlur();
      authSubscription.unsubscribe();
    };
  }, [
    guard,
    navigation,
    interactive,
    userId,
    accessToken,
  ]);

  const isCurrent = useCallback(
    (operation: ScreenOperation | null): operation is ScreenOperation =>
      AppState.currentState === 'active' &&
      navigation.isFocused() &&
      guard.isCurrent(operation),
    [guard, navigation]
  );

  const capture = useCallback((): ScreenOperation | null => {
    const operation = guard.capture();
    return isCurrent(operation) ? operation : null;
  }, [guard, isCurrent]);

  const verify = useCallback(
    async (operation: ScreenOperation): Promise<void> => {
      if (!isCurrent(operation)) {
        throw new Error(
          'This operation is no longer authorised. Please try again.'
        );
      }

      await assertSessionScope(operation.scope);

      if (!isCurrent(operation)) {
        throw new Error(
          'This operation is no longer authorised. Please try again.'
        );
      }
    },
    [isCurrent]
  );

  return {
    interactive,
    capture,
    isCurrent,
    verify,
  };
}