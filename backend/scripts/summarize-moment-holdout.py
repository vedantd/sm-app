"""Compare frozen baseline, shadow tactical-cap trial and curated target results."""
import argparse
from collections import Counter
import json
from pathlib import Path


def load(path):
    return [json.loads(line) for line in Path(path).read_text().splitlines() if line.strip()]


def compare(baseline, trial):
    b={r["id"]:r for r in baseline}; t={r["id"]:r for r in trial}
    if set(b)!=set(t):raise ValueError("trial requires identical game IDs")
    if any("error" in row for row in baseline+trial):raise ValueError("scan errors must be handled explicitly")
    out={}
    for band in ("all","800-1200","1400-1800"):
        ids=[k for k,r in b.items() if band=="all" or r["band"]==band]
        if not ids:continue
        added=[k for k in ids if not b[k]["selected"] and t[k]["selected"]]
        removed=[k for k in ids if b[k]["selected"] and not t[k]["selected"]]
        changed=[k for k in ids if b[k]["selected"] and t[k]["selected"] and
            b[k]["selected"][0]["index"]!=t[k]["selected"][0]["index"]]
        out[band]={"games":len(ids),"baseline_selected":sum(bool(b[k]["selected"]) for k in ids),
            "trial_selected":sum(bool(t[k]["selected"]) for k in ids),
            "added":added,"removed":removed,"changed":changed,
            "added_tags":dict(Counter(t[k]["selected"][0]["tag"] for k in added))}
    curated=[k for k,r in b.items() if r.get("target_index") is not None]
    if curated:
        def exact(rows,k):return any(m["index"]==rows[k]["target_index"] for m in rows[k]["selected"])
        out["curated"]={"n":len(curated),"baseline_exact":sum(exact(b,k) for k in curated),
            "trial_exact":sum(exact(t,k) for k in curated),
            "new_exact":[k for k in curated if exact(t,k) and not exact(b,k)],
            "lost_exact":[k for k in curated if exact(b,k) and not exact(t,k)]}
    return out


def tag_drift(trace):
    rows=[(r,c) for r in trace for c in r["confirm_trace"]]
    mismatches=[]
    for r,c in rows:
        quick,deep=c["quick"],c["deep"]
        if quick and deep and quick["tag"]!=deep["tag"]:
            mismatches.append({"id":r["id"],"elo":r["elo"],"index":c["index"],
                "quick_tag":quick["tag"],"deep_tag":deep["tag"],"same_solution":quick["bestSan"]==deep["bestSan"],
                "bestSan":deep["bestSan"],"kind":deep["_kind"],"baseline_selected":bool(r["selected"])})
    return {"confirmed_attempts":len(rows),"deep_null":sum(c["deep"] is None for _,c in rows),"mismatches":mismatches}


if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--baseline",required=True);p.add_argument("--trial",required=True)
    p.add_argument("--trace");p.add_argument("--out",type=Path,required=True)
    a=p.parse_args()
    summary=compare(load(a.baseline),load(a.trial))
    if a.trace:summary["tag_drift"]=tag_drift(load(a.trace))
    a.out.write_text(json.dumps(summary,indent=2)+"\n")
    print(json.dumps(summary,indent=2))
