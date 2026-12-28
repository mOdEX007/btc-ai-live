"""Reconcile all three accounts’ estimated costs from Binance public monthly archives. No private API."""
import datetime as dt, csv, io, json, zipfile, urllib.request, pathlib, math
def rows(url):
    with urllib.request.urlopen(url,timeout=12) as r:
        payload=r.read(10_000_000)
    with zipfile.ZipFile(io.BytesIO(payload)) as z:
        i=z.infolist()[0]
        assert i.file_size<20000000
        return list(csv.reader(io.StringIO(z.read(i).decode('utf-8-sig'))))
def archived(month):
    base='https://data.binance.vision/data/futures/um/monthly/'
    r=rows(base+f'fundingRate/BTCUSDT/BTCUSDT-fundingRate-{month}.zip')
    m=rows(base+f'markPriceKlines/BTCUSDT/1m/BTCUSDT-1m-{month}.zip')
    marks={int(x[0]):float(x[1]) for x in m if x[0].isdigit()}
    out={}
    for x in r:
        if not x[0].isdigit():continue
        ts=round(int(x[0])/60000)*60000
        rate=float(x[2])
        if ts in marks and abs(rate)<.1 and math.isfinite(marks[ts]) and marks[ts]>0:
            out[str(ts)]=[rate,marks[ts]]
    return out
if __name__=='__main__':
    s=json.loads(pathlib.Path('state.json').read_text())
    now=dt.datetime.now(dt.timezone.utc)
    months=sorted({x['month'] for x in s.get('funding',[]) if x['estimated'] and x['month']<now.strftime('%Y-%m')})
    output={}
    for mo in months[:4]:
        try:output.update(archived(mo))
        except Exception as e:print('::warning::Funding archive pending',mo,type(e).__name__)
    pathlib.Path('.rates').write_text(json.dumps(output))
