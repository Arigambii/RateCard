import PublicExternalPlatforms from '../components/PublicExternalPlatforms';
import VerificationBadge from "../components/VerificationBadge";
import {
  useCallback,
  useState,
} from 'react';

import {
  ActivityIndicator,
  AppState,
  Image,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import {
  SafeAreaView,
} from 'react-native-safe-area-context';

import {
  useFocusEffect,
} from '@react-navigation/native';

import type {
  NativeStackScreenProps,
} from '@react-navigation/native-stack';

import type {
  ProfileStackParamList,
} from '../types/navigation';

import type {
  PublicProfileData,
} from '../types/publicProfile';

import {
  getPublicProfile,
  PROFILE_REFRESH_INTERVAL,
} from '../lib/publicProfile';

type Props = NativeStackScreenProps<
  ProfileStackParamList,
  'PublicProfile'
>;

type LoadState = {
  handle: string;
  data: PublicProfileData | null;
  loading: boolean;
  refreshing: boolean;
  error: string;
};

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
    .map((part) => part.charAt(0).toUpperCase())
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

export default function PublicProfileScreen({
  route,
  navigation,
}: Props) {
  const handle =
    route.params.handle.trim().toLowerCase();

  const [refreshKey, setRefreshKey] = useState(0);

  const [state, setState] = useState<LoadState>({
    handle,
    data: null,
    loading: true,
    refreshing: false,
    error: '',
  });

  useFocusEffect(
    useCallback(() => {
      let active = true;
      let requestId = 0;

      async function loadProfile(
        showLoading: boolean
      ) {
        const currentRequest = ++requestId;

        if (showLoading) {
          setState((previous) => ({
            handle,
            data: null,
            loading:
              previous.handle !== handle ||
              previous.data === null,
            refreshing:
              previous.handle === handle &&
              previous.data !== null,
            error: '',
          }));
        }

        try {
          const result =
            await getPublicProfile(handle);

          if (
            !active ||
            currentRequest !== requestId
          ) {
            return;
          }

          setState({
            handle,
            data: result,
            loading: false,
            refreshing: false,
            error: '',
          });

        } catch (error) {
          if (
            !active ||
            currentRequest !== requestId
          ) {
            return;
          }

          setState({
            handle,
            data: null,
            loading: false,
            refreshing: false,
            error: getErrorMessage(error),
          });
        }
      }

      void loadProfile(true);

      const timer = setInterval(() => {
        if (AppState.currentState === 'active') {
          void loadProfile(false);
        }
      }, PROFILE_REFRESH_INTERVAL);

      const subscription =
        AppState.addEventListener(
          'change',
          (nextState) => {
            if (nextState === 'active') {
              void loadProfile(true);
            }
          }
        );

      return () => {
        active = false;
        requestId++;

        clearInterval(timer);
        subscription.remove();
      };
    }, [handle, refreshKey])
  );

  function refresh() {
    setRefreshKey((previous) => previous + 1);
  }

  function handleBack() {
    if (route.params.returnTo === 'Home') {
      const parent = navigation.getParent();

      if (parent) {
        navigation.popToTop();
        parent.navigate('Home');
        return;
      }
    }

    if (navigation.canGoBack()) {
      navigation.goBack();
      return;
    }

    navigation.navigate('MyProfile');
  }

  const loading =
    state.handle !== handle || state.loading;

  const data =
    state.handle === handle ? state.data : null;

  const profile = data?.profile;

  const avatar = data?.identityMedia.find(
    (item) => item.media_type === 'avatar'
  );

  const cover = data?.identityMedia.find(
    (item) => item.media_type === 'cover'
  );

  const location = [
    profile?.city,
    profile?.country_code,
  ]
    .filter(Boolean)
    .join(', ');

  return (
    <SafeAreaView
      style={styles.screen}
      edges={['top', 'left', 'right']}
    >
      <View style={styles.header}>
        <Pressable
          onPress={handleBack}
          accessibilityRole="button"
          accessibilityLabel="Go back"
          style={styles.backButton}
        >
          <Text style={styles.backText}>
            {'\u2190'} Back
          </Text>
        </Pressable>

        <Text style={styles.brand}>
          RateCard.
        </Text>
      </View>

      {loading ? (
        <View style={styles.centered}>
          <ActivityIndicator
            size="large"
            color="#183e2e"
          />

          <Text style={styles.description}>
            Loading professional profile...
          </Text>
        </View>

      ) : !profile || !data ? (
        <View style={styles.centered}>
          <Text style={styles.emptyHeading}>
            {state.error
              ? 'Unable to load profile'
              : 'Profile unavailable'}
          </Text>

          <Text style={styles.description}>
            {state.error ||
              'This profile is private, unavailable or no longer exists.'}
          </Text>

          <Pressable
            accessibilityRole="button"
            onPress={refresh}
            style={styles.primaryButton}
          >
            <Text style={styles.primaryButtonText}>
              Try again
            </Text>
          </Pressable>
        </View>

      ) : (
        <ScrollView
          contentContainerStyle={styles.content}
          refreshControl={
            <RefreshControl
              refreshing={state.refreshing}
              onRefresh={refresh}
              tintColor="#183e2e"
              colors={['#183e2e']}
            />
          }
        >
          {/* Professional identity */}

          <View style={styles.profileCard}>
            <View style={styles.cover}>
              {cover && (
                <Image
                  source={{ uri: cover.signedUrl }}
                  style={styles.coverImage}
                  resizeMode="cover"
                  accessibilityLabel={
                    cover.alt_text ||
                    'Profile cover image'
                  }
                />
              )}
            </View>

            <View style={styles.profileContent}>
              <View style={styles.avatar}>
                <Text style={styles.avatarText}>
                  {getInitials(profile.display_name)}
                </Text>

                {avatar && (
                  <Image
                    source={{ uri: avatar.signedUrl }}
                    style={styles.avatarImage}
                    resizeMode="cover"
                    accessibilityLabel={
                      avatar.alt_text ||
                      'Profile picture'
                    }
                  />
                )}
              </View>

              <View
  style={{
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    flexWrap: "wrap",
  }}
>
  <Text style={styles.name}>
    {profile.display_name}
  </Text>
  <VerificationBadge tier={profile.verification_tier} />
</View>

              <Text style={styles.handle}>
                @{profile.handle}
              </Text>

              {!!profile.headline && (
                <Text style={styles.headline}>
                  {profile.headline}
                </Text>
              )}

              {!!location && (
                <Text style={styles.location}>
                  {location}
                </Text>
              )}

              <View style={styles.availabilityBadge}>
                <Text style={styles.availabilityText}>
                  {getAvailability(
                    profile.availability
                  )}
                </Text>
              </View>

              {profile.categories.length > 0 && (
                <View style={styles.categories}>
                  {profile.categories.map(
                    (category) => (
                      <View
                        key={category.id}
                        style={styles.category}
                      >
                        <Text
                          style={styles.categoryText}
                        >
                          {category.name}
                        </Text>
                      </View>
                    )
                  )}
                </View>
              )}
            </View>
          </View>

          {/* Professional biography */}

          <View style={styles.card}>
            <Text style={styles.sectionHeading}>
              About
            </Text>

            <Text style={styles.description}>
              {profile.bio ||
                'No biography has been published yet.'}
            </Text>
          </View>

          {/* Public portfolio */}

          <Text style={styles.portfolioHeading}>
            Portfolio
          </Text>

          {data.portfolio.length === 0 ? (
            <View style={styles.card}>
              <Text style={styles.description}>
                No published projects yet.
              </Text>
            </View>
          ) : (
            data.portfolio.map((project) => (
              <View
                key={project.project_id}
                style={styles.card}
              >
                {project.featured && (
                  <Text style={styles.featured}>
                    FEATURED PROJECT
                  </Text>
                )}

                <Text style={styles.projectTitle}>
                  {project.title}
                </Text>

                {!!project.client_name && (
                  <Text style={styles.clientName}>
                    {project.client_name}
                  </Text>
                )}

                {!!project.description && (
                  <Text style={styles.description}>
                    {project.description}
                  </Text>
                )}

                {project.media.length > 0 && (
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator
                    contentContainerStyle={
                      styles.gallery
                    }
                  >
                    {project.media.map((item) => (
                      <View
                        key={item.id}
                        style={styles.galleryItem}
                      >
                        <Image
                          source={{
                            uri: item.signedUrl,
                          }}
                          style={styles.galleryImage}
                          resizeMode="cover"
                          accessibilityLabel={
                            item.alt_text ||
                            'Portfolio image'
                          }
                        />

                        {!!item.caption && (
                          <Text
                            style={styles.caption}
                            numberOfLines={3}
                          >
                            {item.caption}
                          </Text>
                        )}
                      </View>
                    ))}
                  </ScrollView>
                )}
              </View>
            ))
          )}

          <View style={styles.footer}>
            <Text style={styles.footerBrand}>
              RateCard.
            </Text>

            <Text style={styles.caption}>
              Discover people. Build relationships.
              Create opportunities.
            </Text>
          </View>

      <PublicExternalPlatforms
        handle={handle}
      />
</ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: '#f6f5ef',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#d3d8d0',
    backgroundColor: '#ffffff',
  },
  backButton: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    minHeight: 44,
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#d3d8d0',
    borderRadius: 8,
  },
  backText: {
    color: '#183e2e',
    fontSize: 14,
    fontWeight: '600',
  },
  brand: {
    color: '#18241e',
    fontSize: 23,
    fontWeight: '700',
    letterSpacing: -0.8,
  },
  content: {
    padding: 18,
    paddingBottom: 32,
  },
  centered: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 30,
    gap: 18,
  },
  emptyHeading: {
    color: '#18241e',
    fontSize: 24,
    fontWeight: '600',
    textAlign: 'center',
  },
  profileCard: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#d3d8d0',
    borderRadius: 16,
    overflow: 'hidden',
  },
  cover: {
    height: 155,
    backgroundColor: '#65876d',
  },
  coverImage: {
    width: '100%',
    height: '100%',
  },
  profileContent: {
    padding: 20,
  },
  avatar: {
    width: 94,
    height: 94,
    marginTop: -65,
    borderRadius: 47,
    borderWidth: 4,
    borderColor: '#ffffff',
    backgroundColor: '#dce7df',
    justifyContent: 'center',
    alignItems: 'center',
    overflow: 'hidden',
    marginBottom: 16,
  },
  avatarImage: {
    ...StyleSheet.absoluteFill,
    width: '100%',
    height: '100%',
  },
  avatarText: {
    color: '#183e2e',
    fontSize: 29,
    fontWeight: '600',
  },
  name: {
    color: '#18241e',
    fontSize: 28,
    fontWeight: '700',
    letterSpacing: -0.7,
  },
  handle: {
    color: '#526258',
    fontSize: 14,
    marginTop: 5,
  },
  headline: {
    color: '#18241e',
    fontSize: 17,
    lineHeight: 24,
    marginTop: 14,
  },
  location: {
    color: '#526258',
    fontSize: 14,
    marginTop: 10,
  },
  availabilityBadge: {
    alignSelf: 'flex-start',
    backgroundColor: '#edf2ed',
    borderRadius: 20,
    paddingVertical: 8,
    paddingHorizontal: 12,
    marginTop: 18,
  },
  availabilityText: {
    color: '#183e2e',
    fontSize: 12,
    fontWeight: '600',
  },
  categories: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 18,
  },
  category: {
    backgroundColor: '#f6f5ef',
    borderRadius: 20,
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: '#d3d8d0',
  },
  categoryText: {
    color: '#526258',
    fontSize: 12,
  },
  card: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#d3d8d0',
    borderRadius: 14,
    padding: 20,
    marginTop: 18,
  },
  sectionHeading: {
    color: '#18241e',
    fontSize: 21,
    fontWeight: '600',
    marginBottom: 14,
  },
  description: {
    color: '#526258',
    fontSize: 15,
    lineHeight: 23,
  },
  portfolioHeading: {
    color: '#18241e',
    fontSize: 26,
    fontWeight: '600',
    marginTop: 30,
  },
  featured: {
    color: '#58765e',
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1.2,
    marginBottom: 10,
  },
  projectTitle: {
    color: '#18241e',
    fontSize: 21,
    fontWeight: '600',
    marginBottom: 10,
  },
  clientName: {
    color: '#526258',
    fontSize: 13,
    fontWeight: '600',
    marginBottom: 12,
  },
  gallery: {
    gap: 12,
    paddingVertical: 8,
    marginTop: 12,
  },
  galleryItem: {
    width: 235,
  },
  galleryImage: {
    width: 235,
    height: 180,
    backgroundColor: '#dce7df',
    borderRadius: 10,
  },
  caption: {
    color: '#526258',
    fontSize: 12,
    lineHeight: 18,
    marginTop: 8,
  },
  primaryButton: {
    backgroundColor: '#183e2e',
    borderRadius: 8,
    paddingVertical: 14,
    paddingHorizontal: 24,
  },
  primaryButtonText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '600',
  },
  footer: {
    borderTopWidth: 1,
    borderTopColor: '#d3d8d0',
    marginTop: 32,
    paddingTop: 20,
  },
  footerBrand: {
    color: '#183e2e',
    fontSize: 20,
    fontWeight: '700',
  },
});
