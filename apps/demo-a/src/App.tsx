import { useEffect, useMemo, useState } from 'react';
import {
  createNokletClient,
  type NokletConnectResult,
  type NokletSignTransactionResult,
} from '@noklet/sdk';

const SESSION_KEY = 'noklet.demoA.account';

const NOKLET_POPUP_URL =
  import.meta.env.VITE_NOKLET_POPUP_URL || 'http://localhost:3000';

// Returns Testnet XLM tips cleanly to the noklet Testnet sponsor/relayer account.
const DEMO_RECIPIENT =
  'GBWKCXSAXXPCI4MOB6KRQCPRKZQFVFVSVHQJOLYVX2XE4GKE4LRX5C3Q';

export default function App() {
  const client = useMemo(
    () => createNokletClient({ popupUrl: NOKLET_POPUP_URL }),
    [],
  );

  const [account, setAccount] = useState<NokletConnectResult | null>(null);
  const [receipt, setReceipt] = useState<NokletSignTransactionResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    try {
      const saved = window.sessionStorage.getItem(SESSION_KEY);
      if (saved) setAccount(JSON.parse(saved) as NokletConnectResult);
    } catch {
      // Ignore storage errors
    }
    const redirectRes = client.consumeRedirectResult();
    if (!redirectRes) return;
    if (!redirectRes.ok) {
      setError(redirectRes.error || 'Request was rejected in noklet.');
      return;
    }
    if (redirectRes.action === 'connect' && redirectRes.data) {
      const connected = redirectRes.data as NokletConnectResult;
      setAccount(connected);
      try {
        window.sessionStorage.setItem(SESSION_KEY, JSON.stringify(connected));
      } catch {
        // Ignore storage errors
      }
    } else if (redirectRes.action === 'sign' && redirectRes.data) {
      setReceipt(redirectRes.data as NokletSignTransactionResult);
    }
  }, [client]);

  const handleConnect = async () => {
    setBusy(true);
    setError(null);
    try {
      const result = await client.connect();
      setAccount(result);
      try {
        window.sessionStorage.setItem(SESSION_KEY, JSON.stringify(result));
      } catch {
        // Ignore storage errors
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to connect noklet wallet.');
    } finally {
      setBusy(false);
    }
  };

  const handleTip = async () => {
    if (!account) return;
    setBusy(true);
    setError(null);
    setReceipt(null);
    try {
      const res = await client.signTransaction({
        transfer: {
          from: account.address,
          to: DEMO_RECIPIENT,
          amount: '1',
          asset: 'XLM',
        },
        summary: {
          title: 'Send 1 test XLM tip',
          detail: 'Tip Jar is requesting a live Soroban SAC transfer verified on-chain via ML-DSA-65 on Stellar Testnet.',
          amount: '1.00',
          asset: 'XLM',
          recipient: DEMO_RECIPIENT,
        },
      });
      setReceipt(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Tip signing failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path
                d="M12 2.5V21.5M3.77 7.25L20.23 16.75M20.23 7.25L3.77 16.75"
                stroke="currentColor"
                strokeWidth="1.9"
                strokeLinecap="round"
              />
            </svg>
            <span>Tip Jar</span>
          </div>
          <span className="origin-pill">
            {typeof window !== 'undefined' ? window.location.origin : 'localhost:3001'}
          </span>
        </div>
      </header>

      <main className="main">
        <span className="badge">Demo App A · Independent origin</span>
        <h1>Support creators with one passkey tap.</h1>
        <p className="lead">
          Tip Jar integrates <strong>@noklet/sdk</strong> without installing extensions or
          managing keys. Compare the connected <code>C…</code> address here with Demo App B on
          port 3002 — same passkey, identical wallet.
        </p>

        <section className="card">
          {!account ? (
            <>
              <p className="label">Wallet connection</p>
              <p style={{ margin: '6px 0 0', fontSize: 15, color: 'var(--graphite)' }}>
                Popup origin: <code>{NOKLET_POPUP_URL}</code>
              </p>
              <div className="actions">
                <button className="btn-primary" onClick={handleConnect} disabled={busy}>
                  {busy ? 'Opening noklet…' : 'Sign in with noklet'}
                </button>
              </div>
            </>
          ) : (
            <>
              <p className="label">Connected noklet smart account</p>
              <p className="mono">{account.address}</p>

              <div className="panel">
                <div className="meta-row">
                  <span className="meta-key">ML-DSA-65 fingerprint</span>
                  <span className="mono">{account.fingerprint}</span>
                </div>
                <div className="meta-row">
                  <span className="meta-key">On-chain status</span>
                  <span>{account.deployed ? 'Deployed on Testnet' : 'Pending Testnet deploy'}</span>
                </div>
              </div>

              <div className="actions">
                <button className="btn-primary" onClick={handleTip} disabled={busy}>
                  {busy ? 'Waiting for signature…' : 'Send 1 test XLM tip'}
                </button>
                <button
                  className="btn-ghost"
                  onClick={() => {
                    setAccount(null);
                    setReceipt(null);
                    try {
                      window.sessionStorage.removeItem(SESSION_KEY);
                    } catch {
                      // Ignore storage errors
                    }
                  }}
                >
                  Disconnect
                </button>
              </div>
            </>
          )}

          {error && <div className="error">{error}</div>}

          {receipt && (
            <div className="panel">
              <p className="label">ML-DSA-65 authorization receipt</p>
              <div className="meta-row">
                <span className="meta-key">Status</span>
                <span>{receipt.status}</span>
              </div>
              <div className="meta-row">
                <span className="meta-key">Signature size</span>
                <span className="mono">{receipt.signatureLength} bytes</span>
              </div>
              <div className="meta-row">
                <span className="meta-key">Signature fingerprint</span>
                <span className="mono">{receipt.signatureFingerprint}</span>
              </div>
              <div className="meta-row">
                <span className="meta-key">Transaction / reference</span>
                <span className="mono">
                  {receipt.explorerUrl ? (
                    <a className="link" href={receipt.explorerUrl} target="_blank" rel="noreferrer">
                      {receipt.txHash}
                    </a>
                  ) : (
                    receipt.txHash
                  )}
                </span>
              </div>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
