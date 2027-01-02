import { randomBytes } from 'node:crypto';
import { NextResponse } from 'next/server';
import {
  Account,
  Address,
  Asset,
  BASE_FEE,
  Contract,
  Keypair,
  Networks,
  Operation,
  Transaction,
  TransactionBuilder,
  hash,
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
const TESTNET_USDC_ISSUER =
  process.env.NEXT_PUBLIC_USDC_ISSUER ||
  'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5';
const TESTNET_EURC_ISSUER =
  process.env.NEXT_PUBLIC_EURC_ISSUER ||
  'GB3Q6QDZYTHWT7E5PVS3W7FUT5GVAFC5KSZFFLPU25GO7VTC3NM2ZTVO';

const STROOPS_PER_UNIT = BigInt(10_000_000);
const DEFAULT_FUND_XLM = '10';
const MAX_FUND_STROOPS = BigInt(100_000_000); // hard 10 XLM cap per request
const MAX_RECIPIENT_BALANCE_XLM = 25; // on-chain cap (survives serverless cold starts)
const FUND_IP_WINDOW_MS = 60 * 60 * 1000; // 1 hour
const FUND_IP_MAX_REQUESTS = 3;
const FUND_ADDRESS_COOLDOWN_MS = 10 * 60 * 1000; // 10 minutes
const FUND_GLOBAL_WINDOW_MS = 60 * 60 * 1000; // 1 hour
const FUND_GLOBAL_MAX_REQUESTS = 20;

const fundIpHits = new Map<string, number[]>();
const fundAddressHits = new Map<string, number[]>();
let fundGlobalHits: number[] = [];

function getClientIp(req: Request): string {
  const forwarded = req.headers.get('x-forwarded-for');
  if (forwarded) return forwarded.split(',')[0].trim();
  return req.headers.get('x-real-ip')?.trim() || 'unknown';
}

function pruneHits(timestamps: number[], windowMs: number, now: number): number[] {
  return timestamps.filter((ts) => now - ts < windowMs);
}

function retryAfterSeconds(oldestTs: number, windowMs: number, now: number): number {
  return Math.max(1, Math.ceil((oldestTs + windowMs - now) / 1000));
}

type SupportedAsset = 'XLM' | 'USDC' | 'EURC';

interface DeployBody {
  action: 'deploy';
  publicKeyHex: string;
}

interface FundBody {
  action: 'fund';
  to: string;
  amount?: string;
}

interface PrepareBody {
  action: 'prepare';
  from: string;
  to: string;
  amount: string;
  asset?: SupportedAsset;
}

interface SubmitBody {
  action: 'submit';
  xdr?: string;
  signatureHex?: string;
  authIndex?: number;
  publicKeyHex?: string;
  payloadHex?: string;
}

type RelayBody = DeployBody | FundBody | PrepareBody | SubmitBody;

function hexToBuffer(hex: string): Buffer {
  const clean = hex.trim().replace(/^0x/i, '');
  if (clean.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(clean)) {
    throw new Error('Invalid hex payload.');
  }
  return Buffer.from(clean, 'hex');
}

function decimalToStroops(amount: string): bigint {
  const trimmed = amount.trim();
  if (!/^\d+(\.\d{1,7})?$/.test(trimmed)) {
    throw new Error(`Invalid amount "${amount}". Use a positive decimal with up to 7 decimals.`);
  }
  const [whole, frac = ''] = trimmed.split('.');
  const fracPadded = frac.padEnd(7, '0');
  const total = BigInt(whole) * STROOPS_PER_UNIT + BigInt(fracPadded);
  if (total <= BigInt(0)) {
    throw new Error('Amount must be greater than zero.');
  }
  return total;
}

function sacContractId(asset: SupportedAsset): string {
  if (asset === 'USDC') {
    return new Asset('USDC', TESTNET_USDC_ISSUER).contractId(Networks.TESTNET);
  }
  if (asset === 'EURC') {
    return new Asset('EURC', TESTNET_EURC_ISSUER).contractId(Networks.TESTNET);
  }
  return Asset.native().contractId(Networks.TESTNET);
}

function randomPositiveInt64(): xdr.Int64 {
  const buf = randomBytes(8);
  buf[0] &= 0x7f; // keep positive signed int64
  if (buf.every((b) => b === 0)) buf[7] = 1;
  return xdr.Int64.fromString(BigInt(`0x${buf.toString('hex')}`).toString());
}

function computeAuthPayload(
  entry: xdr.SorobanAuthorizationEntry,
  networkPassphrase: string,
): Buffer {
  const creds = entry.credentials().address();
  const preimage = xdr.HashIdPreimage.envelopeTypeSorobanAuthorization(
    new xdr.HashIdPreimageSorobanAuthorization({
      networkId: hash(Buffer.from(networkPassphrase)),
      nonce: creds.nonce(),
      signatureExpirationLedger: creds.signatureExpirationLedger(),
      invocation: entry.rootInvocation(),
    }),
  );
  return hash(preimage.toXDR());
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

async function waitForTx(server: rpc.Server, txHash: string, maxAttempts = 25) {
  for (let i = 0; i < maxAttempts; i++) {
    const res = await server.getTransaction(txHash);
    if (res.status !== rpc.Api.GetTransactionStatus.NOT_FOUND) {
      return res;
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error(`Timed out waiting for transaction ${txHash}`);
}

function stroopsToDecimal(stroops: bigint): string {
  const negative = stroops < BigInt(0);
  const abs = negative ? -stroops : stroops;
  const whole = abs / STROOPS_PER_UNIT;
  const frac = (abs % STROOPS_PER_UNIT).toString().padStart(7, '0').slice(0, 2);
  return `${negative ? '-' : ''}${whole.toString()}.${frac}`;
}

async function simulateSacBalance(
  server: rpc.Server,
  sourceKey: string,
  seq: string,
  sacId: string,
  address: string,
): Promise<string> {
  const sac = new Contract(sacId);
  const tx = new TransactionBuilder(new Account(sourceKey, seq), {
    fee: BASE_FEE,
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(sac.call('balance', new Address(address).toScVal()))
    .setTimeout(30)
    .build();
  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim) || !sim.result?.retval) {
    return '0.00';
  }
  return stroopsToDecimal(BigInt(scValToNative(sim.result.retval)));
}

interface ActivityEvent {
  id: string;
  txHash: string;
  ledger: number;
  createdAt: string;
  direction: 'Sent' | 'Received';
  asset: SupportedAsset;
  amount: string;
  counterparty: string;
  from: string;
  to: string;
  status: 'Confirmed';
  type: string;
  summary: string;
}

function parseTransferAmount(rawValue: unknown): string {
  if (typeof rawValue === 'bigint' || typeof rawValue === 'number') {
    return stroopsToDecimal(BigInt(rawValue));
  }
  if (rawValue && typeof rawValue === 'object' && 'amount' in rawValue) {
    const inner = (rawValue as { amount: unknown }).amount;
    if (typeof inner === 'bigint' || typeof inner === 'number') {
      return stroopsToDecimal(BigInt(inner));
    }
  }
  return '0.00';
}

async function fetchSacTransferEvents(
  server: rpc.Server,
  address: string,
  xlmSacId: string,
  usdcSacId: string,
  eurcSacId: string,
): Promise<ActivityEvent[]> {
  try {
    const latest = await server.getLatestLedger();
    const startLedger = Math.max(1, latest.sequence - 10_000);
    const transferTopic = xdr.ScVal.scvSymbol('transfer').toXDR('base64');
    const addrTopic = new Address(address).toScVal().toXDR('base64');

    const res = await server.getEvents({
      startLedger,
      limit: 50,
      filters: [
        {
          type: 'contract',
          contractIds: [xlmSacId, usdcSacId, eurcSacId],
          topics: [
            [transferTopic, addrTopic, '**'],
            [transferTopic, '*', addrTopic, '**'],
          ],
        },
      ],
    });

    const parsed: ActivityEvent[] = [];
    for (const ev of res.events ?? []) {
      const contractId = ev.contractId ? ev.contractId.toString() : '';
      const asset: SupportedAsset =
        contractId === usdcSacId ? 'USDC' : contractId === eurcSacId ? 'EURC' : 'XLM';
      const topics = ev.topic ?? [];
      if (topics.length < 3) continue;

      let fromAddr = '';
      let toAddr = '';
      try {
        fromAddr = String(scValToNative(topics[1]));
        toAddr = String(scValToNative(topics[2]));
      } catch {
        continue;
      }

      const direction: 'Sent' | 'Received' = fromAddr === address ? 'Sent' : 'Received';
      const counterparty = direction === 'Sent' ? toAddr : fromAddr;
      let amount = '0.00';
      try {
        amount = parseTransferAmount(scValToNative(ev.value));
      } catch {
        amount = '0.00';
      }

      const shortPeer =
        counterparty.length > 14
          ? `${counterparty.slice(0, 6)}…${counterparty.slice(-4)}`
          : counterparty;

      parsed.push({
        id: ev.id,
        txHash: ev.txHash,
        ledger: ev.ledger,
        createdAt: ev.ledgerClosedAt,
        direction,
        asset,
        amount,
        counterparty,
        from: fromAddr,
        to: toAddr,
        status: 'Confirmed',
        type: `${direction} ${amount} ${asset}`,
        summary: `${direction === 'Sent' ? 'To' : 'From'} ${shortPeer} · ledger ${ev.ledger}`,
      });
    }

    parsed.sort((a, b) => b.ledger - a.ledger);
    return parsed.slice(0, 20);
  } catch {
    return [];
  }
}

export async function GET(req: Request) {
  const missing = getMissingConfig();
  const { searchParams } = new URL(req.url);
  const address = searchParams.get('address')?.trim();

  if (address && address.startsWith('C') && missing.length === 0 && RELAYER_SECRET_KEY) {
    try {
      const server = new rpc.Server(RPC_URL);
      const relayer = Keypair.fromSecret(RELAYER_SECRET_KEY);
      const xlmSacId = sacContractId('XLM');
      const usdcSacId = sacContractId('USDC');
      const eurcSacId = sacContractId('EURC');
      let deployed = false;
      try {
        await server.getContractData(address, xdr.ScVal.scvLedgerKeyContractInstance());
        deployed = true;
      } catch {
        deployed = false;
      }

      let xlm = '0.00';
      let usdc = '0.00';
      let eurc = '0.00';
      let events: ActivityEvent[] = [];
      if (deployed) {
        const src = await server.getAccount(relayer.publicKey());
        const seq = src.sequenceNumber();
        [xlm, usdc, eurc, events] = await Promise.all([
          simulateSacBalance(server, relayer.publicKey(), seq, xlmSacId, address),
          simulateSacBalance(server, relayer.publicKey(), seq, usdcSacId, address),
          simulateSacBalance(server, relayer.publicKey(), seq, eurcSacId, address),
          fetchSacTransferEvents(server, address, xlmSacId, usdcSacId, eurcSacId),
        ]);
      }

      return NextResponse.json({
        ok: true,
        address,
        deployed,
        xlm,
        usdc,
        eurc,
        events,
        xlmSacId,
        usdcSacId,
        eurcSacId,
      });
    } catch (err) {
      return NextResponse.json(
        { ok: false, error: err instanceof Error ? err.message : 'Balance query failed.' },
        { status: 500 },
      );
    }
  }

  return NextResponse.json({
    ok: true,
    configured: missing.length === 0,
    network: 'testnet',
    rpcUrl: RPC_URL,
    factoryConfigured: Boolean(FACTORY_CONTRACT_ID && FACTORY_CONTRACT_ID.startsWith('C')),
    factoryContractId: FACTORY_CONTRACT_ID || null,
    xlmSacId: sacContractId('XLM'),
    usdcSacId: sacContractId('USDC'),
    eurcSacId: sacContractId('EURC'),
    relayerMode: OZ_RELAYER_URL
      ? 'openzeppelin-relayer'
      : RELAYER_SECRET_KEY
        ? 'local-testnet-key'
        : 'unconfigured',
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

  // Optional OpenZeppelin Relayer pass-through for pre-signed XDR.
  if (body.action === 'submit' && OZ_RELAYER_URL && body.xdr && !body.signatureHex) {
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
          {
            ok: false,
            error: 'Factory deploy transaction failed on submission.',
            detail: sendRes.errorResult?.toXDR('base64'),
          },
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

  if (body.action === 'fund') {
    try {
      const toAddress = body.to?.trim();
      if (!toAddress || !toAddress.startsWith('C')) {
        return NextResponse.json(
          { ok: false, error: 'Fund recipient must be a valid C... smart account address.' },
          { status: 400 },
        );
      }

      const amountStroops = decimalToStroops(body.amount ?? DEFAULT_FUND_XLM);
      if (amountStroops > MAX_FUND_STROOPS) {
        return NextResponse.json(
          { ok: false, error: 'Maximum funding request is 10 Testnet XLM.' },
          { status: 400 },
        );
      }

      // Best-effort sliding-window rate limits (per IP, per recipient, and global).
      const now = Date.now();
      const clientIp = getClientIp(req);

      fundGlobalHits = pruneHits(fundGlobalHits, FUND_GLOBAL_WINDOW_MS, now);
      if (fundGlobalHits.length >= FUND_GLOBAL_MAX_REQUESTS) {
        const retryAfter = retryAfterSeconds(fundGlobalHits[0], FUND_GLOBAL_WINDOW_MS, now);
        return NextResponse.json(
          { ok: false, error: 'Testnet faucet hourly limit reached. Please try again later.' },
          { status: 429, headers: { 'Retry-After': String(retryAfter) } },
        );
      }

      const ipHits = pruneHits(fundIpHits.get(clientIp) ?? [], FUND_IP_WINDOW_MS, now);
      if (ipHits.length >= FUND_IP_MAX_REQUESTS) {
        const retryAfter = retryAfterSeconds(ipHits[0], FUND_IP_WINDOW_MS, now);
        return NextResponse.json(
          { ok: false, error: 'Too many funding requests from this IP. Try again in an hour.' },
          { status: 429, headers: { 'Retry-After': String(retryAfter) } },
        );
      }

      const addrHits = pruneHits(fundAddressHits.get(toAddress) ?? [], FUND_ADDRESS_COOLDOWN_MS, now);
      if (addrHits.length >= 1) {
        const retryAfter = retryAfterSeconds(addrHits[0], FUND_ADDRESS_COOLDOWN_MS, now);
        return NextResponse.json(
          { ok: false, error: 'This address was recently funded. Wait 10 minutes before requesting again.' },
          { status: 429, headers: { 'Retry-After': String(retryAfter) } },
        );
      }

      const xlmSacId = sacContractId('XLM');
      const xlmSac = new Contract(xlmSacId);
      const sourceAccount = await server.getAccount(relayer.publicKey());

      // On-chain balance cap (holds even across serverless cold starts).
      const currentXlm = await simulateSacBalance(
        server,
        relayer.publicKey(),
        sourceAccount.sequenceNumber(),
        xlmSacId,
        toAddress,
      );
      if (Number.parseFloat(currentXlm) >= MAX_RECIPIENT_BALANCE_XLM) {
        return NextResponse.json(
          {
            ok: false,
            error: `This testnet account already has ${currentXlm} XLM (cap is ${MAX_RECIPIENT_BALANCE_XLM} XLM).`,
          },
          { status: 429 },
        );
      }

      // Record hit before sending to prevent concurrent bursts bypassing caps.
      fundGlobalHits.push(now);
      fundIpHits.set(clientIp, [...ipHits, now]);
      fundAddressHits.set(toAddress, [...addrHits, now]);

      const tx = new TransactionBuilder(sourceAccount, {
        fee: BASE_FEE,
        networkPassphrase: Networks.TESTNET,
      })
        .addOperation(
          xlmSac.call(
            'transfer',
            new Address(relayer.publicKey()).toScVal(),
            new Address(toAddress).toScVal(),
            nativeToScVal(amountStroops, { type: 'i128' }),
          ),
        )
        .setTimeout(60)
        .build();

      const prepared = await server.prepareTransaction(tx);
      prepared.sign(relayer);
      const sendRes = await server.sendTransaction(prepared);

      if (sendRes.status === 'ERROR') {
        return NextResponse.json(
          {
            ok: false,
            error: 'Testnet XLM funding transaction failed.',
            detail: sendRes.errorResult?.toXDR('base64'),
          },
          { status: 500 },
        );
      }

      const finalRes = await waitForTx(server, sendRes.hash);
      if (finalRes.status !== rpc.Api.GetTransactionStatus.SUCCESS) {
        return NextResponse.json(
          { ok: false, error: `Funding transaction ended with status ${finalRes.status}.`, txHash: sendRes.hash },
          { status: 500 },
        );
      }

      return NextResponse.json({
        ok: true,
        asset: 'XLM',
        amount: body.amount ?? DEFAULT_FUND_XLM,
        to: toAddress,
        txHash: sendRes.hash,
        ledger: finalRes.ledger,
        explorerUrl: `https://stellar.expert/explorer/testnet/tx/${sendRes.hash}`,
      });
    } catch (err) {
      return NextResponse.json(
        { ok: false, error: err instanceof Error ? err.message : 'Failed to fund Testnet XLM.' },
        { status: 500 },
      );
    }
  }

  if (body.action === 'prepare') {
    try {
      const from = body.from?.trim();
      const to = body.to?.trim();
      const asset: SupportedAsset =
        body.asset === 'USDC' ? 'USDC' : body.asset === 'EURC' ? 'EURC' : 'XLM';

      if (!from || !from.startsWith('C')) {
        return NextResponse.json(
          { ok: false, error: '`from` must be a deployed noklet C... smart account address.' },
          { status: 400 },
        );
      }
      if (!to || (!to.startsWith('G') && !to.startsWith('C'))) {
        return NextResponse.json(
          { ok: false, error: '`to` must be a valid Stellar G... or C... address.' },
          { status: 400 },
        );
      }

      const amountStroops = decimalToStroops(body.amount);
      const sac = new Contract(sacContractId(asset));
      const sourceAccount = await server.getAccount(relayer.publicKey());
      const initialSeq = sourceAccount.sequenceNumber();

      const baseTx = new TransactionBuilder(new Account(relayer.publicKey(), initialSeq), {
        fee: BASE_FEE,
        networkPassphrase: Networks.TESTNET,
      })
        .addOperation(
          sac.call(
            'transfer',
            new Address(from).toScVal(),
            new Address(to).toScVal(),
            nativeToScVal(amountStroops, { type: 'i128' }),
          ),
        )
        .setTimeout(300)
        .build();

      const sim = await server.simulateTransaction(baseTx);
      if (rpc.Api.isSimulationError(sim)) {
        return NextResponse.json(
          { ok: false, error: `Simulation failed: ${sim.error}` },
          { status: 400 },
        );
      }

      const simAuth = sim.result?.auth ?? [];
      if (simAuth.length === 0) {
        return NextResponse.json(
          { ok: false, error: 'Simulation did not produce a Soroban authorization entry.' },
          { status: 500 },
        );
      }

      const fromStr = Address.fromString(from).toString();
      const authIndex = simAuth.findIndex((entry) => {
        if (entry.credentials().switch().name !== 'sorobanCredentialsAddress') return false;
        return Address.fromScAddress(entry.credentials().address().address()).toString() === fromStr;
      });

      if (authIndex < 0) {
        return NextResponse.json(
          { ok: false, error: `No authorization entry found for smart account ${from}.` },
          { status: 500 },
        );
      }

      const expirationLedger = sim.latestLedger + 100;
      const nonce = randomPositiveInt64();

      // Clone and populate nonce + expiration on the target address credential.
      const updatedAuth = simAuth.map((entry, idx) => {
        const clone = xdr.SorobanAuthorizationEntry.fromXDR(entry.toXDR());
        if (idx === authIndex) {
          const creds = clone.credentials().address();
          creds.nonce(nonce);
          creds.signatureExpirationLedger(expirationLedger);
          creds.signature(xdr.ScVal.scvVoid());
        }
        return clone;
      });

      const payloadBuf = computeAuthPayload(updatedAuth[authIndex], Networks.TESTNET);

      // Build a fresh unsigned tx carrying the InvokeHostFunctionOp with our updated auth array.
      const txEnv = baseTx.toEnvelope().v1().tx();
      const invokeOp = txEnv.operations()[0].body().invokeHostFunctionOp();
      const rebuiltTx = new TransactionBuilder(new Account(relayer.publicKey(), initialSeq), {
        fee: BASE_FEE,
        networkPassphrase: Networks.TESTNET,
      })
        .addOperation(
          Operation.invokeHostFunction({
            func: invokeOp.hostFunction(),
            auth: updatedAuth,
          }),
        )
        .setTimeout(300)
        .build();

      return NextResponse.json({
        ok: true,
        preparedXdr: rebuiltTx.toXDR(),
        payloadHex: payloadBuf.toString('hex'),
        nonce: nonce.toString(),
        expirationLedger,
        authIndex,
        asset,
        amount: body.amount,
        from,
        to,
      });
    } catch (err) {
      return NextResponse.json(
        { ok: false, error: err instanceof Error ? err.message : 'Failed to prepare transfer.' },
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
      const parsed = TransactionBuilder.fromXDR(body.xdr, Networks.TESTNET) as Transaction;

      let txToSimulate: Transaction = parsed;

      if (body.signatureHex) {
        const sigBuf = hexToBuffer(body.signatureHex);
        if (sigBuf.length !== 3309) {
          return NextResponse.json(
            { ok: false, error: `Expected 3,309-byte ML-DSA-65 signature, got ${sigBuf.length} bytes.` },
            { status: 400 },
          );
        }

        const envelope = parsed.toEnvelope();
        const invokeOp = envelope.v1().tx().operations()[0].body().invokeHostFunctionOp();
        const authList = invokeOp.auth() ?? [];
        const targetIdx = body.authIndex ?? 0;
        const target = authList[targetIdx];
        if (!target || target.credentials().switch().name !== 'sorobanCredentialsAddress') {
          return NextResponse.json(
            { ok: false, error: 'Target Soroban address authorization entry not found in XDR.' },
            { status: 400 },
          );
        }

        target.credentials().address().signature(xdr.ScVal.scvBytes(sigBuf));
        txToSimulate = TransactionBuilder.fromXDR(
          envelope.toXDR('base64'),
          Networks.TESTNET,
        ) as Transaction;
      }

      // Re-simulate with the real 3,309-byte ML-DSA-65 signature attached so Soroban Core
      // runs `__check_auth` -> `ml_dsa_65_verify` and computes exact fees & footprint.
      const sim = await server.simulateTransaction(txToSimulate);
      if (rpc.Api.isSimulationError(sim)) {
        return NextResponse.json(
          {
            ok: false,
            code: 'AUTH_SIMULATION_FAILED',
            error: `On-chain verification failed during simulation: ${sim.error}`,
          },
          { status: 400 },
        );
      }

      const assembled = rpc.assembleTransaction(txToSimulate, sim).build();
      assembled.sign(relayer);

      const sendRes = await server.sendTransaction(assembled);
      if (sendRes.status === 'ERROR') {
        return NextResponse.json(
          {
            ok: false,
            error: 'Relayer submission failed.',
            detail: sendRes.errorResult?.toXDR('base64'),
          },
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
