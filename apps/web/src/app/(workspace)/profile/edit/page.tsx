'use client';

import VerificationBadge from '../../../../components/VerificationBadge';
import {
  normalizeVerificationTier,
  type VerificationTier,
} from '../../../../lib/verification';

import { useEffect, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { supabase } from '../../../../lib/supabase';
import IdentityMediaManager from '../../../../components/IdentityMediaManager';
import ExternalPlatformManager from '../../../../components/ExternalPlatformManager';

type Category = {
  id: string;
  name: string;
  kind: string;
};

type Availability =
  | 'available'
  | 'unavailable'
  | 'open_to_collaborations';

type ProfileStatus = 'draft' | 'published' | 'archived';

type ProfileAudience = 'public' | 'private';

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

function ProfileEditor() {
  const router = useRouter();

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
    useState<ProfileAudience>('private');

  const [categories, setCategories] = useState<Category[]>([]);
  const [selectedCategories, setSelectedCategories] =
    useState<string[]>([]);

  const [loading, setLoading] = useState(true);
  const [ready, setReady] = useState(false);
  const [saving, setSaving] = useState(false);
  const [checkingHandle, setCheckingHandle] = useState(false);
  const [handleMessage, setHandleMessage] = useState('');
  const [handleAvailable, setHandleAvailable] =
    useState<boolean | null>(null);

  const [message, setMessage] = useState('');
  const [success, setSuccess] = useState(false);

  // Load authenticated user and existing profile.

  useEffect(() => {
    let mounted = true;

    async function loadProfile() {
      try {
        const {
          data: { user },
          error: authError,
        } = await supabase.auth.getUser();

        if (authError || !user) {
          router.replace('/login');
          return;
        }

        const { data: account, error: accountError } =
          await supabase
            .from('users')
            .select('id, status')
            .eq('auth_subject', user.id)
            .single();

        if (accountError || !account) {
          throw new Error('Unable to retrieve your account.');
        }

        if (account.status !== 'active') {
          throw new Error('Your account is not active.');
        }

        const { data: categoryData, error: categoryError } =
          await supabase
            .from('categories')
            .select('id, name, kind')
            .order('name');

        if (categoryError) throw categoryError;

        if (!mounted) return;

        setCategories(categoryData || []);

        const { data: profile, error: profileError } =
          await supabase
            .from('individual_profiles')
            .select('*')
            .eq('user_id', account.id)
            .maybeSingle();

        if (profileError) throw profileError;

        if (profile) {
          const { data: identity, error: identityError } =
            await supabase
              .from('identities')
              .select('*')
              .eq('id', profile.identity_id)
              .single();

          if (identityError) throw identityError;

          const { data: assignedCategories, error: assignedError } =
            await supabase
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

        setReady(true);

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

  }, [router]);

  // Check username availability.

  async function checkHandle() {
    const candidate = handle.trim().toLowerCase();

    setHandleMessage('');
    setHandleAvailable(null);

    if (!/^[a-z0-9_]{3,30}$/.test(candidate)) {
      setHandleMessage(
        'Use 3ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â€šÂ¬Ã…â€œ30 letters, numbers or underscores.'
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

  // Select or remove professional categories.

  function toggleCategory(categoryId: string) {
    setSelectedCategories((previous) => {
      if (previous.includes(categoryId)) {
        return previous.filter((id) => id !== categoryId);
      }

      if (previous.length >= 30) return previous;

      return [...previous, categoryId];
    });
  }

  // Create or update the professional profile.

  async function handleSave(
    event: FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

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
      setMessage('Enter a valid two-letter country code.');
      return;
    }

    setSaving(true);

    try {
      let currentId = identityId;
      let currentVersion = version;

      // Create a new profile if one does not exist.

      if (!currentId) {
        const { data, error } = await supabase.rpc(
          'create_individual_profile',
          {
            p_handle: handle.trim(),
            p_display_name: displayName.trim(),
            p_headline: headline,
            p_bio: bio,
            p_city: city,
            p_country_code: countryCode || null,
          }
        );

        if (error) throw error;

        if (typeof data !== 'string') {
          throw new Error('Profile creation returned an invalid ID.');
        }

        currentId = data;
        currentVersion = 1;

        setIdentityId(currentId);
        setVersion(currentVersion);
      }

      // Save profile information.

      const { data: updatedVersion, error: updateError } =
        await supabase.rpc(
          'update_individual_profile',
          {
            p_identity_id: currentId,
            p_expected_version: currentVersion,
            p_display_name: displayName.trim(),
            p_headline: headline,
            p_bio: bio,
            p_city: city,
            p_country_code: countryCode || null,
            p_availability: availability,
          }
        );

      if (updateError) throw updateError;

      currentVersion = updatedVersion;
      setVersion(currentVersion);

      // Save professional category assignments.

      const { error: categoryError } = await supabase.rpc(
        'set_identity_categories',
        {
          p_identity_id: currentId,
          p_category_ids: selectedCategories,
        }
      );

      if (categoryError) throw categoryError;

      // Save publication and visibility settings.

      const finalAudience =
        profileStatus === 'published' ? audience : 'private';

      const { data: finalVersion, error: visibilityError } =
        await supabase.rpc(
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
      setMessage('Your professional profile has been saved.');

    } catch (error) {
      setMessage(
        getErrorMessage(error) +
        ' Some changes may already have been saved.'
      );
    } finally {
      setSaving(false);
    }
  }



  if (loading) {
    return (
      <main style={styles.container}>
        <p>Loading your professional profile...</p>
      </main>
    );
  }

  if (!ready) {
    return (
      <main style={styles.container}>
        <p role="alert" style={styles.error}>{message}</p>
        <Link href="/dashboard">Return to dashboard</Link>
      </main>
    );
  }

  return (
    <main style={styles.container}>



      <section style={styles.content}>



        <div style={styles.editorHeader}>
          <h2 style={styles.heading}>{identityId ? 'Edit profile' : 'Create profile'}</h2>
          <button type="submit" form="profile-editor" disabled={saving || checkingHandle} style={styles.saveButton}>
            {saving ? 'Saving...' : 'Save'}
          </button>
        </div>
        {message && (
          <p
            role="status"
            style={success ? styles.success : styles.error}
          >
            {message}
          </p>
        )}

        {identityId && (
          <div id="images" style={{ scrollMarginTop: 80 }}>
              <IdentityMediaManager
            key={identityId}
            identityId={identityId}
            disabled={saving}
          />
            </div>
        )}

        <form
          id="profile-editor"
          onSubmit={handleSave}
          onInvalidCapture={(event) => {
            const section = (event.target as HTMLElement)
              .closest('details');

            if (section) section.open = true;
          }}
        >

          <fieldset
            disabled={saving}
            style={styles.fieldset}
          >

            {/* Basic identity information */}

            <div style={styles.card}>



              <label htmlFor="displayName" style={styles.label}>
                Display name <VerificationBadge tier={verificationTier} size={16} />
              </label>

              <input
                id="displayName"
                style={styles.input}
                value={displayName}
                onChange={(e) =>
                  setDisplayName(e.target.value)
                }
                placeholder="Your professional name"
                maxLength={150}
                required
              />

              <label htmlFor="handle" style={styles.label}>
                Username
              </label>

              <div style={styles.handleRow}>
                <span aria-hidden="true">@</span>
                <input
                  id="handle"
                  style={styles.input}
                  value={handle}
                  onChange={(e) => {
                    setHandle(e.target.value.toLowerCase());
                    setHandleAvailable(null);
                    setHandleMessage('');
                  }}
                  placeholder="your_username"
                  maxLength={30}
                  minLength={3}
                  pattern="[a-z0-9_]{3,30}"
                  disabled={!!identityId || checkingHandle}
                  required
                />

                {!identityId && (
                  <button
                    type="button"
                    onClick={checkHandle}
                    disabled={checkingHandle}
                    style={styles.secondaryButton}
                  >
                    {checkingHandle ? 'Checking...' : 'Check'}
                  </button>
                )}
              </div>

              {handleMessage && (
                <p
                  role="status"
                  style={{
                    ...styles.helper,
                    color: handleAvailable
                      ? '#15803d'
                      : '#b91c1c',
                  }}
                >
                  {handleMessage}
                </p>
              )}

              {identityId && <p style={styles.helper}>Username changes are not yet supported.</p>}

              <label htmlFor="headline" style={styles.label}>
                Headline
              </label>

              <input
                id="headline"
                style={styles.input}
                value={headline}
                onChange={(e) => setHeadline(e.target.value)}
                placeholder="Entrepreneur | Creative Director"
                maxLength={200}
              />

              <label htmlFor="bio" style={styles.label}>
                Bio
              </label>

              <textarea
                id="bio"
                style={{
                  ...styles.input,
                  minHeight: '64px',
                  resize: 'vertical',
                }}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                placeholder="Tell us about your professional background, capabilities and interests..."
                maxLength={5000}
              />



            </div>

            {/* Location */}

            <details style={styles.card}>
              <summary style={styles.sectionSummary}>
                Location
              </summary>


              <label htmlFor="city" style={styles.label}>
                City
              </label>

              <input
                id="city"
                style={styles.input}
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="Cape Town"
                maxLength={150}
              />

              <label htmlFor="country" style={styles.label}>
                Country code
              </label>

              <input
                id="country"
                style={styles.input}
                value={countryCode}
                onChange={(e) =>
                  setCountryCode(e.target.value.toUpperCase())
                }
                placeholder="ZA"
                maxLength={2}
                pattern="[A-Z]{2}"
              />

              <p style={styles.helper}>
                ZA = South Africa
              </p>


            </details>

            {/* Professional classifications */}

            <details style={styles.card}>
              <summary style={styles.sectionSummary}>
                Professional categories
              </summary>


              <p style={styles.description}>
                Select the professions and industries
                that best represent your work.
              </p>

              {['profession', 'industry'].map((kind) => (
                <div key={kind} style={{ marginTop: '24px' }}>

                  <h4 style={styles.categoryHeading}>
                    {kind === 'profession'
                      ? 'Professions'
                      : 'Industries'}
                  </h4>

                  <div style={styles.categoryGrid}>

                    {categories
                      .filter((category) =>
                        category.kind === kind
                      )
                      .map((category) => {
                        const selected =
                          selectedCategories.includes(
                            category.id
                          );

                        return (
                          <button
                            key={category.id}
                            type="button"
                            aria-pressed={selected}
                            onClick={() =>
                              toggleCategory(category.id)
                            }
                            style={{
                              ...styles.categoryButton,
                              backgroundColor: selected
                                ? '#183e2e'
                                : '#ffffff',
                              color: selected
                                ? '#ffffff'
                                : '#18241e',
                            }}
                          >
                            {selected ? '\u2713 ' : ''}
                            {category.name}
                          </button>
                        );
                      })}

                  </div>
                </div>
              ))}

              <p style={styles.helper}>
                {selectedCategories.length}/30 selected
              </p>


            </details>

            {/* Availability */}

            <details style={styles.card}>
              <summary style={styles.sectionSummary}>
                Availability
              </summary>


              <label
                htmlFor="availability"
                style={styles.label}
              >
                Current availability
              </label>

              <select
                id="availability"
                style={styles.input}
                value={availability}
                onChange={(e) =>
                  setAvailability(
                    e.target.value as Availability
                  )
                }
              >
                <option value="available">
                  Available for work
                </option>

                <option value="open_to_collaborations">
                  Open to collaborations
                </option>

                <option value="unavailable">
                  Currently unavailable
                </option>
              </select>


            </details>

            {/* Publication and privacy */}

            <details style={styles.card}>
              <summary style={styles.sectionSummary}>
                Privacy and visibility
              </summary>


              <label htmlFor="status" style={styles.label}>
                Publication status
              </label>

              <select
                id="status"
                style={styles.input}
                value={profileStatus}
                onChange={(e) => {
                  const status =
                    e.target.value as ProfileStatus;

                  setProfileStatus(status);

                  if (status !== 'published') {
                    setAudience('private');
                  }
                }}
              >
                <option value="draft">Private draft</option>
                <option value="published">Published</option>
                <option value="archived">Archived</option>
              </select>

              {profileStatus === 'published' && (
                <>
                  <label
                    htmlFor="audience"
                    style={styles.label}
                  >
                    Who can view your profile?
                  </label>

                  <select
                    id="audience"
                    style={styles.input}
                    value={audience}
                    onChange={(e) =>
                      setAudience(
                        e.target.value as ProfileAudience
                      )
                    }
                  >
                    <option value="private">
                      Only me
                    </option>

                    <option value="public">
                      Everyone
                    </option>
                  </select>
                </>
              )}

              <p style={styles.helper}>
                Your profile is private by default.
                You control when it becomes publicly visible.
              </p>


            </details>



          </fieldset>

        </form>

        {identityId ? (
          <>


  {identityId && (
    <>
  <Link href="/rate-card" style={styles.navigationRow}>
                <span>Rate card</span><span aria-hidden="true">{'\u203A'}</span>
              </Link>

  <details id="platforms" style={styles.card}>
                <summary style={styles.sectionSummary}>Social platforms</summary>
                <ExternalPlatformManager identityId={identityId} />
              </details>
</>
  )}
</>
        ) : (
          <p style={styles.helper}>
            Save your professional profile before uploading images.
          </p>
        )}



      </section>

    </main>
  );
}

const styles = {
  container: {
    backgroundColor: '#ffffff', color: '#18241e', padding: '12px 16px',
  },
  header: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap' as const,
    gap: '16px',
    maxWidth: '1100px',
    margin: '0 auto',
    paddingBottom: '24px',
    borderBottom: '1px solid #d3d8d0',
  },
  brand: {
    fontSize: '28px',
    fontWeight: 700,
  },
  backLink: {
    color: '#183e2e',
    fontSize: '14px',
    textDecoration: 'underline',
  },
  content: {
    maxWidth: '600px', margin: '0 auto',
  },
  eyebrow: {
    fontSize: '12px',
    letterSpacing: '2px',
    fontWeight: 600,
    color: '#526258',
    marginBottom: '16px',
  },
  heading: {
    fontSize: '21px', fontWeight: 600, margin: 0,
  },
  description: {
    color: '#526258',
    fontSize: '16px',
    lineHeight: '1.6',
    marginBottom: '20px',
  },
  fieldset: {
    border: 'none',
    padding: 0,
    margin: 0,
    minWidth: 0,
  },
  card: {
    backgroundColor: '#ffffff', border: 'none', borderBottom: '1px solid #e8ece8', padding: '12px 0', marginTop: 0,
  },
  sectionSummary: {
    fontSize: '15px',
    fontWeight: 600,
    cursor: 'pointer',
    padding: '6px 0',
    color: '#183e2e',
  },
  cardHeading: {
    fontSize: '17px',
    fontWeight: 600,
    marginBottom: '24px',
  },
  label: {
    display: 'flex', alignItems: 'center', gap: 6, fontSize: '12px', fontWeight: 500, color: '#526258', marginTop: '10px', marginBottom: '2px',
  },
  input: {
    width: '100%', minWidth: 0, boxSizing: 'border-box' as const, padding: '9px 0', border: 'none', borderBottom: '1px solid #e8ece8', borderRadius: 0, backgroundColor: '#ffffff', color: '#18241e', fontSize: '16px', fontFamily: 'inherit',
  },
  handleRow: {
    display: 'flex', alignItems: 'center', gap: '6px',
  },
  helper: {
    color: '#526258',
    fontSize: '12px',
    lineHeight: '1.6',
    marginTop: '10px',
    marginBottom: '12px',
  },
  secondaryButton: {
    border: '1px solid #183e2e',
    backgroundColor: '#ffffff',
    color: '#183e2e',
    borderRadius: '8px',
    padding: '12px 18px',
    cursor: 'pointer',
    fontWeight: 600,
  },
  categoryHeading: {
    fontSize: '15px',
    fontWeight: 600,
    marginBottom: '12px',
  },
  categoryGrid: {
    display: 'flex',
    flexWrap: 'wrap' as const,
    gap: '8px',
  },
  categoryButton: {
    border: '1px solid #d3d8d0',
    borderRadius: '20px',
    padding: '10px 16px',
    fontSize: '13px',
    cursor: 'pointer',
  },
  saveButton: {
    padding: '9px 22px', border: 'none', borderRadius: '24px', backgroundColor: '#183e2e', color: '#ffffff', fontSize: '13px', fontWeight: 600, cursor: 'pointer',
  },
  editorHeader: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 16 },
  navigationRow: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '16px 0', borderBottom: '1px solid #e8ece8', color: '#183e2e', fontSize: 15, fontWeight: 600, textDecoration: 'none' },
  success: {
    color: '#15803d',
    backgroundColor: '#f0fdf4',
    padding: '16px',
    borderRadius: '8px',
    marginTop: '20px',
  },
  error: {
    color: '#b91c1c',
    backgroundColor: '#fef2f2',
    padding: '16px',
    borderRadius: '8px',
    marginTop: '20px',
  },
};


export default function ProfileEditPage() {
  return (
    <>
      <div style={{
        maxWidth: 780,
        margin: '0 auto',
        padding: '18px 24px 0',
      }}>
        <Link
          href="/profile"
          style={{
            color: '#183e2e',
            textDecoration: 'none',
            fontSize: 14,
            fontWeight: 600,
          }}
        >
          {'\u2190'} Back to my profile
        </Link>
      </div>

      <ProfileEditor />
    </>
  );
}
