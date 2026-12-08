import React, { useCallback, useEffect, useRef, useState } from "react";
import { FlaskConical, ShieldCheck, TrendingDown } from "lucide-react";
import api from "../api";
import { Card, Chip, Empty, Segmented, Spinner, SymbolSelect } from "../components/ui";
import { useLive } from "../context/LiveContext";
import { cx, errText } from "../lib/format";

const pct = (v) => (v == null ? "-" : `${v > 0 ? "+" : ""}${v}%`);
const DRIFT = { on_track: ["On track", "bull"], watch: ["Watch", "gold"], degrading: ["Degrading", "bear"], insufficient: ["Too early to judge", "gray"] };

function Curve({ pts }) {
  if (!pts || pts.length < 2) return null;
  const W = 300, H = 70, ys = pts.flatMap((p) => [p.cum_r, p.expected ?? p.cum_r]);
  const lo = Math.min(0, ...ys), hi = Math.max(0.5, ...ys), x = (i) => (i / (pts.length - 1)) * W, y = (v) => H - ((v - lo) / (hi - lo || 1)) * H;
  const line = (k) => pts.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p[k] ?? 0).toFixed(1)}`).join("");
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-20">
      <line x1="0" x2={W} y1={y(0)} y2={y(0)} stroke="#444" strokeDasharray="3 3" />
      {pts[0].expected != null && <path d={line("expected")} fill="none" stroke="#9ca3af" strokeWidth="1.5" strokeDasharray="4 3" />}
      <path d={line("cum_r")} fill="none" stroke="#d4af37" strokeWidth="2" />
    </svg>
  );
}

function Monitor({ symbol, tick }) {
  const [m, setM] = useState(null);
  useEffect(() => { api.get("/lab/monitor", { params: { symbol } }).then(({ data }) => setM(data)).catch(() => setM(null)); }, [symbol, tick]);
  if (!m) return null;
  const [dl, dt] = DRIFT[m.drift?.status] || DRIFT.insufficient;
  return (
    <Card title="Is it still working? (live vs the test)" icon={TrendingDown}>
      <div className="flex flex-wrap gap-2 items-center mb-2">
        <Chip tone={dt}>{dl}</Chip>
        <span className="text-xs text-gray-400">{m.live.n} finished signals on {symbol} in the last {m.days} days · {m.live.net_r >= 0 ? "+" : ""}{m.live.net_r}R</span>
      </div>
      <p className="text-xs text-gray-400 mb-2">{m.drift?.note}{m.expected ? ` The test expected ${m.expected.avg_r >= 0 ? "+" : ""}${m.expected.avg_r}R per trade; live is ${m.live.avg_r ?? "-"}R.` : " Run the Lab first so there is something to compare against."}</p>
      <Curve pts={m.curve} />
      <div className="text-[10px] text-gray-500">Gold = your live R, dashed = what the test expected.</div>
      {m.market_pct != null && (
        <p className="text-xs mt-2 text-gray-300">Same days: strategy {pct(m.strategy_pct)} (1% risked per trade) vs just holding the pair {pct(m.market_pct)} - {m.beats_market ? "ahead of the market." : "not ahead of the market."}</p>
      )}
    </Card>
  );
}

export default function StrategyLab() {
  const { prefs } = useLive();
  const [f, setF] = useState({ symbol: prefs.symbol, entry_interval: prefs.entryTF === "5m" || prefs.entryTF === "30m" ? prefs.entryTF : "15m", period: "120d", risk_pct: 1 });
  const [res, setRes] = useState(null);
  const [busy, setBusy] = useState(false);
  const [prog, setProg] = useState("");
  const [err, setErr] = useState(null);
  const [msg, setMsg] = useState(null);
  const [tick, setTick] = useState(0);
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);

  useEffect(() => {
    setRes(null);
    api.get("/lab/last", { params: { symbol: f.symbol } }).then(({ data }) => { if (data.result) setRes({ ...data.result, at: data.at }); }).catch(() => {});
  }, [f.symbol]);

  const run = useCallback(async () => {
    setBusy(true); setErr(null); setMsg(null); setProg("Starting");
    try {
      const { data: { job_id } } = await api.post("/lab/run", f);
      const t0 = Date.now();
      for (;;) {
        await new Promise((r) => setTimeout(r, 2000));
        if (!alive.current) return;
        let j;
        try { ({ data: j } = await api.get(`/lab/job/${job_id}`)); }
        catch (e) { if ([404, 401].includes(e?.response?.status) || Date.now() - t0 > 20 * 60 * 1000) throw e; continue; }
        setProg(`${j.progress?.label || "Working"} (${Math.min(j.progress?.done ?? 0, j.progress?.total ?? 1)} of ${j.progress?.total ?? "?"}) · ${j.elapsed}s`);
        if (j.status === "done") { setRes(j.result); setTick((t) => t + 1); break; }
        if (j.status === "error") throw new Error(j.error || "The lab run failed");
      }
    } catch (e) { setErr(errText(e)); }
    finally { setBusy(false); setProg(""); }
  }, [f]);

  const apply = async () => {
    const s = res?.settings; if (!s) return;
    try {
      await api.put("/engine/settings", { amd: s.amd_mode, quality: s.quality, daily_stop: s.daily_stop, smc: s.smc, precision: s.precision, rr_mode: s.rr_mode, exit_mode: s.exit, reentry: s.reentry, auto_regime: !!s.auto_regime });
      setMsg("Applied to live signals. Entry type (market / limit / both) is set in Profile > MT5 bridge.");
    } catch (e) { setErr(errText(e)); }
  };

  const best = res?.rows?.find((r) => r.key === res.recommended);
  return (
    <div className="space-y-4">
      <Card title="Strategy Lab" icon={FlaskConical} right={busy ? <Spinner /> : null}>
        <p className="text-xs text-gray-400 mb-3">Tests ten setups on this pair, then only trusts one that is profitable in most time slices, still profitable on the most recent 30%, has enough trades, and is unlikely to be luck. It also compares against simply holding the pair. If nothing clears that bar it says so - no setting is guaranteed to be profitable.</p>
        <div className="grid sm:grid-cols-3 gap-3 items-end">
          <label className="block"><span className="block text-[11px] text-gray-400 mb-1">Pair</span><SymbolSelect value={f.symbol} onChange={(v) => setF({ ...f, symbol: v })} /></label>
          <label className="block"><span className="block text-[11px] text-gray-400 mb-1">Entry candles</span>
            <Segmented size="sm" value={f.entry_interval} onChange={(v) => setF({ ...f, entry_interval: v })} options={["5m", "15m", "30m"].map((v) => ({ value: v, label: v }))} /></label>
          <label className="block"><span className="block text-[11px] text-gray-400 mb-1">History</span>
            <Segmented size="sm" value={f.period} onChange={(v) => setF({ ...f, period: v })} options={[{ value: "59d", label: "59d" }, { value: "120d", label: "120d" }, { value: "365d", label: "1y" }]} /></label>
        </div>
        <button onClick={run} disabled={busy} className="mt-3 px-4 py-2 rounded-lg bg-gold text-black text-sm font-semibold disabled:opacity-50">{busy ? "Running…" : "Find the best setting"}</button>
        {busy && <div className="text-xs text-gray-400 mt-2">{prog}</div>}
        {err && <div className="text-xs text-bear mt-2">{err}</div>}
        {msg && <div className="text-xs text-bull mt-2">{msg}</div>}
      </Card>

      {res && (
        <Card title="Result" icon={ShieldCheck} right={res.at ? <span className="text-[10px] text-gray-500">saved {new Date(res.at).toLocaleString()}</span> : null}>
          <div className={cx("rounded-lg border px-3 py-2 text-sm mb-3", best ? "border-bull/40 text-gray-100" : "border-bear/40 text-gray-200")}>{res.verdict}</div>
          {best && <button onClick={apply} className="mb-3 px-3 py-1.5 rounded-lg border border-gold text-gold text-xs font-semibold">Apply this setting to live signals</button>}
          <div className="text-[11px] text-gray-500 mb-2">{res.days} days of {res.symbol} · holding the pair over this period: {pct(res.market_pct)} · bar: ≥{res.bar.min_trades} trades, ≥{res.bar.min_pos_folds} of {res.bar.folds} periods profitable, ≥{Math.round(res.bar.min_p_edge * 100)}% sure of a positive average</div>
          <div className="space-y-2">
            {res.rows.map((r) => (
              <div key={r.key} className={cx("rounded-lg border px-3 py-2", r.key === res.recommended ? "border-bull/50 bg-bull/5" : "border-border bg-panel2")}>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm text-gray-100">{r.label}</span>
                  {r.passes ? <Chip tone="bull">Passes</Chip> : <Chip tone="gray">Not trusted</Chip>}
                  {r.key === res.recommended && <Chip tone="gold">Recommended</Chip>}
                </div>
                <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 text-[11px] text-gray-400 mt-1">
                  <span>Trades <b className="text-gray-200">{r.trades}</b></span>
                  <span>Net <b className="text-gray-200">{r.net_r}R</b></span>
                  <span>Win <b className="text-gray-200">{r.win_rate}%</b></span>
                  <span>Sure <b className="text-gray-200">{Math.round(r.p_edge * 100)}%</b></span>
                  <span>Periods + <b className="text-gray-200">{r.pos_folds}/{res.bar.folds}</b></span>
                  <span>vs market <b className="text-gray-200">{pct(r.strategy_pct)} / {pct(r.market_pct)}</b></span>
                </div>
                {r.why_not && <div className="text-[11px] text-gray-500 mt-1">{r.why_not}</div>}
              </div>
            ))}
          </div>
        </Card>
      )}
      {!res && !busy && <Empty>No lab result for this pair yet.</Empty>}
      <Monitor symbol={f.symbol} tick={tick} />
    </div>
  );
}
