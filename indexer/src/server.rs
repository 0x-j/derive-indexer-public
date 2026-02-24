use axum::{
    extract::{Query, State},
    http::StatusCode,
    routing::{get, post},
    Json, Router,
};
use serde::{Deserialize, Serialize};
use sqlx::PgPool;
use std::collections::HashMap;
use std::sync::Arc;
use tokio::sync::Mutex;
use tower_http::cors::{Any, CorsLayer};
use tracing::{error, info};

use crate::config::Config;
use crate::db;
use crate::sync;

#[derive(Clone)]
pub struct AppState {
    pub pool: PgPool,
    pub config: Config,
    pub syncing: Arc<Mutex<HashMap<String, bool>>>,
}

const SUPPORTED_CURRENCIES: &[&str] = &["BTC", "ETH", "HYPE"];

pub fn create_router(pool: PgPool, config: Config) -> Router {
    let cors = CorsLayer::new()
        .allow_origin(Any)
        .allow_methods(Any)
        .allow_headers(Any);

    let mut syncing = HashMap::new();
    for currency in SUPPORTED_CURRENCIES {
        syncing.insert(currency.to_string(), false);
    }

    let state = AppState {
        pool,
        config,
        syncing: Arc::new(Mutex::new(syncing)),
    };

    Router::new()
        .route("/api/instruments", get(get_instruments))
        .route("/api/trades", get(get_trades))
        .route("/api/stats", get(get_stats))
        .route("/api/sync-status", get(get_sync_status))
        .route("/api/sync", post(trigger_sync))
        .layer(cors)
        .with_state(state)
}

#[derive(Deserialize)]
struct InstrumentQuery {
    currency: Option<String>,
}

#[derive(Serialize)]
struct InstrumentResponse {
    instruments: Vec<InstrumentItem>,
}

#[derive(Serialize)]
struct InstrumentItem {
    instrument_name: String,
    currency: String,
    option_type: String,
    strike: String,
    expiry: String,
    trade_count: i64,
    last_trade_at: Option<String>,
}

async fn get_instruments(
    State(state): State<AppState>,
    Query(params): Query<InstrumentQuery>,
) -> Json<InstrumentResponse> {
    let currency = params.currency.unwrap_or_else(|| "ETH".into());
    let rows = match db::list_instruments(&state.pool, &currency).await {
        Ok(rows) => rows,
        Err(e) => {
            error!("Failed to list instruments for {}: {}", currency, e);
            vec![]
        }
    };

    let instruments = rows
        .into_iter()
        .map(|row| {
            let parts: Vec<&str> = row.instrument_name.split('-').collect();
            let (expiry, strike, option_type) = if parts.len() == 4 {
                (
                    parse_expiry_date(parts[1]),
                    parts[2].to_string(),
                    parts[3].to_string(),
                )
            } else {
                (String::new(), String::new(), String::new())
            };

            InstrumentItem {
                instrument_name: row.instrument_name,
                currency: row.currency,
                option_type,
                strike,
                expiry,
                trade_count: row.trade_count,
                last_trade_at: row.last_trade_at.map(|t| t.to_rfc3339()),
            }
        })
        .collect();

    Json(InstrumentResponse { instruments })
}

fn parse_expiry_date(date_str: &str) -> String {
    if date_str.len() == 8 {
        if let (Ok(y), Ok(m), Ok(d)) = (
            date_str[0..4].parse::<u32>(),
            date_str[4..6].parse::<u32>(),
            date_str[6..8].parse::<u32>(),
        ) {
            return format!("{:04}-{:02}-{:02}T08:00:00Z", y, m, d);
        }
    }
    date_str.to_string()
}

#[derive(Deserialize)]
struct TradesQuery {
    instrument: String,
    limit: Option<i64>,
    before: Option<i64>,
}

#[derive(Serialize)]
struct TradesResponse {
    instrument: String,
    trades: Vec<db::TradeRow>,
}

async fn get_trades(
    State(state): State<AppState>,
    Query(params): Query<TradesQuery>,
) -> Json<TradesResponse> {
    let limit = params.limit.unwrap_or(1000).min(5000);
    let trades = match db::get_trades(&state.pool, &params.instrument, limit, params.before).await
    {
        Ok(trades) => trades,
        Err(e) => {
            error!(
                "Failed to fetch trades for {}: {}",
                params.instrument, e
            );
            vec![]
        }
    };

    Json(TradesResponse {
        instrument: params.instrument,
        trades,
    })
}

#[derive(Serialize)]
struct StatsResponse {
    total_trades: i64,
    total_instruments: i64,
    earliest_trade: Option<String>,
    latest_trade: Option<String>,
    sync_states: Vec<CurrencyStats>,
}

#[derive(Serialize)]
struct CurrencyStats {
    currency: String,
    trade_count: i64,
    latest_trade: Option<String>,
}

async fn get_stats(State(state): State<AppState>) -> Json<StatsResponse> {
    let stats = db::get_stats(&state.pool).await.unwrap_or(db::StatsRow {
        total_trades: 0,
        total_instruments: 0,
        earliest_trade: None,
        latest_trade: None,
    });

    let currency_rows = db::get_currency_stats(&state.pool).await.unwrap_or_default();

    let sync_states = currency_rows
        .into_iter()
        .map(|row| CurrencyStats {
            currency: row.currency,
            trade_count: row.trade_count,
            latest_trade: row.latest_trade.map(|t| t.to_rfc3339()),
        })
        .collect();

    Json(StatsResponse {
        total_trades: stats.total_trades,
        total_instruments: stats.total_instruments,
        earliest_trade: stats.earliest_trade.map(|t| t.to_rfc3339()),
        latest_trade: stats.latest_trade.map(|t| t.to_rfc3339()),
        sync_states,
    })
}

// --- Sync status & trigger endpoints ---

#[derive(Serialize)]
struct SyncStatusResponse {
    markets: Vec<MarketSyncStatus>,
}

#[derive(Serialize)]
struct MarketSyncStatus {
    currency: String,
    syncing: bool,
    trade_count: i64,
    latest_trade: Option<String>,
}

async fn get_sync_status(State(state): State<AppState>) -> Json<SyncStatusResponse> {
    let currency_stats = db::get_currency_stats(&state.pool).await.unwrap_or_default();
    let syncing_map = state.syncing.lock().await;

    let mut stats_by_currency: HashMap<String, &db::CurrencyStatsRow> = HashMap::new();
    for row in &currency_stats {
        stats_by_currency.insert(row.currency.clone(), row);
    }

    let markets = SUPPORTED_CURRENCIES
        .iter()
        .map(|currency| {
            let db_stats = stats_by_currency.get(*currency);

            MarketSyncStatus {
                currency: currency.to_string(),
                syncing: syncing_map.get(*currency).copied().unwrap_or(false),
                trade_count: db_stats.map(|s| s.trade_count).unwrap_or(0),
                latest_trade: db_stats.and_then(|s| s.latest_trade.map(|t| t.to_rfc3339())),
            }
        })
        .collect();

    Json(SyncStatusResponse { markets })
}

#[derive(Deserialize)]
struct TriggerSyncRequest {
    currency: String,
}

#[derive(Serialize)]
struct TriggerSyncResponse {
    message: String,
}

async fn trigger_sync(
    State(state): State<AppState>,
    Json(body): Json<TriggerSyncRequest>,
) -> Result<Json<TriggerSyncResponse>, (StatusCode, Json<TriggerSyncResponse>)> {
    let currency = body.currency.trim().to_uppercase();

    if !SUPPORTED_CURRENCIES.contains(&currency.as_str()) {
        return Err((
            StatusCode::BAD_REQUEST,
            Json(TriggerSyncResponse {
                message: format!("Unsupported currency: {}", currency),
            }),
        ));
    }

    {
        let syncing_map = state.syncing.lock().await;
        if syncing_map.get(&currency).copied().unwrap_or(false) {
            return Err((
                StatusCode::CONFLICT,
                Json(TriggerSyncResponse {
                    message: format!("{} sync already in progress", currency),
                }),
            ));
        }
    }

    {
        let mut syncing_map = state.syncing.lock().await;
        syncing_map.insert(currency.clone(), true);
    }

    let syncing = state.syncing.clone();
    let pool = state.pool.clone();
    let config = state.config.clone();
    let currency_clone = currency.clone();

    tokio::spawn(async move {
        info!("Background sync started for {}", currency_clone);
        match sync::run_sync(&pool, &config, &currency_clone).await {
            Ok(()) => info!("Background sync completed for {}", currency_clone),
            Err(e) => error!("Background sync failed for {}: {}", currency_clone, e),
        }

        let mut syncing_map = syncing.lock().await;
        syncing_map.insert(currency_clone, false);
    });

    Ok(Json(TriggerSyncResponse {
        message: format!("Sync started for {}", currency),
    }))
}
