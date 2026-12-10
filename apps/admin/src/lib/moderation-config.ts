import type {
  ModerationResource,
} from '@/types/moderation';

export const moderationResources = {

  identity: {
    label: 'Creator identity',
    read: 'profiles.read',
    write: 'profiles.moderate',
    impact:
      'Restricts public access to the creator profile and associated content.',
  },

  portfolio_project: {
    label: 'Portfolio project',
    read: 'portfolios.read',
    write: 'portfolios.moderate',
    impact:
      'Restricts public access to this project and its associated media.',
  },

  identity_media: {
    label: 'Profile media',
    read: 'media.read',
    write: 'media.moderate',
    impact:
      'Restricts public access to this individual profile media record.',
  },

  portfolio_media: {
    label: 'Portfolio media',
    read: 'media.read',
    write: 'media.moderate',
    impact:
      'Restricts public access to this individual portfolio media record.',
  },

} as const;

export function isModerationResource(
  value: string
): value is ModerationResource {

  return Object.hasOwn(
    moderationResources,
    value
  );
}