import type {
  MediaResource,
} from '@/types/media-storage';

export function formatBytes(
  bytes: number | null | undefined
): string {

  if (
    bytes === null ||
    bytes === undefined ||
    !Number.isFinite(bytes) ||
    bytes < 0
  ) {
    return 'Unknown';
  }

  if (bytes === 0) {
    return '0 B';
  }

  const units = [
    'B',
    'KiB',
    'MiB',
    'GiB',
    'TiB',
    'PiB',
  ];

  const index = Math.max(
    0,
    Math.min(
      Math.floor(Math.log(bytes) / Math.log(1024)),
      units.length - 1
    )
  );

  const value = bytes / Math.pow(1024, index);

  return `${value.toLocaleString('en-ZA', {
    maximumFractionDigits: index === 0 ? 0 : 2,
  })} ${units[index]}`;
}

export function isMediaResource(
  value: string
): value is MediaResource {

  return value === 'identity_media' ||
         value === 'portfolio_media';
}

export function mediaLabel(
  value: string
): string {

  const labels: Record<string, string> = {
    avatar: 'Avatar',
    cover: 'Cover image',
    project_asset: 'Portfolio asset',
    identity_media: 'Profile media',
    portfolio_media: 'Portfolio media',
  };

  return Object.hasOwn(labels, value)
    ? labels[value]
    : value;
}

export function readParam(
  value: string | string[] | undefined
): string {

  return typeof value === 'string'
    ? value.trim().slice(0, 200)
    : '';
}

export function allowedParam(
  value: string,
  allowed: string[]
): string {

  return allowed.includes(value) ? value : '';
}

export function readPage(
  value: string | string[] | undefined
): number {

  const parsed = Number(readParam(value) || '1');

  return Number.isSafeInteger(parsed)
    ? Math.max(1, Math.min(parsed, 40001))
    : 1;
}