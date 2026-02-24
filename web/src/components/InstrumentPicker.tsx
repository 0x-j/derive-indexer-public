"use client";

import { useEffect, useState, useMemo, useCallback, useRef } from "react";
import { fetchInstruments, fetchSyncStatus, triggerSync } from "@/lib/api";
import { Instrument, SyncMarketStatus } from "@/types";

const CURRENCIES = ["ETH", "BTC", "HYPE"];

interface Props {
  onSelect: (instrument: string) => void;
  selected: string | null;
}

type SortKey = "trade_count" | "strike" | "expiry";
type SortDir = "asc" | "desc";

function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffMins = Math.floor(diffMs / 60000);

  if (diffMins < 1) return "just now";
  if (diffMins < 60) return `${diffMins}m ago`;
  const diffHours = Math.floor(diffMins / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 7) return `${diffDays}d ago`;

  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: date.getFullYear() !== now.getFullYear() ? "numeric" : undefined,
  });
}

export default function InstrumentPicker({ onSelect, selected }: Props) {
  const [currency, setCurrency] = useState("HYPE");
  const [instruments, setInstruments] = useState<Instrument[]>([]);
  const [loading, setLoading] = useState(false);
  const [hideExpired, setHideExpired] = useState(true);
  const [expiry, setExpiry] = useState<string | null>(null);
  const [optionType, setOptionType] = useState<string | null>(null);
  const [strike, setStrike] = useState<string | null>(null);
  const [sortKey, setSortKey] = useState<SortKey>("trade_count");
  const [sortDir, setSortDir] = useState<SortDir>("desc");

  // Sync state
  const [markets, setMarkets] = useState<SyncMarketStatus[]>(
    CURRENCIES.map((c) => ({
      currency: c,
      syncing: false,
      trade_count: 0,
      latest_trade: null,
    })),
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

  const handleSync = async (cur: string) => {
    try {
      await triggerSync(cur);
      setMarkets((prev) =>
        prev.map((m) => (m.currency === cur ? { ...m, syncing: true } : m)),
      );
    } catch {
      // ignore — button will remain enabled for retry
    }
  };

  const currentMarket = markets.find((m) => m.currency === currency);

  // Instruments
  useEffect(() => {
    setLoading(true);
    setExpiry(null);
    setOptionType(null);
    setStrike(null);
    fetchInstruments(currency)
      .then((res) => setInstruments(res.instruments))
      .catch(() => setInstruments([]))
      .finally(() => setLoading(false));
  }, [currency]);

  const unexpired = useMemo(() => {
    if (!hideExpired) return instruments;
    const now = new Date().toISOString();
    return instruments.filter((i) => i.expiry >= now);
  }, [instruments, hideExpired]);

  const expiries = useMemo(() => {
    const set = new Set(unexpired.map((i) => i.expiry));
    return Array.from(set).sort().reverse();
  }, [unexpired]);

  const filteredByExpiry = useMemo(
    () => (expiry ? unexpired.filter((i) => i.expiry === expiry) : unexpired),
    [unexpired, expiry],
  );

  const optionTypes = useMemo(() => {
    const set = new Set(filteredByExpiry.map((i) => i.option_type));
    return Array.from(set).sort();
  }, [filteredByExpiry]);

  const filteredByType = useMemo(
    () =>
      optionType
        ? filteredByExpiry.filter((i) => i.option_type === optionType)
        : filteredByExpiry,
    [filteredByExpiry, optionType],
  );

  const strikes = useMemo(() => {
    const set = new Set(filteredByType.map((i) => i.strike));
    return Array.from(set).sort((a, b) => Number(a) - Number(b));
  }, [filteredByType]);

  const finalInstruments = useMemo(() => {
    const filtered = strike
      ? filteredByType.filter((i) => i.strike === strike)
      : filteredByType;
    const sorted = [...filtered].sort((a, b) => {
      let cmp = 0;
      if (sortKey === "trade_count") {
        cmp = a.trade_count - b.trade_count;
      } else if (sortKey === "strike") {
        cmp = Number(a.strike) - Number(b.strike);
      } else if (sortKey === "expiry") {
        cmp = a.expiry.localeCompare(b.expiry);
      }
      return sortDir === "asc" ? cmp : -cmp;
    });
    return sorted;
  }, [filteredByType, strike, sortKey, sortDir]);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir(key === "trade_count" ? "desc" : "asc");
    }
  };

  const sortIndicator = (key: SortKey) =>
    sortKey === key ? (sortDir === "asc" ? " \u25B2" : " \u25BC") : "";

  const selectClass =
    "bg-gray-900/60 border border-gray-600 text-gray-200 rounded-md px-3 py-1.5 text-sm focus:outline-none focus:border-indigo-500 transition-colors";

  const typeOptions: { value: string | null; label: string }[] = [
    { value: null, label: "All" },
    ...optionTypes.map((t) => ({
      value: t,
      label: t === "C" ? "Call" : "Put",
    })),
  ];

  return (
    <div className="bg-gray-800/50 border border-gray-700 rounded-lg overflow-hidden">
      {/* Currency tabs with sync info */}
      <div className="flex border-b border-gray-700">
        {CURRENCIES.map((c) => {
          const market = markets.find((m) => m.currency === c);
          const isActive = currency === c;
          return (
            <button
              key={c}
              onClick={() => setCurrency(c)}
              className={`flex-1 px-4 py-3 transition-colors relative ${
                isActive ? "bg-gray-800/80" : "hover:bg-gray-800/40"
              }`}
            >
              <div className="flex items-center justify-center gap-2">
                <span
                  className={`inline-block w-1.5 h-1.5 rounded-full flex-shrink-0 ${
                    market?.syncing
                      ? "bg-yellow-400 animate-pulse"
                      : "bg-green-400"
                  }`}
                />
                <span
                  className={`font-semibold text-sm ${
                    isActive ? "text-indigo-400" : "text-gray-400"
                  }`}
                >
                  {c}
                </span>
                {market && market.trade_count > 0 && (
                  <span className="text-xs text-gray-500 tabular-nums">
                    {market.trade_count.toLocaleString()}
                  </span>
                )}
              </div>
              {isActive && (
                <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-indigo-500" />
              )}
            </button>
          );
        })}
      </div>

      {/* Sync status bar for active currency */}
      <div className="flex items-center gap-4 px-4 py-2 border-b border-gray-700/50 bg-gray-800/30 text-xs">
        <span className="text-gray-400">
          {currentMarket?.trade_count.toLocaleString() ?? 0} trades synced
        </span>
        <span className="text-gray-500">
          Latest:{" "}
          <span className="text-gray-400">
            {currentMarket?.latest_trade
              ? formatTimestamp(currentMarket.latest_trade)
              : "None"}
          </span>
        </span>
        <button
          onClick={() => handleSync(currency)}
          disabled={currentMarket?.syncing}
          className="ml-auto px-3 py-1 bg-gray-700 hover:bg-gray-600 text-gray-200 rounded text-xs transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {currentMarket?.syncing ? (
            <span className="flex items-center gap-1.5">
              <svg
                className="animate-spin h-3 w-3"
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
            "Sync"
          )}
        </button>
      </div>

      {/* Filters row */}
      <div className="flex flex-wrap items-center gap-3 px-4 py-3 border-b border-gray-700/50">
        <select
          className={selectClass}
          value={expiry || ""}
          onChange={(e) => {
            setExpiry(e.target.value || null);
            setOptionType(null);
            setStrike(null);
          }}
        >
          <option value="">All expiries</option>
          {expiries.map((e) => (
            <option key={e} value={e}>
              {e.split("T")[0]}
            </option>
          ))}
        </select>

        {/* Call/Put toggle pills */}
        <div className="flex rounded-md overflow-hidden border border-gray-600">
          {typeOptions.map((opt) => (
            <button
              key={opt.label}
              onClick={() => {
                setOptionType(opt.value);
                setStrike(null);
              }}
              className={`px-3 py-1.5 text-sm transition-colors ${
                optionType === opt.value
                  ? "bg-indigo-600 text-white"
                  : "bg-gray-900/60 text-gray-400 hover:text-gray-200"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <select
          className={selectClass}
          value={strike || ""}
          onChange={(e) => setStrike(e.target.value || null)}
        >
          <option value="">All strikes</option>
          {strikes.map((s) => (
            <option key={s} value={s}>
              {Number(s).toLocaleString()}
            </option>
          ))}
        </select>

        <label className="flex items-center gap-1.5 text-xs text-gray-400 cursor-pointer select-none ml-auto">
          <input
            type="checkbox"
            checked={hideExpired}
            onChange={(e) => {
              setHideExpired(e.target.checked);
              setExpiry(null);
              setOptionType(null);
              setStrike(null);
            }}
            className="accent-indigo-500"
          />
          Hide expired
        </label>

        <span className="text-xs text-gray-500">
          {finalInstruments.length} instrument
          {finalInstruments.length !== 1 ? "s" : ""}
        </span>
      </div>

      {/* Instrument table */}
      {loading ? (
        <div className="flex items-center justify-center py-12 text-gray-400 text-sm">
          <svg
            className="animate-spin h-4 w-4 mr-2"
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
          Loading...
        </div>
      ) : finalInstruments.length === 0 ? (
        <div className="flex items-center justify-center py-12 text-gray-500 text-sm">
          No instruments found. Run sync first.
        </div>
      ) : (
        <div className="max-h-72 overflow-y-auto">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-gray-800 text-gray-500 text-xs uppercase tracking-wider">
              <tr>
                <th className="px-4 py-2 text-left font-medium">Instrument</th>
                <th
                  className="px-4 py-2 text-right font-medium cursor-pointer select-none hover:text-gray-300 transition-colors"
                  onClick={() => toggleSort("expiry")}
                >
                  Expiry{sortIndicator("expiry")}
                </th>
                <th
                  className="px-4 py-2 text-right font-medium cursor-pointer select-none hover:text-gray-300 transition-colors"
                  onClick={() => toggleSort("strike")}
                >
                  Strike{sortIndicator("strike")}
                </th>
                <th
                  className="px-4 py-2 text-right font-medium cursor-pointer select-none hover:text-gray-300 transition-colors"
                  onClick={() => toggleSort("trade_count")}
                >
                  Trades{sortIndicator("trade_count")}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-700/30">
              {finalInstruments.map((inst) => (
                <tr
                  key={inst.instrument_name}
                  className={`cursor-pointer transition-colors ${
                    selected === inst.instrument_name
                      ? "bg-indigo-900/40 hover:bg-indigo-900/50"
                      : "hover:bg-gray-700/40"
                  }`}
                  onClick={() => onSelect(inst.instrument_name)}
                >
                  <td className="px-4 py-2 font-mono text-gray-200">
                    {inst.instrument_name}
                  </td>
                  <td className="px-4 py-2 text-right text-gray-400">
                    {inst.expiry.split("T")[0]}
                  </td>
                  <td className="px-4 py-2 text-right text-gray-400 font-mono">
                    {Number(inst.strike).toLocaleString()}
                  </td>
                  <td className="px-4 py-2 text-right text-gray-400 tabular-nums">
                    {inst.trade_count.toLocaleString()}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
