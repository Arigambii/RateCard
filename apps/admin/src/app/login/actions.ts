'use server';

import { redirect } from 'next/navigation';
import { createSupabaseServerClient } from '@/lib/supabase';

export async function signIn(formData: FormData) {
  const email = String(formData.get('email') ?? '').trim();
  const password = String(formData.get('password') ?? '');

  if (!email || !password) {
    redirect('/login?error=required');
  }

  const supabase = await createSupabaseServerClient();

  const { error: authError } =
    await supabase.auth.signInWithPassword({
      email,
      password,
    });

  if (authError) {
    redirect('/login?error=authentication');
  }

  const { data, error: adminError } =
    await supabase.rpc('admin_get_session');

  if (adminError || !data) {
    await supabase.auth.signOut({ scope: 'local' });

    redirect('/login?error=unauthorized');
  }

  redirect('/dashboard');
}

export async function signOut() {
  const supabase = await createSupabaseServerClient();

  const { error } = await supabase.auth.signOut({
    scope: 'local',
  });

  if (error) {
    redirect('/login?error=signout');
  }

  redirect('/login');
}