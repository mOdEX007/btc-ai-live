import datetime as dt
import json
import math
import pathlib
import urllib.request

UA = {"User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36"}


def fetch_json(url, timeout=15):
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read().decode("utf-8"))


def yahoo_series(symbol, interval="1wk", rng="3y"):
    url = f"https://query1.finance.yahoo.com/v8/finance/chart/{urllib.request.quote(symbol)}?interval={interval}&range={rng}"
    data = fetch_json(url)
    res = data["chart"]["result"][0]
    ts_list = res["timestamp"]
    q = res["indicators"]["quote"][0]
    closes = q["close"]
    highs = q.get("high") or closes
    rows = []
    for t, c, h in zip(ts_list, closes, highs):
        if c is None or not math.isfinite(float(c)):
            continue
        hv = float(h) if (h is not None and math.isfinite(float(h))) else float(c)
        rows.append({"t": int(t) * 1000, "c": float(c), "h": hv})
    return rows


def binance_klines(interval="1w", limit=120):
    url = f"https://data-api.binance.vision/api/v3/klines?symbol=BTCUSDT&interval={interval}&limit={limit}"
    raw = fetch_json(url)
    now_ms = int(dt.datetime.now(dt.timezone.utc).timestamp() * 1000)
    closed, latest = [], None
    for x in raw:
        row = {"t": int(x[0]), "closeT": int(x[6]), "o": float(x[1]), "h": float(x[2]), "l": float(x[3]), "c": float(x[4])}
        if row["closeT"] < now_ms:
            closed.append(row)
        else:
            latest = row
    return closed, latest


def stablecoin_liquidity():
    try:
        rows = fetch_json("https://stablecoins.llama.fi/stablecoincharts/all", timeout=15)
        vals = []
        for x in rows:
            v = float((x.get("totalCirculatingUSD") or {}).get("peggedUSD") or 0)
            if v > 0:
                vals.append((int(x["date"]), v))
        if len(vals) < 92:
            return None
        now_v = vals[-1][1]
        prev_v = vals[-92][1]
        mom13w = (now_v / prev_v - 1.0) * 100.0
        return {"mcapB": round(now_v / 1e9, 2), "mom13wPct": round(mom13w, 2), "asOf": dt.datetime.fromtimestamp(vals[-1][0], dt.timezone.utc).strftime("%Y-%m-%d")}
    except Exception:
        return None


def sma(vals, n):
    return sum(vals[-n:]) / n if len(vals) >= n else None


def iso_date(ms):
    return dt.datetime.fromtimestamp(ms / 1000, dt.timezone.utc).strftime("%Y-%m-%d")


def main():
    spx_w = yahoo_series("^GSPC", "1wk", "3y")
    spx_d = yahoo_series("^GSPC", "1d", "1mo")
    ixic_w = yahoo_series("^IXIC", "1wk", "3y")
    ixic_d = yahoo_series("^IXIC", "1d", "1mo")
    ndx_w = yahoo_series("^NDX", "1wk", "3y")
    dxy_w = yahoo_series("DX-Y.NYB", "1wk", "3y")
    dxy_d = yahoo_series("DX-Y.NYB", "1d", "1mo")
    btc_w, btc_w_live = binance_klines("1w", 120)
    btc_d, btc_d_live = binance_klines("1d", 30)
    stable = stablecoin_liquidity()

    # Use last confirmed closed week for Yahoo (drop current partial week if within 5 days of today)
    now_dt = dt.datetime.now(dt.timezone.utc)
    cur_mon = (now_dt - dt.timedelta(days=now_dt.weekday())).replace(hour=0, minute=0, second=0, microsecond=0)
    cur_mon_ms = int(cur_mon.timestamp() * 1000)
    def confirmed(rows):
        return [r for r in rows if r["t"] < cur_mon_ms]

    spx_c, ixic_c, ndx_c, dxy_c = confirmed(spx_w), confirmed(ixic_w), confirmed(ndx_w), confirmed(dxy_w)

    spx_closes = [x["c"] for x in spx_c]
    ixic_closes = [x["c"] for x in ixic_c]
    ndx_closes = [x["c"] for x in ndx_c]
    dxy_closes = [x["c"] for x in dxy_c]
    btc_closes = [x["c"] for x in btc_w]

    spx_last, spx_40, spx_60 = spx_closes[-1], sma(spx_closes, 40), sma(spx_closes, 60)
    ixic_last, ixic_60 = ixic_closes[-1], sma(ixic_closes, 60)
    ndx_last, ndx_40 = ndx_closes[-1], sma(ndx_closes, 40)
    dxy_last, dxy_20, dxy_60 = dxy_closes[-1], sma(dxy_closes, 20), sma(dxy_closes, 60)
    dxy_mom26 = (dxy_last / dxy_closes[-27] - 1.0) * 100.0
    dxy_live = dxy_d[-1]["c"]
    dxy_live_mom26 = (dxy_live / dxy_closes[-26] - 1.0) * 100.0

    btc_last, btc_40 = btc_closes[-1], sma(btc_closes, 40)
    btc_high13 = max(x["h"] for x in btc_w[-14:-1])
    btc_live = btc_d_live["c"] if btc_d_live else btc_d[-1]["c"]

    # DXY smooth liquidity multiplier (<=4% -> 1.0, 4%~8% -> linear 1.0->0.0, >=8% -> 0.0)
    if dxy_mom26 <= 4.0:
        dxy_mult = 1.0
    elif dxy_mom26 >= 8.0:
        dxy_mult = 0.0
    else:
        dxy_mult = round(1.0 - (dxy_mom26 - 4.0) / 4.0, 2)

    # Dual-factor liquidity adjustment with stablecoin 13w momentum
    liq_mult = dxy_mult
    if stable and 4.0 < dxy_mom26 < 8.0:
        if stable["mom13wPct"] > 3.0:
            liq_mult = round(min(1.0, dxy_mult + 0.15), 2)
        elif stable["mom13wPct"] < 0.0:
            liq_mult = round(max(0.0, dxy_mult - 0.15), 2)

    # Equity risk appetite multiplier
    eq_bull = (spx_last > spx_40) and (ndx_last > ndx_40)
    eq_guard = (spx_last > spx_60) and (ixic_last > ixic_60)
    eq_mult = 1.0 if eq_bull else (0.6 if eq_guard else 0.25)

    # BTC 40W gate + mid-week defense circuit breaker
    btc_above_40 = btc_last > btc_40
    midweek_breaker = (btc_live < btc_40 * 0.95) or (dxy_live_mom26 >= 8.0)

    if not btc_above_40:
        macro_mult = 0.0
        regime = "空头高压防御 (0.0% 趋势仓位)"
    else:
        macro_mult = round(eq_mult * liq_mult * (0.5 if midweek_breaker else 1.0), 2)
        if macro_mult >= 0.85:
            regime = f"多头共振进攻 ({round(macro_mult * 100)}% 趋势仓位)"
        elif macro_mult > 0:
            regime = f"宏观分化降档 ({round(macro_mult * 100)}% 趋势仓位)"
        else:
            regime = "流动性熔断防御 (0.0% 趋势仓位)"

    of1_guidance = (
        {"mode": "多头共振 · OF1 偏多", "longRiskPct": 5, "shortRiskPct": 1, "note": "周线多头顺风：趋势底仓主攻，OF1 做多保持 5%，做空降至 1% 防逆势打脸"}
        if btc_above_40 and macro_mult >= 0.5
        else {"mode": "空头防御 · OF1 主空", "longRiskPct": 1, "shortRiskPct": 5, "note": "BTC 位于 40W 牛熊线下方：趋势底仓空仓防御，把 5% 风险预算交给 OF1 永续做空，做多降至 1%"}
    )

    out = {
        "updatedAt": dt.datetime.now(dt.timezone.utc).isoformat(),
        "weekAsOf": iso_date(btc_w[-1]["closeT"]),
        "regime": regime,
        "macroMult": macro_mult,
        "midweekBreaker": midweek_breaker,
        "spx": {"weekly": round(spx_last, 2), "daily": round(spx_d[-1]["c"], 2), "wma40": round(spx_40, 2), "wma60": round(spx_60, 2), "dev40Pct": round((spx_last / spx_40 - 1) * 100, 2), "dev60Pct": round((spx_last / spx_60 - 1) * 100, 2)},
        "nasdaq": {"ixicWeekly": round(ixic_last, 2), "ixicDaily": round(ixic_d[-1]["c"], 2), "ixicWma60": round(ixic_60, 2), "ixicDev60Pct": round((ixic_last / ixic_60 - 1) * 100, 2), "ndxWeekly": round(ndx_last, 2), "ndxWma40": round(ndx_40, 2), "ndxDev40Pct": round((ndx_last / ndx_40 - 1) * 100, 2)},
        "dxy": {"weekly": round(dxy_last, 2), "daily": round(dxy_live, 2), "wma20": round(dxy_20, 2), "wma60": round(dxy_60, 2), "mom26wPct": round(dxy_mom26, 2), "liveMom26wPct": round(dxy_live_mom26, 2), "dxyMult": dxy_mult, "liqDualMult": liq_mult},
        "stablecoin": stable,
        "btc": {"weekly": round(btc_last, 1), "live": round(btc_live, 1), "wma40": round(btc_40, 1), "high13w": round(btc_high13, 1), "dev40Pct": round((btc_last / btc_40 - 1) * 100, 2), "above40": btc_above_40},
        "of1Guidance": of1_guidance,
    }
    pathlib.Path("macro_weekly.json").write_text(json.dumps(out, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print("WROTE macro_weekly.json:", out["regime"], "| BTC:", out["btc"]["weekly"], "| DXY 26W:", out["dxy"]["mom26wPct"])


if __name__ == "__main__":
    main()
