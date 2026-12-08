import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import anchor from '@coral-xyz/anchor';
import { ComputeBudgetProgram, Keypair, PublicKey, SystemProgram, Transaction, TransactionInstruction } from '@solana/web3.js';
import bs58 from 'bs58';
import {
  createRegistryConnection, readRegistrySnapshot, registryAccountSizes, registryAddresses,
  registryIdl, registryProgram, requireDevnet, verifyRegistryExecutable,
} from '../dist/registry.js';
import { OracleOperationError, oracleStatus, parseOraclePrice, reconcileOracleUpdate, updateOracle } from './oracle-operator.mjs';

const devnetUrl = 'https://api.devnet.solana.com';
const privateDir = process.env.COMPUTE_MARKET_PRIVATE_DIR ?? fileURLToPath(new URL('../.tools/a2/private/', import.meta.url));
const id = registryProgram.toBase58();
const addresses = registryAddresses();
const loader = new PublicKey('BPFLoaderUpgradeab1e11111111111111111111111');
const deploymentFeature = new PublicKey('B8JJXCy5amZyWG9r7EnUYLwzXSXTxG7GZ1qZ1qggo83g');
const featureOwner = new PublicKey('Feature111111111111111111111111111111111111');
const connection = createRegistryConnection(devnetUrl);
const urlForSignature = signature => `https://explorer.solana.com/tx/${signature}?cluster=devnet`;

class OperatorError extends Error {}

function check(condition, message) {
  if (!condition) throw new OperatorError(message);
}

async function keypair(role) {
  try {
    const raw = JSON.parse(await readFile(join(privateDir, `${role}-keypair.json`), 'utf8'));
    check(Array.isArray(raw) && raw.length === 64 && raw.every(byte => Number.isInteger(byte) && byte >= 0 && byte <= 255),
      `Invalid ${role} keypair.`);
    return Keypair.fromSecretKey(Uint8Array.from(raw));
  } catch {
    throw new OperatorError(`Could not load the protected ${role} keypair.`);
  }
}

async function getKeys() {
  const [program, deployer, publisher] = await Promise.all(['compute_market', 'deployer', 'oracle_publisher'].map(keypair));
  check(program.publicKey.equals(registryProgram), 'The program keypair disagrees with the generated IDL.');
  check(new Set([program, deployer, publisher].map(role => role.publicKey.toBase58())).size === 3,
    'Use distinct program, deployer, and publisher keys.');
  return { deployer, publisher };
}

function publicAddresses() {
  return {
    program: id, programData: addresses.programData.toBase58(), config: addresses.config.toBase58(),
    market: addresses.market.toBase58(), oracle: addresses.oracle.toBase58(),
  };
}

function setupInstructions(admin, publisher) {
  const program = new anchor.Program(registryIdl, { connection });
  const { config, market, oracle, programData } = addresses;
  const systemProgram = SystemProgram.programId;
  return Promise.all([
    program.methods.initializeConfig().accountsStrict({ authority: admin, program: registryProgram,
      programData, config, systemProgram }).instruction(),
    program.methods.createMarket().accountsStrict({ admin, config, market, systemProgram }).instruction(),
    program.methods.initializeOracle(60).accountsStrict({ admin, publisher, config, market, oracle, systemProgram }).instruction(),
    program.methods.updatePrice(new anchor.BN('3500000'), new anchor.BN(1)).accountsStrict({ publisher, market, oracle }).instruction(),
  ]);
}

async function feeLamports(tx) {
  const { value } = await connection.getFeeForMessage(tx.compileMessage(), 'confirmed');
  check(Number.isSafeInteger(value) && value > 0, 'The RPC returned an invalid message fee.');
  return BigInt(value);
}

async function estimateFees(elf, admin, publisher, buffer) {
  const latest = await connection.getLatestBlockhash('confirmed');
  const tx = () => new Transaction({ feePayer: admin, blockhash: latest.blockhash,
    lastValidBlockHeight: latest.lastValidBlockHeight });
  const writeData = Buffer.alloc(16);
  writeData.writeUInt32LE(1); // Upgradeable loader Write with zero offset and empty bytes.
  const write = tx().add(
    ComputeBudgetProgram.setComputeUnitLimit({ units: 200_000 }),
    ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 0 }),
    new TransactionInstruction({ programId: loader, keys: [
      { pubkey: buffer, isWritable: true, isSigner: false },
      { pubkey: admin, isWritable: false, isSigner: true },
    ], data: writeData }),
  );
  const writeMessage = write.compileMessage();
  check(writeMessage.header.numRequiredSignatures === 1, 'Unexpected number of deploy write signers.');
  // Agave 4.4.1 subtracts the empty signed transaction and one extra short-vector byte from 1232.
  const writeChunkBytes = 1232 - (1 + 64 + writeMessage.serialize().length) - 1;
  check(writeChunkBytes > 0, 'Invalid deployment packet size.');
  const maximumWriteCount = Math.ceil(elf.length / writeChunkBytes);
  const setup = tx().add(...await setupInstructions(admin, publisher));
  check(setup.compileMessage().header.numRequiredSignatures === 2, 'Unexpected number of registry setup signers.');
  const [singleSignatureFee, setupFee] = await Promise.all([feeLamports(write), feeLamports(setup)]);
  // Bound the first-deploy buffer creation and final deployment at two signers each.
  const deployFeeBound = singleSignatureFee * BigInt(maximumWriteCount + 4);
  return { writeChunkBytes, maximumWriteCount, singleSignatureFee, deployFeeBound, setupFee };
}

async function preflight(requireFunding) {
  await requireDevnet(connection);
  const { deployer, publisher } = await getKeys();
  const expected = publicAddresses();
  const manifest = JSON.parse(await readFile(new URL('../manifests/h100-devnet.json', import.meta.url), 'utf8'));
  const configured = manifest.registry.planned;
  for (const [field, key] of Object.entries({ programId: expected.program, programData: expected.programData,
    configPda: expected.config, marketPda: expected.market, oraclePda: expected.oracle,
    deployer: deployer.publicKey.toBase58(), publisher: publisher.publicKey.toBase58() })) {
    check(configured[field] === key, `The planned registry ${field} differs from the active deployment configuration.`);
  }
  const sourceIdl = JSON.parse(await readFile(new URL('../src/generated/compute_market.json', import.meta.url), 'utf8'));
  check(JSON.stringify(sourceIdl) === JSON.stringify(registryIdl), 'The built and source IDLs differ.');
  const anchorConfig = await readFile(new URL('../contracts/Anchor.toml', import.meta.url), 'utf8');
  check(anchorConfig.match(/^compute_market\s*=\s*"([1-9A-HJ-NP-Za-km-z]+)"\s*$/m)?.[1] === id,
    'Anchor.toml disagrees with the generated IDL.');
  const buffer = requireFunding ? (await keypair('deploy-buffer')).publicKey : null;
  if (buffer) check(![registryProgram, deployer.publicKey, publisher.publicKey].some(key => key.equals(buffer)),
    'The deployment buffer signer must be distinct from the program, deployer, and publisher.');
  const observed = await connection.getMultipleAccountsInfoAndContext([
    deploymentFeature, registryProgram, addresses.programData, addresses.config, addresses.market, addresses.oracle,
    deployer.publicKey, publisher.publicKey, ...(buffer ? [buffer] : []),
  ], 'finalized');
  const [feature, programAccount, programDataAccount, configAccount, marketAccount, oracleAccount,
    deployerAccount, publisherAccount, bufferAccount] = observed.value;
  check(feature?.owner.equals(featureOwner) && feature.data.length === 9 && feature.data[0] === 1 &&
    feature.data.readBigUInt64LE(1) <= BigInt(observed.context.slot), 'The Devnet sBPFv3 feature gate was not verified active.');
  for (const account of [deployerAccount, publisherAccount]) {
    check(!account || (account.owner.equals(SystemProgram.programId) && !account.executable && account.data.length === 0 &&
      Number.isSafeInteger(account.lamports)), 'A role account is not a plain funded System Program wallet.');
  }
  const deployerLamports = BigInt(deployerAccount?.lamports ?? 0);
  const publisherLamports = BigInt(publisherAccount?.lamports ?? 0);
  let elf;
  try { elf = await readFile(join(privateDir, 'compute_market.so')); } catch (error) {
    if (error.code !== 'ENOENT') throw new OperatorError('Could not read the local SBF artifact.');
  }
  let deployment = null;
  if (elf) {
    check(elf.length >= 64 && elf.subarray(0, 4).equals(Buffer.from([0x7f, 0x45, 0x4c, 0x46])) &&
      elf.readUInt32LE(48) === 3, 'Expected a verified sBPFv3 ELF.');
    const bytes = elf.length;
    const sizes = [36, 45 + bytes, 37 + bytes, ...registryAccountSizes()];
    const rentLamports = await Promise.all(sizes.map(size => connection.getMinimumBalanceForRentExemption(size, 'finalized')));
    check(rentLamports.every(value => Number.isSafeInteger(value) && value > 0), 'The RPC returned an invalid rent estimate.');
    const [program, programData, temporaryBuffer, config, market, oracle] = rentLamports.map(value => BigInt(value));
    const retainedRent = program + programData + config + market + oracle;
    const fees = await estimateFees(elf, deployer.publicKey, publisher.publicKey, buffer ?? PublicKey.default);
    // The pinned CLI gives a fresh buffer enough lamports for the larger ProgramData allocation.
    const cliBufferFunding = programData > temporaryBuffer ? programData : temporaryBuffer;
    const fundingBudget = retainedRent + cliBufferFunding + fees.deployFeeBound + fees.setupFee;
    deployment = {
      artifactBytes: bytes, sha256: createHash('sha256').update(elf).digest('hex'),
      retainedRentLamports: retainedRent.toString(), temporaryBufferRentLamports: temporaryBuffer.toString(),
      cliBufferFundingLamports: cliBufferFunding.toString(),
      rentLamports: Object.fromEntries(Object.entries({ program, programData, temporaryBuffer, config, market, oracle })
        .map(([name, value]) => [name, value.toString()])),
      fees: { writeChunkBytes: fees.writeChunkBytes, maximumWriteCount: fees.maximumWriteCount,
        lamportsPerSignature: fees.singleSignatureFee.toString(),
        deployFeeBoundLamports: fees.deployFeeBound.toString(), setupFeeLamports: fees.setupFee.toString() },
      fundingBudgetLamports: fundingBudget.toString(), funded: deployerLamports >= fundingBudget,
    };
  }
  console.log(JSON.stringify({
    network: 'devnet', target: expected, observedSlot: observed.context.slot,
    sbpfv3ActivationSlot: feature.data.readBigUInt64LE(1).toString(),
    programAccountExists: Boolean(programAccount), programDataAccountExists: Boolean(programDataAccount),
    configAccountExists: Boolean(configAccount), marketAccountExists: Boolean(marketAccount), oracleAccountExists: Boolean(oracleAccount),
    buffer: buffer ? { address: buffer.toBase58(), exists: Boolean(bufferAccount) } : null,
    deployer: { address: deployer.publicKey.toBase58(), balanceLamports: deployerLamports.toString() },
    publisher: { address: publisher.publicKey.toBase58(), balanceLamports: publisherLamports.toString() },
    deployment,
  }, null, 2));
  if (requireFunding) {
    check(!programAccount && !programDataAccount && !configAccount && !marketAccount && !oracleAccount && !bufferAccount,
      'One or more expected first-deployment accounts already exist. Reconcile existing state before proceeding.');
    const cap = process.env.COMPUTE_MARKET_MAX_FUNDING_LAMPORTS;
    const approvedHash = process.env.COMPUTE_MARKET_APPROVED_ELF_SHA256;
    check(cap && /^(0|[1-9]\d*)$/.test(cap) && approvedHash && /^[a-f0-9]{64}$/.test(approvedHash),
      'Set the approved funding cap in lamports and the approved ELF SHA-256 before deployment.');
    check(deployment?.funded, 'Deployment preflight needs a verified artifact and sufficient Devnet SOL.');
    check(deployment.sha256 === approvedHash, 'The local ELF does not match the approved SHA-256.');
    check(BigInt(deployment.fundingBudgetLamports) <= BigInt(cap), 'The deployment exceeds the approved funding cap.');
  }
}

async function deployedSnapshot(admin) {
  const onChain = await connection.getMultipleAccountsInfoAndContext([
    registryProgram, addresses.programData, addresses.config, addresses.market, addresses.oracle,
  ], 'finalized');
  const [executable, data] = onChain.value;
  check(executable && verifyRegistryExecutable(executable, addresses.programData), 'The registry executable is unverified.');
  check(data && data.owner.equals(loader) && !data.executable && data.data.length >= 45 &&
    data.data.readUInt32LE(0) === 3 && data.data[12] === 1 && new PublicKey(data.data.subarray(13, 45)).equals(admin),
  'The deployed upgrade authority does not match the deployer.');
  const localElf = await readFile(join(privateDir, 'compute_market.so'));
  check(localElf.equals(data.data.subarray(45)), 'The finalized ProgramData bytes differ from the approved ELF.');
  const deployedSlot = data.data.readBigUInt64LE(4);
  check(deployedSlot <= BigInt(onChain.context.slot), 'The ProgramData deployment slot is not finalized.');
  const evidence = {
    network: 'devnet', programId: id, programData: addresses.programData.toBase58(), executable: true,
    programOwner: executable.owner.toBase58(), programDataOwner: data.owner.toBase58(), upgradeAuthority: admin.toBase58(),
    observedSlot: onChain.context.slot, deployedSlot: Number(deployedSlot),
    programLamports: String(executable.lamports), programDataLamports: String(data.lamports),
    artifactBytes: localElf.length, sha256: createHash('sha256').update(localElf).digest('hex'),
  };
  return { evidence, existingConfig: onChain.value[2], existingMarket: onChain.value[3], existingOracle: onChain.value[4] };
}

async function initialize() {
  await requireDevnet(connection);
  const { deployer, publisher } = await getKeys();
  const admin = deployer.publicKey;
  const { existingConfig, existingMarket, existingOracle } = await deployedSnapshot(admin);
  check(!existingConfig && !existingMarket && !existingOracle,
    'Registry accounts already exist. Use the read command and reconcile earlier transactions before continuing.');

  // Registry setup and the first publication are atomic. Both roles sign the exact same transaction.
  const instructions = await setupInstructions(admin, publisher.publicKey);
  const latest = await connection.getLatestBlockhash('confirmed');
  const tx = new Transaction({ feePayer: admin, blockhash: latest.blockhash,
    lastValidBlockHeight: latest.lastValidBlockHeight }).add(...instructions);
  tx.sign(deployer, publisher);
  const signature = bs58.encode(tx.signature);
  console.log(JSON.stringify({ action: 'initialize_registry_and_publish', state: 'signed', signature,
    lastValidBlockHeight: latest.lastValidBlockHeight }));
  const submitted = await connection.sendRawTransaction(tx.serialize(), { preflightCommitment: 'confirmed' });
  check(signature === submitted, 'The RPC returned a different signature. Reconcile the signed transaction.');
  const result = await connection.confirmTransaction({ signature, ...latest }, 'finalized');
  check(!result.value.err, 'The registry initialization transaction failed. Reconcile the logged Devnet signature.');
  const snapshot = await readRegistrySnapshot(connection);
  check(snapshot?.registry.referencePrice.price?.atoms === '3500000' && snapshot.oracle.sequence.toString() === '1' &&
    snapshot.config.admin.equals(admin) && snapshot.oracle.publisher.equals(publisher.publicKey),
  'Confirmed transaction state failed verification. Reconcile the logged Devnet signature.');
  console.log(JSON.stringify({ signature, explorer: urlForSignature(signature), observedSlot: snapshot.slot,
    addresses: publicAddresses(), registry: snapshot.registry }, null, 2));
}

try {
  const [command = 'preflight', flag, ...extra] = process.argv.slice(2);
  if (command === 'oracle-update') {
    check(extra.length === 0 || (extra.length === 2 && extra[0] === '--execute-approved'),
      'Use oracle-update PRICE or oracle-update PRICE --execute-approved SEQUENCE.');
    const result = await updateOracle(connection, parseOraclePrice(flag), extra[1], () => keypair('oracle_publisher'));
    console.log(JSON.stringify(result, null, 2));
  } else if (command === 'oracle-reconcile') {
    check(extra.length === 2, 'Use oracle-reconcile SIGNATURE PRICE SEQUENCE.');
    const result = await reconcileOracleUpdate(connection, flag, parseOraclePrice(extra[0]), extra[1]);
    console.log(JSON.stringify(result, null, 2));
  } else {
    check(extra.length === 0, 'Unexpected registry command arguments.');
    if (command === 'oracle-status' && flag === undefined) console.log(JSON.stringify(await oracleStatus(connection), null, 2));
    else if (command === 'preflight' && (flag === undefined || flag === '--require-funding')) await preflight(flag !== undefined);
    else if (command === 'initialize' && flag === '--execute-approved') await initialize();
    else if (command === 'verify-deployment' && flag === undefined) {
      await requireDevnet(connection);
      const { deployer } = await getKeys();
      console.log(JSON.stringify((await deployedSnapshot(deployer.publicKey)).evidence, null, 2));
    } else if (command === 'read' && flag === undefined) {
      const snapshot = await readRegistrySnapshot(connection);
      console.log(JSON.stringify(snapshot ? { observedSlot: snapshot.slot, registry: snapshot.registry } : null, null, 2));
    } else throw new OperatorError('Use read, oracle-status, oracle-update, oracle-reconcile, preflight, verify-deployment, or initialize.');
  }
} catch (error) {
  console.error(error instanceof OperatorError || error instanceof OracleOperationError ? error.message
    : 'Registry command failed. Check the Devnet RPC and any logged transaction signature.');
  process.exitCode = 1;
}
