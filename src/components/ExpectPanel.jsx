import React, { useCallback, useEffect, useRef, useState } from "react";
import { BrainCircuit, Check, Clock, GraduationCap, Route, X } from "lucide-react";
import api from "../api";
import { Card, Chip, Spinner } from "./ui";
import { cx, errText, fmtDateTime, fmtPrice } from "../lib/format";

/* ---------------------------------------------------------------------------------------------- the flow, in plain words */

const STEPS = [
  { key: "direction", title: "1 · Direction", keys: ["trend"], ask: "Do the 4H and 1H agree on a way?" },
  { key: "zone", title: "2 · Zone", keys: ["zone"], ask: "Has price reached a level where buyers / sellers act?" },
  { key: "trigger", title: "3 · Trigger", keys: ["candle", "confirm"], ask: "Did a candle prove it, with enough reasons behind it?" },
  { key: "gates", title: "4 · Safe to go", keys: ["session", "news", "room"], ask: "Is the session open, no news, room to the target?" },
];

function stepState(stages, keys) {
  const sel = stages.filter((s) => keys.includes(s.key));
  if (!sel.length) return { state: "wait", detail: "" };
  if (sel.every((s) => s.state === "done")) return { state: "done", detail: sel.map((s) => s.detail).join(" · ") };
  const blocked = sel.find((s) => s.state === "blocked");
  if (blocked) return { state: "blocked", detail: blocked.detail };
  const now = sel.find((s) => s.state !== "done");
  return { state: sel.some((s) => s.state === "now") ? "now" : "wait", detail: (now || sel[0]).detail };
}

/** The whole trade as five steps: what has happened, where we are, what comes next and what happens after entry. */
export function FlowGuide({ side }) {
  if (!side) return null;
  const done = side.state === "fire" || side.state === "ready";
  const steps = STEPS.map((s) => ({ ...s, ...stepState(side.stages || [], s.keys) }));
  const cur = done ? 4 : Math.max(0, steps.findIndex((s) => s.state !== "done"));
  return (
    <div className="rounded-xl border border-border bg-white/[0.02] p-3">
      <div className="flex items-center gap-1.5 text-[11px] uppercase tracking-wide text-gray-400 mb-2"><Route size={13} className="text-gold" /> How this trade gets built</div>
      <ol className="space-y-1.5">
        {steps.map((s, i) => {
          const tone = s.state === "done" ? "border-bull/40 bg-bull/5" : s.state === "blocked" ? "border-amber-400/40 bg-amber-400/5" : i === cur ? "border-gold/50 bg-gold/5" : "border-border";
          return (
            <li key={s.key} className={cx("rounded-lg border px-2.5 py-1.5", tone)}>
              <div className="flex items-center gap-2 text-xs">
                <span className={cx("w-4 h-4 rounded-full flex items-center justify-center text-[9px] shrink-0",
                  s.state === "done" ? "bg-bull text-black" : s.state === "blocked" ? "bg-amber-400 text-black" : i === cur ? "bg-gold text-black" : "bg-white/10 text-gray-500")}>
                  {s.state === "done" ? <Check size={10} strokeWidth={4} /> : i + 1}
                </span>
                <span className={cx("font-semibold", s.state === "done" ? "text-gray-300" : i === cur ? "text-gray-100" : "text-gray-500")}>{s.title}</span>
                <span className="text-[10px] text-gray-500 hidden sm:inline">{s.ask}</span>
                <span className="ml-auto text-[10px] uppercase tracking-wide text-gray-500">{s.state === "done" ? "done" : s.state === "blocked" ? "blocked" : i === cur ? "you are here" : "waiting"}</span>
              </div>
              {(i === cur || s.state === "blocked") && s.detail && <p className="text-[11px] text-gray-400 leading-snug mt-1 pl-6">{s.detail}</p>}
            </li>
          );
        })}
        <li className={cx("rounded-lg border px-2.5 py-1.5", done ? "border-gold/50 bg-gold/5" : "border-border")}>
          <div className="flex items-center gap-2 text-xs">
            <span className={cx("w-4 h-4 rounded-full flex items-center justify-center text-[9px] shrink-0", done ? "bg-gold text-black" : "bg-white/10 text-gray-500")}>5</span>
            <span className={cx("font-semibold", done ? "text-gray-100" : "text-gray-500")}>5 · After entry</span>
            <span className="ml-auto text-[10px] uppercase tracking-wide text-gray-500">{done ? "you are here" : "later"}</span>
          </div>
          <p className="text-[11px] text-gray-500 leading-snug mt-1 pl-6">The stop never loosens. At +1R it moves to -0.3R, at +1.5R to +0.2R, from +2R it trails behind the peak, so a good trade is protected without being cut early.</p>
        </li>
      </ol>
      {!done && side.next && <p className="text-[11px] text-gray-300 mt-2 leading-snug"><b className="text-gold">Next:</b> {side.next}</p>}
    </div>
  );
}

/* ---------------------------------------------------------------------------------------------- what to expect */

const CONF = { none: ["gray", "no data"], low: ["amber", "still learning"], medium: ["blue", "fair sample"], high: ["bull", "solid sample"] };

function hoursText(h) {
  if (h == null) return null;
  return h < 1 ? `${Math.round(h * 60)} min` : h < 48 ? `${h.toFixed(h < 10 ? 1 : 0)} h` : `${(h / 24).toFixed(1)} days`;
}

function OddsBar({ e }) {
  const pc = (x) => `${Math.max(0, Math.min(100, x))}%`;
  const col = e.p_win >= 55 ? "bg-bull" : e.p_win >= 45 ? "bg-amber-400" : "bg-bear";
  return (
    <div>
      <div className="relative h-2.5 rounded-full bg-white/10 overflow-hidden">
        <div className="absolute inset-y-0 bg-white/15" style={{ left: pc(e.p_lo), width: pc(e.p_hi - e.p_lo) }} />
        <div className={cx("absolute inset-y-0 left-0 rounded-full opacity-90", col)} style={{ width: pc(e.p_win) }} />
        <div className="absolute inset-y-0 w-px bg-white/70" style={{ left: pc(e.base_rate) }} title={`overall ${e.base_rate}%`} />
      </div>
      <div className="flex justify-between text-[9px] text-gray-600 mt-0.5"><span>0%</span><span>white line = your overall rate {e.base_rate}%</span><span>100%</span></div>
    </div>
  );
}

/** The brain's read of ONE side: odds, why, how far, how long, volatility. All numbers come from the user's own finished trades. */
export function ExpectCard({ side, brain, precision = 2, symbol, onTaught }) {
  const e = side?.expect;
  if (!side || !e) return null;
  const buy = side.direction === "BUY";
  const hf = e.how_far || {}, hl = e.how_long || {};
  const [ct, ctxt] = CONF[e.confidence] || CONF.none;
  const plan = side.plan;
  const eta = side.eta;
  return (
    <div className="rounded-xl border border-border bg-white/[0.02] p-3">
      <div className="flex items-center justify-between gap-2 mb-2">
        <span className="flex items-center gap-1.5 text-[11px] uppercase tracking-wide text-gray-400"><BrainCircuit size={13} className="text-gold" /> What to expect · {side.direction}</span>
        <Chip tone={ct}>{ctxt}{e.n ? ` · ${e.n} trades` : ""}</Chip>
      </div>
      {e.p_win != null ? (
        <>
          <div className="flex items-end gap-2">
            <span className={cx("text-3xl font-black tabular-nums leading-none", e.p_win >= 55 ? "text-bull" : e.p_win >= 45 ? "text-amber-400" : "text-bear")}>{e.p_win}%</span>
            <span className="text-[11px] text-gray-400 leading-tight pb-0.5">chance it works<br /><span className="text-gray-600">likely {e.p_lo}–{e.p_hi}% · average {e.exp_r > 0 ? "+" : ""}{e.exp_r}R</span></span>
          </div>
          <div className="mt-2"><OddsBar e={e} /></div>
        </>
      ) : null}
      <p className="text-[11px] text-gray-300 leading-snug mt-2">{e.headline}</p>

      {(e.why?.length > 0 || e.watch?.length > 0) && (
        <div className="mt-2.5 grid sm:grid-cols-2 gap-2">
          {e.why?.length > 0 && (
            <div>
              <div className="text-[10px] uppercase tracking-wide text-bull mb-1">Why it can work</div>
              <ul className="space-y-1">{e.why.map((w) => <li key={w.key} className="text-[11px] text-gray-300 leading-snug flex gap-1.5"><Check size={11} className="text-bull shrink-0 mt-0.5" strokeWidth={3} />{w.text}</li>)}</ul>
            </div>
          )}
          {e.watch?.length > 0 && (
            <div>
              <div className="text-[10px] uppercase tracking-wide text-amber-400 mb-1">Watch out for</div>
              <ul className="space-y-1">{e.watch.map((w) => <li key={w.key} className="text-[11px] text-gray-300 leading-snug flex gap-1.5"><X size={11} className="text-amber-400 shrink-0 mt-0.5" />{w.text}</li>)}</ul>
            </div>
          )}
        </div>
      )}

      <div className="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
        <div className="rounded-lg border border-border px-2 py-1.5">
          <div className="text-[9px] uppercase tracking-wide text-gray-500">Where</div>
          <div className="text-xs text-gray-100 tabular-nums">{plan?.entry != null ? fmtPrice(plan.entry, precision) : "-"}</div>
          <div className="text-[9px] text-gray-500">{side.in_zone ? "price is in the zone" : "entry zone"}</div>
        </div>
        <div className="rounded-lg border border-border px-2 py-1.5">
          <div className="text-[9px] uppercase tracking-wide text-gray-500">How far</div>
          <div className="text-xs text-gray-100 tabular-nums">{hf.typical_r != null ? `${hf.typical_r}R` : "-"}{hf.good_r != null ? ` – ${hf.good_r}R` : ""}</div>
          <div className="text-[9px] text-gray-500">{hf.typical_price != null ? `${fmtPrice(hf.typical_price, precision)} typical` : "typical – good case"}</div>
        </div>
        <div className="rounded-lg border border-border px-2 py-1.5">
          <div className="text-[9px] uppercase tracking-wide text-gray-500">Reaches target</div>
          <div className="text-xs text-gray-100 tabular-nums">{hf.reach_target_pct != null ? `${hf.reach_target_pct}%` : "-"}</div>
          <div className="text-[9px] text-gray-500">{hf.target_r != null ? `of trades got ${hf.target_r}R` : plan?.target != null ? fmtPrice(plan.target, precision) : "no plan target"}</div>
        </div>
        <div className="rounded-lg border border-border px-2 py-1.5">
          <div className="text-[9px] uppercase tracking-wide text-gray-500">How long</div>
          <div className="text-xs text-gray-100">{hoursText(hl.median_h) || "-"}</div>
          <div className="text-[9px] text-gray-500">{hl.slow_h != null ? `slow case ${hoursText(hl.slow_h)}` : "to resolve"}</div>
        </div>
      </div>

      {eta && !eta.in_zone && eta.p50_ts && (
        <p className="text-[11px] text-gray-400 mt-2 flex gap-1.5"><Clock size={12} className="shrink-0 mt-0.5 text-gold" />
          <span>Price likely reaches the zone between <b className="text-gray-200">{fmtDateTime(eta.p25_ts)}</b> and <b className="text-gray-200">{eta.p75_ts ? fmtDateTime(eta.p75_ts) : "later"}</b>.</span></p>
      )}
      {e.volatility?.bucket && (
        <p className={cx("text-[11px] leading-snug mt-1.5 rounded-lg border px-2 py-1", ["high", "spike"].includes(e.volatility.bucket) ? "border-amber-400/30 text-amber-300 bg-amber-400/5" : "border-border text-gray-400")}>
          <b>Volatility {e.volatility.ratio != null ? `${e.volatility.ratio}x normal` : e.volatility.bucket}.</b> {e.volatility.note || ""}
        </p>
      )}
      {!e.ready && symbol && <TeachButton symbol={symbol} tf={brain?.tf} onDone={onTaught} className="mt-2" />}
    </div>
  );
}

/* ---------------------------------------------------------------------------------------------- teach from history */

export function TeachButton({ symbol, tf = "15m", onDone, className = "" }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);
  const poll = useCallback(async (id) => {
    try {
      const { data } = await api.get(`/brain/teach/${id}`);
      if (data.status === "running") { timer.current = setTimeout(() => poll(id), 2500); return; }
      setBusy(false);
      if (data.status === "error") setMsg(data.error);
      else if (!data.result?.ok) setMsg(data.result?.message || "Nothing to learn from yet.");
      else { setMsg(`Studied ${data.result.trades} trades over ${data.result.days} days.`); onDone && onDone(); }
    } catch (e) { setBusy(false); setMsg(errText(e)); }
  }, [onDone]);
  const start = async () => {
    setBusy(true); setMsg(null);
    try { const { data } = await api.post("/brain/teach", { symbol, interval: tf }); poll(data.job_id); }
    catch (e) { setBusy(false); setMsg(errText(e)); }
  };
  return (
    <div className={className}>
      <button onClick={start} disabled={busy} className="text-xs px-3 py-1.5 rounded-lg border border-gold/50 text-gold flex items-center gap-1.5 disabled:opacity-60">
        {busy ? <Spinner /> : <GraduationCap size={13} />} {busy ? "Studying the stored candles…" : "Teach the brain from history"}
      </button>
      {msg && <div className="text-[11px] text-gray-400 mt-1">{msg}</div>}
    </div>
  );
}

/* ---------------------------------------------------------------------------------------------- what it has learned (Profile) */

function Table({ rows, title }) {
  if (!rows?.length) return null;
  return (
    <div>
      <div className="text-[10px] uppercase tracking-wide text-gray-500 mb-1">{title}</div>
      <ul className="space-y-0.5">
        {rows.map((r) => (
          <li key={r.key} className="flex items-center gap-2 text-[11px]">
            <span className="text-gray-300 truncate flex-1">{r.text}</span>
            <span className="text-gray-500 tabular-nums">{r.n}</span>
            <span className={cx("tabular-nums w-10 text-right", r.rate >= 50 ? "text-bull" : "text-bear")}>{r.rate}%</span>
            <span className={cx("tabular-nums w-12 text-right", r.avg_r >= 0 ? "text-bull" : "text-bear")}>{r.avg_r > 0 ? "+" : ""}{r.avg_r}R</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function LearnCard({ symbol, tf }) {
  const [d, setD] = useState(null);
  const [err, setErr] = useState(null);
  const load = useCallback(() => {
    setErr(null);
    api.get("/brain/learning", { params: { symbol } }).then((r) => setD(r.data)).catch((e) => setErr(errText(e)));
  }, [symbol]);
  useEffect(() => { setD(null); load(); }, [load]);
  const s = d?.summary, c = d?.check;
  return (
    <Card title="What the brain has learned" icon={GraduationCap}>
      <p className="text-xs text-gray-500 leading-snug mb-2">Every finished signal teaches it: which candles, zones, sessions and volatility levels ended in profit. It then quotes odds for new setups, and checks those odds on trades it had not seen.</p>
      {err && <div className="text-xs text-bear mb-2">{err}</div>}
      {!d && !err && <div className="py-4 flex justify-center"><Spinner /></div>}
      {s && (
        <div className="space-y-3">
          <div className="grid grid-cols-3 gap-2 text-center">
            {[["Trades studied", s.n, `${s.live} yours · ${s.hist} history`], ["Worked", s.base_rate != null ? `${s.base_rate}%` : "-", "finished in profit"], ["Average", s.avg_r != null ? `${s.avg_r > 0 ? "+" : ""}${s.avg_r}R` : "-", "per trade"]].map(([l, v, sub]) => (
              <div key={l} className="rounded-lg border border-border px-2 py-1.5"><div className="text-[9px] uppercase tracking-wide text-gray-500">{l}</div><div className="text-sm text-gray-100">{v}</div><div className="text-[9px] text-gray-500">{sub}</div></div>
            ))}
          </div>
          {s.n === 0 && <p className="text-xs text-amber-400">Nothing to learn from yet. Press the button to study the stored candles of this pair now; your own finished signals are added automatically.</p>}
          <div className="grid sm:grid-cols-2 gap-3">
            <Table rows={s.best} title="Works best (trades · worked · average)" />
            <Table rows={s.worst} title="Works worst" />
            <Table rows={s.vol} title="By volatility" />
            <Table rows={s.sessions} title="By session" />
          </div>
          {(s.mfe_median_r != null || s.median_hours != null) && (
            <p className="text-[11px] text-gray-400">Typical run in your favour: <b className="text-gray-200">{s.mfe_median_r}R</b> (good case {s.mfe_good_r}R){s.median_hours != null ? <> · typical trade lasts <b className="text-gray-200">{hoursText(s.median_hours)}</b></> : null}.</p>
          )}
          {c && (
            <div className={cx("rounded-lg border p-2.5", c.ready && c.skill_pct > 2 ? "border-bull/30 bg-bull/5" : "border-border")}>
              <div className="text-[10px] uppercase tracking-wide text-gray-500 mb-1">Honesty check ({d.check_source})</div>
              {c.ready ? (
                <>
                  <p className="text-[11px] text-gray-300 leading-snug">{c.note} <span className="text-gray-500">Tested on {c.tested} trades, skill {c.skill_pct > 0 ? "+" : ""}{c.skill_pct}%.</span></p>
                  <ul className="mt-1.5 space-y-0.5">
                    {c.bins.map((b) => <li key={b.from} className="flex text-[11px] text-gray-400"><span className="flex-1">said {b.said}% ({b.n} trades)</span><span className={b.actual >= b.said - 5 ? "text-bull" : "text-amber-400"}>actually {b.actual}%</span><span className="w-14 text-right tabular-nums">{b.avg_r > 0 ? "+" : ""}{b.avg_r}R</span></li>)}
                  </ul>
                  {c.avg_r_high != null && c.avg_r_rest != null && <p className="text-[11px] text-gray-500 mt-1">Setups it rated 55%+: {c.avg_r_high > 0 ? "+" : ""}{c.avg_r_high}R each ({c.n_high}) · the rest: {c.avg_r_rest > 0 ? "+" : ""}{c.avg_r_rest}R ({c.n_rest}).</p>}
                </>
              ) : <p className="text-[11px] text-gray-500">{c.note}</p>}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <TeachButton symbol={symbol} tf={tf} onDone={load} />
            {d.lesson && <span className="text-[10px] text-gray-500">Last lesson: {d.lesson.trades} trades over {d.lesson.days} days ({d.lesson.interval}), {d.lesson.net_r > 0 ? "+" : ""}{d.lesson.net_r}R in that test. History counts for half as much as your own trades.</span>}
          </div>
        </div>
      )}
    </Card>
  );
}
