import { createHash, randomBytes } from 'node:crypto';
import { NextResponse } from 'next/server';

const CHALLENGE_TTL_MS = 5 * 60 * 1000;

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

export async function POST(req: Request) {
  let domain = '';
  try {
    const body = (await req.json()) as { domain?: string };
    domain = (body.domain ?? '').trim();
  } catch {
    return NextResponse.json(
      { ok: false, error: 'Invalid JSON request body.' },
      { status: 400, headers: CORS_HEADERS },
    );
  }

  if (!domain) {
    return NextResponse.json(
      { ok: false, error: 'Missing required `domain` field.' },
      { status: 400, headers: CORS_HEADERS },
    );
  }

  const nonce = randomBytes(16).toString('hex');
  const issuedAt = new Date().toISOString();
  const expiresAt = new Date(Date.now() + CHALLENGE_TTL_MS).toISOString();

  const message = [
    `${domain} wants you to sign in with your noklet wallet.`,
    '',
    `Domain: ${domain}`,
    `Network: Stellar Testnet (Protocol 30 / ML-DSA-65)`,
    `Nonce: ${nonce}`,
    `Issued At: ${issuedAt}`,
    `Expires At: ${expiresAt}`,
  ].join('\n');

  const payloadHex = createHash('sha256').update(message, 'utf8').digest('hex');

  return NextResponse.json(
    {
      ok: true,
      domain,
      nonce,
      issuedAt,
      expiresAt,
      message,
      payloadHex,
    },
    { headers: CORS_HEADERS },
  );
}
