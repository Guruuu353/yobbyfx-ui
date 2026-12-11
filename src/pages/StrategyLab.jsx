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

// A 404 here means the server answered "no such page": the backend running is older than this screen (restart it from the v14.1 folder),
// or - when it happens while polling - the server restarted / has several workers and lost the in-memory job.
const labErr = (e, stage) => {
  if (e?.response?.status === 404) {
    const d = e.response.data?.detail;
    if (stage === "start" || d === "Not Found") return "The backend you are running does not have the Edge Finder yet (it answered 'Not Found'). Stop it, run the backend from the new GoldSignal_v13.zip folder (./run_backend.sh), then try again.";
    return "The server lost this run (it restarted, or it runs several workers so the job was on another one). Start it again; if it keeps happening, run the backend with a single worker.";
  }
  return errText(e);
};
const Rx = (v) => (v == null ? "-" : `${v > 0 ? "+" : ""}${v}R`);

function StatRow({ label, s }) {
  return (
    <div className="grid grid-cols-5 gap-2 text-[11px] border-t border-border/50 py-1 tabular-nums">
      <span className="text-gray-200">{label}</span><span>{s.n}</span><span>{s.win_rate ?? "-"}%</span>
      <span className={s.avg_r > 0 ? "text-bull" : "text-bear"}>{Rx(s.avg_r)}</span><span className={s.net_r >= 0 ? "text-bull" : "text-bear"}>{Rx(s.net_r)}</span>
    </div>
  );
}
const StatHead = ({ first }) => (
  <div className="grid grid-cols-5 gap-2 text-[10px] uppercase text-gray-500 pb-1"><span>{first}</span><span>Trades</span><span>Win</span><span>Avg</span><span>Net</span></div>
);

function EdgeFinder() {
  const [res, setRes] = useState(null);
  const [busy, setBusy] = useState(false);
  const [prog, setProg] = useState("");
  const [err, setErr] = useState(null);
  const [period, setPeriod] = useState("180d");
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);
  useEffect(() => { api.get("/lab/edge/last").then(({ data }) => { if (data.result) setRes({ ...data.result, at: data.at }); }).catch(() => {}); }, []);

  const run = async () => {
    setBusy(true); setErr(null); setProg("Starting");
    try {
      let job_id;
      try { ({ data: { job_id } } = await api.post("/lab/edge/run", { period, entry_interval: "15m", symbols: [] })); }
      catch (e) { throw new Error(labErr(e, "start")); }
      const t0 = Date.now();
      for (;;) {
        await new Promise((r) => setTimeout(r, 2500));
        if (!alive.current) return;
        let j;
        try { ({ data: j } = await api.get(`/lab/job/${job_id}`)); }
        catch (e) { if ([404, 401].includes(e?.response?.status) || Date.now() - t0 > 40 * 60 * 1000) throw new Error(labErr(e, "poll")); continue; }
        setProg(`${j.progress?.label || "Working"} (${Math.min(j.progress?.done ?? 0, j.progress?.total ?? 1)} of ${j.progress?.total ?? "?"}) · ${j.elapsed}s`);
        if (j.status === "done") { setRes(j.result); break; }
        if (j.status === "error") throw new Error(j.error || "The run failed");
      }
    } catch (e) { setErr(e?.message || errText(e)); }
    finally { setBusy(false); setProg(""); }
  };

  const wf = res?.walk_forward;
  return (
    <Card title="Edge Finder · what separates winners from losers" icon={FlaskConical} right={busy ? <Spinner /> : null}>
      <p className="text-xs text-gray-400 mb-2">Takes many trades from all your pairs (looser rules, so there is enough to learn from), teaches a model on the earlier 60% and tests it on the later 40% it has never seen. It shows whether the grade means anything, which conditions win or lose, and how many losses are stop-hunts. A filter is trusted only if it holds on the unseen trades.</p>
      <div className="flex flex-wrap items-center gap-2">
        <Segmented size="sm" value={period} onChange={setPeriod} options={[{ value: "90d", label: "90d" }, { value: "180d", label: "180d" }, { value: "365d", label: "1y" }]} />
        <button onClick={run} disabled={busy} className="px-4 py-2 rounded-lg bg-gold text-black text-sm font-semibold disabled:opacity-50">{busy ? "Learning…" : "Learn from my pairs"}</button>
      </div>
      {busy && <div className="text-xs text-gray-400 mt-2">{prog} (about a minute per pair per 100 days on a small server)</div>}
      {err && <div className="text-xs text-bear mt-2">{err}</div>}
      {res && (
        <div className="mt-3 space-y-3">
          <div className={cx("rounded-lg border px-3 py-2 text-sm", wf?.validated ? "border-bull/40" : "border-bear/40")}>
            {wf?.ready ? wf.note : wf?.note}
          </div>
          {wf?.ready && (
            <div className="text-xs text-gray-300">
              <div className="mb-1">Unseen trades ({wf.n_test}): taking all = <b>{Rx(wf.all.avg_r)}</b> each. Model's top 40% ({wf.kept.n}) = <b>{Rx(wf.kept.avg_r)}</b> each, {Math.round(wf.p_edge * 100)}% sure that is above zero. The rest = {Rx(wf.rest.avg_r)}.</div>
              <StatHead first="Keep top" />
              {wf.table.map((t) => <StatRow key={t.keep_pct} label={`${t.keep_pct}%`} s={t} />)}
            </div>
          )}
          <div>
            <div className="text-xs text-gray-200 mb-1">Does the grade / score predict winners?</div>
            <p className="text-xs text-gray-400 mb-1">{res.grade.note}</p>
            <StatHead first="Grade" />
            {res.grade.grades.map((g) => <StatRow key={g.bucket} label={g.bucket} s={g} />)}
            <div className="h-2" />
            <StatHead first="Agreement %" />
            {res.grade.agreement.map((g) => <StatRow key={g.bucket} label={g.bucket} s={g} />)}
          </div>
          {res.veto && (
            <div>
              <div className="text-xs text-gray-200 mb-1">Do-not-trade list · built from the earlier trades, tested on the later ones</div>
              <p className="text-xs text-gray-400 mb-1">{res.veto.note}</p>
              {res.veto.ready && res.veto.avoid?.length > 0 && (
                <>
                  <div className="text-xs text-gray-300 mb-1">
                    Later {res.veto.n_test} trades: all = <b>{Rx(res.veto.all.avg_r)}</b> · without the avoided conditions ({res.veto.kept.n}) = <b>{Rx(res.veto.kept.avg_r)}</b> · the avoided ones ({res.veto.dropped.n}) = <b>{Rx(res.veto.dropped.avg_r)}</b> · {Math.round(res.veto.p_edge * 100)}% sure the kept ones are above zero.
                  </div>
                  {res.veto.avoid.map((c) => (
                    <div key={c.clue} className="text-[11px] border-t border-border/50 py-1">
                      <span className="text-gray-100">{c.text}</span> · {c.n} trades · <b className="text-bear">{Rx(c.avg_r)}</b>
                    </div>
                  ))}
                </>
              )}
            </div>
          )}
          {res.proven && (
            <div>
              <div className="text-xs text-gray-200 mb-1">Proven-conditions list · what won in the earlier trades, tested on the later ones</div>
              <p className="text-xs text-gray-400 mb-1">{res.proven.note}</p>
              {res.proven.ready && res.proven.good?.length > 0 && res.proven.kept && (
                <>
                  <div className="text-xs text-gray-300 mb-1">
                    Later {res.proven.n_test} trades: all = <b>{Rx(res.proven.all.avg_r)}</b> · with a proven condition ({res.proven.kept.n}) = <b>{Rx(res.proven.kept.avg_r)}</b> · without ({res.proven.rest.n}) = <b>{Rx(res.proven.rest.avg_r)}</b> · {Math.round(res.proven.p_edge * 100)}% sure the proven ones are above zero.
                  </div>
                  {res.proven.good.map((c) => (
                    <div key={c.clue} className="text-[11px] border-t border-border/50 py-1">
                      <span className="text-gray-100">{c.text}</span> · {c.n} trades · <b className="text-bull">{Rx(c.avg_r)}</b>
                    </div>
                  ))}
                </>
              )}
            </div>
          )}
          {res.hunt?.stops > 0 && <p className="text-xs text-gray-300"><b>Stop-hunts:</b> {res.hunt.hunted} of {res.hunt.stops} stop-outs ({res.hunt.pct}%). {res.hunt.note}</p>}
          <div className="grid sm:grid-cols-2 gap-3">
            {[["Conditions that lost most", res.conditions.worst], ["Conditions that did best", res.conditions.best]].map(([title, list]) => (
              <div key={title}>
                <div className="text-xs text-gray-200 mb-1">{title} <span className="text-gray-500">(all trades avg {Rx(res.conditions.all.avg_r)})</span></div>
                {list.length === 0 && <div className="text-[11px] text-gray-500">None with enough trades.</div>}
                {list.map((c) => (
                  <div key={c.clue} className="text-[11px] border-t border-border/50 py-1">
                    <span className="text-gray-100">{c.text}</span> · {c.n} trades · {c.win_rate}% win · <b className={c.avg_r > 0 ? "text-bull" : "text-bear"}>{Rx(c.avg_r)}</b>
                    <span className="text-gray-500"> · halves {Rx(c.first_half)} / {Rx(c.second_half)}{c.stable ? " (consistent)" : " (not consistent)"}</span>
                  </div>
                ))}
              </div>
            ))}
          </div>
          <div className="text-[11px] text-gray-500">{res.n_trades} trades from {res.pairs.map((p) => `${p.symbol.replace("=X", "")} ${p.trades} (${Rx(p.net_r)})`).join(", ")}. {res.basis}{res.skipped_pairs?.length ? ` Skipped: ${res.skipped_pairs.join("; ")}` : ""}</div>
        </div>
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
      let job_id;
      try { ({ data: { job_id } } = await api.post("/lab/run", f)); }
      catch (e) { throw new Error(labErr(e, "start")); }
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
      <EdgeFinder />
      <Monitor symbol={f.symbol} tick={tick} />
    </div>
  );
}
