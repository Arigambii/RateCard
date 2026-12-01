import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import type { Session } from '@supabase/supabase-js';
import { supabase } from './src/lib/supabase';

type ApplicationUser = {
  id: string;
  status: string;
  created_at: string;
};

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [account, setAccount] = useState<ApplicationUser | null>(null);

  const [initialising, setInitialising] = useState(true);
  const [accountLoading, setAccountLoading] = useState(false);
  const [loading, setLoading] = useState(false);

  const [mode, setMode] = useState<'login' | 'register'>('login');

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [message, setMessage] = useState('');
  const [success, setSuccess] = useState(false);

  // Restore the existing authentication session.
  useEffect(() => {
    let mounted = true;

    const { data: { subscription } } =
      supabase.auth.onAuthStateChange((_event, currentSession) => {
        if (mounted) {
          setSession(currentSession);
          setInitialising(false);
        }
      });

    supabase.auth.getSession()
      .then(({ data, error }) => {
        if (!mounted) return;

        if (error) {
          setMessage(error.message);
        }

        setSession(data.session);
        setInitialising(false);
      })
      .catch((error) => {
        if (!mounted) return;

        setMessage(String(error));
        setInitialising(false);
      });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, []);

  // Retrieve the application account.
  const userId = session?.user.id;

  useEffect(() => {
    let mounted = true;

    setAccount(null);

    if (!userId) {
      setAccountLoading(false);
      return;
    }

    async function loadAccount() {
      setAccountLoading(true);

      try {
        const { data, error } = await supabase
          .from('users')
          .select('id, status, created_at')
          .eq('auth_subject', userId)
          .single();

        if (!mounted) return;

        if (error || !data) {
          setMessage(
            error?.message || 'Unable to retrieve your RateCard account.'
          );
          return;
        }

        if (data.status !== 'active') {
          setMessage('Your account is not active.');
          return;
        }

        setAccount(data);

      } catch (error) {
        if (mounted) {
          setMessage(String(error));
        }
      } finally {
        if (mounted) {
          setAccountLoading(false);
        }
      }
    }

    void loadAccount();

    return () => {
      mounted = false;
    };
  }, [userId]);

  // Handle login and registration.
  async function handleAuthentication() {
    setMessage('');
    setSuccess(false);

    if (!email.trim() || !password) {
      setMessage('Please enter your email address and password.');
      return;
    }

    if (mode === 'register') {
      if (password.length < 12) {
        setMessage('Password must contain at least 12 characters.');
        return;
      }

      if (password !== confirmPassword) {
        setMessage('Passwords do not match.');
        return;
      }
    }

    setLoading(true);

    try {
      if (mode === 'login') {
        const { error } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });

        if (error) throw error;

      } else {
        const { data, error } = await supabase.auth.signUp({
          email: email.trim(),
          password,
        });

        if (error) throw error;

        if (!data.session) {
          setSuccess(true);
          setMessage(
            'Check your email to complete registration.'
          );
        }
      }

      setPassword('');
      setConfirmPassword('');

    } catch (error) {
      setSuccess(false);
      setMessage(
        error instanceof Error ? error.message : String(error)
      );
    } finally {
      setLoading(false);
    }
  }

  // Sign out.
  async function handleLogout() {
    setLoading(true);
    setMessage('');
    setSuccess(false);

    try {
      const { error } = await supabase.auth.signOut({
        scope: 'local',
      });

      if (error) throw error;

      setSession(null);
      setAccount(null);
      setEmail('');
      setPassword('');
      setConfirmPassword('');
      setMode('login');

    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : String(error)
      );
    } finally {
      setLoading(false);
    }
  }

  function switchMode() {
    setMode(mode === 'login' ? 'register' : 'login');
    setMessage('');
    setSuccess(false);
    setPassword('');
    setConfirmPassword('');
  }

  // Initial loading screen.
  if (initialising) {
    return (
      <View style={styles.loadingScreen}>
        <ActivityIndicator size="large" color="#183e2e" />
        <Text style={styles.description}>
          Loading RateCard...
        </Text>
      </View>
    );
  }

  // Authenticated dashboard.
  if (session) {
    return (
      <ScrollView
        style={styles.screen}
        contentContainerStyle={styles.dashboardContent}
      >
        <StatusBar barStyle="dark-content" />

        <View style={styles.header}>
          <Text style={styles.brand}>RateCard.</Text>

          <Pressable
            onPress={handleLogout}
            disabled={loading}
            style={styles.logoutButton}
          >
            <Text style={styles.logoutText}>
              {loading ? 'Signing out...' : 'Sign out'}
            </Text>
          </Pressable>
        </View>

        {accountLoading && (
          <ActivityIndicator size="large" color="#183e2e" />
        )}

        {message !== '' && (
          <Text style={styles.error}>{message}</Text>
        )}

        {account && (
          <>
            <Text style={styles.eyebrow}>
              YOUR PROFESSIONAL NETWORK
            </Text>

            <Text style={styles.title}>
              Welcome to RateCard.
            </Text>

            <Text style={styles.description}>
              Your professional journey starts here.
            </Text>

            <View style={styles.card}>
              <Text style={styles.cardHeading}>
                Account information
              </Text>

              <Text style={styles.label}>Email address</Text>
              <Text style={styles.value}>
                {session.user.email}
              </Text>

              <Text style={styles.label}>
                Application user ID
              </Text>
              <Text selectable style={styles.value}>
                {account.id}
              </Text>

              <Text style={styles.label}>Account status</Text>
              <Text style={styles.activeStatus}>Active</Text>

              <Text style={styles.label}>Member since</Text>
              <Text style={styles.value}>
                {new Date(account.created_at).toLocaleDateString()}
              </Text>
            </View>

            <View style={styles.card}>
              <Text style={styles.cardHeading}>
                Your professional identity
              </Text>

              <Text style={styles.description}>
                Your profile, portfolio, services and
                professional connections will live here.
              </Text>

              <Text style={styles.footer}>
                Profile creation is coming in the next
                development sprint.
              </Text>
            </View>
          </>
        )}
      </ScrollView>
    );
  }

  // Login and registration interface.
  return (
    <KeyboardAvoidingView
      style={styles.screen}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <StatusBar barStyle="dark-content" />

      <ScrollView
        contentContainerStyle={styles.authContent}
        keyboardShouldPersistTaps="handled"
      >
        <Text style={styles.brand}>RateCard.</Text>

        <Text style={styles.eyebrow}>
          THE INDEPENDENT ECONOMY
        </Text>

        <Text style={styles.title}>
          {mode === 'login'
            ? 'Welcome back.'
            : 'Build your network.'}
        </Text>

        <Text style={styles.description}>
          {mode === 'login'
            ? 'Sign in to your professional network.'
            : 'Your professional identity starts here.'}
        </Text>

        <View style={styles.card}>

          <Text style={styles.label}>Email address</Text>

          <TextInput
            style={styles.input}
            value={email}
            onChangeText={setEmail}
            placeholder="you@example.com"
            placeholderTextColor="#858d88"
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="email"
            editable={!loading}
          />

          <Text style={styles.label}>Password</Text>

          <TextInput
            style={styles.input}
            value={password}
            onChangeText={setPassword}
            placeholder={
              mode === 'register'
                ? 'At least 12 characters'
                : 'Enter your password'
            }
            placeholderTextColor="#858d88"
            secureTextEntry
            autoCapitalize="none"
            autoComplete={
              mode === 'login'
                ? 'current-password'
                : 'new-password'
            }
            editable={!loading}
          />

          {mode === 'register' && (
            <>
              <Text style={styles.label}>
                Confirm password
              </Text>

              <TextInput
                style={styles.input}
                value={confirmPassword}
                onChangeText={setConfirmPassword}
                placeholder="Confirm your password"
                placeholderTextColor="#858d88"
                secureTextEntry
                autoCapitalize="none"
                editable={!loading}
              />
            </>
          )}

          <Pressable
            onPress={handleAuthentication}
            disabled={loading}
            accessibilityRole="button"
            style={[
              styles.button,
              loading && { opacity: 0.6 },
            ]}
          >
            {loading ? (
              <ActivityIndicator color="#ffffff" />
            ) : (
              <Text style={styles.buttonText}>
                {mode === 'login'
                  ? 'Sign in'
                  : 'Create account'}
              </Text>
            )}
          </Pressable>

          {message !== '' && (
            <Text
              accessibilityLiveRegion="polite"
              style={success ? styles.success : styles.error}
            >
              {message}
            </Text>
          )}

          <Pressable
            onPress={switchMode}
            disabled={loading}
            style={styles.switchButton}
          >
            <Text style={styles.switchText}>
              {mode === 'login'
                ? "Don't have an account? Create account"
                : 'Already have an account? Sign in'}
            </Text>
          </Pressable>

        </View>

        <Text style={styles.footer}>
          Discover people. Build relationships.
          Create opportunities.
        </Text>

        <Text style={styles.version}>
          Development build 0.1.0
        </Text>

      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: '#f6f5ef',
  },
  loadingScreen: {
    flex: 1,
    backgroundColor: '#f6f5ef',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 20,
  },
  authContent: {
    padding: 24,
    paddingTop: 80,
    paddingBottom: 50,
  },
  dashboardContent: {
    padding: 24,
    paddingTop: 70,
    paddingBottom: 50,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 24,
    marginBottom: 30,
    borderBottomWidth: 1,
    borderBottomColor: '#d3d8d0',
  },
  brand: {
    fontSize: 28,
    fontWeight: '700',
    color: '#18241e',
  },
  eyebrow: {
    fontSize: 11,
    letterSpacing: 1.5,
    fontWeight: '700',
    color: '#435b4c',
    marginTop: 36,
  },
  title: {
    fontSize: 42,
    lineHeight: 48,
    letterSpacing: -1.5,
    fontWeight: '600',
    color: '#18241e',
    marginVertical: 18,
  },
  description: {
    fontSize: 16,
    lineHeight: 24,
    color: '#526258',
  },
  card: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#d3d8d0',
    borderRadius: 16,
    padding: 22,
    marginTop: 28,
  },
  cardHeading: {
    fontSize: 21,
    fontWeight: '600',
    color: '#18241e',
    marginBottom: 20,
  },
  label: {
    fontSize: 14,
    fontWeight: '500',
    color: '#526258',
    marginBottom: 8,
  },
  input: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#d3d8d0',
    borderRadius: 8,
    padding: 14,
    fontSize: 16,
    color: '#18241e',
    marginBottom: 20,
  },
  button: {
    backgroundColor: '#183e2e',
    padding: 16,
    borderRadius: 8,
    alignItems: 'center',
    minHeight: 50,
  },
  buttonText: {
    color: '#ffffff',
    fontSize: 16,
    fontWeight: '600',
  },
  logoutButton: {
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderWidth: 1,
    borderColor: '#183e2e',
    borderRadius: 8,
  },
  logoutText: {
    color: '#183e2e',
    fontWeight: '600',
  },
  switchButton: {
    marginTop: 24,
    alignItems: 'center',
  },
  switchText: {
    fontSize: 14,
    color: '#183e2e',
    fontWeight: '600',
    textAlign: 'center',
  },
  value: {
    fontSize: 15,
    color: '#18241e',
    marginBottom: 20,
  },
  activeStatus: {
    color: '#15803d',
    fontWeight: '600',
    marginBottom: 20,
  },
  error: {
    fontSize: 14,
    lineHeight: 20,
    color: '#b91c1c',
    marginTop: 18,
  },
  success: {
    fontSize: 14,
    lineHeight: 20,
    color: '#15803d',
    marginTop: 18,
  },
  footer: {
    color: '#526258',
    fontSize: 13,
    lineHeight: 20,
    marginTop: 28,
  },
  version: {
    color: '#858d88',
    fontSize: 11,
    marginTop: 20,
  },
});