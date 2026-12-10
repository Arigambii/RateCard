import HomeProfileAvatar from '../components/HomeProfileAvatar';
import VerificationBadge from '../components/VerificationBadge';
import {
  normalizeVerificationTier,
  type VerificationTier,
} from '../lib/verification';
import { useEffect, useState } from 'react';

import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { StatusBar } from 'expo-status-bar';

import { supabase } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';

import {
  useIsFocused,
} from '@react-navigation/native';

import type {
  BottomTabScreenProps,
} from '@react-navigation/bottom-tabs';

import type {
  WorkspaceTabParamList,
} from '../types/navigation';

type Props = BottomTabScreenProps<
  WorkspaceTabParamList,
  'Home'
>;

type Account = {
  id: string;
  status: string;
  created_at: string;
};

type Identity = {
  id: string;
  handle: string;
  display_name: string;
  bio: string | null;
  status: string;
  audience: string;
};

type ProfessionalProfile = {
  identity_id: string;
  headline: string | null;
  city: string | null;
  country_code: string | null;
  availability: string;
};


export default function DashboardScreen({
  navigation,
}: Props) {
  const { session, signOut } = useAuth();
  const isFocused = useIsFocused();
  const [account, setAccount] =
    useState<Account | null>(null);

  const [identity, setIdentity] =
    useState<Identity | null>(null);

  const [verificationTier, setVerificationTier] =
    useState<VerificationTier>("none");

  const [profile, setProfile] =
    useState<ProfessionalProfile | null>(null);

  const [categoryCount, setCategoryCount] =
    useState(0);

  const [dashboardLoading, setDashboardLoading] =
    useState(true);

  const [dashboardError, setDashboardError] =
    useState('');

  const [dashboardMessage, setDashboardMessage] =
    useState('');

  const [signingOut, setSigningOut] =
    useState(false);

  const [refreshKey, setRefreshKey] =
    useState(0);

  const userId = session?.user.id;

  // Retrieve dashboard data.

  useEffect(() => {
    if (!userId || !isFocused) {
      return;
    }

    let mounted = true;

    async function loadDashboard() {
      setDashboardLoading(true);
      setDashboardError('');
      setDashboardMessage('');

      setAccount(null);
      setIdentity(null);
      setVerificationTier('none');
      setProfile(null);
      setCategoryCount(0);

      try {
        const {
          data: { user },
          error: authError,
        } = await supabase.auth.getUser();

        if (authError || !user) {
          throw new Error('Please sign in again.');
        }

        const {
          data: accountData,
          error: accountError,
        } = await supabase
          .from('users')
          .select('id, status, created_at')
          .eq('auth_subject', user.id)
          .single();

        if (accountError || !accountData) {
          throw new Error(
            'Unable to retrieve your RateCard account.'
          );
        }

        if (accountData.status !== 'active') {
          throw new Error(
            'Your RateCard account is not active.'
          );
        }

        if (!mounted) return;

        setAccount(accountData);

        // Retrieve professional profile.

        const {
          data: profileData,
          error: profileError,
        } = await supabase
          .from('individual_profiles')
          .select('*')
          .eq('user_id', accountData.id)
          .maybeSingle();

        if (profileError) throw profileError;

        if (!mounted) return;

        if (profileData) {
          const {
            data: identityData,
            error: identityError,
          } = await supabase
            .from('identities')
            .select(
              'id, handle, display_name, bio, status, audience'
            )
            .eq('id', profileData.identity_id)
            .single();

          if (identityError) throw identityError;

          const {
            count,
            error: categoryError,
          } = await supabase
            .from('identity_categories')
            .select('*', {
              count: 'exact',
              head: true,
            })
            .eq(
              'identity_id',
              profileData.identity_id
            );

          if (categoryError) throw categoryError;

          if (!mounted) return;

          setProfile(profileData);
          const {
            data: verificationData,
            error: verificationError,
          } = await supabase.rpc(
            'get_my_identity_verification',
            {
              p_identity_id: identityData.id,
            }
          );

          if (!mounted) return;

          setVerificationTier(
            verificationError
              ? 'none'
              : normalizeVerificationTier(
                  verificationData
                )
          );

          setIdentity(identityData);
          setCategoryCount(count || 0);
        }

      } catch (error) {
        if (mounted) {
          setDashboardError(
            getErrorMessage(error)
          );
        }
      } finally {
        if (mounted) {
          setDashboardLoading(false);
        }
      }
    }

    void loadDashboard();

    return () => {
      mounted = false;
    };

  }, [userId, isFocused, refreshKey]);

  // Sign out.

  async function handleLogout() {
    if (signingOut) return;

    setSigningOut(true);
    setDashboardMessage('');

    try {
      await signOut();
    } catch (error) {
      setDashboardMessage(
        getErrorMessage(error)
      );
    } finally {
      setSigningOut(false);
    }
  }
  // Navigation.

  function openProfileEditor() {
    if (!account || account.status !== 'active') {
      return;
    }

    navigation.navigate('Profile', {
      screen: 'EditProfile',
    });
  }
  // Open the public professional profile.

  function openPublicProfile() {
    if (!identity) return;

    if (
      identity.status !== 'published' ||
      identity.audience !== 'public'
    ) {
      return;
    }

    navigation.navigate('Profile', {
      screen: 'PublicProfile',
      params: {
        handle: identity.handle,
        returnTo: 'Home',
      },
      initial: false,
    });
  }

  // Profile completeness.

  function getCompleteness(): number {
    if (!identity || !profile) return 0;

    const fields = [
      Boolean(identity.handle),
      Boolean(identity.display_name?.trim()),
      Boolean(profile.headline?.trim()),
      Boolean(identity.bio?.trim()),
      Boolean(profile.city?.trim()),
      Boolean(profile.country_code?.trim()),
      categoryCount > 0,
      Boolean(profile.availability),
    ];

    return Math.round(
      (fields.filter(Boolean).length /
        fields.length) * 100
    );
  }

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

  function getInitials(name: string): string {
    return name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) =>
        part.charAt(0).toUpperCase()
      )
      .join('');
  }

  function getAvailability(value: string): string {
    switch (value) {
      case 'available':
        return 'Available for work';

      case 'open_to_collaborations':
        return 'Open to collaborations';

      case 'unavailable':
        return 'Currently unavailable';

      default:
        return 'Not specified';
    }
  }

  function getProfileStatus(): string {
    if (!identity) return 'Not created';

    if (identity.status === 'archived') {
      return 'Archived';
    }

    if (identity.status === 'published') {
      return identity.audience === 'public'
        ? 'Public'
        : 'Published - private';
    }

    return 'Private draft';
  }

  const completeness = getCompleteness();

  const isPublic =
    identity?.status === 'published' &&
    identity?.audience === 'public';

  const modules = [
    {
      number: '01',
      name: 'Portfolio',
      description:
        'Showcase your projects and creative work.',
    },
    {
      number: '02',
      name: 'Campaigns',
      description:
        'Manage your commercial collaborations.',
    },
    {
      number: '03',
      name: 'Rate card',
      description:
        'Define your services and professional pricing.',
    },
    {
      number: '04',
      name: 'Discover',
      description:
        'Find entrepreneurs, creatives and brands.',
    },
    {
      number: '05',
      name: 'Network',
      description:
        'Build meaningful professional relationships.',
    },
    {
      number: '06',
      name: 'Messages',
      description:
        'Communicate with your professional network.',
    },
  ];

  if (!session) {
    return null;
  }
  // Dashboard loading screen.

  if (dashboardLoading) {
    return (
      <View style={styles.loadingScreen}>

        <StatusBar style="dark" />

        <ActivityIndicator
          size="large"
          color="#183e2e"
        />

        <Text style={styles.description}>
          Loading your professional workspace...
        </Text>

      </View>
    );
  }

  // Main professional dashboard.

  return (
    <View style={styles.screen}>
      <StatusBar style="dark" />

      <ScrollView
        contentContainerStyle={styles.content}
      >

        <View style={styles.header}>

          <Text style={styles.brand}>
            RateCard.
          </Text>

          <Pressable
            onPress={handleLogout}
            disabled={signingOut}
            style={styles.secondaryButton}
          >
            <Text style={styles.secondaryButtonText}>
              {signingOut
                ? 'Signing out...'
                : 'Sign out'}
            </Text>
          </Pressable>

        </View>

        {dashboardError !== '' ? (
          <View style={styles.card}>

            <Text style={styles.cardHeading}>
              Unable to load workspace
            </Text>

            <Text style={styles.errorMessage}>
              {dashboardError}
            </Text>

            <Pressable
              onPress={() =>
                setRefreshKey(
                  (previous) => previous + 1
                )
              }
              style={styles.primaryButton}
            >
              <Text style={styles.primaryButtonText}>
                Try again
              </Text>
            </Pressable>

          </View>
        ) : (
          <>

            <Text style={styles.eyebrow}>
              YOUR PROFESSIONAL WORKSPACE
            </Text>

            <Text style={styles.title}>
              {identity
                ? `Welcome back, ${
                    identity.display_name.split(' ')[0]
                  }.`
                : 'Welcome to RateCard.'}
            </Text>

            <Text style={styles.description}>
              Discover people. Build relationships.
              Create opportunities.
            </Text>

            {/* Professional identity */}

            <View style={styles.card}>

              <Text style={styles.cardHeading}>
                Your professional identity
              </Text>

              {identity && profile ? (
                <>

                  <View style={styles.profileSummary}>

                    <HomeProfileAvatar
  key={identity.id}
  identityId={identity.id}
  displayName={identity.display_name}
  initials={getInitials(identity.display_name)}
  size={70}
/>

                    <View style={styles.profileDetails}>

                      <View
  style={{
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
  }}
>
  <Text style={styles.profileName}>
    {identity.display_name}
  </Text>
  <VerificationBadge
    tier={verificationTier}
    size={22}
  />
</View>

                      <Text style={styles.handle}>
                        @{identity.handle}
                      </Text>

                      <Text style={styles.profileHeadline}>
                        {profile.headline ||
                          'No professional headline'}
                      </Text>

                    </View>

                  </View>

                  <Text style={styles.location}>
                    {[
                      profile.city,
                      profile.country_code,
                    ]
                      .filter(Boolean)
                      .join(', ')}
                  </Text>

                  <Text style={styles.availability}>
                    {getAvailability(
                      profile.availability
                    )}
                  </Text>

                  <View style={styles.divider} />

                  <View style={styles.statusRow}>

                    <Text style={styles.smallLabel}>
                      Profile status
                    </Text>

                    <View
                      style={[
                        styles.badge,
                        isPublic &&
                          styles.publicBadge,
                      ]}
                    >
                      <Text
                        style={[
                          styles.badgeText,
                          isPublic &&
                            styles.publicBadgeText,
                        ]}
                      >
                        {getProfileStatus()}
                      </Text>
                    </View>

                  </View>

                  <View style={styles.completenessRow}>

                    <Text style={styles.smallLabel}>
                      Basic profile completeness
                    </Text>

                    <Text style={styles.percentage}>
                      {completeness}%
                    </Text>

                  </View>

                  <View
                    style={styles.progressTrack}
                    accessibilityRole="progressbar"
                    accessibilityValue={{
                      min: 0,
                      max: 100,
                      now: completeness,
                    }}
                  >
                    <View
                      style={[
                        styles.progressFill,
                        {
                          width: `${completeness}%`,
                        },
                      ]}
                    />
                  </View>

                  <Pressable
                    onPress={openProfileEditor}
                    style={styles.primaryButton}
                  >
                    <Text style={styles.primaryButtonText}>
                      Edit profile
                    </Text>
                  </Pressable>

                  {isPublic && (
                    <Pressable
                      onPress={openPublicProfile}
                      style={styles.secondaryButtonFull}
                    >
                      <Text
                        style={styles.secondaryButtonText}
                      >
                        View public profile
                      </Text>
                    </Pressable>
                  )}

                  {isPublic && (
                    <Text style={styles.helper}>
                      Your professional profile is
                      publicly accessible.
                    </Text>
                  )}

                </>
              ) : (
                <>

                  <Text style={styles.emptyHeading}>
                    Introduce yourself to the world.
                  </Text>

                  <Text style={styles.description}>
                    Create your professional identity,
                    showcase your capabilities and
                    establish your presence within
                    the RateCard network.
                  </Text>

                  <Pressable
                    onPress={openProfileEditor}
                    style={styles.primaryButton}
                  >
                    <Text style={styles.primaryButtonText}>
                      Create your profile
                    </Text>
                  </Pressable>

                  <Text style={styles.helper}>
                    Your profile remains private until
                    you choose to publish it.
                  </Text>

                </>
              )}

            </View>

            {/* Account information */}

            <View style={styles.card}>

              <Text style={styles.cardHeading}>
                Account information
              </Text>

              <Text style={styles.label}>
                Email address
              </Text>

              <Text style={styles.value}>
                {session.user.email}
              </Text>

              <Text style={styles.label}>
                Account status
              </Text>

              <Text style={styles.activeStatus}>
                Active
              </Text>

              <Text style={styles.label}>
                Member since
              </Text>

              <Text style={styles.value}>
                {account
                  ? new Date(
                      account.created_at
                    ).toLocaleDateString()
                  : ''}
              </Text>

              <Text style={styles.label}>
                Professional classifications
              </Text>

              <Text style={styles.value}>
                {categoryCount}
              </Text>

            </View>

            {/* Workspace modules */}

            <Text style={styles.sectionHeading}>
              Your workspace
            </Text>

            <Text style={styles.description}>
              Everything you need to build and manage
              your professional presence.
            </Text>

            {modules.map((module) => (
              <View
                key={module.name}
                style={styles.moduleCard}
              >

                <View style={styles.moduleTop}>

                  <View style={styles.moduleIcon}>
                    <Text style={styles.moduleNumber}>
                      {module.number}
                    </Text>
                  </View>

                  <Text style={styles.comingSoon}>
                    Coming soon
                  </Text>

                </View>

                <Text style={styles.moduleHeading}>
                  {module.name}
                </Text>

                <Text style={styles.description}>
                  {module.description}
                </Text>

              </View>
            ))}

          </>
        )}

        {dashboardMessage !== '' && (
          <Text style={styles.errorMessage}>
            {dashboardMessage}
          </Text>
        )}

        <View style={styles.footer}>
          <Text style={styles.helper}>
            RateCard. | Development build 0.1.0
          </Text>
        </View>

      </ScrollView>
    </View>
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
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
    gap: 20,
  },
  content: {
    padding: 24,
    paddingTop: 70,
    paddingBottom: 60,
  },
  authContent: {
    flexGrow: 1,
    padding: 24,
    paddingTop: 100,
    paddingBottom: 50,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: '#d3d8d0',
    paddingBottom: 24,
    marginBottom: 30,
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
  secondaryButton: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#183e2e',
    borderRadius: 8,
    paddingVertical: 12,
    paddingHorizontal: 16,
    alignItems: 'center',
  },
  secondaryButtonFull: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#183e2e',
    borderRadius: 8,
    padding: 15,
    alignItems: 'center',
    marginTop: 12,
  },
  secondaryButtonText: {
    color: '#183e2e',
    fontSize: 14,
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
  switchAuthButton: {
    paddingVertical: 18,
    alignItems: 'center',
  },
  linkText: {
    color: '#183e2e',
    fontSize: 13,
    fontWeight: '600',
    textAlign: 'center',
  },
  profileSummary: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
  },
  avatar: {
    width: 70,
    height: 70,
    borderRadius: 35,
    backgroundColor: '#dce7df',
    justifyContent: 'center',
    alignItems: 'center',
  },
  avatarText: {
    color: '#183e2e',
    fontSize: 25,
    fontWeight: '600',
  },
  profileDetails: {
    flex: 1,
    minWidth: 0,
  },
  profileName: {
    color: '#18241e',
    fontSize: 22,
    fontWeight: '600',
  },
  handle: {
    color: '#858d88',
    fontSize: 13,
    marginTop: 5,
  },
  profileHeadline: {
    color: '#526258',
    fontSize: 14,
    lineHeight: 20,
    marginTop: 7,
  },
  location: {
    color: '#526258',
    fontSize: 13,
    marginTop: 20,
  },
  availability: {
    color: '#526258',
    fontSize: 13,
    marginTop: 8,
    fontWeight: '500',
  },
  divider: {
    borderBottomWidth: 1,
    borderBottomColor: '#e3e8e2',
    marginVertical: 24,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 24,
  },
  smallLabel: {
    color: '#526258',
    fontSize: 13,
    flexShrink: 1,
  },
  badge: {
    backgroundColor: '#f0f1ed',
    borderRadius: 20,
    paddingVertical: 7,
    paddingHorizontal: 12,
  },
  publicBadge: {
    backgroundColor: '#dcfce7',
  },
  badgeText: {
    color: '#526258',
    fontSize: 12,
    fontWeight: '600',
  },
  publicBadgeText: {
    color: '#166534',
  },
  completenessRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
    marginBottom: 12,
  },
  percentage: {
    color: '#18241e',
    fontSize: 14,
    fontWeight: '700',
  },
  progressTrack: {
    height: 8,
    backgroundColor: '#e3e8e2',
    borderRadius: 10,
    overflow: 'hidden',
  },
  progressFill: {
    height: 8,
    backgroundColor: '#183e2e',
    borderRadius: 10,
  },
  emptyHeading: {
    color: '#18241e',
    fontSize: 25,
    lineHeight: 32,
    fontWeight: '600',
    marginBottom: 16,
  },
  value: {
    color: '#18241e',
    fontSize: 16,
    lineHeight: 23,
    marginBottom: 6,
  },
  activeStatus: {
    color: '#15803d',
    fontSize: 15,
    fontWeight: '600',
  },
  sectionHeading: {
    color: '#18241e',
    fontSize: 28,
    fontWeight: '600',
    marginTop: 36,
    marginBottom: 12,
  },
  moduleCard: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#d3d8d0',
    borderRadius: 14,
    padding: 22,
    marginTop: 18,
  },
  moduleTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 20,
  },
  moduleIcon: {
    width: 42,
    height: 42,
    backgroundColor: '#edf2ed',
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  moduleNumber: {
    color: '#183e2e',
    fontSize: 14,
    fontWeight: '600',
  },
  comingSoon: {
    color: '#858d88',
    fontSize: 11,
  },
  moduleHeading: {
    color: '#18241e',
    fontSize: 20,
    fontWeight: '600',
    marginBottom: 8,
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
  footer: {
    borderTopWidth: 1,
    borderTopColor: '#d3d8d0',
    marginTop: 36,
    paddingTop: 16,
  },
});
