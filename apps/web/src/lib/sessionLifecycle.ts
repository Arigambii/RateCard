export type SessionIdentity = {
  user: { id: string };
  access_token: string;
} | null;

export type SessionTransition =
  | 'initial'
  | 'unchanged'
  | 'renewed'
  | 'account-changed'
  | 'signed-out';

export function classifySessionTransition(
  previous: SessionIdentity,
  next: SessionIdentity,
  event: string,
): SessionTransition {
  if (event === 'SIGNED_OUT') {
    return 'signed-out';
  }

  if (event === 'INITIAL_SESSION') {
    return 'initial';
  }

  if (!next) {
    return previous ? 'signed-out' : 'unchanged';
  }

  if (!previous || previous.user.id !== next.user.id) {
    return 'account-changed';
  }

  if (previous.access_token !== next.access_token) {
    return 'renewed';
  }

  return 'unchanged';
}

export function sameSession(
  previous: SessionIdentity,
  next: SessionIdentity,
): boolean {
  return (
    previous?.user.id === next?.user.id &&
    previous?.access_token === next?.access_token
  );
}