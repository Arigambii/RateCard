import { useState } from 'react';

import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../context/AuthContext';

export default function AccountRestrictedScreen() {
  const {
    accountStatus,
    eligibilityError,
    refreshEligibility,
    signOut,
  } = useAuth();

  const [signingOut, setSigningOut] = useState(false);
  const [error, setError] = useState('');

  const title =
    accountStatus === 'suspended'
      ? 'Account suspended.'
      : accountStatus === 'deactivated'
        ? 'Account deactivated.'
        : 'Unable to verify account.';

  const description =
    accountStatus === 'suspended'
      ? 'Your professional workspace cannot be accessed until your account is reactivated.'
      : accountStatus === 'deactivated'
        ? 'Your RateCard account is currently deactivated.'
        : 'We could not confirm your account eligibility. Please check your connection and try again.';

  async function handleSignOut() {
    if (signingOut) return;

    setSigningOut(true);
    setError('');

    try {
      await signOut();
    } catch {
      setError('Unable to sign out. Please try again.');
    } finally {
      setSigningOut(false);
    }
  }

  return (
    <SafeAreaView style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.brand}>RateCard.</Text>

        <Text style={styles.eyebrow}>
          ACCOUNT ACCESS
        </Text>

        <Text style={styles.title}>{title}</Text>

        <Text style={styles.description}>
          Your RateCard workspace is currently unavailable.
        </Text>

        <View style={styles.card}>
          <Text style={styles.label}>ACCOUNT STATUS</Text>

          <Text style={styles.status}>
            {accountStatus === 'unknown'
              ? 'Unverified'
              : accountStatus.charAt(0).toUpperCase() +
                accountStatus.slice(1)}
          </Text>

          <Text style={styles.description}>
            {description}
          </Text>

          {eligibilityError && (
            <Text style={styles.error}>
              {eligibilityError}
            </Text>
          )}
        </View>

        <Pressable
          accessibilityRole="button"
          disabled={signingOut}
          onPress={refreshEligibility}
          style={styles.primaryButton}
        >
          <Text style={styles.primaryText}>
            Check account status
          </Text>
        </Pressable>

        <Pressable
          accessibilityRole="button"
          disabled={signingOut}
          onPress={handleSignOut}
          style={styles.secondaryButton}
        >
          <Text style={styles.secondaryText}>
            {signingOut ? 'Signing out...' : 'Sign out'}
          </Text>
        </Pressable>

        {error !== '' && (
          <Text style={styles.error}>{error}</Text>
        )}

        <Text style={styles.footer}>
          RateCard. | The independent economy
        </Text>
      </ScrollView>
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
    paddingTop: 48,
    paddingBottom: 40,
  },
  brand: {
    color: '#183e2e',
    fontSize: 28,
    fontWeight: '700',
    marginBottom: 48,
  },
  eyebrow: {
    color: '#435b4c',
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.5,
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
    marginVertical: 24,
  },
  label: {
    color: '#526258',
    fontSize: 11,
    fontWeight: '600',
    letterSpacing: 1,
  },
  status: {
    color: '#a16207',
    fontSize: 20,
    fontWeight: '600',
    marginVertical: 14,
  },
  primaryButton: {
    backgroundColor: '#183e2e',
    padding: 16,
    borderRadius: 8,
    alignItems: 'center',
    minHeight: 50,
  },
  primaryText: {
    color: '#ffffff',
    fontWeight: '600',
    fontSize: 15,
  },
  secondaryButton: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#183e2e',
    borderRadius: 8,
    padding: 16,
    alignItems: 'center',
    marginTop: 12,
  },
  secondaryText: {
    color: '#183e2e',
    fontWeight: '600',
    fontSize: 15,
  },
  error: {
    color: '#b91c1c',
    fontSize: 14,
    lineHeight: 21,
    marginTop: 16,
  },
  footer: {
    color: '#526258',
    fontSize: 12,
    textAlign: 'center',
    marginTop: 40,
  },
});
