'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { supabase } from '../../../lib/supabase';
import PortfolioMediaManager from '../../../components/PortfolioMediaManager';

type ProjectStatus = 'draft' | 'published' | 'archived';

type Project = {
  id: string;
  identity_id: string;
  title: string;
  description: string | null;
  client_name: string | null;
  project_url: string | null;
  start_date: string | null;
  end_date: string | null;
  status: ProjectStatus;
  featured: boolean;
  sort_order: number;
  version: number;
  created_at: string;
  updated_at: string;
  published_at: string | null;
};

type Identity = {
  id: string;
  handle: string;
  display_name: string;
  status: string;
  audience: string;
};

type ProjectForm = {
  title: string;
  description: string;
  clientName: string;
  projectUrl: string;
  startDate: string;
  endDate: string;
  featured: boolean;
  sortOrder: number;
  status: ProjectStatus;
};

const EMPTY_FORM: ProjectForm = {
  title: '',
  description: '',
  clientName: '',
  projectUrl: '',
  startDate: '',
  endDate: '',
  featured: false,
  sortOrder: 0,
  status: 'draft',
};

export default function ProjectsWorkspace() {
  const router = useRouter();

  const [identity, setIdentity] =
    useState<Identity | null>(null);

  const [projects, setProjects] =
    useState<Project[]>([]);

  const [loading, setLoading] = useState(true);
  const [ready, setReady] = useState(false);
  const [saving, setSaving] = useState(false);

  const [refreshKey, setRefreshKey] = useState(0);

  const [editingProject, setEditingProject] =
    useState<Project | null>(null);

  const [mediaProject, setMediaProject] =
    useState<Project | null>(null);

  const [showEditor, setShowEditor] = useState(false);

  const [form, setForm] =
    useState<ProjectForm>({ ...EMPTY_FORM });

  const [filter, setFilter] =
    useState<ProjectStatus | 'all'>('all');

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

  // ==================================================
  // LOAD ACCOUNT AND PORTFOLIO
  // ==================================================

  useEffect(() => {
    let mounted = true;

    async function loadPortfolio() {
      setLoading(true);
      setReady(false);

      try {
        const {
          data: { user },
          error: authError,
        } = await supabase.auth.getUser();

        if (authError || !user) {
          router.replace('/login');
          return;
        }

        const {
          data: account,
          error: accountError,
        } = await supabase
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
          throw new Error(
            'Your account is not active.'
          );
        }

        const {
          data: profile,
          error: profileError,
        } = await supabase
          .from('individual_profiles')
          .select('identity_id')
          .eq('user_id', account.id)
          .maybeSingle();

        if (profileError) throw profileError;

        if (!mounted) return;

        if (!profile) {
          setIdentity(null);
          setProjects([]);
          setReady(true);
          return;
        }

        const {
          data: identityData,
          error: identityError,
        } = await supabase
          .from('identities')
          .select(
            'id, handle, display_name, status, audience'
          )
          .eq('id', profile.identity_id)
          .single();

        if (identityError) throw identityError;

        const {
          data: projectData,
          error: projectError,
        } = await supabase
          .from('portfolio_projects')
          .select('*')
          .eq('identity_id', profile.identity_id)
          .order('featured', { ascending: false })
          .order('sort_order', { ascending: true })
          .order('created_at', { ascending: false });

        if (projectError) throw projectError;

        if (!mounted) return;

        setIdentity(identityData);
        setProjects(projectData || []);
        setReady(true);

      } catch (error) {
        if (mounted) {
          setSuccess(false);
          setMessage(getErrorMessage(error));
        }
      } finally {
        if (mounted) {
          setLoading(false);
        }
      }
    }

    void loadPortfolio();

    return () => {
      mounted = false;
    };

  }, [router, refreshKey]);

  // ==================================================
  // PROJECT FORM MANAGEMENT
  // ==================================================

  function updateForm<K extends keyof ProjectForm>(
    key: K,
    value: ProjectForm[K]
  ) {
    setForm((previous) => ({
      ...previous,
      [key]: value,
    }));
  }

  function openNewProject() {
    setEditingProject(null);
    setMediaProject(null);
    setForm({ ...EMPTY_FORM });
    setMessage('');
    setSuccess(false);
    setShowEditor(true);
  }

  function openEditProject(project: Project) {
    setEditingProject(project);
    setMediaProject(null);

    setForm({
      title: project.title,
      description: project.description || '',
      clientName: project.client_name || '',
      projectUrl: project.project_url || '',
      startDate: project.start_date || '',
      endDate: project.end_date || '',
      featured: project.featured,
      sortOrder: project.sort_order,
      status: project.status,
    });

    setMessage('');
    setSuccess(false);
    setShowEditor(true);
  }

  function openMediaManager(project: Project) {
    setEditingProject(null);
    setShowEditor(false);
    setMediaProject(project);
    setMessage('');
    setSuccess(false);
  }

  function closeMediaManager() {
    setMediaProject(null);

    setRefreshKey(
      (previous) => previous + 1
    );
  }

  function closeEditor() {
    setEditingProject(null);
    setForm({ ...EMPTY_FORM });
    setShowEditor(false);
  }

  // ==================================================
  // VALIDATION
  // ==================================================

  function validateForm(): string | null {
    if (!form.title.trim()) {
      return 'Project title is required.';
    }

    if (form.title.trim().length > 150) {
      return 'Project title exceeds 150 characters.';
    }

    if (form.description.length > 10000) {
      return 'Project description exceeds 10000 characters.';
    }

    if (form.clientName.length > 150) {
      return 'Client name exceeds 150 characters.';
    }

    if (form.projectUrl.trim()) {
      try {
        const url = new URL(
          form.projectUrl.trim()
        );

        if (
          url.protocol !== 'https:' &&
          url.protocol !== 'http:'
        ) {
          return 'Use an HTTP or HTTPS project URL.';
        }

        if (!url.hostname) {
          return 'Enter a valid project URL.';
        }

        if (form.projectUrl.trim().length > 2048) {
          return 'Project URL exceeds 2048 characters.';
        }

      } catch {
        return 'Enter a valid project URL.';
      }
    }

    if (
      form.startDate &&
      form.endDate &&
      form.endDate < form.startDate
    ) {
      return 'End date cannot be before the start date.';
    }

    if (
      !Number.isSafeInteger(form.sortOrder) ||
      form.sortOrder < 0 ||
      form.sortOrder > 2147483647
    ) {
      return 'Enter a valid non-negative display order.';
    }

    return null;
  }

  // ==================================================
  // CREATE OR UPDATE PROJECT
  // ==================================================

  async function handleSave(
    event: FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    if (!identity || saving) return;

    setMessage('');
    setSuccess(false);

    const validationError = validateForm();

    if (validationError) {
      setMessage(validationError);
      return;
    }

    setSaving(true);

    let changesSaved = false;

    try {
      let projectId = editingProject?.id;
      let version = editingProject?.version || 1;

      let currentStatus =
        editingProject?.status || 'draft';

      // Create new project.

      if (!projectId) {
        const { data, error } = await supabase.rpc(
          'create_portfolio_project',
          {
            p_identity_id: identity.id,
            p_title: form.title.trim(),
            p_description:
              form.description.trim() || null,
            p_client_name:
              form.clientName.trim() || null,
            p_project_url:
              form.projectUrl.trim() || null,
            p_start_date: form.startDate || null,
            p_end_date: form.endDate || null,
          }
        );

        if (error) throw error;

        if (typeof data !== 'string') {
          throw new Error(
            'Project creation returned an invalid ID.'
          );
        }

        projectId = data;
        version = 1;
        changesSaved = true;
      }

      // Make existing published content private first,
      // if the user has requested a private status.

      if (
        currentStatus === 'published' &&
        form.status !== 'published'
      ) {
        const { data, error } = await supabase.rpc(
          'set_portfolio_project_status',
          {
            p_project_id: projectId,
            p_expected_version: version,
            p_status: form.status,
          }
        );

        if (error) throw error;

        version = data;
        currentStatus = form.status;
        changesSaved = true;
      }

      // Update project details.

      const {
        data: updatedVersion,
        error: updateError,
      } = await supabase.rpc(
        'update_portfolio_project',
        {
          p_project_id: projectId,
          p_expected_version: version,
          p_title: form.title.trim(),
          p_description:
            form.description.trim() || null,
          p_client_name:
            form.clientName.trim() || null,
          p_project_url:
            form.projectUrl.trim() || null,
          p_start_date: form.startDate || null,
          p_end_date: form.endDate || null,
          p_featured: form.featured,
          p_sort_order: form.sortOrder,
        }
      );

      if (updateError) throw updateError;

      version = updatedVersion;
      changesSaved = true;

      // Apply publication status.

      if (form.status !== currentStatus) {
        const {
          error: statusError,
        } = await supabase.rpc(
          'set_portfolio_project_status',
          {
            p_project_id: projectId,
            p_expected_version: version,
            p_status: form.status,
          }
        );

        if (statusError) throw statusError;
      }

      setSuccess(true);

      setMessage(
        editingProject
          ? 'Portfolio project updated successfully.'
          : 'Portfolio project created successfully. You can now add project images.'
      );

      closeEditor();

      setRefreshKey(
        (previous) => previous + 1
      );

    } catch (error) {
      setSuccess(false);

      if (changesSaved) {
        setMessage(
          getErrorMessage(error) +
          ' Some changes were saved. Reopen the project to continue.'
        );

        closeEditor();

        setRefreshKey(
          (previous) => previous + 1
        );

      } else {
        setMessage(getErrorMessage(error));
      }

    } finally {
      setSaving(false);
    }
  }

  // ==================================================
  // CHANGE PROJECT STATUS
  // ==================================================

  async function changeProjectStatus(
    project: Project,
    status: ProjectStatus
  ) {
    if (saving || project.status === status) {
      return;
    }

    setSaving(true);
    setMessage('');
    setSuccess(false);

    try {
      const { error } = await supabase.rpc(
        'set_portfolio_project_status',
        {
          p_project_id: project.id,
          p_expected_version: project.version,
          p_status: status,
        }
      );

      if (error) throw error;

      setSuccess(true);

      setMessage(
        status === 'published'
          ? 'Project published successfully.'
          : status === 'archived'
            ? 'Project archived successfully.'
            : 'Project returned to private draft.'
      );

      setRefreshKey(
        (previous) => previous + 1
      );

    } catch (error) {
      setMessage(getErrorMessage(error));
    } finally {
      setSaving(false);
    }
  }

  // ==================================================
  // DELETE PROJECT
  // ==================================================

  async function deleteProject(project: Project) {
    if (saving) return;

    setSaving(true);
    setSuccess(false);
    setMessage('');

    try {
      // Check for registered project images.

      const {
        count,
        error: mediaError,
      } = await supabase
        .from('portfolio_media')
        .select('id', {
          count: 'exact',
          head: true,
        })
        .eq('project_id', project.id);

      if (mediaError) throw mediaError;

      if ((count || 0) > 0) {
        setMessage(
          'Remove all project images through Manage images before deleting this project.'
        );

        return;
      }

      const confirmed = window.confirm(
        `Permanently delete "${project.title}"? ` +
        'This action cannot be undone.'
      );

      if (!confirmed) return;

      // Database also checks for remaining storage objects.

      const { error } = await supabase.rpc(
        'delete_portfolio_project',
        {
          p_project_id: project.id,
          p_expected_version: project.version,
        }
      );

      if (error) throw error;

      setSuccess(true);
      setMessage('Portfolio project deleted.');

      setRefreshKey(
        (previous) => previous + 1
      );

    } catch (error) {
      setMessage(getErrorMessage(error));
    } finally {
      setSaving(false);
    }
  }

  // ==================================================
  // DISPLAY HELPERS
  // ==================================================

  function formatDate(value: string | null) {
    if (!value) return '';

    return new Date(
      `${value}T00:00:00`
    ).toLocaleDateString('en-ZA', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  }

  function getStatusLabel(status: ProjectStatus) {
    switch (status) {
      case 'published':
        return 'Published';

      case 'archived':
        return 'Archived';

      default:
        return 'Private draft';
    }
  }

  const publishedCount = projects.filter(
    (project) => project.status === 'published'
  ).length;

  const draftCount = projects.filter(
    (project) => project.status === 'draft'
  ).length;

  const archivedCount = projects.filter(
    (project) => project.status === 'archived'
  ).length;

  const visibleProjects = projects.filter(
    (project) =>
      filter === 'all' ||
      project.status === filter
  );

  const isIdentityPublic =
    identity?.status === 'published' &&
    identity?.audience === 'public';

  // ==================================================
  // PAGE INTERFACE
  // ==================================================

  return (
    <main style={styles.container}>



      <section style={styles.content}>

        <p style={styles.eyebrow}>
          YOUR PROFESSIONAL WORK
        </p>

        <h1 style={styles.heading}>
          Your portfolio.
        </h1>

        <p style={styles.description}>
          Showcase your capabilities through the work
          you have created, delivered and contributed to.
        </p>

        {loading ? (
          <p style={styles.description}>
            Loading your portfolio...
          </p>
        ) : !ready ? (
          <div style={styles.card}>

            <p role="alert" style={styles.error}>
              {message}
            </p>

            <button
              onClick={() =>
                setRefreshKey(
                  (previous) => previous + 1
                )
              }
              style={styles.secondaryButton}
            >
              Try again
            </button>

          </div>
        ) : !identity ? (
          <div style={styles.card}>

            <h2 style={styles.cardHeading}>
              Create your professional identity first.
            </h2>

            <p style={styles.description}>
              You need a professional profile before
              creating portfolio projects.
            </p>

            <Link
              href="/profile"
              style={styles.primaryButton}
            >
              Create your profile
            </Link>

          </div>
        ) : (
          <>

            {/* Portfolio statistics */}

            <div style={styles.statsGrid}>

              {[
                {
                  label: 'Total projects',
                  value: projects.length,
                },
                {
                  label: 'Published',
                  value: publishedCount,
                },
                {
                  label: 'Drafts',
                  value: draftCount,
                },
                {
                  label: 'Archived',
                  value: archivedCount,
                },
              ].map((item) => (
                <div
                  key={item.label}
                  style={styles.statCard}
                >

                  <p style={styles.statLabel}>
                    {item.label}
                  </p>

                  <p style={styles.statValue}>
                    {item.value}
                  </p>

                </div>
              ))}

            </div>

            {!isIdentityPublic && (
              <div style={styles.notice}>
                Your professional profile is private.
                Published portfolio projects will remain
                inaccessible to public visitors until
                your profile is made public.
              </div>
            )}

            {message && (
              <p
                role={success ? 'status' : 'alert'}
                style={
                  success
                    ? styles.success
                    : styles.error
                }
              >
                {message}
              </p>
            )}

            {/* Dedicated media management workspace */}

            {mediaProject ? (
              <section style={styles.card}>

                <div style={styles.sectionHeader}>

                  <div>

                    <p style={styles.eyebrow}>
                      PORTFOLIO MEDIA
                    </p>

                    <h2 style={styles.cardHeading}>
                      {mediaProject.title}
                    </h2>

                    <p style={styles.helper}>
                      {getStatusLabel(
                        mediaProject.status
                      )}
                    </p>

                  </div>

                  <button
                    type="button"
                    onClick={closeMediaManager}
                    style={styles.secondaryButton}
                  >
                    Back to projects
                  </button>

                </div>

                {mediaProject.status === 'published' &&
                  isIdentityPublic && (
                    <p style={styles.notice}>
                      This project is publicly visible.
                      Newly registered images will
                      become eligible for public access.
                    </p>
                  )}

                <PortfolioMediaManager
                  key={mediaProject.id}
                  identityId={identity.id}
                  projectId={mediaProject.id}
                  disabled={saving}
                />

              </section>
            ) : showEditor ? (
              <section style={styles.card}>

                {/* Project editor */}

                <div style={styles.sectionHeader}>

                  <h2 style={styles.cardHeading}>
                    {editingProject
                      ? 'Edit portfolio project'
                      : 'Create a new project'}
                  </h2>

                  <button
                    type="button"
                    onClick={closeEditor}
                    disabled={saving}
                    style={styles.secondaryButton}
                  >
                    Cancel
                  </button>

                </div>

                <form onSubmit={handleSave}>

                  <fieldset
                    disabled={saving}
                    style={styles.fieldset}
                  >

                    <label
                      htmlFor="title"
                      style={styles.label}
                    >
                      Project title
                    </label>

                    <input
                      id="title"
                      style={styles.input}
                      value={form.title}
                      onChange={(event) =>
                        updateForm(
                          'title',
                          event.target.value
                        )
                      }
                      placeholder="Digital brand campaign"
                      maxLength={150}
                      required
                    />

                    <label
                      htmlFor="client"
                      style={styles.label}
                    >
                      Client or brand
                    </label>

                    <input
                      id="client"
                      style={styles.input}
                      value={form.clientName}
                      onChange={(event) =>
                        updateForm(
                          'clientName',
                          event.target.value
                        )
                      }
                      placeholder="Client or organisation name"
                      maxLength={150}
                    />

                    <label
                      htmlFor="description"
                      style={styles.label}
                    >
                      Project description
                    </label>

                    <textarea
                      id="description"
                      style={{
                        ...styles.input,
                        minHeight: '180px',
                        resize: 'vertical',
                      }}
                      value={form.description}
                      onChange={(event) =>
                        updateForm(
                          'description',
                          event.target.value
                        )
                      }
                      placeholder="Describe the project, your responsibilities and the results achieved..."
                      maxLength={10000}
                    />

                    <p style={styles.helper}>
                      {form.description.length}/10000 characters
                    </p>

                    <label
                      htmlFor="projectUrl"
                      style={styles.label}
                    >
                      External project link
                    </label>

                    <input
                      id="projectUrl"
                      type="url"
                      style={styles.input}
                      value={form.projectUrl}
                      onChange={(event) =>
                        updateForm(
                          'projectUrl',
                          event.target.value
                        )
                      }
                      placeholder="https://example.com/project"
                      maxLength={2048}
                    />

                    <div style={styles.dateGrid}>

                      <div>

                        <label
                          htmlFor="startDate"
                          style={styles.label}
                        >
                          Start date
                        </label>

                        <input
                          id="startDate"
                          type="date"
                          style={styles.input}
                          value={form.startDate}
                          onChange={(event) =>
                            updateForm(
                              'startDate',
                              event.target.value
                            )
                          }
                        />

                      </div>

                      <div>

                        <label
                          htmlFor="endDate"
                          style={styles.label}
                        >
                          End date
                        </label>

                        <input
                          id="endDate"
                          type="date"
                          style={styles.input}
                          value={form.endDate}
                          onChange={(event) =>
                            updateForm(
                              'endDate',
                              event.target.value
                            )
                          }
                        />

                      </div>

                    </div>

                    <div style={styles.divider} />

                    <h3 style={styles.subheading}>
                      Display settings
                    </h3>

                    <label style={styles.checkboxLabel}>

                      <input
                        type="checkbox"
                        checked={form.featured}
                        onChange={(event) =>
                          updateForm(
                            'featured',
                            event.target.checked
                          )
                        }
                      />

                      Feature this project

                    </label>

                    <p style={styles.helper}>
                      Featured projects appear before
                      standard portfolio projects.
                    </p>

                    <label
                      htmlFor="sortOrder"
                      style={styles.label}
                    >
                      Display order
                    </label>

                    <input
                      id="sortOrder"
                      type="number"
                      min={0}
                      max={2147483647}
                      step={1}
                      style={styles.input}
                      value={form.sortOrder}
                      onChange={(event) =>
                        updateForm(
                          'sortOrder',
                          Number(event.target.value)
                        )
                      }
                    />

                    <p style={styles.helper}>
                      Lower numbers appear first within
                      the same featured group.
                    </p>

                    <label
                      htmlFor="status"
                      style={styles.label}
                    >
                      Publication status
                    </label>

                    <select
                      id="status"
                      style={styles.input}
                      value={form.status}
                      onChange={(event) =>
                        updateForm(
                          'status',
                          event.target.value as ProjectStatus
                        )
                      }
                    >

                      <option value="draft">
                        Private draft
                      </option>

                      <option value="published">
                        Published
                      </option>

                      <option value="archived">
                        Archived
                      </option>

                    </select>

                    <p style={styles.helper}>
                      Only published projects on public
                      professional profiles are available
                      to public visitors.
                    </p>

                    {!editingProject && (
                      <div style={styles.notice}>
                        Save your project first.
                        You can then upload images using
                        the Manage images button.
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={saving}
                      style={{
                        ...styles.saveButton,
                        opacity: saving ? 0.6 : 1,
                      }}
                    >
                      {saving
                        ? 'Saving project...'
                        : 'Save project'}
                    </button>

                  </fieldset>

                </form>

                {/* Independent form outside project form */}

                {editingProject && (
                  <PortfolioMediaManager
                    key={editingProject.id}
                    identityId={identity.id}
                    projectId={editingProject.id}
                    disabled={saving}
                  />
                )}

              </section>
            ) : (
              <>

                {/* Portfolio controls */}

                <div style={styles.toolbar}>

                  <div>

                    <h2 style={styles.cardHeading}>
                      Portfolio projects
                    </h2>

                    <p style={styles.helper}>
                      {projects.length}/100 projects
                    </p>

                  </div>

                  <button
                    onClick={openNewProject}
                    disabled={
                      saving ||
                      projects.length >= 100
                    }
                    style={styles.primaryButton}
                  >
                    + Add project
                  </button>

                </div>

                {/* Project filters */}

                <div style={styles.filters}>

                  {([
                    ['all', 'All projects'],
                    ['published', 'Published'],
                    ['draft', 'Drafts'],
                    ['archived', 'Archived'],
                  ] as const).map(
                    ([value, label]) => (
                      <button
                        key={value}
                        onClick={() => setFilter(value)}
                        aria-pressed={filter === value}
                        style={{
                          ...styles.filterButton,
                          backgroundColor:
                            filter === value
                              ? '#183e2e'
                              : '#ffffff',
                          color:
                            filter === value
                              ? '#ffffff'
                              : '#526258',
                        }}
                      >
                        {label}
                      </button>
                    )
                  )}

                </div>

                {/* Portfolio projects */}

                {visibleProjects.length === 0 ? (
                  <div style={styles.emptyCard}>

                    <h2 style={styles.cardHeading}>
                      {projects.length === 0
                        ? 'Your work deserves to be seen.'
                        : 'No projects in this category.'}
                    </h2>

                    <p style={styles.description}>
                      {projects.length === 0
                        ? 'Add your first project to begin building your professional portfolio.'
                        : 'Select a different filter to view your other projects.'}
                    </p>

                    {projects.length === 0 && (
                      <button
                        onClick={openNewProject}
                        disabled={saving}
                        style={styles.primaryButton}
                      >
                        Create your first project
                      </button>
                    )}

                  </div>
                ) : (
                  <div style={styles.projectGrid}>

                    {visibleProjects.map((project) => (
                      <article
                        key={project.id}
                        style={styles.projectCard}
                      >

                        <div style={styles.projectCover}>

                          <span style={styles.coverText}>
                            RATECARD / PORTFOLIO
                          </span>

                          {project.featured && (
                            <span
                              style={styles.featuredBadge}
                            >
                              Featured
                            </span>
                          )}

                        </div>

                        <div style={styles.projectBody}>

                          <div style={styles.sectionHeader}>

                            <span
                              style={{
                                ...styles.statusBadge,
                                backgroundColor:
                                  project.status === 'published'
                                    ? '#dcfce7'
                                    : '#edf0eb',
                                color:
                                  project.status === 'published'
                                    ? '#166534'
                                    : '#526258',
                              }}
                            >
                              {getStatusLabel(
                                project.status
                              )}
                            </span>

                          </div>

                          <h3 style={styles.projectTitle}>
                            {project.title}
                          </h3>

                          {project.client_name && (
                            <p style={styles.clientName}>
                              Client: {project.client_name}
                            </p>
                          )}

                          <p style={styles.projectDescription}>
                            {project.description ||
                              'No description provided.'}
                          </p>

                          {(project.start_date ||
                            project.end_date) && (
                            <p style={styles.helper}>
                              {[
                                formatDate(
                                  project.start_date
                                ),
                                formatDate(
                                  project.end_date
                                ),
                              ]
                                .filter(Boolean)
                                .join(' — ')}
                            </p>
                          )}

                          {project.project_url &&
                            /^https?:\/\//i.test(
                              project.project_url
                            ) && (
                              <a
                                href={project.project_url}
                                target="_blank"
                                rel="noopener noreferrer"
                                style={styles.textLink}
                              >
                                View external project
                              </a>
                            )}

                          <div style={styles.divider} />

                          {/* Primary project actions */}

                          <div style={styles.actionRow}>

                            <button
                              onClick={() =>
                                openEditProject(project)
                              }
                              disabled={saving}
                              style={styles.secondaryButton}
                            >
                              Edit
                            </button>

                            <button
                              onClick={() =>
                                openMediaManager(project)
                              }
                              disabled={saving}
                              style={styles.primaryButton}
                            >
                              Manage images
                            </button>

                          </div>

                          {/* Publication actions */}

                          <div style={styles.actionRow}>

                            {project.status !== 'published' && (
                              <button
                                onClick={() =>
                                  changeProjectStatus(
                                    project,
                                    'published'
                                  )
                                }
                                disabled={saving}
                                style={styles.secondaryButton}
                              >
                                Publish
                              </button>
                            )}

                            {project.status === 'published' && (
                              <button
                                onClick={() =>
                                  changeProjectStatus(
                                    project,
                                    'draft'
                                  )
                                }
                                disabled={saving}
                                style={styles.secondaryButton}
                              >
                                Unpublish
                              </button>
                            )}

                            {project.status !== 'archived' && (
                              <button
                                onClick={() =>
                                  changeProjectStatus(
                                    project,
                                    'archived'
                                  )
                                }
                                disabled={saving}
                                style={styles.secondaryButton}
                              >
                                Archive
                              </button>
                            )}

                            <button
                              onClick={() =>
                                deleteProject(project)
                              }
                              disabled={saving}
                              style={styles.deleteButton}
                            >
                              Delete
                            </button>

                          </div>

                        </div>

                      </article>
                    ))}

                  </div>
                )}

              </>
            )}

          </>
        )}

        <footer style={styles.footer}>
          RateCard. | Professional portfolio
        </footer>

      </section>

    </main>
  );
}

// ==================================================
// PAGE STYLES
// ==================================================

const styles = {
  container: {
    minHeight: '100vh',
    backgroundColor: '#f6f5ef',
    color: '#18241e',
    padding: '24px',
  },
  header: {
    maxWidth: '1200px',
    margin: '0 auto',
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: '20px',
    flexWrap: 'wrap' as const,
    borderBottom: '1px solid #d3d8d0',
    paddingBottom: '24px',
  },
  brand: {
    fontSize: '28px',
    fontWeight: 700,
    color: '#18241e',
    textDecoration: 'none',
  },
  textLink: {
    color: '#183e2e',
    fontSize: '14px',
    textDecoration: 'underline',
    overflowWrap: 'anywhere' as const,
  },
  content: {
    maxWidth: '1200px',
    margin: '48px auto',
  },
  eyebrow: {
    fontSize: '11px',
    letterSpacing: '2px',
    color: '#526258',
    fontWeight: 700,
    marginBottom: '14px',
  },
  heading: {
    fontSize: 'clamp(32px, 5vw, 46px)',
    fontWeight: 600,
    marginBottom: '12px',
    lineHeight: '1.2',
  },
  description: {
    fontSize: '15px',
    lineHeight: '1.7',
    color: '#526258',
    marginBottom: '18px',
  },
  statsGrid: {
    display: 'grid',
    gridTemplateColumns:
      'repeat(auto-fit, minmax(140px, 1fr))',
    gap: '16px',
    marginTop: '32px',
    marginBottom: '24px',
  },
  statCard: {
    backgroundColor: '#ffffff',
    border: '1px solid #d3d8d0',
    borderRadius: '14px',
    padding: '24px',
  },
  statLabel: {
    fontSize: '13px',
    color: '#526258',
    marginBottom: '12px',
  },
  statValue: {
    fontSize: '34px',
    fontWeight: 600,
    color: '#183e2e',
  },
  card: {
    backgroundColor: '#ffffff',
    border: '1px solid #d3d8d0',
    borderRadius: '16px',
    padding: '28px',
    marginTop: '24px',
  },
  cardHeading: {
    fontSize: '23px',
    fontWeight: 600,
    marginBottom: '12px',
    overflowWrap: 'anywhere' as const,
  },
  subheading: {
    fontSize: '18px',
    fontWeight: 600,
    marginBottom: '16px',
  },
  sectionHeader: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap' as const,
    gap: '12px',
    marginBottom: '16px',
  },
  fieldset: {
    border: 'none',
    padding: 0,
    margin: 0,
    minWidth: 0,
  },
  label: {
    display: 'block',
    fontSize: '14px',
    fontWeight: 500,
    color: '#526258',
    marginTop: '20px',
    marginBottom: '8px',
  },
  input: {
    width: '100%',
    minWidth: 0,
    padding: '14px',
    border: '1px solid #d3d8d0',
    borderRadius: '8px',
    backgroundColor: '#ffffff',
    color: '#18241e',
    fontSize: '16px',
    fontFamily: 'inherit',
    boxSizing: 'border-box' as const,
  },
  helper: {
    fontSize: '12px',
    lineHeight: '1.7',
    color: '#526258',
    marginTop: '10px',
    marginBottom: '10px',
  },
  dateGrid: {
    display: 'grid',
    gridTemplateColumns:
      'repeat(auto-fit, minmax(200px, 1fr))',
    gap: '18px',
  },
  checkboxLabel: {
    display: 'flex',
    alignItems: 'center',
    gap: '12px',
    fontSize: '15px',
    marginTop: '20px',
  },
  primaryButton: {
    display: 'inline-block',
    backgroundColor: '#183e2e',
    color: '#ffffff',
    border: '1px solid #183e2e',
    borderRadius: '8px',
    padding: '12px 18px',
    fontSize: '14px',
    fontWeight: 600,
    textDecoration: 'none',
    cursor: 'pointer',
  },
  secondaryButton: {
    backgroundColor: '#ffffff',
    color: '#183e2e',
    border: '1px solid #183e2e',
    borderRadius: '8px',
    padding: '10px 15px',
    fontSize: '13px',
    fontWeight: 600,
    cursor: 'pointer',
  },
  deleteButton: {
    backgroundColor: '#ffffff',
    color: '#b91c1c',
    border: '1px solid #e5b8b8',
    borderRadius: '8px',
    padding: '10px 15px',
    fontSize: '13px',
    fontWeight: 600,
    cursor: 'pointer',
  },
  saveButton: {
    width: '100%',
    backgroundColor: '#183e2e',
    color: '#ffffff',
    border: 'none',
    borderRadius: '8px',
    padding: '16px',
    marginTop: '24px',
    fontSize: '16px',
    fontWeight: 600,
    cursor: 'pointer',
  },
  divider: {
    borderTop: '1px solid #e3e8e2',
    margin: '24px 0',
  },
  toolbar: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap' as const,
    gap: '18px',
    marginTop: '40px',
  },
  filters: {
    display: 'flex',
    flexWrap: 'wrap' as const,
    gap: '8px',
    margin: '24px 0',
  },
  filterButton: {
    border: '1px solid #d3d8d0',
    borderRadius: '24px',
    padding: '10px 17px',
    fontSize: '13px',
    cursor: 'pointer',
  },
  emptyCard: {
    border: '1px dashed #d3d8d0',
    borderRadius: '16px',
    backgroundColor: '#ffffff',
    padding: '60px 24px',
    textAlign: 'center' as const,
  },
  projectGrid: {
    display: 'grid',
    gridTemplateColumns:
      'repeat(auto-fit, minmax(min(100%, 320px), 1fr))',
    gap: '24px',
  },
  projectCard: {
    backgroundColor: '#ffffff',
    border: '1px solid #d3d8d0',
    borderRadius: '16px',
    overflow: 'hidden',
    minWidth: 0,
  },
  projectCover: {
    height: '160px',
    background:
      'linear-gradient(130deg, #183e2e, #527260)',
    padding: '20px',
    display: 'flex',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: '12px',
  },
  coverText: {
    fontSize: '10px',
    letterSpacing: '2px',
    color: '#e3eae4',
  },
  featuredBadge: {
    backgroundColor: '#ffffff',
    color: '#183e2e',
    borderRadius: '20px',
    padding: '6px 12px',
    fontSize: '11px',
    fontWeight: 600,
  },
  projectBody: {
    padding: '24px',
  },
  statusBadge: {
    fontSize: '11px',
    fontWeight: 600,
    padding: '6px 12px',
    borderRadius: '20px',
  },
  projectTitle: {
    fontSize: '23px',
    fontWeight: 600,
    lineHeight: '1.3',
    marginBottom: '10px',
    overflowWrap: 'anywhere' as const,
  },
  clientName: {
    fontSize: '13px',
    color: '#526258',
    marginBottom: '14px',
    overflowWrap: 'anywhere' as const,
  },
  projectDescription: {
    fontSize: '14px',
    lineHeight: '1.7',
    color: '#526258',
    whiteSpace: 'pre-wrap' as const,
    overflowWrap: 'anywhere' as const,
    display: '-webkit-box',
    WebkitLineClamp: 4,
    WebkitBoxOrient: 'vertical' as const,
    overflow: 'hidden',
    marginBottom: '16px',
  },
  actionRow: {
    display: 'flex',
    flexWrap: 'wrap' as const,
    gap: '8px',
    marginTop: '12px',
  },
  notice: {
    backgroundColor: '#edf2ed',
    border: '1px solid #d3d8d0',
    padding: '16px',
    borderRadius: '8px',
    fontSize: '14px',
    color: '#526258',
    lineHeight: '1.7',
    marginTop: '20px',
  },
  success: {
    backgroundColor: '#f0fdf4',
    color: '#15803d',
    padding: '16px',
    borderRadius: '8px',
    marginTop: '20px',
  },
  error: {
    backgroundColor: '#fef2f2',
    color: '#b91c1c',
    padding: '16px',
    borderRadius: '8px',
    marginTop: '20px',
  },
  footer: {
    borderTop: '1px solid #d3d8d0',
    marginTop: '48px',
    paddingTop: '24px',
    color: '#858d88',
    fontSize: '12px',
  },
};