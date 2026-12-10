"""One-time: build data/picks.json and data/ladder.json from the seed .psv files."""
import csv, json, datetime
def load(p):
    with open(p) as f: return list(csv.DictReader(f, delimiter='|'))
picks = []
for x in load('seed/picks.psv'):
    x['odds'] = int(x['odds']); x['units'] = float(x['units']); x['date'] = x['id'][:10]
    if not x['final']: x.pop('final')
    picks.append(x)
rungs = []
for x in load('seed/ladder.psv'):
    for k in ('ladderNo', 'rung', 'odds'): x[k] = int(x[k])
    for k in ('stake', 'toPay'): x[k] = float(x[k])
    if not x['final']: x.pop('final')
    rungs.append(x)
now = datetime.datetime.now(datetime.timezone.utc).isoformat(timespec='seconds')
json.dump({'updated': now, 'picks': picks}, open('data/picks.json', 'w'), indent=0, ensure_ascii=False)
json.dump({'updated': now, 'cashed': [], 'rungs': rungs}, open('data/ladder.json', 'w'), indent=0, ensure_ascii=False)
print(len(picks), 'picks,', len(rungs), 'rungs')
