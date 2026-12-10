# bettersportsbetter.com

Static site for Better Sports Better: home page, public pick tracker, and the $100 Ladder.
It has no server and no database. The pages read two data files, which the daily picks tasks update after every run.

- `index.html`, `record.html`, `ladder.html`: the pages
- `assets/style.css`, `assets/app.js`: look and logic (records, ROI, chart, ladder stats are all computed in the browser)
- `data/picks.json`: every pick (public fields only; no webhooks, keys or reasons)
- `data/ladder.json`: every ladder rung, plus any manual cash-outs
- `scripts/upsert.py`: merges new or graded picks/rungs into the data files; refuses anything that looks like a secret
- `CNAME`: the custom domain for GitHub Pages

## Daily update (what the scheduled tasks do)

```
python3 scripts/upsert.py picks  /tmp/picks-update.json
python3 scripts/upsert.py ladder /tmp/ladder-update.json
git add data && git commit -m "Picks update YYYY-MM-DD HH:MM ET" && git push
```

Each update file is a JSON array of objects keyed by `id` (the same id as the Pick Ledger). Only today's new picks and anything graded since the last run need to be sent.

Pending Pro and VIP picks show as locked rows until they're graded, so the free site never gives away the paid card.
