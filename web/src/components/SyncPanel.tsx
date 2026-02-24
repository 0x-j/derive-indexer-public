'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { fetchSyncStatus, triggerSync } from '@/lib/api';
import { SyncMarketStatus } from '@/types';

const MARKETS = ['BTC', 'ETH', 'HYPE'];

export default function SyncPanel() {
  const [markets, setMarkets] = useState<SyncMarketStatus[]>(
    MARKETS.map((c) => ({
      currency: c,
      syncing: false,
      trade_count: 0,
      latest_trade: null,
    }))
  );
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const loadStatus = useCallback(async () => {
    try {
      const data = await fetchSyncStatus();
      setMarkets(data.markets);
    } catch {
      // keep current state on error
    }
  }, []);

  useEffect(() => {
    loadStatus();
  }, [loadStatus]);

  const anySyncing = markets.some((m) => m.syncing);

  useEffect(() => {
    if (anySyncing) {
      intervalRef.current = setInterval(loadStatus, 3000);
    } else {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
    }
    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current);
    };
  }, [anySyncing, loadStatus]);

  const handleSync = async (currency: string) => {
    try {
      await triggerSync(currency);
      setMarkets((prev) =>
        prev.map((m) =>
          m.currency === currency ? { ...m, syncing: true } : m
        )
      );
    } catch {
      // ignore — button will remain enabled for retry
    }
  };

  return (
    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
      {markets.map((market) => (
        <div
          key={market.currency}
          className="bg-gray-800 border border-gray-700 rounded-lg p-4"
        >
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <span
                className={`inline-block w-2 h-2 rounded-full ${
                  market.syncing ? 'bg-yellow-400 animate-pulse' : 'bg-green-400'
                }`}
              />
              <span className="font-semibold text-gray-100">
                {market.currency}
              </span>
            </div>
            <button
              onClick={() => handleSync(market.currency)}
              disabled={market.syncing}
              className="px-3 py-1 bg-gray-700 hover:bg-gray-600 text-gray-200 rounded text-sm transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {market.syncing ? (
                <span className="flex items-center gap-1.5">
                  <svg
                    className="animate-spin h-3.5 w-3.5"
                    viewBox="0 0 24 24"
                    fill="none"
                  >
                    <circle
                      className="opacity-25"
                      cx="12"
                      cy="12"
                      r="10"
                      stroke="currentColor"
                      strokeWidth="4"
                    />
                    <path
                      className="opacity-75"
                      fill="currentColor"
                      d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"
                    />
                  </svg>
                  Syncing...
                </span>
              ) : (
                'Sync'
              )}
            </button>
          </div>

          <div className="space-y-1 text-sm">
            <div className="flex justify-between">
              <span className="text-gray-400">Trades</span>
              <span className="text-gray-200">
                {market.trade_count.toLocaleString()}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-gray-400">Latest trade</span>
              <span className="text-gray-300 text-xs">
                {market.latest_trade
                  ? formatTimestamp(market.latest_trade)
                  : 'None'}
              </span>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffMins = Math.floor(diffMs / 60000);

  if (diffMins < 1) return 'just now';
  if (diffMins < 60) return `${diffMins}m ago`;
  const diffHours = Math.floor(diffMins / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 7) return `${diffDays}d ago`;

  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: date.getFullYear() !== now.getFullYear() ? 'numeric' : undefined,
  });
}
