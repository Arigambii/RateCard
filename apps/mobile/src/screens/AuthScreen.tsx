import { useState } from 'react';

import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { SafeAreaView } from 'react-native-safe-area-context';

import { supabase } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';

type AuthMode = 'login' | 'register';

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

export default function AuthScreen() {
  const { error: sessionError } = useAuth();

  const [authMode, setAuthMode] =
    useState<AuthMode>('login');

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  const [authBusy, setAuthBusy] = useState(false);
  const [authMessage, setAuthMessage] = useState('');
  const [authSuccess, setAuthSuccess] = useState(false);

  async function handleAuthentication() {
    if (authBusy) return;

    setAuthMessage('');
    setAuthSuccess(false);

    const normalisedEmail =
      email.trim().toLowerCase();

    if (!normalisedEmail || !password) {
      setAuthMessage(
        'Email address and password are required.'
      );
      return;
    }

    if (
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(
        normalisedEmail
      )
    ) {
      setAuthMessage('Enter a valid email address.');
      return;
    }

    if (
      authMode === 'register' &&
      password.length < 12
    ) {
      setAuthMessage(
        'Your password must contain at least 12 characters.'
      );
      return;
    }

    setAuthBusy(true);

    try {
      if (authMode === 'login') {
        const { error } =
          await supabase.auth.signInWithPassword({
            email: normalisedEmail,
            password,
          });

        if (error) throw error;

        setPassword('');

      } else {
        const { data, error } =
          await supabase.auth.signUp({
            email: normalisedEmail,
            password,
          });

        if (error) throw error;

        setPassword('');

        if (!data.session) {
          setAuthSuccess(true);
          setAuthMessage(
            'Account created. Check your email to confirm your registration.'
          );
          setAuthMode('login');
        }
      }

    } catch (error) {
      setAuthMessage(getErrorMessage(error));
    } finally {
      setAuthBusy(false);
    }
  }

  function switchAuthMode() {
    setAuthMode(
      authMode === 'login'
        ? 'register'
        : 'login'
    );

    setPassword('');
    setAuthMessage('');
    setAuthSuccess(false);
  }

  return (
    <SafeAreaView style={styles.screen}>
      <KeyboardAvoidingView
        style={styles.screen}
        behavior={
          Platform.OS === 'ios'
            ? 'padding'
            : undefined
        }
      >
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.content}
        >
          <Text style={styles.brand}>
            RateCard.
          </Text>

          <Text style={styles.eyebrow}>
            THE INDEPENDENT ECONOMY
          </Text>

          <Text style={styles.title}>
            {authMode === 'login'
              ? 'Welcome back.'
              : 'Build your professional identity.'}
          </Text>

          <Text style={styles.description}>
            Discover people. Build relationships.
            Create opportunities.
          </Text>

          <View style={styles.card}>
            <Text style={styles.cardHeading}>
              {authMode === 'login'
                ? 'Sign in'
                : 'Create an account'}
            </Text>

            <Text style={styles.label}>
              Email address
            </Text>

            <TextInput
              style={styles.input}
              value={email}
              onChangeText={setEmail}
              placeholder="you@example.com"
              placeholderTextColor="#858d88"
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="email"
              keyboardType="email-address"
              editable={!authBusy}
              accessibilityLabel="Email address"
            />

            <Text style={styles.label}>
              Password
            </Text>

            <TextInput
              style={styles.input}
              value={password}
              onChangeText={setPassword}
              placeholder="Your password"
              placeholderTextColor="#858d88"
              secureTextEntry
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete={
                authMode === 'login'
                  ? 'current-password'
                  : 'new-password'
              }
              editable={!authBusy}
              accessibilityLabel="Password"
            />

            {authMode === 'register' && (
              <Text style={styles.helper}>
                Minimum 12 characters.
              </Text>
            )}

            <Pressable
              onPress={handleAuthentication}
              disabled={authBusy}
              accessibilityRole="button"
              accessibilityState={{
                disabled: authBusy,
                busy: authBusy,
              }}
              style={[
                styles.primaryButton,
                authBusy && styles.disabledButton,
              ]}
            >
              {authBusy ? (
                <ActivityIndicator color="#ffffff" />
              ) : (
                <Text style={styles.primaryButtonText}>
                  {authMode === 'login'
                    ? 'Sign in'
                    : 'Create account'}
                </Text>
              )}
            </Pressable>

            {authMessage !== '' ? (
              <Text
                accessibilityLiveRegion="polite"
                style={
                  authSuccess
                    ? styles.successMessage
                    : styles.errorMessage
                }
              >
                {authMessage}
              </Text>
            ) : sessionError ? (
              <Text style={styles.errorMessage}>
                {sessionError}
              </Text>
            ) : null}

            <Pressable
              disabled={authBusy}
              onPress={switchAuthMode}
              accessibilityRole="button"
              style={styles.switchButton}
            >
              <Text style={styles.linkText}>
                {authMode === 'login'
                  ? 'New to RateCard? Create an account'
                  : 'Already have an account? Sign in'}
              </Text>
            </Pressable>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: '#f6f5ef',
  },
  content: {
    flexGrow: 1,
    padding: 24,
    paddingTop: 40,
    paddingBottom: 40,
  },
  brand: {
    color: '#18241e',
    fontSize: 28,
    fontWeight: '700',
  },
  eyebrow: {
    color: '#435b4c',
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.5,
    marginTop: 18,
  },
  title: {
    color: '#18241e',
    fontSize: 38,
    lineHeight: 44,
    fontWeight: '600',
    letterSpacing: -1.2,
    marginVertical: 16,
  },
  description: {
    color: '#526258',
    fontSize: 15,
    lineHeight: 23,
  },
  card: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#d3d8d0',
    borderRadius: 16,
    padding: 22,
    marginTop: 24,
  },
  cardHeading: {
    color: '#18241e',
    fontSize: 20,
    fontWeight: '600',
    marginBottom: 20,
  },
  label: {
    color: '#526258',
    fontSize: 13,
    fontWeight: '500',
    marginTop: 16,
    marginBottom: 8,
  },
  input: {
    color: '#18241e',
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#d3d8d0',
    borderRadius: 8,
    padding: 14,
    fontSize: 16,
  },
  primaryButton: {
    backgroundColor: '#183e2e',
    borderRadius: 8,
    padding: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 22,
    minHeight: 50,
  },
  primaryButtonText: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '600',
  },
  disabledButton: {
    opacity: 0.6,
  },
  helper: {
    color: '#526258',
    fontSize: 12,
    lineHeight: 19,
    marginTop: 12,
  },
  switchButton: {
    paddingVertical: 18,
    alignItems: 'center',
  },
  linkText: {
    color: '#183e2e',
    fontSize: 13,
    fontWeight: '600',
    textAlign: 'center',
  },
  successMessage: {
    color: '#15803d',
    backgroundColor: '#f0fdf4',
    borderRadius: 8,
    padding: 16,
    marginTop: 16,
    fontSize: 14,
    lineHeight: 21,
  },
  errorMessage: {
    color: '#b91c1c',
    backgroundColor: '#fef2f2',
    borderRadius: 8,
    padding: 16,
    marginTop: 16,
    fontSize: 14,
    lineHeight: 21,
  },
});