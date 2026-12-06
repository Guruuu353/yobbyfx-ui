import React, { useCallback, useEffect, useState } from "react";
import { Activity, MonitorSmartphone } from "lucide-react";
import api from "../api";
import { Card, Chip, Segmented, Spinner, Stat } from "./ui";
import { ORDER_LABEL, ORDER_TONE } from "../lib/bridge";
import { cx, errText, fmtAgo, fmtPrice } from "../lib/format";
import { symbolInfo } from "../lib/constants";

const money = (v, cur = "") => (v == null ? "-" : `${v > 0 ? "+" : ""}${Number(v).toFixed(2)}${cur ? ` ${cur}` : ""}`);
const tone = (v) => (v == null || v === 0 ? undefined : v > 0 ? "bull" : "bear");
const rTxt = (v) => (v == null ? "-" : `${v > 0 ? "+" : ""}${v}R`);

/** Cumulative P/L line + daily bars from the finished MT5 trades. */
function Curve({ daily, cur }) {
  if (!daily?.length) return <div className="text-xs text-gray-500 py-3 text-center">No finished MT5 trades in this period yet.</div>;
  const W = 320, H = 110, pad = 6;
  const cum = daily.map((d) => d.cum), lo = Math.min(0, ...cum, ...daily.map((d) => d.profit)), hi = Math.max(0.01, ...cum, ...daily.map((d) => d.profit));
  const y = (v) => pad + (1 - (v - lo) / (hi - lo)) * (H - 2 * pad);
  const x = (i) => pad + (daily.length === 1 ? (W - 2 * pad) / 2 : (i / (daily.length - 1)) * (W - 2 * pad));
  const bw = Math.max(3, Math.min(18, (W - 2 * pad) / daily.length - 2));
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full rounded-xl bg-black/20 border border-border" role="img" aria-label="MT5 profit curve">
      <line x1={pad} x2={W - pad} y1={y(0)} y2={y(0)} stroke="#4b5563" strokeDasharray="3 3" strokeWidth=".7" />
      {daily.map((d, i) => <rect key={d.date} x={x(i) - bw / 2} width={bw} y={Math.min(y(0), y(d.profit))} height={Math.max(1, Math.abs(y(d.profit) - y(0)))} fill={d.profit >= 0 ? "#12b886" : "#ff4d4f"} opacity=".45" />)}
      <polyline points={daily.map((d, i) => `${x(i)},${y(d.cum)}`).join(" ")} fill="none" stroke="#d4af37" strokeWidth="1.8" />
      <text x={W - pad} y={12} textAnchor="end" fontSize="9" fill="#d4af37">{money(daily[daily.length - 1].cum, cur)}</text>
    </svg>
  );
}

function LiveRow({ o, onAct, busy, cur }) {
  const info = symbolInfo(o.symbol), pr = info.precision;
  const working = o.status === "working", sent = o.status === "sent";
  const buy = o.direction === "BUY";
  return (
    <div className={cx("rounded-xl border p-2.5", working ? "border-gold/30 bg-gold/5" : sent ? "border-blue-400/30 bg-blue-400/5" : (o.profit_now ?? 0) >= 0 ? "border-bull/30 bg-bull/5" : "border-bear/30 bg-bear/5")}>
      <div className="flex items-center gap-2 flex-wrap">
        <span className="font-semibold text-gray-100">{o.broker_symbol || info.short}</span>
        <Chip tone={buy ? "bull" : "bear"}>{o.direction}</Chip>
        <Chip tone={ORDER_TONE[o.status] || "gray"}>{ORDER_LABEL[o.status] || o.status}</Chip>
        {o.limit && <Chip tone="gold">limit</Chip>}
        {o.lots ? <span className="text-[11px] text-gray-500">{o.lots} lots</span> : null}
        <span className="ml-auto text-right">
          {o.status === "open" && <><span className={cx("text-base font-black tabular-nums", (o.profit_now ?? 0) >= 0 ? "text-bull" : "text-bear")}>{money(o.profit_now, cur)}</span>
            <span className={cx("block text-[10px] tabular-nums", (o.r_now ?? 0) >= 0 ? "text-bull" : "text-bear")}>{rTxt(o.r_now)}{o.max_r != null ? ` · peak ${o.max_r > 0 ? "+" : ""}${o.max_r.toFixed(2)}R` : ""}</span></>}
        </span>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-3 gap-y-0.5 mt-2 text-[11px] text-gray-400 tabular-nums">
        <span>{working ? "limit" : "entry"} <b className="text-gray-200">{fmtPrice(o.fill_price || o.entry, pr)}</b></span>
        <span>now <b className="text-gray-200">{o.price_now ? fmtPrice(o.price_now, pr) : "-"}</b></span>
        <span>stop <b className="text-bear">{fmtPrice(o.sl_now || o.sl, pr)}</b></span>
        <span>target <b className="text-bull">{fmtPrice(o.tp_now || o.tp, pr)}</b></span>
      </div>
      <div className="flex items-center gap-2 mt-1.5 text-[10px] text-gray-500">
        <span className="truncate">{o.manage_note || o.note || (o.held_min != null ? `open ${o.held_min} min` : "")}</span>
        <span className="ml-auto shrink-0">{o.held_min != null ? `held ${o.held_min >= 90 ? `${(o.held_min / 60).toFixed(1)} h` : `${o.held_min} min`}` : fmtAgo(o.created_at)}</span>
        {o.status === "open" && !o.close_requested && <button disabled={busy} onClick={() => onAct(o.id, "close")} className="px-2 py-0.5 rounded-md border border-bear/50 text-bear shrink-0">Close</button>}
        {working && !o.close_requested && <button disabled={busy} onClick={() => onAct(o.id, "cancel")} className="px-2 py-0.5 rounded-md border border-border text-gray-300 shrink-0">Cancel</button>}
        {o.close_requested && <span className="text-amber-400 shrink-0">requested…</span>}
      </div>
    </div>
  );
}

export default function Mt5Panel() {
  const [days, setDays] = useState(30);
  const [d, setD] = useState(null);
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => api.get("/bridge/stats", { params: { days } }).then((r) => { setD(r.data); setErr(null); }).catch((e) => setErr(errText(e))), [days]);
  useEffect(() => { load(); const t = setInterval(load, 6000); return () => clearInterval(t); }, [load]);
  const act = async (id, a) => { setBusy(true); try { await api.post(`/bridge/orders/${id}/${a}`); await load(); } catch (e) { setErr(errText(e)); } finally { setBusy(false); } };
  const cur = d?.currency || "";
  const r = d?.results, f = d?.funnel;
  return (
    <Card title="MT5 orders: live and history" icon={MonitorSmartphone}
      right={<Segmented size="sm" value={days} onChange={setDays} options={[{ value: 7, label: "7d" }, { value: 30, label: "30d" }, { value: 90, label: "90d" }]} />}>
      {err && <div className="text-xs text-bear mb-2">{err}</div>}
      {!d && !err && <div className="py-6 flex justify-center"><Spinner /></div>}
      {d && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
            <Stat label="Balance" value={d.balance != null ? `${Number(d.balance).toFixed(2)}` : "-"} sub={cur || "no EA data yet"} />
            <Stat label="Floating P/L" value={money(d.floating, "")} tone={tone(d.floating)} sub={`${d.live.filter((o) => o.status === "open").length} open`} />
            <Stat label="Today" value={money(r.today, "")} tone={tone(r.today)} sub="closed trades" />
            <Stat label={`${days} days`} value={money(r.net, "")} tone={tone(r.net)} sub={r.net_r != null ? rTxt(r.net_r) : ""} />
          </div>

          <div>
            <div className="flex items-center gap-1.5 text-[11px] uppercase tracking-wide text-gray-400 mb-1.5"><Activity size={13} className="text-gold" /> Live now</div>
            {d.live.length ? <div className="space-y-2">{d.live.map((o) => <LiveRow key={o.id} o={o} onAct={act} busy={busy} cur={cur} />)}</div>
              : <div className="text-xs text-gray-500">{d.mode === "off" ? "The MT5 bridge is switched off." : "No open or waiting orders right now. They appear here the moment the EA picks them up."}</div>}
          </div>

          <div>
            <div className="text-[11px] uppercase tracking-wide text-gray-400 mb-1.5">What happened to the signals ({days} days)</div>
            <div className="grid grid-cols-4 gap-1.5 text-center">
              {[["Orders made", f.created], ["Sent to MT5", f.sent], ["Filled", f.filled], ["Closed", f.closed]].map(([l, v], i) => (
                <div key={l} className="rounded-lg border border-border px-1 py-1.5 relative"><div className="text-lg font-bold text-gray-100 tabular-nums">{v}</div><div className="text-[9px] uppercase tracking-wide text-gray-500">{l}</div>{i < 3 && <span className="absolute -right-1.5 top-1/2 -translate-y-1/2 text-gray-600 text-xs z-10">›</span>}</div>
              ))}
            </div>
            {f.not_sent_why.length > 0 && (
              <ul className="mt-2 space-y-0.5">
                {f.not_sent_why.map((w) => <li key={w.why} className="flex text-[11px] text-gray-400"><span className="flex-1 truncate">Not placed: {w.why}</span><span className="tabular-nums text-gray-500">{w.n}</span></li>)}
              </ul>
            )}
          </div>

          <div>
            <div className="text-[11px] uppercase tracking-wide text-gray-400 mb-1.5">Profit curve (bars = each day, line = running total)</div>
            <Curve daily={d.daily} cur={cur} />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
            {[["Win rate", r.win_rate != null ? `${r.win_rate}%` : "-", `${r.wins}W / ${r.losses}L / ${r.breakeven} flat`],
              ["Profit factor", r.profit_factor ?? "-", "wins ÷ losses"],
              ["Avg win / loss", `${r.avg_win ?? "-"} / ${r.avg_loss ?? "-"}`, cur],
              ["Avg R", rTxt(r.avg_r), "per finished trade"],
              ["Best / worst", `${r.best} / ${r.worst}`, cur],
              ["Avg hold", r.avg_hold_h != null ? `${r.avg_hold_h} h` : "-", "open to close"],
              ["Week", money(r.week, ""), "last 7 days"],
              ["Fill quality", d.execution.avg_slippage_r != null ? rTxt(d.execution.avg_slippage_r) : "-", "vs signal price"]].map(([l, v, s]) => (
              <div key={l} className="rounded-lg border border-border px-2 py-1.5"><div className="text-[9px] uppercase tracking-wide text-gray-500">{l}</div><div className="text-sm text-gray-100 tabular-nums">{v}</div><div className="text-[9px] text-gray-500">{s}</div></div>
            ))}
          </div>

          {d.pairs.length > 0 && (
            <div>
              <div className="text-[11px] uppercase tracking-wide text-gray-400 mb-1.5">By pair</div>
              <ul className="space-y-1">
                {d.pairs.map((p) => (
                  <li key={p.symbol} className="flex items-center gap-2 text-xs">
                    <span className="w-20 text-gray-200 font-semibold">{symbolInfo(p.symbol).short}</span>
                    <span className="text-gray-500">{p.n} trades</span>
                    <span className="text-gray-500">{Math.round((100 * p.wins) / p.n)}% won</span>
                    <span className={cx("ml-auto tabular-nums", p.profit >= 0 ? "text-bull" : "text-bear")}>{money(p.profit, cur)}</span>
                    <span className="w-14 text-right tabular-nums text-gray-500">{rTxt(p.r)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div>
            <div className="text-[11px] uppercase tracking-wide text-gray-400 mb-1.5">Orders sent (newest first)</div>
            <ul className="divide-y divide-border/60">
              {d.recent.slice(0, 15).map((o) => (
                <li key={o.id} className="py-1.5 flex items-center gap-2 text-[11px]">
                  <span className={cx("font-bold w-8", o.direction === "BUY" ? "text-bull" : "text-bear")}>{o.direction}</span>
                  <span className="text-gray-200 w-16 truncate">{o.broker_symbol}</span>
                  <Chip tone={ORDER_TONE[o.status] || "gray"}>{ORDER_LABEL[o.status] || o.status}</Chip>
                  <span className="text-gray-500 truncate flex-1">{o.note || ""}</span>
                  <span className={cx("tabular-nums shrink-0", (o.profit ?? 0) >= 0 ? "text-bull" : "text-bear")}>{o.profit != null ? money(o.profit, "") : ""}{o.r != null ? ` · ${rTxt(o.r)}` : ""}</span>
                  <span className="text-gray-600 shrink-0 w-14 text-right">{fmtAgo(o.created_at)}</span>
                </li>
              ))}
              {!d.recent.length && <li className="text-xs text-gray-500 py-2">No orders yet in this period.</li>}
            </ul>
          </div>
        </div>
      )}
    </Card>
  );
}
