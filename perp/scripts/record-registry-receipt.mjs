import { readFile } from 'node:fs/promises';
import { PublicKey, SystemProgram } from '@solana/web3.js';
import bs58 from 'bs58';
import { createRegistryConnection, readRegistrySnapshot, registryAddresses, registryIdl, requireDevnet } from '../dist/registry.js';

const readEvidence = file => readFile(new URL(`../evidence/${file}`, import.meta.url), 'utf8').then(JSON.parse);
const explorer = signature => `https://explorer.solana.com/tx/${signature}?cluster=devnet`;
const commitment = 'finalized';
const connection = createRegistryConnection('https://api.devnet.solana.com');
const addresses = registryAddresses();

function check(condition, message) {
  if (!condition) throw new Error(message);
}

function atoms(value) {
  check(Number.isSafeInteger(value) && value >= 0, 'Invalid lamport amount in finalized RPC data.');
  return BigInt(value);
}

function balanceChanges(message, meta, accounts) {
  const keys = message.getAccountKeys().staticAccountKeys;
  return accounts.map(account => {
    const index = keys.findIndex(key => key.equals(account));
    check(index >= 0, 'Expected account is missing from the finalized setup transaction.');
    return { address: account.toBase58(), before: atoms(meta.preBalances[index]), after: atoms(meta.postBalances[index]) };
  });
}

async function receipt(signature, payer) {
  check(typeof signature === 'string' && bs58.decodeUnsafe(signature)?.length === 64, 'Expected two valid transaction signatures.');
  const tx = await connection.getTransaction(signature, { commitment, maxSupportedTransactionVersion: 0 });
  check(tx?.meta && !tx.meta.err && tx.transaction.signatures[0] === signature &&
    tx.transaction.message.getAccountKeys().staticAccountKeys[0].equals(payer),
  'Expected a successful finalized transaction with the approved fee payer.');
  return tx;
}

async function main() {
  const [deploySignature, initializeSignature, extra] = process.argv.slice(2);
  check(!extra, 'Provide the verified deployment and setup signatures only.');
  await requireDevnet(connection);
  const preflight = await readEvidence('registry-a2-funded-preflight.json');
  const executable = await readEvidence('registry-a2-executable.json');
  check(preflight.target.program === registryIdl.address && executable.programId === registryIdl.address &&
    preflight.target.programData === executable.programData && preflight.deployment.sha256 === executable.sha256 &&
    preflight.deployer.address === executable.upgradeAuthority, 'Funded preflight and executable evidence disagree.');
  const payer = new PublicKey(preflight.deployer.address);
  const buffer = new PublicKey(preflight.buffer.address);
  const [deploy, init, snapshot, payerHistory, bufferHistory, payerBalance, bufferAccount] = await Promise.all([
    receipt(deploySignature, payer), receipt(initializeSignature, payer), readRegistrySnapshot(connection),
    connection.getSignaturesForAddress(payer, { limit: 1000 }, commitment),
    connection.getSignaturesForAddress(buffer, { limit: 1000 }, commitment),
    connection.getBalanceAndContext(payer, commitment), connection.getAccountInfo(buffer, commitment),
  ]);
  check(snapshot && snapshot.config.admin.equals(payer) && snapshot.oracle.publisher.toBase58() === preflight.publisher.address,
    'The finalized registry does not match the approved authorities.');
  check(snapshot.oracle.sequence.toString() === '1' && snapshot.oracle.price_atoms.toString() === '3500000' &&
    snapshot.oracle.slot.toString() === String(init.slot) && snapshot.registry.status === 'paused' &&
    snapshot.registry.referencePrice.source === 'admin_test' && snapshot.registry.referencePrice.price?.scale === 6,
  'The finalized test-price observation disagrees with the setup transaction.');
  check(deploy.slot === executable.deployedSlot && deploy.slot >= preflight.observedSlot && init.slot > deploy.slot,
    'The confirmed slots disagree with deployment and setup ordering.');
  check(payerBalance.context.slot >= init.slot && bufferAccount === null, 'Post-setup payer balance or closed buffer is unverified.');

  const deploymentHistory = bufferHistory.filter(entry => entry.slot >= preflight.observedSlot);
  const payerActivity = payerHistory.filter(entry => entry.slot >= preflight.observedSlot);
  const known = new Set([...deploymentHistory.map(entry => entry.signature), initializeSignature]);
  check(known.has(deploySignature) && payerActivity.length === known.size && payerActivity.every(entry => known.has(entry.signature)),
    'Payer history could not be fully attributed to deployment writes and setup.');
  check(payerActivity.every(entry => entry.confirmationStatus === 'finalized') &&
    deploymentHistory.every(entry => entry.confirmationStatus === 'finalized'), 'Expected finalized transaction history.');

  const [feePayer, config, market, oracle] = balanceChanges(init.transaction.message, init.meta,
    [payer, addresses.config, addresses.market, addresses.oracle]);
  const setupRent = config.after + market.after + oracle.after;
  const setupFee = atoms(init.meta.fee);
  check(config.before === 0n && market.before === 0n && oracle.before === 0n &&
    feePayer.before - feePayer.after === setupRent + setupFee && feePayer.after === atoms(payerBalance.value),
  'Setup rent and fees do not reconcile with the dedicated payer.');
  const lockedProgramRent = BigInt(executable.programLamports) + BigInt(executable.programDataLamports);
  const starting = BigInt(preflight.deployer.balanceLamports);
  const netDeploymentDebit = starting - feePayer.before;
  const deploymentFees = netDeploymentDebit - lockedProgramRent;
  const finalizeFee = atoms(deploy.meta.fee);
  const lamportsPerSignature = BigInt(preflight.deployment.fees.lamportsPerSignature);
  // Buffer creation and deployment each have two signers, and every intermediate write has one.
  check(deploymentHistory.length >= 2 && deploymentHistory.every(entry => entry.err === null) &&
    finalizeFee === 2n * lamportsPerSignature && deploymentFees === BigInt(deploymentHistory.length + 2) * lamportsPerSignature,
  'Deployment fees do not reconcile with the finalized buffer transaction count and payer balance change.');

  const accountState = await connection.getMultipleAccountsInfoAndContext([addresses.config, addresses.market, addresses.oracle], commitment);
  check(accountState.context.slot >= init.slot && accountState.value.length === 3 && accountState.value.every(account =>
    account && !account.executable && account.owner.equals(new PublicKey(registryIdl.address))),
  'Finalized PDA ownership was not verified.');
  check(init.transaction.message.getAccountKeys().staticAccountKeys.some(key => key.equals(SystemProgram.programId)),
    'The setup message does not contain the System Program.');

  console.log(JSON.stringify({
    network: 'devnet', commitment, executable,
    deployment: { signature: deploySignature, explorer: explorer(deploySignature), slot: deploy.slot,
      feeLamports: finalizeFee, transactionCount: deploymentHistory.length, buffer: buffer.toBase58(),
      bufferClosed: true, totalFeeLamports: deploymentFees, lockedProgramRentLamports: lockedProgramRent,
      netPayerDebitLamports: netDeploymentDebit, transactions: deploymentHistory.map(({ signature, slot }) => ({ signature, slot })) },
    initialization: { signature: initializeSignature, explorer: explorer(initializeSignature), slot: init.slot,
      blockTime: init.blockTime, feeLamports: setupFee, lockedRegistryRentLamports: setupRent },
    balances: { deployer: payer.toBase58(), startingLamports: starting, remainingLamports: feePayer.after,
      totalLockedRentLamports: lockedProgramRent + setupRent, totalFeeLamports: deploymentFees + setupFee,
      totalNetDebitLamports: starting - feePayer.after, observedSlot: payerBalance.context.slot },
    registry: { observedSlot: snapshot.slot, ownershipVerifiedSlot: accountState.context.slot,
      config: { ...config, version: snapshot.config.version, admin: snapshot.config.admin.toBase58(),
        pendingAdmin: snapshot.config.pending_admin?.toBase58() ?? null, bump: snapshot.config.bump },
      market: { ...market, marketId: Buffer.from(snapshot.market.market_id).toString(), config: snapshot.market.config.toBase58(),
        status: snapshot.registry.status, venuePriceLinked: snapshot.registry.venuePriceLinked, bump: snapshot.market.bump },
      oracle: { ...oracle, market: snapshot.oracle.market.toBase58(), publisher: snapshot.oracle.publisher.toBase58(),
        pendingPublisher: snapshot.oracle.pending_publisher?.toBase58() ?? null, bump: snapshot.oracle.bump,
        sequence: snapshot.oracle.sequence.toString(), unixTimestamp: snapshot.oracle.unix_timestamp.toString(),
        ...snapshot.registry.referencePrice } },
  }, (_key, value) => typeof value === 'bigint' ? value.toString() : value, 2));
}

try {
  await main();
} catch (error) {
  // Keep RPC transport internals and raw requests out of evidence.
  console.error(error instanceof Error && !error.cause && /^[A-Z][A-Za-z0-9 .'-]+\.$/.test(error.message)
    ? error.message : 'Could not reconcile the finalized registry receipts.');
  process.exitCode = 1;
}
