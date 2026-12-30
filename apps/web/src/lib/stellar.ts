import { Address, Contract, StrKey, hash, xdr, rpc, nativeToScVal, scValToNative, TransactionBuilder, Networks, BASE_FEE } from '@stellar/stellar-sdk';
import { bytesToHex, hexToBytes } from './passkey-prf';

export const TESTNET_RPC_URL =
  process.env.NEXT_PUBLIC_STELLAR_RPC_URL || 'https://soroban-testnet.stellar.org';
export const TESTNET_HORIZON_URL =
  process.env.NEXT_PUBLIC_HORIZON_URL || 'https://horizon-testnet.stellar.org';
export const FACTORY_CONTRACT_ID = process.env.NEXT_PUBLIC_FACTORY_CONTRACT_ID || '';
export const TESTNET_USDC_ISSUER =
  process.env.NEXT_PUBLIC_USDC_ISSUER ||
  'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5';

export function explorerTxUrl(txHash: string): string {
  return `https://stellar.expert/explorer/testnet/tx/${encodeURIComponent(txHash)}`;
}

export function explorerContractUrl(contractId: string): string {
  return `https://stellar.expert/explorer/testnet/contract/${encodeURIComponent(contractId)}`;
}

export function isFactoryConfigured(): boolean {
  return FACTORY_CONTRACT_ID.startsWith('C') && FACTORY_CONTRACT_ID.length === 56;
}

/**
 * Computes the deterministic `C...` smart account address for an ML-DSA-65 public key.
 * Mirrors `noklet-factory`: `salt = sha256(public_key)`.
 *
 * When `NEXT_PUBLIC_FACTORY_CONTRACT_ID` is not set yet, computes a deterministic preview
 * contract ID from `sha256(public_key)` so the UI & PRF flow can be tested immediately.
 */
export function deriveDeterministicAddress(publicKeyBytes: Uint8Array): {
  address: string;
  saltHex: string;
  isPreview: boolean;
} {
  const pubkeyHash = hash(Buffer.from(publicKeyBytes));
  const saltHex = bytesToHex(pubkeyHash);

  if (!isFactoryConfigured()) {
    return {
      address: StrKey.encodeContract(pubkeyHash),
      saltHex,
      isPreview: true,
    };
  }

  // Exact Stellar Soroban ContractIdPreimageFromAddress derivation matching deploy_v2.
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
  const contractId = hash(preimage.toXDR());
  return {
    address: StrKey.encodeContract(contractId),
    saltHex,
    isPreview: false,
  };
}

export interface WalletBalances {
  xlm: string;
  usdc: string;
  deployed: boolean;
  source: 'sac-rpc' | 'rpc-only' | 'unconfigured';
}

export interface WalletActivityItem {
  id: string;
  txHash: string;
  createdAt: string;
  type: string;
  summary: string;
}

/**
 * Fetches live Testnet XLM & USDC balances for a `C...` smart account via our
 * server-side Soroban SAC `balance(Address)` simulation endpoint.
 */
export async function fetchWalletBalances(address: string): Promise<WalletBalances> {
  if (!isFactoryConfigured()) {
    return {
      xlm: '0.00',
      usdc: '0.00',
      deployed: false,
      source: 'unconfigured',
    };
  }

  try {
    const res = await fetch(`/api/relay?address=${encodeURIComponent(address)}`, {
      cache: 'no-store',
    });
    if (res.ok) {
      const data = await res.json();
      if (data?.ok && typeof data.xlm === 'string') {
        return {
          xlm: data.xlm,
          usdc: data.usdc ?? '0.00',
          deployed: Boolean(data.deployed),
          source: 'sac-rpc',
        };
      }
    }
  } catch {
    // Fall through to direct contract existence check.
  }

  let deployed = false;
  try {
    const server = new rpc.Server(TESTNET_RPC_URL);
    await server.getContractData(address, xdr.ScVal.scvLedgerKeyContractInstance());
    deployed = true;
  } catch {
    deployed = false;
  }

  return {
    xlm: '0.00',
    usdc: '0.00',
    deployed,
    source: 'rpc-only',
  };
}

/**
 * Fetches recent Testnet transactions for a given address (or factory when previewing).
 */
export async function fetchRecentActivity(address: string): Promise<WalletActivityItem[]> {
  if (!address || !isFactoryConfigured()) return [];

  try {
    const res = await fetch(
      `${TESTNET_HORIZON_URL}/accounts/${encodeURIComponent(address)}/transactions?order=desc&limit=8`,
      { cache: 'no-store' },
    );
    if (!res.ok) return [];
    const data = await res.json();
    const records: Array<{ id: string; hash: string; created_at: string; operation_count: number; successful: boolean }> =
      data._embedded?.records ?? [];
    return records.map((tx) => ({
      id: tx.id,
      txHash: tx.hash,
      createdAt: tx.created_at,
      type: tx.successful ? 'Confirmed' : 'Failed',
      summary: `${tx.operation_count} operation${tx.operation_count === 1 ? '' : 's'}`,
    }));
  } catch {
    return [];
  }
}

/**
 * Builds the 32-byte deterministic authorization payload hash for a demo sign action
 * when no external unsigned Soroban XDR was supplied by the calling app.
 */
export function buildDemoAuthPayload(params: {
  origin: string;
  title: string;
  amount?: string;
  asset?: string;
  recipient?: string;
  nonce?: string;
}): Uint8Array {
  const canonical = JSON.stringify({
    v: 1,
    network: Networks.TESTNET,
    origin: params.origin,
    title: params.title,
    amount: params.amount ?? '',
    asset: params.asset ?? '',
    recipient: params.recipient ?? '',
    nonce: params.nonce ?? new Date().toISOString().slice(0, 16),
  });
  return new Uint8Array(hash(Buffer.from(canonical, 'utf8')));
}

export function normalizePayloadHex(payloadHex?: string | null): Uint8Array | null {
  if (!payloadHex) return null;
  const bytes = hexToBytes(payloadHex);
  return bytes.byteLength === 32 ? bytes : null;
}

export { Contract, nativeToScVal, scValToNative, TransactionBuilder, Networks, BASE_FEE };
