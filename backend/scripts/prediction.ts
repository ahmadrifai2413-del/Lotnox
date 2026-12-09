import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  existsSync,
  realpathSync,
} from "node:fs";
import {
  relative,
  resolve as pathResolve,
  join,
  isAbsolute,
  sep,
} from "node:path";
import { Keypair, Transaction } from "@solana/web3.js";
import { utils } from "@anchor-lang/core";
import { z } from "zod";
import { config } from "../src/config/env";
import { providers, Rpc, runtimeRpc } from "../src/rpc/client";
import { address } from "../src/api/contracts";
import { PredictDevnet } from "../src/prediction/adapter";
import {
  freeze,
  hash,
  identity,
  resolve,
  evaluate,
} from "../src/prediction/specification";
import {
  MarketLifecycle,
  type Preview,
  type Operation,
  units,
} from "../src/prediction/lifecycle";
import {
  PredictionDesk,
  openStore,
  readSpec,
  runtimeDir,
  specFile,
} from "../src/prediction/runtime";
import { reconcile } from "../src/transaction/reconcile";
import { manifest, predictionCollateral } from "../src/prediction/manifest";
const [cmd, arg, option, extra] = process.argv.slice(2);
const print = (v: unknown) => console.log(JSON.stringify(v, null, 2));
function roles() {
  const list = ["TRADER", "RESOLVER", "LP"].map((r) =>
    address.parse(process.env[r + "_ADDRESS"]),
  );
  if (new Set(list).size !== 3)
    throw Error("Configure three distinct public addresses");
  return { trader: list[0]!, resolver: list[1]!, lp: list[2]! };
}
function signer(operation: Operation) {
  const r = roles();
  return operation === "create" || operation === "resolve"
    ? r.resolver
    : operation === "fund"
      ? r.lp
      : r.trader;
}
function readKey(operation: Operation) {
  const role =
    operation === "create" || operation === "resolve"
      ? "RESOLVER"
      : operation === "fund"
        ? "LP"
        : "TRADER";
  const path = realpathSync(
    z
      .string()
      .min(1)
      .parse(process.env[role + "_KEYPAIR_PATH"]),
  );
  const rel = relative(realpathSync(".."), path);
  if (!isAbsolute(rel) && !rel.startsWith(".." + sep))
    throw Error("Use an external devnet keypair file");
  try {
    return Keypair.fromSecretKey(
      Uint8Array.from(
        z
          .array(z.int().min(0).max(255))
          .length(64)
          .parse(JSON.parse(readFileSync(path, "utf8"))),
      ),
    );
  } catch {
    throw Error("Unable to read role keypair");
  }
}
async function main() {
  const c = config();
  if (c.MODE !== "devnet") throw Error("Set MODE=devnet for the lifecycle CLI");
  const ps = providers(c),
    rpc = runtimeRpc(c);
  if (cmd === "preflight") {
    const collateral = predictionCollateral(
      existsSync(specFile())
        ? readSpec().demoCollateralMint
        : process.env.PREDICTION_DEMO_MINT || undefined,
    );
    const results = await Promise.all(
      ps.map(async (p) => {
        try {
          return {
            provider: p.name,
            deployment: await new PredictDevnet(
              new Rpc([p]),
              collateral,
            ).verifyDeployment(),
          };
        } catch {
          return { provider: p.name, blocked: true };
        }
      }),
    );
    print({ providers: results, expected: 1 });
    if (results.length !== 1 || results.some((r) => r.blocked))
      process.exitCode = 2;
    return;
  }
  if (cmd === "freeze") {
    if (existsSync(specFile()))
      throw Error("Run already has a frozen specification");
    const spec = freeze(
      await rpc.chainTime(),
      roles().resolver,
      Number(process.env.PREDICTION_DURATION_SECONDS || 600),
      process.env.PREDICTION_DEMO_MINT || undefined,
    );
    if (spec.demoCollateralMint)
      await new MarketLifecycle(rpc, spec).verifyDeployment();
    mkdirSync(runtimeDir(), { recursive: true });
    writeFileSync(specFile(), JSON.stringify(spec, null, 2), { flag: "wx" });
    print({
      spec,
      specHash: identity(spec).digest,
      derivedMarket: identity(spec).market.toBase58(),
    });
    return;
  }
  const spec = readSpec(),
    market = new MarketLifecycle(rpc, spec);
  if (spec.resolver !== roles().resolver)
    throw Error("Configured resolver differs from frozen specification");
  const store = openStore(),
    desk = new PredictionDesk(market, store);
  try {
    function report(row: ReturnType<typeof store.get>, p: Preview) {
      const evidence = {
        network: "devnet",
        sdkVersion: manifest.sdkVersion,
        program: manifest.programId,
        market: p.market,
        pool: p.market,
        datasetHash: spec.datasetHash,
        specification: spec,
        operation: p.operation,
        preview: p,
        signature: row.signature,
        status: row.status,
        evidence: row.evidence ? JSON.parse(row.evidence) : null,
        resolution:
          p.operation === "resolve"
            ? evaluate(spec.required, spec.observations, spec.datasetHash)
            : null,
      };
      print(evidence);
      if (row.signature) {
        const dest = pathResolve("evidence/prediction", market.identity.digest);
        mkdirSync(dest, { recursive: true });
        writeFileSync(
          join(dest, row.id + ".json"),
          JSON.stringify(evidence, null, 2),
        );
      }
      if (row.status === "failed" || row.status === "unknown")
        process.exitCode = 2;
    }
    if (cmd === "status" || cmd === "reconcile") {
      const row = await reconcile(arg!, store, rpc, market);
      const p = JSON.parse(row.payload) as Preview;
      report(row, p);
      return;
    }
    await market.verifyDeployment();
    if (cmd === "inspect") {
      const pool = await market.pool();
      print({
        market: await market.inspect(),
        vault: market.vault.toBase58(),
        balances: await market.collateralAndOutcomes(),
        reserves: {
          yes: pool.state.reserveYes.toString(),
          no: pool.state.reserveNo.toString(),
          lpShares: pool.state.totalLpShares.toString(),
        },
        position: await market.position(roles().trader),
      });
      return;
    }

    if (cmd === "quote") {
      const side = z.enum(["YES", "NO"]).parse(arg),
        spend = units(option ?? ""),
        slippage = z.coerce
          .number()
          .int()
          .min(0)
          .max(9999)
          .parse(extra ?? 100);
      const q = await desk.quote({
        wallet: roles().trader,
        marketId: manifest.marketId,
        outcome: side,
        spend: market.collateralAmount(spend),
        slippageBps: slippage,
      });
      print(q);
      const dest = pathResolve("evidence/prediction", market.identity.digest);
      mkdirSync(dest, { recursive: true });
      writeFileSync(
        join(dest, q.quoteId + ".quote.json"),
        JSON.stringify(q, null, 2),
        { flag: "wx" },
      );
      return;
    }
    if (cmd === "prepare") {
      const op = z
        .enum(["create", "fund", "buy", "resolve", "claim"])
        .parse(arg);
      const wallet = signer(op);
      const requestId = extra ?? "demo-" + op;
      let row;
      if (op === "buy" || op === "claim")
        row = await desk.prepare(wallet, op, requestId, option);
      else
        row = await store.prepare(
          hash([market.identity.digest, wallet, op]),
          requestId,
          { parameter: option ?? null },
          () =>
            op === "create"
              ? market.create()
              : op === "fund"
                ? market.fund(wallet, option ?? "")
                : market.resolution(wallet),
        );
      const p = JSON.parse(row.payload) as Preview;
      print({
        intentId: row.id,
        status: row.status,
        approvalDigest: hash([row.id, p]),
        preview: p,
        ...(op === "resolve"
          ? {
              calculation: resolve(spec, await rpc.chainTime(), wallet, false),
              datasetHash: spec.datasetHash,
            }
          : {}),
      });
      return;
    }
    if (cmd !== "broadcast" && cmd !== "retry")
      throw Error("Unknown lifecycle command");
    const row = store.get(arg!),
      p = JSON.parse(row.payload) as Preview;
    if (
      option !== hash([row.id, p]) ||
      p.market !== market.identity.market.toBase58() ||
      p.program !== manifest.programId ||
      p.network !== "devnet" ||
      p.signer !== signer(p.operation)
    )
      throw Error("Review the exact Devnet intent and approval digest");
    const retry = cmd === "retry";
    if (retry) {
      if (!row.signature || row.status !== "unknown")
        throw Error("No uncertain submission to retry");
    } else if (row.status !== "awaiting_signature")
      throw Error("Intent already submitted; reconcile original signature");
    const deadline = Date.parse(p.expiresAt);
    const buyExpired = () => p.operation === "buy" && deadline <= Date.now();
    if (
      buyExpired() ||
      (await rpc.height()) > p.transaction.lastValidBlockHeight ||
      deadline <= 1000 * (await rpc.chainTime())
    )
      throw Error("Preview expired; reconcile any previous submission");
    const tx = Transaction.from(
      Buffer.from(p.transaction.transactionBase64, "base64"),
    );
    if (
      tx.feePayer?.toBase58() !== p.signer ||
      tx.recentBlockhash !== p.transaction.blockhash ||
      tx.compileMessage().header.numRequiredSignatures !== 1
    )
      throw Error("Message or signer mismatch");
    const simulation = await rpc.simulateUnsigned(
      p.transaction.transactionBase64,
    );
    if (simulation.value.err !== null)
      throw Error("Final Devnet simulation failed");
    if (deadline <= 1000 * (await rpc.chainTime()) || buyExpired())
      throw Error("Preview expired during preflight");
    const key = readKey(p.operation);
    if (key.publicKey.toBase58() !== p.signer)
      throw Error("Wrong role keypair");
    tx.sign(key);
    const sig = utils.bytes.bs58.encode(tx.signature!);
    if (retry) {
      if (row.signature !== sig)
        throw Error("Retry must reproduce the same signature");
      const snapshot = store.get(row.id);
      if (!(await rpc.independentlyAbsent(sig)))
        throw Error(
          "OrbitFlare and public Devnet must both establish signature absence before retry",
        );
      store.allowRetry(snapshot);
      if (!store.retryLease(row.id, sig))
        throw Error("Stored observation or another attempt prevents retry");
    } else store.reserve(row.id, sig);
    try {
      const returned = await rpc.sendApprovedBytes(
        tx.serialize().toString("base64"),
        () => {
          if (buyExpired()) throw Error("Purchase quote expired");
        },
      );
      if (returned !== sig) throw Error("RPC signature mismatch");
      store.observed(row.id, "submitted", { signature: sig });
    } catch {
      report(store.get(row.id), p);
      return;
    } finally {
      store.finishAttempt(row.id);
    }
    for (let i = 0; i < 12; i++) {
      await new Promise((r) => setTimeout(r, 2000));
      const result = await reconcile(row.id, store, rpc, market);
      if (result.status === "confirmed" || result.status === "failed") {
        report(result, p);
        return;
      }
    }
    report(store.get(row.id), p);
  } finally {
    store.close();
  }
}
main().catch((e) => {
  console.error(
    e instanceof z.ZodError
      ? "Invalid arguments or configured values"
      : e instanceof Error
        ? e.message
        : "Operation failed",
  );
  process.exitCode = 2;
});
