import { createHash } from 'node:crypto';
import { NextResponse } from 'next/server';
import { ml_dsa65 } from '@noble/post-quantum/ml-dsa.js';
import {
  Account,
  Address,
  BASE_FEE,
  Contract,
  Keypair,
  Networks,
  StrKey,
  TransactionBuilder,
  hash,
  rpc,
  scValToNative,
  xdr,
} from '@stellar/stellar-sdk';

const RPC_URL = process.env.NEXT_PUBLIC_STELLAR_RPC_URL || 'https://soroban-testnet.stellar.org';
const FACTORY_CONTRACT_ID = process.env.NEXT_PUBLIC_FACTORY_CONTRACT_ID || '';
const RELAYER_SECRET_KEY = process.env.RELAYER_SECRET_KEY || '';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

interface VerifyBody {
  address: string;
  publicKeyHex: string;
  signatureHex: string;
  domain: string;
  nonce: string;
  issuedAt: string;
  expiresAt: string;
  message: string;
}

function hexToUint8Array(hex: string): Uint8Array {
  const clean = hex.trim().replace(/^0x/i, '');
  if (clean.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(clean)) {
    throw new Error('Invalid hex string.');
  }
  return new Uint8Array(Buffer.from(clean, 'hex'));
}

function computeExpectedAddress(pubkeyBytes: Uint8Array): string {
  const pubkeyHash = hash(Buffer.from(pubkeyBytes));
  if (!FACTORY_CONTRACT_ID || !FACTORY_CONTRACT_ID.startsWith('C')) {
    return StrKey.encodeContract(pubkeyHash);
  }
  const factoryAddr = Address.fromString(FACTORY_CONTRACT_ID);
  const preimage = xdr.HashIdPreimage.envelopeTypeContractId(
    new xdr.HashIdPreimageContractId({
      networkId: hash(Buffer.from(Networks.TESTNET)),
      contractIdPreimage: xdr.ContractIdPreimage.contractIdPreimageFromAddress(
        new xdr.ContractIdPreimageFromAddress({
          address: factoryAddr.toScAddress(),
          salt: pubkeyHash,
        }),
      ),
    }),
  );
  return StrKey.encodeContract(hash(preimage.toXDR()));
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

export async function POST(req: Request) {
  let body: VerifyBody;
  try {
    body = (await req.json()) as VerifyBody;
  } catch {
    return NextResponse.json(
      { ok: false, error: 'Invalid JSON request body.' },
      { status: 400, headers: CORS_HEADERS },
    );
  }

  const { address, publicKeyHex, signatureHex, domain, nonce, issuedAt, expiresAt, message } = body;
  if (!address || !publicKeyHex || !signatureHex || !domain || !nonce || !expiresAt || !message) {
    return NextResponse.json(
      { ok: false, error: 'Missing required challenge verification fields.' },
      { status: 400, headers: CORS_HEADERS },
    );
  }

  const expiryMs = Date.parse(expiresAt);
  if (!Number.isFinite(expiryMs) || Date.now() > expiryMs) {
    return NextResponse.json(
      { ok: false, error: 'Challenge has expired. Request a new sign-in challenge.' },
      { status: 401, headers: CORS_HEADERS },
    );
  }

  if (!message.includes(`Domain: ${domain}`) || !message.includes(`Nonce: ${nonce}`)) {
    return NextResponse.json(
      { ok: false, error: 'Challenge message does not match provided domain or nonce.' },
      { status: 400, headers: CORS_HEADERS },
    );
  }

  let pubkeyBytes: Uint8Array;
  let sigBytes: Uint8Array;
  try {
    pubkeyBytes = hexToUint8Array(publicKeyHex);
    sigBytes = hexToUint8Array(signatureHex);
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'Invalid key or signature hex.' },
      { status: 400, headers: CORS_HEADERS },
    );
  }

  if (pubkeyBytes.byteLength !== 1952) {
    return NextResponse.json(
      { ok: false, error: `Expected 1,952-byte ML-DSA-65 public key, got ${pubkeyBytes.byteLength}.` },
      { status: 400, headers: CORS_HEADERS },
    );
  }
  if (sigBytes.byteLength !== 3309) {
    return NextResponse.json(
      { ok: false, error: `Expected 3,309-byte ML-DSA-65 signature, got ${sigBytes.byteLength}.` },
      { status: 400, headers: CORS_HEADERS },
    );
  }

  const expectedAddress = computeExpectedAddress(pubkeyBytes);
  if (expectedAddress !== address) {
    return NextResponse.json(
      {
        ok: false,
        error: 'ML-DSA-65 public key does not derive to the claimed smart account address.',
      },
      { status: 401, headers: CORS_HEADERS },
    );
  }

  const payloadBytes = new Uint8Array(createHash('sha256').update(message, 'utf8').digest());
  const sigValid = ml_dsa65.verify(sigBytes, payloadBytes, pubkeyBytes);
  if (!sigValid) {
    return NextResponse.json(
      { ok: false, error: 'Invalid ML-DSA-65 signature for sign-in challenge.' },
      { status: 401, headers: CORS_HEADERS },
    );
  }

  // Optional on-chain owner() check when the smart account is already deployed on Testnet.
  let onChainOwnerVerified = false;
  if (FACTORY_CONTRACT_ID.startsWith('C') && RELAYER_SECRET_KEY) {
    try {
      const server = new rpc.Server(RPC_URL);
      const relayer = Keypair.fromSecret(RELAYER_SECRET_KEY);
      const src = await server.getAccount(relayer.publicKey());
      const contract = new Contract(address);
      const tx = new TransactionBuilder(new Account(relayer.publicKey(), src.sequenceNumber()), {
        fee: BASE_FEE,
        networkPassphrase: Networks.TESTNET,
      })
        .addOperation(contract.call('owner'))
        .setTimeout(30)
        .build();
      const sim = await server.simulateTransaction(tx);
      if (!rpc.Api.isSimulationError(sim) && sim.result?.retval) {
        const onChainOwner = scValToNative(sim.result.retval) as Uint8Array;
        onChainOwnerVerified =
          Buffer.from(onChainOwner).toString('hex') === Buffer.from(pubkeyBytes).toString('hex');
      }
    } catch {
      onChainOwnerVerified = false;
    }
  }

  return NextResponse.json(
    {
      ok: true,
      verified: true,
      address,
      domain,
      nonce,
      issuedAt,
      expiresAt,
      payloadHex: Buffer.from(payloadBytes).toString('hex'),
      algorithm: 'ML-DSA-65',
      onChainOwnerVerified,
      verifiedAt: new Date().toISOString(),
    },
    { headers: CORS_HEADERS },
  );
}
