CREATE TABLE IF NOT EXISTS trades (
    trade_id        TEXT PRIMARY KEY,
    instrument_name TEXT NOT NULL,
    currency        TEXT NOT NULL,
    direction       TEXT NOT NULL,
    trade_price     NUMERIC NOT NULL,
    trade_amount    NUMERIC NOT NULL,
    index_price     NUMERIC NOT NULL,
    mark_price      NUMERIC NOT NULL,
    timestamp_ms    BIGINT NOT NULL,
    traded_at       TIMESTAMPTZ NOT NULL,
    tx_hash         TEXT,
    tx_status       TEXT,
    source          TEXT NOT NULL DEFAULT 'sync'
);

CREATE INDEX IF NOT EXISTS idx_trades_instrument_ts ON trades(instrument_name, timestamp_ms);
CREATE INDEX IF NOT EXISTS idx_trades_currency_ts ON trades(currency, timestamp_ms);
CREATE INDEX IF NOT EXISTS idx_trades_ts ON trades(timestamp_ms);
CREATE INDEX IF NOT EXISTS idx_trades_traded_at ON trades(instrument_name, traded_at);

DROP TABLE IF EXISTS sync_state;
