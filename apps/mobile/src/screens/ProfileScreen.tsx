import ExternalPlatformManager from '../components/ExternalPlatformManager';
import VerificationBadge from '../components/VerificationBadge';
import {
  normalizeVerificationTier,
  type VerificationTier,
} from '../lib/verification';
import { useEffect, useState } from 'react';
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

import { supabase } from '../lib/supabase';

type Category = {
  id: string;
  name: string;
  kind: string;
};

type Availability =
  | 'available'
  | 'unavailable'
  | 'open_to_collaborations';

type ProfileStatus =
  | 'draft'
  | 'published'
  | 'archived';

type Audience = 'public' | 'private';

type Props = {
  onBack: () => void;
};

export default function ProfileScreen({ onBack }: Props) {
  const [identityId, setIdentityId] =
    useState<string | null>(null);

  const [verificationTier, setVerificationTier] =
    useState<VerificationTier>("none");

  const [version, setVersion] = useState(1);

  const [handle, setHandle] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [headline, setHeadline] = useState('');
  const [bio, setBio] = useState('');
  const [city, setCity] = useState('');
  const [countryCode, setCountryCode] = useState('ZA');

  const [availability, setAvailability] =
    useState<Availability>('open_to_collaborations');

  const [profileStatus, setProfileStatus] =
    useState<ProfileStatus>('draft');

  const [audience, setAudience] =
    useState<Audience>('private');

  const [categories, setCategories] =
    useState<Category[]>([]);

  const [selectedCategories, setSelectedCategories] =
    useState<string[]>([]);

  const [loading, setLoading] = useState(true);
  const [ready, setReady] = useState(false);
  const [saving, setSaving] = useState(false);

  const [checkingHandle, setCheckingHandle] =
    useState(false);

  const [handleMessage, setHandleMessage] = useState('');

  const [handleAvailable, setHandleAvailable] =
    useState<boolean | null>(null);

  const [message, setMessage] = useState('');
  const [success, setSuccess] = useState(false);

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

  // Load the authenticated user's professional profile.

  useEffect(() => {
    let mounted = true;

    async function loadProfile() {
      try {
        const {
          data: { user },
          error: authError,
        } = await supabase.auth.getUser();

        if (authError || !user) {
          throw new Error('Please sign in again.');
        }

        const { data: account, error: accountError } =
          await supabase
            .from('users')
            .select('id, status')
            .eq('auth_subject', user.id)
            .single();

        if (accountError || !account) {
          throw new Error(
            'Unable to retrieve your RateCard account.'
          );
        }

        if (account.status !== 'active') {
          throw new Error('Your account is not active.');
        }

        const {
          data: categoryData,
          error: categoryError,
        } = await supabase
          .from('categories')
          .select('id, name, kind')
          .order('name');

        if (categoryError) throw categoryError;

        if (!mounted) return;

        setCategories(categoryData || []);

        const {
          data: profile,
          error: profileError,
        } = await supabase
          .from('individual_profiles')
          .select('*')
          .eq('user_id', account.id)
          .maybeSingle();

        if (profileError) throw profileError;

        if (profile) {
          const {
            data: identity,
            error: identityError,
          } = await supabase
            .from('identities')
            .select('*')
            .eq('id', profile.identity_id)
            .single();

          if (identityError) throw identityError;

          const {
            data: assignedCategories,
            error: assignedError,
          } = await supabase
            .from('identity_categories')
            .select('category_id')
            .eq('identity_id', profile.identity_id);

          if (assignedError) throw assignedError;

          if (!mounted) return;

          const {
            data: verificationData,
            error: verificationError,
          } = await supabase.rpc(
            'get_my_identity_verification',
            {
              p_identity_id: identity.id,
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

          setIdentityId(identity.id);
          setVersion(identity.version);

          setHandle(identity.handle);
          setDisplayName(identity.display_name);
          setBio(identity.bio || '');

          setHeadline(profile.headline || '');
          setCity(profile.city || '');
          setCountryCode(profile.country_code || '');
          setAvailability(profile.availability);

          setProfileStatus(identity.status);
          setAudience(identity.audience);

          setSelectedCategories(
            (assignedCategories || []).map(
              (item) => item.category_id
            )
          );
        }

        if (mounted) {
          setReady(true);
        }

      } catch (error) {
        if (mounted) {
          setMessage(getErrorMessage(error));
        }
      } finally {
        if (mounted) {
          setLoading(false);
        }
      }
    }

    void loadProfile();

    return () => {
      mounted = false;
    };

  }, []);

  // Validate username availability.

  async function checkHandle() {
    const candidate = handle.trim().toLowerCase();

    setHandleMessage('');
    setHandleAvailable(null);

    if (!/^[a-z0-9_]{3,30}$/.test(candidate)) {
      setHandleMessage(
        'Use 3-30 letters, numbers or underscores.'
      );
      return;
    }

    setCheckingHandle(true);

    try {
      const { data, error } = await supabase.rpc(
        'is_handle_available',
        { p_handle: candidate }
      );

      if (error) throw error;

      setHandleAvailable(data === true);

      setHandleMessage(
        data
          ? 'Username is available.'
          : 'This username is already taken.'
      );

    } catch (error) {
      setHandleMessage(getErrorMessage(error));
    } finally {
      setCheckingHandle(false);
    }
  }

  // Manage professional category selections.

  function toggleCategory(categoryId: string) {
    setSelectedCategories((previous) => {
      if (previous.includes(categoryId)) {
        return previous.filter(
          (id) => id !== categoryId
        );
      }

      if (previous.length >= 30) {
        return previous;
      }

      return [...previous, categoryId];
    });
  }

  // Save the professional profile.

  async function handleSave() {
    setMessage('');
    setSuccess(false);

    if (!displayName.trim()) {
      setMessage('Display name is required.');
      return;
    }

    if (!/^[a-z0-9_]{3,30}$/.test(handle.trim())) {
      setMessage('Please enter a valid username.');
      return;
    }

    if (
      countryCode.trim() &&
      !/^[A-Z]{2}$/.test(countryCode.trim())
    ) {
      setMessage(
        'Enter a valid two-letter country code.'
      );
      return;
    }

    setSaving(true);

    let changesSaved = false;

    try {
      let currentId = identityId;
      let currentVersion = version;

      // Create the identity if it does not exist.

      if (!currentId) {
        const { data, error } = await supabase.rpc(
          'create_individual_profile',
          {
            p_handle: handle.trim(),
            p_display_name: displayName.trim(),
            p_headline: headline,
            p_bio: bio,
            p_city: city,
            p_country_code:
              countryCode.trim() || null,
          }
        );

        if (error) throw error;

        if (typeof data !== 'string') {
          throw new Error(
            'Profile creation returned an invalid ID.'
          );
        }

        currentId = data;
        currentVersion = 1;

        changesSaved = true;

        setIdentityId(currentId);
        setVersion(currentVersion);
      }

      // Update profile details.

      const {
        data: updatedVersion,
        error: updateError,
      } = await supabase.rpc(
        'update_individual_profile',
        {
          p_identity_id: currentId,
          p_expected_version: currentVersion,
          p_display_name: displayName.trim(),
          p_headline: headline,
          p_bio: bio,
          p_city: city,
          p_country_code:
            countryCode.trim() || null,
          p_availability: availability,
        }
      );

      if (updateError) throw updateError;

      changesSaved = true;

      currentVersion = updatedVersion;
      setVersion(currentVersion);

      // Save professional classifications.

      const { error: categoryError } =
        await supabase.rpc(
          'set_identity_categories',
          {
            p_identity_id: currentId,
            p_category_ids: selectedCategories,
          }
        );

      if (categoryError) throw categoryError;

      // Save visibility and publication settings.

      const finalAudience =
        profileStatus === 'published'
          ? audience
          : 'private';

      const {
        data: finalVersion,
        error: visibilityError,
      } = await supabase.rpc(
        'set_profile_visibility',
        {
          p_identity_id: currentId,
          p_expected_version: currentVersion,
          p_status: profileStatus,
          p_audience: finalAudience,
        }
      );

      if (visibilityError) throw visibilityError;

      setVersion(finalVersion);
      setAudience(finalAudience);

      setSuccess(true);

      setMessage(
        'Your professional profile has been saved.'
      );

    } catch (error) {
      setMessage(
        getErrorMessage(error) +
        (changesSaved
          ? ' Some changes may already have been saved.'
          : '')
      );
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <View style={styles.loadingScreen}>
        <ActivityIndicator
          size="large"
          color="#183e2e"
        />

        <Text style={styles.description}>
          Loading your professional profile...
        </Text>
      </View>
    );
  }

  if (!ready) {
    return (
      <View style={styles.loadingScreen}>
        <Text style={styles.error}>
          {message}
        </Text>

        <Pressable
          onPress={onBack}
          style={styles.secondaryButton}
        >
          <Text style={styles.secondaryButtonText}>
            Return to dashboard
          </Text>
        </Pressable>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      style={styles.screen}
      behavior={
        Platform.OS === 'ios' ? 'padding' : undefined
      }
    >
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >

        {/* Header */}

        <View style={styles.header}>
          <Text style={styles.brand}>RateCard.</Text>

          <Pressable
            onPress={onBack}
            disabled={saving}
            style={styles.secondaryButton}
          >
            <Text style={styles.secondaryButtonText}>
              Back
            </Text>
          </Pressable>
        </View>

        <Text style={styles.eyebrow}>
          YOUR PROFESSIONAL IDENTITY
        </Text>

        <Text style={styles.title}>
          {identityId
            ? 'Edit your profile.'
            : 'Introduce yourself.'}
        </Text>

        <Text style={styles.description}>
          Showcase who you are, what you do and
          what you bring to the professional world.
        </Text>

        {/* Basic information */}

        <View style={styles.card}>

          <View style={{
  flexDirection: 'row',
  alignItems: 'center',
  marginBottom: 12,
}}>
  <Text style={{
    fontSize: 20,
    fontWeight: '600',
    color: '#18241e',
  }}>
    Basic information
  </Text>
  <VerificationBadge
    tier={verificationTier}
    size={20}
  />
</View>

          <Text style={styles.label}>Username</Text>

          <View style={styles.handleRow}>

            <TextInput
              style={[
                styles.input,
                styles.handleInput,
                !!identityId && styles.disabledInput,
              ]}
              value={handle}
              onChangeText={(value) => {
                setHandle(value.toLowerCase());
                setHandleMessage('');
                setHandleAvailable(null);
              }}
              placeholder="your_username"
              placeholderTextColor="#858d88"
              autoCapitalize="none"
              autoCorrect={false}
              maxLength={30}
              editable={
                !identityId &&
                !saving &&
                !checkingHandle
              }
            />

            {!identityId && (
              <Pressable
                onPress={checkHandle}
                disabled={checkingHandle || saving}
                style={styles.secondaryButton}
              >
                <Text style={styles.secondaryButtonText}>
                  {checkingHandle ? '...' : 'Check'}
                </Text>
              </Pressable>
            )}

          </View>

          {handleMessage !== '' && (
            <Text
              style={
                handleAvailable
                  ? styles.success
                  : styles.error
              }
            >
              {handleMessage}
            </Text>
          )}

          <Text style={styles.helper}>
            Your unique professional identifier.
            Username changes are not yet supported.
          </Text>

          <Text style={styles.label}>
            Display name
          </Text>

          <TextInput
            style={styles.input}
            value={displayName}
            onChangeText={setDisplayName}
            placeholder="Your professional name"
            placeholderTextColor="#858d88"
            maxLength={150}
            editable={!saving}
          />

          <Text style={styles.label}>
            Professional headline
          </Text>

          <TextInput
            style={styles.input}
            value={headline}
            onChangeText={setHeadline}
            placeholder="Entrepreneur | Creative Director"
            placeholderTextColor="#858d88"
            maxLength={200}
            editable={!saving}
          />

          <Text style={styles.label}>
            About you
          </Text>

          <TextInput
            style={[styles.input, styles.textArea]}
            value={bio}
            onChangeText={setBio}
            placeholder="Tell us about your professional background..."
            placeholderTextColor="#858d88"
            multiline
            maxLength={5000}
            editable={!saving}
            textAlignVertical="top"
          />

          <Text style={styles.helper}>
            {bio.length}/5000 characters
          </Text>

        </View>

        {/* Location */}

        <View style={styles.card}>

          <Text style={styles.cardHeading}>
            Location
          </Text>

          <Text style={styles.label}>City</Text>

          <TextInput
            style={styles.input}
            value={city}
            onChangeText={setCity}
            placeholder="Cape Town"
            placeholderTextColor="#858d88"
            maxLength={150}
            editable={!saving}
          />

          <Text style={styles.label}>
            Country code
          </Text>

          <TextInput
            style={styles.input}
            value={countryCode}
            onChangeText={(value) =>
              setCountryCode(value.toUpperCase())
            }
            placeholder="ZA"
            placeholderTextColor="#858d88"
            autoCapitalize="characters"
            autoCorrect={false}
            maxLength={2}
            editable={!saving}
          />

          <Text style={styles.helper}>
            ZA = South Africa
          </Text>

        </View>

        {/* Professional classifications */}

        <View style={styles.card}>

          <Text style={styles.cardHeading}>
            Professional classifications
          </Text>

          <Text style={styles.description}>
            Select the professions and industries
            that best represent your work.
          </Text>

          {['profession', 'industry'].map((kind) => (
            <View key={kind} style={styles.categoryGroup}>

              <Text style={styles.categoryHeading}>
                {kind === 'profession'
                  ? 'Professions'
                  : 'Industries'}
              </Text>

              <View style={styles.categoryGrid}>

                {categories
                  .filter(
                    (category) => category.kind === kind
                  )
                  .map((category) => {
                    const selected =
                      selectedCategories.includes(
                        category.id
                      );

                    return (
                      <Pressable
                        key={category.id}
                        disabled={saving}
                        onPress={() =>
                          toggleCategory(category.id)
                        }
                        accessibilityRole="button"
                        accessibilityState={{ selected }}
                        style={[
                          styles.categoryButton,
                          selected &&
                            styles.categorySelected,
                        ]}
                      >
                        <Text
                          style={[
                            styles.categoryText,
                            selected &&
                              styles.categorySelectedText,
                          ]}
                        >
                          {selected ? 'Ã¢Å“â€œ ' : ''}
                          {category.name}
                        </Text>
                      </Pressable>
                    );
                  })}

              </View>

            </View>
          ))}

          <Text style={styles.helper}>
            {selectedCategories.length}/30 selected
          </Text>

        </View>

        {/* Professional availability */}

        <View style={styles.card}>

          <Text style={styles.cardHeading}>
            Professional availability
          </Text>

          {([
            {
              value: 'available',
              label: 'Available for work',
            },
            {
              value: 'open_to_collaborations',
              label: 'Open to collaborations',
            },
            {
              value: 'unavailable',
              label: 'Currently unavailable',
            },
          ] as const).map((option) => (
            <Pressable
              key={option.value}
              disabled={saving}
              onPress={() =>
                setAvailability(option.value)
              }
              accessibilityRole="radio"
              accessibilityState={{
                checked: availability === option.value,
              }}
              style={[
                styles.option,
                availability === option.value &&
                  styles.optionSelected,
              ]}
            >
              <View
                style={[
                  styles.radio,
                  availability === option.value &&
                    styles.radioSelected,
                ]}
              />

              <Text style={styles.optionText}>
                {option.label}
              </Text>
            </Pressable>
          ))}

        </View>

        {/* Profile publication */}

        <View style={styles.card}>

          <Text style={styles.cardHeading}>
            Profile visibility
          </Text>

          <Text style={styles.label}>
            Publication status
          </Text>

          {([
            {
              value: 'draft',
              label: 'Private draft',
            },
            {
              value: 'published',
              label: 'Published',
            },
            {
              value: 'archived',
              label: 'Archived',
            },
          ] as const).map((option) => (
            <Pressable
              key={option.value}
              disabled={saving}
              onPress={() => {
                setProfileStatus(option.value);

                if (option.value !== 'published') {
                  setAudience('private');
                }
              }}
              accessibilityRole="radio"
              accessibilityState={{
                checked:
                  profileStatus === option.value,
              }}
              style={[
                styles.option,
                profileStatus === option.value &&
                  styles.optionSelected,
              ]}
            >
              <View
                style={[
                  styles.radio,
                  profileStatus === option.value &&
                    styles.radioSelected,
                ]}
              />

              <Text style={styles.optionText}>
                {option.label}
              </Text>
            </Pressable>
          ))}

          {profileStatus === 'published' && (
            <>

              <Text style={styles.label}>
                Who can view your profile?
              </Text>

              {([
                {
                  value: 'private',
                  label: 'Only me',
                },
                {
                  value: 'public',
                  label: 'Everyone',
                },
              ] as const).map((option) => (
                <Pressable
                  key={option.value}
                  disabled={saving}
                  onPress={() =>
                    setAudience(option.value)
                  }
                  accessibilityRole="radio"
                  accessibilityState={{
                    checked: audience === option.value,
                  }}
                  style={[
                    styles.option,
                    audience === option.value &&
                      styles.optionSelected,
                  ]}
                >
                  <View
                    style={[
                      styles.radio,
                      audience === option.value &&
                        styles.radioSelected,
                    ]}
                  />

                  <Text style={styles.optionText}>
                    {option.label}
                  </Text>
                </Pressable>
              ))}

            </>
          )}

          <Text style={styles.helper}>
            You control when your professional
            profile becomes publicly visible.
          </Text>

        </View>

        {/* Save profile */}

        <Pressable
          onPress={handleSave}
          disabled={saving || checkingHandle}
          accessibilityRole="button"
          style={[
            styles.saveButton,
            (saving || checkingHandle) &&
              styles.disabledButton,
          ]}
        >
          {saving ? (
            <ActivityIndicator color="#ffffff" />
          ) : (
            <Text style={styles.saveButtonText}>
              Save profile
            </Text>
          )}
        </Pressable>

        {message !== '' && (
          <Text
            accessibilityLiveRegion="polite"
            style={
              success
                ? styles.successMessage
                : styles.errorMessage
            }
          >
            {message}
          </Text>
        )}

        {success && (
          <Pressable
            onPress={onBack}
            style={styles.returnButton}
          >
            <Text style={styles.secondaryButtonText}>
              Return to dashboard
            </Text>
          </Pressable>
        )}


      {identityId && (
        <ExternalPlatformManager
          identityId={identityId}
        />
      )}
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
    padding: 24,
    gap: 20,
  },
  content: {
    padding: 24,
    paddingTop: 70,
    paddingBottom: 60,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingBottom: 24,
    borderBottomWidth: 1,
    borderBottomColor: '#d3d8d0',
    marginBottom: 30,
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
  },
  title: {
    fontSize: 38,
    lineHeight: 44,
    letterSpacing: -1.2,
    fontWeight: '600',
    color: '#18241e',
    marginVertical: 16,
  },
  description: {
    fontSize: 15,
    lineHeight: 23,
    color: '#526258',
  },
  card: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#d3d8d0',
    borderRadius: 16,
    padding: 20,
    marginTop: 22,
  },
  cardHeading: {
    fontSize: 20,
    fontWeight: '600',
    color: '#18241e',
    marginBottom: 16,
  },
  label: {
    fontSize: 14,
    fontWeight: '500',
    color: '#526258',
    marginTop: 16,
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
  },
  disabledInput: {
    backgroundColor: '#f0f1ed',
    color: '#526258',
  },
  handleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  handleInput: {
    flex: 1,
    minWidth: 0,
  },
  textArea: {
    minHeight: 140,
    paddingTop: 14,
  },
  helper: {
    fontSize: 12,
    color: '#526258',
    lineHeight: 19,
    marginTop: 10,
  },
  secondaryButton: {
    borderWidth: 1,
    borderColor: '#183e2e',
    backgroundColor: '#ffffff',
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 8,
    alignItems: 'center',
  },
  secondaryButtonText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#183e2e',
  },
  categoryGroup: {
    marginTop: 22,
  },
  categoryHeading: {
    fontSize: 15,
    fontWeight: '600',
    color: '#18241e',
    marginBottom: 12,
  },
  categoryGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  categoryButton: {
    borderWidth: 1,
    borderColor: '#d3d8d0',
    borderRadius: 24,
    paddingVertical: 10,
    paddingHorizontal: 14,
  },
  categorySelected: {
    backgroundColor: '#183e2e',
    borderColor: '#183e2e',
  },
  categoryText: {
    color: '#18241e',
    fontSize: 13,
  },
  categorySelectedText: {
    color: '#ffffff',
  },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1,
    borderColor: '#d3d8d0',
    borderRadius: 8,
    padding: 14,
    marginBottom: 10,
  },
  optionSelected: {
    borderColor: '#183e2e',
    backgroundColor: '#edf2ed',
  },
  radio: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: '#858d88',
  },
  radioSelected: {
    borderWidth: 5,
    borderColor: '#183e2e',
    backgroundColor: '#ffffff',
  },
  optionText: {
    flex: 1,
    fontSize: 14,
    color: '#18241e',
  },
  saveButton: {
    backgroundColor: '#183e2e',
    padding: 17,
    borderRadius: 10,
    alignItems: 'center',
    marginTop: 28,
    minHeight: 52,
  },
  saveButtonText: {
    color: '#ffffff',
    fontSize: 16,
    fontWeight: '600',
  },
  disabledButton: {
    opacity: 0.6,
  },
  returnButton: {
    alignItems: 'center',
    padding: 16,
    marginTop: 12,
  },
  success: {
    color: '#15803d',
    fontSize: 13,
    marginTop: 10,
  },
  error: {
    color: '#b91c1c',
    fontSize: 13,
    lineHeight: 20,
    marginTop: 10,
  },
  successMessage: {
    color: '#15803d',
    backgroundColor: '#f0fdf4',
    padding: 16,
    borderRadius: 8,
    marginTop: 18,
    fontSize: 14,
    lineHeight: 21,
  },
  errorMessage: {
    color: '#b91c1c',
    backgroundColor: '#fef2f2',
    padding: 16,
    borderRadius: 8,
    marginTop: 18,
    fontSize: 14,
    lineHeight: 21,
  },
});
