import {
  useCallback,
  useRef,
  useState,
} from 'react';

import {
  ActivityIndicator,
  Alert,
  Linking,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import {
  useFocusEffect,
} from '@react-navigation/native';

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
  sortOrder: string;
};

const emptyForm = (): AccountForm => ({
  platformCode: '',
  customPlatformName: '',
  accountName: '',
  handle: '',
  profileUrl: '',
  description: '',
  visibility: 'private',
  sortOrder: '0',
});

type ButtonProps = {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  primary?: boolean;
  danger?: boolean;
};

function Button({
  label,
  onPress,
  disabled = false,
  primary = false,
  danger = false,
}: ButtonProps) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={[
        styles.button,
        primary && styles.primaryButton,
        danger && styles.dangerButton,
        disabled && styles.disabled,
      ]}
    >
      <Text
        style={[
          styles.buttonText,
          primary && styles.primaryButtonText,
          danger && styles.dangerText,
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

type FieldProps = {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  maxLength?: number;
  editable?: boolean;
  multiline?: boolean;
  numeric?: boolean;
  url?: boolean;
};

function Field({
  label,
  value,
  onChange,
  placeholder,
  maxLength,
  editable = true,
  multiline = false,
  numeric = false,
  url = false,
}: FieldProps) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>
        {label}
      </Text>

      <TextInput
        accessibilityLabel={label}
        style={[
          styles.input,
          multiline && styles.multiline,
          !editable && styles.disabled,
        ]}
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor="#858d88"
        maxLength={maxLength}
        editable={editable}
        multiline={multiline}
        keyboardType={
          numeric
            ? 'number-pad'
            : url
              ? 'url'
              : 'default'
        }
        autoCapitalize={
          numeric || url ? 'none' : 'sentences'
        }
        autoCorrect={!url && !numeric}
      />
    </View>
  );
}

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

function PlatformWorkspace({
  identityId,
}: Props) {
  const [catalogue, setCatalogue] =
    useState<ExternalPlatform[]>([]);

  const [accounts, setAccounts] =
    useState<ExternalAccount[]>([]);

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);

  const operation = useRef(false);
  const focused = useRef(false);

  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const [showForm, setShowForm] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [choosePlatform, setChoosePlatform] = useState(false);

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

  const refresh = useCallback(async () => {
    const [platforms, records] = await Promise.all([
      listExternalPlatforms(),
      getMyExternalPlatforms(identityId),
    ]);

    if (focused.current) {
      setCatalogue(platforms);
      setAccounts(records);
      setLoadFailed(false);
    }

    return records;
  }, [identityId]);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      focused.current = true;

      async function load() {
        setLoading(true);
        setError('');

        try {
          const [platforms, records] = await Promise.all([
            listExternalPlatforms(),
            getMyExternalPlatforms(identityId),
          ]);

          if (!active) return;

          setCatalogue(platforms);
          setAccounts(records);
          setLoadFailed(false);
        } catch (failure) {
          if (!active) return;

          setAccounts([]);
          setLoadFailed(true);
          setError(errorMessage(failure));
        } finally {
          if (active) setLoading(false);
        }
      }

      void load();

      return () => {
        active = false;
        focused.current = false;
      };
    }, [identityId])
  );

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

  function closeForm() {
    setShowForm(false);
    setEditing(null);
    setChoosePlatform(false);
    setForm(emptyForm());
  }

  function openCreate() {
    clearFeedback();
    setMetricAccount(null);
    setEditing(null);
    setForm(emptyForm());
    setChoosePlatform(false);
    setShowForm(true);
  }

  function openEdit(account: ExternalAccount) {
    clearFeedback();
    setMetricAccount(null);
    setEditing(account);
    setChoosePlatform(false);

    setForm({
      platformCode: account.platform_code ?? 'custom',
      customPlatformName:
        account.platform_code ? '' : account.platform_name,
      accountName: account.account_name,
      handle: account.handle ?? '',
      profileUrl: account.profile_url,
      description: account.description ?? '',
      visibility: account.visibility,
      sortOrder: String(account.sort_order),
    });

    setShowForm(true);
  }

  function openMetric(
    account: ExternalAccount,
    existingType?: MetricType,
    existingLabel?: string
  ) {
    clearFeedback();
    closeForm();

    const platform = catalogue.find(
      (item) => item.code === account.platform_code
    );

    const type =
      existingType ??
      platform?.default_metric ??
      'followers';

    const label = existingLabel ?? '';

    const existing = account.metrics.find(
      (metric) =>
        metric.metric_type === type &&
        (
          type !== 'other' ||
          metric.custom_metric_label === label
        )
    );

    setMetricAccount(account);
    setMetricType(type);
    setMetricLabel(label);

    setMetricValue(
      existing ? String(existing.metric_value) : ''
    );
  }

  async function runOperation(
    action: () => Promise<void>
  ) {
    if (operation.current) return;

    operation.current = true;
    clearFeedback();
    setBusy(true);

    try {
      await action();
    } catch (failure) {
      if (focused.current) {
        setError(errorMessage(failure));
      }
    } finally {
      operation.current = false;
      setBusy(false);
    }
  }

  async function refreshAfterMutation() {
    try {
      return await refresh();
    } catch {
      if (focused.current) {
        setLoadFailed(true);

        setError(
          'Changes were saved. Refresh your accounts before continuing.'
        );
      }

      return [];
    }
  }

  async function handleSave() {
    if (!form.platformCode) {
      setError('Select a platform.');
      return;
    }

    if (
      form.platformCode === 'custom' &&
      form.customPlatformName.trim().length < 2
    ) {
      setError('Enter a custom platform name.');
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

    const order = Number(form.sortOrder);

    if (
      !/^\d+$/.test(form.sortOrder) ||
      !Number.isInteger(order) ||
      order < 0 ||
      order > 10000
    ) {
      setError('Display order must be between 0 and 10000.');
      return;
    }

    await runOperation(async () => {
      const wasEditing = Boolean(editing);

      const result = await saveExternalPlatform(
        identityId,
        {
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
          sortOrder: order,
        },
        editing ?? undefined
      );

      closeForm();

      setMessage(
        wasEditing
          ? 'External account updated.'
          : 'External account added.'
      );

      const records = await refreshAfterMutation();

      if (!wasEditing && focused.current) {
        const created = records.find(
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
    });
  }

  async function handleMetric() {
    if (!metricAccount) return;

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
      setError('Enter a custom measurement name.');
      return;
    }

    await runOperation(async () => {
      await recordAudienceMetric(
        metricAccount.account_id,
        metricAccount.version,
        metricType,
        value,
        metricLabel
      );

      setMetricAccount(null);
      setMessage('Audience measurement saved.');

      await refreshAfterMutation();
    });
  }

  function handleArchive(account: ExternalAccount) {
    Alert.alert(
      'Archive external account?',
      `${account.account_name} will no longer appear on your public profile.`,
      [
        {
          text: 'Cancel',
          style: 'cancel',
        },
        {
          text: 'Archive',
          style: 'destructive',
          onPress: () => {
            void runOperation(async () => {
              await archiveExternalPlatform(account);

              closeForm();
              setMetricAccount(null);
              setMessage('External account archived.');

              await refreshAfterMutation();
            });
          },
        },
      ]
    );
  }

  async function handleRefresh() {
    await runOperation(async () => {
      closeForm();
      setMetricAccount(null);

      try {
        await refresh();
      } catch (failure) {
        setLoadFailed(true);
        throw failure;
      }
    });
  }

  async function openExternalUrl(url: string) {
    if (!isSafeProfileUrl(url)) return;

    try {
      await Linking.openURL(url);
    } catch {
      Alert.alert(
        'Unable to open link',
        'Please try again.'
      );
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

  const selectedPlatform =
    form.platformCode === 'custom'
      ? 'Custom platform'
      : catalogue.find(
          (item) => item.code === form.platformCode
        )?.name ??
        editing?.platform_name ??
        'Select a platform';

  return (
    <View style={styles.container}>
      <Text style={styles.eyebrow}>
        PROFESSIONAL PRESENCE
      </Text>

      <Text style={styles.heading}>
        My platforms
      </Text>

      <Text style={styles.description}>
        Showcase your external accounts, audience
        and creative presence.
      </Text>

      <View style={styles.actions}>
        <Button
          label="+ Add platform"
          primary
          disabled={disabled}
          onPress={openCreate}
        />

        <Button
          label="Refresh"
          disabled={busy || loading}
          onPress={() => void handleRefresh()}
        />
      </View>

      {loading && (
        <ActivityIndicator
          color="#183e2e"
          style={{ marginVertical: 20 }}
        />
      )}

      {error ? (
        <Text
          accessibilityRole="alert"
          style={styles.error}
        >
          {error}
        </Text>
      ) : null}

      {message ? (
        <Text style={styles.success}>
          {message}
        </Text>
      ) : null}

      {!loading &&
        !loadFailed &&
        activeAccounts.length === 0 &&
        !showForm && (
          <View style={styles.emptyState}>
            <Text style={styles.cardHeading}>
              Show the world where you create.
            </Text>

            <Text style={styles.description}>
              Add your social accounts, creative
              networks and professional websites.
            </Text>
          </View>
        )}

      {showForm && !loadFailed && (
        <View style={styles.form}>
          <Text style={styles.cardHeading}>
            {editing
              ? 'Edit external account'
              : 'Add external platform'}
          </Text>

          <Text style={styles.label}>
            Platform
          </Text>

          <Button
            label={selectedPlatform}
            disabled={busy || Boolean(editing)}
            onPress={() =>
              setChoosePlatform(!choosePlatform)
            }
          />

          {choosePlatform && !editing && (
            <View style={styles.options}>
              {catalogue.map((platform) => (
                <Button
                  key={platform.code}
                  label={platform.name}
                  disabled={busy}
                  primary={
                    form.platformCode === platform.code
                  }
                  onPress={() => {
                    updateForm(
                      'platformCode',
                      platform.code
                    );

                    setChoosePlatform(false);
                  }}
                />
              ))}

              <Button
                label="Other / Custom"
                disabled={busy}
                onPress={() => {
                  updateForm('platformCode', 'custom');
                  setChoosePlatform(false);
                }}
              />
            </View>
          )}

          {form.platformCode === 'custom' && (
            <Field
              label="Custom platform name"
              value={form.customPlatformName}
              onChange={(value) =>
                updateForm('customPlatformName', value)
              }
              maxLength={100}
              editable={!busy && !editing}
            />
          )}

          <Field
            label="Account name"
            value={form.accountName}
            onChange={(value) =>
              updateForm('accountName', value)
            }
            maxLength={120}
            editable={!busy}
          />

          <Field
            label="Username or handle"
            value={form.handle}
            onChange={(value) =>
              updateForm('handle', value)
            }
            placeholder="@username"
            maxLength={150}
            editable={!busy}
          />

          <Field
            label="Profile URL"
            value={form.profileUrl}
            onChange={(value) =>
              updateForm('profileUrl', value)
            }
            placeholder="https://..."
            maxLength={2048}
            editable={!busy && !editing}
            url
          />

          {editing && (
            <Text style={styles.smallText}>
              To change the platform or profile URL,
              archive this account and add a new one.
            </Text>
          )}

          <Field
            label="Description"
            value={form.description}
            onChange={(value) =>
              updateForm('description', value)
            }
            maxLength={1000}
            editable={!busy}
            multiline
          />

          <Text style={styles.label}>
            Visibility
          </Text>

          <View style={styles.actions}>
            <Button
              label="Private"
              primary={form.visibility === 'private'}
              disabled={busy}
              onPress={() =>
                updateForm('visibility', 'private')
              }
            />

            <Button
              label="Public"
              primary={form.visibility === 'public'}
              disabled={busy}
              onPress={() =>
                updateForm('visibility', 'public')
              }
            />
          </View>

          <Text style={styles.smallText}>
            {form.visibility === 'public'
              ? 'Visible on your eligible public profile.'
              : 'Only visible in your management workspace.'}
          </Text>

          <Field
            label="Display order"
            value={form.sortOrder}
            onChange={(value) =>
              updateForm('sortOrder', value)
            }
            maxLength={5}
            editable={!busy}
            numeric
          />

          <View style={styles.actions}>
            <Button
              label={busy ? 'Saving...' : 'Save platform'}
              primary
              disabled={busy}
              onPress={() => void handleSave()}
            />

            <Button
              label="Cancel"
              disabled={busy}
              onPress={closeForm}
            />
          </View>
        </View>
      )}

      {metricAccount && !loadFailed && (
        <View style={styles.form}>
          <Text style={styles.cardHeading}>
            Audience measurement
          </Text>

          <Text style={styles.description}>
            {metricAccount.platform_name}
            {' - '}
            {metricAccount.account_name}
          </Text>

          <View style={styles.options}>
            {(Object.keys(metricLabels) as MetricType[])
              .map((type) => (
                <Button
                  key={type}
                  label={metricLabels[type]}
                  primary={metricType === type}
                  disabled={busy}
                  onPress={() => {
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
                />
              ))}
          </View>

          {metricType === 'other' && (
            <Field
              label="Measurement name"
              value={metricLabel}
              onChange={setMetricLabel}
              maxLength={80}
              editable={!busy}
            />
          )}

          <Field
            label="Audience size"
            value={metricValue}
            onChange={setMetricValue}
            maxLength={13}
            editable={!busy}
            numeric
          />

          <Text style={styles.smallText}>
            Audience measurements are self-reported.
            Please ensure your figures are accurate.
          </Text>

          <View style={styles.actions}>
            <Button
              label={busy ? 'Saving...' : 'Save measurement'}
              primary
              disabled={busy}
              onPress={() => void handleMetric()}
            />

            <Button
              label="Cancel"
              disabled={busy}
              onPress={() => setMetricAccount(null)}
            />
          </View>
        </View>
      )}

      {!loading &&
        !loadFailed &&
        visibleAccounts.map((account) => (
          <View
            key={account.account_id}
            style={styles.accountCard}
          >
            <View style={styles.accountHeader}>
              <View style={styles.monogram}>
                <Text style={styles.monogramText}>
                  {account.platform_name
                    .slice(0, 2)
                    .toUpperCase()}
                </Text>
              </View>

              <View style={{ flex: 1 }}>
                <Text style={styles.cardHeading}>
                  {account.platform_name}
                </Text>

                <Text style={styles.description}>
                  {account.account_name}
                </Text>

                {account.handle ? (
                  <Text style={styles.smallText}>
                    {account.handle}
                  </Text>
                ) : null}
              </View>

              <Text style={styles.visibility}>
                {account.status === 'archived'
                  ? 'Archived'
                  : account.visibility === 'public'
                    ? 'Public'
                    : 'Private'}
              </Text>
            </View>

            {account.description ? (
              <Text style={styles.description}>
                {account.description}
              </Text>
            ) : null}

            {isSafeProfileUrl(account.profile_url) && (
              <Button
                label="Visit external profile"
                onPress={() =>
                  void openExternalUrl(account.profile_url)
                }
              />
            )}

            {account.metrics.map((metric) => (
              <View
                key={
                  metric.metric_type +
                  ':' +
                  (metric.custom_metric_label ?? '')
                }
                style={styles.metricCard}
              >
                <Text style={styles.metricNumber}>
                  {formatMetric(metric.metric_value)}
                </Text>

                <Text style={styles.label}>
                  {metric.custom_metric_label ??
                    metricLabels[metric.metric_type]}
                </Text>

                <Text style={styles.smallText}>
                  {formatMetricSource(metric.metric_source)}
                </Text>

                <Text style={styles.smallText}>
                  Updated{' '}
                  {new Date(
                    metric.recorded_at
                  ).toLocaleDateString()}
                </Text>

                {account.status === 'active' && (
                  <Button
                    label="Update measurement"
                    disabled={disabled}
                    onPress={() =>
                      openMetric(
                        account,
                        metric.metric_type,
                        metric.custom_metric_label ??
                          undefined
                      )
                    }
                  />
                )}
              </View>
            ))}

            {account.metrics.length === 0 && (
              <Text style={styles.smallText}>
                No audience measurements added.
              </Text>
            )}

            {account.status === 'active' && (
              <View style={styles.actions}>
                <Button
                  label="Edit"
                  disabled={disabled}
                  onPress={() => openEdit(account)}
                />

                <Button
                  label="+ Audience metric"
                  disabled={disabled}
                  onPress={() => openMetric(account)}
                />

                <Button
                  label="Archive"
                  danger
                  disabled={disabled}
                  onPress={() => handleArchive(account)}
                />
              </View>
            )}
          </View>
        ))}

      {archivedAccounts.length > 0 &&
        !loadFailed && (
          <Button
            label={
              showArchived
                ? 'Hide archived accounts'
                : `Show archived accounts (${archivedAccounts.length})`
            }
            disabled={busy}
            onPress={() =>
              setShowArchived(!showArchived)
            }
          />
        )}

      <Text style={styles.footer}>
        External audience figures are separate from
        RateCard followers. Audiences across platforms
        may overlap.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: '#ffffff',
    borderColor: '#d3d8d0',
    borderWidth: 1,
    borderRadius: 14,
    padding: 18,
    marginVertical: 20,
    gap: 12,
  },

  eyebrow: {
    color: '#526258',
    fontSize: 10,
    letterSpacing: 2,
    fontWeight: '600',
  },

  heading: {
    color: '#183e2e',
    fontSize: 25,
    fontWeight: '600',
  },

  cardHeading: {
    color: '#183e2e',
    fontSize: 17,
    fontWeight: '600',
  },

  description: {
    color: '#526258',
    fontSize: 14,
    lineHeight: 21,
  },

  smallText: {
    color: '#526258',
    fontSize: 12,
    lineHeight: 19,
  },

  button: {
    borderWidth: 1,
    borderColor: '#d3d8d0',
    backgroundColor: '#ffffff',
    borderRadius: 8,
    paddingVertical: 12,
    paddingHorizontal: 14,
    justifyContent: 'center',
    alignItems: 'center',
    minHeight: 44,
  },

  primaryButton: {
    backgroundColor: '#183e2e',
    borderColor: '#183e2e',
  },

  buttonText: {
    color: '#183e2e',
    fontSize: 13,
    fontWeight: '600',
    textAlign: 'center',
  },

  primaryButtonText: {
    color: '#ffffff',
  },

  dangerButton: {
    borderColor: '#ead5d5',
    backgroundColor: '#fffafa',
  },

  dangerText: {
    color: '#a63232',
  },

  disabled: {
    opacity: 0.5,
  },

  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },

  options: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginVertical: 6,
  },

  emptyState: {
    backgroundColor: '#f6f5ef',
    borderRadius: 10,
    padding: 16,
    gap: 8,
  },

  form: {
    backgroundColor: '#f6f5ef',
    borderWidth: 1,
    borderColor: '#d3d8d0',
    borderRadius: 10,
    padding: 14,
    gap: 12,
  },

  field: {
    gap: 6,
  },

  label: {
    color: '#18241e',
    fontSize: 13,
    fontWeight: '500',
  },

  input: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#d3d8d0',
    borderRadius: 8,
    minHeight: 46,
    padding: 12,
    color: '#18241e',
    fontSize: 14,
  },

  multiline: {
    minHeight: 90,
    textAlignVertical: 'top',
  },

  accountCard: {
    borderWidth: 1,
    borderColor: '#d3d8d0',
    borderRadius: 10,
    padding: 14,
    gap: 12,
  },

  accountHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },

  monogram: {
    width: 44,
    height: 44,
    borderRadius: 10,
    backgroundColor: '#edf2ed',
    alignItems: 'center',
    justifyContent: 'center',
  },

  monogramText: {
    color: '#183e2e',
    fontWeight: '700',
    fontSize: 16,
  },

  visibility: {
    backgroundColor: '#edf2ed',
    color: '#526258',
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 12,
    fontSize: 11,
  },

  metricCard: {
    backgroundColor: '#f6f5ef',
    borderRadius: 8,
    padding: 14,
    gap: 5,
  },

  metricNumber: {
    color: '#183e2e',
    fontSize: 28,
    fontWeight: '600',
  },

  error: {
    backgroundColor: '#fef2f2',
    color: '#b91c1c',
    padding: 12,
    borderRadius: 8,
    fontSize: 13,
  },

  success: {
    backgroundColor: '#f0fdf4',
    color: '#15803d',
    padding: 12,
    borderRadius: 8,
    fontSize: 13,
  },

  footer: {
    borderTopWidth: 1,
    borderTopColor: '#d3d8d0',
    paddingTop: 12,
    color: '#858d88',
    fontSize: 12,
    lineHeight: 19,
  },
});
