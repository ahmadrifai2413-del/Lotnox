use super::*;

fn oracle() -> Oracle {
    Oracle {
        market: Pubkey::new_from_array([1; 32]),
        publisher: Pubkey::new_from_array([2; 32]),
        pending_publisher: None,
        price_atoms: 0,
        scale: PRICE_SCALE,
        unit: PriceUnit::UsdPerGpuHour,
        source: PriceSource::AdminTest,
        sequence: 0,
        slot: 0,
        unix_timestamp: 0,
        max_age_seconds: 60,
        bump: 255,
    }
}

fn clock(slot: u64, seconds: i64) -> Clock {
    Clock {
        slot,
        unix_timestamp: seconds,
        ..Clock::default()
    }
}

fn expect_error(result: Result<()>, name: &str) {
    let anchor_lang::error::Error::AnchorError(error) = result.unwrap_err() else {
        panic!("expected an Anchor error");
    };
    assert_eq!(error.error_name, name);
}

#[test]
fn publishes_expected_price_and_clock() {
    let mut oracle = oracle();
    oracle
        .publish(3_500_000, 1, &clock(10, 1_796_688_000))
        .unwrap();
    oracle
        .publish(3_800_000, 2, &clock(11, 1_796_688_000))
        .unwrap();
    assert_eq!(oracle.price_atoms, 3_800_000);
    assert_eq!(oracle.sequence, 2);
    assert_eq!(oracle.slot, 11);
    assert_eq!(oracle.unix_timestamp, 1_796_688_000);
}

#[test]
fn rejects_invalid_price_and_leaves_state_intact() {
    let mut oracle = oracle();
    expect_error(oracle.publish(0, 1, &clock(10, 100)), "InvalidPrice");
    expect_error(
        oracle.publish(MAX_PRICE_ATOMS + 1, 1, &clock(10, 100)),
        "InvalidPrice",
    );
    assert_eq!(oracle.sequence, 0);
    oracle.publish(MAX_PRICE_ATOMS, 1, &clock(10, 100)).unwrap();
}

#[test]
fn rejects_replay_gaps_same_slot_and_clock_regression() {
    let mut oracle = oracle();
    oracle.publish(3_500_000, 1, &clock(10, 100)).unwrap();
    for (sequence, slot, time) in [(1, 11, 101), (3, 11, 101), (2, 10, 101), (2, 11, 99)] {
        expect_error(
            oracle.publish(3_800_000, sequence, &clock(slot, time)),
            "OutOfOrderPrice",
        );
    }
    assert_eq!(
        (oracle.price_atoms, oracle.sequence, oracle.slot),
        (3_500_000, 1, 10)
    );
}

#[test]
fn freshness_checks_both_timestamp_and_slot() {
    let mut oracle = oracle();
    expect_error(oracle.require_fresh(&clock(1, 1)), "StaleOracle");
    oracle.publish(3_500_000, 1, &clock(10, 100)).unwrap();
    oracle.require_fresh(&clock(10, 100)).unwrap();
    oracle.require_fresh(&clock(11, 160)).unwrap();
    for (slot, time) in [(11, 161), (11, 99), (9, 100)] {
        expect_error(oracle.require_fresh(&clock(slot, time)), "StaleOracle");
    }
}

#[test]
fn checks_sequence_and_freshness_arithmetic_overflow() {
    let mut oracle = oracle();
    oracle.sequence = u64::MAX;
    expect_error(oracle.publish(1, 0, &clock(1, 1)), "ArithmeticOverflow");
    oracle.unix_timestamp = -1;
    expect_error(
        oracle.require_fresh(&clock(1, i64::MAX)),
        "ArithmeticOverflow",
    );
}

#[test]
fn rotation_requires_proposer_and_exact_pending_signer() {
    let admin = Pubkey::new_from_array([1; 32]);
    let successor = Pubkey::new_from_array([2; 32]);
    let outsider = Pubkey::new_from_array([3; 32]);
    let mut active = admin;
    let mut pending = None;
    let proposal = || AuthorityChange::Propose { successor };
    expect_error(
        change_authority(&mut active, &mut pending, admin, outsider, proposal()),
        "Unauthorized",
    );
    expect_error(
        change_authority(
            &mut active,
            &mut pending,
            admin,
            admin,
            AuthorityChange::Propose {
                successor: Pubkey::default(),
            },
        ),
        "InvalidAuthority",
    );
    change_authority(&mut active, &mut pending, admin, admin, proposal()).unwrap();
    assert_eq!(active, admin);
    assert_eq!(pending, Some(successor));
    expect_error(
        change_authority(
            &mut active,
            &mut pending,
            admin,
            outsider,
            AuthorityChange::Accept,
        ),
        "Unauthorized",
    );
    change_authority(
        &mut active,
        &mut pending,
        admin,
        successor,
        AuthorityChange::Accept,
    )
    .unwrap();
    assert_eq!((active, pending), (successor, None));
    expect_error(
        change_authority(
            &mut active,
            &mut pending,
            successor,
            successor,
            AuthorityChange::Accept,
        ),
        "Unauthorized",
    );
}

#[test]
fn allocated_space_covers_serialized_accounts_at_maximum_size() {
    let key = Pubkey::new_from_array([1; 32]);
    let config = Config {
        version: 1,
        admin: key,
        pending_admin: Some(key),
        bump: 1,
    };
    let market = Market {
        config: key,
        market_id: *H100_ID,
        venue: Some(VenueMarket {
            program: key,
            address: key,
            collateral_mint: key,
            collateral_decimals: 6,
        }),
        status: MarketStatus::Active,
        bump: 1,
    };
    let oracle = Oracle {
        pending_publisher: Some(key),
        ..oracle()
    };
    let mut serialized = Vec::new();
    config.try_serialize(&mut serialized).unwrap();
    assert_eq!(serialized.len(), 8 + Config::INIT_SPACE);
    serialized.clear();
    market.try_serialize(&mut serialized).unwrap();
    assert_eq!(serialized.len(), 8 + Market::INIT_SPACE);
    serialized.clear();
    oracle.try_serialize(&mut serialized).unwrap();
    assert_eq!(serialized.len(), 8 + Oracle::INIT_SPACE);
}

fn check_update_accounts(
    signer: Pubkey,
    is_signer: bool,
    oracle_address_override: Option<Pubkey>,
    oracle_owner: Pubkey,
) -> Result<()> {
    let (market_key, market_bump) = Pubkey::find_program_address(&[MARKET_SEED, H100_ID], &ID);
    let (oracle_key, oracle_bump) =
        Pubkey::find_program_address(&[ORACLE_SEED, market_key.as_ref()], &ID);
    let oracle_address = oracle_address_override.unwrap_or(oracle_key);
    let market = Market {
        config: Pubkey::find_program_address(&[CONFIG_SEED], &ID).0,
        market_id: *H100_ID,
        venue: None,
        status: MarketStatus::Paused,
        bump: market_bump,
    };
    let oracle = Oracle {
        market: market_key,
        bump: oracle_bump,
        ..oracle()
    };
    let mut market_data = Vec::new();
    let mut oracle_data = Vec::new();
    market.try_serialize(&mut market_data)?;
    oracle.try_serialize(&mut oracle_data)?;
    let (mut signer_lamports, mut market_lamports, mut oracle_lamports) = (1, 1, 1);
    let infos = [
        AccountInfo::new(
            &signer,
            is_signer,
            false,
            &mut signer_lamports,
            &mut [],
            &anchor_lang::system_program::ID,
            false,
            0,
        ),
        AccountInfo::new(
            &market_key,
            false,
            false,
            &mut market_lamports,
            &mut market_data,
            &ID,
            false,
            0,
        ),
        AccountInfo::new(
            &oracle_address,
            false,
            true,
            &mut oracle_lamports,
            &mut oracle_data,
            &oracle_owner,
            false,
            0,
        ),
    ];
    UpdatePrice::try_accounts(
        &ID,
        &mut infos.as_slice(),
        &[],
        &mut UpdatePriceBumps::default(),
        &mut std::collections::BTreeSet::new(),
    )
    .map(|_| ())
}

#[test]
fn validates_update_instruction_signer_pda_and_program_owner() {
    let publisher = oracle().publisher;
    let outsider = Pubkey::new_from_array([3; 32]);
    check_update_accounts(publisher, true, None, ID).unwrap();
    expect_error(
        check_update_accounts(publisher, false, None, ID),
        "AccountNotSigner",
    );
    expect_error(
        check_update_accounts(outsider, true, None, ID),
        "Unauthorized",
    );
    expect_error(
        check_update_accounts(publisher, true, Some(outsider), ID),
        "ConstraintSeeds",
    );
    expect_error(
        check_update_accounts(publisher, true, None, outsider),
        "AccountOwnedByWrongProgram",
    );
}
