mod config;
mod db;
mod server;
mod sync;

use clap::{Parser, Subcommand};
use sqlx::postgres::PgPoolOptions;
use tracing::info;

#[derive(Parser)]
#[command(name = "derive-option-trades")]
#[command(about = "Collect and visualize Derive option trades")]
struct Cli {
    #[command(subcommand)]
    command: Commands,
}

#[derive(Subcommand)]
enum Commands {
    /// Start the REST API server
    Serve {
        /// Port to listen on
        #[arg(long, default_value = "8080")]
        port: u16,
    },
    /// List instruments with trade counts
    Instruments {
        /// Filter by currency
        #[arg(long, default_value = "ETH")]
        currency: String,
    },
    /// Show database stats
    Stats,
}

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    dotenvy::dotenv().ok();

    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "info".into()),
        )
        .init();

    let config = config::Config::from_env();
    let cli = Cli::parse();

    let pool = PgPoolOptions::new()
        .max_connections(5)
        .connect(&config.database_url)
        .await?;

    db::run_migrations(&pool).await?;

    match cli.command {
        Commands::Serve { port } => {
            let app = server::create_router(pool, config);
            let addr = format!("0.0.0.0:{}", port);
            info!("Starting server on {}", addr);
            let listener = tokio::net::TcpListener::bind(&addr).await?;
            axum::serve(listener, app).await?;
        }
        Commands::Instruments { currency } => {
            let instruments = db::list_instruments(&pool, &currency).await?;
            if instruments.is_empty() {
                println!("No instruments found for {}. Run 'sync' first.", currency);
            } else {
                println!("{:<40} {:>8} {}", "Instrument", "Trades", "Last Trade");
                println!("{}", "-".repeat(70));
                for inst in instruments {
                    println!(
                        "{:<40} {:>8} {}",
                        inst.instrument_name,
                        inst.trade_count,
                        inst.last_trade_at
                            .map(|t| t.format("%Y-%m-%d %H:%M").to_string())
                            .unwrap_or_else(|| "N/A".into()),
                    );
                }
            }
        }
        Commands::Stats => {
            let stats = db::get_stats_text(&pool).await?;
            println!("{}", stats);
        }
    }

    Ok(())
}
