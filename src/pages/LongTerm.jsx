import React, { useCallback, useEffect, useState } from "react";
import { CalendarRange, ChevronDown, ChevronUp, RefreshCw } from "lucide-react";
import api from "../api";
import { Card, Chip, Empty, Segmented, Spinner } from "../components/ui";
import { symbolInfo } from "../lib/constants";
import { cx, errText, fmtPrice } from "../lib/format";

const tone = (b) => (b === "bullish" || b === "BUY" ? "bull" : b === "bearish" || b === "SELL" ? "bear" : "gray");
const STATUS = {
  trade: { label: "Enter now", tone: "bull" },
  wait: { label: "Wait for the pullback", tone: "gold" },
  avoid: { label: "Skip", tone: "gray" },
};

function Plan({ p, sym }) {
  const pr = symbolInfo(sym).precision;
  if (!p) return <div className="text-xs text-gray-500">No usable entry zone yet.</div>;
  return (
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
      {[["Entry", p.entry, p.in_zone ? "price is in the zone" : "limit at the zone edge"], ["Stop", p.stop, "beyond the zone"],
        ["Target", p.target, p.target_why], ["Reward", `${p.rr}R`, "to the target"]].map(([l, v, s]) => (
        <div key={l} className="bg-panel2 border border-border rounded-lg px-2.5 py-1.5">
          <div className="text-[10px] uppercase tracking-wide text-gray-500">{l}</div>
          <div className="text-sm text-gray-100 tabular-nums">{typeof v === "number" ? fmtPrice(v, pr) : v}</div>
          <div className="text-[10px] text-gray-500 leading-tight">{s}</div>
        </div>
      ))}
    </div>
  );
}

function Checks({ checks }) {
  return (
    <ul className="space-y-1 text-xs">
      {checks.map((c) => (
        <li key={c.key} className="flex gap-2">
          <span className={cx("shrink-0 w-4 text-center font-bold", c.ok ? "text-bull" : "text-bear")}>{c.ok ? "✓" : "✗"}</span>
          <span className="text-gray-300">{c.label}{c.gate ? <span className="text-gray-600"> (must)</span> : null}
            <span className="block text-gray-500">{c.detail}</span></span>
        </li>
      ))}
    </ul>
  );
}

function MakeSignals() {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const go = async () => {
    setBusy(true); setMsg(null);
    try {
      const { data } = await api.post("/market/position/scan", null, { timeout: 120000 });
      const n = (data.results || []).filter((x) => x.recorded).length;
      setMsg(n ? `${n} long-term signal${n > 1 ? "s" : ""} recorded - see Signals / History (style "position").` : "Nothing is ready right now. " + data.note);
    } catch (e) { setMsg(errText(e)); }
    finally { setBusy(false); }
  };
  return (
    <div className="text-xs text-gray-400">
      <button onClick={go} disabled={busy} className="px-3 py-1.5 rounded-lg border border-gold text-gold font-semibold disabled:opacity-50">{busy ? "Checking…" : "Turn ready ideas into signals now"}</button>
      <span className="ml-2">The app also does this by itself every 6 h for your pairs. MT5 receives them only if "Long-term trades" is on in the bridge.</span>
      {msg && <div className="mt-1 text-gray-300">{msg}</div>}
    </div>
  );
}

function Track({ symbol, horizon }) {
  const [t, setT] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const run = async () => {
    setBusy(true); setErr(null);
    try { setT((await api.get("/market/position/track", { params: { symbol, horizon }, timeout: 120000 })).data); }
    catch (e) { setErr(e?.response?.data?.detail?.message || "Could not run the check."); }
    finally { setBusy(false); }
  };
  return (
    <div className="mt-2">
      <button onClick={run} disabled={busy} className="text-xs text-gold hover:underline">{busy ? "Checking history…" : "How would these calls have worked on this pair?"}</button>
      {err && <div className="text-xs text-bear mt-1">{err}</div>}
      {t && (
        <div className="mt-1 text-xs text-gray-400">
          {t.closed} past calls over ~{Math.round(t.tested_days / 30)} months: {t.win_rate ?? "—"}% winners, net {t.net_r > 0 ? "+" : ""}{t.net_r}R
          {t.avg_r != null ? ` (${t.avg_r > 0 ? "+" : ""}${t.avg_r}R each)` : ""}. {t.note}
        </div>
      )}
    </div>
  );
}

function Idea({ x }) {
  const [open, setOpen] = useState(false);
  const st = STATUS[x.status] || STATUS.avoid;
  return (
    <div className="border border-border rounded-xl bg-panel2/40 px-3 py-2.5">
      <button className="w-full flex items-center gap-2 text-left" onClick={() => setOpen((o) => !o)}>
        <span className="font-semibold text-gray-100">{symbolInfo(x.symbol).short}</span>
        <Chip tone={tone(x.direction)}>{x.direction}</Chip>
        <Chip tone="blue">{x.label}</Chip>
        <Chip tone={st.tone}>{st.label}</Chip>
        <span className="ml-auto text-xs text-gray-400">Grade {x.grade} · {x.score}%{x.plan ? ` · ${x.plan.rr}R` : ""}</span>
        {open ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
      </button>
      {open && (
        <div className="mt-3 space-y-3">
          <Plan p={x.plan} sym={x.symbol} />
          <Track symbol={x.symbol} horizon={x.horizon} />
        </div>
      )}
    </div>
  );
}

function PairRow({ a }) {
  const [open, setOpen] = useState(false);
  const views = Object.values(a.views || {});
  return (
    <div className="border-b border-border/60 last:border-0 py-2">
      <button className="w-full flex flex-wrap items-center gap-x-3 gap-y-1 text-left" onClick={() => setOpen((o) => !o)}>
        <span className="w-20 font-semibold text-gray-100">{symbolInfo(a.symbol).short}</span>
        <span className="text-xs text-gray-500">Next week</span><Chip tone={tone(a.bias_week)}>{a.bias_week}</Chip>
        <span className="text-xs text-gray-500">Next month</span><Chip tone={tone(a.bias_month)}>{a.bias_month}</Chip>
        <span className="text-[11px] text-gray-600 ml-auto">D {a.daily} · W {a.weekly} · M {a.monthly}</span>
        {open ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
      </button>
      {a.bias_week_note && a.bias_week_note.includes("pulling back") && <div className="text-[11px] text-amber-400 mt-1">Daily is pulling back against the weekly trend - wait for it to turn before a week-long trade.</div>}
      {open && (
        <div className="mt-2 grid md:grid-cols-2 gap-3">
          {views.map((v) => (
            <div key={v.horizon} className="bg-panel2/40 border border-border rounded-lg p-2.5">
              <div className="flex items-center gap-2 mb-1.5"><Chip tone="blue">{v.label}</Chip><Chip tone={tone(v.direction)}>{v.direction}</Chip>
                <span className="text-xs text-gray-400 ml-auto">Grade {v.grade} · {v.score}%</span></div>
              <Checks checks={v.checks} />
            </div>
          ))}
          {!views.length && <div className="text-xs text-gray-500">No clear direction on the daily / weekly / monthly structure.</div>}
        </div>
      )}
    </div>
  );
}

export default function LongTerm() {
  const [data, setData] = useState(null);
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const [only, setOnly] = useState("best");
  const load = useCallback(async () => {
    setBusy(true); setErr(null);
    try { setData((await api.get("/market/position", { timeout: 120000 })).data); }
    catch (e) { setErr(e?.response?.data?.detail?.message || `Could not load the long-term view: ${errText(e)}`); }
    finally { setBusy(false); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const ideas = (data?.ideas || []).filter((x) => (only === "best" ? x.best : only === "wait" ? x.status !== "avoid" : true));
  return (
    <div className="space-y-4">
      <Card title="Week and month view" icon={CalendarRange}
        right={<button onClick={load} className="p-1.5 text-gray-400 hover:text-gray-200" aria-label="Refresh">{busy ? <Spinner /> : <RefreshCw size={14} />}</button>}>
        <p className="text-xs text-gray-400 leading-snug">
          Built from daily candles (weekly and monthly bars are derived from completed periods only). A pair is flagged <b>best</b> only when the structure of the
          two timeframes agrees, the entry is on the cheap side of the range for a buy (expensive side for a sell), price is not stretched, an entry zone exists
          and the next wall is at least {data?.min_rr ?? 3}R away. Positions are meant to be held for weeks, so use a small risk per trade.
        </p>
        {err && <div className="mt-2 text-xs text-bear">{err}</div>}
      </Card>

      <Card title="Long-term signals"><MakeSignals /></Card>
      <Card title="Best long-term trades" right={<Segmented size="sm" value={only} onChange={setOnly} options={[{ value: "best", label: "Best only" }, { value: "wait", label: "All with a plan" }, { value: "all", label: "Everything" }]} />}>
        {!data && busy && <div className="py-6 flex justify-center"><Spinner /></div>}
        {data && !ideas.length && <Empty>Nothing passes the filter right now - that is the filter working. Check again after the next daily close.</Empty>}
        <div className="space-y-2">{ideas.map((x) => <Idea key={`${x.symbol}-${x.horizon}`} x={x} />)}</div>
      </Card>

      <Card title="Bias by pair">
        {data?.pairs?.filter((a) => a.ok).map((a) => <PairRow key={a.symbol} a={a} />)}
        {data?.pairs?.filter((a) => !a.ok).map((a) => <div key={a.symbol} className="text-xs text-gray-500 py-1">{symbolInfo(a.symbol).short}: {a.note}</div>)}
        {data && Object.entries(data.errors || {}).map(([s, m]) => <div key={s} className="text-xs text-gray-500 py-1">{symbolInfo(s).short}: {m}</div>)}
      </Card>
    </div>
  );
}
