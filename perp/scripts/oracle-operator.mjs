import anchor from '@coral-xyz/anchor';
import { TransactionMessage, VersionedTransaction } from '@solana/web3.js';
import bs58 from 'bs58';
import {
  readRegistrySnapshot, registryAddresses, registryAvailability, registryIdl, registryProgram, requireDevnet,
} from '../dist/registry.js';

const unit = 'USD/GPU_HOUR';
const scale = 6;
const maxPriceAtoms = 1_000_000_000_000n;
const maxSequence = (1n << 64n) - 1n;
const { config, market, oracle } = registryAddresses();
const commitment = 'finalized';

export class OracleOperationError extends Error {}

function check(condition, message) {
  if (!condition) throw new OracleOperationError(message);
}

export function parseOraclePrice(value) {
  check(typeof value === 'string' && value.trim() === value && /^(0|[1-9][0-9]{0,6})(\.[0-9]{1,6})?$/.test(value),
    'Enter a canonical decimal USD/GPU_HOUR price with up to six decimal places.');
  const [whole, fraction = ''] = value.split('.');
  const atoms = BigInt(whole + fraction.padEnd(scale, '0'));
  check(atoms > 0n && atoms <= maxPriceAtoms, 'Price must be from 0.000001 to 1000000 USD/GPU_HOUR.');
  return { atoms: atoms.toString(), scale, unit };
}

function parseSequence(value) {
  check(typeof value === 'string' && value.trim() === value && /^[1-9][0-9]{0,19}$/.test(value) && BigInt(value) <= maxSequence,
    'Enter the expected positive u64 sequence as an integer string.');
  return value;
}

async function initializedRegistry(connection, minContextSlot) {
  const snapshot = await readRegistrySnapshot(connection, minContextSlot);
  check(snapshot, 'The finalized registry and oracle are unavailable.');
  return snapshot;
}

function publicStatus(snapshot) {
  return {
    network: 'devnet', commitment, observedSlot: snapshot.slot, clockSlot: snapshot.clockSlot.toString(),
    clockUnixTimestamp: snapshot.clockUnixTimestamp.toString(), configPda: config.toBase58(),
    configVersion: snapshot.config.version, admin: snapshot.config.admin.toBase58(),
    publisher: snapshot.oracle.publisher.toBase58(), sequence: snapshot.oracle.sequence.toString(),
    unixTimestamp: snapshot.oracle.unix_timestamp.toString(), availability: registryAvailability(snapshot.registry),
    registry: snapshot.registry,
  };
}

export async function oracleStatus(connection) {
  const snapshot = await initializedRegistry(connection);
  const balance = await connection.getBalanceAndContext(snapshot.oracle.publisher, { commitment, minContextSlot: snapshot.slot });
  check(balance.context.slot >= snapshot.slot && Number.isSafeInteger(balance.value) && balance.value >= 0,
    'The finalized publisher balance could not be verified.');
  return { ...publicStatus(snapshot), publisherBalanceLamports: String(balance.value), balanceSlot: balance.context.slot };
}

function updateInstruction(connection, publisher, price, sequence) {
  const program = new anchor.Program(registryIdl, { connection });
  return program.methods.updatePrice(new anchor.BN(price.atoms), new anchor.BN(sequence))
    .accountsStrict({ publisher, market, oracle }).instruction();
}

export async function reconcileOracleUpdate(connection, signature, price, sequence) {
  check(typeof signature === 'string' && signature.length <= 88 && bs58.decodeUnsafe(signature)?.length === 64,
    'Enter the original base58 transaction signature.');
  parseSequence(sequence);
  await requireDevnet(connection);
  const { value: [status] } = await connection.getSignatureStatuses([signature], { searchTransactionHistory: true });
  check(status?.confirmationStatus === commitment,
    'The original signature is not finalized. Check its status before requesting any new signature.');
  check(!status.err, 'The original signature finalized with an on-chain failure.');
  const receipt = await connection.getTransaction(signature, { commitment, maxSupportedTransactionVersion: 0 });
  check(receipt?.meta?.err === null && receipt.slot === status.slot && receipt.transaction.signatures[0] === signature,
    'The finalized receipt could not be verified for the original signature.');
  const message = receipt.transaction.message;
  const publisher = message.staticAccountKeys[0];
  check(message.version === 'legacy' && publisher && message.header.numRequiredSignatures === 1
    && message.compiledInstructions.length === 1, 'The receipt is not a single publisher update.');
  const actual = message.compiledInstructions[0];
  const expected = await updateInstruction(connection, publisher, price, sequence);
  check(message.staticAccountKeys[actual.programIdIndex]?.equals(registryProgram)
    && actual.accountKeyIndexes.length === expected.keys.length
    && expected.keys.every(({ pubkey }, i) => message.staticAccountKeys[actual.accountKeyIndexes[i]]?.equals(pubkey))
    && expected.data.equals(Buffer.from(actual.data)), 'The finalized instruction differs from the approved update.');

  const parser = new anchor.EventParser(registryProgram, new anchor.BorshCoder(registryIdl));
  const events = [...parser.parseLogs(receipt.meta.logMessages ?? [])].filter(event => event.name === 'PriceUpdated');
  const event = events[0]?.data;
  check(events.length === 1 && event.market.equals(market) && event.oracle.equals(oracle) && event.authority.equals(publisher)
    && event.price_atoms.toString() === price.atoms && event.scale === scale && 'UsdPerGpuHour' in event.unit
    && 'AdminTest' in event.source && event.sequence.toString() === sequence && event.slot.toString() === String(receipt.slot),
    'The finalized PriceUpdated event did not match the approved update.');

  const snapshot = await initializedRegistry(connection, receipt.slot);
  const eventTime = BigInt(event.unix_timestamp.toString());
  const currentSequence = BigInt(snapshot.oracle.sequence.toString());
  const superseded = currentSequence > BigInt(sequence);
  check(eventTime >= 0n && eventTime <= snapshot.clockUnixTimestamp
    && BigInt(snapshot.oracle.unix_timestamp.toString()) >= eventTime && currentSequence >= BigInt(sequence)
    && (superseded ? snapshot.registry.referencePrice.observedSlot > receipt.slot
      : snapshot.registry.referencePrice.observedSlot === receipt.slot && snapshot.oracle.price_atoms.toString() === price.atoms
        && snapshot.oracle.unix_timestamp.toString() === eventTime.toString()), 'The oracle state did not reconcile with the receipt.');
  return { state: superseded ? 'finalized_superseded' : 'finalized_reconciled', signature,
    explorer: `https://explorer.solana.com/tx/${signature}?cluster=devnet`, finalizedSlot: receipt.slot,
    publication: { price, source: 'admin_test', publisher: publisher.toBase58(), sequence, unixTimestamp: eventTime.toString() },
    current: publicStatus(snapshot) };
}

export async function updateOracle(connection, price, approvedSequence, loadPublisher, report = console.log) {
  const snapshot = await initializedRegistry(connection);
  const publisher = snapshot.oracle.publisher;
  const next = BigInt(snapshot.oracle.sequence.toString()) + 1n;
  check(next <= maxSequence, 'The oracle sequence cannot advance.');
  const sequence = next.toString();
  if (approvedSequence !== undefined) {
    check(parseSequence(approvedSequence) === sequence,
      'The next finalized sequence differs from the approved sequence. Review oracle status and simulate again.');
  }

  const config = { commitment, minContextSlot: snapshot.slot };
  const latest = await connection.getLatestBlockhash(config);
  const instruction = await updateInstruction(connection, publisher, price, sequence);
  const message = new TransactionMessage({ payerKey: publisher, recentBlockhash: latest.blockhash,
    instructions: [instruction] }).compileToLegacyMessage();
  const transaction = new VersionedTransaction(message);
  const [{ value: fee }, { value: balance, context: balanceContext }] = await Promise.all([
    connection.getFeeForMessage(message, commitment), connection.getBalanceAndContext(publisher, config),
  ]);
  check(Number.isSafeInteger(fee) && fee > 0 && Number.isSafeInteger(balance) && balance >= 0
    && balanceContext.slot >= snapshot.slot, 'The finalized publisher balance or transaction fee could not be verified.');
  const proposal = { network: 'devnet', observedSlot: snapshot.slot, publisher: publisher.toBase58(),
    price, source: 'admin_test', sequence, estimatedFeeLamports: String(fee), publisherBalanceLamports: String(balance) };
  report(JSON.stringify({ state: 'planned', ...proposal }));
  check(balance >= fee, 'The publisher needs enough Devnet SOL to pay the fee before simulation or execution.');
  const simulation = await connection.simulateTransaction(transaction, { ...config, sigVerify: false });
  check(!simulation.value.err && simulation.context.slot >= snapshot.slot,
    'Oracle update simulation failed. Read finalized status and review the price, sequence and publisher before proceeding.');
  if (approvedSequence === undefined) return { state: 'simulated', ...proposal, simulationSlot: simulation.context.slot };

  const signer = await loadPublisher();
  check(signer.publicKey.equals(publisher), 'The protected publisher key does not match the finalized oracle authority.');
  transaction.sign([signer]);
  const signature = bs58.encode(transaction.signatures[0]);
  report(JSON.stringify({ state: 'signed', ...proposal, signature, lastValidBlockHeight: latest.lastValidBlockHeight }));
  let confirmation;
  try {
    const submitted = await connection.sendRawTransaction(transaction.serialize(), {
      preflightCommitment: commitment, maxRetries: 0, minContextSlot: snapshot.slot,
    });
    check(submitted === signature, 'The RPC returned a different signature.');
    confirmation = await connection.confirmTransaction({ ...latest, signature }, commitment);
  } catch {
    throw new OracleOperationError('Submission or confirmation could not be verified. Reconcile the original signature before retrying.');
  }
  check(!confirmation.value.err, 'The oracle update finalized with an on-chain failure. Reconcile the original signature.');
  return reconcileOracleUpdate(connection, signature, price, sequence);
}
