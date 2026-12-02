'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { supabase } from '../../lib/supabase';

export default function LoginPage() {
  const router = useRouter();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');

  async function handleLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    setLoading(true);
    setMessage('');

    try {
      const { error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });

      if (error) {
        setMessage(error.message);
        return;
      }

      setPassword('');

      // Redirect to dashboard after successful authentication
      router.replace('/dashboard');

    } catch {
      setMessage('Unable to connect to the authentication service.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <main style={styles.container}>
      <div style={styles.card}>

        <h1 style={styles.brand}>RateCard.</h1>

        <h2 style={styles.heading}>Welcome back.</h2>

        <p style={styles.description}>
          Sign in to your professional network.
        </p>

        <form onSubmit={handleLogin} style={styles.form}>

          <label htmlFor="email">Email address</label>

          <input
            id="email"
            type="email"
            placeholder="you@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="email"
            required
            style={styles.input}
          />

          <label htmlFor="password">Password</label>

          <input
            id="password"
            type="password"
            placeholder="Enter your password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
            required
            style={styles.input}
          />

          <button
            type="submit"
            disabled={loading}
            style={{
              ...styles.button,
              opacity: loading ? 0.6 : 1,
            }}
          >
            {loading ? 'Signing in...' : 'Sign in'}
          </button>

        </form>

        {message && (
          <p role="alert" style={styles.error}>
            {message}
          </p>
        )}

        <p style={styles.register}>
          Don&apos;t have an account?{' '}
          <Link href="/register" style={styles.link}>
            Create account
          </Link>
        </p>

        <p style={styles.footer}>
          Discover people. Build relationships.
          Create opportunities.
        </p>

      </div>
    </main>
  );
}

const styles = {
  container: {
    minHeight: '100vh',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#f6f5ef',
    padding: '24px',
    color: '#18241e',
  },
  card: {
    width: '100%',
    maxWidth: '440px',
    backgroundColor: '#ffffff',
    padding: '40px',
    borderRadius: '16px',
    border: '1px solid #d3d8d0',
  },
  brand: {
    fontSize: '28px',
    fontWeight: 700,
    marginBottom: '32px',
  },
  heading: {
    fontSize: '32px',
    fontWeight: 600,
    marginBottom: '8px',
  },
  description: {
    color: '#526258',
    marginBottom: '32px',
  },
  form: {
    display: 'flex',
    flexDirection: 'column' as const,
    gap: '12px',
  },
  input: {
    width: '100%',
    padding: '14px',
    borderRadius: '8px',
    border: '1px solid #d3d8d0',
    backgroundColor: '#ffffff',
    color: '#18241e',
    fontSize: '16px',
    marginBottom: '8px',
  },
  button: {
    padding: '14px',
    borderRadius: '8px',
    border: 'none',
    backgroundColor: '#183e2e',
    color: '#ffffff',
    fontSize: '16px',
    fontWeight: 600,
    cursor: 'pointer',
  },
  error: {
    color: '#b91c1c',
    marginTop: '20px',
    fontSize: '14px',
  },
  register: {
    color: '#526258',
    fontSize: '14px',
    marginTop: '24px',
  },
  link: {
    color: '#183e2e',
    fontWeight: 600,
    textDecoration: 'underline',
  },
  footer: {
    color: '#526258',
    fontSize: '12px',
    marginTop: '32px',
    lineHeight: '1.6',
  },
};