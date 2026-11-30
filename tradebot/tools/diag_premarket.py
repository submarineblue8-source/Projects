"""Prueba desde GitHub las fuentes de la pestaña «Antes de la apertura»."""
import datetime as dt, json, sys
sys.path.insert(0, ".")
from bot.sources import S
H = {"user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36",
     "accept": "application/json, text/plain, */*", "origin": "https://www.nasdaq.com", "referer": "https://www.nasdaq.com/"}
def show(name, url, params=None, headers=None, n=700):
    try:
        r = S().get(url, params=params, headers=headers or H, timeout=25)
        print(f"\n### {name}: {r.status_code}\n{r.text[:n]}", flush=True)
    except Exception as e:
        print(f"\n### {name}: ERROR {e}", flush=True)
d = dt.date.today()
show("nasdaq economic", "https://api.nasdaq.com/api/calendar/economicevents", {"date": d.isoformat()}, n=1500)
show("nasdaq economic +1", "https://api.nasdaq.com/api/calendar/economicevents", {"date": (d + dt.timedelta(days=1)).isoformat()}, n=900)
show("nasdaq earnings", "https://api.nasdaq.com/api/calendar/earnings", {"date": (d + dt.timedelta(days=1)).isoformat()}, n=1200)
show("nasdaq options NVDA", "https://api.nasdaq.com/api/quote/NVDA/option-chain", {"assetclass": "stocks", "limit": 20, "fromdate": d.isoformat(), "todate": (d + dt.timedelta(days=10)).isoformat(), "excode": "oprac", "callput": "callput", "money": "at", "type": "all"}, n=2500)
show("nasdaq news NVDA", "https://api.nasdaq.com/api/news/topic/articlebysymbol", {"q": "NVDA|stocks", "offset": 0, "limit": 3, "fallback": "true"}, n=900)
show("nasdaq SPY etf hist", "https://api.nasdaq.com/api/quote/SPY/historical", {"assetclass": "etf", "fromdate": (d - dt.timedelta(days=7)).isoformat(), "todate": d.isoformat(), "limit": 10}, n=700)
show("nasdaq SPY info", "https://api.nasdaq.com/api/quote/SPY/info", {"assetclass": "etf"}, n=1200)
show("deribit dvol", "https://www.deribit.com/api/v2/public/get_volatility_index_data", {"currency": "BTC", "resolution": "3600", "start_timestamp": int((dt.datetime.now().timestamp() - 7200) * 1000), "end_timestamp": int(dt.datetime.now().timestamp() * 1000)}, headers={"user-agent": "radar"}, n=500)
show("yahoo ES 1h", "https://query1.finance.yahoo.com/v8/finance/chart/ES=F", {"interval": "60m", "range": "2d"}, headers={"user-agent": H["user-agent"]}, n=400)
show("bls ics", "https://www.bls.gov/schedule/news_release/bls.ics", headers={"user-agent": "radar-bot contacto@example.com"}, n=600)
