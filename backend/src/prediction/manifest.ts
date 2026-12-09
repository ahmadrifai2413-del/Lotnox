import { z } from "zod";
import { PublicKey } from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { address, ScaledSchema } from "../api/contracts";
import document from "../../manifests/h100-predict.devnet.json";
export const ManifestSchema = z.strictObject({
  network: z.literal("devnet"),
  marketId: z.literal("h100-yes-no"),
  programId: z.literal("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y"),
  programOwner: z.literal("BPFLoaderUpgradeab1e11111111111111111111111"),
  executable: z.literal(true),
  sdkVersion: z.literal("0.2.0"),
  sdkCommit: z.literal("b1dbaa7ac04665d6f0c4cb1fb3aef0c704c7283d"),
  dao: z.literal("4qXyczAr5DuBVaHUwmZT5Xt6hgQ6RwqBYcFGtrv8QEph"),
  daoTokenAccount: address,
  configurationAccount: address.nullable(),
  marketAddress: address.nullable(),
  collateralMint: z.literal("3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ"),
  collateralDecimals: z.literal(6),
  tokenProgram: z.literal("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"),
  priceScale: z.int().nonnegative().nullable(),
  priceTick: ScaledSchema.nullable(),
  sizeStep: ScaledSchema.nullable(),
  contractMultiplier: ScaledSchema.nullable(),
  priceUnit: z.string().min(1).nullable(),
  quantityUnit: z.string().min(1).nullable(),
  quoteDirection: z.string().min(1).nullable(),
  formula: z.string().min(1).nullable(),
  oracle: address.nullable(),
  maxAgeSeconds: z.int().nonnegative().nullable(),
  matcher: address.nullable(),
  keeper: address.nullable(),
  settlementDenomination: z.literal("mUSDC"),
  yesMint: address.nullable(),
  noMint: address.nullable(),
  marketAuthority: address.nullable(),
  endTs: z.iso.datetime().nullable(),
  rules: z.string().min(1).nullable(),
  datasetId: z.string().min(1).nullable(),
  datasetHash: z.string().min(1).nullable(),
  dataKind: z.string().min(1).nullable(),
  fee: z.strictObject({
    usdcLegBps: z.literal(200),
    outcomeToOutcomeBps: z.literal(0),
    daoShareBps: z.literal(5000),
  }),
  verificationStatus: z.literal("program_and_mint_verified_market_pending"),
  verifiedSlot: z.int().nonnegative(),
});
export const manifest = ManifestSchema.parse(document);

export type PredictionCollateral = {
  mint: string;
  symbol: "mUSDC" | "LOTNOX-TEST";
  daoTokenAccount: string;
};
export const officialCollateral: PredictionCollateral = {
  mint: manifest.collateralMint,
  symbol: "mUSDC",
  daoTokenAccount: manifest.daoTokenAccount,
};
export function predictionCollateral(
  demoCollateralMint?: string,
): PredictionCollateral {
  if (!demoCollateralMint) return officialCollateral;
  const mint = address
    .refine((value) => value !== manifest.collateralMint)
    .parse(demoCollateralMint);
  return {
    mint,
    symbol: "LOTNOX-TEST",
    daoTokenAccount: getAssociatedTokenAddressSync(
      new PublicKey(mint),
      new PublicKey(manifest.dao),
      true,
    ).toBase58(),
  };
}
