use sqlx::PgPool;
use std::time::Duration;
use tracing::{info, warn};

use orderbook_types::generated::public_get_trade_history::{
    InstrumentType, LiquidityRole, PublicGetTradeHistoryParamsSchema,
    PublicGetTradeHistoryResponseSchema, TxStatus,
};
use crate::config::Config;
use crate::db;

pub async fn run_sync(pool: &PgPool, config: &Config, currency: &str) -> anyhow::Result<()> {
    let client = reqwest::Client::new();
    info!("Starting sync for {}", currency);
    sync_currency(pool, config, &client, currency).await?;
    Ok(())
}

async fn sync_currency(
    pool: &PgPool,
    config: &Config,
    client: &reqwest::Client,
    currency: &str,
) -> anyhow::Result<()> {
    let (from_timestamp, mut total_trades) = db::get_resume_state(pool, currency).await?;

    let now_ms = chrono::Utc::now().timestamp_millis();

    info!(
        "{}: resuming from timestamp {}, {} trades so far",
        currency, from_timestamp, total_trades
    );

    let mut page = 1i64;
    let mut new_trades = 0u64;

    loop {
        let params = PublicGetTradeHistoryParamsSchema {
            instrument_type: Some(InstrumentType::Option),
            currency: Some(currency.to_string()),
            from_timestamp,
            to_timestamp: now_ms,
            page,
            page_size: config.sync_page_size,
            tx_status: TxStatus::Settled,
            instrument_name: None,
            trade_id: None,
            tx_hash: None,
        };

        let url = format!("{}/public/get_trade_history", config.http_address);

        let response = loop {
            let resp = client.post(&url).json(&params).send().await?;

            if resp.status() == reqwest::StatusCode::TOO_MANY_REQUESTS {
                warn!("{}: rate limited, backing off 5s", currency);
                tokio::time::sleep(Duration::from_secs(5)).await;
                continue;
            }

            let body = resp.text().await?;
            match serde_json::from_str::<PublicGetTradeHistoryResponseSchema>(&body) {
                Ok(parsed) => break parsed,
                Err(e) => {
                    warn!("{}: failed to parse response: {} — body: {}", currency, e, &body[..body.len().min(500)]);
                    return Err(e.into());
                }
            }
        };

        let result = response.result;

        // Keep only taker side — each trade appears twice (maker + taker),
        // the taker direction indicates whether the market was bought or sold into.
        let taker_trades: Vec<_> = result.trades.iter()
            .filter(|t| t.liquidity_role == LiquidityRole::Taker)
            .collect();

        let inserted = db::insert_trades(pool, &taker_trades).await?;
        new_trades += inserted;
        total_trades += inserted as i64;

        info!(
            "{}: page {}/{} — {} trades, {} new",
            currency, page, result.pagination.num_pages, taker_trades.len(), inserted
        );

        if page >= result.pagination.num_pages {
            break;
        }

        page += 1;
        tokio::time::sleep(Duration::from_millis(config.sync_delay_ms)).await;
    }

    info!(
        "{}: sync complete — {} new trades ({} total)",
        currency, new_trades, total_trades
    );

    Ok(())
}
