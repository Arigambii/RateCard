import { supabase } from './supabase';
import {
  captureSessionScope,
  assertSessionScope,
  createScopedSupabase,
  type SessionScope,
} from './sessionScope';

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

export async function loadPortfolio(
  expectedScope?: SessionScope
) {
  const scope = expectedScope
    ? Object.freeze({
        userId: expectedScope.userId,
        accessToken: expectedScope.accessToken,
      })
    : await captureSessionScope();

  await assertSessionScope(scope);

  const client = createScopedSupabase(scope);

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser(scope.accessToken);

  await assertSessionScope(scope);

  if (
    authError ||
    !user ||
    user.id !== scope.userId
  ) {
    throw new Error('Please sign in again.');
  }

  const {
    data: account,
    error: accountError,
  } = await client
    .from('users')
    .select('id, status')
    .eq('auth_subject', scope.userId)
    .single();

  await assertSessionScope(scope);

  if (accountError || !account) {
    throw new Error('Unable to retrieve your account.');
  }

  if (account.status !== 'active') {
    throw new Error('Your RateCard account is not active.');
  }

  const {
    data: profile,
    error: profileError,
  } = await client
    .from('individual_profiles')
    .select('identity_id')
    .eq('user_id', account.id)
    .maybeSingle();

  await assertSessionScope(scope);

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
  } = await client
    .from('identities')
    .select('id, handle, display_name, status, audience')
    .eq('id', profile.identity_id)
    .single();

  await assertSessionScope(scope);

  if (identityError) throw identityError;

  if (!identity || identity.id !== profile.identity_id) {
    throw new Error('Unable to verify your portfolio identity.');
  }

  const {
    data: projects,
    error: projectError,
  } = await client
    .from('portfolio_projects')
    .select('*')
    .eq('identity_id', profile.identity_id)
    .order('featured', { ascending: false })
    .order('sort_order', { ascending: true })
    .order('created_at', { ascending: false });

  await assertSessionScope(scope);

  if (projectError) throw projectError;

  const records = (projects ?? []) as Project[];

  if (
    records.some(
      project => project.identity_id !== identity.id
    )
  ) {
    throw new Error('Invalid portfolio project response.');
  }

  return {
    identity: identity as PortfolioIdentity,
    projects: records,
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

async function resolveProjectMutationScope(
  expectedScope?: SessionScope
): Promise<SessionScope> {
  const scope = expectedScope
    ? Object.freeze({
        userId: expectedScope.userId,
        accessToken: expectedScope.accessToken,
      })
    : await captureSessionScope();

  await assertSessionScope(scope);

  return scope;
}

async function executeProjectMutation(
  scope: SessionScope,
  client: ReturnType<typeof createScopedSupabase>,
  name: string,
  args: Record<string, unknown>
) {
  await assertSessionScope(scope);

  const result = await client.rpc(name, args);

  await assertSessionScope(scope);

  return result;
}

export async function changeProjectStatus(
  project: Project,
  status: ProjectStatus,
  expectedScope?: SessionScope
): Promise<number> {
  const scope = await resolveProjectMutationScope(expectedScope);
  const client = createScopedSupabase(scope);

  const { data, error } = await executeProjectMutation(
    scope,
    client,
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
  existingProject?: Project | null,
  expectedScope?: SessionScope
): Promise<string> {
  const validation = validateProject(form);

  if (validation) {
    throw new Error(validation);
  }

  const scope = await resolveProjectMutationScope(expectedScope);
  const client = createScopedSupabase(scope);

  let projectId = existingProject?.id;
  let mutationDispatched = false;
  let version = existingProject?.version ?? 1;
  let currentStatus = existingProject?.status ?? 'draft';
  let changesSaved = false;

  async function mutate(
    name: string,
    args: Record<string, unknown>
  ) {
    await assertSessionScope(scope);

    mutationDispatched = true;

    const result = await client.rpc(name, args);

    if (!result.error) {
      changesSaved = true;
    }

    await assertSessionScope(scope);

    return result;
  }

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
      const { data, error } = await mutate(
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
      const { data, error } = await mutate(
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
    } = await mutate(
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
      const { error } = await mutate(
        'set_portfolio_project_status',
        {
          p_project_id: projectId,
          p_expected_version: version,
          p_status: form.status,
        }
      );

      if (error) throw error;
    }

    await assertSessionScope(scope);

    return projectId;

  } catch (error) {
    if (changesSaved) {
      throw new PartialProjectSaveError(
        getErrorMessage(error) +
        ' Some changes were saved. Reload the portfolio before continuing.'
      );
    }

    if (mutationDispatched) {
      throw new PartialProjectSaveError(
        getErrorMessage(error) +
        ' The save outcome could not be confirmed. Reload the portfolio before retrying.'
      );
    }

    throw error;
  }
}

export async function deleteProject(
  project: Project,
  expectedScope?: SessionScope
): Promise<void> {
  const scope = await resolveProjectMutationScope(expectedScope);
  const client = createScopedSupabase(scope);

  await assertSessionScope(scope);

  const { count, error: mediaError } = await client
    .from('portfolio_media')
    .select('id', {
      count: 'exact',
      head: true,
    })
    .eq('project_id', project.id);

  await assertSessionScope(scope);

  if (mediaError) throw mediaError;

  if ((count ?? 0) > 0) {
    throw new Error(
      'Remove all project images before deleting this project.'
    );
  }

  await assertSessionScope(scope);

  try {
    const { error } = await executeProjectMutation(
      scope,
      client,
      'delete_portfolio_project',
      {
        p_project_id: project.id,
        p_expected_version: project.version,
      }
    );

    if (error) throw error;

  } catch (error) {
    throw new Error(
      getErrorMessage(error) +
      ' Refresh the portfolio to verify the deletion outcome before retrying.'
    );
  }
}
