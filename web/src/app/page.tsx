'use client';

import { useState, useCallback, useEffect, Suspense } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import InstrumentPicker from '@/components/InstrumentPicker';
import TradeChart from '@/components/TradeChart';
import TradeTable from '@/components/TradeTable';
import { fetchTrades, fetchStats } from '@/lib/api';
import { Trade, Stats } from '@/types';

function HomeContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const [selected, setSelected] = useState<string | null>(searchParams.get('instrument'));
  const [trades, setTrades] = useState<Trade[]>([]);
  const [loading, setLoading] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [stats, setStats] = useState<Stats | null>(null);

  useEffect(() => {
    fetchStats().then(setStats).catch(() => {});
  }, []);

  const loadTrades = useCallback(async (instrument: string, before?: number) => {
    setLoading(true);
    try {
      const res = await fetchTrades(instrument, 1000, before);
      if (before) {
        setTrades((prev) => [...prev, ...res.trades]);
      } else {
        setTrades(res.trades);
      }
      setHasMore(res.trades.length === 1000);
    } catch (err) {
      console.error('Failed to load trades:', err);
      if (!before) setTrades([]);
    } finally {
      setLoading(false);
    }
  }, []);

  // Load trades from URL param on mount
  useEffect(() => {
    const instrument = searchParams.get('instrument');
    if (instrument) {
      loadTrades(instrument);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSelect = useCallback(
    (instrument: string) => {
      setSelected(instrument);
      const params = new URLSearchParams(searchParams.toString());
      params.set('instrument', instrument);
      router.replace(`?${params.toString()}`);
      loadTrades(instrument);
    },
    [loadTrades, searchParams, router]
  );

  const handleLoadMore = useCallback(() => {
    if (!selected || trades.length === 0) return;
    const sorted = [...trades].sort((a, b) => b.timestamp - a.timestamp);
    const oldest = sorted[sorted.length - 1];
    loadTrades(selected, oldest.timestamp);
  }, [selected, trades, loadTrades]);

  return (
    <div className="min-h-screen p-6 max-w-7xl mx-auto">
      <header className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold">Derive Option Trades</h1>
        {stats && (
          <div className="text-sm text-gray-400 text-right">
            <span>{stats.total_trades.toLocaleString()} trades</span>
            <span className="mx-2">|</span>
            <span>{stats.total_instruments.toLocaleString()} instruments</span>
          </div>
        )}
      </header>

      <section className="mb-6">
        <InstrumentPicker onSelect={handleSelect} selected={selected} />
      </section>

      <section className="mb-6">
        <h2 className="text-lg font-semibold mb-3">
          Price Chart
          {selected && (
            <>
              <span className="text-sm font-normal font-mono text-indigo-400 ml-3">
                {selected}
              </span>
              <span className="text-sm font-normal text-gray-500 ml-2">
                {trades.length} trades loaded
              </span>
            </>
          )}
        </h2>
        <TradeChart trades={trades} instrument={selected || ''} />
      </section>

      <section>
        <h2 className="text-lg font-semibold mb-3">All Trades</h2>
        <TradeTable
          trades={trades}
          onLoadMore={handleLoadMore}
          hasMore={hasMore}
          loading={loading}
        />
      </section>
    </div>
  );
}

export default function Home() {
  return (
    <Suspense>
      <HomeContent />
    </Suspense>
  );
}
