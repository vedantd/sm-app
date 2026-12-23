"""Summarize the frozen policy experiment; generate an unlabeled human review queue."""
import argparse
from collections import Counter, defaultdict
import csv
import json
from pathlib import Path
import statistics

def median(rows,key):
    return round(statistics.median(x[key] for x in rows),4) if rows else None

def summarize(scans, policy):
    rows=[x for x in policy if "error" not in x]
    result={"games":len(scans),"scan_errors":sum("error" in x for x in scans),"scored_positions":len(rows),
            "policy_errors":len(policy)-len(rows),"density":{},"groups":{}}
    byid={s["id"]:s for s in scans}
    for band in ("all","800-1200","1400-1800"):
        games=[g for g in scans if band=="all" or g["band"]==band]
        selected=[x for x in games if x.get("selected")]
        result["density"][band]={"games":len(games),"selected":len(selected),"tags":dict(Counter(x["selected"][0]["tag"] for x in selected))}
        for group in ("selected","confirmed_alternative","near_miss","ordinary_control"):
            subset=[x for x in rows if x["group"]==group and (band=="all" or x["band"]==band)]
            if not subset:continue
            result["groups"][band+"/"+group]={"n":len(subset),**{k:median(subset,k) for k in
              ("sf_best_p","near_best_lower","near_best_upper","bad_lower","covered","bonus")},
              "actual_move_top1":round(sum(x["maia_best"]==x["played"] for x in subset)/len(subset),4),
              "best_p_ge_80":sum(x["sf_best_p"]>=.8 for x in subset)}
    rep=defaultdict(list)
    for x in rows:
        if x["group"] in ("selected","confirmed_alternative"):rep[x["id"]].append(x)
    result["rerank"]={"multi_candidate_games":sum(len(g)>1 for g in rep.values()),"changed":sum(
        max(g,key=lambda x:(x["impact"],-x["index"]))["index"]!=max(g,key=lambda x:(x["impact"]+x["bonus"],-x["index"]))["index"] for g in rep.values())}
    result["latency"]={"maia_median_ms":median(rows,"maia_ms"),"maia_p95_ms":round(sorted(x["maia_ms"] for x in rows)[int(.95*len(rows))],3),
                        "coverage_ge_80":sum(x["covered"]>=.8 for x in rows),"offline_engine_median_ms":median(rows,"engine_ms")}
    # This is an audit queue/sensitivity analysis, not a production gate.
    result["sensitivity"]={}
    for threshold in (.8,.85,.9,.95):
        flagged=[x for x in rows if x["group"]=="selected" and x["sf_best_p"]>=threshold and x["bad_upper"]<=.2
                 and x["played"]==x["sf_best"] and byid[x["id"]]["selected"][0]["tag"] in ("foundMate","onlyMove","sacrifice")]
        result["sensitivity"][str(threshold)]={"flagged":len(flagged),"bands":dict(Counter(x["band"] for x in flagged)),
                                              "tags":dict(Counter(byid[x["id"]]["selected"][0]["tag"] for x in flagged))}
    return result

if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--scans",type=Path,required=True);p.add_argument("--policy",type=Path,required=True)
    p.add_argument("--out",type=Path,required=True);p.add_argument("--review",type=Path)
    a=p.parse_args()
    scans=[json.loads(l) for l in a.scans.read_text().splitlines()]
    policy=[json.loads(l) for l in a.policy.read_text().splitlines()]
    summary=summarize(scans,policy)
    a.out.write_text(json.dumps(summary,indent=2)+"\n")
    if a.review:
        # Shuffle and omit model scores and group labels for blind human review.
        # Join labels back by id/index after labeling; no ground truth fabricated.
        import random
        rows=[x for x in policy if "error" not in x]
        random.Random(20261222).shuffle(rows)
        with a.review.open("w",newline="") as f:
            w=csv.writer(f,lineterminator="\n");w.writerow(["id","ply_index","band","speed","fen","played_uci","engine_best_uci","shareable_or_filler","notes"])
            for x in rows:w.writerow([x["id"],x["index"],x["band"],x["speed"],x["fen"],x["played"],x["sf_best"],"",""])
    print(json.dumps(summary,indent=2))
