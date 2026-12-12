import {
  ActivityIndicator,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import {
  NavigationContainer,
  DefaultTheme,
} from '@react-navigation/native';

import {
  createNativeStackNavigator,
} from '@react-navigation/native-stack';

import { StatusBar } from 'expo-status-bar';

import { useAuth } from '../context/AuthContext';

import type {
  RootStackParamList,
} from '../types/navigation';

import AuthScreen from '../screens/AuthScreen';
import AccountRestrictedScreen from '../screens/AccountRestrictedScreen';
import WorkspaceNavigator from './WorkspaceNavigator';

const Stack =
  createNativeStackNavigator<RootStackParamList>();

const RateCardTheme = {
  ...DefaultTheme,
  colors: {
    ...DefaultTheme.colors,
    primary: '#183e2e',
    background: '#f6f5ef',
    card: '#ffffff',
    text: '#18241e',
    border: '#d3d8d0',
    notification: '#183e2e',
  },
};

function LoadingScreen({
  message,
}: {
  message: string;
}) {
  return (
    <View style={styles.loadingScreen}>
      <StatusBar style="dark" />

      <Text style={styles.brand}>
        RateCard.
      </Text>

      <ActivityIndicator
        size="large"
        color="#183e2e"
      />

      <Text style={styles.description}>
        {message}
      </Text>
    </View>
  );
}

export default function RootNavigator() {
  const {
    session,
    initialising,
    checkingEligibility,
    previouslyVerifiedActive,
    eligible,
    applicationActive,
    workspaceInteractive,
  } = useAuth();

  if (initialising) {
    return (
      <LoadingScreen
        message="Restoring your session..."
      />
    );
  }

  const backgroundVerification =
    Boolean(
      session &&
      checkingEligibility &&
      previouslyVerifiedActive
    );

  const keepWorkspace =
    eligible || backgroundVerification;

  const applicationInactive =
    !applicationActive;

  const workspaceConcealed =
    Boolean(
      session &&
      keepWorkspace &&
      !workspaceInteractive
    );

  // New sessions must complete eligibility verification
  // before the authenticated workspace is mounted.

  if (
    session &&
    checkingEligibility &&
    !previouslyVerifiedActive
  ) {
    return (
      <LoadingScreen
        message="Verifying your account..."
      />
    );
  }

  // Failed verification or restricted account:
  // remove the authenticated workspace.

  if (session && !keepWorkspace) {
    return <AccountRestrictedScreen />;
  }

  return (
    <View style={styles.root}>
      <View
        style={styles.root}
        pointerEvents={
          workspaceConcealed
            ? 'none'
            : 'auto'
        }
        accessibilityElementsHidden={
          workspaceConcealed
        }
        importantForAccessibility={
          workspaceConcealed
            ? 'no-hide-descendants'
            : 'auto'
        }
      >
        <NavigationContainer theme={RateCardTheme}>
          <Stack.Navigator
            screenOptions={{
              headerShown: false,
              animation: 'none',
              contentStyle: {
                backgroundColor: '#f6f5ef',
              },
            }}
          >
            {session && keepWorkspace ? (
              <Stack.Screen
                key={session.user.id}
                navigationKey={session.user.id}
                name="Workspace"
                component={WorkspaceNavigator}
              />
            ) : (
              <Stack.Screen
                name="Authentication"
                component={AuthScreen}
              />
            )}
          </Stack.Navigator>
        </NavigationContainer>
      </View>

      {workspaceConcealed && (
        <View
          style={styles.verificationOverlay}
          accessibilityViewIsModal
          onStartShouldSetResponder={() => true}
        >
          {!applicationInactive && (
            <View style={styles.verificationCard}>
              <ActivityIndicator
                size="small"
                color="#183e2e"
              />

              <Text style={styles.verificationText}>
                Verifying your account...
              </Text>
            </View>
          )}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#f6f5ef',
  },
  verificationOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: '#f6f5ef',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 9999,
    elevation: 9999,
  },
  verificationCard: {
    backgroundColor: '#ffffff',
    borderColor: '#d3d8d0',
    borderWidth: 1,
    borderRadius: 16,
    paddingVertical: 24,
    paddingHorizontal: 28,
    alignItems: 'center',
    gap: 16,
  },
  verificationText: {
    color: '#183e2e',
    fontSize: 14,
    fontWeight: '600',
  },
  loadingScreen: {
    flex: 1,
    backgroundColor: '#f6f5ef',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
    gap: 20,
  },
  brand: {
    color: '#18241e',
    fontSize: 32,
    fontWeight: '700',
    letterSpacing: -1.2,
  },
  description: {
    color: '#526258',
    fontSize: 15,
    lineHeight: 23,
    textAlign: 'center',
  },
});
