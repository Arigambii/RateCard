export function normaliseCampaignHashtags(
  value?: string
): string | null {
  const tags = (value ?? '')
    .trim()
    .split(/[\s,]+/u)
    .filter(Boolean);

  const seen = new Set<string>();
  const result: string[] = [];

  for (const raw of tags) {
    const tag = raw.startsWith('#')
      ? raw
      : `#${raw}`;

    if (!/^#[\p{L}\p{N}_]{1,100}$/u.test(tag)) {
      throw new Error(
        'Use letters, numbers and underscores in hashtags.'
      );
    }

    if (!seen.has(tag.toLowerCase())) {
      seen.add(tag.toLowerCase());
      result.push(tag);
    }
  }

  if (result.length > 10) {
    throw new Error('Use at most 10 hashtags.');
  }

  return result.join(' ') || null;
}

export function normaliseCampaignReference(
  value: string
): string {
  const reference = value.trim().toUpperCase();

  if (/^RC-[A-F0-9]{32}$/.test(reference)) {
    return reference;
  }

  if (/^[A-HJ-NP-Z2-9]{3}-?[A-HJ-NP-Z2-9]{3}$/.test(reference)) {
    const plain = reference.replace('-', '');

    return `${plain.slice(0, 3)}-${plain.slice(3)}`;
  }

  throw new Error(
    'Enter a valid campaign reference, for example R7K-C28.'
  );
}