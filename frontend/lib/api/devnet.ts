import { z } from 'zod';

export const marketId = 'h100-yes-no';
export const collateral = '9sq6N1qESRbFQNxtZQC6t8ivXFTtAXMMyTCQX57YnNaD';
export const marketAddress = '51K96JmBc93ia7nDG9taogRUxLW7Yi1YywXb7cXJ75Tj';
const program = 'GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y';
const pubkey = z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/);
const atoms = z.string().regex(/^(0|[1-9]\d*)$/);
const amount = z.object({ mint: pubkey, symbol: z.string(), decimals: z.literal(6), atoms });
const token = amount.extend({ mint: z.literal(collateral), symbol: z.literal('LOTNOX-TEST') });
const side = z.enum(['YES', 'NO']);
export const markets = z.array(z.object({ marketId: z.literal(marketId), address: z.literal(marketAddress),
  programId: z.literal(program), question: z.string(), state: z.enum(['open','awaiting_resolution','resolved','unavailable']),
  outcome: side.nullable(), collateralMint: z.literal(collateral), endTs: z.iso.datetime(),
  source: z.literal('venue'), dataKind: z.literal('synthetic'), testLiquidity: z.literal(true) })).length(1);
export const positions = z.array(z.object({ marketId: z.literal(marketId), wallet: pubkey,
  yesBalance: amount.nullable(), noBalance: amount.nullable(), claimable: token.nullable(), source: z.literal('venue') })).length(1);
export const capabilities = z.object({ prediction: z.object({ buy: z.boolean(), claim: z.boolean(), reason: z.string().nullable() }) });
export const registry = z.object({ programId: z.literal('7BGtr5vxt6qfEpaiJB4fPcZ6B3ZHjfPFLqX1FUYJ3Q5J'),
  status: z.string(), referencePrice: z.object({ price: z.object({ atoms, scale: z.literal(6) }).nullable(), stale: z.boolean(),
    source: z.string(), observedAt: z.iso.datetime().nullable() }) });
export const quoteSchema = z.object({ quoteId: z.string(), wallet: pubkey, marketId: z.literal(marketId), outcome: side,
  source: z.literal('venue'), totalDebit: token, estimatedOut: amount, minOut: amount, expiresAt: z.iso.datetime(), fee: token.nullable() });
export const intentSchema = z.object({ intentId: z.string(), wallet: pubkey, clientRequestId: z.string(), marketId: z.literal(marketId),
  action: z.enum(['prediction_buy','prediction_claim']), expiresAt: z.iso.datetime(),
  payload: z.object({ kind: z.literal('devnet'), transaction: z.object({ network: z.literal('devnet'),
    format: z.literal('legacy'), feePayer: pubkey, requiredSigners: z.array(pubkey).length(1), transactionBase64: z.base64().max(1644) }) }) });
export const receiptSchema = z.object({ intentId: z.string(), status: z.enum(['awaiting_signature','submitted','unknown','confirmed','expired','failed']),
  signature: z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{64,88}$/).nullable(), reconciliation: z.string(), chainConfirmation: z.string().nullable() });
export function units(raw: string) {
  const [whole, fraction = ''] = raw.trim().split('.');
  if (!/^\d{1,12}(\.\d{1,6})?$/.test(raw.trim())) throw Error('Enter a positive amount with up to six decimal places.');
  const n = BigInt(whole) * 1000000n + BigInt(fraction.padEnd(6,'0'));
  if (n === 0n) throw Error('Enter a positive amount.');
  return n.toString();
}
export function tokens(raw: string) {
  const digits = raw.padStart(7, '0');
  return (digits.slice(0,-6) + '.' + digits.slice(-6)).replace(/0+$/, '').replace(/\.$/, '');
}
export function bytes(text: string) {
  return Uint8Array.from(atob(text), char => char.charCodeAt(0));
}
let key: Promise<CryptoKey> | undefined;
export async function api<T>(path: string, schema: z.ZodType<T>, body?: unknown): Promise<T> {
  const origin = process.env.NEXT_PUBLIC_DEVNET_API;
  const pin = process.env.NEXT_PUBLIC_DEVNET_VERIFY_KEY;
  if (!origin || !pin) throw Error('Devnet API is not configured.');
  const url = new URL(path, origin);
  const nonce = crypto.randomUUID();
  url.searchParams.set('challenge', nonce);
  const res = await fetch(url, { method: body ? 'POST' : 'GET', body: body ? JSON.stringify(body) : undefined,
    headers: body ? { 'Content-Type': 'application/json' } : undefined, cache: 'no-store', credentials: 'omit',
    redirect: 'error', signal: AbortSignal.timeout(45000) });
  const payload = await res.text();
  const signature = res.headers.get('x-lotnox-signature');
  key ??= crypto.subtle.importKey('jwk', {kty:'OKP', crv:'Ed25519', x:pin}, 'Ed25519', false, ['verify']);
  if (!signature || !await crypto.subtle.verify('Ed25519', await key, bytes(signature), new TextEncoder().encode(nonce + '\n' + payload)))
    throw Error('Could not verify the response from the Devnet backend. Refresh to try again.');
  const envelope = z.object({ meta: z.object({mode:z.literal('devnet'), network:z.literal('devnet')}), data: z.unknown().optional(),
    error: z.object({message:z.string()}).optional() }).parse(JSON.parse(payload));
  if (!res.ok || envelope.error) throw Error(envelope.error?.message ?? 'Devnet request failed.');
  return schema.parse(envelope.data);
}
