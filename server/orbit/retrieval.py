"""Per-workspace exact vector search plus BM25 and phrase reranking."""
from collections import Counter
from math import log
import re

STOP = set("the a of to it this that we who how when did our is on was what why are and for in from do were which about have".split())


def words(text):
    return [w for w in re.findall(r"[\w+#-]+", text.casefold()) if w not in STOP]


def chunks(pages):
    for ref, text in pages:
        block = ""
        for unit in re.split(r"\n+|(?<=[.!?])\s+", text):
            for pos in range(0, len(unit), 900):
                piece = unit[pos:pos+900].strip()
                if not piece:
                    continue
                if block and (len(block)+len(piece)>900 or
                              (len(block)>400 and not set(words(block)) & set(words(piece)))):
                    yield ref, block
                    block = ""
                block = (block+"\n"+piece).strip()
        if block:
            yield ref, block


def retrieve(rows, query, vector):
    if not rows:
        return []
    terms = set(words(query))
    counts = [Counter(words(r["title"]+" "+r["text"])) for r in rows]
    avg = max(1, sum(sum(c.values()) for c in counts)/len(rows))
    df = Counter(w for c in counts for w in c if w in terms)
    semantic, lexical = [], []
    for row,c in zip(rows,counts):
        norm = 1.2*(.25+.75*sum(c.values())/avg)
        lexical.append(sum(log(1+(len(rows)-df[w]+.5)/(df[w]+.5))*2.2*c[w]/(c[w]+norm)
                           for w in terms if c[w]))
        semantic.append(sum(a*b for a,b in zip(row["vector"], vector)))
    pool = set()
    scores = Counter()
    for metric in [lexical,semantic]:
        for rank,i in enumerate(sorted(range(len(rows)),key=metric.__getitem__,reverse=True)[:18]):
            if metric[i] > 0:
                pool.add(i)
                scores[i] += 1/(10+rank)
    def rerank(i):
        coverage = len(terms & counts[i].keys())/max(1,len(terms))
        phrase = query.casefold() in rows[i]["text"].casefold()
        return scores[i]+.32*semantic[i]+.16*coverage+.12*phrase
    return [{k:v for k,v in rows[i].items() if k!="vector"}
            for i in sorted(pool,key=rerank,reverse=True)
            if lexical[i] or semantic[i]>=.32][:5]
