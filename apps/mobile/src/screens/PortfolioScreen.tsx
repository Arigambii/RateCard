import { useScreenOperationGuard } from '../lib/useScreenOperationGuard';
import type { ScreenOperation } from '../lib/screenOperationGuard';

import { useCallback, useRef, useState } from 'react';

import {
  ActivityIndicator,
  Alert,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { SafeAreaView } from 'react-native-safe-area-context';

import { useFocusEffect } from '@react-navigation/native';

import type {
  NativeStackScreenProps,
} from '@react-navigation/native-stack';

import type {
  ProfileStackParamList,
} from '../types/navigation';

import {
  loadPortfolio,
  changeProjectStatus,
  deleteProject,
  getErrorMessage,
  type Project,
  type ProjectStatus,
  type PortfolioIdentity,
} from '../lib/portfolio';

type Props = NativeStackScreenProps<
  ProfileStackParamList,
  'Portfolio'
>;

type Filter = ProjectStatus | 'all';

const FILTERS: {
  value: Filter;
  label: string;
}[] = [
  { value: 'all', label: 'All' },
  { value: 'published', label: 'Published' },
  { value: 'draft', label: 'Drafts' },
  { value: 'archived', label: 'Archived' },
];

function statusLabel(status: ProjectStatus) {
  switch (status) {
    case 'published':
      return 'Published';
    case 'archived':
      return 'Archived';
    default:
      return 'Private draft';
  }
}

export default function PortfolioScreen({
  navigation,
}: Props) {
  const [identity, setIdentity] =
    useState<PortfolioIdentity | null>(null);

  const [projects, setProjects] =
    useState<Project[]>([]);

  const [filter, setFilter] =
    useState<Filter>('all');

  const [loading, setLoading] = useState(true);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);

  const [message, setMessage] = useState('');
  const [success, setSuccess] = useState(false);

  const {
    interactive,
    capture,
    isCurrent,
    verify,
  } = useScreenOperationGuard();

  const validatedOperation = useRef<ScreenOperation | null>(null);
  const requestId = useRef(0);
  const mutationLock = useRef(false);

  const refresh = useCallback(async () => {
    const operation = capture();

    if (!operation) return;

    const id = ++requestId.current;
    validatedOperation.current = null;

    setLoading(true);
    setReady(false);

    try {
      await verify(operation);

      const result = await loadPortfolio(operation.scope);

      await verify(operation);

      if (id !== requestId.current || !isCurrent(operation)) return;

      setIdentity(result.identity);
      setProjects(result.projects);
      validatedOperation.current = operation;
      setReady(true);

    } catch (error) {
      if (id !== requestId.current || !isCurrent(operation)) return;

      setIdentity(null);
      setProjects([]);
      setSuccess(false);
      setMessage(getErrorMessage(error));

    } finally {
      if (id === requestId.current && isCurrent(operation)) {
        setLoading(false);
      }
    }
  }, [capture, isCurrent, verify]);

  useFocusEffect(
    useCallback(() => {
      if (interactive) {
        void refresh();
      } else {
        validatedOperation.current = null;
        setReady(false);
      }

      return () => {
        requestId.current++;
        validatedOperation.current = null;
      };
    }, [interactive, refresh])
  );

  async function updateStatus(
    project: Project,
    status: ProjectStatus,
    operation = validatedOperation.current
  ) {
    if (
      !isCurrent(operation) ||
      operation !== validatedOperation.current ||
      mutationLock.current ||
      project.status === status
    ) {
      return;
    }

    mutationLock.current = true;

    setBusy(true);
    setMessage('');
    setSuccess(false);

    try {
      await verify(operation);
      if (operation !== validatedOperation.current) return;

      await changeProjectStatus(project, status, operation.scope);

      await verify(operation);

      setSuccess(true);

      setMessage(
        status === 'published'
          ? 'Project published successfully.'
          : status === 'archived'
            ? 'Project archived successfully.'
            : 'Project returned to private draft.'
      );

    } catch (error) {
      if (isCurrent(operation)) {
        setMessage(getErrorMessage(error));
      }

    } finally {
      mutationLock.current = false;
      setBusy(false);

      if (capture()) {
        await refresh();
      }
    }
  }

  async function performDelete(
    project: Project,
    operation: ScreenOperation
  ) {
    if (
      mutationLock.current ||
      !isCurrent(operation) ||
      operation !== validatedOperation.current
    ) return;

    mutationLock.current = true;

    setBusy(true);
    setMessage('');
    setSuccess(false);

    try {
      await verify(operation);
      if (operation !== validatedOperation.current) return;

      await deleteProject(project, operation.scope);

      await verify(operation);

      setSuccess(true);
      setMessage('Portfolio project deleted.');

    } catch (error) {
      if (isCurrent(operation)) {
        setMessage(getErrorMessage(error));
      }

    } finally {
      mutationLock.current = false;
      setBusy(false);

      if (capture()) {
        await refresh();
      }
    }
  }

  function confirmDelete(project: Project) {
    const operation = validatedOperation.current;

    if (busy || loading || !ready || !isCurrent(operation)) return;

    Alert.alert(
      'Delete project?',
      `Permanently delete "${project.title}"? This action cannot be undone.`,
      [
        {
          text: 'Cancel',
          style: 'cancel',
        },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => void performDelete(project, operation),
        },
      ]
    );
  }

  function confirmPublish(project: Project) {
    const operation = validatedOperation.current;

    if (busy || loading || !ready || !isCurrent(operation)) return;

    Alert.alert(
      'Publish project?',
      'This project may become publicly visible on your professional profile.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Publish',
          onPress: () =>
            void updateStatus(project, 'published', operation),
        },
      ]
    );
  }

  const visibleProjects = projects.filter(
    project =>
      filter === 'all' ||
      project.status === filter
  );

  const statistics = [
    { label: 'Projects', value: projects.length },
    {
      label: 'Published',
      value: projects.filter(
        p => p.status === 'published'
      ).length,
    },
    {
      label: 'Drafts',
      value: projects.filter(
        p => p.status === 'draft'
      ).length,
    },
    {
      label: 'Archived',
      value: projects.filter(
        p => p.status === 'archived'
      ).length,
    },
  ];

  const publicIdentity =
    identity?.status === 'published' &&
    identity?.audience === 'public';

  const disabled =
    busy ||
    loading ||
    !ready ||
    !interactive ||
    !isCurrent(validatedOperation.current);

  return (
    <SafeAreaView
      style={styles.screen}
      edges={['top']}
    >
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={loading}
            onRefresh={() => {
              if (!busy) void refresh();
            }}
            tintColor="#183e2e"
          />
        }
      >
        <Pressable
          accessibilityRole="button"
          onPress={() => navigation.goBack()}
          disabled={busy}
        >
          <Text style={styles.back}>
            Back to profile
          </Text>
        </Pressable>

        <Text style={styles.eyebrow}>
          YOUR PROFESSIONAL WORK
        </Text>

        <Text style={styles.title}>
          Your portfolio.
        </Text>

        <Text style={styles.description}>
          Showcase your capabilities through the
          work you have created and delivered.
        </Text>

        {message !== '' && (
          <Text
            accessibilityLiveRegion="polite"
            style={
              success
                ? styles.success
                : styles.error
            }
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
            <Text style={styles.heading}>
              Unable to load portfolio
            </Text>

            <Pressable
              style={styles.primaryButton}
              onPress={() => void refresh()}
            >
              <Text style={styles.primaryText}>
                Try again
              </Text>
            </Pressable>
          </View>
        ) : !identity ? (
          <View style={styles.card}>
            <Text style={styles.heading}>
              Create your professional identity.
            </Text>

            <Text style={styles.description}>
              You need a professional profile
              before creating portfolio projects.
            </Text>

            <Pressable
              style={styles.primaryButton}
              onPress={() =>
                navigation.navigate('EditProfile')
              }
            >
              <Text style={styles.primaryText}>
                Create your profile
              </Text>
            </Pressable>
          </View>
        ) : (
          <>
            <View style={styles.statsGrid}>
              {statistics.map(item => (
                <View
                  key={item.label}
                  style={styles.statCard}
                >
                  <Text style={styles.helper}>
                    {item.label}
                  </Text>

                  <Text style={styles.statValue}>
                    {item.value}
                  </Text>
                </View>
              ))}
            </View>

            {!publicIdentity && (
              <Text style={styles.notice}>
                Your professional profile is private.
                Published projects will remain
                inaccessible to public visitors.
              </Text>
            )}

            <View style={styles.toolbar}>
              <Text style={styles.heading}>
                Portfolio projects
              </Text>

              <Text style={styles.helper}>
                {projects.length}/100 projects
              </Text>
            </View>

            <Pressable
              disabled={
                disabled ||
                projects.length >= 100
              }
              style={[
                styles.primaryButton,
                (
                  disabled ||
                  projects.length >= 100
                ) && styles.disabled,
              ]}
              onPress={() =>
                navigation.navigate(
                  'PortfolioEditor',
                  {}
                )
              }
            >
              <Text style={styles.primaryText}>
                + Add project
              </Text>
            </Pressable>

            <View style={styles.filters}>
              {FILTERS.map(item => (
                <Pressable
                  key={item.value}
                  accessibilityRole="button"
                  accessibilityState={{
                    selected: filter === item.value,
                  }}
                  onPress={() => setFilter(item.value)}
                  style={[
                    styles.filterButton,
                    filter === item.value &&
                      styles.selectedFilter,
                  ]}
                >
                  <Text
                    style={[
                      styles.filterText,
                      filter === item.value &&
                        styles.selectedFilterText,
                    ]}
                  >
                    {item.label}
                  </Text>
                </Pressable>
              ))}
            </View>

            {visibleProjects.length === 0 && (
              <View style={styles.card}>
                <Text style={styles.heading}>
                  {projects.length === 0
                    ? 'Your work deserves to be seen.'
                    : 'No matching projects.'}
                </Text>

                <Text style={styles.description}>
                  {projects.length === 0
                    ? 'Add your first portfolio project.'
                    : 'Select another project filter.'}
                </Text>
              </View>
            )}

            {visibleProjects.map(project => (
              <View
                key={project.id}
                style={styles.projectCard}
              >
                <View style={styles.projectCover}>
                  <Text style={styles.coverText}>
                    RATECARD / PORTFOLIO
                  </Text>

                  {project.featured && (
                    <Text style={styles.featured}>
                      Featured
                    </Text>
                  )}
                </View>

                <View style={styles.projectBody}>
                  <Text
                    style={[
                      styles.status,
                      project.status === 'published' &&
                        styles.publishedStatus,
                    ]}
                  >
                    {statusLabel(project.status)}
                  </Text>

                  <Text style={styles.projectTitle}>
                    {project.title}
                  </Text>

                  {project.client_name && (
                    <Text style={styles.helper}>
                      Client: {project.client_name}
                    </Text>
                  )}

                  <Text
                    style={styles.description}
                    numberOfLines={4}
                  >
                    {project.description ||
                      'No description provided.'}
                  </Text>

                  {(project.start_date ||
                    project.end_date) && (
                    <Text style={styles.helper}>
                      {[
                        project.start_date,
                        project.end_date,
                      ].filter(Boolean).join(' - ')}
                    </Text>
                  )}

                  <Pressable
                    disabled={disabled}
                    style={[
                      styles.primaryButton,
                      disabled && styles.disabled,
                    ]}
                    onPress={() =>
                      navigation.navigate(
                        'PortfolioMedia',
                        { projectId: project.id }
                      )
                    }
                  >
                    <Text style={styles.primaryText}>
                      Manage images
                    </Text>
                  </Pressable>

                  <View style={styles.actions}>
                    <Pressable
                      disabled={disabled}
                      style={styles.secondaryButton}
                      onPress={() =>
                        navigation.navigate(
                          'PortfolioEditor',
                          { projectId: project.id }
                        )
                      }
                    >
                      <Text style={styles.secondaryText}>
                        Edit
                      </Text>
                    </Pressable>

                    <Pressable
                      disabled={disabled}
                      style={styles.secondaryButton}
                      onPress={() => confirmDelete(project)}
                    >
                      <Text style={styles.deleteText}>
                        Delete
                      </Text>
                    </Pressable>
                  </View>

                  <View style={styles.actions}>
                    {project.status !== 'published' && (
                      <Pressable
                        disabled={disabled}
                        style={styles.secondaryButton}
                        onPress={() =>
                          confirmPublish(project)
                        }
                      >
                        <Text style={styles.secondaryText}>
                          Publish
                        </Text>
                      </Pressable>
                    )}

                    {project.status !== 'draft' && (
                      <Pressable
                        disabled={disabled}
                        style={styles.secondaryButton}
                        onPress={() =>
                          void updateStatus(
                            project,
                            'draft'
                          )
                        }
                      >
                        <Text style={styles.secondaryText}>
                          {project.status === 'archived'
                            ? 'Restore'
                            : 'Unpublish'}
                        </Text>
                      </Pressable>
                    )}

                    {project.status !== 'archived' && (
                      <Pressable
                        disabled={disabled}
                        style={styles.secondaryButton}
                        onPress={() =>
                          void updateStatus(
                            project,
                            'archived'
                          )
                        }
                      >
                        <Text style={styles.secondaryText}>
                          Archive
                        </Text>
                      </Pressable>
                    )}
                  </View>
                </View>
              </View>
            ))}
          </>
        )}

        <Text style={styles.footer}>
          RateCard. | Professional portfolio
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
    fontSize: 38,
    fontWeight: '600',
    color: '#18241e',
    letterSpacing: -1.2,
    marginVertical: 16,
  },
  description: {
    color: '#526258',
    fontSize: 15,
    lineHeight: 23,
  },
  heading: {
    fontSize: 21,
    fontWeight: '600',
    color: '#18241e',
    marginBottom: 8,
  },
  helper: {
    color: '#526258',
    fontSize: 13,
    lineHeight: 20,
  },
  statsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: 12,
    marginVertical: 24,
  },
  statCard: {
    width: '48%',
    backgroundColor: '#ffffff',
    borderColor: '#d3d8d0',
    borderWidth: 1,
    borderRadius: 12,
    padding: 18,
  },
  statValue: {
    fontSize: 30,
    color: '#183e2e',
    fontWeight: '600',
    marginTop: 8,
  },
  card: {
    backgroundColor: '#ffffff',
    borderColor: '#d3d8d0',
    borderWidth: 1,
    borderRadius: 16,
    padding: 22,
    marginTop: 20,
  },
  notice: {
    backgroundColor: '#e4ebe3',
    color: '#435b4c',
    padding: 16,
    borderRadius: 8,
    fontSize: 13,
    lineHeight: 21,
  },
  toolbar: {
    marginTop: 28,
  },
  primaryButton: {
    backgroundColor: '#183e2e',
    padding: 16,
    borderRadius: 8,
    alignItems: 'center',
    marginTop: 16,
  },
  primaryText: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '600',
  },
  secondaryButton: {
    backgroundColor: '#ffffff',
    borderColor: '#d3d8d0',
    borderWidth: 1,
    borderRadius: 8,
    paddingVertical: 12,
    paddingHorizontal: 16,
    alignItems: 'center',
  },
  secondaryText: {
    color: '#183e2e',
    fontSize: 13,
    fontWeight: '600',
  },
  deleteText: {
    color: '#b91c1c',
    fontSize: 13,
    fontWeight: '600',
  },
  disabled: {
    opacity: 0.5,
  },
  filters: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginVertical: 24,
  },
  filterButton: {
    backgroundColor: '#ffffff',
    borderColor: '#d3d8d0',
    borderWidth: 1,
    borderRadius: 24,
    paddingVertical: 10,
    paddingHorizontal: 15,
  },
  filterText: {
    color: '#526258',
    fontSize: 12,
  },
  selectedFilter: {
    backgroundColor: '#183e2e',
    borderColor: '#183e2e',
  },
  selectedFilterText: {
    color: '#ffffff',
    fontWeight: '600',
  },
  projectCard: {
    backgroundColor: '#ffffff',
    borderColor: '#d3d8d0',
    borderWidth: 1,
    borderRadius: 16,
    overflow: 'hidden',
    marginBottom: 20,
  },
  projectCover: {
    backgroundColor: '#183e2e',
    minHeight: 110,
    padding: 20,
    justifyContent: 'space-between',
  },
  coverText: {
    color: '#e3eae4',
    fontSize: 10,
    letterSpacing: 1.5,
  },
  featured: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '600',
  },
  projectBody: {
    padding: 20,
    gap: 10,
  },
  projectTitle: {
    color: '#18241e',
    fontSize: 23,
    fontWeight: '600',
  },
  status: {
    color: '#526258',
    fontSize: 12,
    fontWeight: '600',
  },
  publishedStatus: {
    color: '#166534',
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 6,
  },
  success: {
    backgroundColor: '#f0fdf4',
    color: '#15803d',
    padding: 16,
    borderRadius: 8,
    marginTop: 16,
  },
  error: {
    backgroundColor: '#fef2f2',
    color: '#b91c1c',
    padding: 16,
    borderRadius: 8,
    marginTop: 16,
  },
  footer: {
    fontSize: 12,
    color: '#526258',
    textAlign: 'center',
    marginTop: 32,
  },
});
