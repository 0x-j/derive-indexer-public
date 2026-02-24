'use client';

import { useState, useMemo } from 'react';
import { Trade } from '@/types';

interface Props {
  trades: Trade[];
  onLoadMore: () => void;
  hasMore: boolean;
  loading: boolean;
}

type SortColumn = 'timestamp' | 'price' | 'amount' | 'value' | 'index_price';
type SortDir = 'asc' | 'desc';

function formatTime(timestampMs: number): string {
  return new Date(timestampMs).toLocaleString();
}

function formatNumber(n: number, decimals = 2): string {
  return n.toLocaleString(undefined, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export default function TradeTable({ trades, onLoadMore, hasMore, loading }: Props) {
  const [sortCol, setSortCol] = useState<SortColumn>('timestamp');
  const [sortDir, setSortDir] = useState<SortDir>('desc');

  const sorted = useMemo(() => {
    return [...trades].sort((a, b) => {
      const av = a[sortCol];
      const bv = b[sortCol];
      return sortDir === 'asc' ? av - bv : bv - av;
    });
  }, [trades, sortCol, sortDir]);

  if (trades.length === 0) {
    return (
      <div className="text-center text-gray-500 py-8">
        No trades to display
      </div>
    );
  }

  const toggleSort = (col: SortColumn) => {
    if (sortCol === col) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortCol(col);
      setSortDir('desc');
    }
  };

  const arrow = (col: SortColumn) => {
    if (sortCol !== col) return '';
    return sortDir === 'asc' ? ' \u25B2' : ' \u25BC';
  };

  const sortableClass = 'cursor-pointer select-none hover:text-gray-200 transition-colors';

  return (
    <div>
      <div className="overflow-x-auto border border-gray-700 rounded">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-gray-700 text-gray-400">
              <th
                className={`px-4 py-2 text-left ${sortableClass}`}
                onClick={() => toggleSort('timestamp')}
              >
                Time{arrow('timestamp')}
              </th>
              <th className="px-4 py-2 text-left">Side</th>
              <th
                className={`px-4 py-2 text-right ${sortableClass}`}
                onClick={() => toggleSort('price')}
              >
                Price{arrow('price')}
              </th>
              <th
                className={`px-4 py-2 text-right ${sortableClass}`}
                onClick={() => toggleSort('amount')}
              >
                Amount{arrow('amount')}
              </th>
              <th
                className={`px-4 py-2 text-right ${sortableClass}`}
                onClick={() => toggleSort('value')}
              >
                Value{arrow('value')}
              </th>
              <th
                className={`px-4 py-2 text-right ${sortableClass}`}
                onClick={() => toggleSort('index_price')}
              >
                Index Price{arrow('index_price')}
              </th>
            </tr>
          </thead>
          <tbody>
            {sorted.map((trade) => (
              <tr
                key={trade.trade_id}
                className="border-b border-gray-800 hover:bg-gray-800/50 transition-colors"
              >
                <td className="px-4 py-2 text-gray-300 whitespace-nowrap">
                  {formatTime(trade.timestamp)}
                </td>
                <td className="px-4 py-2">
                  <span
                    className={`font-semibold ${
                      trade.direction === 'buy' ? 'text-green-400' : 'text-red-400'
                    }`}
                  >
                    {trade.direction.toUpperCase()}
                  </span>
                </td>
                <td className="px-4 py-2 text-right font-mono">
                  {formatNumber(trade.price, 4)}
                </td>
                <td className="px-4 py-2 text-right font-mono">
                  {formatNumber(trade.amount, 2)}
                </td>
                <td className="px-4 py-2 text-right font-mono">
                  {formatNumber(trade.value, 2)}
                </td>
                <td className="px-4 py-2 text-right font-mono text-gray-400">
                  {formatNumber(trade.index_price, 2)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {hasMore && (
        <div className="mt-3 text-center">
          <button
            onClick={onLoadMore}
            disabled={loading}
            className="px-4 py-2 bg-gray-700 hover:bg-gray-600 text-gray-200 rounded text-sm transition-colors disabled:opacity-50"
          >
            {loading ? 'Loading...' : 'Load More'}
          </button>
        </div>
      )}
    </div>
  );
}
