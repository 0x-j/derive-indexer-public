# Derive Option Trades Collector

Indexes all filled option trades from the [Derive](https://derive.xyz) exchange into PostgreSQL and visualizes them in a web UI. Supports BTC, ETH, and HYPE markets.

## Setup

Requires Rust 1.75+, Node.js 18+, PostgreSQL 15+.

```bash
createdb derive_trades

# Backend
cd indexer
cargo build --release

# Frontend
cd web
npm install
```

## Usage

```bash
# Start API server (port 8080)
cd indexer
cargo run --release -- serve

# Start frontend (port 3000)
cd web
npm run dev
```

Use the Sync buttons in the web UI to fetch trades from the Derive API.
