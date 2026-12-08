use std::{env, fs, path::Path};

fn main() {
    println!("cargo:rerun-if-env-changed=COMPUTE_MARKET_PROGRAM_ID");
    let host_tests = env::var_os("CARGO_FEATURE_HOST_TESTS").is_some();
    let sbf = env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("solana")
        || matches!(
            env::var("CARGO_CFG_TARGET_ARCH").as_deref(),
            Ok("bpf" | "sbf")
        );
    if host_tests && (sbf || env::var_os("CARGO_FEATURE_IDL_BUILD").is_some()) {
        panic!("host-tests cannot be used for SBF or IDL builds");
    }

    // SHA-256 of a public label, used as identity only in host unit tests.
    let program_id = if host_tests {
        "EAFPnorovEWbRpFC6rjFDA31ppkSVeHovxHhby2sXDqQ".to_owned()
    } else {
        env::var("COMPUTE_MARKET_PROGRAM_ID").expect("set the public ID from the program keypair")
    };
    assert!(
        (32..=44).contains(&program_id.len())
            && program_id.bytes().all(|b| {
                b"123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz".contains(&b)
            }),
        "COMPUTE_MARKET_PROGRAM_ID must be base58"
    );
    let out_dir = env::var_os("OUT_DIR").expect("Cargo sets OUT_DIR");
    fs::write(
        Path::new(&out_dir).join("program_id.rs"),
        format!("declare_id!(\"{program_id}\");\n"),
    )
    .expect("write generated program identity");
}
