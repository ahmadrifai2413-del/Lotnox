import { utils } from "@anchor-lang/core";
import { TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { SWAP_FEE_BPS } from "@pm-amm/sdk";
import { Transaction } from "@solana/web3.js";
import { z } from "zod";
import { address } from "../api/contracts";
import { blocked } from "../api/errors";
const parsed = z.object({
  programId: z.string(),
  parsed: z.object({
    type: z.string(),
    info: z.record(z.string(), z.unknown()),
  }),
});
const compiled = z.object({
  programIdIndex: z.int(),
  accounts: z.array(z.int()),
  data: z.string(),
});
const addressed = z.object({
  programId: address,
  accounts: z.array(address),
  data: z.string(),
});
const binary = z.union([compiled, addressed]);
const tokenProgram = TOKEN_PROGRAM_ID.toBase58();

export function buyFill(
  instructions: unknown[],
  transaction: Transaction,
  accounts: {
    input: string;
    output: string;
    mint: string;
    vault: string;
    dao: string;
    creator: string;
  },
  spend: bigint,
) {
  const keys = transaction
    .compileMessage()
    .accountKeys.map((p) => p.toBase58());
  let minted = 0n;
  const paid = new Map<string, bigint>();
  for (const value of instructions) {
    let kind: string, source: unknown, to: unknown, atoms: bigint;
    const p = parsed.safeParse(value);
    if (p.success) {
      if (p.data.programId !== tokenProgram) continue;
      const { type, info } = p.data.parsed;
      if (type !== "transfer" && type !== "mintTo") continue;
      kind = type;
      source = type === "transfer" ? info.source : info.mint;
      to = type === "transfer" ? info.destination : info.account;
      atoms = BigInt(z.string().regex(/^\d+$/).parse(info.amount));
    } else {
      const ix = binary.parse(value);
      const programId =
        "programId" in ix ? ix.programId : keys[ix.programIdIndex];
      if (programId !== tokenProgram) continue;
      const b = Buffer.from(utils.bytes.bs58.decode(ix.data));
      if (b.length !== 9 || (b[0] !== 3 && b[0] !== 7)) continue;
      kind = b[0] === 7 ? "mintTo" : "transfer";
      const [from, destination] =
        "programId" in ix
          ? ix.accounts
          : ix.accounts.map((index) => keys[index]);
      if (
        !from ||
        !destination ||
        !keys.includes(from) ||
        !keys.includes(destination)
      )
        throw blocked(
          "Simulation token instruction references unexpected accounts",
        );
      source = from;
      to = destination;
      atoms = b.readBigUInt64LE(1);
    }
    if (kind === "mintTo" && source === accounts.mint && to === accounts.output)
      minted += atoms;
    if (
      kind === "transfer" &&
      source === accounts.input &&
      typeof to === "string"
    )
      paid.set(to, (paid.get(to) ?? 0n) + atoms);
  }
  const fee = (spend * BigInt(SWAP_FEE_BPS)) / 10000n;
  if (
    minted <= 0n ||
    (paid.get(accounts.dao) ?? 0n) !== fee / 2n ||
    (paid.get(accounts.creator) ?? 0n) !== fee - fee / 2n ||
    paid.get(accounts.vault) !== spend - fee ||
    [...paid.values()].reduce((a, b) => a + b, 0n) !== spend
  )
    throw blocked(
      "Simulation did not establish the expected mint, debit and fee split",
    );
  return { minted, fee };
}
