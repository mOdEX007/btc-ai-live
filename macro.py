"""Daily UTC snapshot, public Yahoo Finance charts, no broker access."""
import json,datetime as dt,sys,urllib.request as http,itertools,statistics as st,os
day=dt.timedelta(days=1)
today=dt.datetime.now(dt.timezone.utc).date()
def load(symbol,file):
    if '--local' in sys.argv:
        data=json.load(open(file))
    else:
        for host in ('query1','query2'):
            try:
                url=f'https://{host}.finance.yahoo.com/v8/finance/chart/{symbol}?period1=1412121600&period2={int(dt.datetime.now(dt.timezone.utc).timestamp())}&interval=1d'
                data=json.load(http.urlopen(http.Request(url,headers={'User-Agent':'Mozilla/5.0'}),timeout=18))
                break
            except Exception:
                if host=='query2':raise
    q=data['chart']['result'][0]
    bars=q['indicators']['quote'][0]
    rows={}
    for t,o,c in zip(q['timestamp'],bars['open'],bars['close']):
        d=dt.datetime.fromtimestamp(t,dt.timezone.utc).date()
        if dt.date(2014,10,1)<=d<today and c and c>0:rows[d]=(o,c)
    if (today-max(rows)).days>5:raise ValueError(symbol)
    return rows
s,n,u,b=[load(*args) for args in [('%5EGSPC','GSPC'),('%5EIXIC','IXIC'),('DX-Y.NYB','DX-Y.NYB1'),('BTC-USD','btc')]]
dates=sorted(b)
assert dates[0]==dt.date(2014,10,1) and dates[-1]==today-day and len(dates)==(today-dates[0]).days
assert all(b[d][0]>0 for d in dates)
sessions=sorted(s.keys()&n.keys())
assert max(s)==max(n) and max(u)>=max(s)-day*2
weeks=[]
for _,g in itertools.groupby(sessions,key=lambda d:d.isocalendar()[:2]):
    d=list(g)[-1]
    fri=d+day*(4-d.weekday())
    if fri>=today:continue
    ud=max(x for x in u if x<=d)
    if d-ud>day*4:raise ValueError('DXY gap')
    weeks.append((fri,[s[d][1],n[d][1],u[ud][1]],d,ud))
assert len(weeks)>560 and weeks[-1][0]>=today-day*7
assert all(y[0]-x[0]==7*day for x,y in zip(weeks,weeks[1:]))
def average(i):return [st.mean(v) for v in zip(*(x[1] for x in weeks[i-59:i+1]))]
cl=[b[d][1] for d in dates]
def test(mode):
    w=59;net=peak=1;dd=0;tr=[];pos=None;order=None;fee=.001
    for i,d in enumerate(dates):
        if d.year<2016:continue
        while w+1<len(weeks) and weeks[w+1][0]<=d:w+=1
        if order=='in':pos=(i,b[d][0])
        elif order:
            r=b[d][0]/pos[1]*(1-fee)/(1+fee)-1
            tr.append([str(dates[pos[0]]),str(d),round(r*100,5),order])
            net*=1+r;pos=None
        equity=net*cl[i]/pos[1]/(1+fee) if pos else net
        peak=max(peak,equity);dd=min(dd,equity/peak-1)
        order=None
        if pos:
            if cl[i]<=pos[1]*.96:order='止损'
            elif cl[i]>st.mean(cl[i-4:i+1]):order='反弹'
            elif i-pos[0]>=9:order='到期'
        elif cl[i]/cl[i-3]<=.98:
            v=weeks[w][1];m=average(w)
            if not mode or ( v[0]>m[0] and v[1]>m[1] and v[2]<m[2]):order='in'
    r=[x[2] for x in tr]
    return dict(count=len(r),wins=sum(x>0 for x in r),avg=round(st.mean(r),3),dd=round(100*dd,2),pf=round(sum(max(x,0) for x in r)/-sum(min(x,0) for x in r),2),state=('出现入场信号' if order=='in' else '退出 · '+order if order else '模型持有中' if pos else '等待信号'),recent=tr[-5:][::-1])
v=weeks[-1];m=average(len(weeks)-1)
out=dict(date=str(dates[-1]),week=str(v[2]),usdWeek=str(v[3]),confirmed=v[1],ma=m,latest=[a[max(a)][1] for a in [s,n,u,b]],asof=[str(max(a)) for a in [s,n,u,b]],dip=100*(cl[-1]/cl[-4]-1),model=test(True),base=test(False),lines=[[round(a[k][1],2) for k in sorted(a)[-60:]] for a in [s,n,u,b]])
print(out['model'],out['base'],out['dip'],m)
with open('macro.json.tmp','w') as f:json.dump(out,f,ensure_ascii=False,separators=(',',':'))
os.replace('macro.json.tmp','macro.json')
