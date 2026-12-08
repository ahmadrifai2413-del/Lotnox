# Compute Market — PRD Developer B
## Backend API + PREDICT + Hedge Calculator

**Turunan dari Compute Market PRD v1.4 (8 Desember 2026).** Edisi tim 3 developer / kontrak integrasi v1.0. Dokumen mandiri untuk Codex; bukan pengganti PRD produk asli. Ketentuan tambahan tim ditandai terpisah. Deadline menurut PRD asli: Rabu, 9 Desember 2026 pukul 04.00 WIB; belum diverifikasi ulang.

## 1. Ringkasan produk

Compute Market adalah tempat untuk mengambil posisi **long atau short terhadap harga acuan sewa GPU H100** di Solana. Tim AI yang memperkirakan kebutuhan GPU bisa memakai kalkulator untuk melihat apakah hasil posisi membantu menutup kenaikan tagihan sewa mereka. Trader bisa memahami indeks dan biaya sebelum membuka posisi.

**H100 Perp adalah fitur utama.** Pengguna bisa membuka posisi, melihat perubahan nilainya, dan menutupnya. **H100 YES/NO lewat PREDICT adalah fitur kedua.** Pengguna memilih hasil pada satu ambang harga, membeli token, dan mengklaim setelah hasil ditetapkan. Kalkulator menghubungkan dua instrumen tersebut dengan satu pertanyaan pengguna: “Kalau tarif GPU naik, berapa selisih tagihan yang masih harus gue tanggung?”

> **Pitch:** Trade H100 rental prices on Solana and see what your position means for your next GPU bill.

## 2. Scope dan ownership

B bertanggung jawab atas PREDICT YES/NO, kalkulator tagihan, RPC relay OrbitFlare/Helius, transaction lifecycle dan Fastify API termasuk route perp melalui adapter mock sampai integrasi. Semua implementasi di `backend/`, termasuk `src/`, `scripts/`, `manifests/`, `evidence/`, `tests/`. Custom smart contract milik A; B hanya mengonsumsi client A saat integrasi. Tidak perlu menunggu A. Frontend dikerjakan F secara paralel; AI P2 dan PostgreSQL/Prisma bukan target backend hackathon ini; database tidak diwajibkan PRD, gunakan penyimpanan intent persisten minimal jika diperlukan. Fastify dan pilihan folder adalah rancangan tim.

| Prioritas | Deliverable |
|---|---|
| **P0 · Kalkulator tagihan** | Input jam H100, tarif provider awal dan skenario tarif baru. Tampilkan perubahan tagihan, estimasi hasil posisi, biaya, dan sisa selisih. Penawaran reservasi menjadi pembanding opsional. |
| **P1 · H100 YES/NO** | Satu pasar ambang H100 lewat PREDICT, dengan kuotasi aktual, pembelian token outcome, resolusi, dan klaim di devnet. Satu alur YES yang menang cukup untuk demo fitur kedua. |

### Contoh kalkulator

Ilustrasi memakai **300 jam H100**. Tarif provider naik dari **US$3,50 ke US$4,30/jam**, sehingga tagihan naik **US$240**. Harga acuan perp hanya naik dari **US$3,50 ke US$3,80/jam**. Untuk eksposur linear setara 300 jam, perkiraan PnL kotor adalah **+US$90**, dan selisih biaya yang masih ditanggung tim adalah **US$150 sebelum fee dan funding**.

Rumus ilustrasi long linear adalah **jumlah jam setara × perubahan harga USD per jam**. Untuk short, balik tanda perubahan harga. Hasil aktual mengikuti pengali kontrak, jenis margin, harga eksekusi, funding, dan mata uang penyelesaian venue. Jika PnL diselesaikan dalam token uji, tampilkan nominal token sesuai bukti transaksi. Estimasi dolar tetap berlabel **Simulasi tagihan**.

## 5. Alur fitur kedua · H100 YES/NO lewat PREDICT

1. Tampilkan satu pertanyaan H100, sumber harga, periode UTC, ambang, dan aturan hasil. Contoh: “Apakah rata-rata indeks H100 SXM selama periode pengamatan lebih dari US$3,80/jam?” Tetapkan ambang dan periode sebelum pool didanai.
2. Ambil kuotasi untuk ukuran yang dipilih dari pool PREDICT devnet. Tampilkan mUSDC yang dibayar, biaya yang tersedia, jumlah token perkiraan, dan minimum yang bisa diterima.
3. Pengguna menandatangani transaksi beli. Tampilkan status dan saldo outcome setelah konfirmasi.
4. Setelah pasar berakhir, resolver yang ditunjuk menandatangani hasil. Tampilkan dataset, perhitungan, akun resolver, dan signature transaksi. Jika data wajib belum lengkap, status tetap menunggu.
5. Pemegang token pemenang mengklaim mUSDC lewat wallet. Tampilkan konfirmasi dan perubahan saldo. Beri label **replay historis** atau **data sintetis**, serta **likuiditas uji** sesuai sumber yang benar-benar dipakai.

Hasil YES/NO tetap meskipun perubahan harga jauh melewati ambang. Ukuran order, biaya, dan payout masuk ke kalkulator agar pengguna dapat membandingkan hasilnya dengan perp. [Panduan devnet PREDICT](https://predict-pm-amm.dev/hackathon.md)

| ID | Persyaratan | Lulus jika |
|---|---|---|
| **RISK-1** | Bedakan tagihan dan indeks | Skenario 300 jam menghasilkan kenaikan tagihan US$240, estimasi PnL kotor US$90, dan selisih US$150. Uji juga indeks turun, jam tambahan nol, dan biaya yang belum dapat dihitung. |
| **PM-1** | Integrasi PREDICT | Kuotasi berasal dari pool aktual. Pembelian, hasil pasar, dan klaim pemenang dapat ditelusuri sampai signature devnet. |
| **TX-1** | Status transaksi | Tampilkan menunggu wallet, terkirim, terkonfirmasi, gagal, atau status belum pasti. Cek signature dan posisi sebelum menawarkan pengiriman ulang. Informasi yang tidak tersedia ditandai secara eksplisit. |

### PREDICT · spesifikasi demo

- **Identitas dan versi:** dokumentasi PREDICT mencantumkan program `GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y`. Catat versi eksak `@pm-amm/sdk` atau commit repo resmi, pin di lockfile, lalu cocokkan akun konfigurasi/DAO, program ID dan mint mUSDC yang terpasang dengan devnet sebelum transaksi. **Versi SDK yang lulus belum ditetapkan.** Laporan 0.1.0/0.2.0 adalah petunjuk untuk pemeriksaan, bukan bukti kompatibilitas.
- **Kuotasi:** fee swap **2% untuk sisi USDC/mUSDC** menurut dokumentasi. Tampilkan total biaya, fee yang sudah tercakup, dan minimum token keluar setelah fee sesuai SDK. Terapkan toleransi slippage terhadap kuotasi setelah fee dan gunakan nilai minimum itu pada transaksi. Hindari menghitung fee dua kali.
- **Waktu dan resolusi:** market minimum **300 detik**. Setelah `endTs`, wallet authority market menandatangani **resolusi manual**. Catat aturan dan dataset sebelum market dibuka, beserta hasil serta signature resolver. Pemegang token pemenang lalu mengklaim mUSDC.
- **Pendanaan uji:** siapkan saldo SOL devnet untuk pembuatan market, swap, resolusi dan klaim, serta mUSDC untuk likuiditas dan trader. Periksa saldo dan faucet di awal rehearsal. Gunakan sumber faucet devnet lain yang sah jika faucet pertama kehabisan SOL. [Dokumentasi pm-AMM](https://predict-pm-amm.dev/) · [Panduan devnet PREDICT](https://predict-pm-amm.dev/hackathon.md)

**RPC:** OrbitFlare devnet sebagai jalur utama dan Helius devnet sebagai cadangan verifikasi setelah keduanya teruji dari lingkungan demo. Rincian konfirmasi ada di bagian Konfirmasi lewat relay RPC dan Kontrak integrasi bersama.

### Struktur yang dibutuhkan untuk build

- **Frontend:** satu aplikasi Next.js dengan tab **H100 Perp** dan **H100 YES/NO**. Form dan kalkulator berjalan terpisah dari adapter trading. AI opsional hanya membantu mengambil input dari penawaran sewa. Angka dan transaksi memakai kalkulator deterministik serta data venue.
- **Server:** relay RPC dengan daftar metode yang diizinkan, pembatasan ukuran request dan laju panggilan. Simpan API key sponsor di env server. Wallet pengguna, oracle publisher, LP, dan resolver mengelola kunci masing-masing. Jika keeper dikelola tim, gunakan proses dan kredensial keeper devnet terpisah dari relay.
- **Data:** satu manifest per market menyimpan cluster, program, IDL/versi SDK, tipe dan mint jaminan, decimals, skala harga/kuantitas, formula venue, alamat feed, matcher, dan authority publik. Akun on-chain menentukan status market, posisi, dan saldo.

### Antarmuka perp inti dari PRD produk

```ts
interface PerpAdapter {
  quote(input: QuoteRequest): Promise<Quote>;
  open(input: OpenRequest): Promise<UnsignedTransaction>;
  close(input: CloseRequest): Promise<UnsignedTransaction>;
  readPosition(input: PositionRequest): Promise<PositionSnapshot | null>;
}
```

`Quote` membawa harga, ukuran, fee, margin, batas harga, dan waktu berlakunya. `open` dan `close` membangun transaksi yang ditandatangani lewat wallet. `close` membaca posisi aktual, membatasi jumlah ke posisi tersisa, dan memakai *reduce-only* jika tersedia. Jika venue tidak bisa menjamin order penutupan tidak berbalik arah, adapter belum lulus untuk fitur tersebut. `readPosition` mengembalikan ukuran dan denominasi aktual setelah transaksi dikonfirmasi.

### Presisi dan pembulatan

Gunakan `bigint` untuk jumlah token, nominal uang, harga berskala, dan kuantitas kontrak. Parse input desimal dari string dan gunakan string desimal integer saat melintasi batas JSON. Ikuti decimals mint dan skala venue pada manifest. Bulatkan ukuran order ke bawah ke unit yang diizinkan, bulatkan perkiraan biaya ke atas bila diperlukan untuk menampilkan batas konservatif, dan bulatkan minimum token keluar ke bawah setelah toleransi slippage. Untuk batas harga, bulatkan maksimum beli ke bawah dan minimum jual ke atas sesuai tick venue. Perhitungan aktual fee dan payout mengikuti program. UI boleh membulatkan angka tampilan setelah perhitungan selesai.

### Konfirmasi lewat relay RPC

1. Ambil blockhash dan `lastValidBlockHeight` dari RPC, lalu minta persetujuan wallet. Simpan signature dari transaksi bertanda tangan beserta batas ketinggian bloknya.
2. Kirim transaksi bertanda tangan. Poll `getSignatureStatuses`; catat `err` sebagai gagal. Jika diterima di `confirmed` atau `finalized`, baca kembali posisi atau saldo aktual sebelum menampilkan keberhasilan.
3. Saat timeout, cek signature yang sama pada RPC utama dan cadangan yang sehat. Selama blockhash masih valid, retry hanya dengan bytes bertanda tangan yang sama. Jika tinggi blok finalized sudah melewati batas, cek riwayat signature dan akun venue. Minta tanda tangan baru hanya setelah transaksi sebelumnya terkonfirmasi gagal atau setelah kedaluwarsa dengan bukti memadai bahwa transaksi belum diterapkan. Jika status belum dapat dipastikan, tampilkan **Belum pasti** dan lanjutkan pemeriksaan. [Panduan konfirmasi Solana](https://solana.com/developers/cookbook/transactions/confirmation)

| Uji | Langkah | Bukti lulus |
|---|---|---|
| **PREDICT** | Validasi versi SDK dan akun. Buat market, lakukan swap, tunggu akhir periode, resolve, lalu claim. | Market address, versi/commit, signature swap/resolve/claim, biaya dan perubahan saldo mUSDC. |
| **RPC** | Jalankan kedua alur melalui endpoint utama yang akan digunakan. Baca akun serta signature yang sama lewat endpoint cadangan. Uji satu timeout atau blockhash kedaluwarsa. | Catatan provider, status yang cocok, dan bukti retry tidak mengirim transaksi baru sewaktu pengiriman pertama belum pasti. |

## API dan layanan (rancangan implementasi tim)

Gunakan Node.js, TypeScript strict, Fastify, Zod/schema validation, Vitest. **Bagian Kontrak integrasi bersama v1.0 di akhir adalah spesifikasi API tunggal** untuk B/F: implementasikan route, response/error schema, mock/real mode, OpenAPI, capability flags, durable intent store, quote store dan status persis di sana. F mengembangkan UI secara paralel terhadap fixture yang sama. Resolver gunakan CLI terotorisasi, bukan endpoint publik.

## Tahapan Codex B (mandiri)

1. B1 — Verifikasi PREDICT SDK/program/DAO/mUSDC, RPC sponsor dan faucet, siapkan manifest dan wallet uji terpisah. Buat market lebih awal jika siap, setelah aturan resolusi dikunci.
2. B2 — Quote pool aktual, buy YES, resolve setelah expiry, claim; buat CLI dan bukti devnet. Gunakan waktu menunggu expiry untuk calculator dan Fastify foundation. Jika PREDICT terhambat, lanjutkan kalkulator, API dan relay tanpa mengarang bukti.
3. B3 — Selesaikan API, mock perp adapter, relay, lifecycle, validation, tests, Swagger, README dan konfigurasi integrasi. Laporkan RISK-1/PM-1/TX-1 secara terpisah. API perp bisa lulus tes lokal tanpa A; real E2E menunggu adapter A.

## Demo dan fallback

**Demo kedua jika siap.** Beli YES dan klaim mUSDC di PREDICT. Sertakan aturan, sumber harga, label likuiditas uji, dan signature transaksi.

**Keputusan submission mengikuti bukti.** Presentasikan **Perp sebagai fitur utama yang berjalan** hanya setelah buka dan tutup terkonfirmasi. Jika akses perp tetap terkendala dan hanya YES/NO yang selesai, submission dapat mendemokan **Prediction Markets** dengan PREDICT dan menyebut perp sebagai fitur yang masih dikembangkan.

**Main Track** adalah target utama. **Spark** hanya relevan apabila PREDICT benar-benar menjadi bagian inti dari produk yang diajukan ke bounty, dengan repo publik dan demo singkat. Menempatkannya sebagai fitur kedua pada submission yang dipimpin perp belum cukup untuk mengasumsikan kelayakan Spark. Laporkan transaksi devnet sebagai bukti integrasi dan pisahkan dari bukti penggunaan pengguna nyata. [Brief resmi dan aturan Spark](https://hackathons.solana.com/hackathons/perps-and-prediction-markets)

| Sponsor | Peran dalam proyek | Bukti yang bisa ditunjukkan |
|---|---|---|
| **OrbitFlare · RPC utama** | Pakai endpoint **Solana devnet** untuk membaca market, menyiarkan transaksi, dan memeriksa konfirmasi, setelah koneksi dari lingkungan demo lulus. Gunakan akses Developer jika sudah diaktifkan. | Catat provider yang benar-benar dipakai dalam rehearsal dan cantumkan penggunaan itu di README atau deskripsi submission. |
| **Helius · RPC cadangan** | Pakai endpoint **Solana devnet** sebagai cadangan untuk pembacaan dan pemeriksaan konfirmasi jika OrbitFlare bermasalah. Uji akses dengan key dari dashboard dan pastikan jaringan sama. | Catat satu pemeriksaan akun atau signature yang berhasil dari Helius. Jika suatu pengiriman timeout, periksa signature yang sama sebelum mencoba lagi. |
| **Spark × PREDICT · bounty kompetitif** | Untuk jalur YES/NO, pm-AMM benar-benar memberi kuotasi, mengeksekusi pembelian, dan mendukung alur klaim. Jika perp menjadi demo utama, evaluasi apakah jalur PREDICT cukup inti terhadap manfaat produk sebelum memilih bounty. Jika submission beralih ke YES/NO, PREDICT menjadi mesin utama. | Repo publik, demo singkat, bukti transaksi, dan angka pengguna, trade, volume serta fee yang benar-benar diperoleh. Tandai transaksi anggota tim dengan dana uji sebagai pengujian. Brief memberi bobot tertinggi pada traction dan tidak menjelaskan bagaimana transaksi devnet akan dihitung. |

**Alasan memilih pm-AMM.** Outcome YES/NO berakhir pada pembayaran tetap untuk token pemenang. Untuk satu market H100 dengan pool yang sudah didanai, pm-AMM memungkinkan tim mengambil kuotasi dan melakukan swap tanpa memasang order manual atau membangun order book sendiri. Kedalaman pool ditunjukkan lewat kuotasi untuk ukuran yang diminta. Dana uji membuktikan jalur teknis, dan data terpisah diperlukan untuk membuktikan likuiditas serta penggunaan pasar nyata.

## Detail implementasi B — service boundaries, security dan acceptance

```text
backend/
  src/
    api/                 # Fastify routes, schemas, OpenAPI, CORS
    prediction/          # SDK adapter, quote, market, buy, claim
    calculator/          # pure BigInt domain logic
    rpc/                 # OrbitFlare, Helius, allowlist, health
    transaction/         # durable intents, quote store, confirmation
    perp/                # shared interface mirror, mock, optional real factory
    config/              # env validation and feature flags
    app.ts
    server.ts
  scripts/               # market setup, LP, resolver, devnet rehearsal
  manifests/
  evidence/
  tests/                 # unit, contract, API, integration, E2E
  .env.example
  AGENTS.md
  README.md
  package.json
```

- Prioritaskan B1/B2 proof PREDICT dan calculator; buat market lebih awal setelah rules terkunci. Saat menunggu expiry implementasikan relay dan API. B tetap dapat build tanpa A: jangan static import dependency yang belum di-install; gunakan injectable mock atau blocked adapter dan real factory setelah tersedia. Jangan menghidupkan mock di mode devnet, bahkan jika perp belum tersedia. Backend boleh serve PREDICT real ketika perp blocked.
- `createApp(deps)` menerima adapter perp, prediction, RPC transport, clock, quote/intent store untuk dependency injection. Startup memvalidasi env dan devnet; health liveness terpisah readiness per feature. Rate limit by client/IP dan route, request body cap, timeout, JSON-RPC method allowlist, fixed upstream, tidak proxy arbitrer. CORS hanya frontend origin yang disepakati, no wildcard credentials. Redact endpoint API key, signed transaction, wallet secrets; structured logs pakai requestId.
- Quote store: canonical quoteId, wallet, normalized request, source, expiry, approved spend/limit. Do not trust client-side quote values. Durable intent store minimal SQLite atau equivalent atomic persistent storage: unique wallet/action/clientRequestId, intent ID, message hash, signature, blockhash/expiry, status, reconciliation evidence. Retain pending records across restart; no new sign when unknown. Avoid Postgres until needed. Store only required public data and hashes; signed bytes in memory only if practical, replay only exact original bytes if supplied and validated. No user key storage. For user-facing send, enforce intent verification (generic RPC send may not bypass).
- RPC verification: verify cluster same devnet via genesis/config, executable program and account owner, healthy slot/height and stale endpoint handling; fallback to healthy secondary for reads/status; don't fan out new transaction messages. Rate limiting and backoff. Use confirmation rules in shared contract.
- PREDICT adapter: read pool, quote fees/min-out from actual version, validate configured market/mint, return unsigned buy/claim transactions, balances/outcome state. Resolver script freezes immutable rules, observation sampling/window, expected samples and dataset identity before funding (hash of fixed replay/synthetic dataset if already available; hash actual collected dataset at resolution); uses integer average comparison (sum vs threshold×count, equal NO), missing/duplicate data handled explicitly, expiry checks and authorized separate signer. Record raw data and resolution calculation. No public resolution, oracle or funding mutation endpoints.
- Calculator: provider initial/scenario bills = hours × respective prices; additional = scenario − initial; gross illustrative PnL = exposureHours × (scenario index − initial index) × direction; net = gross − fee − signed funding only when known; remaining = additional − gross/net. Use scaled BigInt arithmetic, explicit output scale and documented rounding. If exposure unknown, gross and gap unknown. Prediction net if win = hypothetical gross payout − budget − extra nonincluded fee; if lose = −budget − extra nonincluded fee. Do not convert test token into USD without explicit hypothetical user input. Validate unit consistency, nonnegative hours/fee and positive prices.
- B acceptance: RISK-1 exact fixture and edge cases, PM-1 only actual pool/swap/resolve/claim evidence, TX-1 local failure tests plus provider verification and real transaction state proof; API contract B/F exact shape and mode checks. Test replay of clientRequestId, mismatched message/signature, wrong payer/network/program, expired quote, stale oracle, unknown/restart, same-byte retry, fee double counting, unauthorized resolver, unknown fees, partial fill. Document negative tests and actual commands/output; do not mark external dependency as PASS without evidence.
- Handoff: `backend/README.md`, `backend/HANDOFF.md`, OpenAPI JSON, JSON schemas/fixtures, `.env.example`, actual provider/SDK/version evidence, startup/port 4000, error semantics and API examples. Export `createApp` and injection example for A's factory. F can test against mock HTTP server before A ready. Document actual supported operations; no fake signatures or test claims.

## Kontrak integrasi bersama v1.0 — identik untuk A, B, dan Frontend

Bagian ini adalah keputusan implementasi tim yang ditambahkan ke PRD produk v1.4, bukan API resmi protokol. Bekukan kontrak ini sebelum coding. Perubahan breaking (nama field, unit, endpoint, status, signer, versi transaksi) harus disepakati ketiganya dan diubah pada ketiga PRD beserta fixture/test. Jangan menunggu implementasi pihak lain untuk mulai bekerja.

### I. Ownership dan workflow

```text
compute-market/
  PRD.md                    # PRD produk v1.4 asli (tetap menjadi sumber tujuan produk)
  PRD-Developer-A.md        # blockchain dan custom smart contract
  PRD-Developer-B.md        # API, prediction, RPC, calculator
  PRD-Frontend.md           # frontend
  perp/                     # A: Rust/Anchor + TS package
  backend/                  # B: Node/TS/Fastify
  frontend/                 # F: Next.js/React/TS
```

- Tiga folder dapat install/build/test secara independen, dengan package.json, lockfile, tsconfig, .env.example, README dan AGENTS.md lokal masing-masing. Gunakan satu versi Node LTS yang kompatibel dengan ketiga stack (cek SDK), TypeScript strict dan pnpm dengan versi dipin. Root hanya PRD, README koordinasi, gitignore dan konfigurasi yang disepakati. Tidak perlu workspace kompleks, database server, microservices atau service A terpisah.
- A mengekspor `@compute-market/perp` dari `perp/` dengan JS hasil build, deklarasi tipe, factory `createPerpAdapter(config)` dan dokumen config/IDL. A memakai RPC devnet langsung dan tidak mengimpor B/F. B mengimplementasi interface yang sama secara lokal dan mock adapter. Pada integrasi, build A dahulu, install sebagai dependency lokal `file:../perp` (atau tarball hasil `pnpm pack` jika perlu), lalu injeksikan factory pada bootstrap B. Tidak perlu rewrite route. Adapter real boleh disabled bila tidak terverifikasi; tidak boleh silent fallback mock. F hanya mengonsumsi HTTP API B melalui typed API client; tidak mengimpor A/B, tidak membutuhkan IDL untuk transaksi biasa.
- B menyediakan OpenAPI JSON (`GET /openapi.json`), JSON schema dan fixture versi 1.0 yang mengikuti bagian ini; F mulai dengan fixture sendiri sesuai spesifikasi, lalu cocokkan ke OpenAPI B pada integrasi. A dan B melakukan contract test terhadap adapter; B dan F melakukan API contract test. B memiliki implementasi OpenAPI, ketiganya memiliki kontrak versi dan perubahan harus direview bersama.
- Branch `dev/perp`, `dev/backend`, `dev/frontend`, masing-masing dari commit PRD yang sama. Review diff dan tes sebelum commit, PR bertahap ke branch integrasi; jangan mengubah folder lain tanpa koordinasi. Tidak commit/push/deploy tanpa approval. Tidak ada secret atau wallet keypair pada Git, browser bundle, log, evidence, atau file PRD.

### II. Mode, data dan capability

- Network aplikasi adalah Solana `devnet` saja. `mode: 'mock' | 'devnet'` adalah mode aplikasi, `source` adalah provenance data. Mock menggunakan fixture deterministic dan fake wallet UI khusus tes; tidak memanggil wallet asli, tidak membangun signature palsu, tidak menyiarkan transaksi dan tidak menghasilkan Explorer link. Mode devnet tidak mencampur state mock. Jika suatu fitur terhambat, status `blocked` atau `degraded`, dengan alasan dan action yang disabled. Prediction dan calculator dapat tetap tersedia meski perp blocked.
- Harga admin yang benar-benar ada on-chain tetap `source: 'admin_test'`, bukan mock dan bukan live market feed. Data historis/sintetis prediction diberi label tersendiri. Tagihan USD selalu simulasi; PnL test token dan payout mUSDC tetap dalam denominasi aktual, tanpa menyatakan USD riil.
- Semua integer finansial melewati JSON sebagai string desimal integer canonical (`0`, `123`, `-50` jika signed); tidak memakai JS Number untuk uang. `scale` dan `decimals` adalah jumlah digit pecahan, `atoms / 10^scale` atau `10^decimals`; range valid sesuai manifest/SDK dan batas ukuran payload. `null` = unknown/tidak tersedia, tidak sama dengan nol. Waktu ISO 8601 UTC; slot, block height, bps, dan decimals adalah integer aman. Parse string input manusia memakai BigInt, bukan float. Bulatkan size ke bawah, fee konservatif ke atas bila diperlukan, min-out ke bawah, max-buy price ke bawah dan min-sell ke atas sesuai tick. Jangan konversi satu kontrak ke jam GPU tanpa multiplier, arah quote, dan model yang terverifikasi.
- Manifest per market wajib mencatat network, program/market IDs, program owner/executable verification, mint/decimals, SDK/IDL commit, skala/tick/lot, multiplier, price/quantity unit, formula linear/inverse, quote direction, settlement denomination, oracle/freshness, matcher/keeper dan public authorities. Nilai belum diketahui ditandai `null` dengan alasan/verifikasi pending. A/B berwenang atas manifest masing-masing. UI tidak menerima alamat program arbitrer dari user.

### III. Domain dan adapter A → B

Tipe TypeScript di bawah adalah interface publik yang harus konsisten. Nama method inti mengikuti PRD asli; method tambahan merupakan keputusan tim. `Int` harus divalidasi saat runtime.

```ts
type Int = string;
type Mode = 'mock' | 'devnet';
type Source = 'mock' | 'admin_test' | 'inferra' | 'venue';
type Side = 'long' | 'short';
type Outcome = 'YES' | 'NO';
type Availability = 'ready' | 'degraded' | 'blocked';
type Amount = { atoms: Int; decimals: number; mint: string; symbol: string };
type Scaled = { atoms: Int; scale: number; unit: string };
type QuoteRequest = { marketId: string; wallet: string; side: Side;
  size: Scaled; limitPrice: Scaled };
type Quote = { marketId: string; side: Side; requestedSize: Scaled;
  estimatedFillSize: Scaled | null; estimatedPrice: Scaled | null;
  limitPrice: Scaled; fee: Amount | null; margin: Amount | null;
  expiresAt: string; source: Source; observedSlot: number | null;
  liquidationPrice: Scaled | null; warnings: string[] };
type OpenRequest = QuoteRequest & { quote: Quote };
type CloseRequest = { marketId: string; wallet: string;
  size: Scaled; limitPrice: Scaled };
type PositionRequest = { marketId: string; wallet: string };
type UnsignedTransaction = { network: 'devnet'; transactionBase64: string;
  format: 'legacy' | 'v0'; blockhash: string; lastValidBlockHeight: number;
  requiredSigners: string[]; feePayer: string };
type PositionSnapshot = { marketId: string; wallet: string; side: Side;
  size: Scaled; entryPrice: Scaled | null; margin: Amount | null;
  unrealizedPnl: Amount | null; realizedPnl: Amount | null;
  fee: Amount | null; funding: Amount | null; observedSlot: number;
  source: Source };
type Settlement = { signature: string; marketId: string; wallet: string;
  closedSize: Scaled; entryPrice: Scaled | null; exitPrice: Scaled | null;
  remainingSize: Scaled; realizedPnl: Amount | null; fee: Amount | null;
  funding: Amount | null; observedSlot: number; reconciled: boolean;
  warnings: string[] };
type OraclePrice = { price: Scaled | null; source: Source;
  observedAt: string | null; observedSlot: number | null; stale: boolean;
  feedAddress: string | null; maxAgeSeconds: number | null };
type MarketInfo = { marketId: string; network: 'devnet';
  programId: string | null; marketAddress: string | null;
  collateralMint: string | null; collateralDecimals: number | null;
  priceUnit: string | null; quantityUnit: string | null;
  priceTick: Scaled | null; sizeStep: Scaled | null;
  contractMultiplier: Scaled | null; marginModel: string | null;
  capabilities: { long: boolean; short: boolean; safeClose: boolean;
    deposit: boolean; withdraw: boolean };
  availability: Availability; reason: string | null; source: Source };
type RegistryInfo = { programId: string; marketPda: string; oraclePda: string;
  status: string; referencePrice: OraclePrice; venuePriceLinked: boolean;
  evidenceSignatures: string[] };
type CollateralRequest = { marketId: string; wallet: string; amount: Amount };
type CollateralInfo = { walletBalance: Amount | null; deposited: Amount | null;
  available: Amount | null; observedSlot: number | null };
interface PerpAdapter {
  quote(input: QuoteRequest): Promise<Quote>;
  open(input: OpenRequest): Promise<UnsignedTransaction>;
  close(input: CloseRequest): Promise<UnsignedTransaction>;
  readPosition(input: PositionRequest): Promise<PositionSnapshot | null>;
  getMarket(marketId: string): Promise<MarketInfo>;
  getOraclePrice(marketId: string): Promise<OraclePrice>;
  getRegistry(marketId: string): Promise<RegistryInfo | null>;
  getCollateral(input: PositionRequest): Promise<CollateralInfo>;
  deposit(input: CollateralRequest): Promise<UnsignedTransaction>;
  withdraw(input: CollateralRequest): Promise<UnsignedTransaction>;
  readSettlement(input: PositionRequest & { signature: string }): Promise<Settlement | null>;
}
```

`deposit`/`withdraw` return UNSUPPORTED jika capability false; jika collateral otomatis termasuk dalam open, dokumentasikan di quote/handoff. Jangan klaim `close` aman hanya karena size di-clamp off-chain: venue harus menjamin tidak berbalik arah pada execution, termasuk concurrent fills. Registry custom bisa dibaca dari B/F tetapi `venuePriceLinked` hanya true dengan bukti kompatibilitas on-chain, bukan karena dua nilai kebetulan sama. Settlement harus dapat dibaca walau posisi telah menjadi nol/ditutup. `realizedPnl` signed, biaya/funding mengikuti konvensi yang didokumentasikan (funding signed cost: positif dibayar, negatif diterima). `readSettlement` tidak mengarang USD conversion atau biaya. A/B menguji unit, mint, decimals, signature, account owner, authority, unsupported, stale oracle, quote expiry dan partial fill.

### IV. API B → F (wire contract v1)

Base URL dev lokal `http://localhost:4000`, UI `http://localhost:3000`; ubah via env. Semua path selain health/docs memakai `/v1`. JSON response sukses `{ data: T, meta: { mode: Mode, network: 'devnet', requestId: string } }`. Error `{ error: { code: string, message: string, retryable: boolean, details?: object }, meta: { mode, network, requestId } }`. JSON-RPC relay `/v1/rpc` mengikuti JSON-RPC 2.0, bukan envelope ini. OpenAPI dan `/health`/`/ready` dapat memakai format sendiri yang didokumentasikan; readiness per fitur agar perp blocked tidak menutup prediction/calculator.

| Method & path | Request | `data` pada response |
|---|---|---|
| GET `/v1/capabilities` | — | `Capabilities` |
| GET `/v1/perp/market` | — | `MarketInfo` |
| GET `/v1/perp/oracle` | — | `OraclePrice` |
| GET `/v1/perp/registry` | — | `RegistryInfo \| null` |
| GET `/v1/perp/collateral/:wallet` | — | `CollateralInfo` |
| POST `/v1/perp/quote` | `QuoteRequest` | `PerpQuoteResponse` |
| POST `/v1/perp/open` | `{quoteId, wallet, clientRequestId}` | `PreparedIntent` |
| POST `/v1/perp/close` | `CloseRequest & {clientRequestId}` | `PreparedIntent` |
| POST `/v1/perp/deposit` | `CollateralRequest & {clientRequestId}` | `PreparedIntent` |
| POST `/v1/perp/withdraw` | `CollateralRequest & {clientRequestId}` | `PreparedIntent` |
| GET `/v1/perp/positions/:wallet` | — | `PositionSnapshot \| null` |
| GET `/v1/perp/settlements/:signature?wallet=...` | wallet public key | `Settlement \| null` |
| GET `/v1/prediction/markets` | — | `PredictionMarket[]` |
| GET `/v1/prediction/markets/:marketId` | — | `PredictionMarket` |
| POST `/v1/prediction/quote` | `PredictionQuoteRequest` | `PredictionQuote` |
| POST `/v1/prediction/buy` | `{quoteId, wallet, clientRequestId}` | `PreparedIntent` |
| GET `/v1/prediction/positions/:wallet` | — | `PredictionPosition[]` |
| POST `/v1/prediction/claim` | `{marketId, wallet, clientRequestId}` | `PreparedIntent` |
| POST `/v1/calculator/hedge` | `HedgeRequest` | `HedgeResult` |
| POST `/v1/transactions/submit` | `{intentId, signedTransactionBase64}` | `TransactionObservation` |
| GET `/v1/transactions/:signature` | — | `TransactionObservation` |
| GET `/v1/transaction-intents/:intentId` | — | `TransactionObservation` (termasuk awaiting_signature) |

`GET /health`, `GET /ready`, `GET /openapi.json`, docs Swagger dan `POST /v1/rpc` juga milik B. Resolver, LP, keeper, update price dan create market adalah script/admin flow terpisah, bukan endpoint user publik. Satu market perp default `h100-perp`; gunakan ID stabil `h100-yes-no` untuk satu market prediction aktif demo (pemetaan ke alamat nyata di manifest); market lama harus tetap dapat direferensikan secara unik bila dibuat ulang. Wallet/address dari user harus divalidasi; public wallet key bukan authentication. Jangan simpan data rahasia di endpoint baca. Protected endpoints memerlukan wallet proof/challenge bila ditambahkan.

```ts
type Capabilities = { perp: { availability: Availability; reason: string | null;
  long: boolean; short: boolean; safeClose: boolean; deposit: boolean; withdraw: boolean };
  prediction: { availability: Availability; reason: string | null; buy: boolean; claim: boolean };
  calculator: { availability: Availability }; rpc: Availability;
  customRegistry: Availability };
type PerpQuoteResponse = Quote & { quoteId: string; wallet: string };
type PredictionMarket = { marketId: string; address: string | null;
  programId: string | null; question: string; threshold: Scaled;
  observationStart: string; observationEnd: string; endTs: string;
  datasetId: string; dataKind: 'synthetic' | 'historical_replay' | 'observed' | 'mock';
  testLiquidity: boolean; state: 'open' | 'awaiting_resolution' | 'resolved' | 'unavailable';
  outcome: Outcome | null; resolver: string | null;
  collateralMint: string | null; collateralDecimals: number | null;
  resolution: { average: Scaled; datasetHash: string; signature: string } | null;
  rules: string; source: Source };
type PredictionQuoteRequest = { marketId: string; wallet: string;
  outcome: Outcome; spend: Amount; slippageBps: number };
type PredictionQuote = PredictionQuoteRequest & { quoteId: string;
  totalDebit: Amount; fee: Amount | null; feeIncluded: boolean | null;
  estimatedOut: Amount; minOut: Amount; expiresAt: string; source: Source;
  warnings: string[] };
type PredictionPosition = { marketId: string; wallet: string;
  yesBalance: Amount | null; noBalance: Amount | null;
  claimable: Amount | null; outcome: Outcome | null;
  observedSlot: number; source: Source };
type PreparedIntent = { intentId: string; clientRequestId: string;
  action: 'perp_open' | 'perp_close' | 'perp_deposit' | 'perp_withdraw' | 'prediction_buy' | 'prediction_claim';
  marketId: string; wallet: string; expiresAt: string; summary: string;
  payload: { kind: 'devnet'; transaction: UnsignedTransaction } |
           { kind: 'mock'; scenarioId: string } };
type TxStatus = 'awaiting_signature' | 'submitted' | 'confirmed' | 'failed' | 'expired' | 'unknown';
type TransactionObservation = { intentId: string; signature: string | null;
  status: TxStatus; chainConfirmation: 'processed' | 'confirmed' | 'finalized' | null;
  reconciliation: 'pending' | 'verified' | 'mismatch' | 'unavailable';
  errorCode: string | null; retrySameBytesAllowed: boolean;
  canRequestNewSignature: boolean; observedAt: string; explorerUrl: string | null;
  result: { requestedSize?: Scaled; filledSize?: Scaled; remainingSize?: Scaled;
    position?: PositionSnapshot | null; settlement?: Settlement | null;
    predictionPosition?: PredictionPosition | null; balanceDelta?: Amount | null } | null };
// USD values use integer atoms and explicit scale. Cost is signed if relevant.
type HedgeRequest = { gpuHours: Scaled; providerInitial: Scaled; providerScenario: Scaled;
  indexInitial: Scaled; indexScenario: Scaled; direction: Side;
  exposureHours: Scaled | null; feesUsd: Scaled | null; fundingUsd: Scaled | null;
  prediction: { spendUsd: Scaled; grossPayoutIfWinUsd: Scaled;
    additionalFeeUsd: Scaled | null } | null };
type HedgeResult = { initialBill: Scaled; scenarioBill: Scaled;
  additionalBill: Scaled; grossEstimatedPnl: Scaled | null;
  netEstimatedPnl: Scaled | null; remainingBeforeCosts: Scaled | null;
  remainingAfterCosts: Scaled | null;
  predictionNetIfWin: Scaled | null; predictionNetIfLose: Scaled | null;
  label: 'Simulasi tagihan'; warnings: string[] };
```

Rules: `gpuHours`/`exposureHours` use `GPU_HOUR`, provider/index price `USD/GPU_HOUR`, USD money `USD`. Mock example exposure is explicitly illustrative linear 300 GPU-hour; if mapping is not verified, manual hypothetical exposure is allowed only as simulation, never auto-convert venue quantity. `spendUsd` prediction is hypothetical already-debited cost (not actual mUSDC converted to USD); `additionalFeeUsd` excludes any fee already included in spend. Unknown additional fees produce null net outcomes. In prediction quote `spend` is user budget inclusive of venue fee when supported; `totalDebit` is actual expected total, cannot exceed approved budget, `feeIncluded` tells whether already counted in totalDebit. `minOut` uses after-fee output; claim payout derived from venue, not hardcoded. Resolution average must follow frozen observations, equality is NO for strictly greater-than question; missing required samples keep unresolved. Time `endTs` uses ISO UTC at API boundary even if SDK expects epoch seconds.

Error codes at minimum: `INVALID_INPUT` (400), `UNSUPPORTED` (409), `STALE_ORACLE` (409), `QUOTE_EXPIRED` (409), `INSUFFICIENT_COLLATERAL` (409), `SLIPPAGE_EXCEEDED` (409), `MARKET_CLOSED` (409), `NOT_RESOLVED` (409), `INTENT_MISMATCH` (409), `IDEMPOTENCY_CONFLICT` (409), `NOT_FOUND` (404), `UNAUTHORIZED` (401/403), `RATE_LIMITED` (429), `RPC_UNAVAILABLE` (503), `INTEGRATION_BLOCKED` (503). No stack trace/secrets in response. Unknown fields not accepted on write routes. Non-finite and invalid decimal representations rejected.

### V. Signing and reconciliation (F ↔ B ↔ A)

1. F connects wallet, reads capability/market/price/balance, creates quote; B persists quote with wallet, expiry, market, side, amount, limits, provenance. F shows full review and user confirms; B fetches authoritative quote by `quoteId`, revalidates market, price, size, expiry, wallet and allowed spend. Never trust UI-provided quote amounts as authoritative. For close, build only from current position and venue-safe close rules; F reviews close size/limit and estimated/unknown fees before signature. If a refreshed quote changes materially or expires, request new review rather than silently increasing spend.
2. B builds and persists intent bound to exact serialized message/hash, signer, payer, program/account expectations, network, operation, blockhash/lastValidBlockHeight and clientRequestId. Same clientRequestId + same normalized payload returns same intent; different payload conflicts. Server validates all required signers can be provided by the user wallet or documented authorized pre-signer; never request admin private key from user. For v0, validate address lookup tables and resolved instruction accounts. Mock returns only `{kind:'mock', scenarioId}`, never signed bytes. B mock adapter may implement read/quote via fixtures; its transaction builders must reject with UNSUPPORTED (never return real-looking bytes). B mock API prepares a mock intent separately without calling those builders. F simulates progression in its own mock transport; real submit endpoint always rejects mock intents. B tests can advance mock intent state with in-process test harness only.
3. F deserializes legacy/v0 as supported by installed wallet adapter, verifies expected wallet/network/fee payer and intent summary, requests `signTransaction` on explicit click, never silently sends; unsupported wallet signing disables execution with reason. F stores intentId and derives signature from signed tx before submit; does not store keys or signed bytes in localStorage. B verifies signatures, exact message, intent, signer, configured program/accounts, expiry; B derives signature before send and durably records it. Wallet rejection returns to review without sending. UI uses one pending operation per wallet/market; do not double-submit.
4. Submit signed bytes through B; raw RPC relay is read-only for browser unless explicitly needed by verified SDK; if exposing sendTransaction it must enforce the same intent validation and deduplication, not bypass lifecycle. B confirms same signature, then reads actual state and settlement/balance changes. `confirmed` is business success only with `reconciliation:'verified'`; if chain confirmed but state not attributable or readable, status stays `unknown` and `chainConfirmation` reflects chain result. Partial fills show requested/filled/remaining. Never label simulation success as execution.
5. On timeout query same signature via healthy OrbitFlare and Helius. While blockhash valid, retransmit only identical signed bytes if needed. When finalized height exceeds expiry, inspect signature history and actual relevant account state, require adequate non-execution evidence before marking expired/canRequestNewSignature. Do not offer new signature while unknown. Never retry on a new blockhash automatically. Failed on-chain `err` is failed; mismatch/unavailable remains unknown. Persist intent/signature mapping across server restart using minimal durable store and atomic uniqueness, e.g. SQLite or durable equivalent; no Postgres requirement. F restores pending intent after reload and polls with bounded backoff; local mock UI can simulate lifecycle only inside its test transport, not real relay. Only real verified signatures have Explorer URLs (`cluster=devnet`).
6. Keep oracle publisher, LP, keeper, resolver and trader separate; no user signing keys on server; no privileged signer in public relay. No mainnet sends, external operations require approval. Server API keys only in server env. `NEXT_PUBLIC_*` may contain public API base URL/mode only; never sponsor key.

### VI. Deterministic fixtures and contract tests

Use fixed fixture clock `2026-12-08T00:00:00Z` (not current/live) and fake labels. Unit test fixture clock is injected; browser interactive mock can advance a simulated clock visibly. Values below are test vectors, not market evidence. Public key syntax fixtures should use deterministic generated test public keys with no persisted secret, not arbitrary fake production addresses. Mock transaction contains no valid signed/unsigned bytes; no mock signature or external explorer link.

- Oracle mock `{price:{atoms:'3500000',scale:6,unit:'USD/GPU_HOUR'},source:'mock',observedAt:'2026-12-08T00:00:00Z',observedSlot:null,stale:false,feedAddress:null,maxAgeSeconds:60}`. Test stale variant, blocked variant, price unknown, admin-test provenance. Mock market enables long and safeClose for UI tests only, short disabled; real capabilities default false until proven.
- Calculator request: hours `{atoms:'300',scale:0,unit:'GPU_HOUR'}`, providerInitial/indexInitial `3500000`, providerScenario `4300000`, indexScenario `3800000` (scale 6, `USD/GPU_HOUR`), direction long, exposureHours 300, feesUsd/fundingUsd/prediction null. Expected USD at scale 6: initial `1050000000`, scenario `1290000000`, additional `240000000`, gross PnL `90000000`, remainingBeforeCosts `150000000`, net and remainingAfterCosts null. Explicit zero fees/funding gives net 90 and remaining 150; never silently equate null with zero. Add falling-index, short, zero hours, zero exposure, rounding, huge integer and mismatch tests.
- Prediction mock: strictly greater than `3800000` scale 6 USD/GPU_HOUR, test 300s duration, synthetic fixed data, budget 10 mUSDC, explicitly illustrative fixture quote (not venue formula): totalDebit 10, included fee 0.2, estimatedOut 12 outcome tokens, minOut 11.88 at 100 bps; use scale 6 for mock only, actual mint decimals from manifest. Test equality NO, incomplete samples unresolved, claim unavailable before resolution, winner claim after verified state.
- Test flow states: quote expired, wallet disconnected/rejected, stale price, unsupported short, blocked perp but available prediction, partial close, chain confirmed/reconciliation pending, timeout/unknown, same-byte retry, failed, expired with evidence, refresh recovery, duplicate clientRequestId. Fixtures return `mode:'mock'` everywhere; test `mode:'devnet'` fails closed if fixture injected. Contract tests check envelope, nullability, integer strings, type shape and request validation.

### VII. Integration gate, demo and responsibilities

1. A handoff: build artifacts/exports, version/manifest, custom IDL + program ID/PDA seeds/schema, factory config, tests, public authorities and real signatures/evidence or explicit blockers. B handoff: API/OpenAPI/schema fixtures, startup/relay config, real/mock adapter switching, calculator test, PREDICT evidence, intent store and status contract, docs. F handoff: working UI in mock mode, API client, wallet adapter integration, screenshots, component/E2E tests, env and deployment guide.
2. Integration branch: install/build A; install/link adapter in B; run contract tests and B API with both capability combinations; run F with API mock off and real B base URL. Verify no silent mock/real mixing. Use separate approved devnet wallets. All three can finish mock/local work independently; live E2E requires verified deployments, funds, SDKs and capabilities. Keep unavailable features visibly blocked.
3. Acceptance matrix: `SC-1` (new team requirement: custom program build/tests/deploy + initialize/update/read evidence), `PERP-1/2/3` (market/oracle; real long; real safe close and actual PnL reconciliation), `RISK-1` (300-hour example and edge cases), `PM-1` (real pool quote/swap/resolve/claim), `TX-1` (confirmation/retry/unknown), `UI-1` (responsive accessible calculator, perp and prediction with all status/provenance labels), `UI-2` (wallet signing, submit, reload recovery and verified state). Mark PASS/FAIL/BLOCKED separately with local and real evidence; a mock test pass never passes on-chain acceptance.
4. Demo: 300 hours, provider 3.50→4.30, index 3.50→3.80; show +240 cost, +90 gross simulated PnL, +150 gap before costs; demonstrate real long/open → authorized test price update → safe close → actual settlement token separately. If ready, show PREDICT buy YES → resolve after expiry → claim; label test liquidity/data. Custom program show registry/oracle PDA and real update signature separately; do not imply it controls Percolator unless proven. If perp blocked, show actual PREDICT flow and mark perp unavailable/development; don't promote mock as real. If both blocked, be explicit.
5. Keep deadline in PRD source (9 Dec 2026 04:00 WIB, not independently verified). Prioritize working evidence over extra pages/features. Main Track Perpetual only with real perp flow; prediction fallback follows PRD. Spark eligibility/traction must be verified, public repo and demo where applicable; devnet team tests are not real-user traction. No production financial safety/audit claims.

## Prompt awal Codex B

```text
Read PRD-Developer-B.md completely, including the shared integration contract v1.0. You are Developer B in a three-developer Compute Market team. Implement only backend/ independently. Start with B1 only. Prioritize verified PREDICT, calculator, RPC and the exact HTTP contract for the independently developed frontend. Create local AGENTS.md, use deterministic fixtures, pin verified dependencies, preserve interface and directory ownership. Do not wait for or modify other developers. Run actual relevant tests, record evidence and blockers, and stop after each phase. Never fabricate SDK methods, transactions, addresses, balances or test results. Ask for approval before sending external transactions, deploying, committing or pushing.
```
