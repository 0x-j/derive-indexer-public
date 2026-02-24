use chrono::{DateTime, Utc};
use rust_decimal::Decimal;
use serde::Serialize;
use sqlx::PgPool;
use std::str::FromStr;

use orderbook_types::generated::public_get_trade_history::TradeSettledPublicResponseSchema;

pub async fn run_migrations(pool: &PgPool) -> Result<(), sqlx::Error> {
    let sql = include_str!("../migrations/001_create_tables.sql");
    sqlx::raw_sql(sql).execute(pool).await?;
    Ok(())
}

pub async fn insert_trades(
    pool: &PgPool,
    trades: &[&TradeSettledPublicResponseSchema],
) -> Result<u64, sqlx::Error> {
    if trades.is_empty() {
        return Ok(0);
    }

    let mut inserted = 0u64;
    for trade in trades {
        let currency = trade
            .instrument_name
            .split('-')
            .next()
            .unwrap_or("UNKNOWN")
            .to_string();

        let traded_at = DateTime::from_timestamp_millis(trade.timestamp)
            .unwrap_or_else(|| DateTime::<Utc>::from_timestamp(0, 0).unwrap());

        let trade_price = Decimal::from_str(&trade.trade_price.to_string()).unwrap_or_default();
        let trade_amount = Decimal::from_str(&trade.trade_amount.to_string()).unwrap_or_default();
        let index_price = Decimal::from_str(&trade.index_price.to_string()).unwrap_or_default();
        let mark_price = Decimal::from_str(&trade.mark_price.to_string()).unwrap_or_default();

        let result = sqlx::query(
            r#"INSERT INTO trades (trade_id, instrument_name, currency, direction, trade_price, trade_amount, index_price, mark_price, timestamp_ms, traded_at, tx_hash, tx_status, source)
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 'sync')
               ON CONFLICT (trade_id) DO NOTHING"#,
        )
        .bind(&trade.trade_id)
        .bind(&trade.instrument_name)
        .bind(&currency)
        .bind(trade.direction.to_string())
        .bind(trade_price)
        .bind(trade_amount)
        .bind(index_price)
        .bind(mark_price)
        .bind(trade.timestamp)
        .bind(traded_at)
        .bind(&trade.tx_hash)
        .bind(trade.tx_status.to_string())
        .execute(pool)
        .await?;

        inserted += result.rows_affected();
    }

    Ok(inserted)
}

pub async fn get_resume_state(pool: &PgPool, currency: &str) -> Result<(i64, i64), sqlx::Error> {
    let row: (i64, i64) = sqlx::query_as(
        "SELECT COALESCE(MAX(timestamp_ms), 0), COUNT(*) FROM trades WHERE currency = $1",
    )
    .bind(currency)
    .fetch_one(pool)
    .await?;

    Ok(row)
}

#[derive(Serialize, sqlx::FromRow)]
pub struct CurrencyStatsRow {
    pub currency: String,
    pub trade_count: i64,
    pub latest_trade: Option<DateTime<Utc>>,
}

pub async fn get_currency_stats(pool: &PgPool) -> Result<Vec<CurrencyStatsRow>, sqlx::Error> {
    sqlx::query_as::<_, CurrencyStatsRow>(
        "SELECT currency, COUNT(*) as trade_count, MAX(traded_at) as latest_trade FROM trades GROUP BY currency ORDER BY currency",
    )
    .fetch_all(pool)
    .await
}

// REST API query types

#[derive(Serialize, sqlx::FromRow)]
pub struct InstrumentRow {
    pub instrument_name: String,
    pub currency: String,
    pub trade_count: i64,
    pub last_trade_at: Option<DateTime<Utc>>,
}

#[derive(Serialize, sqlx::FromRow)]
pub struct TradeRow {
    pub trade_id: String,
    pub direction: String,
    pub price: Decimal,
    pub amount: Decimal,
    pub value: Decimal,
    pub index_price: Decimal,
    pub mark_price: Decimal,
    pub timestamp: i64,
}

#[derive(Serialize, sqlx::FromRow)]
pub struct StatsRow {
    pub total_trades: i64,
    pub total_instruments: i64,
    pub earliest_trade: Option<DateTime<Utc>>,
    pub latest_trade: Option<DateTime<Utc>>,
}

pub async fn list_instruments(
    pool: &PgPool,
    currency: &str,
) -> Result<Vec<InstrumentRow>, sqlx::Error> {
    sqlx::query_as::<_, InstrumentRow>(
        r#"SELECT instrument_name, currency,
                  COUNT(*) as trade_count,
                  MAX(traded_at) as last_trade_at
           FROM trades
           WHERE currency = $1
           GROUP BY instrument_name, currency
           ORDER BY trade_count DESC"#,
    )
    .bind(currency)
    .fetch_all(pool)
    .await
}

pub async fn get_trades(
    pool: &PgPool,
    instrument: &str,
    limit: i64,
    before: Option<i64>,
) -> Result<Vec<TradeRow>, sqlx::Error> {
    let before_ts = before.unwrap_or(i64::MAX);

    sqlx::query_as::<_, TradeRow>(
        r#"SELECT trade_id, direction,
                  trade_price as price,
                  trade_amount as amount,
                  ROUND(trade_price * trade_amount, 8) as value,
                  index_price,
                  mark_price,
                  timestamp_ms as timestamp
           FROM trades
           WHERE instrument_name = $1 AND timestamp_ms < $2
           ORDER BY timestamp_ms DESC
           LIMIT $3"#,
    )
    .bind(instrument)
    .bind(before_ts)
    .bind(limit)
    .fetch_all(pool)
    .await
}

pub async fn get_stats(pool: &PgPool) -> Result<StatsRow, sqlx::Error> {
    sqlx::query_as::<_, StatsRow>(
        r#"SELECT COALESCE(COUNT(*), 0) as total_trades,
                  COALESCE(COUNT(DISTINCT instrument_name), 0) as total_instruments,
                  MIN(traded_at) as earliest_trade,
                  MAX(traded_at) as latest_trade
           FROM trades"#,
    )
    .fetch_one(pool)
    .await
}

pub async fn get_stats_text(pool: &PgPool) -> Result<String, sqlx::Error> {
    let stats = get_stats(pool).await?;
    let currencies = get_currency_stats(pool).await?;

    let mut output = format!(
        "Database Stats:\n  Total trades: {}\n  Total instruments: {}\n  Earliest trade: {}\n  Latest trade: {}\n",
        stats.total_trades,
        stats.total_instruments,
        stats.earliest_trade.map(|t| t.to_string()).unwrap_or_else(|| "N/A".into()),
        stats.latest_trade.map(|t| t.to_string()).unwrap_or_else(|| "N/A".into()),
    );

    if !currencies.is_empty() {
        output.push_str("\nPer Currency:\n");
        for row in &currencies {
            output.push_str(&format!(
                "  {}: {} trades, latest {}\n",
                row.currency,
                row.trade_count,
                row.latest_trade
                    .map(|t| t.to_string())
                    .unwrap_or_else(|| "N/A".into()),
            ));
        }
    }

    Ok(output)
}
