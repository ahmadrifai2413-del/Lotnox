use anchor_lang::prelude::*;
use anchor_spl::token::Mint;

pub mod errors;
pub mod state;

use errors::RegistryError;
use state::*;

include!(concat!(env!("OUT_DIR"), "/program_id.rs"));

#[program]
pub mod compute_market {
    use super::*;

    pub fn initialize_config(ctx: Context<InitializeConfig>) -> Result<()> {
        ctx.accounts.config.set_inner(Config {
            version: 1,
            admin: ctx.accounts.authority.key(),
            pending_admin: None,
            bump: ctx.bumps.config,
        });
        Ok(())
    }

    pub fn create_market(ctx: Context<CreateMarket>) -> Result<()> {
        ctx.accounts.market.set_inner(Market {
            config: ctx.accounts.config.key(),
            market_id: *H100_ID,
            venue: None,
            status: MarketStatus::Paused,
            bump: ctx.bumps.market,
        });
        Ok(())
    }

    pub fn register_venue(ctx: Context<RegisterVenue>) -> Result<()> {
        let market = &mut ctx.accounts.market;
        require!(
            market.venue.is_none(),
            RegistryError::VenueAlreadyRegistered
        );
        require_keys_neq!(
            ctx.accounts.venue_program.key(),
            crate::ID,
            RegistryError::InvalidVenueMarket
        );
        let venue = VenueMarket {
            program: ctx.accounts.venue_program.key(),
            address: ctx.accounts.venue_market.key(),
            collateral_mint: ctx.accounts.collateral_mint.key(),
            collateral_decimals: ctx.accounts.collateral_mint.decimals,
        };
        emit!(VenueRegistered {
            market: market.key(),
            venue: venue.clone()
        });
        market.venue = Some(venue);
        Ok(())
    }

    pub fn initialize_oracle(ctx: Context<InitializeOracle>, max_age_seconds: u32) -> Result<()> {
        require!(
            (1..=MAX_FRESHNESS_SECONDS).contains(&max_age_seconds),
            RegistryError::InvalidMaxAge
        );
        let publisher = ctx.accounts.publisher.key();
        require_distinct_publisher(&ctx.accounts.config, publisher)?;
        ctx.accounts.oracle.set_inner(Oracle {
            market: ctx.accounts.market.key(),
            publisher,
            pending_publisher: None,
            price_atoms: 0,
            scale: PRICE_SCALE,
            unit: PriceUnit::UsdPerGpuHour,
            source: PriceSource::AdminTest,
            sequence: 0,
            slot: 0,
            unix_timestamp: 0,
            max_age_seconds,
            bump: ctx.bumps.oracle,
        });
        Ok(())
    }

    pub fn update_price(ctx: Context<UpdatePrice>, price_atoms: u64, sequence: u64) -> Result<()> {
        let oracle = &mut ctx.accounts.oracle;
        oracle.publish(price_atoms, sequence, &Clock::get()?)?;
        emit!(PriceUpdated {
            market: oracle.market,
            oracle: oracle.key(),
            authority: oracle.publisher,
            price_atoms: oracle.price_atoms,
            scale: oracle.scale,
            unit: oracle.unit,
            source: oracle.source,
            sequence: oracle.sequence,
            slot: oracle.slot,
            unix_timestamp: oracle.unix_timestamp,
        });
        Ok(())
    }

    pub fn set_market_status(ctx: Context<SetMarketStatus>, status: MarketStatus) -> Result<()> {
        if status == MarketStatus::Active {
            ctx.accounts.oracle.require_fresh(&Clock::get()?)?;
        }
        ctx.accounts.market.status = status;
        emit!(MarketStatusChanged {
            market: ctx.accounts.market.key(),
            status
        });
        Ok(())
    }

    pub fn rotate_authority(ctx: Context<RotateAuthority>, change: AuthorityChange) -> Result<()> {
        let signer = ctx.accounts.signer.key();
        let candidate = match &change {
            AuthorityChange::Propose { successor } => *successor,
            AuthorityChange::Accept => signer,
        };
        require_distinct_admin(&ctx.accounts.oracle, candidate)?;
        let config = &mut *ctx.accounts.config;
        let current_admin = config.admin;
        change_authority(
            &mut config.admin,
            &mut config.pending_admin,
            current_admin,
            signer,
            change,
        )
    }

    pub fn rotate_oracle_publisher(
        ctx: Context<RotateOraclePublisher>,
        change: AuthorityChange,
    ) -> Result<()> {
        let oracle = &mut *ctx.accounts.oracle;
        let signer = ctx.accounts.signer.key();
        let candidate = match &change {
            AuthorityChange::Propose { successor } => *successor,
            AuthorityChange::Accept => signer,
        };
        require_distinct_publisher(&ctx.accounts.config, candidate)?;
        change_authority(
            &mut oracle.publisher,
            &mut oracle.pending_publisher,
            ctx.accounts.config.admin,
            signer,
            change,
        )
    }
}

fn require_distinct_publisher(config: &Config, candidate: Pubkey) -> Result<()> {
    require!(
        candidate != config.admin && config.pending_admin != Some(candidate),
        RegistryError::InvalidAuthority
    );
    Ok(())
}

fn require_distinct_admin(account: &UncheckedAccount, candidate: Pubkey) -> Result<()> {
    let market = Pubkey::find_program_address(&[MARKET_SEED, H100_ID], &crate::ID).0;
    let oracle = Pubkey::find_program_address(&[ORACLE_SEED, market.as_ref()], &crate::ID).0;
    require_keys_eq!(account.key(), oracle, RegistryError::InvalidOracleAccount);
    require!(!account.executable, RegistryError::InvalidOracleAccount);
    if account.owner == &anchor_lang::system_program::ID && account.data_is_empty() {
        return Ok(());
    }

    require_keys_eq!(
        *account.owner,
        crate::ID,
        RegistryError::InvalidOracleAccount
    );
    let data = account.try_borrow_data()?;
    let oracle = Oracle::try_deserialize(&mut &data[..])?;
    require_keys_eq!(oracle.market, market, RegistryError::InvalidOracleAccount);
    require!(
        candidate != oracle.publisher && oracle.pending_publisher != Some(candidate),
        RegistryError::InvalidAuthority
    );
    Ok(())
}

fn change_authority(
    active: &mut Pubkey,
    pending: &mut Option<Pubkey>,
    proposer: Pubkey,
    signer: Pubkey,
    change: AuthorityChange,
) -> Result<()> {
    match change {
        AuthorityChange::Propose { successor } => {
            require_keys_eq!(signer, proposer, RegistryError::Unauthorized);
            require!(
                successor != Pubkey::default() && successor != *active,
                RegistryError::InvalidAuthority
            );
            *pending = Some(successor);
        }
        AuthorityChange::Accept => {
            require!(*pending == Some(signer), RegistryError::Unauthorized);
            *active = signer;
            *pending = None;
        }
    }
    Ok(())
}

#[derive(Accounts)]
pub struct InitializeConfig<'info> {
    #[account(mut)]
    pub authority: Signer<'info>,
    pub program: Program<'info, program::ComputeMarket>,
    #[account(
        constraint = program.programdata_address()? == Some(program_data.key()) @ RegistryError::WrongProgramData,
        constraint = program_data.upgrade_authority_address == Some(authority.key()) @ RegistryError::Unauthorized,
    )]
    pub program_data: Account<'info, ProgramData>,
    #[account(init, payer = authority, space = 8 + Config::INIT_SPACE, seeds = [CONFIG_SEED], bump)]
    pub config: Account<'info, Config>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct CreateMarket<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump, has_one = admin @ RegistryError::Unauthorized)]
    pub config: Account<'info, Config>,
    #[account(init, payer = admin, space = 8 + Market::INIT_SPACE, seeds = [MARKET_SEED, H100_ID], bump)]
    pub market: Account<'info, Market>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct RegisterVenue<'info> {
    pub admin: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump, has_one = admin @ RegistryError::Unauthorized)]
    pub config: Account<'info, Config>,
    #[account(mut, seeds = [MARKET_SEED, H100_ID], bump = market.bump, has_one = config)]
    pub market: Account<'info, Market>,
    /// CHECK: The registry checks executable status. Venue ABI and market layout are verified off-chain.
    #[account(executable)]
    pub venue_program: UncheckedAccount<'info>,
    /// CHECK: The registry checks the account belongs to the executable venue and is market data.
    #[account(owner = venue_program.key() @ RegistryError::InvalidVenueMarket,
        constraint = !venue_market.executable && !venue_market.data_is_empty() @ RegistryError::InvalidVenueMarket)]
    pub venue_market: UncheckedAccount<'info>,
    pub collateral_mint: Account<'info, Mint>,
}

#[derive(Accounts)]
pub struct InitializeOracle<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    pub publisher: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump, has_one = admin @ RegistryError::Unauthorized)]
    pub config: Account<'info, Config>,
    #[account(seeds = [MARKET_SEED, H100_ID], bump = market.bump, has_one = config)]
    pub market: Account<'info, Market>,
    #[account(init, payer = admin, space = 8 + Oracle::INIT_SPACE, seeds = [ORACLE_SEED, market.key().as_ref()], bump)]
    pub oracle: Account<'info, Oracle>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct UpdatePrice<'info> {
    pub publisher: Signer<'info>,
    #[account(seeds = [MARKET_SEED, H100_ID], bump = market.bump)]
    pub market: Account<'info, Market>,
    #[account(mut, seeds = [ORACLE_SEED, market.key().as_ref()], bump = oracle.bump,
        has_one = market, has_one = publisher @ RegistryError::Unauthorized)]
    pub oracle: Account<'info, Oracle>,
}

#[derive(Accounts)]
pub struct SetMarketStatus<'info> {
    pub admin: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump, has_one = admin @ RegistryError::Unauthorized)]
    pub config: Account<'info, Config>,
    #[account(mut, seeds = [MARKET_SEED, H100_ID], bump = market.bump, has_one = config)]
    pub market: Account<'info, Market>,
    #[account(seeds = [ORACLE_SEED, market.key().as_ref()], bump = oracle.bump, has_one = market)]
    pub oracle: Account<'info, Oracle>,
}

#[derive(Accounts)]
pub struct RotateAuthority<'info> {
    pub signer: Signer<'info>,
    #[account(mut, seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Account<'info, Config>,
    /// CHECK: The handler requires the canonical H100 oracle PDA and validates its owner and data if initialized.
    pub oracle: UncheckedAccount<'info>,
}

#[derive(Accounts)]
pub struct RotateOraclePublisher<'info> {
    pub signer: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Account<'info, Config>,
    #[account(seeds = [MARKET_SEED, H100_ID], bump = market.bump, has_one = config)]
    pub market: Account<'info, Market>,
    #[account(mut, seeds = [ORACLE_SEED, market.key().as_ref()], bump = oracle.bump, has_one = market)]
    pub oracle: Account<'info, Oracle>,
}

#[event]
pub struct PriceUpdated {
    pub market: Pubkey,
    pub oracle: Pubkey,
    pub authority: Pubkey,
    pub price_atoms: u64,
    pub scale: u8,
    pub unit: PriceUnit,
    pub source: PriceSource,
    pub sequence: u64,
    pub slot: u64,
    pub unix_timestamp: i64,
}

#[event]
pub struct MarketStatusChanged {
    pub market: Pubkey,
    pub status: MarketStatus,
}

#[event]
pub struct VenueRegistered {
    pub market: Pubkey,
    pub venue: VenueMarket,
}

#[cfg(test)]
mod tests;
