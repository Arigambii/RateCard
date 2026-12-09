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
