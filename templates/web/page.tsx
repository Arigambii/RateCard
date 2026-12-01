'use client';
import { useState } from 'react';
import { PRODUCT, checkHealth } from '@platform/contracts';
export default function Home() {
  const [status, setStatus] = useState('Not checked');
  const [busy, setBusy] = useState(false);
  async function testConnection() {
    setBusy(true); setStatus('Checking…');
    try { const result = await checkHealth(process.env.NEXT_PUBLIC_API_URL || 'http://127.0.0.1:4000'); setStatus(`Connected · API v${result.version}`); }
    catch { setStatus('Unable to reach API. Check the server and API URL.'); }
    finally { setBusy(false); }
  }
  return <main className="shell"><header className="top"><span className="brand">{PRODUCT.name}</span><span>SPRINT 0 / WEB</span></header><section className="hero"><p className="eyebrow">THE INDEPENDENT ECONOMY</p><h1>Make your next<br/>connection.</h1><p className="description">{PRODUCT.tagline}</p><div className="panel"><p className="eyebrow">ENGINEERING FOUNDATION</p><h2>Shared backend</h2><p aria-live="polite">{status}</p><button disabled={busy} onClick={testConnection}>{busy ? 'Checking…' : 'Test API connection'}</button></div><p className="foot">Development build · {PRODUCT.version} · No account or portfolio data yet.</p></section></main>;
}
