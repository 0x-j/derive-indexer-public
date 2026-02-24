use std::env;

#[derive(Clone)]
pub struct Config {
    pub database_url: String,
    pub http_address: String,
    pub sync_page_size: i64,
    pub sync_delay_ms: u64,
}

impl Config {
    pub fn from_env() -> Self {
        Self {
            database_url: env::var("DATABASE_URL")
                .unwrap_or_else(|_| "postgres://dev1@localhost:5432/derive_trades".into()),
            http_address: env::var("HTTP_ADDRESS")
                .unwrap_or_else(|_| "https://api.lyra.finance".into()),
            sync_page_size: env::var("SYNC_PAGE_SIZE")
                .ok()
                .and_then(|v| v.parse().ok())
                .unwrap_or(1000),
            sync_delay_ms: env::var("SYNC_DELAY_MS")
                .ok()
                .and_then(|v| v.parse().ok())
                .unwrap_or(100),
        }
    }
}
