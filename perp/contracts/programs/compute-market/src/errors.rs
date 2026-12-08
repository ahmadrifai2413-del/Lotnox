use anchor_lang::prelude::*;

#[error_code]
pub enum RegistryError {
    #[msg("Signer is not authorized for this instruction")]
    Unauthorized,
    #[msg("ProgramData does not match the deployed program")]
    WrongProgramData,
    #[msg("Authority must be nonzero and distinct from the current authority")]
    InvalidAuthority,
    #[msg("Venue has already been registered")]
    VenueAlreadyRegistered,
    #[msg("Venue market owner or executable status is invalid")]
    InvalidVenueMarket,
    #[msg("Oracle price must be positive and within the published range")]
    InvalidPrice,
    #[msg("Expected the next sequence and a later slot with a nondecreasing timestamp")]
    OutOfOrderPrice,
    #[msg("Oracle price is missing or stale")]
    StaleOracle,
    #[msg("Freshness limit is outside the allowed range")]
    InvalidMaxAge,
    #[msg("Checked arithmetic overflow")]
    ArithmeticOverflow,
    #[msg("Expected the canonical H100 oracle account or its uninitialized PDA")]
    InvalidOracleAccount,
}
