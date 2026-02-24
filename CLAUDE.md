# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Architecture

- **`indexer/`** — Rust binary (clap CLI). Subcommands: `serve`, `instruments`, `stats`. The `serve` command starts an Axum REST API that also handles background sync via the UI.
- **`web/`** — Next.js 16 frontend (React 19, TypeScript, Tailwind v4, lightweight-charts v5). Connects to the Rust API at `http://localhost:8080`.

Data flows: Derive API → background sync (triggered from UI) → PostgreSQL (`derive_trades` db) → Axum REST API → Next.js frontend.

Supported markets: BTC, ETH, HYPE.

## Build & Run Commands

### Rust backend (from `indexer/`)
```bash
cargo build                           # debug build
cargo build --release                  # release build
cargo run -- serve                     # start API server on :8080
cargo run -- instruments --currency ETH
cargo run -- stats
cargo clippy                           # lint
cargo test                             # run tests (no tests yet)
```

### Next.js frontend (from `web/`)
```bash
npm install          # install deps
npm run dev          # dev server on :3000
npm run build        # production build
```

### Database
```bash
createdb derive_trades
```

Migrations run automatically on startup via `db::run_migrations()` using `include_str!` + `sqlx::raw_sql()`.

## Key Technical Details

- **Derive API**: JSON-RPC over HTTP POST to `https://api.lyra.finance/public/get_trade_history`. Uses `orderbook_types` crate for request/response types.
- **Sync engine** (`indexer/src/sync.rs`): Paginated fetching with rate-limit backoff. Triggered via `POST /api/sync` from the UI. Runs as a background tokio task. Resumes from max trade timestamp per currency.
- **REST API** (`indexer/src/server.rs`): Axum router with `AppState` (pool + config + syncing flags). Endpoints: `/api/instruments`, `/api/trades`, `/api/stats`, `/api/sync-status`, `POST /api/sync`.
- **DB schema**: Single `trades` table (PK: `trade_id`, indexed on instrument+timestamp, currency+timestamp). See `indexer/migrations/001_create_tables.sql`.
- **Config** (`indexer/src/config.rs`): All settings from env vars with defaults. `DATABASE_URL`, `HTTP_ADDRESS`, `SYNC_PAGE_SIZE`, `SYNC_DELAY_MS`.
- **Frontend API base**: Configured via `NEXT_PUBLIC_API_URL` env var, defaults to `http://localhost:8080`.
- **lightweight-charts v5**: Use `createSeriesMarkers(series, markers)` — not `series.setMarkers()` (API changed in v5).
- **Rust edition 2021**, sqlx 0.8 with raw SQL migrations (not sqlx-cli).
- **Instrument name format**: `{CURRENCY}-{EXPIRY_YYYYMMDD}-{STRIKE}-{C|P}` (e.g., `ETH-20260220-3000-C`). Parsed in `server.rs::parse_expiry_date`.
