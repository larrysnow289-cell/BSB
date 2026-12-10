"""Pull site updates from the private Discord #site-feed channel and merge them into data/.

Each scheduled picks run posts one message to #site-feed (via webhook) with a JSON attachment
named bsb-update-*.json:
  {"createdAt": "<ISO time>", "picks": [ {...}, ... ], "rungs": [ {...}, ... ], "cashed": [ ... ]}

Updates are merged by id, oldest message first, so applying the same message twice changes nothing.
Needs DISCORD_BOT_TOKEN and DISCORD_FEED_CHANNEL in the environment (GitHub repository secrets).
"""
import json, os, re, sys, datetime, urllib.request, urllib.error

API = "https://discord.com/api/v10"
PICK_FIELDS = {"id", "sport", "market", "selection", "event", "odds", "book", "units",
               "tier", "result", "final", "date", "inRecord", "start"}
RUNG_FIELDS = {"id", "ladderNo", "rung", "date", "sport", "selection", "event", "odds",
               "book", "stake", "toPay", "result", "final", "start"}
RESULTS = {"win", "loss", "push", "pending", "void"}
SECRET = re.compile(r"discord(app)?\.com/api/webhooks|api_key|Bearer |Bot [A-Za-z0-9]", re.I)


def get(url, auth=True):
    req = urllib.request.Request(url, headers={"User-Agent": "bsb-site-sync (github actions, 1.0)"})
    if auth:
        tok = os.environ["DISCORD_BOT_TOKEN"].strip()
        if tok.lower().startswith("bot "):
            tok = tok[4:].strip()
        req.add_header("Authorization", "Bot " + tok)
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return r.read()
    except urllib.error.HTTPError as e:
        hint = {401: "the DISCORD_BOT_TOKEN secret is wrong or was reset; paste the current token",
                403: "the bot can't see #site-feed; allow View Channel + Read Message History",
                404: "the DISCORD_FEED_CHANNEL secret isn't the #site-feed channel id"}.get(e.code, "")
        body = e.read()[:200].decode("utf-8", "replace")
        raise RuntimeError(f"Discord returned HTTP {e.code} for {url.split('?')[0].split('/')[2]}{url.split('?')[0].split('discord.com')[-1] if 'discord.com' in url else ''}: {hint} {body}")


def clean(item, fields):
    """Keep only known public fields; drop anything malformed or secret-looking."""
    if not isinstance(item, dict) or not isinstance(item.get("id"), str):
        return None
    out = {k: v for k, v in item.items() if k in fields}
    if "result" in out and out["result"] not in RESULTS:
        return None
    if SECRET.search(json.dumps(out)):
        return None
    return out


def merge(rows, updates):
    idx = {r["id"]: r for r in rows}
    changed = 0
    for u in updates:
        cur = idx.get(u["id"])
        if cur is None:
            if "date" not in u and re.match(r"\d{4}-\d{2}-\d{2}", u["id"]):
                u["date"] = u["id"][:10]
            idx[u["id"]] = u; changed += 1
        elif any(cur.get(k) != v for k, v in u.items()):
            cur.update(u); changed += 1
    return sorted(idx.values(), key=lambda r: (r.get("date", ""), r["id"])), changed


def main():
    channel = os.environ["DISCORD_FEED_CHANNEL"].strip()
    msgs = json.loads(get(f"{API}/channels/{channel}/messages?limit=100"))
    feeds = []
    for m in msgs:
        for a in m.get("attachments", []):
            if re.fullmatch(r"bsb-update[\w.-]*\.json", a.get("filename", "")):
                try:
                    doc = json.loads(get(a["url"], auth=False))
                    feeds.append((doc.get("createdAt") or m["timestamp"], m["id"], doc))
                except Exception as e:  # a bad file never blocks the others
                    print("skip", a.get("filename"), e)
    feeds.sort(key=lambda f: (f[0], int(f[1])))
    print(f"{len(feeds)} update files in the last {len(msgs)} messages")

    picks = json.load(open("data/picks.json"))
    ladder = json.load(open("data/ladder.json"))
    pc = lc = 0
    for _, _, doc in feeds:
        p = [x for x in (clean(i, PICK_FIELDS) for i in doc.get("picks", [])) if x]
        r = [x for x in (clean(i, RUNG_FIELDS) for i in doc.get("rungs", [])) if x]
        picks["picks"], n = merge(picks["picks"], p); pc += n
        ladder["rungs"], n = merge(ladder["rungs"], r); lc += n
        for c in doc.get("cashed", []):
            if isinstance(c, dict) and isinstance(c.get("ladderNo"), int) and isinstance(c.get("amount"), (int, float)):
                keep = [x for x in ladder.get("cashed", []) if x["ladderNo"] != c["ladderNo"]]
                if keep + [c] != ladder.get("cashed", []):
                    ladder["cashed"] = keep + [c]; lc += 1
    now = datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds")
    if pc:
        picks["updated"] = now
        json.dump(picks, open("data/picks.json", "w"), indent=0, ensure_ascii=False)
    if lc:
        ladder["updated"] = now
        json.dump(ladder, open("data/ladder.json", "w"), indent=0, ensure_ascii=False)
    print(f"picks changed: {pc}, ladder changed: {lc}")
    if not msgs:
        print("note: #site-feed returned no messages")


def status(ok, message):
    """Record the last outcome in data/sync-status.json (only rewritten when it changes)."""
    path = "data/sync-status.json"
    new = {"ok": ok, "message": message[:400]}
    try:
        old = json.load(open(path))
        if old.get("ok") == ok and old.get("message") == new["message"]:
            return
    except Exception:
        pass
    new["since"] = datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds")
    json.dump(new, open(path, "w"), indent=1)


if __name__ == "__main__":
    tok, ch = os.environ.get("DISCORD_BOT_TOKEN", ""), os.environ.get("DISCORD_FEED_CHANNEL", "")
    if not tok.strip() or not ch.strip():
        msg = "Missing secret(s): " + ", ".join(n for n, v in (("DISCORD_BOT_TOKEN", tok), ("DISCORD_FEED_CHANNEL", ch)) if not v.strip())
        print(msg); status(False, msg); sys.exit(0)
    try:
        main()
        status(True, "working")
    except Exception as e:  # report, don't crash, so the status file gets committed
        msg = f"{type(e).__name__}: {e}"
        print("::error::" + msg); status(False, msg)
