'use client';

import {
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';

import Link from 'next/link';

import { supabase } from '../lib/supabase';

import {
  assertSettingsViewer,
  getAccountPreferences,
  saveAccountPreferences,
  settingsError,
  type AccountPreferences,
  type MessagingPreference,
  type NotificationPreference,
} from '../lib/accountPreferences';

import styles from './AccountSettings.module.css';

type Section =
  | 'overview'
  | 'account'
  | 'privacy'
  | 'messaging'
  | 'notifications'
  | 'security';

type SettingsItem = {
  title: string;
  description: string;
  section?: Section;
  href?: string;
};

const sections: SettingsItem[] = [
  {
    title: 'Your account',
    description:
      'Manage your professional identity.',
    section: 'account',
  },
  {
    title: 'Privacy',
    description:
      'Manage your profile and visibility.',
    section: 'privacy',
  },
  {
    title: 'Messages',
    description:
      'Choose who can start a conversation with you.',
    section: 'messaging',
  },
  {
    title: 'Notifications',
    description:
      'Choose which activities notify you.',
    section: 'notifications',
  },
  {
    title: 'Security',
    description:
      'Review your account security.',
    section: 'security',
  },
  {
    title: 'Safety and reporting',
    description:
      'Report inappropriate content or professional misconduct.',
    href: '/report',
  },
  {
    title: 'Blocked accounts',
    description:
      'Manage blocked professionals through Network.',
    href: '/network',
  },
];

const notificationOptions: {
  key: NotificationPreference;
  title: string;
  description: string;
}[] = [
  {
    key: 'notify_follows',
    title: 'New followers',
    description:
      'When a professional follows your profile.',
  },
  {
    key: 'notify_connections',
    title: 'Connections',
    description:
      'Connection requests and accepted connections.',
  },
  {
    key: 'notify_reactions',
    title: 'Reactions',
    description:
      'When someone reacts to your Studio posts.',
  },
  {
    key: 'notify_comments',
    title: 'Comments and replies',
    description:
      'Comments on your work and replies to you.',
  },
  {
    key: 'notify_rate_cards',
    title: 'Rate cards',
    description:
      'Commercial access requests and decisions.',
  },
  {
    key: 'notify_opportunities',
    title: 'Opportunities',
    description:
      'Expressions of interest and project updates.',
  },
];

const messagingOptions: {
  value: MessagingPreference;
  title: string;
  description: string;
}[] = [
  {
    value: 'everyone',
    title: 'Everyone',
    description:
      'Professionals can send you a message request.',
  },
  {
    value: 'connections',
    title: 'Connections only',
    description:
      'Only accepted connections can start new conversations.',
  },
  {
    value: 'nobody',
    title: 'Nobody',
    description:
      'Do not accept new conversations initiated by others.',
  },
];

function Chevron() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      aria-hidden="true"
    >
      <path d="m9 18 6-6-6-6" />
    </svg>
  );
}

function SettingsLink({
  href,
  title,
  description,
}: {
  href: string;
  title: string;
  description: string;
}) {

  return (
    <Link
      href={href}
      className={styles.settingsRow}
    >
      <div>
        <strong>{title}</strong>
        <p>{description}</p>
      </div>

      <Chevron />
    </Link>
  );
}

export default function AccountSettings() {

  const [viewer, setViewer] =
    useState<string | null>(null);

  const [ready, setReady] =
    useState(false);

  useEffect(() => {

    let active = true;

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange(
      (_event, session) => {

        if (!active) return;

        setViewer(session?.user.id ?? null);
        setReady(true);

      }
    );

    return () => {
      active = false;
      subscription.unsubscribe();
    };

  }, []);

  if (!ready) {

    return (
      <p className={styles.empty}>
        Loading settings...
      </p>
    );

  }

  if (!viewer) {

    return (
      <p className={styles.empty}>
        <Link href="/login">
          Sign in to manage your account.
        </Link>
      </p>
    );

  }

  return (
    <SettingsWorkspace
      key={viewer}
      viewer={viewer}
    />
  );
}

function SettingsWorkspace({
  viewer,
}: {
  viewer: string;
}) {

  const [section, setSection] =
    useState<Section>('overview');

  const [preferences, setPreferences] =
    useState<AccountPreferences | null>(null);

  const [email, setEmail] =
    useState('');

  const [loading, setLoading] =
    useState(true);

  const [busy, setBusy] =
    useState(false);

  const [error, setError] =
    useState('');

  const [notice, setNotice] =
    useState('');

  const [revision, setRevision] =
    useState(0);

  const mounted = useRef(false);

  const operation = useRef(false);

  const generation = useRef(0);

  useEffect(() => {

    mounted.current = true;

    return () => {

      mounted.current = false;

      generation.current += 1;

    };

  }, []);

  useEffect(() => {

    let active = true;

    const current = ++generation.current;

    async function load() {

      try {

        await assertSettingsViewer(viewer);

        const {
          data: { user },
          error: authError,
        } = await supabase.auth.getUser();

        if (
          authError ||
          user?.id !== viewer
        ) {
          throw new Error('Sign in again.');
        }

        const result =
          await getAccountPreferences();

        await assertSettingsViewer(viewer);

        if (
          !active ||
          current !== generation.current
        ) return;

        setEmail(user.email ?? '');

        setPreferences(result);

        setError('');

      } catch (failure) {

        if (
          active &&
          current === generation.current
        ) {

          setPreferences(null);

          setError(settingsError(failure));

        }

      } finally {

        if (
          active &&
          current === generation.current
        ) {
          setLoading(false);
        }

      }

    }

    const timer = window.setTimeout(() => {
      void load();
    }, 0);

    return () => {

      active = false;

      generation.current += 1;

      window.clearTimeout(timer);

    };

  }, [viewer, revision]);

  async function save(
    changes: Partial<Omit<AccountPreferences, 'version'>>
  ) {

    if (
      operation.current ||
      !preferences ||
      loading
    ) return;

    operation.current = true;

    const current = ++generation.current;

    setBusy(true);
    setNotice('');
    setError('');

    try {

      await assertSettingsViewer(viewer);

      if (
        !mounted.current ||
        current !== generation.current
      ) return;

      const result =
        await saveAccountPreferences({
          ...preferences,
          ...changes,
        });

      await assertSettingsViewer(viewer);

      if (
        !mounted.current ||
        current !== generation.current
      ) return;

      setPreferences(result);

      setNotice('Preferences saved.');

    } catch (failure) {

      if (
        mounted.current &&
        current === generation.current
      ) {
        setError(settingsError(failure));
      }

    } finally {

      operation.current = false;

      if (mounted.current) {
        setBusy(false);
      }

    }

  }

  function navigate(next: Section) {

    if (busy) return;

    setSection(next);

    setNotice('');
    setError('');

  }

  function heading(
    title: string,
    description: string
  ) {

    return (
      <header className={styles.sectionHeader}>

        <button
          type="button"
          className={styles.back}
          disabled={busy}
          onClick={() => navigate('overview')}
          aria-label="Back to settings"
        >
          {'\u2190'}
        </button>

        <div>
          <h1>{title}</h1>
          <p>{description}</p>
        </div>

      </header>
    );

  }

  let content: ReactNode;

  switch (section) {

    case 'account':

      content = (
        <>

          {heading(
            'Your account',
            'Manage your professional identity.'
          )}

          <div className={styles.detail}>

            <strong>Email address</strong>

            <p>{email || 'Unavailable'}</p>

          </div>

          <SettingsLink
            href="/profile/edit"
            title="Edit professional profile"
            description="Your name, biography, images and professional information."
          />

          <SettingsLink
            href="/portfolio"
            title="Portfolio"
            description="Manage your published creative work."
          />

          <SettingsLink
            href="/rate-card"
            title="Rate card"
            description="Manage services, packages and pricing."
          />

        </>
      );

      break;

    case 'privacy':

      content = (
        <>

          {heading(
            'Privacy',
            'Control how your professional identity is presented.'
          )}

          <SettingsLink
            href="/profile/edit"
            title="Profile visibility"
            description="Manage your existing professional profile visibility settings."
          />

          <SettingsLink
            href="/network"
            title="Blocked professionals"
            description="Review blocked accounts and manage relationships."
          />

          <SettingsLink
            href="/saved"
            title="Saved content"
            description="Your bookmarks are private to your account."
          />

          <button
            type="button"
            className={styles.settingsRow}
            onClick={() => navigate('messaging')}
          >
            <div>
              <strong>Message privacy</strong>
              <p>Control who can initiate a conversation.</p>
            </div>

            <Chevron />
          </button>

        </>
      );

      break;

    case 'messaging':

      content = (
        <>

          {heading(
            'Messages',
            'Choose who can start new conversations with you.'
          )}

          {preferences && (

            <fieldset
              disabled={busy || loading}
              className={styles.options}
            >

              <legend>
                Who can contact you?
              </legend>

              {messagingOptions.map((item) => (

                <label
                  key={item.value}
                  className={styles.option}
                >

                  <div>

                    <strong>{item.title}</strong>

                    <p>{item.description}</p>

                  </div>

                  <input
                    type="radio"
                    name="messaging"
                    value={item.value}
                    checked={
                      preferences.messaging ===
                      item.value
                    }
                    onChange={() =>
                      void save({
                        messaging: item.value,
                      })
                    }
                  />

                </label>

              ))}

            </fieldset>

          )}

          <p className={styles.explanation}>

            These settings apply to new conversations.
            Existing conversations and requests are
            not automatically removed. Block a
            professional to prevent further contact.

          </p>

        </>
      );

      break;

    case 'notifications':

      content = (
        <>

          {heading(
            'Notifications',
            'Choose which new activities you want to hear about.'
          )}

          {preferences && (

            <div className={styles.options}>

              {notificationOptions.map((item) => (

                <label
                  key={item.key}
                  className={styles.option}
                >

                  <div>

                    <strong>{item.title}</strong>

                    <p>{item.description}</p>

                  </div>

                  <input
                    className={styles.toggle}
                    type="checkbox"
                    role="switch"
                    checked={
                      preferences[item.key]
                    }
                    disabled={busy || loading}
                    onChange={(event) =>
                      void save({
                        [item.key]:
                          event.target.checked,
                      })
                    }
                  />

                </label>

              ))}

            </div>

          )}

          <p className={styles.explanation}>

            Changes apply to future notification events.
            Existing notifications remain available.
            Muting a notification does not prevent
            the underlying social interaction.

          </p>

        </>
      );

      break;

    case 'security':

      content = (
        <>

          {heading(
            'Security',
            'Protect access to your account.'
          )}

          <PasswordChange viewer={viewer} />

        </>
      );

      break;

    default:

      content = (
        <>

          <header className={styles.header}>

            <h1>Settings</h1>

            <p>
              Manage your RateCard experience.
            </p>

          </header>

          {sections.map((item) => (

            item.href ? (

              <SettingsLink
                key={item.title}
                href={item.href}
                title={item.title}
                description={item.description}
              />

            ) : (

              <button
                type="button"
                key={item.title}
                className={styles.settingsRow}
                disabled={busy}
                onClick={() =>
                  navigate(item.section!)
                }
              >

                <div>

                  <strong>{item.title}</strong>

                  <p>{item.description}</p>

                </div>

                <Chevron />

              </button>

            )

          ))}

        </>
      );

  }

  return (
    <main className={styles.page}>

      {content}

      {loading && (
        <p
          className={styles.empty}
          role="status"
        >
          Loading preferences...
        </p>
      )}

      {busy && (
        <p
          className={styles.notice}
          role="status"
        >
          Saving...
        </p>
      )}

      {notice && !busy && (
        <p
          className={styles.notice}
          role="status"
        >
          {notice}
        </p>
      )}

      {error && (

        <div className={styles.error}>

          <p role="alert">{error}</p>

          <button
            type="button"
            className={styles.secondary}
            disabled={busy}
            onClick={() => {

              setLoading(true);
              setNotice('');

              setRevision(
                (old) => old + 1
              );

            }}
          >
            Reload settings
          </button>

        </div>

      )}

    </main>
  );
}

function PasswordChange({
  viewer,
}: {
  viewer: string;
}) {

  const [currentPassword, setCurrentPassword] =
    useState('');

  const [password, setPassword] =
    useState('');

  const [confirmation, setConfirmation] =
    useState('');

  const [busy, setBusy] =
    useState(false);

  const [error, setError] =
    useState('');

  const [notice, setNotice] =
    useState('');

  const operation = useRef(false);

  const mounted = useRef(false);

  useEffect(() => {

    mounted.current = true;

    return () => {
      mounted.current = false;
    };

  }, []);

  async function changePassword() {

    if (operation.current) return;

    setError('');
    setNotice('');

    if (
      !currentPassword ||
      password.length < 12 ||
      password !== confirmation
    ) {

      setError(
        'Enter your current password and matching new passwords of at least 12 characters.'
      );

      return;

    }

    if (currentPassword === password) {

      setError(
        'Choose a different new password.'
      );

      return;

    }

    operation.current = true;

    setBusy(true);

    try {

      await assertSettingsViewer(viewer);

      const {
        data: { user },
        error: userError,
      } = await supabase.auth.getUser();

      if (
        userError ||
        user?.id !== viewer ||
        !user.email
      ) {
        throw new Error(
          'Unable to verify your account.'
        );
      }

      if (!mounted.current) return;

      // Verify the current password without
      // replacing the application's session.

      const { createClient } =
        await import('@supabase/supabase-js');

      const url =
        process.env.NEXT_PUBLIC_SUPABASE_URL;

      const key =
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
        process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

      if (!url || !key) {

        throw new Error(
          'Password verification is unavailable in this environment.'
        );

      }

      const verificationClient = createClient(
        url,
        key,
        {
          auth: {
            persistSession: false,
            autoRefreshToken: false,
            detectSessionInUrl: false,
            storageKey:
              `ratecard-password-verification-${crypto.randomUUID()}`,
          },
        }
      );

      try {

        const {
          data: verified,
          error: verificationError,
        } = await verificationClient.auth.signInWithPassword({
          email: user.email,
          password: currentPassword,
        });

        if (
          verificationError ||
          verified.user?.id !== viewer
        ) {
          throw new Error(
            'Current password could not be verified.'
          );
        }

        // Apply Supabase's own password policy.
        // Do not bypass server-side reauthentication.

        await assertSettingsViewer(viewer);

        if (!mounted.current) return;

        const { error: updateError } =
          await supabase.auth.updateUser({
            password,
          });

        if (updateError) throw updateError;

      } finally {

        await verificationClient.auth.signOut({
          scope: 'local',
        }).catch(() => undefined);

      }

      await assertSettingsViewer(viewer);

      if (!mounted.current) return;

      setCurrentPassword('');
      setPassword('');
      setConfirmation('');

      setNotice('Password updated.');

    } catch (failure) {

      if (mounted.current) {

        setError(settingsError(failure));

      }

    } finally {

      operation.current = false;

      if (mounted.current) {
        setBusy(false);
      }

    }

  }

  return (
    <form
      className={styles.passwordForm}
      onSubmit={(event) => {

        event.preventDefault();

        void changePassword();

      }}
    >

      <h2>Change password</h2>

      <p>
        Verify your existing password before
        choosing a new one.
      </p>

      <fieldset disabled={busy}>

        <label>
          Current password

          <input
            type="password"
            autoComplete="current-password"
            required
            value={currentPassword}
            onChange={(event) =>
              setCurrentPassword(
                event.target.value
              )
            }
          />
        </label>

        <label>
          New password

          <input
            type="password"
            autoComplete="new-password"
            minLength={12}
            required
            value={password}
            onChange={(event) =>
              setPassword(event.target.value)
            }
          />
        </label>

        <label>
          Confirm new password

          <input
            type="password"
            autoComplete="new-password"
            minLength={12}
            required
            value={confirmation}
            onChange={(event) =>
              setConfirmation(
                event.target.value
              )
            }
          />
        </label>

        <button
          type="submit"
          className={styles.primary}
          disabled={busy}
        >
          {busy ? 'Updating...' : 'Update password'}
        </button>

      </fieldset>

      {error && (
        <p
          className={styles.error}
          role="alert"
        >
          {error}
        </p>
      )}

      {notice && (
        <p
          className={styles.notice}
          role="status"
        >
          {notice}
        </p>
      )}

    </form>
  );
}
