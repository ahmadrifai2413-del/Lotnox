import { PROTOCOL_DAO } from "@pm-amm/sdk";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { PublicKey } from "@solana/web3.js";
import { z } from "zod";
import { manifest as m } from "./manifest";
import { Rpc } from "../rpc/client";
import { blocked } from "../api/errors";
export const tokenData = z.object({
  parsed: z.object({
    type: z.literal("account"),
    info: z.object({
      owner: z.string(),
      mint: z.string(),
      tokenAmount: z.object({
        amount: z.string().regex(/^(0|[1-9]\d*)$/),
        decimals: z.int(),
      }),
    }),
  }),
});
export interface PredictionAdapter {
  readonly mode: "devnet";
  verifyDeployment(): Promise<Deployment>;
}
type Deployment = {
  programSlot: number;
  mintSlot: number;
  dao: string;
  daoAccountOwner: string | null;
  daoTokenAccount: string;
  daoTokenAccountSlot: number;
  decimals: number;
};
export class PredictDevnet implements PredictionAdapter {
  readonly mode = "devnet";
  constructor(private rpc: Rpc) {}
  async verifyDeployment(): Promise<Deployment> {
    const dao = PROTOCOL_DAO.toBase58();
    if (dao !== m.dao) throw blocked("DAO differs from pinned SDK");
    const ata = getAssociatedTokenAddressSync(
      new PublicKey(m.collateralMint),
      PROTOCOL_DAO,
      true,
    ).toBase58();
    if (ata !== m.daoTokenAccount)
      throw blocked("DAO token account differs from the deployment manifest");
    const [program, mint, recipient, authority] = await Promise.all([
      this.rpc.owned(m.programId, m.programOwner, true),
      this.rpc.owned(m.collateralMint, m.tokenProgram),
      this.rpc.owned(ata, m.tokenProgram),
      this.rpc.getAccount(dao),
    ]);
    const mintData = z
      .object({
        parsed: z.object({
          type: z.literal("mint"),
          info: z.object({
            decimals: z.literal(m.collateralDecimals),
            isInitialized: z.literal(true),
          }),
        }),
      })
      .safeParse(mint.value.data);
    const token = tokenData.safeParse(recipient.value.data);
    if (
      !mintData.success ||
      !token.success ||
      token.data.parsed.info.owner !== dao ||
      token.data.parsed.info.mint !== m.collateralMint ||
      token.data.parsed.info.tokenAmount.decimals !== m.collateralDecimals
    )
      throw blocked("PREDICT collateral or DAO token account mismatch");
    return {
      programSlot: program.context.slot,
      mintSlot: mint.context.slot,
      dao,
      daoAccountOwner: authority.value?.owner ?? null,
      daoTokenAccount: ata,
      daoTokenAccountSlot: recipient.context.slot,
      decimals: mintData.data.parsed.info.decimals,
    };
  }
}
