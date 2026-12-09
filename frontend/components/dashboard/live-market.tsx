'use client';
import { useEffect, useRef, useState } from 'react';
import type { WalletAccount } from '@wallet-standard/base';
import { z } from 'zod';
import { api, bytes, capabilities, collateral, intentSchema, marketAddress, marketId, markets, positions, quoteSchema, receiptSchema, registry, tokens, units } from '../../lib/api/devnet';
import { useDashboardWallet } from './phantom-context';

function useRead<T>(load: () => Promise<T>, version: number) {
  const [state, set] = useState<{ value?: T; error?: string }>({});
  useEffect(() => {
    let current = true;
    set({});
    load().then(value => { if (current) set({ value }); }, e => { if (current) set({ error: message(e) }); });
    return () => { current = false; };
    // Loaders are bound to a component keyed by account and market.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version]);
  return state;
}
function message(e: unknown) { return e instanceof Error ? e.message : 'Devnet request failed.'; }
function explorer(kind: 'address'|'tx', value: string) { return 'https://explorer.solana.com/' + kind + '/' + value + '?cluster=devnet'; }
function Fresh({ refresh }: { refresh: () => void }) {
  return <button type="button" className="button dashboard-secondary" onClick={refresh}>Refresh</button>;
}
export function RegistryPanel() {
  const [version, setVersion] = useState(0);
  const read = useRead(() => api('/v1/perp/registry', registry), version);
  const info = read.value;
  return <section className="dashboard-panel live-market" id="positions" tabIndex={-1}>
    <header className="dashboard-panel-heading"><h2>H100 registry</h2><Fresh refresh={() => setVersion(v => v+1)} /></header>
    {info ? <><dl className="dashboard-order-details">
      <div><dt>Registry status</dt><dd>{info.status}</dd></div>
      <div><dt>Test reference price</dt><dd>{info.referencePrice.price ? '$' + tokens(info.referencePrice.price.atoms) + ' / GPU-hour' : 'No observation'}</dd></div>
      <div><dt>Last update</dt><dd>{info.referencePrice.observedAt ? new Date(info.referencePrice.observedAt).toLocaleString() : 'No observation'}{info.referencePrice.stale ? ' (stale)' : ''}</dd></div>
    </dl><a href={explorer('address', info.programId)}>View registry on Solana Explorer</a></> : <p role="status">{read.error || 'Reading Devnet registry…'}</p>}
    <h3>Perpetual orders and positions</h3><p>Long, short, close, deposit and withdraw require a verified Percolator H100 trading venue.</p>
  </section>;
}
type Prepared = z.infer<typeof intentSchema>;
type Quote = z.infer<typeof quoteSchema>;
type Receipt = z.infer<typeof receiptSchema>;
type SignFeature = { signTransaction: (input: { account: WalletAccount; chain: 'solana:devnet'; transaction: Uint8Array }) => Promise<readonly { signedTransaction: Uint8Array }[]> };
type Review = { intent: Prepared; quote?: Quote; payout?: string };
const recorded = z.object({ id:z.string().uuid(), expiry:z.iso.datetime(), signed:z.base64().max(1644) });
type Recorded = z.infer<typeof recorded>;

export function LivePrediction() {
  const { account } = useDashboardWallet();
  return <PredictionPanel key={account?.address ?? 'guest'} address={account?.address} />;
}
function PredictionPanel({ address }: { address?: string }) {
  const { wallet, account } = useDashboardWallet();
  const [version, setVersion] = useState(0);
  const refresh = () => setVersion(v => v + 1);
  const market = useRead(() => api('/v1/prediction/markets', markets).then(x => x[0]), version);
  const caps = useRead(() => api('/v1/capabilities', capabilities).then(x => x.prediction), version);
  const position = useRead(async () => {
    if (!address) return null;
    const [p] = await api('/v1/prediction/positions/' + address, positions);
    if (p.wallet !== address) throw Error('Wallet position mismatch.');
    return p;
  }, version);
  const balance = useRead(async () => {
    if (!address) return null;
    const value = await api('/dashboard/funding/' + address, z.object({wallet:z.literal(address), mint:z.literal(collateral),
      availableAtoms:z.string().regex(/^[0-9]+$/), lamports:z.string().regex(/^[0-9]+$/)}));
    return value;
  }, version);
  const [side, setSide] = useState<'YES'|'NO'>('YES');
  const [budget, setBudget] = useState('0.1');
  const [review, setReview] = useState<Review>();
  const [pending, setPending] = useState<Recorded>();
  const [loaded, setLoaded] = useState(false);
  const [receipt, setReceipt] = useState<Receipt>();
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [expired, setExpired] = useState(false);
  const lock = useRef(false), mounted = useRef(true);
  const storage = 'lotnox:devnet:' + marketAddress + ':' + address;
  useEffect(() => {
    mounted.current = true;
    try {
      const old = address && localStorage.getItem(storage);
      if (old) setPending(recorded.parse(JSON.parse(old)));
      setLoaded(true);
    } catch { setError('Cannot access the transaction journal in this browser.'); }
    return () => { mounted.current = false; };
  }, [storage, address]);
  useEffect(() => {
    if (!review) return;
    setExpired(false);
    const timer = setTimeout(() => setExpired(true), Math.max(0, Date.parse(review.intent.expiresAt) - Date.now()));
    return () => clearTimeout(timer);
  }, [review]);
  useEffect(() => {
    if (!pending) return;
    let active = true, timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const obs = await api('/v1/transaction-intents/' + pending!.id, receiptSchema);
        if (!active) return;
        if (obs.intentId !== pending!.id) throw Error('Intent mismatch.');
        setReceipt(obs);
        if (['confirmed','failed','expired'].includes(obs.status)) {
          const saved = localStorage.getItem(storage);
          if (saved && recorded.parse(JSON.parse(saved)).id === pending!.id) localStorage.removeItem(storage);
          setPending(undefined); setVersion(v => v+1); return;
        }
      } catch (e) { if (active) setError(message(e)); }
      if (active) timer = setTimeout(poll, 5000);
    }
    void poll();
    return () => { active = false; clearTimeout(timer); };
  }, [pending, storage]);

  const marketOpen = market.value?.state === 'open' && Date.parse(market.value.endTs) > Date.now();
  const canBuy = marketOpen && caps.value?.buy;
  const payout = position.value?.claimable?.atoms;
  const canClaim = caps.value?.claim && payout && BigInt(payout)>0n;
  const feature = wallet?.features['solana:signTransaction'] as SignFeature | undefined;
  const enabled = loaded && address && account?.supportsDevnet && feature && !pending && !busy;
  async function action(label: string, task: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true; setBusy(label); setError('');
    try { await task(); } catch (e) { if (mounted.current) setError(message(e)); }
    finally { lock.current = false; if (mounted.current) setBusy(''); }
  }
  async function prepare(claim: boolean) {
    if (!enabled || (claim ? !canClaim : !canBuy)) return;
    await action('Preparing transaction…', async () => {
      setReview(undefined); setReceipt(undefined);
      if (localStorage.getItem(storage)) throw Error('A previous transaction is pending. Refresh the page to check it.');
      const clientRequestId = crypto.randomUUID();
      let quote: Quote | undefined;
      if (!claim) {
        const atoms = units(budget);
        if (balance.value && (BigInt(balance.value.availableAtoms)<BigInt(atoms) || BigInt(balance.value.lamports)<5000n))
          throw Error('Fund this Phantom account with LOTNOX-TEST and Devnet SOL before requesting a quote.');
        quote = await api('/v1/prediction/quote', quoteSchema, {marketId, wallet:address, outcome:side,
          spend:{mint:collateral, symbol:'LOTNOX-TEST', decimals:6, atoms}, slippageBps:100});
        if (quote.wallet!==address || quote.outcome!==side || quote.totalDebit.atoms!==atoms ||
          quote.minOut.symbol!==side || BigInt(quote.minOut.atoms)<=0n) throw Error('Quote differs from the requested purchase.');
      }
      const intent = await api('/v1/prediction/' + (claim?'claim':'buy'), intentSchema, claim
        ? {wallet:address,marketId,clientRequestId} : {wallet:address,quoteId:quote!.quoteId,clientRequestId});
      const tx = intent.payload.transaction;
      if (intent.wallet!==address || tx.feePayer!==address || tx.requiredSigners[0]!==address || intent.clientRequestId!==clientRequestId ||
          intent.action!==(claim?'prediction_claim':'prediction_buy') || (quote && Date.parse(intent.expiresAt)>Date.parse(quote.expiresAt))) throw Error('Unexpected transaction details.');
      if (Date.now()>=Date.parse(intent.expiresAt)) throw Error('Quote expired. Request a fresh review.');
      if (mounted.current) setReview({intent,quote,payout});
    });
  }
  async function submit() {
    if (!review || !enabled || !feature || !wallet) return;
    await action('Waiting for Phantom…', async () => {
      const { intent } = review;
      const check = () => {
        if (!mounted.current || !wallet.accounts.some(a=>a.address===address && a.chains.includes('solana:devnet'))) throw Error('Wallet changed. Request a new review.');
        if (Date.parse(intent.expiresAt)<=Date.now()) throw Error('Review expired. Request a new quote.');
        if (localStorage.getItem(storage)) throw Error('A transaction is already pending in this wallet.');
      };
      check();
      const signer = wallet.accounts.find(a=>a.address===address)!;
      const unsigned = bytes(intent.payload.transaction.transactionBase64);
      const [result] = await feature.signTransaction({ account:signer, chain:'solana:devnet', transaction:unsigned.slice() });
      check();
      const signed = result?.signedTransaction;
      if (!signed || signed.length!==unsigned.length || unsigned[0]!==1 || signed[0]!==1 ||
        !signed.subarray(65).every((n,i)=>n===unsigned[i+65])) throw Error('Phantom returned a different message.');
      const record = {id:intent.intentId,expiry:intent.expiresAt,signed:btoa(String.fromCharCode(...signed))};
      localStorage.setItem(storage, JSON.stringify(record)); setPending(record); setReview(undefined);
      setBusy('Submitting to Devnet…');
      await api('/v1/transactions/submit', receiptSchema, {intentId:record.id,signedTransactionBase64:record.signed});
    });
  }
  return <section className="dashboard-panel live-market" id="positions" tabIndex={-1}>
    <header className="dashboard-panel-heading"><h2>Prediction market</h2><Fresh refresh={refresh} /></header>
    {market.value ? <><h3>{market.value.question}</h3><p>Synthetic H100 observations · LOTNOX-TEST</p>
      <dl className="dashboard-order-details"><div><dt>Status</dt><dd>{market.value.state}{market.value.outcome && ' · '+market.value.outcome}</dd></div>
      <div><dt>Closes</dt><dd>{new Date(market.value.endTs).toLocaleString()}</dd></div></dl>
      <a href={explorer('address',marketAddress)}>View market on Solana Explorer</a></> : <p role="status">{market.error || 'Reading market…'}</p>}
    <h3>Buy an outcome</h3>
    <fieldset disabled={!canBuy || !!busy || !!pending}><legend>Outcome</legend>{(['YES','NO'] as const).map(s=>
      <label key={s}><input type="radio" name="outcome" checked={side===s} onChange={()=>{setReview(undefined);setSide(s);}} /> {s}</label>)}</fieldset>
    <label>Spend (LOTNOX-TEST)<input type="text" inputMode="decimal" value={budget} disabled={!!busy || !!pending}
      onChange={e=>{setReview(undefined);setBudget(e.target.value);}} /></label>
    <button className="button dashboard-primary" disabled={!enabled || !canBuy} onClick={()=>void prepare(false)}>Review purchase</button>
    {!address ? <p>Connect Phantom on Solana Devnet to trade and read your positions.</p>
      : !account?.supportsDevnet || !feature ? <p>Enable Solana Devnet and transaction signing in Phantom.</p> : null}
    {caps.error && <p role="status">{caps.error}</p>}
    {caps.value && !canBuy && <p>{market.value?.state==='open' ? caps.value.reason : 'Buying opens only during the trading window.'}</p>}
    <p>You need this market’s <a href={explorer('address',collateral)}>LOTNOX-TEST mint</a> and Devnet SOL for fees and account rent.</p>
    {address && <><h3>Your wallet</h3>{balance.value ? <p>{tokens(balance.value.availableAtoms)} LOTNOX-TEST · {balance.value.lamports} lamports</p> : <p>{balance.error || 'Reading wallet balances…'}</p>}<h3>Your position</h3>{position.value ? <p>YES {tokens(position.value.yesBalance?.atoms ?? '0')} · NO {tokens(position.value.noBalance?.atoms ?? '0')}</p>
      : <p>{position.error || 'Reading position…'}</p>}
      {canClaim && <button className="button dashboard-primary" disabled={!enabled} onClick={()=>void prepare(true)}>Review claim</button>}</>}
    {review && <div className="live-review"><h3>{review.quote?'Purchase review':'Claim review'}</h3>
      {review.quote ? <><p>Pay {tokens(review.quote.totalDebit.atoms)} LOTNOX-TEST for at least {tokens(review.quote.minOut.atoms)} {review.quote.outcome}.</p>
        <p>Estimated {tokens(review.quote.estimatedOut.atoms)} · Included swap fee {tokens(review.quote.fee?.atoms ?? '0')} LOTNOX-TEST.</p></> : <p>Redeem {tokens(review.payout!)} LOTNOX-TEST.</p>}
      <p>Review SOL fees and rent in Phantom. Valid until {new Date(review.intent.expiresAt).toLocaleTimeString()}.</p>
      <button className="button dashboard-primary" disabled={!enabled || expired} onClick={()=>void submit()}>{expired?'Review expired':'Approve in Phantom'}</button></div>}
    {(busy || error) && <p role="status">{busy || error}</p>}
    {pending && <p role="status">Checking the original transaction. Keep this tab or reopen it with the same wallet.</p>}
    {pending && receipt?.status==='awaiting_signature' && Date.parse(pending.expiry)>Date.now() &&
      <button className="button dashboard-secondary" disabled={!!busy} onClick={()=>void action('Resubmitting original bytes…',async()=>{
        await api('/v1/transactions/submit',receiptSchema,{intentId:pending.id,signedTransactionBase64:pending.signed});
      })}>Submit original signed transaction</button>}
    {receipt && <p role="status">Transaction {receipt.status} · {receipt.chainConfirmation ?? 'awaiting chain confirmation'}.
      {' '}{receipt.signature && <a href={explorer('tx',receipt.signature)}>View transaction</a>}</p>}
  </section>;
}
