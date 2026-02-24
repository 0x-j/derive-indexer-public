import { InstrumentsResponse, TradesResponse, Stats, SyncStatusResponse } from '@/types';

const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8080';

export async function fetchInstruments(currency: string): Promise<InstrumentsResponse> {
  const res = await fetch(`${API_BASE}/api/instruments?currency=${currency}`);
  if (!res.ok) throw new Error(`Failed to fetch instruments: ${res.statusText}`);
  return res.json();
}

export async function fetchTrades(
  instrument: string,
  limit = 1000,
  before?: number
): Promise<TradesResponse> {
  const params = new URLSearchParams({ instrument, limit: String(limit) });
  if (before) params.set('before', String(before));
  const res = await fetch(`${API_BASE}/api/trades?${params}`);
  if (!res.ok) throw new Error(`Failed to fetch trades: ${res.statusText}`);
  const data = await res.json();
  data.trades = data.trades.map((t: Record<string, unknown>) => ({
    ...t,
    price: Number(t.price),
    amount: Number(t.amount),
    value: Number(t.value),
    index_price: Number(t.index_price),
    mark_price: Number(t.mark_price),
  }));
  return data;
}

export async function fetchStats(): Promise<Stats> {
  const res = await fetch(`${API_BASE}/api/stats`);
  if (!res.ok) throw new Error(`Failed to fetch stats: ${res.statusText}`);
  return res.json();
}

export async function fetchSyncStatus(): Promise<SyncStatusResponse> {
  const res = await fetch(`${API_BASE}/api/sync-status`);
  if (!res.ok) throw new Error(`Failed to fetch sync status: ${res.statusText}`);
  return res.json();
}

export async function triggerSync(currency: string): Promise<{ message: string }> {
  const res = await fetch(`${API_BASE}/api/sync`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ currency }),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({ message: res.statusText }));
    throw new Error(data.message || res.statusText);
  }
  return res.json();
}
