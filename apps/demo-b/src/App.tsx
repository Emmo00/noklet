import { useEffect, useMemo, useState } from 'react';
import {
  createNokletClient,
  type NokletConnectResult,
  type NokletSignChallengeResult,
  type NokletSignTransactionResult,
} from '@noklet/sdk';

const SESSION_KEY = 'noklet.demoB.account';
const CHALLENGE_META_KEY = 'noklet.demoB.challengeMeta';

interface VerifiedSession {
  verified: boolean;
  address: string;
  domain: string;
  nonce: string;
  algorithm: string;
  onChainOwnerVerified: boolean;
  verifiedAt: string;
}

const NOKLET_POPUP_URL =
  import.meta.env.VITE_NOKLET_POPUP_URL || 'http://localhost:3000';

const POLL_OPTIONS = [
  'Ship Stellar Registry reproducible build first',
  'Prioritize SEP-45 backend sign-in proofs',
  'Prototype quantum-resistant guardian recovery',
];

export default function App() {
  const client = useMemo(
    () => createNokletClient({ popupUrl: NOKLET_POPUP_URL }),
    [],
  );

  const [account, setAccount] = useState<NokletConnectResult | null>(null);
  const [selected, setSelected] = useState<string>(POLL_OPTIONS[0]);
  const [receipt, setReceipt] = useState<NokletSignTransactionResult | null>(null);
  const [verifiedSession, setVerifiedSession] = useState<VerifiedSession | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const verifyChallengeOnBackend = async (
    signed: NokletSignChallengeResult,
    meta: { issuedAt: string; expiresAt: string },
  ) => {
    const verifyRes = await fetch(`${NOKLET_POPUP_URL}/api/auth/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        address: signed.address,
        publicKeyHex: signed.publicKeyHex,
        signatureHex: signed.signatureHex,
        domain: signed.domain,
        nonce: signed.nonce,
        message: signed.message,
        issuedAt: meta.issuedAt,
        expiresAt: meta.expiresAt,
      }),
    });
    const verifyJson = await verifyRes.json();
    if (!verifyRes.ok || !verifyJson.ok || !verifyJson.verified) {
      throw new Error(verifyJson.error || 'Backend rejected challenge signature.');
    }
    setVerifiedSession(verifyJson as VerifiedSession);
    setAccount({
      address: signed.address,
      publicKeyHex: signed.publicKeyHex,
      fingerprint: signed.fingerprint,
      deployed: Boolean(verifyJson.onChainOwnerVerified),
      network: 'testnet',
    });
    try {
      window.sessionStorage.setItem(
        SESSION_KEY,
        JSON.stringify({
          address: signed.address,
          publicKeyHex: signed.publicKeyHex,
          fingerprint: signed.fingerprint,
          deployed: Boolean(verifyJson.onChainOwnerVerified),
          network: 'testnet',
        }),
      );
    } catch {
      // Ignore storage errors
    }
  };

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
    } else if (redirectRes.action === 'challenge' && redirectRes.data) {
      try {
        const metaRaw = window.sessionStorage.getItem(CHALLENGE_META_KEY);
        window.sessionStorage.removeItem(CHALLENGE_META_KEY);
        if (metaRaw) {
          const meta = JSON.parse(metaRaw) as { issuedAt: string; expiresAt: string };
          verifyChallengeOnBackend(redirectRes.data as NokletSignChallengeResult, meta).catch(
            (err) => setError(err instanceof Error ? err.message : 'Verification failed.'),
          );
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Verification failed.');
      }
    }
  }, [client]);

  const handleSignInWithChallenge = async () => {
    setBusy(true);
    setError(null);
    setVerifiedSession(null);
    try {
      let challengeMeta = { issuedAt: '', expiresAt: '' };
      const domain = window.location.host;

      // Pass a lazy async loader so @noklet/sdk opens the popup SYNCHRONOUSLY inside
      // this click handler BEFORE the network fetch expires the browser user gesture.
      const signed = await client.signChallenge(async () => {
        const chRes = await fetch(`${NOKLET_POPUP_URL}/api/auth/challenge`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ domain }),
        });
        const chJson = await chRes.json();
        if (!chRes.ok || !chJson.ok) {
          throw new Error(chJson.error || 'Could not request sign-in challenge.');
        }

        challengeMeta = { issuedAt: chJson.issuedAt, expiresAt: chJson.expiresAt };
        try {
          window.sessionStorage.setItem(CHALLENGE_META_KEY, JSON.stringify(challengeMeta));
        } catch {
          // Ignore storage errors
        }

        return {
          domain: chJson.domain,
          nonce: chJson.nonce,
          message: chJson.message,
          payloadHex: chJson.payloadHex,
        };
      });

      await verifyChallengeOnBackend(signed, challengeMeta);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in challenge failed.');
    } finally {
      setBusy(false);
    }
  };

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

  const handleVote = async () => {
    if (!account) return;
    setBusy(true);
    setError(null);
    setReceipt(null);
    try {
      const res = await client.signTransaction({
        summary: {
          title: 'Cast community poll vote',
          detail: `Signed ballot choice: "${selected}" from Community Poll.`,
        },
      });
      setReceipt(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Vote signing failed.');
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
              <circle cx="12" cy="12" r="8.5" stroke="currentColor" strokeWidth="1.6" />
              <path d="M8.5 12.2l2.3 2.3 4.7-4.8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <span>Community Poll</span>
          </div>
          <span className="origin-pill">
            {typeof window !== 'undefined' ? window.location.origin : 'localhost:3002'}
          </span>
        </div>
      </header>

      <main className="main">
        <span className="badge">Demo App B · Second independent origin</span>
        <h1>Same passkey. Exact same wallet.</h1>
        <p className="lead">
          A completely separate origin from Tip Jar (port 3001). Click{' '}
          <strong>Sign in with noklet</strong>, approve with the same passkey, and verify your{' '}
          <code>C…</code> address matches character-for-character.
        </p>

        <section className="card">
          {!account ? (
            <>
              <p className="label">Sign in across origins</p>
              <p style={{ margin: '6px 0 0', fontSize: 15, color: 'var(--graphite)' }}>
                Popup origin: <code>{NOKLET_POPUP_URL}</code>
              </p>
              <div className="actions">
                <button className="btn-primary" onClick={handleConnect} disabled={busy}>
                  {busy ? 'Opening noklet…' : 'Sign in with noklet'}
                </button>
                <button className="btn-ghost" onClick={handleSignInWithChallenge} disabled={busy}>
                  Sign in with challenge (Backend Verify)
                </button>
              </div>
            </>
          ) : (
            <>
              <p className="label">Connected noklet smart account</p>
              <p className="mono">{account.address}</p>

              <div className="option-grid">
                {POLL_OPTIONS.map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    className={`option-btn ${selected === opt ? 'selected' : ''}`}
                    onClick={() => setSelected(opt)}
                  >
                    {opt}
                  </button>
                ))}
              </div>

              <div className="actions">
                <button className="btn-primary" onClick={handleVote} disabled={busy}>
                  {busy ? 'Waiting for signature…' : 'Sign & cast vote'}
                </button>
                <button
                  className="btn-ghost"
                  onClick={() => {
                    setAccount(null);
                    setReceipt(null);
                    setVerifiedSession(null);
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

          {verifiedSession && (
            <div className="panel">
              <p className="label">Backend-verified sign-in challenge</p>
              <div className="meta-row">
                <span className="meta-key">Signature verified</span>
                <span>{verifiedSession.verified ? `YES (${verifiedSession.algorithm})` : 'NO'}</span>
              </div>
              <div className="meta-row">
                <span className="meta-key">On-chain owner() match</span>
                <span>{verifiedSession.onChainOwnerVerified ? 'Verified on Testnet' : 'Not deployed / unchecked'}</span>
              </div>
              <div className="meta-row">
                <span className="meta-key">Domain</span>
                <span className="mono">{verifiedSession.domain}</span>
              </div>
              <div className="meta-row">
                <span className="meta-key">Nonce</span>
                <span className="mono">{verifiedSession.nonce}</span>
              </div>
            </div>
          )}

          {error && <div className="error">{error}</div>}

          {receipt && (
            <div className="panel">
              <p className="label">Signed vote receipt (ML-DSA-65)</p>
              <div className="meta-row">
                <span className="meta-key">Ballot</span>
                <span>{selected}</span>
              </div>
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
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
