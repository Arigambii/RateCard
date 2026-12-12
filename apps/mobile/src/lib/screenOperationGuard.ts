import type { SessionScope } from './sessionScope';

export type ScreenOperation = Readonly<{
  generation: number;
  scope: SessionScope;
}>;

export function createScreenOperationGuard() {
  let generation = 0;
  let interactive = false;
  let scope: SessionScope | null = null;

  const issued = new WeakSet<ScreenOperation>();

  function invalidate(): void {
    generation++;
    interactive = false;
    scope = null;
  }

  function synchronise(
    nextScope: SessionScope | null,
    nextInteractive: boolean
  ): void {
    if (
      !nextInteractive ||
      !nextScope?.userId ||
      !nextScope.accessToken
    ) {
      invalidate();
      return;
    }

    const changed =
      !interactive ||
      scope?.userId !== nextScope.userId ||
      scope?.accessToken !== nextScope.accessToken;

    if (changed) {
      generation++;
    }

    scope = Object.freeze({
      userId: nextScope.userId,
      accessToken: nextScope.accessToken,
    });

    interactive = true;
  }

  function capture(): ScreenOperation | null {
    if (!interactive || !scope) {
      return null;
    }

    const operation = Object.freeze({
      generation,
      scope,
    });

    issued.add(operation);

    return operation;
  }

  function isCurrent(
    operation: ScreenOperation | null
  ): operation is ScreenOperation {
    return Boolean(
      operation &&
      issued.has(operation) &&
      interactive &&
      scope &&
      operation.generation === generation &&
      operation.scope.userId === scope.userId &&
      operation.scope.accessToken === scope.accessToken
    );
  }

  function assertCurrent(
    operation: ScreenOperation | null
  ): asserts operation is ScreenOperation {
    if (!isCurrent(operation)) {
      throw new Error(
        'This operation is no longer authorised. Please try again.'
      );
    }
  }

  return {
    synchronise,
    invalidate,
    capture,
    isCurrent,
    assertCurrent,
  };
}

export type ScreenOperationGuard =
  ReturnType<typeof createScreenOperationGuard>;