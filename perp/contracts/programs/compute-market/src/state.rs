use anchor_lang::prelude::*;

use crate::errors::RegistryError;

pub const CONFIG_SEED: &[u8] = b"config";
pub const MARKET_SEED: &[u8] = b"market";
pub const ORACLE_SEED: &[u8] = b"oracle";
pub const H100_ID: &[u8; 9] = b"h100-perp";
pub const PRICE_SCALE: u8 = 6;
pub const MAX_PRICE_ATOMS: u64 = 1_000_000_000_000;
pub const MAX_FRESHNESS_SECONDS: u32 = 3_600;

#[account]
#[derive(InitSpace)]
pub struct Config {
    pub version: u8,
    pub admin: Pubkey,
    pub pending_admin: Option<Pubkey>,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct Market {
    pub config: Pubkey,
    pub market_id: [u8; 9],
    pub venue: Option<VenueMarket>,
    pub status: MarketStatus,
    pub bump: u8,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, InitSpace)]
pub struct VenueMarket {
    pub program: Pubkey,
    pub address: Pubkey,
    pub collateral_mint: Pubkey,
    pub collateral_decimals: u8,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, InitSpace)]
pub enum MarketStatus {
    Paused,
    Active,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, InitSpace)]
pub enum PriceUnit {
    UsdPerGpuHour,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, InitSpace)]
pub enum PriceSource {
    AdminTest,
}

#[derive(AnchorSerialize, AnchorDeserialize)]
pub enum AuthorityChange {
    Propose { successor: Pubkey },
    Accept,
}

#[account]
#[derive(InitSpace)]
pub struct Oracle {
    pub market: Pubkey,
    pub publisher: Pubkey,
    pub pending_publisher: Option<Pubkey>,
    pub price_atoms: u64,
    pub scale: u8,
    pub unit: PriceUnit,
    pub source: PriceSource,
    pub sequence: u64,
    pub slot: u64,
    pub unix_timestamp: i64,
    pub max_age_seconds: u32,
    pub bump: u8,
}

impl Oracle {
    pub(crate) fn publish(&mut self, price_atoms: u64, sequence: u64, clock: &Clock) -> Result<()> {
        require!(
            (1..=MAX_PRICE_ATOMS).contains(&price_atoms),
            RegistryError::InvalidPrice
        );
        let next_sequence = self
            .sequence
            .checked_add(1)
            .ok_or(RegistryError::ArithmeticOverflow)?;
        require!(
            sequence == next_sequence
                && clock.slot > self.slot
                && clock.unix_timestamp >= self.unix_timestamp,
            RegistryError::OutOfOrderPrice
        );
        self.price_atoms = price_atoms;
        self.sequence = sequence;
        self.slot = clock.slot;
        self.unix_timestamp = clock.unix_timestamp;
        Ok(())
    }

    pub(crate) fn require_fresh(&self, clock: &Clock) -> Result<()> {
        let age = clock
            .unix_timestamp
            .checked_sub(self.unix_timestamp)
            .ok_or(RegistryError::ArithmeticOverflow)?;
        require!(
            self.sequence != 0
                && self.price_atoms != 0
                && clock.slot >= self.slot
                && (0..=i64::from(self.max_age_seconds)).contains(&age),
            RegistryError::StaleOracle
        );
        Ok(())
    }
}
