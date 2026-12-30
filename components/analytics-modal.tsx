"use client";

import { BarChart3, LoaderCircle, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";

type RangeKey = "hour" | "day" | "month";

type Bucket = {
  key: string;
  label: string;
  sentWords: number;
  receivedWords: number;
  sentMessages: number;
  receivedMessages: number;
};

type AnalyticsResponse = {
  range: RangeKey;
  totals: {
    sentWords: number;
    receivedWords: number;
    totalWords: number;
    sentMessages: number;
    receivedMessages: number;
    totalMessages: number;
  };
  buckets: Bucket[];
  updatedAt: string;
};

type Props = {
  refreshKey: number;
  conversationId?: string;
};

export function AnalyticsModal({ refreshKey, conversationId }: Props) {
  const [range, setRange] = useState<RangeKey>("day");
  const [data, setData] = useState<AnalyticsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [manualTick, setManualTick] = useState(0);

  const loadAnalytics = useCallback(async (selectedRange: RangeKey, signal?: AbortSignal) => {
    const tzOffset = new Date().getTimezoneOffset();
    const params = new URLSearchParams({
      range: selectedRange,
      tzOffset: String(tzOffset),
    });
    if (conversationId) params.set("conversationId", conversationId);

    const response = await fetch(`/api/analytics?${params.toString()}`, { signal });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error ?? "Could not load analytics.");
    return result as AnalyticsResponse;
  }, [conversationId]);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    loadAnalytics(range, controller.signal)
      .then((res) => {
        if (active) {
          setError("");
          setData(res);
          setLoading(false);
        }
      })
      .catch((cause: unknown) => {
        if (!active || (cause instanceof Error && cause.name === "AbortError")) return;
        setError(cause instanceof Error ? cause.message : "Could not load analytics.");
        setLoading(false);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [loadAnalytics, range, refreshKey, manualTick]);

  const maxWords = useMemo(() => {
    if (!data?.buckets.length) return 1;
    return Math.max(
      1,
      ...data.buckets.map((bucket) => Math.max(bucket.sentWords, bucket.receivedWords)),
    );
  }, [data]);

  const rangeDescription =
    range === "hour" ? "Last 24 hours" : range === "day" ? "Last 30 days" : "Last 12 months";

  return (
    <div className="analytics-panel">
      <div className="analytics-toolbar">
        <div className="analytics-tabs" role="tablist" aria-label="Analytics timeframe">
          {(["hour", "day", "month"] as const).map((key) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={range === key}
              className={`analytics-tab${range === key ? " analytics-tab-active" : ""}`}
              onClick={() => {
                setLoading(true);
                setRange(key);
              }}
            >
              {key === "hour" ? "Hour" : key === "day" ? "Day" : "Month"}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="analytics-refresh-btn"
          onClick={() => {
            setLoading(true);
            setManualTick((n) => n + 1);
          }}
          aria-label="Refresh analytics"
          title="Refresh analytics"
        >
          <RefreshCw size={14} className={loading ? "spin" : ""} />
        </button>
      </div>

      {error ? <div className="inline-error">{error}</div> : null}

      <div className="analytics-kpis">
        <div className="analytics-kpi analytics-kpi-sent">
          <span>Sent words</span>
          <strong>{(data?.totals.sentWords ?? 0).toLocaleString()}</strong>
          <small>{(data?.totals.sentMessages ?? 0).toLocaleString()} msgs</small>
        </div>
        <div className="analytics-kpi analytics-kpi-received">
          <span>Received words</span>
          <strong>{(data?.totals.receivedWords ?? 0).toLocaleString()}</strong>
          <small>{(data?.totals.receivedMessages ?? 0).toLocaleString()} msgs</small>
        </div>
        <div className="analytics-kpi">
          <span>Total words</span>
          <strong>{(data?.totals.totalWords ?? 0).toLocaleString()}</strong>
          <small>{rangeDescription}</small>
        </div>
      </div>

      <div className="analytics-chart-card">
        <div className="analytics-chart-head">
          <span><BarChart3 size={14} /> Word activity ({rangeDescription})</span>
          <span className="analytics-legend">
            <i className="legend-sent" /> Sent
            <i className="legend-received" /> Received
          </span>
        </div>

        {loading && !data ? (
          <div className="analytics-empty">
            <LoaderCircle size={18} className="spin" /> Loading word-count analytics...
          </div>
        ) : data && data.totals.totalWords > 0 ? (
          <div className="analytics-chart-scroll">
            <div className="analytics-bars">
              {data.buckets.map((bucket) => {
                const sentPct = Math.round((bucket.sentWords / maxWords) * 100);
                const receivedPct = Math.round((bucket.receivedWords / maxWords) * 100);
                const tooltip = `${bucket.label} · Sent: ${bucket.sentWords} words (${bucket.sentMessages} msgs) · Received: ${bucket.receivedWords} words (${bucket.receivedMessages} msgs)`;
                return (
                  <div className="analytics-bar-col" key={bucket.key} title={tooltip}>
                    <div className="analytics-bar-pair">
                      <span
                        className="analytics-bar analytics-bar-sent"
                        style={{ height: `${bucket.sentWords > 0 ? Math.max(6, sentPct) : 0}%` }}
                      />
                      <span
                        className="analytics-bar analytics-bar-received"
                        style={{ height: `${bucket.receivedWords > 0 ? Math.max(6, receivedPct) : 0}%` }}
                      />
                    </div>
                    <span className="analytics-bar-label">{bucket.label}</span>
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="analytics-empty">
            No word-count activity yet for this timeframe. Start chatting to see live analytics.
          </div>
        )}
      </div>

      <p className="analytics-footnote">
        Updates automatically in real time across your devices using your local timezone.
        {data?.updatedAt ? ` Last synced ${new Date(data.updatedAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}.` : ""}
      </p>
    </div>
  );
}
