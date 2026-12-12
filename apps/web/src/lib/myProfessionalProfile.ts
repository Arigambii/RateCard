import { supabase } from './supabase';
import { resolveMediaUrls } from './mediaResolver';
import { sameSession } from './sessionLifecycle';

export type MyProfile = {
  identity_id: string;
  handle: string;
  display_name: string;
  bio: string | null;
  headline: string | null;
  city: string | null;
  country_code: string | null;
  availability: string;
  status: string;
  audience: string;
  categories: {
    id: string;
    name: string;
    kind: string;
  }[];
  avatarUrl: string | null;
  coverUrl: string | null;
};

export async function getMyProfessionalProfile():
  Promise<MyProfile | null> {

  const {
    data: { session },
    error: sessionError,
  } = await supabase.auth.getSession();

  if (sessionError || !session) {
    throw new Error('Please sign in again.');
  }

  const expectedSession = {
    user: { id: session.user.id },
    access_token: session.access_token,
  };

  async function assertSession() {
    const {
      data: { session: latest },
      error,
    } = await supabase.auth.getSession();

    if (error) throw error;

    if (!sameSession(expectedSession, latest)) {
      throw new Error('Session changed during profile retrieval.');
    }
  }

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser(
    expectedSession.access_token
  );

  if (
    authError ||
    !user ||
    user.id !== expectedSession.user.id
  ) {
    throw new Error('Please sign in again.');
  }

  await assertSession();

  const {
    data: account,
    error: accountError,
  } = await supabase
    .from('users')
    .select('id, status')
    .eq('auth_subject', user.id)
    .single();

  await assertSession();

  if (accountError) throw accountError;

  if (!account || account.status !== 'active') {
    throw new Error('Your account is unavailable.');
  }

  const {
    data: professional,
    error: profileError,
  } = await supabase
    .from('individual_profiles')
    .select(
      'identity_id, headline, city, country_code, availability'
    )
    .eq('user_id', account.id)
    .maybeSingle();

  await assertSession();

  if (profileError) throw profileError;

  if (!professional) return null;

  const identityId = professional.identity_id;

  const [
    identityResult,
    categoryResult,
    mediaResult,
  ] = await Promise.all([
    supabase
      .from('identities')
      .select(
        'id, handle, display_name, bio, status, audience'
      )
      .eq('id', identityId)
      .single(),

    supabase
      .from('identity_categories')
      .select('category_id')
      .eq('identity_id', identityId),

    supabase
      .from('identity_media')
      .select('media_type, storage_path')
      .eq('identity_id', identityId),
  ]);

  await assertSession();

  if (identityResult.error) {
    throw identityResult.error;
  }

  if (categoryResult.error) {
    throw categoryResult.error;
  }

  if (mediaResult.error) {
    throw mediaResult.error;
  }

  const identity = identityResult.data;

  const categoryIds = (
    categoryResult.data ?? []
  ).map((item) => item.category_id);

  let categories: MyProfile['categories'] = [];

  if (categoryIds.length > 0) {
    const { data, error } = await supabase
      .from('categories')
      .select('id, name, kind')
      .in('id', categoryIds)
      .order('name');

    await assertSession();

    if (error) throw error;

    categories = data ?? [];
  }

  function getMediaPath(
    type: 'avatar' | 'cover'
  ): string | null {
    const record = mediaResult.data?.find(
      (item) =>
        item.media_type === type &&
        typeof item.storage_path === 'string' &&
        item.storage_path.startsWith(
          `${identityId}/${type}/`
        )
    );

    return record?.storage_path ?? null;
  }

  const avatarPath = getMediaPath('avatar');
  const coverPath = getMediaPath('cover');

  const paths = [avatarPath, coverPath].filter(
    (path): path is string => path !== null
  );

  await assertSession();

  const resolved = await resolveMediaUrls(
    'identity-media',
    paths
  );

  await assertSession();

  const avatarUrl = avatarPath
    ? resolved.get(avatarPath) ?? null
    : null;

  const coverUrl = coverPath
    ? resolved.get(coverPath) ?? null
    : null;

  return {
    identity_id: identity.id,
    handle: identity.handle,
    display_name: identity.display_name,
    bio: identity.bio,
    status: identity.status,
    audience: identity.audience,

    headline: professional.headline,
    city: professional.city,
    country_code: professional.country_code,
    availability: professional.availability,

    categories,
    avatarUrl,
    coverUrl,
  };
}
