'use server';

import { redirect } from 'next/navigation';
import { createSupabaseServerClient } from '@/lib/supabase';

export async function verifyMfa(formData: FormData) {
  const factorId = String(formData.get('factorId') ?? '');
  const code = String(formData.get('code') ?? '').trim();

  if (!factorId || !/^\d{6}$/.test(code)) {
    redirect('/mfa?error=invalid');
  }

  const supabase = await createSupabaseServerClient();

  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) {
    redirect('/login');
  }

  const { data: eligible, error: eligibilityError } =
    await supabase.rpc('admin_get_mfa_eligibility');

  if (eligibilityError || eligible !== true) {
    redirect('/login?error=unauthorized');
  }

  const { data: factors, error: factorsError } =
    await supabase.auth.mfa.listFactors();

  if (factorsError || !factors) {
    redirect('/mfa?error=unavailable');
  }

  const factor = factors.totp.find(
    (item) =>
      item.id === factorId &&
      item.status === 'verified'
  );

  if (!factor) {
    redirect('/mfa?error=invalid');
  }

  const { error: verificationError } =
    await supabase.auth.mfa.challengeAndVerify({
      factorId: factor.id,
      code,
    });

  if (verificationError) {
    redirect('/mfa?error=verification');
  }

  const { data: assurance, error: assuranceError } =
    await supabase.auth.mfa.getAuthenticatorAssuranceLevel();

  if (
    assuranceError ||
    assurance?.currentLevel !== 'aal2'
  ) {
    redirect('/mfa?error=verification');
  }

  const { data: session, error: adminError } =
    await supabase.rpc('admin_get_session');

  if (adminError || !session) {
    await supabase.auth.signOut({ scope: 'local' });
    redirect('/login?error=unauthorized');
  }

  redirect('/dashboard');
}


type EnrollmentState = {
  factorId: string;
  secret: string;
  message: string;
};

async function getEnrollmentClient(actorId: string) {
  const supabase = await createSupabaseServerClient();

  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user || user.id !== actorId) {
    redirect('/login');
  }

  const { data: eligible, error: eligibilityError } =
    await supabase.rpc('admin_get_mfa_eligibility');

  if (eligibilityError || eligible !== true) {
    redirect('/login?error=unauthorized');
  }

  return supabase;
}

export async function beginMfaEnrollment(
  _previous: EnrollmentState,
  formData: FormData
): Promise<EnrollmentState> {
  const actorId = String(formData.get('actorId') ?? '');

  const supabase = await getEnrollmentClient(actorId);

  const failure = (message: string): EnrollmentState => ({
    factorId: '',
    secret: '',
    message,
  });

  const { data: factors, error: factorsError } =
    await supabase.auth.mfa.listFactors();

  if (factorsError || !factors) {
    return failure('Unable to retrieve authentication factors.');
  }

  if (factors.all.some(factor => factor.status === 'verified')) {
    redirect('/mfa');
  }

  // Remove abandoned, unverified TOTP enrolments only.
  // Existing verified authenticators are never removed.

  for (const factor of factors.all) {
    if (
      factor.factor_type === 'totp' &&
      factor.status === 'unverified'
    ) {
      const { error } = await supabase.auth.mfa.unenroll({
        factorId: factor.id,
      });

      if (error) {
        return failure('Unable to restart incomplete enrolment.');
      }
    }
  }

  const { data, error } = await supabase.auth.mfa.enroll({
    factorType: 'totp',
    friendlyName: 'RateCard Administrator',
    issuer: 'RateCard',
  });

  if (error || !data || data.type !== 'totp') {
    return failure('Unable to initialise authenticator enrolment.');
  }

  return {
    factorId: data.id,
    secret: data.totp.secret,
    message: '',
  };
}

export async function completeMfaEnrollment(
  _previous: { message: string },
  formData: FormData
): Promise<{ message: string }> {
  const actorId = String(formData.get('actorId') ?? '');
  const factorId = String(formData.get('factorId') ?? '');
  const code = String(formData.get('code') ?? '').trim();

  if (!factorId || !/^\d{6}$/.test(code)) {
    return { message: 'Enter a valid six-digit code.' };
  }

  const supabase = await getEnrollmentClient(actorId);

  const { data: factors, error: factorsError } =
    await supabase.auth.mfa.listFactors();

  if (factorsError || !factors) {
    return { message: 'Unable to retrieve authentication factors.' };
  }

  if (factors.all.some(factor => factor.status === 'verified')) {
    redirect('/mfa');
  }

  const factor = factors.all.find(item =>
    item.id === factorId &&
    item.factor_type === 'totp' &&
    item.status === 'unverified'
  );

  if (!factor) {
    return { message: 'Enrolment expired. Restart the setup.' };
  }

  const { error } = await supabase.auth.mfa.challengeAndVerify({
    factorId: factor.id,
    code,
  });

  if (error) {
    return {
      message: 'Verification failed. Retry with a new code.',
    };
  }

  const { data: assurance, error: assuranceError } =
    await supabase.auth.mfa.getAuthenticatorAssuranceLevel();

  if (
    assuranceError ||
    assurance?.currentLevel !== 'aal2'
  ) {
    redirect('/mfa?error=verification');
  }

  const { data: session, error: adminError } =
    await supabase.rpc('admin_get_session');

  if (adminError || !session) {
    await supabase.auth.signOut({ scope: 'local' });
    redirect('/login?error=unauthorized');
  }

  redirect('/dashboard');
}
