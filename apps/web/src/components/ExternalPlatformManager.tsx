'use client';

import {
  useCallback,
  useEffect,
  useState,
  type CSSProperties,
  type FormEvent,
} from 'react';

import {
  archiveExternalPlatform,
  errorMessage,
  formatMetric,
  formatMetricSource,
  getMyExternalPlatforms,
  isSafeProfileUrl,
  listExternalPlatforms,
  metricLabels,
  recordAudienceMetric,
  saveExternalPlatform,
  type AccountInput,
  type ExternalAccount,
  type ExternalPlatform,
  type MetricType,
  type PlatformVisibility,
} from '../lib/externalPlatforms';

type Props = {
  identityId: string;
};

type AccountForm = {
  platformCode: string;
  customPlatformName: string;
  accountName: string;
  handle: string;
  profileUrl: string;
  description: string;
  visibility: PlatformVisibility;
  sortOrder: number;
};

const emptyForm = (): AccountForm => ({
  platformCode: '',
  customPlatformName: '',
  accountName: '',
  handle: '',
  profileUrl: '',
  description: '',
  visibility: 'private',
  sortOrder: 0,
});

const platformSymbols: Record<string, string> = {
  instagram: 'IG',
  tiktok: 'TT',
  youtube: 'YT',
  facebook: 'FB',
  x: 'X',
  linkedin: 'in',
  threads: '@',
  twitch: 'TW',
  spotify: 'SP',
  soundcloud: 'SC',
  apple_music: 'AM',
  github: 'GH',
  behance: 'Be',
  dribbble: 'DB',
  pinterest: 'P',
  snapchat: 'SN',
  discord: 'DC',
  telegram: 'TG',
  substack: 'SS',
  patreon: 'PT',
  website: 'WWW',
};

export default function ExternalPlatformManager({
  identityId,
}: Props) {
  return (
    <PlatformWorkspace
      key={identityId}
      identityId={identityId}
    />
  );
}

function PlatformWorkspace({ identityId }: Props) {
  const [catalogue, setCatalogue] =
    useState<ExternalPlatform[]>([]);

  const [accounts, setAccounts] =
    useState<ExternalAccount[]>([]);

  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [busy, setBusy] = useState(false);

  const [showForm, setShowForm] = useState(false);
  const [showArchived, setShowArchived] = useState(false);

  const [editing, setEditing] =
    useState<ExternalAccount | null>(null);

  const [form, setForm] =
    useState<AccountForm>(emptyForm);

  const [metricAccount, setMetricAccount] =
    useState<ExternalAccount | null>(null);

  const [metricType, setMetricType] =
    useState<MetricType>('followers');

  const [metricValue, setMetricValue] = useState('');
  const [metricLabel, setMetricLabel] = useState('');

  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const refresh = useCallback(async () => {
    const results = await Promise.all([
      listExternalPlatforms(),
      getMyExternalPlatforms(identityId),
    ]);

    setCatalogue(results[0]);
    setAccounts(results[1]);
    setLoadFailed(false);

    return results[1];
  }, [identityId]);

  useEffect(() => {
    let active = true;

    Promise.all([
      listExternalPlatforms(),
      getMyExternalPlatforms(identityId),
    ])
      .then(([platforms, records]) => {
        if (!active) return;

        setCatalogue(platforms);
        setAccounts(records);
        setLoadFailed(false);
      })
      .catch((failure: unknown) => {
        if (!active) return;

        setError(errorMessage(failure));
        setLoadFailed(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [identityId]);

  function updateForm<K extends keyof AccountForm>(
    field: K,
    value: AccountForm[K]
  ) {
    setForm((previous) => ({
      ...previous,
      [field]: value,
    }));
  }

  function clearFeedback() {
    setError('');
    setMessage('');
  }

  function openCreate() {
    clearFeedback();
    setEditing(null);
    setMetricAccount(null);
    setForm(emptyForm());
    setShowForm(true);
  }

  function openEdit(account: ExternalAccount) {
    clearFeedback();
    setMetricAccount(null);
    setEditing(account);

    setForm({
      platformCode: account.platform_code ?? 'custom',
      customPlatformName:
        account.platform_code ? '' : account.platform_name,
      accountName: account.account_name,
      handle: account.handle ?? '',
      profileUrl: account.profile_url,
      description: account.description ?? '',
      visibility: account.visibility,
      sortOrder: account.sort_order,
    });

    setShowForm(true);
  }

  function closeForm() {
    setShowForm(false);
    setEditing(null);
    setForm(emptyForm());
  }

  function openMetric(
    account: ExternalAccount,
    existingType?: MetricType,
    existingLabel?: string
  ) {
    clearFeedback();
    closeForm();

    const selectedPlatform = catalogue.find(
      (platform) => platform.code === account.platform_code
    );

    const type =
      existingType ??
      selectedPlatform?.default_metric ??
      'followers';

    const label = existingLabel ?? '';

    const existing = account.metrics.find(
      (metric) =>
        metric.metric_type === type &&
        (type !== 'other' ||
          metric.custom_metric_label === label)
    );

    setMetricAccount(account);
    setMetricType(type);
    setMetricLabel(label);

    setMetricValue(
      existing ? String(existing.metric_value) : ''
    );
  }

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (busy) return;

    clearFeedback();

    if (!form.platformCode) {
      setError('Select an external platform.');
      return;
    }

    if (
      form.platformCode === 'custom' &&
      form.customPlatformName.trim().length < 2
    ) {
      setError('Enter your custom platform name.');
      return;
    }

    if (!form.accountName.trim()) {
      setError('Enter an account name.');
      return;
    }

    if (!isSafeProfileUrl(form.profileUrl.trim())) {
      setError('Enter a valid HTTPS profile URL.');
      return;
    }

    const input: AccountInput = {
      platformCode:
        form.platformCode === 'custom'
          ? null
          : form.platformCode,

      customPlatformName:
        form.platformCode === 'custom'
          ? form.customPlatformName.trim()
          : null,

      accountName: form.accountName.trim(),
      handle: form.handle.trim(),
      profileUrl: form.profileUrl.trim(),
      description: form.description.trim(),
      visibility: form.visibility,
      sortOrder: form.sortOrder,
    };

    setBusy(true);

    try {
      const result = await saveExternalPlatform(
        identityId,
        input,
        editing ?? undefined
      );

      const wasEditing = Boolean(editing);

      closeForm();

      setMessage(
        wasEditing
          ? 'External account updated.'
          : 'External account added.'
      );

      try {
        const updatedAccounts = await refresh();

        if (!wasEditing) {
          const created = updatedAccounts.find(
            (account) =>
              account.account_id === result.account_id
          );

          if (created) {
            openMetric(created);

            setMessage(
              'Account added. You can now add your audience size.'
            );
          }
        }
      } catch {
        setLoadFailed(true);
        setError(
          'Your account was saved, but the list could not be refreshed. Select Refresh before continuing.'
        );
      }
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  async function handleMetric(
    event: FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    if (busy || !metricAccount) return;

    clearFeedback();

    const value = Number(metricValue);

    if (
      !/^\d+$/.test(metricValue) ||
      !Number.isSafeInteger(value) ||
      value < 0 ||
      value > 1000000000000
    ) {
      setError('Enter a valid whole-number audience size.');
      return;
    }

    if (
      metricType === 'other' &&
      !metricLabel.trim()
    ) {
      setError('Enter a name for your custom metric.');
      return;
    }

    setBusy(true);

    try {
      await recordAudienceMetric(
        metricAccount.account_id,
        metricAccount.version,
        metricType,
        value,
        metricLabel
      );

      setMetricAccount(null);
      setMessage('Audience measurement saved.');

      try {
        await refresh();
      } catch {
        setLoadFailed(true);
        setError(
          'Your measurement was saved. Refresh the list before continuing.'
        );
      }
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  async function handleArchive(account: ExternalAccount) {
    if (busy) return;

    if (
      !window.confirm(
        `Archive ${account.account_name}? It will no longer appear on your public profile.`
      )
    ) {
      return;
    }

    clearFeedback();
    setBusy(true);

    try {
      await archiveExternalPlatform(account);

      closeForm();
      setMetricAccount(null);

      setMessage('External account archived.');

      try {
        await refresh();
      } catch {
        setLoadFailed(true);
        setError(
          'Account archived. Refresh the list before continuing.'
        );
      }
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  async function handleRefresh() {
    if (busy) return;

    clearFeedback();
    setBusy(true);

    closeForm();
    setMetricAccount(null);

    try {
      await refresh();
    } catch (failure) {
      setLoadFailed(true);
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  const activeAccounts = accounts.filter(
    (account) => account.status === 'active'
  );

  const archivedAccounts = accounts.filter(
    (account) => account.status === 'archived'
  );

  const visibleAccounts = showArchived
    ? [...activeAccounts, ...archivedAccounts]
    : activeAccounts;

  const disabled = busy || loading || loadFailed;

  return (
    <section
      style={styles.container}
      aria-label="External platforms"
    >
      <div style={styles.header}>
        <div>
          <div style={styles.eyebrow}>
            PROFESSIONAL PRESENCE
          </div>

          <h2 style={styles.heading}>
            My platforms
          </h2>

          <p style={styles.description}>
            Showcase your external accounts, audience
            and creative presence.
          </p>
        </div>

        <button
          type="button"
          style={styles.primaryButton}
          onClick={openCreate}
          disabled={disabled}
        >
          + Add platform
        </button>
      </div>

      {error && (
        <div role="alert" style={styles.error}>
          {error}
        </div>
      )}

      {message && (
        <div role="status" style={styles.success}>
          {message}
        </div>
      )}

      {!loading && (
        <div style={styles.toolbar}>
          <span style={styles.smallText}>
            {activeAccounts.length} active accounts
          </span>

          <button
            type="button"
            onClick={handleRefresh}
            style={styles.secondaryButton}
            disabled={busy}
          >
            Refresh
          </button>
        </div>
      )}

      {loading && (
        <p style={styles.description}>
          Loading your external platforms...
        </p>
      )}

      {!loading &&
        !loadFailed &&
        activeAccounts.length === 0 &&
        !showForm && (
          <div style={styles.emptyState}>
            <h3 style={styles.accountTitle}>
              Show the world where you create.
            </h3>

            <p style={styles.description}>
              Add your social platforms, creative networks,
              professional websites or other external accounts.
              These will form part of your digital rate card.
            </p>

            <button
              type="button"
              onClick={openCreate}
              style={styles.primaryButton}
              disabled={busy}
            >
              Add your first platform
            </button>
          </div>
        )}

      {showForm && !loadFailed && (
        <form
          onSubmit={handleSave}
          style={styles.form}
        >
          <fieldset
            disabled={busy}
            style={styles.fieldset}
          >
            <h3 style={styles.accountTitle}>
              {editing
                ? 'Edit external account'
                : 'Add external platform'}
            </h3>

            <label style={styles.label}>
              Platform

              <select
                style={styles.input}
                value={form.platformCode}
                onChange={(event) =>
                  updateForm('platformCode', event.target.value)
                }
                disabled={Boolean(editing)}
                required
              >
                <option value="">
                  Select a platform
                </option>

                {editing?.platform_code &&
                  !catalogue.some(
                    (platform) =>
                      platform.code === editing.platform_code
                  ) && (
                    <option value={editing.platform_code}>
                      {editing.platform_name}
                    </option>
                  )}

                {catalogue.map((platform) => (
                  <option
                    key={platform.code}
                    value={platform.code}
                  >
                    {platform.name}
                  </option>
                ))}

                <option value="custom">
                  Other / Custom platform
                </option>
              </select>
            </label>

            {form.platformCode === 'custom' && (
              <label style={styles.label}>
                Custom platform name

                <input
                  style={styles.input}
                  value={form.customPlatformName}
                  onChange={(event) =>
                    updateForm(
                      'customPlatformName',
                      event.target.value
                    )
                  }
                  minLength={2}
                  maxLength={100}
                  readOnly={Boolean(editing)}
                  required
                />
              </label>
            )}

            <label style={styles.label}>
              Account name

              <input
                style={styles.input}
                value={form.accountName}
                onChange={(event) =>
                  updateForm('accountName', event.target.value)
                }
                placeholder="Your creator or business account"
                maxLength={120}
                required
              />
            </label>

            <label style={styles.label}>
              Username or handle

              <input
                style={styles.input}
                value={form.handle}
                onChange={(event) =>
                  updateForm('handle', event.target.value)
                }
                placeholder="@username"
                maxLength={150}
              />
            </label>

            <label style={styles.label}>
              Profile URL

              <input
                style={styles.input}
                type="url"
                value={form.profileUrl}
                onChange={(event) =>
                  updateForm('profileUrl', event.target.value)
                }
                placeholder="https://..."
                maxLength={2048}
                readOnly={Boolean(editing)}
                required
              />
            </label>

            {editing && (
              <p style={styles.smallText}>
                To change the platform or profile URL,
                archive this account and add the new one.
                This protects the existing audience history.
              </p>
            )}

            <label style={styles.label}>
              Description

              <textarea
                style={{
                  ...styles.input,
                  minHeight: 90,
                  resize: 'vertical',
                }}
                value={form.description}
                onChange={(event) =>
                  updateForm(
                    'description',
                    event.target.value
                  )
                }
                placeholder="What do you create on this platform?"
                maxLength={1000}
              />
            </label>

            <label style={styles.label}>
              Visibility

              <select
                style={styles.input}
                value={form.visibility}
                onChange={(event) =>
                  updateForm(
                    'visibility',
                    event.target.value as PlatformVisibility
                  )
                }
              >
                <option value="private">
                  Private - only visible to me
                </option>

                <option value="public">
                  Public - visible on my public profile
                </option>
              </select>
            </label>

            <label style={styles.label}>
              Display order

              <input
                style={styles.input}
                type="number"
                min={0}
                max={10000}
                step={1}
                value={form.sortOrder}
                onChange={(event) =>
                  updateForm(
                    'sortOrder',
                    Number(event.target.value)
                  )
                }
                required
              />
            </label>

            <div style={styles.actions}>
              <button
                type="submit"
                style={styles.primaryButton}
                disabled={busy}
              >
                {busy ? 'Saving...' : 'Save platform'}
              </button>

              <button
                type="button"
                style={styles.secondaryButton}
                onClick={closeForm}
                disabled={busy}
              >
                Cancel
              </button>
            </div>
          </fieldset>
        </form>
      )}

      {metricAccount && !loadFailed && (
        <form
          style={styles.form}
          onSubmit={handleMetric}
        >
          <fieldset
            style={styles.fieldset}
            disabled={busy}
          >
            <h3 style={styles.accountTitle}>
              Update audience measurement
            </h3>

            <p style={styles.description}>
              {metricAccount.platform_name}
              {' - '}
              {metricAccount.account_name}
            </p>

            <label style={styles.label}>
              Measurement

              <select
                style={styles.input}
                value={metricType}
                onChange={(event) => {
                  const type =
                    event.target.value as MetricType;

                  setMetricType(type);
                  setMetricLabel('');

                  const existing =
                    metricAccount.metrics.find(
                      (metric) =>
                        metric.metric_type === type &&
                        type !== 'other'
                    );

                  setMetricValue(
                    existing
                      ? String(existing.metric_value)
                      : ''
                  );
                }}
              >
                {Object.entries(metricLabels).map(
                  ([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  )
                )}
              </select>
            </label>

            {metricType === 'other' && (
              <label style={styles.label}>
                Metric name

                <input
                  style={styles.input}
                  value={metricLabel}
                  onChange={(event) =>
                    setMetricLabel(event.target.value)
                  }
                  placeholder="Monthly impressions"
                  maxLength={80}
                  required
                />
              </label>
            )}

            <label style={styles.label}>
              Audience size

              <input
                style={styles.input}
                type="number"
                min={0}
                max={1000000000000}
                step={1}
                value={metricValue}
                onChange={(event) =>
                  setMetricValue(event.target.value)
                }
                required
              />
            </label>

            <div style={styles.notice}>
              Audience figures are self-reported.
              Please ensure they are accurate and current.
            </div>

            <div style={styles.actions}>
              <button
                type="submit"
                style={styles.primaryButton}
                disabled={busy}
              >
                {busy ? 'Saving...' : 'Save measurement'}
              </button>

              <button
                type="button"
                style={styles.secondaryButton}
                onClick={() => setMetricAccount(null)}
                disabled={busy}
              >
                Cancel
              </button>
            </div>
          </fieldset>
        </form>
      )}

      {!loadFailed && visibleAccounts.map((account) => (
        <article
          key={account.account_id}
          style={styles.accountCard}
        >
          <div style={styles.accountHeader}>
            <div style={styles.platformIcon}>
              {platformSymbols[
                account.platform_code ?? ''
              ] ?? account.platform_name
                .slice(0, 2)
                .toUpperCase()}
            </div>

            <div style={styles.accountIdentity}>
              <div style={styles.accountTitle}>
                {account.platform_name}
              </div>

              <div style={styles.accountName}>
                {account.account_name}
              </div>

              {account.handle && (
                <div style={styles.smallText}>
                  {account.handle}
                </div>
              )}
            </div>

            <span style={styles.visibility}>
              {account.status === 'archived'
                ? 'Archived'
                : account.visibility === 'public'
                  ? 'Public'
                  : 'Private'}
            </span>
          </div>

          {account.description && (
            <p style={styles.description}>
              {account.description}
            </p>
          )}

          {isSafeProfileUrl(account.profile_url) && (
            <a
              href={account.profile_url}
              target="_blank"
              rel="noopener noreferrer"
              style={styles.profileLink}
            >
              Visit external profile
            </a>
          )}

          {account.metrics.length > 0 ? (
            <div style={styles.metricGrid}>
              {account.metrics.map((metric) => (
                <div
                  key={
                    metric.metric_type +
                    ':' +
                    (metric.custom_metric_label ?? '')
                  }
                  style={styles.metricCard}
                >
                  <div style={styles.metricNumber}>
                    {formatMetric(metric.metric_value)}
                  </div>

                  <div style={styles.accountName}>
                    {metric.custom_metric_label ??
                      metricLabels[metric.metric_type]}
                  </div>

                  <div style={styles.smallText}>
                    {formatMetricSource(metric.metric_source)}
                  </div>

                  <div style={styles.smallText}>
                    Updated{' '}
                    {new Date(
                      metric.recorded_at
                    ).toLocaleDateString()}
                  </div>

                  {account.status === 'active' && (
                    <button
                      type="button"
                      style={styles.textButton}
                      onClick={() =>
                        openMetric(
                          account,
                          metric.metric_type,
                          metric.custom_metric_label ?? undefined
                        )
                      }
                      disabled={disabled}
                    >
                      Update
                    </button>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <p style={styles.smallText}>
              No audience measurements added yet.
            </p>
          )}

          {account.status === 'active' && (
            <div style={styles.actions}>
              <button
                type="button"
                style={styles.secondaryButton}
                onClick={() => openEdit(account)}
                disabled={disabled}
              >
                Edit
              </button>

              <button
                type="button"
                style={styles.secondaryButton}
                onClick={() => openMetric(account)}
                disabled={disabled}
              >
                + Audience metric
              </button>

              <button
                type="button"
                style={styles.archiveButton}
                onClick={() => handleArchive(account)}
                disabled={disabled}
              >
                Archive
              </button>
            </div>
          )}
        </article>
      ))}

      {archivedAccounts.length > 0 && !loadFailed && (
        <button
          type="button"
          style={styles.textButton}
          onClick={() => setShowArchived(!showArchived)}
          disabled={busy}
        >
          {showArchived
            ? 'Hide archived accounts'
            : `Show archived accounts (${archivedAccounts.length})`}
        </button>
      )}

      <p style={styles.footer}>
        External audience measurements are separate from
        your RateCard followers. Audiences across platforms
        may overlap and should not be interpreted as
        unique combined reach.
      </p>
    </section>
  );
}

const styles: Record<string, CSSProperties> = {
  container: {
    marginTop: 32,
    marginBottom: 32,
    padding: 'clamp(16px, 3vw, 28px)',
    backgroundColor: '#ffffff',
    border: '1px solid #d3d8d0',
    borderRadius: 14,
    color: '#18241e',
    boxSizing: 'border-box',
  },

  header: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    flexWrap: 'wrap',
    gap: 16,
    marginBottom: 24,
  },

  eyebrow: {
    fontSize: 10,
    fontWeight: 600,
    letterSpacing: 2,
    color: '#526258',
    marginBottom: 10,
  },

  heading: {
    fontSize: 26,
    fontWeight: 600,
    color: '#183e2e',
    margin: '0 0 8px',
  },

  description: {
    color: '#526258',
    fontSize: 14,
    lineHeight: 1.7,
    overflowWrap: 'anywhere',
  },

  primaryButton: {
    border: '1px solid #183e2e',
    borderRadius: 8,
    backgroundColor: '#183e2e',
    color: '#ffffff',
    padding: '11px 16px',
    cursor: 'pointer',
    fontSize: 13,
    fontWeight: 600,
    minHeight: 42,
  },

  secondaryButton: {
    border: '1px solid #d3d8d0',
    borderRadius: 8,
    backgroundColor: '#ffffff',
    color: '#183e2e',
    padding: '9px 13px',
    cursor: 'pointer',
    fontSize: 13,
    minHeight: 38,
  },

  archiveButton: {
    border: '1px solid #ead5d5',
    borderRadius: 8,
    backgroundColor: '#fffafa',
    color: '#a63232',
    padding: '9px 13px',
    cursor: 'pointer',
    fontSize: 13,
    minHeight: 38,
  },

  textButton: {
    border: 0,
    padding: '8px 0',
    backgroundColor: 'transparent',
    color: '#183e2e',
    fontSize: 13,
    fontWeight: 600,
    cursor: 'pointer',
  },

  toolbar: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 12,
    marginBottom: 18,
  },

  emptyState: {
    padding: 24,
    textAlign: 'center',
    backgroundColor: '#f6f5ef',
    borderRadius: 10,
    marginBottom: 20,
  },

  form: {
    padding: 20,
    border: '1px solid #d3d8d0',
    borderRadius: 10,
    backgroundColor: '#f6f5ef',
    marginBottom: 20,
  },

  fieldset: {
    border: 0,
    padding: 0,
    margin: 0,
    minWidth: 0,
    display: 'grid',
    gap: 14,
  },

  label: {
    display: 'grid',
    gap: 7,
    fontWeight: 500,
    fontSize: 13,
  },

  input: {
    width: '100%',
    minHeight: 42,
    boxSizing: 'border-box',
    border: '1px solid #d3d8d0',
    borderRadius: 8,
    padding: '11px 12px',
    backgroundColor: '#ffffff',
    color: '#18241e',
    fontFamily: 'inherit',
    fontSize: 14,
  },

  accountCard: {
    padding: '18px',
    border: '1px solid #d3d8d0',
    borderRadius: 10,
    marginBottom: 14,
  },

  accountHeader: {
    display: 'flex',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 12,
  },

  platformIcon: {
    width: 48,
    height: 48,
    backgroundColor: '#edf2ed',
    color: '#183e2e',
    borderRadius: 12,
    display: 'flex',
    justifyContent: 'center',
    alignItems: 'center',
    fontSize: 16,
    fontWeight: 700,
    flexShrink: 0,
  },

  accountIdentity: {
    flex: 1,
    minWidth: 120,
    overflowWrap: 'anywhere',
  },

  accountTitle: {
    fontSize: 17,
    fontWeight: 600,
    color: '#183e2e',
    margin: 0,
  },

  accountName: {
    fontSize: 13,
    fontWeight: 500,
    color: '#526258',
    marginTop: 4,
    overflowWrap: 'anywhere',
  },

  visibility: {
    fontSize: 11,
    padding: '5px 9px',
    borderRadius: 20,
    backgroundColor: '#edf2ed',
    color: '#526258',
  },

  profileLink: {
    display: 'inline-block',
    fontSize: 13,
    color: '#183e2e',
    marginTop: 12,
    textDecoration: 'underline',
  },

  metricGrid: {
    display: 'grid',
    gridTemplateColumns:
      'repeat(auto-fit, minmax(min(100%, 150px), 1fr))',
    gap: 12,
    marginTop: 18,
    marginBottom: 16,
  },

  metricCard: {
    backgroundColor: '#f6f5ef',
    borderRadius: 8,
    padding: 14,
    overflowWrap: 'anywhere',
  },

  metricNumber: {
    fontSize: 26,
    fontWeight: 600,
    color: '#183e2e',
    fontVariantNumeric: 'tabular-nums',
  },

  smallText: {
    color: '#526258',
    fontSize: 12,
    lineHeight: 1.6,
    overflowWrap: 'anywhere',
  },

  actions: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 16,
  },

  notice: {
    padding: 12,
    backgroundColor: '#edf2ed',
    borderRadius: 8,
    color: '#526258',
    fontSize: 12,
    lineHeight: 1.6,
  },

  success: {
    backgroundColor: '#f0fdf4',
    color: '#15803d',
    borderRadius: 8,
    padding: 14,
    marginBottom: 16,
    fontSize: 13,
  },

  error: {
    backgroundColor: '#fef2f2',
    color: '#b91c1c',
    borderRadius: 8,
    padding: 14,
    marginBottom: 16,
    fontSize: 13,
    overflowWrap: 'anywhere',
  },

  footer: {
    borderTop: '1px solid #d3d8d0',
    paddingTop: 16,
    marginTop: 24,
    color: '#858d88',
    fontSize: 12,
    lineHeight: 1.7,
  },
};
