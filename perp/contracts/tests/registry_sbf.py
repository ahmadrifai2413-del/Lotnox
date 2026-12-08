"""Execute the compiled registry ELF in LiteSVM. All keys, accounts and clock changes are local."""

import json
import os
import struct
import unittest
from pathlib import Path

from solders.account import Account
from solders.clock import Clock
from solders.instruction import AccountMeta, Instruction
from solders.keypair import Keypair
from solders.litesvm import LiteSVM
from solders.message import Message
from solders.pubkey import Pubkey
from solders.transaction import VersionedTransaction
from solders.transaction_metadata import FailedTransactionMetadata, TransactionMetadata


ROOT = Path(__file__).resolve().parents[2]
PRIVATE = Path(os.environ.get("COMPUTE_MARKET_PRIVATE_DIR", ROOT / ".tools/a2/private"))
ELF = Path(os.environ.get("COMPUTE_MARKET_SBF", PRIVATE / "compute_market.so"))
IDL = json.loads((ROOT / "src/generated/compute_market.json").read_text(encoding="utf-8"))
PROGRAM = Pubkey.from_string(IDL["address"])
LOADER = Pubkey.from_string("BPFLoaderUpgradeab1e11111111111111111111111")
TOKEN = Pubkey.from_string("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA")
SYSTEM = Pubkey.default()
PROGRAM_DATA = Pubkey.find_program_address([bytes(PROGRAM)], LOADER)[0]
CONFIG = Pubkey.find_program_address([b"config"], PROGRAM)[0]
MARKET = Pubkey.find_program_address([b"market", b"h100-perp"], PROGRAM)[0]
ORACLE = Pubkey.find_program_address([b"oracle", bytes(MARKET)], PROGRAM)[0]
INSTRUCTIONS = {instruction["name"]: instruction for instruction in IDL["instructions"]}
ACCOUNTS = {account["name"]: bytes(account["discriminator"]) for account in IDL["accounts"]}
FIXTURE_TIME = 1_796_688_000


class RegistrySbfTests(unittest.TestCase):
    def setUp(self):
        self.payer, self.admin, self.publisher, self.outsider, self.successor = (
            Keypair.from_seed(bytes([seed]) * 32) for seed in range(1, 6)
        )
        self.svm = LiteSVM()
        self.svm.add_program_with_loader(PROGRAM, ELF.read_bytes(), LOADER)
        for keypair in (self.payer, self.admin, self.publisher, self.outsider, self.successor):
            self.assertIsInstance(self.svm.airdrop(keypair.pubkey(), 1_000_000_000), TransactionMetadata)

        program = self.svm.get_account(PROGRAM)
        self.assertTrue(program.executable)
        self.assertEqual(program.owner, LOADER)
        self.assertEqual(program.data, struct.pack("<I", 2) + bytes(PROGRAM_DATA))
        # LiteSVM loads the real ELF and reserves ProgramData. Set the local test upgrade authority.
        program_data = self.svm.get_account(PROGRAM_DATA)
        self.assertEqual(program_data.owner, LOADER)
        self.assertEqual(program_data.data[:4], struct.pack("<I", 3))
        data = bytearray(program_data.data)
        data[12:45] = b"\1" + bytes(self.admin.pubkey())
        self.svm.set_account(PROGRAM_DATA, Account(program_data.lamports, bytes(data), LOADER))
        self.clock(10, FIXTURE_TIME)

    def clock(self, slot, timestamp):
        self.svm.set_clock(Clock(slot, timestamp, 0, 0, timestamp))

    def transaction(self, name, keys, data=b"", signers=(), unsigned=()):
        layout = INSTRUCTIONS[name]
        metas = [AccountMeta(keys[account["name"]], account.get("signer", False) and account["name"] not in unsigned,
                             account.get("writable", False)) for account in layout["accounts"]]
        ix = Instruction(PROGRAM, bytes(layout["discriminator"]) + data, metas)
        self.svm.expire_blockhash()
        message = Message.new_with_blockhash([ix], self.payer.pubkey(), self.svm.latest_blockhash())
        return self.svm.send_transaction(VersionedTransaction(message, [self.payer, *signers]))

    def success(self, result):
        self.assertIsInstance(result, TransactionMetadata, repr(result))

    def rejected(self, result, reason):
        self.assertIsInstance(result, FailedTransactionMetadata, repr(result))
        self.assertIn(reason, "\n".join(result.meta().logs()))

    def config(self, authority=None, data=PROGRAM_DATA, config=CONFIG):
        signer = authority or self.admin
        return self.transaction("initialize_config", {"authority": signer.pubkey(), "program": PROGRAM,
            "program_data": data, "config": config, "system_program": SYSTEM}, signers=(signer,))

    def market(self, authority=None, market=MARKET):
        signer = authority or self.admin
        return self.transaction("create_market", {"admin": signer.pubkey(), "config": CONFIG,
            "market": market, "system_program": SYSTEM}, signers=(signer,))

    def init_oracle(self, publisher=None, age=60, oracle=ORACLE, sign_publisher=True):
        publisher = publisher or self.publisher
        signers = [self.admin]
        if sign_publisher and publisher.pubkey() != self.admin.pubkey():
            signers.append(publisher)
        return self.transaction("initialize_oracle", {"admin": self.admin.pubkey(), "publisher": publisher.pubkey(),
            "config": CONFIG, "market": MARKET, "oracle": oracle, "system_program": SYSTEM},
            struct.pack("<I", age), signers, () if sign_publisher else ("publisher",))

    def price(self, atoms, sequence, publisher=None, oracle=ORACLE, sign_publisher=True):
        publisher = publisher or self.publisher
        return self.transaction("update_price", {"publisher": publisher.pubkey(), "market": MARKET, "oracle": oracle},
            struct.pack("<QQ", atoms, sequence), (publisher,) if sign_publisher else (),
            () if sign_publisher else ("publisher",))

    def status(self, active, admin=None):
        admin = admin or self.admin
        return self.transaction("set_market_status", {"admin": admin.pubkey(), "config": CONFIG,
            "market": MARKET, "oracle": ORACLE}, bytes([active]), (admin,))

    def rotate(self, signer, successor=None, publisher=False, oracle=ORACLE):
        keys = {"signer": signer.pubkey(), "config": CONFIG, "oracle": oracle}
        if publisher:
            keys["market"] = MARKET
        change = b"\0" + bytes(successor.pubkey()) if successor else b"\1"
        return self.transaction("rotate_oracle_publisher" if publisher else "rotate_authority", keys, change, (signer,))

    def accounts_ready(self):
        self.success(self.config())
        self.success(self.market())
        self.success(self.init_oracle())

    def account_data(self, address, name, size):
        account = self.svm.get_account(address)
        self.assertEqual(account.owner, PROGRAM)
        self.assertEqual(len(account.data), size)
        self.assertEqual(account.data[:8], ACCOUNTS[name])
        return account.data

    def observation(self):
        data = self.account_data(ORACLE, "Oracle", 145)
        start = 73 + 32 * data[72]  # optional pending publisher
        price, scale, unit, source, sequence, slot, timestamp, max_age = struct.unpack_from("<QBBBQQqI", data, start)
        self.assertEqual((scale, unit, source, max_age), (6, 0, 0, 60))
        return price, sequence, slot, timestamp

    def test_initialize_and_reject_duplicate(self):
        self.success(self.config())
        data = self.account_data(CONFIG, "Config", 75)
        self.assertEqual(data[8:41], b"\1" + bytes(self.admin.pubkey()))
        self.rejected(self.config(), "already in use")
        self.assertEqual(data, self.svm.get_account(CONFIG).data)

    def test_initializer_authority_pda_and_substituted_program_data(self):
        self.rejected(self.config(self.outsider), "Unauthorized")
        alternate = self.outsider.pubkey()
        data = self.svm.get_account(PROGRAM_DATA)
        self.svm.set_account(alternate, Account(data.lamports, data.data[:45], LOADER))
        self.rejected(self.config(data=alternate), "WrongProgramData")
        self.rejected(self.config(data=self.publisher.pubkey()), "AccountOwnedByWrongProgram")
        self.rejected(self.config(config=self.successor.pubkey()), "ConstraintSeeds")
        self.assertIsNone(self.svm.get_account(CONFIG))

    def test_market_creation_status_and_admin_constraints(self):
        self.success(self.config())
        self.rejected(self.market(self.outsider), "Unauthorized")
        self.rejected(self.market(market=self.outsider.pubkey()), "ConstraintSeeds")
        self.success(self.market())
        data = self.account_data(MARKET, "Market", 149)
        self.assertEqual(data[8:51], bytes(CONFIG) + b"h100-perp\0\0")
        self.rejected(self.market(), "already in use")

    def test_oracle_init_checks_age_signers_and_pda(self):
        self.success(self.config())
        self.success(self.market())
        for age in (0, 3601):
            self.rejected(self.init_oracle(age=age), "InvalidMaxAge")
        self.rejected(self.init_oracle(self.admin), "InvalidAuthority")
        self.rejected(self.init_oracle(sign_publisher=False), "AccountNotSigner")
        self.rejected(self.init_oracle(oracle=self.outsider.pubkey()), "ConstraintSeeds")
        self.success(self.init_oracle())
        self.assertEqual(self.observation(), (0, 0, 0, 0))

    def test_price_signers_ownership_substitution_and_bounds(self):
        self.accounts_ready()
        self.rejected(self.price(3_500_000, 1, self.outsider), "Unauthorized")
        self.rejected(self.price(3_500_000, 1, sign_publisher=False), "AccountNotSigner")
        account = self.svm.get_account(ORACLE)
        self.svm.set_account(self.outsider.pubkey(), account)
        self.rejected(self.price(3_500_000, 1, oracle=self.outsider.pubkey()), "ConstraintSeeds")
        self.svm.set_account(ORACLE, Account(account.lamports, account.data, SYSTEM))
        self.rejected(self.price(3_500_000, 1), "AccountOwnedByWrongProgram")
        self.svm.set_account(ORACLE, account)
        for value in (0, 1_000_000_000_001):
            self.rejected(self.price(value, 1), "InvalidPrice")
        self.success(self.price(1_000_000_000_000, 1))
        self.assertEqual(self.observation(), (1_000_000_000_000, 1, 10, FIXTURE_TIME))

    def test_sequence_slot_timestamp_freshness_and_pause(self):
        self.accounts_ready()
        self.rejected(self.status(True), "StaleOracle")
        self.success(self.price(3_500_000, 1))
        self.rejected(self.price(3_800_000, 2), "OutOfOrderPrice")
        self.clock(11, FIXTURE_TIME - 1)
        self.rejected(self.price(3_800_000, 2), "OutOfOrderPrice")
        self.clock(11, FIXTURE_TIME)
        self.rejected(self.price(3_500_000, 1), "OutOfOrderPrice")
        self.rejected(self.price(3_800_000, 3), "OutOfOrderPrice")
        self.success(self.price(3_800_000, 2))
        self.assertEqual(self.observation(), (3_800_000, 2, 11, FIXTURE_TIME))
        self.rejected(self.status(True, self.outsider), "Unauthorized")
        self.clock(12, FIXTURE_TIME + 60)
        self.success(self.status(True))
        self.assertEqual(self.svm.get_account(MARKET).data[50], 1)
        self.clock(13, FIXTURE_TIME + 61)
        self.success(self.status(False))
        self.rejected(self.status(True), "StaleOracle")
        self.assertEqual(self.svm.get_account(MARKET).data[50], 0)

    def test_program_arithmetic_overflow_reverts_state(self):
        self.accounts_ready()
        self.success(self.price(3_500_000, 1))
        account = self.svm.get_account(ORACLE)
        data = bytearray(account.data)
        struct.pack_into("<Q", data, 84, 2**64 - 1)
        self.svm.set_account(ORACLE, Account(account.lamports, bytes(data), PROGRAM))
        self.clock(11, FIXTURE_TIME)
        self.rejected(self.price(3_800_000, 0), "ArithmeticOverflow")
        self.assertEqual(self.svm.get_account(ORACLE).data, bytes(data))
        self.clock(12, -(2**63))
        self.rejected(self.status(True), "ArithmeticOverflow")

    def test_two_step_rotations_preserve_active_and_pending_role_separation(self):
        self.accounts_ready()
        self.rejected(self.rotate(self.outsider, self.successor), "Unauthorized")
        self.rejected(self.rotate(self.admin, self.publisher), "InvalidAuthority")
        self.rejected(self.rotate(self.admin, self.successor, oracle=self.outsider.pubkey()), "InvalidOracleAccount")
        self.success(self.rotate(self.admin, self.successor))
        self.rejected(self.rotate(self.admin, self.successor, publisher=True), "InvalidAuthority")
        self.rejected(self.rotate(self.outsider), "Unauthorized")
        self.success(self.rotate(self.successor))
        self.rejected(self.rotate(self.admin, self.outsider, publisher=True), "Unauthorized")
        self.success(self.rotate(self.successor, self.outsider, publisher=True))
        self.rejected(self.rotate(self.successor, self.outsider), "InvalidAuthority")
        self.rejected(self.rotate(self.publisher, publisher=True), "Unauthorized")
        self.success(self.rotate(self.outsider, publisher=True))
        self.rejected(self.price(3_500_000, 1), "Unauthorized")
        self.success(self.price(3_500_000, 1, self.outsider))

    def test_admin_can_rotate_before_oracle_initialization(self):
        self.success(self.config())
        self.success(self.rotate(self.admin, self.successor))
        self.success(self.rotate(self.successor))
        self.success(self.market(self.successor))

    def test_registry_checks_venue_owner_and_initialized_mint(self):
        self.accounts_ready()
        venue = self.outsider.pubkey()
        mint = self.successor.pubkey()
        mint_bytes = struct.pack("<I32sQBBI32s", 0, bytes(32), 0, 6, 1, 0, bytes(32))
        self.svm.set_account(venue, Account(1_000_000_000, b"venue fixture", TOKEN))
        self.svm.set_account(mint, Account(1_000_000_000, mint_bytes, SYSTEM))
        keys = {"admin": self.admin.pubkey(), "config": CONFIG, "market": MARKET,
            "venue_program": SYSTEM, "venue_market": venue, "collateral_mint": mint}
        def register():
            return self.transaction("register_venue", keys, signers=(self.admin,))
        self.rejected(register(), "AccountOwnedByWrongProgram")
        self.svm.set_account(mint, Account(1_000_000_000, mint_bytes, TOKEN))
        self.rejected(register(), "InvalidVenueMarket")
        self.svm.set_account(venue, Account(1_000_000_000, b"venue fixture", SYSTEM))
        self.success(register())
        self.assertEqual(self.svm.get_account(MARKET).data[49:148],
            b"\1" + bytes(SYSTEM) + bytes(venue) + bytes(mint) + b"\6\0")
        self.rejected(register(), "VenueAlreadyRegistered")


if __name__ == "__main__":
    unittest.main(verbosity=2)
