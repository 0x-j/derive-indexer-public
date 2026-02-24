export interface Instrument {
  instrument_name: string;
  currency: string;
  option_type: string;
  strike: string;
  expiry: string;
  trade_count: number;
  last_trade_at: string | null;
}

export interface Trade {
  trade_id: string;
  direction: string;
  price: number;
  amount: number;
  value: number;
  index_price: number;
  mark_price: number;
  timestamp: number;
}

export interface InstrumentsResponse {
  instruments: Instrument[];
}

export interface TradesResponse {
  instrument: string;
  trades: Trade[];
}

export interface Stats {
  total_trades: number;
  total_instruments: number;
  earliest_trade: string | null;
  latest_trade: string | null;
  sync_states: { currency: string; trade_count: number; latest_trade: string | null }[];
}

export interface SyncMarketStatus {
  currency: string;
  syncing: boolean;
  trade_count: number;
  latest_trade: string | null;
}

export interface SyncStatusResponse {
  markets: SyncMarketStatus[];
}
