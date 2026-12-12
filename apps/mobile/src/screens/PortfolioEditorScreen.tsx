import { useScreenOperationGuard } from '../lib/useScreenOperationGuard';
import type { ScreenOperation } from '../lib/screenOperationGuard';

import {
  useEffect,
  useRef,
  useState,
} from 'react';

import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';

import { SafeAreaView } from 'react-native-safe-area-context';

import type {
  NativeStackScreenProps,
} from '@react-navigation/native-stack';

import type {
  ProfileStackParamList,
} from '../types/navigation';

import {
  EMPTY_PROJECT_FORM,
  loadPortfolio,
  projectToForm,
  saveProject,
  validateProject,
  getErrorMessage,
  PartialProjectSaveError,
  type Project,
  type ProjectForm,
  type ProjectStatus,
  type PortfolioIdentity,
} from '../lib/portfolio';

type Props = NativeStackScreenProps<
  ProfileStackParamList,
  'PortfolioEditor'
>;

const STATUSES: {
  value: ProjectStatus;
  label: string;
}[] = [
  { value: 'draft', label: 'Private draft' },
  { value: 'published', label: 'Published' },
  { value: 'archived', label: 'Archived' },
];

export default function PortfolioEditorScreen({
  navigation,
  route,
}: Props) {
  const projectId = route.params?.projectId;

  const [identity, setIdentity] =
    useState<PortfolioIdentity | null>(null);

  const [project, setProject] =
    useState<Project | null>(null);

  const [form, setForm] =
    useState<ProjectForm>({
      ...EMPTY_PROJECT_FORM,
    });

  const [sortOrder, setSortOrder] =
    useState('0');

  const [loading, setLoading] = useState(true);
  const [ready, setReady] = useState(false);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [message, setMessage] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  const {
    interactive,
    capture,
    isCurrent,
    verify,
  } = useScreenOperationGuard();

  const validatedOperation = useRef<ScreenOperation | null>(null);
  const loadedProject = useRef<{
    userId: string;
    projectId: string | undefined;
    reloadKey: number;
    version: Project['version'] | null;
  } | null>(null);

  const saveLock = useRef(false);
  const allowLeave = useRef(false);

  useEffect(() => {
    let mounted = true;
    validatedOperation.current = null;

    if (!interactive) {
      setReady(false);
      return;
    }

    const operation = capture();

    if (!operation) {
      setReady(false);
      return;
    }

    const currentOperation = operation;

    async function initialise() {
      setLoading(true);
      setReady(false);
      setMessage('');

      try {
        await verify(currentOperation);

        const result = await loadPortfolio(currentOperation.scope);

        await verify(currentOperation);

        if (!mounted || !isCurrent(currentOperation)) return;

        if (!result.identity) {
          throw new Error(
            'Create your professional profile first.'
          );
        }

        if (!mounted || !isCurrent(currentOperation)) return;

        setIdentity(result.identity);

        if (projectId) {
          const existing = result.projects.find(
            item => item.id === projectId
          );

          if (!existing) {
            throw new Error(
              'Project not found or access denied.'
            );
          }

          const previous = loadedProject.current;

          const sameEditor =
            previous?.userId === currentOperation.scope.userId &&
            previous.projectId === projectId &&
            previous.reloadKey === reloadKey;

          if (sameEditor && previous.version !== existing.version) {
            throw new Error(
              'This project changed while you were editing. Reload before saving.'
            );
          }

          setProject(existing);

          if (!sameEditor) {
            setForm(projectToForm(existing));
            setSortOrder(String(existing.sort_order));
            setDirty(false);
          }

          loadedProject.current = {
            userId: currentOperation.scope.userId,
            projectId,
            reloadKey,
            version: existing.version,
          };

        } else {
          const previous = loadedProject.current;

          const sameEditor =
            previous?.userId === currentOperation.scope.userId &&
            previous.projectId === projectId &&
            previous.reloadKey === reloadKey;

          setProject(null);

          if (!sameEditor) {
            setForm({ ...EMPTY_PROJECT_FORM });
            setSortOrder('0');
            setDirty(false);
          }

          loadedProject.current = {
            userId: currentOperation.scope.userId,
            projectId,
            reloadKey,
            version: null,
          };
        }

        validatedOperation.current = currentOperation;
        setReady(true);

      } catch (error) {
        if (mounted && isCurrent(currentOperation)) {
          setMessage(getErrorMessage(error));
        }

      } finally {
        if (mounted && isCurrent(currentOperation)) {
          setLoading(false);
        }
      }
    }

    void initialise();

    return () => {
      mounted = false;
      validatedOperation.current = null;
    };
  }, [
    projectId,
    reloadKey,
    interactive,
    capture,
    isCurrent,
    verify,
  ]);

  useEffect(() => {
    return navigation.addListener(
      'beforeRemove',
      event => {
        if (allowLeave.current) return;

        if (saveLock.current) {
          event.preventDefault();
          return;
        }

        if (!dirty) return;

        event.preventDefault();

        const operation = capture();

        if (!operation) return;

        Alert.alert(
          'Discard changes?',
          'Your unsaved project changes will be lost.',
          [
            {
              text: 'Keep editing',
              style: 'cancel',
            },
            {
              text: 'Discard',
              style: 'destructive',
              onPress: () => {
                if (!isCurrent(operation)) return;

                allowLeave.current = true;
                navigation.dispatch(event.data.action);
              },
            },
          ]
        );
      }
    );
  }, [navigation, dirty, capture, isCurrent]);

  function updateForm<K extends keyof ProjectForm>(
    key: K,
    value: ProjectForm[K]
  ) {
    if (
      !interactive ||
      !isCurrent(validatedOperation.current) ||
      saveLock.current
    ) return;

    setForm(previous => ({
      ...previous,
      [key]: value,
    }));

    setDirty(true);
    setMessage('');
  }

  async function performSave(
    candidate: ProjectForm,
    operation: ScreenOperation
  ) {
    if (
      !isCurrent(operation) ||
      operation !== validatedOperation.current ||
      !identity ||
      !ready ||
      saveLock.current
    ) {
      return;
    }

    saveLock.current = true;
    setSaving(true);
    setMessage('');

    try {
      await verify(operation);

      if (operation !== validatedOperation.current) return;

      await saveProject(
        identity.id,
        candidate,
        project,
        operation.scope
      );

      await verify(operation);

      if (operation !== validatedOperation.current) return;

      validatedOperation.current = null;
      allowLeave.current = true;
      setDirty(false);

      navigation.goBack();

    } catch (error) {
      if (
        !isCurrent(operation) ||
        operation !== validatedOperation.current
      ) return;

      setMessage(getErrorMessage(error));

      if (error instanceof PartialProjectSaveError) {
        validatedOperation.current = null;
        setReady(false);

        Alert.alert(
          'Project partially saved',
          'Some changes were saved. Return to the portfolio and reopen the project.',
          [
            {
              text: 'Return to portfolio',
              onPress: () => {
                if (!isCurrent(operation)) return;

                allowLeave.current = true;
                navigation.goBack();
              },
            },
          ],
          { cancelable: false }
        );
      }

    } finally {
      saveLock.current = false;
      setSaving(false);
    }
  }

  function handleSave() {
    const operation = validatedOperation.current;

    if (
      !interactive ||
      !isCurrent(operation) ||
      !ready ||
      saving ||
      saveLock.current
    ) {
      return;
    }

    if (!/^\d+$/.test(sortOrder.trim())) {
      setMessage(
        'Enter a valid non-negative display order.'
      );
      return;
    }

    const candidate: ProjectForm = {
      ...form,
      sortOrder: Number(sortOrder),
    };

    const validation = validateProject(candidate);

    if (validation) {
      setMessage(validation);
      return;
    }

    if (
      candidate.status === 'published' &&
      project?.status !== 'published'
    ) {
      Alert.alert(
        'Publish project?',
        'This project may become publicly visible on your professional profile.',
        [
          {
            text: 'Cancel',
            style: 'cancel',
          },
          {
            text: 'Publish',
            onPress: () =>
              void performSave(candidate, operation),
          },
        ]
      );

      return;
    }

    void performSave(candidate, operation);
  }

  const fields = [
    {
      key: 'title',
      label: 'Project title',
      placeholder: 'Digital brand campaign',
      maxLength: 150,
    },
    {
      key: 'clientName',
      label: 'Client or brand',
      placeholder: 'Client or organisation',
      maxLength: 150,
    },
    {
      key: 'description',
      label: 'Project description',
      placeholder: 'Describe your work and achievements.',
      maxLength: 10000,
    },
    {
      key: 'projectUrl',
      label: 'External project link',
      placeholder: 'https://example.com',
      maxLength: 2048,
    },
    {
      key: 'startDate',
      label: 'Start date',
      placeholder: 'YYYY-MM-DD',
      maxLength: 10,
    },
    {
      key: 'endDate',
      label: 'End date',
      placeholder: 'YYYY-MM-DD',
      maxLength: 10,
    },
  ] as const;

  return (
    <SafeAreaView
      style={styles.screen}
      edges={['top']}
    >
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
          <Pressable
            accessibilityRole="button"
            disabled={saving}
            onPress={() => navigation.goBack()}
          >
            <Text style={styles.back}>
              Back to portfolio
            </Text>
          </Pressable>

          <Text style={styles.eyebrow}>
            PORTFOLIO EDITOR
          </Text>

          <Text style={styles.title}>
            {projectId
              ? 'Edit your project.'
              : 'Create a project.'}
          </Text>

          <Text style={styles.description}>
            Showcase your capabilities, experience
            and professional achievements.
          </Text>

          {message !== '' && (
            <Text
              accessibilityLiveRegion="polite"
              style={styles.error}
            >
              {message}
            </Text>
          )}

          {loading ? (
            <ActivityIndicator
              size="large"
              color="#183e2e"
              style={{ marginTop: 36 }}
            />
          ) : !ready ? (
            <View style={styles.card}>
              <Text style={styles.description}>
                Unable to continue editing.
                Return to your portfolio to reload
                the latest project information.
              </Text>

              {!dirty && (
                <Pressable
                  style={styles.secondaryButton}
                  onPress={() =>
                    setReloadKey(value => value + 1)
                  }
                >
                  <Text style={styles.secondaryText}>
                    Try again
                  </Text>
                </Pressable>
              )}
            </View>
          ) : (
            <>
              <View style={styles.card}>
                <Text style={styles.heading}>
                  Project details
                </Text>

                {fields.map(field => (
                  <View key={field.key}>
                    <Text style={styles.label}>
                      {field.label}
                    </Text>

                    <TextInput
                      accessibilityLabel={field.label}
                      value={form[field.key]}
                      onChangeText={value =>
                        updateForm(field.key, value)
                      }
                      placeholder={field.placeholder}
                      placeholderTextColor="#858d88"
                      maxLength={field.maxLength}
                      editable={!saving}
                      multiline={
                        field.key === 'description'
                      }
                      autoCapitalize={
                        field.key === 'projectUrl'
                          ? 'none'
                          : 'sentences'
                      }
                      autoCorrect={
                        field.key !== 'projectUrl'
                      }
                      keyboardType={
                        field.key === 'projectUrl'
                          ? 'url'
                          : 'default'
                      }
                      style={[
                        styles.input,
                        field.key === 'description' &&
                          styles.textarea,
                      ]}
                    />

                    {field.key === 'description' && (
                      <Text style={styles.helper}>
                        {form.description.length}/10000
                      </Text>
                    )}
                  </View>
                ))}
              </View>

              <View style={styles.card}>
                <Text style={styles.heading}>
                  Display settings
                </Text>

                <View style={styles.switchRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.label}>
                      Featured project
                    </Text>

                    <Text style={styles.helper}>
                      Featured projects appear first.
                    </Text>
                  </View>

                  <Switch
                    accessibilityLabel="Featured project"
                    disabled={saving}
                    value={form.featured}
                    onValueChange={value =>
                      updateForm('featured', value)
                    }
                    trackColor={{
                      false: '#d3d8d0',
                      true: '#527260',
                    }}
                    thumbColor="#ffffff"
                  />
                </View>

                <Text style={styles.label}>
                  Display order
                </Text>

                <TextInput
                  accessibilityLabel="Display order"
                  value={sortOrder}
                  keyboardType="number-pad"
                  editable={!saving}
                  onChangeText={value => {
                    setSortOrder(value);
                    setDirty(true);
                  }}
                  style={styles.input}
                />

                <Text style={styles.helper}>
                  Lower numbers appear first.
                </Text>

                <Text style={styles.label}>
                  Publication status
                </Text>

                {STATUSES.map(status => (
                  <Pressable
                    key={status.value}
                    disabled={saving}
                    accessibilityRole="radio"
                    accessibilityState={{
                      checked:
                        form.status === status.value,
                    }}
                    onPress={() =>
                      updateForm(
                        'status',
                        status.value
                      )
                    }
                    style={[
                      styles.statusOption,
                      form.status === status.value &&
                        styles.selectedStatus,
                    ]}
                  >
                    <Text
                      style={[
                        styles.statusText,
                        form.status === status.value &&
                          styles.selectedStatusText,
                      ]}
                    >
                      {status.label}
                    </Text>
                  </Pressable>
                ))}

                <Text style={styles.helper}>
                  Only published projects on public
                  professional profiles are accessible
                  to public visitors.
                </Text>
              </View>

              <Pressable
                accessibilityRole="button"
                disabled={saving}
                onPress={handleSave}
                style={[
                  styles.primaryButton,
                  saving && styles.disabled,
                ]}
              >
                {saving ? (
                  <ActivityIndicator color="#ffffff" />
                ) : (
                  <Text style={styles.primaryText}>
                    Save project
                  </Text>
                )}
              </Pressable>

              <Pressable
                disabled={saving}
                onPress={() => navigation.goBack()}
                style={styles.secondaryButton}
              >
                <Text style={styles.secondaryText}>
                  Cancel
                </Text>
              </Pressable>
            </>
          )}

          <Text style={styles.footer}>
            RateCard. | Professional portfolio
          </Text>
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
    padding: 24,
    paddingBottom: 48,
  },
  back: {
    color: '#183e2e',
    fontSize: 14,
    fontWeight: '600',
    marginBottom: 28,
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
    borderColor: '#d3d8d0',
    borderWidth: 1,
    borderRadius: 16,
    padding: 20,
    marginTop: 24,
  },
  heading: {
    color: '#18241e',
    fontSize: 21,
    fontWeight: '600',
    marginBottom: 8,
  },
  label: {
    color: '#526258',
    fontSize: 14,
    fontWeight: '500',
    marginTop: 18,
    marginBottom: 8,
  },
  input: {
    backgroundColor: '#ffffff',
    color: '#18241e',
    borderColor: '#d3d8d0',
    borderWidth: 1,
    borderRadius: 8,
    padding: 14,
    fontSize: 16,
  },
  textarea: {
    minHeight: 160,
    textAlignVertical: 'top',
  },
  helper: {
    color: '#526258',
    fontSize: 12,
    lineHeight: 19,
    marginTop: 8,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  statusOption: {
    backgroundColor: '#ffffff',
    borderColor: '#d3d8d0',
    borderWidth: 1,
    borderRadius: 8,
    padding: 14,
    marginBottom: 8,
  },
  selectedStatus: {
    backgroundColor: '#183e2e',
    borderColor: '#183e2e',
  },
  statusText: {
    color: '#526258',
    fontSize: 14,
  },
  selectedStatusText: {
    color: '#ffffff',
    fontWeight: '600',
  },
  primaryButton: {
    backgroundColor: '#183e2e',
    borderRadius: 8,
    padding: 16,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 52,
    marginTop: 24,
  },
  primaryText: {
    color: '#ffffff',
    fontSize: 16,
    fontWeight: '600',
  },
  secondaryButton: {
    backgroundColor: '#ffffff',
    borderColor: '#183e2e',
    borderWidth: 1,
    borderRadius: 8,
    padding: 15,
    alignItems: 'center',
    marginTop: 12,
  },
  secondaryText: {
    color: '#183e2e',
    fontSize: 14,
    fontWeight: '600',
  },
  disabled: {
    opacity: 0.6,
  },
  error: {
    color: '#b91c1c',
    backgroundColor: '#fef2f2',
    borderRadius: 8,
    padding: 16,
    marginTop: 20,
    lineHeight: 21,
  },
  footer: {
    color: '#526258',
    fontSize: 12,
    textAlign: 'center',
    marginTop: 32,
  },
});
