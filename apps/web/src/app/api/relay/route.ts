import { NextResponse } from 'next/server';
import {
  BASE_FEE,
  Contract,
  Keypair,
  Networks,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
} from '@stellar/stellar-sdk';

const RPC_URL = process.env.NEXT_PUBLIC_STELLAR_RPC_URL || 'https://soroban-testnet.stellar.org';
const FACTORY_CONTRACT_ID = process.env.NEXT_PUBLIC_FACTORY_CONTRACT_ID || '';
const RELAYER_SECRET_KEY = process.env.RELAYER_SECRET_KEY || '';
const OZ_RELAYER_URL = process.env.OZ_RELAYER_URL || '';
const OZ_RELAYER_API_KEY = process.env.OZ_RELAYER_API_KEY || '';

interface DeployBody {
  action: 'deploy';
  publicKeyHex: string;
}

interface SubmitBody {
  action: 'submit';
  xdr?: string;
  publicKeyHex?: string;
  signatureHex?: string;
  payloadHex?: string;
}

type RelayBody = DeployBody | SubmitBody;

function hexToBuffer(hex: string): Buffer {
  const clean = hex.trim().replace(/^0x/i, '');
  if (clean.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(clean)) {
    throw new Error('Invalid hex payload.');
  }
  return Buffer.from(clean, 'hex');
}

function getMissingConfig(): string[] {
  const missing: string[] = [];
  if (!FACTORY_CONTRACT_ID || !FACTORY_CONTRACT_ID.startsWith('C')) {
    missing.push('NEXT_PUBLIC_FACTORY_CONTRACT_ID');
  }
  if (!RELAYER_SECRET_KEY && !OZ_RELAYER_URL) {
    missing.push('RELAYER_SECRET_KEY (or OZ_RELAYER_URL)');
  }
  return missing;
}

async function waitForTx(server: rpc.Server, hash: string, maxAttempts = 20) {
  for (let i = 0; i < maxAttempts; i++) {
    const res = await server.getTransaction(hash);
    if (res.status !== rpc.Api.GetTransactionStatus.NOT_FOUND) {
      return res;
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error(`Timed out waiting for transaction ${hash}`);
}

export async function GET() {
  const missing = getMissingConfig();
  return NextResponse.json({
    ok: true,
    configured: missing.length === 0,
    network: 'testnet',
    rpcUrl: RPC_URL,
    factoryConfigured: Boolean(FACTORY_CONTRACT_ID && FACTORY_CONTRACT_ID.startsWith('C')),
    relayerMode: OZ_RELAYER_URL ? 'openzeppelin-relayer' : RELAYER_SECRET_KEY ? 'local-testnet-key' : 'unconfigured',
    missing,
  });
}

export async function POST(req: Request) {
  let body: RelayBody;
  try {
    body = (await req.json()) as RelayBody;
  } catch {
    return NextResponse.json({ ok: false, error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const missing = getMissingConfig();
  if (missing.length > 0) {
    return NextResponse.json(
      {
        ok: false,
        configured: false,
        code: 'RELAYER_NOT_CONFIGURED',
        error: `Testnet relayer is not configured yet. Missing env vars: ${missing.join(', ')}. Deploy contracts via contracts/scripts/deploy-testnet.* and populate apps/web/.env.local.`,
      },
      { status: 503 },
    );
  }

  // Optional OpenZeppelin Relayer pass-through for submitted signed XDR.
  if (body.action === 'submit' && OZ_RELAYER_URL && body.xdr) {
    try {
      const ozRes = await fetch(OZ_RELAYER_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(OZ_RELAYER_API_KEY ? { Authorization: `Bearer ${OZ_RELAYER_API_KEY}` } : {}),
        },
        body: JSON.stringify({ xdr: body.xdr }),
      });
      const ozJson = await ozRes.json();
      if (!ozRes.ok) {
        return NextResponse.json(
          { ok: false, error: ozJson?.error || 'OpenZeppelin relayer rejected transaction.' },
          { status: ozRes.status },
        );
      }
      return NextResponse.json({ ok: true, ...ozJson });
    } catch (err) {
      return NextResponse.json(
        { ok: false, error: err instanceof Error ? err.message : 'OpenZeppelin relayer error.' },
        { status: 502 },
      );
    }
  }

  const server = new rpc.Server(RPC_URL);
  const relayer = Keypair.fromSecret(RELAYER_SECRET_KEY);

  if (body.action === 'deploy') {
    try {
      const pubkey = hexToBuffer(body.publicKeyHex);
      if (pubkey.length !== 1952) {
        return NextResponse.json(
          { ok: false, error: `Expected 1,952-byte ML-DSA-65 public key, got ${pubkey.length} bytes.` },
          { status: 400 },
        );
      }

      const sourceAccount = await server.getAccount(relayer.publicKey());
      const factory = new Contract(FACTORY_CONTRACT_ID);
      const tx = new TransactionBuilder(sourceAccount, {
        fee: BASE_FEE,
        networkPassphrase: Networks.TESTNET,
      })
        .addOperation(factory.call('deploy_account', nativeToScVal(pubkey, { type: 'bytes' })))
        .setTimeout(60)
        .build();

      const prepared = await server.prepareTransaction(tx);
      prepared.sign(relayer);
      const sendRes = await server.sendTransaction(prepared);

      if (sendRes.status === 'ERROR') {
        return NextResponse.json(
          { ok: false, error: 'Factory deploy transaction failed on submission.', detail: sendRes.errorResult?.toXDR('base64') },
          { status: 500 },
        );
      }

      const finalRes = await waitForTx(server, sendRes.hash);
      if (finalRes.status !== rpc.Api.GetTransactionStatus.SUCCESS) {
        return NextResponse.json(
          { ok: false, error: `Deploy transaction ended with status ${finalRes.status}.`, txHash: sendRes.hash },
          { status: 500 },
        );
      }

      const address = finalRes.returnValue ? String(scValToNative(finalRes.returnValue)) : null;
      return NextResponse.json({
        ok: true,
        deployed: true,
        address,
        txHash: sendRes.hash,
        ledger: finalRes.ledger,
        explorerUrl: `https://stellar.expert/explorer/testnet/tx/${sendRes.hash}`,
      });
    } catch (err) {
      return NextResponse.json(
        { ok: false, error: err instanceof Error ? err.message : 'Failed to deploy smart account.' },
        { status: 500 },
      );
    }
  }

  if (body.action === 'submit') {
    if (!body.xdr) {
      return NextResponse.json(
        {
          ok: false,
          code: 'NO_XDR_SUPPLIED',
          error:
            'No unsigned Soroban transaction XDR was provided for relay submission. Authorization payload was signed locally with ML-DSA-65.',
        },
        { status: 400 },
      );
    }

    try {
      const parsed = TransactionBuilder.fromXDR(body.xdr, Networks.TESTNET);
      const prepared = await server.prepareTransaction(parsed);
      const sponsored = TransactionBuilder.buildFeeBumpTransaction(
        relayer,
        '100000',
        prepared as unknown as Parameters<typeof TransactionBuilder.buildFeeBumpTransaction>[2],
        Networks.TESTNET,
      );
      sponsored.sign(relayer);

      const sendRes = await server.sendTransaction(sponsored);
      if (sendRes.status === 'ERROR') {
        return NextResponse.json(
          { ok: false, error: 'Relayer submission failed.', detail: sendRes.errorResult?.toXDR('base64') },
          { status: 500 },
        );
      }

      const finalRes = await waitForTx(server, sendRes.hash);
      return NextResponse.json({
        ok: finalRes.status === rpc.Api.GetTransactionStatus.SUCCESS,
        status: finalRes.status,
        txHash: sendRes.hash,
        ledger: finalRes.ledger,
        explorerUrl: `https://stellar.expert/explorer/testnet/tx/${sendRes.hash}`,
      });
    } catch (err) {
      return NextResponse.json(
        { ok: false, error: err instanceof Error ? err.message : 'Failed to relay transaction.' },
        { status: 500 },
      );
    }
  }

  return NextResponse.json({ ok: false, error: 'Unsupported action.' }, { status: 400 });
}
