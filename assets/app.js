/* Better Sports Better — reads data/picks.json and data/ladder.json and fills each page. */
const NEW_RULES = "2026-12-10";          // picks on/after this date count toward the "new rules" record
const PAGE_SIZE = 50;

const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const odds = o => (o > 0 ? "+" + o : "−" + Math.abs(o));
const units = u => (u > 0 ? "+" : u < 0 ? "−" : "") + Math.abs(u).toFixed(2) + "u";
const money = m => "$" + m.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const md = d => d.slice(5, 7) + "/" + d.slice(8, 10);
const longDate = d => new Date(d + "T12:00:00").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
const cls = v => (v > 0 ? "w" : v < 0 ? "l" : "");
const RES = { win: ["W", "w"], loss: ["L", "l"], push: ["P", "pend"], void: ["V", "pend"], pending: ["—", "pend"] };

const graded = p => p.result === "win" || p.result === "loss" || p.result === "push";
const inRecord = p => p.inRecord !== false;
const locked = p => p.result === "pending" && p.tier !== "free";
function profit(p) {
  if (p.result === "win") return p.units * (p.odds > 0 ? p.odds / 100 : 100 / -p.odds);
  if (p.result === "loss") return -p.units;
  return 0;
}
function summary(list) {
  const g = list.filter(graded);
  const w = g.filter(p => p.result === "win").length, l = g.filter(p => p.result === "loss").length, pu = g.filter(p => p.result === "push").length;
  const u = g.reduce((a, p) => a + profit(p), 0);
  const risk = g.filter(p => p.result !== "push").reduce((a, p) => a + p.units, 0);
  return { w, l, p: pu, n: g.length, units: u, roi: risk ? (u / risk) * 100 : 0, rec: `${w}-${l}${pu ? "-" + pu : ""}` };
}
const byNewest = (a, b) => (b.date + b.id).localeCompare(a.date + a.id);

async function load(name) {
  const r = await fetch(`data/${name}.json?ts=${Date.now() / 6e4 | 0}`);   // refresh at most once a minute
  if (!r.ok) throw new Error(name);
  return r.json();
}

function stampUpdated(iso) {
  document.querySelectorAll("[data-updated]").forEach(el => {
    el.textContent = "Updated " + new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" }) + " ET";
  });
}

function tile(k, v, s = "", extra = "") {
  return `<div class="tile ${extra}"><div class="k">${k}</div><div class="v num">${v}</div>${s ? `<div class="s">${s}</div>` : ""}</div>`;
}

function row(p) {
  if (locked(p)) {
    return `<div class="row"><span class="d">${md(p.date)}</span><span class="p">🔒 ${esc(p.tier === "vip" ? "VIP" : "Pro")} pick · ${esc(p.sport)}<small>Shown here once it's graded</small></span><span></span><b class="pend">—</b></div>`;
  }
  const [t, c] = RES[p.result] || RES.pending;
  const tag = p.market === "parlay" ? " 🎰" : "";
  return `<div class="row"><span class="d">${md(p.date)}</span><span class="p">${esc(p.selection)}${tag}<small>${esc(p.final || p.event)}${p.result === "pending" && p.start ? " · " + startLabel(p) : ""}</small></span><span>${odds(p.odds)}</span><b class="${c}">${t}</b></div>`;
}

function ticket(p) {
  const pending = p.result === "pending";
  const [t, c] = RES[p.result] || RES.pending;
  return `<article class="ticket" aria-label="Free pick">
    <header><span class="tag">${pending ? "Today's free pick" : "Latest free pick"}</span><span class="eyebrow num">${longDate(p.date)}</span></header>
    <div class="body">
      <div class="sel">${esc(p.selection)}</div>
      <div class="event">${esc(p.event)}</div>
      <dl>
        <div><dt>Best price</dt><dd class="num">${odds(p.odds)}</dd></div>
        <div><dt>Book</dt><dd style="font-size:16px">${esc(p.book)}</dd></div>
        <div><dt>${pending ? "Stake" : "Result"}</dt><dd class="num ${pending ? "" : c}">${pending ? (p.stakeLabel || p.units + "u") : t + " " + units(profit(p))}</dd></div>
      </dl>
    </div>
    <footer><span>${pending ? (p.start ? startLabel(p) : "Graded next morning") : esc(p.final || "")}</span><span class="num">#${esc(p.id)}</span></footer>
  </article>`;
}


/* ---------- timers: next pick drop + game start countdowns ---------- */
const DROPS = [["08:58", "Morning card"], ["13:47", "Afternoon drop"], ["18:17", "Night drop"]];
function etOffsetMin(d) {                    // e.g. -300 in winter, -240 in summer
  const p = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", timeZoneName: "shortOffset" }).formatToParts(d);
  const m = (p.find(x => x.type === "timeZoneName") || {}).value?.match(/GMT([+-]\d+)(?::(\d+))?/);
  return m ? (+m[1]) * 60 + Math.sign(+m[1] || -1) * (+(m[2] || 0)) : -300;
}
function etDate(d) {                          // YYYY-MM-DD in New York
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(d);
}
function atET(ymd, hhmm) {
  const guess = new Date(`${ymd}T${hhmm}:00Z`);
  return new Date(guess.getTime() - etOffsetMin(guess) * 60000);
}
function nextDrop(now = new Date()) {
  for (let k = 0; k < 3; k++) {
    const ymd = etDate(new Date(now.getTime() + k * 864e5));
    for (const [t, name] of DROPS) { const at = atET(ymd, t); if (at > now) return { at, name, t }; }
  }
}
function clock(ms) {
  const s = Math.max(0, Math.floor(ms / 1000)), d = Math.floor(s / 86400), h = Math.floor(s / 3600) % 24, m = Math.floor(s / 60) % 60, x = s % 60;
  const pad = n => String(n).padStart(2, "0");
  return (d ? d + "d " : "") + (d || h ? h + ":" + pad(m) : m) + ":" + pad(x);
}
const ampm = t => { const [h, m] = t.split(":").map(Number); return `${(h % 12) || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"} ET`; };
function startLabel(p) {
  if (!p.start || p.result !== "pending") return "";
  return `<span data-start="${esc(p.start)}"></span>`;
}
function tick() {
  const now = new Date();
  document.querySelectorAll("[data-nextdrop]").forEach(el => {
    const n = nextDrop(now);
    el.innerHTML = `<span class="pulse" aria-hidden="true"></span><span class="lbl">Next picks drop</span><b>${n.name}</b><span class="muted">${ampm(n.t)}</span><span class="num cd">${clock(n.at - now)}</span>`;
  });
  document.querySelectorAll("[data-start]").forEach(el => {
    const t = new Date(el.dataset.start);
    if (isNaN(t)) { el.textContent = ""; return; }
    const ms = t - now;
    el.textContent = ms > 0 ? `Starts in ${clock(ms)}` : ms > -4 * 3600e3 ? "In progress" : "Awaiting grade";
    el.className = ms > 0 ? "num" : "num live";
  });
}

/* ---------- ladder ---------- */
function ladders(doc) {
  const cashed = new Map((doc.cashed || []).map(c => [c.ladderNo, c]));
  const groups = new Map();
  doc.rungs.forEach(r => (groups.get(r.ladderNo) || groups.set(r.ladderNo, []).get(r.ladderNo)).push(r));
  return [...groups.entries()].sort((a, b) => b[0] - a[0]).map(([no, rs]) => {
    rs.sort((a, b) => a.rung - b.rung);
    const last = rs[rs.length - 1];
    const wins = rs.filter(r => r.result === "win");
    const peak = Math.max(100, ...wins.map(r => r.toPay));
    let status = "active";
    if (cashed.has(no)) status = "cashed";
    else if (last.result === "loss") status = "busted";
    const riding = last.result === "win" ? last.toPay : last.stake;
    const net = status === "busted" ? -100 : status === "cashed" ? cashed.get(no).amount - 100 : 0;
    return { no, rungs: rs, last, wins: wins.length, peak, status, riding, net, start: rs[0].date, end: last.date };
  });
}
function rungDots(l) {
  return `<div class="rungs" aria-label="Rungs">${l.rungs.map(r => `<i class="${r.result}" title="Rung ${r.rung}: ${esc(r.selection)} (${r.result})">${r.rung}</i>`).join("")}</div>`;
}
function ladderStats(ls) {
  const ended = ls.filter(l => l.status !== "active");
  let bustRun = 0;
  for (const l of ls) { if (l.status === "busted") bustRun++; else if (l.status === "cashed") break; else continue; }
  return {
    net: ended.reduce((a, l) => a + l.net, 0),
    busted: ls.filter(l => l.status === "busted").length,
    cashed: ls.filter(l => l.status === "cashed").length,
    longest: Math.max(0, ...ls.map(l => l.wins)),
    best: ls.reduce((a, l) => (l.peak > a.peak ? l : a), ls[ls.length - 1]),
  };
}

/* ---------- chart: cumulative units, one series ---------- */
function unitsChart(el, picks) {
  const days = new Map();
  picks.filter(p => graded(p) && inRecord(p)).sort((a, b) => a.date.localeCompare(b.date)).forEach(p => days.set(p.date, (days.get(p.date) || 0) + profit(p)));
  let run = 0;
  const pts = [...days.entries()].map(([d, u]) => ({ d, day: u, cum: (run += u) }));
  if (pts.length < 2) { el.innerHTML = ""; return; }
  const W = 960, H = 300, L = 48, R = 12, T = 12, B = 28;
  const ys = pts.map(p => p.cum), lo = Math.min(0, ...ys), hi = Math.max(0, ...ys);
  const step = (hi - lo) > 40 ? 10 : 5, y0 = Math.floor(lo / step) * step, y1 = Math.ceil(hi / step) * step;
  const x = i => L + (i / (pts.length - 1)) * (W - L - R);
  const y = v => T + (1 - (v - y0) / (y1 - y0)) * (H - T - B);
  const grid = [], ticks = [];
  for (let v = y0; v <= y1; v += step) {
    grid.push(`<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" class="${v === 0 ? "zero" : ""}"/>`);
    ticks.push(`<text x="${L - 8}" y="${y(v) + 4}" text-anchor="end">${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v)}u</text>`);
  }
  const months = [];
  pts.forEach((p, i) => { if (i === 0 || p.d.slice(5, 7) !== pts[i - 1].d.slice(5, 7)) months.push(`<text x="${x(i)}" y="${H - 6}" text-anchor="${i === 0 ? "start" : "middle"}">${new Date(p.d + "T12:00:00").toLocaleDateString("en-US", { month: "short" })} ${+p.d.slice(8)}</text>`); });
  const path = pts.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.cum).toFixed(1)}`).join("");
  const lastP = pts[pts.length - 1];
  el.innerHTML = `<h3>Running units, every graded pick since Oct 6</h3>
    <p class="cap">One point per day. Includes the bonus parlays posted before Dec 10, when they still counted.</p>
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Running units from ${units(pts[0].cum)} to ${units(lastP.cum)}">
      <g class="grid">${grid.join("")}</g><g class="axis">${ticks.join("")}${months.join("")}</g>
      <path class="series" d="${path}"/>
      <circle class="marker" r="5" cx="${x(pts.length - 1)}" cy="${y(lastP.cum)}"/>
      <line class="cross" y1="${T}" y2="${H - B}" style="display:none"/><circle class="marker hov" r="5" style="display:none"/>
      <rect x="${L}" y="${T}" width="${W - L - R}" height="${H - T - B}" fill="transparent"/>
    </svg><div class="tip"></div>`;
  const svg = $("svg", el), tip = $(".tip", el), cross = $(".cross", el), hov = $(".hov", el);
  const show = evt => {
    const r = svg.getBoundingClientRect(), sx = ((evt.clientX - r.left) / r.width) * W;
    const i = Math.max(0, Math.min(pts.length - 1, Math.round(((sx - L) / (W - L - R)) * (pts.length - 1))));
    const p = pts[i], px = x(i), py = y(p.cum);
    cross.setAttribute("x1", px); cross.setAttribute("x2", px); cross.style.display = "";
    hov.setAttribute("cx", px); hov.setAttribute("cy", py); hov.style.display = "";
    tip.innerHTML = `${longDate(p.d)}<br>Total ${units(p.cum)} · day ${units(p.day)}`;
    tip.style.left = (px / W) * r.width + 18 + "px"; tip.style.top = (py / H) * r.height + 10 + "px"; tip.style.opacity = 1;
  };
  svg.addEventListener("pointermove", show);
  svg.addEventListener("pointerleave", () => { tip.style.opacity = 0; cross.style.display = "none"; hov.style.display = "none"; });
}

/* ---------- pages ---------- */
async function home() {
  const [pd, ld] = await Promise.all([load("picks"), load("ladder")]);
  stampUpdated(pd.updated);
  const picks = pd.picks.slice().sort(byNewest);
  const free = picks.filter(p => p.tier === "free" && inRecord(p));
  const t = free.find(p => p.result === "pending") || free.find(graded);
  if (t) $("#ticket").innerHTML = ticket(t);

  const all = summary(picks.filter(inRecord));
  const nr = summary(picks.filter(p => inRecord(p) && p.date >= NEW_RULES));
  const week = new Date(Date.now() - 7 * 864e5).toISOString().slice(0, 10);
  const wk = summary(picks.filter(p => inRecord(p) && p.date >= week));
  $("#tiles").innerHTML =
    tile("All-time · since Oct 6", all.rec, `<span class="${cls(all.units)}">${units(all.units)}</span> · ROI ${all.roi.toFixed(1)}%`, "lead") +
    tile("New rules · since Dec 10", nr.n ? nr.rec : "0-0", nr.n ? `<span class="${cls(nr.units)}">${units(nr.units)}</span> · ROI ${nr.roi.toFixed(1)}%` : "3%+ edge only, no parlays in the record") +
    tile("Last 7 days", wk.rec, `<span class="${cls(wk.units)}">${units(wk.units)}</span>`) +
    tile("Graded picks", all.n, "Every one is public");

  const recent = picks.filter(p => p.result === "pending" || graded(p)).slice(0, 8);
  $("#recent").innerHTML = recent.map(row).join("");

  const ls = ladders(ld), cur = ls[0], st = ladderStats(ls);
  $("#ladder-snap").innerHTML = `
    <div class="eyebrow">Ladder #${cur.no} · ${cur.status === "active" ? "riding" : cur.status}</div>
    <div class="tile lead" style="margin-top:12px"><div class="k">${cur.last.result === "pending" ? `Rung ${cur.last.rung} today` : "Value now"}</div>
      <div class="v num">${money(cur.riding)}</div>
      <div class="s">${cur.last.result === "pending" ? `${esc(cur.last.selection)} ${odds(cur.last.odds)} → pays ${money(cur.last.toPay)}` : esc(cur.last.selection)}</div>${rungDots(cur)}</div>
    <p class="muted" style="margin-top:14px;font-size:14px">Longest run: ${st.longest} straight wins (Ladder #${st.best.no}, peaked at ${money(st.best.peak)}). Net on finished ladders: <span class="num ${cls(st.net)}">${st.net < 0 ? "−" : "+"}${money(Math.abs(st.net))}</span>.</p>`;
}

async function record() {
  const pd = await load("picks");
  stampUpdated(pd.updated);
  const picks = pd.picks.slice().sort(byNewest);
  const rec = picks.filter(inRecord);
  const all = summary(rec), nr = summary(rec.filter(p => p.date >= NEW_RULES));
  const straight = summary(rec.filter(p => p.market !== "parlay"));
  const parl = summary(picks.filter(p => p.market === "parlay"));
  $("#tiles").innerHTML =
    tile("All-time · since Oct 6", all.rec, `<span class="${cls(all.units)}">${units(all.units)}</span> · ROI ${all.roi.toFixed(1)}%`, "lead") +
    tile("New rules · since Dec 10", nr.n ? nr.rec : "0-0", nr.n ? `<span class="${cls(nr.units)}">${units(nr.units)}</span> · ROI ${nr.roi.toFixed(1)}%` : "Starts with the Dec 10 card") +
    tile("Straight bets only", straight.rec, `<span class="${cls(straight.units)}">${units(straight.units)}</span> · ROI ${straight.roi.toFixed(1)}%`) +
    tile("Bonus parlays", parl.rec, `<span class="${cls(parl.units)}">${units(parl.units)}</span> · out of the record from Dec 10`);

  unitsChart($("#chart"), picks);

  // breakdown by sport
  const sports = [...new Set(rec.filter(graded).map(p => p.market === "parlay" ? "Parlays" : p.sport))];
  const rows = sports.map(s => ({ s, ...summary(rec.filter(p => (p.market === "parlay" ? "Parlays" : p.sport) === s)) })).sort((a, b) => b.n - a.n);
  $("#by-sport").innerHTML = `<table><thead><tr><th>Sport</th><th class="r">Record</th><th class="r">Units</th><th class="r">ROI</th></tr></thead><tbody>${rows.map(r => `<tr><td>${esc(r.s)}</td><td class="r num">${r.rec}</td><td class="r num ${cls(r.units)}">${units(r.units)}</td><td class="r num">${r.roi.toFixed(1)}%</td></tr>`).join("")}</tbody></table>`;

  // filters + table
  const sSel = $("#f-sport"), mSel = $("#f-month");
  [...new Set(picks.map(p => p.sport))].sort().forEach(s => sSel.add(new Option(s, s)));
  [...new Set(picks.map(p => p.date.slice(0, 7)))].sort().reverse().forEach(m => mSel.add(new Option(new Date(m + "-15").toLocaleDateString("en-US", { month: "long", year: "numeric" }), m)));
  let shown = PAGE_SIZE, res = "all";
  document.querySelectorAll("#f-result button").forEach(b => b.addEventListener("click", () => {
    document.querySelectorAll("#f-result button").forEach(x => x.setAttribute("aria-pressed", x === b)); res = b.dataset.v; shown = PAGE_SIZE; draw();
  }));
  [sSel, mSel, $("#f-tier"), $("#f-q")].forEach(el => el.addEventListener("input", () => { shown = PAGE_SIZE; draw(); }));
  $("#more").addEventListener("click", () => { shown += PAGE_SIZE; draw(); });
  function draw() {
    const q = $("#f-q").value.trim().toLowerCase(), tier = $("#f-tier").value;
    const list = picks.filter(p => (!sSel.value || p.sport === sSel.value) && (!mSel.value || p.date.startsWith(mSel.value)) &&
      (!tier || p.tier === tier) && (res === "all" || (res === "pending" ? p.result === "pending" : p.result === res)) &&
      (!q || (!locked(p) && (p.selection + " " + p.event).toLowerCase().includes(q))));
    const s = summary(list.filter(inRecord));
    $("#f-sum").innerHTML = `${list.length} picks · <span class="num">${s.rec}</span> · <span class="num ${cls(s.units)}">${units(s.units)}</span>`;
    $("#picks tbody").innerHTML = list.slice(0, shown).map(p => {
      if (locked(p)) return `<tr><td class="num">${md(p.date)}</td><td>${esc(p.sport)}</td><td class="sel">🔒 ${p.tier === "vip" ? "VIP" : "Pro"} pick<small>Revealed once graded</small></td><td></td><td></td><td></td><td class="r pend">—</td><td class="r"></td></tr>`;
      const [t, c] = RES[p.result] || RES.pending;
      return `<tr><td class="num">${md(p.date)}</td><td>${esc(p.sport)}</td><td class="sel">${esc(p.selection)}${p.market === "parlay" ? " 🎰" : ""}<small>${esc(p.final || p.event)}</small></td><td class="num r">${odds(p.odds)}</td><td>${esc(p.book)}</td><td class="num r">${p.units}u</td><td class="r"><b class="${c}">${t}</b></td><td class="num r ${cls(profit(p))}">${graded(p) ? units(profit(p)) : ""}</td></tr>`;
    }).join("");
    $("#more").hidden = list.length <= shown;
  }
  draw();
}

async function ladder() {
  const ld = await load("ladder");
  stampUpdated(ld.updated);
  const ls = ladders(ld), cur = ls[0], st = ladderStats(ls);
  const pend = cur.last.result === "pending";
  $("#current").innerHTML = `
    <div class="eyebrow">Ladder #${cur.no} · started ${longDate(cur.start)}</div>
    <h2 style="margin-top:10px">${cur.status === "active" ? (pend ? `Rung ${cur.last.rung} is live` : `Riding ${money(cur.riding)}`) : `Ladder #${cur.no} ${cur.status}`}</h2>
    ${pend ? `<div style="margin-top:22px">${ticket({ ...cur.last, stakeLabel: money(cur.last.stake) })}</div>
      <p class="muted" style="margin-top:14px">Stake ${money(cur.last.stake)} pays ${money(cur.last.toPay)} if it wins. A loss ends the ladder and the next one restarts at $100.</p>` : ""}
    ${rungDots(cur)}`;
  $("#tiles").innerHTML =
    tile("Riding now", money(cur.riding), `Ladder #${cur.no}, ${cur.wins} win${cur.wins === 1 ? "" : "s"} so far`, "lead") +
    tile("Net on finished ladders", `<span class="${cls(st.net)}">${st.net < 0 ? "−" : "+"}${money(Math.abs(st.net))}</span>`, `${st.busted} busted · ${st.cashed} cashed out`) +
    tile("Longest run", `${st.longest} wins`, `Ladder #${st.best.no}`) +
    tile("Best peak", money(st.best.peak), `Ladder #${st.best.no}, from $100`);
  $("#history").innerHTML = ls.map(l => `<details ${l === cur ? "open" : ""}>
    <summary><h3>Ladder #${l.no}</h3>${rungDots(l)}<span class="num ${l.status === "busted" ? "l" : l.status === "cashed" ? "w" : ""}">${l.status === "active" ? "Riding " + money(l.riding) : l.status === "cashed" ? "Cashed " + money(l.riding) : "Peak " + money(l.peak)}</span></summary>
    <div class="receipt">${l.rungs.map(r => { const [t, c] = RES[r.result] || RES.pending; return `<div class="row"><span class="d">${md(r.date)}</span><span class="p">R${r.rung} · ${esc(r.selection)}<small>${esc(r.final || r.event)} · ${money(r.stake)} → ${money(r.toPay)}</small></span><span>${odds(r.odds)}</span><b class="${c}">${t}</b></div>`; }).join("")}</div>
  </details>`).join("");
}

tick(); setInterval(tick, 1000);
const run = { home, record, ladder }[document.body.dataset.page];
if (run) run().then(tick).catch(() => document.querySelectorAll("[data-fail]").forEach(el => (el.innerHTML = '<p class="skeleton">Couldn\'t load the latest data. Refresh in a minute.</p>')));
