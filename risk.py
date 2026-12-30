"""Daily research snapshot. All timestamps UTC. No exchange or order access."""
from datetime import datetime,timezone,timedelta,date
import os,sys,json,statistics as st,urllib.request as http,itertools,bisect
today=datetime.now(timezone.utc).date()
day=timedelta(days=1)
def get(name):
    sym='%5E'+name if name in ['GSPC','IXIC'] else name
    if '--local' in sys.argv:
        x=json.load(open(name))
    else:
        for host in ('query1','query2'):
            try:
                url=f'https://{host}.finance.yahoo.com/v8/finance/chart/{sym}?period1=883612800&period2={int(datetime.now(timezone.utc).timestamp())}&interval=1d'
                x=json.load(http.urlopen(http.Request(url,headers={'User-Agent':'Mozilla/5.0'}),timeout=22))
                if not x['chart']['result']:raise ValueError(name)
                break
            except Exception:
                if host=='query2':raise
    r=x['chart']['result'][0];q=r['indicators']['quote'][0]
    c=r['indicators']['adjclose'][0]['adjclose'] if name in ['SPY','QQQ'] else q['close']
    z={}
    for t,o,raw,v in zip(r['timestamp'],q['open'],q['close'],c):
        d=datetime.fromtimestamp(t,timezone.utc).date()
        if d<today and raw and v and o:z[d]=(o*v/raw,v,raw)
    assert today-max(z)<=5*day
    return z
S,N,D,Q,P,B=map(get,['GSPC','IXIC','DX-Y.NYB','QQQ','SPY','BTC-USD'])
dates=sorted(Q)
assert max(Q)==max(S)==max(N)==max(P) and max(B)==today-day
assert all(d in S and d in N and d in P for d in Q)
assert all(d in Q for d in S if d.year>=2000)
assert len(B)==(today-min(B)).days
weeks=[];us=sorted(D)
for _,g in itertools.groupby(sorted(S),lambda d:d.isocalendar()[:2]):
    d=list(g)[-1];fri=d+(4-d.weekday())*day
    if fri>=today:continue
    u=us[bisect.bisect_right(us,d)-1]
    assert d-u<=day*4
    weeks.append((d,[S[d][1],N[d][1],D[u][1]],fri,u))
assert weeks[0][0].year==1998 and today-weeks[-1][2]<=7*day
assert all(b[2]-a[2]==day*7 for a,b in zip(weeks,weeks[1:]))
def mean(i,k,l):
    return st.mean(w[1][k] for w in weeks[i-l+1:i+1])
def rules(i):
    s,n,u=weeks[i][1]
    a,b,c=[mean(i,j,60) for j in range(3)]
    key=4*(s>a)+2*(n>b)+(u<c)
    return [key,key==7,key>=6,s>mean(i,0,40) and n>mean(i,1,40) and u<mean(i,2,20),key>=6 and u<weeks[i-26][1][2],True]
flags={w[0]:rules(i) for i,w in enumerate(weeks) if i>=59}
def stats(ls):
    z=[r for d,r in ls]
    if not z:return None
    return dict(n=len(z),wins=sum(v>0 for v in z),avg=round(100*st.mean(z),3),pf=round(sum(v for v in z if v>0)/-sum(v for v in z if v<0),2) if min(z)<0 else None)
def split(ls):
    return [stats(ls),stats([(d,r) for d,r in ls if d.year<2016]),stats([(d,r) for d,r in ls if d.year>=2016])]
# Overlapping weekly observations. Same forward window for all eight states.
def forward(asset):
    btc=asset is B
    cost=.001 if btc else .0005
    rows=[[] for _ in range(9)]
    for d,_,fri,_ in weeks:
        if d.year<(2016 if btc else 2000):continue
        if btc:start=fri+day;end=start+27*day
        else:
            k=bisect.bisect_right(dates,d)
            if k+19>=len(dates):continue
            start=dates[k];end=dates[k+19]
        if end>max(asset):continue
        ret=asset[end][1]/asset[start][0]*(1-cost)/(1+cost)-1
        for m in (flags[d][0],8):rows[m].append((d,ret))
    return [split(r) for r in rows]
fwd=[forward(a) for a in [Q,P,B]]
C=[Q[d][1] for d in dates]
def trade(asset,rule):
    days=sorted(asset);p=[asset[d][1] for d in days];pos=None;pending=None;f=None
    log=[];nav=high=1;dd=0;recent=[]
    for i,d in enumerate(days):
        if d in flags:f=flags[d]
        if d.year<2000:continue
        if pending=='buy':
            pos=(i,asset[d][0])
        elif pending:
            r=asset[d][0]/pos[1]*.9995/1.0005-1
            log.append((days[pos[0]],r));nav*=1+r
            recent.append([str(days[pos[0]]),str(d),round(100*r,2),pending]);pos=None
        value=nav*p[i]/pos[1]/1.0005 if pos else nav
        high=max(high,value);dd=min(dd,value/high-1)
        pending=None
        if pos:
            if p[i]<=pos[1]*.96:pending='止损'
            elif p[i]>st.mean(p[i-4:i+1]):pending='反弹'
            elif i-pos[0]>=9:pending='到期'
        elif f[rule] and p[i]/p[i-3]<=.98:pending='buy'
    return dict(stats=split(log),dd=round(dd*100,2),recent=recent[-5:][::-1],status=('次日开盘入场' if pending=='buy' else '次日开盘退出' if pending else '持仓中' if pos else '等待入场'),annual=round(100*(value**(365.2425/(days[-1]-date(2000,1,2)).days)-1),2))
tests=[trade(Q,j) for j in range(1,6)]
for x in tests:print(x['stats'],x['dd'],x['annual'])
for x in fwd:print(x[7],x[6][0],x[8][0])
# Weekly signal only, no dip requirement, exit at 20th close. No overlapping trades.
def cycle(a):
    log=[];free=0;nav=peak=1;dd=0
    for d,_,_,_ in weeks:
        if d.year<2000 or not flags[d][1]:continue
        i=bisect.bisect_right(dates,d)
        if i<free or i+19>=len(dates):continue
        free=i+20
        for j in range(i,free):
            ret=a[dates[j]][1]/a[dates[i]][0]*(.9995 if j==i+19 else 1)/1.0005-1
            val=nav*(1+ret);peak=max(peak,val);dd=min(dd,val/peak-1)
        log.append((dates[i],ret));nav=val
    return dict(stats=split(log),dd=round(dd*100,2))
d,confirmed,fri,usd=weeks[-1]
means=[mean(len(weeks)-1,j,60) for j in range(3)]
out=dict(asof=str(max(Q)),week=str(d),friday=str(fri),usd=str(usd),confirmed=confirmed,ma=means,latest=[a[max(a)][1] for a in (S,N,D)],usdDate=str(max(D)),next=[st.mean(w[1][j] for w in weeks[-59:]) for j in range(3)],state=flags[d][0],tests=tests,fwd=fwd,cycles=[cycle(a) for a in (Q,P)],assets=[])
for a in (Q,P):
    out['assets'].append(dict(price=a[dates[-1]][2],ref=a[dates[-4]][1]*a[dates[-1]][2]/a[dates[-1]][1],dip=100*(a[dates[-1]][1]/a[dates[-4]][1]-1),trade=trade(a,1)))
out["history"]=[[round(x,4) for x in w[1]] for w in weeks[-26:]]
with open('risk.json.tmp','w') as f:json.dump(out,f,ensure_ascii=False,separators=(',',':'))
os.replace('risk.json.tmp','risk.json')
