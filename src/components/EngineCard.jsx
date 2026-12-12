import React, { useEffect, useState } from "react";
import { SlidersHorizontal } from "lucide-react";
import api from "../api";
import { Card, Segmented } from "./ui";
import { useLive } from "../context/LiveContext";

export const SMC_OPTS = [{ value: "off", label: "Off" }, { value: "confirm", label: "Confirm" }, { value: "strict", label: "Strict" }];
export const AMD_OPTS = [{ value: "off", label: "Off" }, { value: "confirm", label: "Confirm" }, { value: "require", label: "Required" }];
export const PRECISION_OPTS = [{ value: "off", label: "Off" }, { value: "on", label: "On" }, { value: "strict", label: "Strict" }];
export const RR_OPTS = [{ value: "auto", label: "Automatic" }, { value: "fixed", label: "Fixed cap" }];
export const EXIT_OPTS = [{ value: "smart", label: "Smart trail" }, { value: "classic", label: "Classic break-even" }];
export const QUALITY_OPTS = [{ value: "standard", label: "Standard" }, { value: "selective", label: "Selective" }];

/** Live engine strictness: AMD, quality and the daily stop. Same switches the backtest "Compare settings" table tests. */
export default function EngineCard({ reloadKey = 0 }) {
  const { refresh } = useLive();
  const [e, setE] = useState(null);
  const [msg, setMsg] = useState(null);
  useEffect(() => { api.get("/engine/settings").then(({ data }) => setE(data)).catch(() => {}); }, [reloadKey]);
  const save = async (patch) => {
    setE((x) => ({ ...x, ...patch }));
    try { const { data } = await api.put("/engine/settings", patch); setE(data); setMsg("Saved - live signals, chart history and backtests now use this."); refresh?.(); }
    catch { setMsg("Could not save."); }
  };
  const { prefs } = useLive();
  const [rg, setRg] = useState(null);
  useEffect(() => { api.get("/engine/regime", { params: { symbol: prefs.symbol, interval: prefs.entryTF } }).then(({ data }) => setRg(data)).catch(() => setRg(null)); }, [prefs.symbol, prefs.entryTF, reloadKey, e?.auto_regime]);
  if (!e) return null;
  const auto = !!e.auto_regime;
  return (
    <Card title="Engine strictness" icon={SlidersHorizontal}>
      <div className="space-y-3 text-xs text-gray-400">
        <div className="rounded-lg border border-gold/30 bg-gold/5 p-2.5">
          <label className="flex items-center justify-between gap-3">
            <span><span className="block text-sm text-gray-100">Auto by market (recommended to try)</span>
              <span className="block">No single setting fits every market. When on, the engine reads whether the pair is trending, ranging or in a volatile burst and uses the settings below for that situation instead of your fixed picks.</span></span>
            <input type="checkbox" checked={auto} onChange={(ev) => save({ auto_regime: ev.target.checked })} />
          </label>
          {rg && <p className="mt-1.5 text-gray-300 leading-snug"><b>{rg.symbol.replace("=X", "")} {rg.interval} right now: {rg.label}</b> (straightness {rg.er}, ADX {rg.adx}, candle size {rg.atr_ratio}x normal). {rg.why}{auto ? "" : " (turn Auto on to use this)"}</p>}
          <p className="mt-1 text-[11px] text-gray-500 leading-snug">Trending: precision On, standard quality, automatic reward, smart trail. Ranging: AMD required, strict smart-money, fixed reward, classic break-even. Volatile: strict precision, second chance after a stop-hunt. The fixed switches below are used when Auto is off. Test it first: Backtest, Compare settings, "AUTO by market" row.</p>
        </div>
        <div className="rounded-lg border border-border p-2.5">
          <label className="flex items-center justify-between gap-3">
            <span><span className="block text-sm text-gray-100">Model gate for app signals</span>
              <span className="block">A signal is created only if the brain has not learned that setups like it usually lose (same rule the MT5 bridge uses). While the brain is still learning (under ~30 closed trades) it blocks nothing.</span></span>
            <input type="checkbox" checked={!!e.model_gate} onChange={(ev) => save({ model_gate: ev.target.checked })} />
          </label>
        </div>
        <div className={"space-y-3 " + (auto ? "opacity-50" : "")}>
        <div>
          <div className="text-sm text-gray-200 mb-1">Entry precision (v13)</div>
          <Segmented size="sm" value={e.precision || "on"} onChange={(v) => save({ precision: v })} options={PRECISION_OPTS} />
          <p className="mt-1 leading-snug"><b>On</b>: blocks a buy INSIDE a supply zone (a sell inside demand) and entries in stacked, overlapping candles; being just under a zone, or having only indicator backing (no mini BOS / sweep / displacement), lowers the score instead of blocking, so trades still come. <b>Strict</b>: those two become hard rules and it also needs a displacement candle that left a fair value gap - few trades. If a setting places nothing, run Backtest, Compare settings: each row says which rule stopped the candles.</p>
        </div>
        <div>
          <div className="text-sm text-gray-200 mb-1">Reward : risk</div>
          <Segmented size="sm" value={e.rr_mode || "auto"} onChange={(v) => save({ rr_mode: v })} options={RR_OPTS} />
          <p className="mt-1 leading-snug"><b>Automatic</b>: the R:R you pick is only the <i>preferred</i> reward. Each signal aims at the nearest real wall (zone, liquidity, daily / weekly level) that is at least {e.rr_min ?? 1.5}R away and may run up to {e.rr_max ?? 5}R when the path is clear, so some signals have a small reward, others a big one (a bigger target asks for slightly more agreement). Your lot size always follows the stop distance, so the money at risk stays the same. <b>Fixed cap</b>: never aims past the R:R you chose.</p>
        </div>
        <div>
          <div className="text-sm text-gray-200 mb-1">Exits</div>
          <Segmented size="sm" value={e.exit_mode || "smart"} onChange={(v) => save({ exit_mode: v })} options={EXIT_OPTS} />
          <p className="mt-1 leading-snug"><b>Smart trail</b>: at +1R the stop rises to -0.3R (a trade that showed +1R can no longer lose a full R, and the stop still sits far from price), at +1.5R it goes to +0.2R, and from +2R it trails behind the peak with a gap that grows with the trade. No more stop exactly at entry. <b>Classic</b>: stop to entry at +1R.</p>
          <label className="mt-1.5 flex items-center justify-between gap-3">
            <span>Close early when a trade never works (a candle closes 0.7R against it) / goes nowhere for 8 h</span>
            <input type="checkbox" checked={!!e.early_exit} onChange={(ev) => save({ early_exit: ev.target.checked })} />
          </label>
        </div>
        <label className="flex items-center justify-between gap-3">
          <span><span className="block text-sm text-gray-200">Second chance after a stop-hunt</span><span className="block">One re-entry when a stopped trade's thesis is intact and price closes back beyond the old entry</span></span>
          <input type="checkbox" checked={e.reentry !== false} onChange={(ev) => save({ reentry: ev.target.checked })} />
        </label>
        <div>
          <div className="text-sm text-gray-200 mb-1">AMD (accumulation → manipulation → distribution)</div>
          <Segmented size="sm" value={e.amd} onChange={(v) => save({ amd: v })} options={AMD_OPTS} />
          <p className="mt-1 leading-snug"><b>Confirm</b>: a range raid that matches the trade counts as an extra confirmation; a raid pointing the other way needs one more. <b>Required</b>: only trade when the raid → displacement agrees (fewest, cleanest trades).</p>
        </div>
        <div>
          <div className="text-sm text-gray-200 mb-1">Smart-money filters (breaker · inducement · zone quality)</div>
          <Segmented size="sm" value={e.smc || "confirm"} onChange={(v) => save({ smc: v })} options={SMC_OPTS} />
          <p className="mt-1 leading-snug"><b>Confirm</b>: breaker blocks count as zones, a breaker needs one extra confirmation, and a climax candle already stretched far from the zone is skipped (no chasing). <b>Strict</b>: also needs inducement (a small raid right before the tap), a quality zone, and scalps only inside London / New York kill zones. Fewer trades, fewer low-grade losers. Compare all three under Backtest.</p>
        </div>
        <div>
          <div className="text-sm text-gray-200 mb-1">Quality</div>
          <Segmented size="sm" value={e.quality} onChange={(v) => save({ quality: v })} options={QUALITY_OPTS} />
          <p className="mt-1 leading-snug"><b>Selective</b>: buys only in the 1H discount / sells in premium, momentum must agree, and agreement must be 5 points higher.</p>
        </div>
        <label className="flex items-center justify-between gap-3">
          <span><span className="block text-sm text-gray-200">Daily stop</span><span className="block">Pause a pair for the rest of the day after this many stop-outs (0 = off)</span></span>
          <input type="number" min={0} max={10} value={e.daily_stop} onChange={(ev) => save({ daily_stop: Number(ev.target.value) })}
            className="w-16 bg-panel2 border border-border rounded-lg px-2 py-1 text-gray-100 text-right" />
        </label>
        </div>
        {msg && <div className="text-gray-500">{msg}</div>}
        <p className="text-[11px] text-gray-600">Not sure what to pick? Backtest → "Compare settings" runs every combination on your own data and shows which one loses least.</p>
      </div>
    </Card>
  );
}
