import { supabase } from './supabase';

export type ProjectStatus =
  | 'draft'
  | 'published'
  | 'archived';

export type Project = {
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

export type PortfolioIdentity = {
  id: string;
  handle: string;
  display_name: string;
  status: string;
  audience: string;
};

export type ProjectForm = {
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

export const EMPTY_PROJECT_FORM: ProjectForm = {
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

export function getErrorMessage(error: unknown): string {
  if (
    error &&
    typeof error === 'object' &&
    'message' in error
  ) {
    return String(error.message);
  }

  return String(error);
}

export async function loadPortfolio() {
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    throw new Error('Please sign in again.');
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
    throw new Error('Unable to retrieve your account.');
  }

  if (account.status !== 'active') {
    throw new Error('Your RateCard account is not active.');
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

  if (!profile) {
    return {
      identity: null,
      projects: [] as Project[],
    };
  }

  const {
    data: identity,
    error: identityError,
  } = await supabase
    .from('identities')
    .select('id, handle, display_name, status, audience')
    .eq('id', profile.identity_id)
    .single();

  if (identityError) throw identityError;

  const {
    data: projects,
    error: projectError,
  } = await supabase
    .from('portfolio_projects')
    .select('*')
    .eq('identity_id', profile.identity_id)
    .order('featured', { ascending: false })
    .order('sort_order', { ascending: true })
    .order('created_at', { ascending: false });

  if (projectError) throw projectError;

  return {
    identity: identity as PortfolioIdentity,
    projects: (projects ?? []) as Project[],
  };
}

export function projectToForm(
  project: Project
): ProjectForm {
  return {
    title: project.title,
    description: project.description ?? '',
    clientName: project.client_name ?? '',
    projectUrl: project.project_url ?? '',
    startDate: project.start_date ?? '',
    endDate: project.end_date ?? '',
    featured: project.featured,
    sortOrder: project.sort_order,
    status: project.status,
  };
}

function validDate(value: string): boolean {
  if (!value) return true;

  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const date = new Date(`${value}T00:00:00Z`);

  return (
    !Number.isNaN(date.getTime()) &&
    date.toISOString().slice(0, 10) === value
  );
}

export function validateProject(
  form: ProjectForm
): string | null {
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
      const url = new URL(form.projectUrl.trim());

      if (
        !['http:', 'https:'].includes(url.protocol) ||
        !url.hostname
      ) {
        return 'Enter a valid HTTP or HTTPS project URL.';
      }

      if (form.projectUrl.trim().length > 2048) {
        return 'Project URL exceeds 2048 characters.';
      }
    } catch {
      return 'Enter a valid project URL.';
    }
  }

  if (
    !validDate(form.startDate) ||
    !validDate(form.endDate)
  ) {
    return 'Enter valid dates using YYYY-MM-DD.';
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

export async function changeProjectStatus(
  project: Project,
  status: ProjectStatus
): Promise<number> {
  const { data, error } = await supabase.rpc(
    'set_portfolio_project_status',
    {
      p_project_id: project.id,
      p_expected_version: project.version,
      p_status: status,
    }
  );

  if (error) throw error;

  return data as number;
}

export class PartialProjectSaveError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PartialProjectSaveError';
  }
}

export async function saveProject(
  identityId: string,
  form: ProjectForm,
  existingProject?: Project | null
): Promise<string> {
  const validation = validateProject(form);

  if (validation) {
    throw new Error(validation);
  }

  let projectId = existingProject?.id;
  let version = existingProject?.version ?? 1;
  let currentStatus = existingProject?.status ?? 'draft';
  let changesSaved = false;

  const details = {
    p_title: form.title.trim(),
    p_description: form.description.trim() || null,
    p_client_name: form.clientName.trim() || null,
    p_project_url: form.projectUrl.trim() || null,
    p_start_date: form.startDate || null,
    p_end_date: form.endDate || null,
  };

  try {
    if (!projectId) {
      const { data, error } = await supabase.rpc(
        'create_portfolio_project',
        {
          p_identity_id: identityId,
          ...details,
        }
      );

      if (error) throw error;

      changesSaved = true;

      if (typeof data !== 'string') {
        throw new Error('Invalid project ID returned.');
      }

      projectId = data;
      version = 1;
    }

    // Remove public visibility before applying private edits.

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

    const {
      data: updatedVersion,
      error: updateError,
    } = await supabase.rpc(
      'update_portfolio_project',
      {
        p_project_id: projectId,
        p_expected_version: version,
        ...details,
        p_featured: form.featured,
        p_sort_order: form.sortOrder,
      }
    );

    if (updateError) throw updateError;

    version = updatedVersion;
    changesSaved = true;

    // Publish only after all project details are saved.

    if (form.status !== currentStatus) {
      const { error } = await supabase.rpc(
        'set_portfolio_project_status',
        {
          p_project_id: projectId,
          p_expected_version: version,
          p_status: form.status,
        }
      );

      if (error) throw error;
    }

    return projectId;

  } catch (error) {
    if (changesSaved) {
      throw new PartialProjectSaveError(
        getErrorMessage(error) +
        ' Some changes were saved. Reload the portfolio before continuing.'
      );
    }

    throw error;
  }
}

export async function deleteProject(
  project: Project
): Promise<void> {
  const { count, error: mediaError } = await supabase
    .from('portfolio_media')
    .select('id', {
      count: 'exact',
      head: true,
    })
    .eq('project_id', project.id);

  if (mediaError) throw mediaError;

  if ((count ?? 0) > 0) {
    throw new Error(
      'Remove all project images before deleting this project.'
    );
  }

  const { error } = await supabase.rpc(
    'delete_portfolio_project',
    {
      p_project_id: project.id,
      p_expected_version: project.version,
    }
  );

  if (error) throw error;
}
