import fs from "node:fs";
import path from "node:path";

const INIT_CAPITAL = 100000;
const MMR = 0.004;
const STATE_PATH = path.resolve("state.json");
const STRATS = {
  OF1: { trailMult: 2.2, maxBars: 60 },
  HT1: { trailMult: 2.5, maxBars: 84 }
};

function defaultState() {
  return {
    wallets: { OF1: INIT_CAPITAL, HT1: INIT_CAPITAL },
    config: { marginMode: "ISOLATED", leverage: 5, riskPct: 0.01, feeSide: 0.0002, auto: true, enabled: { OF1: true, HT1: true } },
    positions: {}, history: [], lastScan: null, lastRunAt: null, scanCount: 0
  };
}

function loadState() {
  try {
    if (fs.existsSync(STATE_PATH)) {
      const d = JSON.parse(fs.readFileSync(STATE_PATH, "utf8"));
      if (d && d.wallets && typeof d.wallets.OF1 === "number") return Object.assign(defaultState(), d);
    }
  } catch (e) {}
  return defaultState();
}

async function sendWeChat(title, content) {
  const ch = process.env.WECHAT_CHANNEL || "serverchan";
  const sc = process.env.SERVERCHAN_SENDKEY || "";
  const pp = process.env.PUSHPLUS_TOKEN || "";
  const wc = process.env.WECOM_WEBHOOK || "";
  try {
    if (ch === "serverchan" && sc) {
      await fetch(`https://sctapi.ftqq.com/${encodeURIComponent(sc)}.send`, { method: "POST", body: new URLSearchParams({ title, desp: content }) });
    } else if (ch === "pushplus" && pp) {
      await fetch("https://www.pushplus.plus/send", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: pp, title, content, template: "markdown" }) });
    } else if (ch === "wecom" && wc) {
      await fetch(wc, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ msgtype: "markdown", markdown: { content: `**${title}**\n${content}` } }) });
    }
  } catch (e) { console.error("WeChat push error:", e); }
}

function ema(vals, p) {
  const k = 2 / (p + 1);
  let e = vals[0];
  for (let i = 1; i < vals.length; i++) e = vals[i] * k + e * (1 - k);
  return e;
}

async function main() {
  const st = loadState();
  const r = await fetch("https://data-api.binance.vision/api/v3/klines?symbol=BTCUSDT&interval=4h&limit=150");
  if (!r.ok) throw new Error(`Binance HTTP ${r.status}`);
  const raw = await r.json();
  const candles = raw.map(k => ({ t: +k[0], o: +k[1], h: +k[2], l: +k[3], c: +k[4], v: +k[5], tb: +k[9] }));
  const last = candles.at(-1), closes = candles.map(x => x.c);
  const ema5 = ema(closes, 30), ema20 = ema(closes, 120);
  const ret4 = last.o > 0 ? last.c / last.o - 1 : 0;
  const tbr4 = last.v > 0 ? last.tb / last.v : 0.5;
  const prev24 = candles.slice(-7, -1);
  const hh24 = Math.max(...prev24.map(x => x.h)), ll24 = Math.min(...prev24.map(x => x.l));
  let s2 = 0, cnt = 0;
  for (let i = closes.length - 18; i < closes.length; i++) { const lr = Math.log(closes[i] / closes[i - 1]); s2 += lr * lr; cnt++; }
  const volSlPct = Math.max(0.008, Math.min(0.06, Math.sqrt(s2 / cnt) * Math.sqrt(6)));
  const bull = ema5 >= ema20;
  const signals = {
    OF1: bull && tbr4 > 0.56 && ret4 > 0.01 ? 1 : (!bull && tbr4 < 0.44 && ret4 < -0.01 ? -1 : 0),
    HT1: bull && last.c > hh24 ? 1 : (!bull && last.c < ll24 ? -1 : 0)
  };
  const price = last.c, cfg = st.config;

  for (const k of Object.keys(st.positions)) {
    const pos = st.positions[k], def = STRATS[k];
    const isNew = pos.entryBarT && last.t > pos.entryBarT;
    const hi = isNew ? last.h : price, lo = isNew ? last.l : price;
    if (last.t !== pos.lastEvalT) { pos.barsHeld = (pos.barsHeld || 0) + 1; pos.lastEvalT = last.t; }
    let exitPrice = null, reason = null;
    if (pos.dir === 1) {
      if (lo <= pos.liqPrice) { exitPrice = pos.liqPrice; reason = "LIQ"; }
      else if (lo <= pos.stop) { exitPrice = pos.stop; reason = pos.stop > pos.entry ? "TRAIL" : "SL"; }
      else if (hi > pos.best) { pos.best = hi; pos.stop = Math.max(pos.stop, pos.best - def.trailMult * pos.slD); }
    } else {
      if (hi >= pos.liqPrice) { exitPrice = pos.liqPrice; reason = "LIQ"; }
      else if (hi >= pos.stop) { exitPrice = pos.stop; reason = pos.stop < pos.entry ? "TRAIL" : "SL"; }
      else if (lo < pos.best) { pos.best = lo; pos.stop = Math.min(pos.stop, pos.best + def.trailMult * pos.slD); }
    }
    if (!reason && pos.barsHeld >= def.maxBars) { exitPrice = price; reason = "MAX_HOLD"; }
    if (reason) {
      const gross = (exitPrice - pos.entry) * pos.dir * pos.qty;
      const closeFee = pos.qty * exitPrice * cfg.feeSide;
      st.wallets[k] += gross - closeFee;
      const net = gross - pos.openFee - closeFee;
      const netR = pos.riskUsd > 0 ? net / pos.riskUsd : 0;
      st.history.push({ time: new Date().toISOString(), strat: k, dir: pos.dir === 1 ? "LONG" : "SHORT", modeLev: `${pos.marginMode==="CROSS"?"全仓":"逐仓"}${pos.lev}x`, entry: pos.entry, exit: exitPrice, qty: pos.qty, totalFee: pos.openFee + closeFee, reason, netR, pnlUsd: net });
      delete st.positions[k];
      await sendWeChat(`【平仓 ${k}】${netR>=0?"+":""}${netR.toFixed(2)}R`, `原因 ${reason} · 净盈亏 $${net.toFixed(2)} · 净值 $${st.wallets[k].toFixed(2)}`);
    }
  }

  for (const k of ["OF1", "HT1"]) {
    const dir = signals[k];
    if (!cfg.auto || !cfg.enabled[k] || dir === 0 || st.positions[k]) continue;
    const wBal = st.wallets[k], slD = price * volSlPct;
    let qty = (wBal * cfg.riskPct) / slD, notional = qty * price;
    const maxN = wBal * cfg.leverage * 0.98;
    if (notional > maxN) { notional = maxN; qty = notional / price; }
    const margin = notional / cfg.leverage, openFee = notional * cfg.feeSide;
    st.wallets[k] -= openFee;
    const stop = price - dir * slD;
    const effLev = cfg.marginMode === "CROSS" ? Math.max(1, notional / Math.max(1, st.wallets[k])) : cfg.leverage;
    const liqPrice = dir === 1 ? Math.max(0, price * (1 - 1 / effLev + MMR)) : price * (1 + 1 / effLev - MMR);
    st.positions[k] = { strat: k, dir, marginMode: cfg.marginMode, lev: cfg.leverage, entry: price, slD, stop, best: price, qty, notional, margin, liqPrice, openFee, riskUsd: qty * slD, barsHeld: 0, lastEvalT: last.t, entryBarT: last.t, entryTime: new Date().toISOString() };
    await sendWeChat(`【开单 ${k}】${dir===1?"做多":"做空"} ${cfg.leverage}x`, `开仓 $${price.toFixed(1)} · 止损 $${stop.toFixed(1)} · 强平 $${liqPrice.toFixed(1)} · ${qty.toFixed(4)} BTC`);
  }

  st.lastScan = { barT: last.t, price, ema5, ema20, bull, ret4, tbr4, hh24, ll24, volSlPct, signals };
  st.lastRunAt = new Date().toISOString();
  st.scanCount = (st.scanCount || 0) + 1;
  fs.writeFileSync(STATE_PATH, JSON.stringify(st, null, 2));
  console.log(`Scan #${st.scanCount} | BTC $${price.toFixed(1)} | Trend=${bull?"BULL":"BEAR"} | TBR=${(tbr4*100).toFixed(1)}% | Open=${Object.keys(st.positions).join(",")||"none"} | OF1=$${st.wallets.OF1.toFixed(0)} HT1=$${st.wallets.HT1.toFixed(0)}`);
}

main().catch(e => { console.error(e); process.exit(1); });
