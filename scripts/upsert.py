"""Merge new or changed picks / ladder rungs into the site's data files.

Usage:
  python3 scripts/upsert.py picks  updates.json
  python3 scripts/upsert.py ladder updates.json
  python3 scripts/upsert.py cashed '{"ladderNo": 19, "amount": 435.32, "date": "2026-12-10"}'

updates.json is a JSON array of objects keyed by "id". An object with an id that
already exists replaces the fields it gives; a new id is added. Nothing is ever deleted.
"""
import json, sys, datetime, re

PICK_FIELDS = {"id", "sport", "market", "selection", "event", "odds", "book", "units",
               "tier", "result", "final", "date", "inRecord", "start"}
RUNG_FIELDS = {"id", "ladderNo", "rung", "date", "sport", "selection", "event", "odds",
               "book", "stake", "toPay", "result", "final", "start"}
RESULTS = {"win", "loss", "push", "pending", "void"}
SECRET = re.compile(r"discord(app)?\.com/api/webhooks|api_key|Bearer ", re.I)


def now():
    return datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds")


def check(item, fields):
    extra = set(item) - fields
    if extra:
        sys.exit(f"Unknown fields {sorted(extra)} in {item.get('id')}")
    if "result" in item and item["result"] not in RESULTS:
        sys.exit(f"Bad result {item['result']!r} in {item['id']}")
    if SECRET.search(json.dumps(item)):
        sys.exit(f"Refusing to publish something that looks like a secret in {item['id']}")


def merge(path, key, updates, fields):
    doc = json.load(open(path))
    rows = {r["id"]: r for r in doc[key]}
    added = changed = 0
    for u in updates:
        if "id" not in u:
            sys.exit("Every update needs an id")
        check(u, fields)
        if key == "picks" and "date" not in u and u["id"] not in rows:
            u["date"] = u["id"][:10]
        if u["id"] in rows:
            rows[u["id"]].update(u); changed += 1
        else:
            rows[u["id"]] = u; added += 1
    doc[key] = sorted(rows.values(), key=lambda r: (r.get("date", ""), r["id"]))
    doc["updated"] = now()
    json.dump(doc, open(path, "w"), indent=0, ensure_ascii=False)
    print(f"{path}: {added} added, {changed} updated, {len(doc[key])} total")


if __name__ == "__main__":
    kind, arg = sys.argv[1], sys.argv[2]
    if kind == "picks":
        merge("data/picks.json", "picks", json.load(open(arg)), PICK_FIELDS)
    elif kind == "ladder":
        merge("data/ladder.json", "rungs", json.load(open(arg)), RUNG_FIELDS)
    elif kind == "cashed":
        c = json.loads(arg)
        doc = json.load(open("data/ladder.json"))
        doc["cashed"] = [x for x in doc["cashed"] if x["ladderNo"] != c["ladderNo"]] + [c]
        doc["updated"] = now()
        json.dump(doc, open("data/ladder.json", "w"), indent=0, ensure_ascii=False)
        print("cash-out recorded for ladder", c["ladderNo"])
    else:
        sys.exit("kind must be picks, ladder or cashed")
