"""Small retrieval benchmark using synthetic data only. Run from server with python -m orbit.evaluate."""
from .memory import embed
from .retrieval import retrieve

corpus = [
    ("Release", "Priya will publish the Android build on Friday."),
    ("Architecture", "We chose DynamoDB for room metadata because TTL removes stale records."),
    ("Media", "The team chose a TURN relay to help callers behind restrictive firewalls."),
    ("Design", "Sam will redesign the toolbar in indigo."),
    ("Operations", "We reduced compute expenses by moving the server to an ARM instance."),
]
queries = [
    ("Who owns the Android release?", 0),
    ("Why did we pick DynamoDB?", 1),
    ("How do we handle restrictive firewalls?", 2),
    ("Which color did Sam choose?", 3),
    ("How did we cut hosting costs?", 4),
]
rows = [dict(title=t,text=s,vector=embed(s)) for t,s in corpus]
ranks = []
for query, i in queries:
    hits = retrieve(rows,query,embed(query))
    rank = next((pos for pos,hit in enumerate(hits,1) if hit["title"]==corpus[i][0]),0)
    ranks.append(rank)
print(dict(ranks=ranks, top1=ranks.count(1)/len(ranks),
           recall3=sum(0<r<=3 for r in ranks)/len(ranks)))
