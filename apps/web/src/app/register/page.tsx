'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { supabase } from '../../lib/supabase';

export default function RegisterPage() {
  const router = useRouter();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');
  const [success, setSuccess] = useState(false);

  async function handleRegister(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    setMessage('');
    setSuccess(false);

    if (password.length < 12) {
      setMessage('Password must contain at least 12 characters.');
      return;
    }

    if (password !== confirmPassword) {
      setMessage('Passwords do not match.');
      return;
    }

    setLoading(true);

    try {
      const { data, error } = await supabase.auth.signUp({
        email: email.trim(),
        password,
      });

      if (error) {
        setMessage(error.message);
        return;
      }

      setPassword('');
      setConfirmPassword('');

      // Redirect if an authenticated session exists
      if (data.session) {
        router.replace('/dashboard');
        return;
      }

      // Otherwise, request email confirmation
      setSuccess(true);
      setMessage(
        'Check your email for a confirmation link to complete registration.'
      );

    } catch {
      setMessage('Unable to connect to the registration service.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <main style={styles.container}>
      <div style={styles.card}>

        <h1 style={styles.brand}>RateCard.</h1>

        <h2 style={styles.heading}>Build your network.</h2>

        <p style={styles.description}>
          Your professional identity starts here.
        </p>

        <form onSubmit={handleRegister} style={styles.form}>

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
            placeholder="At least 12 characters"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="new-password"
            minLength={12}
            required
            style={styles.input}
          />

          <label htmlFor="confirmPassword">
            Confirm password
          </label>

          <input
            id="confirmPassword"
            type="password"
            placeholder="Confirm your password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            autoComplete="new-password"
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
            {loading ? 'Creating account...' : 'Create account'}
          </button>

        </form>

        {message && (
          <p
            role="status"
            style={{
              color: success ? '#15803d' : '#b91c1c',
              marginTop: '20px',
              fontSize: '14px',
            }}
          >
            {message}
          </p>
        )}

        <p style={styles.footer}>
          Already have an account?{' '}
          <Link href="/login" style={styles.link}>
            Sign in
          </Link>
        </p>

        <p style={styles.tagline}>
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
  footer: {
    color: '#526258',
    fontSize: '14px',
    marginTop: '24px',
  },
  link: {
    color: '#183e2e',
    fontWeight: 600,
    textDecoration: 'underline',
  },
  tagline: {
    color: '#526258',
    fontSize: '12px',
    marginTop: '24px',
    lineHeight: '1.6',
  },
};