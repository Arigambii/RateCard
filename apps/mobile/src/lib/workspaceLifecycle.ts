export type WorkspaceLifecycle = Readonly<{
  applicationActive: boolean;
  revision: number;
}>;

export function transitionWorkspaceLifecycle(
  previous: WorkspaceLifecycle,
  active: boolean
): WorkspaceLifecycle {
  if (previous.applicationActive === active) {
    return previous;
  }

  return {
    applicationActive: active,
    revision: active
      ? previous.revision + 1
      : previous.revision,
  };
}

export function invalidateWorkspaceEligibility(
  previous: WorkspaceLifecycle
): WorkspaceLifecycle {
  return {
    ...previous,
    revision: previous.revision + 1,
  };
}

export function canInteractWithWorkspace(
  applicationActive: boolean,
  eligible: boolean
): boolean {
  return applicationActive && eligible;
}