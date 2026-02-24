"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import {
  createChart,
  createSeriesMarkers,
  LineSeries,
  HistogramSeries,
  UTCTimestamp,
  IChartApi,
  ISeriesApi,
  SeriesType,
} from "lightweight-charts";
import { HttpTransport, InfoClient } from "@nktkas/hyperliquid";
import { Trade } from "@/types";

interface Props {
  trades: Trade[];
  instrument: string;
}

interface Candle {
  time: number; // seconds
  close: number;
}

interface Legend {
  underlying: string | null;
  option: string | null;
  volume: string | null;
  time: string | null;
}

async function fetchUnderlyingCandles(
  coin: string,
  startMs: number,
  endMs: number,
): Promise<Candle[]> {
  const transport = new HttpTransport();
  const info = new InfoClient({ transport });

  const rangeHours = (endMs - startMs) / (1000 * 60 * 60);
  let interval: "1m" | "5m" | "15m" | "1h" | "4h" | "1d";
  if (rangeHours <= 72) interval = "1m";
  else if (rangeHours <= 360) interval = "5m";
  else if (rangeHours <= 720) interval = "15m";
  else if (rangeHours <= 2160) interval = "1h";
  else interval = "4h";

  const data = await info.candleSnapshot({
    coin,
    interval,
    startTime: startMs,
    endTime: endMs,
  });

  return data.map((c) => ({
    time: Math.floor(c.t / 1000),
    close: Number(c.c),
  }));
}

export default function TradeChart({ trades, instrument }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const [candles, setCandles] = useState<Candle[]>([]);
  const [legend, setLegend] = useState<Legend>({
    underlying: null,
    option: null,
    volume: null,
    time: null,
  });

  const coin = instrument.split("-")[0] || "";

  useEffect(() => {
    if (trades.length === 0 || !coin) {
      setCandles([]);
      return;
    }

    const timestamps = trades.map((t) => t.timestamp);
    const startMs = Math.min(...timestamps);
    const endMs = Date.now();

    fetchUnderlyingCandles(coin, startMs, endMs)
      .then(setCandles)
      .catch(() => setCandles([]));
  }, [trades, coin]);

  const legendRef = useRef(legend);
  legendRef.current = legend;

  const handleCrosshairMove = useCallback(
    (
      optionSeries: ISeriesApi<SeriesType>,
      volumeSeries: ISeriesApi<SeriesType> | null,
      candlesRef: Candle[],
    ) => {
      return (param: {
        time?: UTCTimestamp;
        seriesData: Map<ISeriesApi<SeriesType>, { value?: number }>;
      }) => {
        if (!param.time) {
          if (legendRef.current.time !== null) {
            setLegend({
              underlying: null,
              option: null,
              volume: null,
              time: null,
            });
          }
          return;
        }

        const ts = param.time as number;
        const date = new Date(ts * 1000);
        const timeStr = date.toLocaleString();

        const optionData = param.seriesData.get(optionSeries);
        const volumeData = volumeSeries
          ? param.seriesData.get(volumeSeries)
          : null;

        // Find closest candle by timestamp
        let underlyingStr: string | null = null;
        if (candlesRef.length > 0) {
          let closest = candlesRef[0];
          let minDiff = Math.abs(closest.time - ts);
          for (const c of candlesRef) {
            const diff = Math.abs(c.time - ts);
            if (diff < minDiff) {
              minDiff = diff;
              closest = c;
            }
          }
          underlyingStr = closest.close.toFixed(2);
        }

        setLegend({
          time: timeStr,
          option:
            optionData?.value != null ? optionData.value.toFixed(4) : null,
          underlying: underlyingStr,
          volume:
            volumeData?.value != null ? volumeData.value.toFixed(2) : null,
        });
      };
    },
    [],
  );

  useEffect(() => {
    if (!containerRef.current) return;

    if (chartRef.current) {
      chartRef.current.remove();
      chartRef.current = null;
    }

    if (trades.length === 0) return;

    const chart = createChart(containerRef.current, {
      width: containerRef.current.clientWidth,
      height: 400,
      layout: {
        background: { color: "#1a1a2e" },
        textColor: "#e0e0e0",
      },
      grid: {
        vertLines: { color: "#2a2a3e" },
        horzLines: { color: "#2a2a3e" },
      },
      timeScale: {
        timeVisible: true,
        secondsVisible: false,
      },
      crosshair: {
        mode: 0,
      },
      rightPriceScale: {
        visible: true,
      },
      leftPriceScale: {
        visible: candles.length >= 2,
      },
    });

    chartRef.current = chart;

    // Option price series (right axis)
    const optionSeries = chart.addSeries(LineSeries, {
      color: "#7c8aff",
      lineWidth: 2,
      crosshairMarkerVisible: true,
      priceFormat: { type: "price", precision: 4, minMove: 0.0001 },
      priceScaleId: "right",
      title: "Option",
    });

    const sorted = [...trades].sort((a, b) => a.timestamp - b.timestamp);
    const deduped = new Map<number, Trade>();
    for (const t of sorted) {
      deduped.set(Math.floor(t.timestamp / 1000), t);
    }
    const chartTrades = Array.from(deduped.values());

    optionSeries.setData(
      chartTrades.map((t) => ({
        time: Math.floor(t.timestamp / 1000) as UTCTimestamp,
        value: t.price,
      })),
    );

    if (chartTrades.length <= 50) {
      createSeriesMarkers(
        optionSeries,
        chartTrades.map((t) => ({
          time: Math.floor(t.timestamp / 1000) as UTCTimestamp,
          position: "inBar" as const,
          shape: "circle" as const,
          color: t.direction === "buy" ? "#26a69a" : "#ef5350",
          size: 1,
        })),
      );
    }

    // Volume series (bottom of chart)
    const volumeSeries = chart.addSeries(HistogramSeries, {
      priceFormat: { type: "volume" },
      priceScaleId: "volume",
    });

    chart.priceScale("volume").applyOptions({
      scaleMargins: { top: 0.8, bottom: 0 },
    });

    // Aggregate volume per second — sum amounts, color by net direction
    const volumeByTime = new Map<number, { buy: number; sell: number }>();
    for (const t of sorted) {
      const timeSec = Math.floor(t.timestamp / 1000);
      const entry = volumeByTime.get(timeSec) || { buy: 0, sell: 0 };
      if (t.direction === "buy") {
        entry.buy += t.amount;
      } else {
        entry.sell += t.amount;
      }
      volumeByTime.set(timeSec, entry);
    }

    const volumeData = Array.from(volumeByTime.entries())
      .sort(([a], [b]) => a - b)
      .map(([timeSec, vol]) => ({
        time: timeSec as UTCTimestamp,
        value: vol.buy + vol.sell,
        color:
          vol.buy >= vol.sell
            ? "rgba(38, 166, 154, 0.5)"
            : "rgba(239, 83, 80, 0.5)",
      }));

    volumeSeries.setData(volumeData);

    // Underlying price series (left axis)
    if (candles.length >= 2) {
      const underlyingSeries = chart.addSeries(LineSeries, {
        color: "#f5a623",
        lineWidth: 1,
        crosshairMarkerVisible: false,
        priceFormat: { type: "price", precision: 2, minMove: 0.01 },
        priceScaleId: "left",
        title: coin,
      });

      underlyingSeries.setData(
        candles.map((c) => ({
          time: c.time as UTCTimestamp,
          value: c.close,
        })),
      );
    }

    // Subscribe to crosshair for legend
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    chart.subscribeCrosshairMove(
      handleCrosshairMove(
        optionSeries as any,
        volumeSeries as any,
        candles,
      ) as any,
    );

    chart.timeScale().fitContent();

    const handleResize = () => {
      if (containerRef.current) {
        chart.applyOptions({ width: containerRef.current.clientWidth });
      }
    };
    window.addEventListener("resize", handleResize);

    return () => {
      window.removeEventListener("resize", handleResize);
      chart.remove();
      chartRef.current = null;
    };
  }, [trades, instrument, candles, coin, handleCrosshairMove]);

  if (trades.length === 0) {
    return (
      <div className="h-[400px] flex items-center justify-center bg-[#1a1a2e] rounded border border-gray-700">
        <p className="text-gray-500">Select an instrument to view trades</p>
      </div>
    );
  }

  return (
    <div className="relative rounded border border-gray-700">
      {legend.time && (
        <div className="absolute top-2 left-2 z-10 bg-[#1a1a2e]/90 rounded px-3 py-1.5 text-xs space-y-0.5 pointer-events-none">
          <div className="text-gray-400">{legend.time}</div>
          {legend.underlying && (
            <div>
              <span className="text-[#f5a623]">{coin}:</span>{" "}
              <span className="text-gray-200 font-mono">
                ${legend.underlying}
              </span>
            </div>
          )}
          {legend.option && (
            <div>
              <span className="text-[#7c8aff]">Option:</span>{" "}
              <span className="text-gray-200 font-mono">${legend.option}</span>
            </div>
          )}
          {legend.volume && (
            <div>
              <span className="text-gray-400">Vol:</span>{" "}
              <span className="text-gray-200 font-mono">{legend.volume}</span>
            </div>
          )}
        </div>
      )}
      <div ref={containerRef} />
    </div>
  );
}
