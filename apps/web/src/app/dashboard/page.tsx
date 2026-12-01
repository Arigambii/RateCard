'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { supabase } from '../../lib/supabase';

type ApplicationUser = {
  id: string;
  status: string;
  created_at: string;
};

export default function DashboardPage() {
  const router = useRouter();

  const [email, setEmail] = useState('');
  const [account, setAccount] = useState<ApplicationUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    async function loadDashboard() {
      try {
        const {
          data: { user },
          error: authError,
        } = await supabase.auth.getUser();

        if (authError || !user) {
          router.replace('/login');
          return;
        }

        setEmail(user.email || '');

        const { data, error: accountError } = await supabase
          .from('users')
          .select('id, status, created_at')
          .eq('auth_subject', user.id)
          .single();

        if (accountError || !data) {
          setError('Unable to retrieve your RateCard account.');
          return;
        }

        if (data.status !== 'active') {
          setError('Your account is not active.');
          return;
        }

        setAccount(data);

      } catch {
        setError('Unable to connect to RateCard services.');
      } finally {
        setLoading(false);
      }
    }

    void loadDashboard();

    const { data: { subscription } } =
      supabase.auth.onAuthStateChange((event) => {
        if (event === 'SIGNED_OUT') {
          setAccount(null);
          router.replace('/login');
        }
      });

    return () => subscription.unsubscribe();

  }, [router]);

  async function handleLogout() {
    const { error } = await supabase.auth.signOut();

    if (error) {
      setError('Unable to sign out. Please try again.');
      return;
    }

    router.replace('/login');
  }

  if (loading) {
    return (
      <main style={styles.container}>
        <p>Loading your workspace...</p>
      </main>
    );
  }

  return (
    <main style={styles.container}>

      <header style={styles.header}>
        <h1 style={styles.brand}>RateCard.</h1>

        <button
          onClick={handleLogout}
          style={styles.logoutButton}
        >
          Sign out
        </button>
      </header>

      {error && (
        <p role="alert" style={styles.error}>{error}</p>
      )}

      {account && (
        <section style={styles.content}>

          <p style={styles.eyebrow}>YOUR PROFESSIONAL NETWORK</p>

          <h2 style={styles.heading}>Welcome to RateCard.</h2>

          <p style={styles.description}>
            Your professional journey starts here.
          </p>

          <div style={styles.card}>

            <h3 style={styles.cardHeading}>Account information</h3>

            <p style={styles.label}>Email address</p>
            <p style={styles.value}>{email}</p>

            <p style={styles.label}>Application user ID</p>
            <p style={styles.value}>{account.id}</p>

            <p style={styles.label}>Account status</p>
            <p style={styles.activeStatus}>Active</p>

            <p style={styles.label}>Member since</p>
            <p style={styles.value}>
              {new Date(account.created_at).toLocaleDateString()}
            </p>

          </div>

          <div style={styles.card}>
            <h3 style={styles.cardHeading}>
              Your professional identity
            </h3>

            <p style={styles.description}>
              Your profile, portfolio, services and professional
              connections will live here.
            </p>

            <p style={styles.label}>
              Profile creation is coming in the next development sprint.
            </p>
          </div>

        </section>
      )}

    </main>
  );
}

const styles = {
  container: {
    minHeight: '100vh',
    backgroundColor: '#f6f5ef',
    color: '#18241e',
    padding: '32px',
  },
  header: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    maxWidth: '1100px',
    margin: '0 auto',
    paddingBottom: '24px',
    borderBottom: '1px solid #d3d8d0',
  },
  brand: {
    fontSize: '28px',
    fontWeight: 700,
  },
  logoutButton: {
    padding: '10px 20px',
    borderRadius: '8px',
    border: '1px solid #183e2e',
    backgroundColor: 'transparent',
    color: '#183e2e',
    cursor: 'pointer',
  },
  content: {
    maxWidth: '1100px',
    margin: '48px auto',
  },
  eyebrow: {
    fontSize: '12px',
    letterSpacing: '2px',
    fontWeight: 600,
    color: '#526258',
    marginBottom: '16px',
  },
  heading: {
    fontSize: '42px',
    fontWeight: 600,
    marginBottom: '12px',
  },
  description: {
    color: '#526258',
    fontSize: '16px',
    lineHeight: '1.6',
    marginBottom: '24px',
  },
  card: {
    backgroundColor: '#ffffff',
    border: '1px solid #d3d8d0',
    borderRadius: '16px',
    padding: '28px',
    marginTop: '24px',
    maxWidth: '650px',
  },
  cardHeading: {
    fontSize: '22px',
    fontWeight: 600,
    marginBottom: '24px',
  },
  label: {
    fontSize: '13px',
    color: '#526258',
    marginBottom: '6px',
  },
  value: {
    fontSize: '16px',
    marginBottom: '20px',
    overflowWrap: 'anywhere' as const,
  },
  activeStatus: {
    color: '#15803d',
    fontWeight: 600,
    marginBottom: '20px',
  },
  error: {
    color: '#b91c1c',
    padding: '20px',
  },
};