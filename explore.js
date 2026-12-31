// The page with the map and the timeline. Both show the same list of events, and one event is always the current one.
// app.js hands in its helpers, so this file knows nothing about the rest of the site.
export function makeExplore(site) {
  const { h, t, href, cert, face, people, branchOf, inFamily, fam: color, nick: nameOf, shots, timeline, docLinks, compareLink, wake, narrow } = site;
  const NS = 'http://www.w3.org/2000/svg';
  // `view` is the map on a narrow screen. It follows the current event until the reader picks a map; then it stays (`picked`).
  // `chosen` is true once the reader has picked an event, and then the address names it.
  let ex = { who: '', when: 'all', now: null, chosen: false, view: 'wide', picked: false, as: 'map' };
  let watch = null;

  const s = (tag, props = {}) => { const el = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(props)) el.setAttribute(k, v); return el; };
  const fill = (text, values) => Object.entries(values).reduce((x, [k, v]) => x.replace(`{${k}}`, v), t(text));
  const famOf = (id) => (id.startsWith('family-') ? id.slice(7) : people.get(id)?.branch || '');

  // ---------- which events ----------
  const period = () => site.C.explore.periods.find((p) => p.id === ex.when);
  const inPeriod = (e) => e.y >= period().from && e.y < period().to;
  const fits = (e) => (!ex.who ? e.main : ex.who.startsWith('family-') ? e.branch.includes(famOf(ex.who)) : e.people.includes(ex.who));

  // ---------- lifelines ----------
  // Birth and death years come from the words on the person's page. Living people have none.
  // `ends` is for someone whose last year is unclear but whose name comes up later, as on a memorial.
  function life(p, list) {
    const words = p.dates?.en || ''; const years = (words.match(/\d{4}/g) || []).map(Number); const over = / to /.test(words);
    return { from: years[0] ?? list[0].y, to: over ? years.at(-1) + 0.5 : p.ends || list.at(-1).y, bornKnown: years.length > 0, endKnown: over };
  }
  function lanes() {
    if (!ex.who) return site.C.branches.map((b) => ({ id: 'family-' + b.id, name: t(b.name), fam: b.id, events: site.C.events.filter((e) => e.main && e.branch.includes(b.id) && inPeriod(e)) }));
    const fam = famOf(ex.who);
    return inFamily(fam).map((p) => {
      const all = site.C.events.filter((e) => e.people.includes(p.id));
      return { id: p.id, name: nameOf(p), fam, all, events: all.filter(inPeriod), bar: all.length ? life(p, all) : null, dim: !ex.who.startsWith('family-') && ex.who !== p.id };
    }).filter((l) => l.events.length && (l.all.length > 1 || l.id === ex.who)).sort((a, b) => a.bar.from - b.bar.from);
  }

  // The address says who, which period, and which event: who/period/event. A link with only a person starts at their first event.
  const EVERYONE = 'everyone';
  function page(id, [when, event] = []) {
    const C = site.C; const X = C.explore;
    const who = id.startsWith('family-') && branchOf(id.slice(7)) ? id : people.has(id) && id !== 'roman' ? id : '';
    const linked = C.events.find((e) => e.id === event) || null;
    ex = { ...ex, who, when: X.periods.some((p) => p.id === when) ? when : 'all', as: linked && linked !== ex.now ? 'map' : ex.as, now: linked, chosen: !!linked };
    if (linked && !inPeriod(linked)) ex.when = 'all'; // a corrected date may have moved it to another period
    // The places on the close-up are too close together on the whole map, so there they share one mark inside a frame.
    const close = Object.keys(C.maps.near.spots);
    let list = [];

    // ---------- the choices ----------
    const withEvents = (b) => inFamily(b.id).filter((p) => C.events.some((e) => e.people.includes(p.id)));
    const pick = h('select', { id: 'ex-who', class: 'field ui-field', onchange: (e) => { ex.who = e.target.value; ex.now = null; ex.chosen = false; draw(); tell(); } },
      h('option', { value: '', selected: !ex.who }, t(X.everyone)),
      C.branches.map((b) => h('optgroup', { label: t(b.name) },
        h('option', { value: 'family-' + b.id, selected: ex.who === 'family-' + b.id }, `${t(X.whole)}: ${t(b.name)}`),
        withEvents(b).map((p) => h('option', { value: p.id, selected: ex.who === p.id }, t(p.name))))));
    const years = h('div', { class: 'seg seg-wide', role: 'group', 'aria-label': t(X.when) }, X.periods.map((p) =>
      h('button', { type: 'button', class: 'ui-focus', 'data-id': p.id, onclick: () => { ex.when = p.id; draw(); tell(); } }, t(p.name))));
    const ways = h('div', { class: 'seg seg-wide ex-as', role: 'group', 'aria-label': t(X.showAs) }, ['map', 'list'].map((v) =>
      h('button', { type: 'button', class: 'ui-focus', 'data-id': v, onclick: () => { ex.as = v; draw(); } }, t(X['as_' + v]))));
    const back = h('button', { type: 'button', class: 'btn btn-quiet ui-press ui-focus', onclick: () => step(-1) }, t(X.prev));
    const next = h('button', { type: 'button', class: 'btn btn-main ui-press ui-press--on-dark ui-focus', onclick: () => step(1) }, t(X.next));
    const count = h('p', { class: 'ex-count' });
    const card = h('div', { class: 'ex-card', 'aria-live': 'polite' });
    const step = (d) => { const i = list.indexOf(ex.now) + d; if (list[i]) show(list[i]); };
    const follow = (e) => { if (!ex.picked && e?.at) ex.view = close.includes(e.at) ? 'near' : 'wide'; };
    const pickView = (v) => { ex.view = v; ex.picked = true; draw(); };
    const show = (e) => { ex.now = e; ex.chosen = true; follow(e); draw(); tell(); };
    // Puts what is on the screen into the address, so that a copied link opens the same thing.
    const tell = () => {
      if (ex.now && (ex.chosen || ex.now !== list[0])) site.moved(ex.who || EVERYONE, ex.when, ex.now.id);
      else if (ex.when !== 'all') site.moved(ex.who || EVERYONE, ex.when);
      else site.moved(ex.who);
    };
    follow(ex.now);

    // ---------- maps ----------
    const views = h('div', { class: 'seg seg-wide ex-views', role: 'group', 'aria-label': t(X.mapTitle) }, ['wide', 'near'].map((v) =>
      h('button', { type: 'button', class: 'ui-focus', 'data-id': v, onclick: () => pickView(v) }, t(X[v]))));
    const map = (kind) => {
      const m = C.maps[kind]; const svg = s('svg', { viewBox: `0 0 ${m.w} ${m.h}`, 'aria-hidden': 'true' });
      const path = s('path', { class: 'route' });
      svg.append(s('path', { class: 'land', d: m.land }), s('path', { class: 'borders', d: m.borders }), path);
      if (m.frame) svg.append(s('rect', { class: 'inset', x: m.frame[0], y: m.frame[1], width: m.frame[2], height: m.frame[3] }));
      const marks = h('div', { class: 'marks', 'aria-hidden': 'true' });
      const box = h('div', { class: 'map', role: 'img', 'data-kind': kind }, svg, marks);
      const nearest = (e, reach) => { const r = box.getBoundingClientRect(); return [...marks.children].map((el) => [Math.hypot(el.offsetLeft - (e.clientX - r.left), el.offsetTop - (e.clientY - r.top)), el]).filter(([d]) => d < reach).sort((a, b) => a[0] - b[0])[0]?.[1]; };
      box.addEventListener('click', (e) => {
        const el = nearest(e, 40); if (!el) return;
        if (el.dataset.place === '*' && narrow()) { pickView('near'); return; }
        const here = el.events; show(here.find((x) => list.indexOf(x) > list.indexOf(ex.now)) || here[0]); // a second tap goes on to the next event there
      });
      box.addEventListener('pointermove', (e) => { if (e.pointerType === 'touch') return; const el = nearest(e, 24); for (const x of marks.children) x.classList.toggle('hover', x === el); box.style.cursor = el ? 'pointer' : ''; });
      box.addEventListener('pointerleave', () => { for (const x of marks.children) x.classList.remove('hover'); });
      return { kind, m, box, marks, path };
    };
    const maps = [map('wide'), map('near')];
    const off = h('p', { class: 'soft ex-off' });

    function drawMap({ kind, m, box, marks, path }) {
      const spots = new Map();
      for (const e of list) {
        if (!e.at || !m.spots[e.at]) continue;
        const key = kind === 'wide' && close.includes(e.at) ? '*' : e.at;
        if (!spots.has(key)) spots.set(key, []);
        spots.get(key).push(e);
      }
      const at = (key) => m.spots[key === '*' ? X.center : key];
      const mine = ex.now?.at && (kind === 'wide' && close.includes(ex.now.at) ? '*' : ex.now.at);
      marks.replaceChildren(...[...spots].map(([key, here]) => {
        const fams = new Set(here.flatMap((e) => (ex.who ? [famOf(ex.who)] : e.branch))); const place = C.places[key];
        const el = h('span', { class: ['mark', fams.size === 1 && color([...fams][0]), place && place.kind !== 'town' && 'area', key === '*' && 'group', here.every((e) => e.status === 'possible') && 'maybe', key === mine && 'on'].filter(Boolean).join(' '), 'data-place': key, style: `left:${at(key)[0] / m.w * 100}%;top:${at(key)[1] / m.h * 100}%` },
          h('span', { class: 'mark-dot' }), h('span', { class: 'mark-name' }, key === '*' ? t(X.nearGroup) : t(place.name)));
        el.events = here; return el;
      }));
      // One person's places, joined in order of time.
      const line = []; if (ex.who && !ex.who.startsWith('family-')) for (const e of list) { const key = e.at && m.spots[e.at] && (kind === 'wide' && close.includes(e.at) ? '*' : e.at); if (key && key !== line.at(-1)) line.push(key); }
      path.setAttribute('d', line.map((key, i) => (i ? 'L' : 'M') + at(key).join(',')).join('')); path.setAttribute('class', 'route ' + (ex.who ? color(famOf(ex.who)) : ''));
      box.setAttribute('aria-label', `${t(X[kind])}. ${fill(X.mapHelp, { n: spots.size })}`);
      nameMarks(box, marks);
    }
    // Puts each name on a free side of its dot. A name with no free side stays hidden until the pointer is on the dot.
    function nameMarks(box, marks) {
      const W = box.clientWidth, H = box.clientHeight; if (!W) return;
      const els = [...marks.children]; const taken = els.map((el) => { const r = 7; return [el.offsetLeft - r, el.offsetTop - r, el.offsetLeft + r, el.offsetTop + r, el]; });
      els.sort((a, b) => b.classList.contains('on') - a.classList.contains('on') || b.classList.contains('group') - a.classList.contains('group') || b.classList.contains('area') - a.classList.contains('area') || b.events.length - a.events.length);
      for (const el of els) {
        const name = el.querySelector('.mark-name'); const w = name.offsetWidth, hh = name.offsetHeight, x = el.offsetLeft, y = el.offsetTop, on = el.classList.contains('on'), g = el.classList.contains('area') ? 18 : on ? 15 : 11;
        const slide = Math.min(Math.max(x - w / 2, 0), Math.max(0, W - w)); // under or over the dot, pushed back inside the map
        const spots = [[x + g, y - hh / 2], [x - g - w, y - hh / 2], [slide, y + g], [slide, y - g - hh], [x + g * 0.7, y + g * 0.6], [x + g * 0.7, y - g * 0.6 - hh], [x - g * 0.7 - w, y + g * 0.6], [x - g * 0.7 - w, y - g * 0.6 - hh]];
        const free = spots.find(([a, b]) => { return a >= 0 && b >= 0 && a + w <= W && b + hh <= H && !taken.some(([p, q, r, u, who]) => who !== el && a < r && a + w > p && b < u && b + hh > q); });
        const [a, b] = free || spots[x + g + w <= W ? 0 : 1];
        name.style.left = a - x + 'px'; name.style.top = b - y + 'px'; el.classList.toggle('quiet', !free && !on);
        if (free || on) taken.push([a, b, a + w, b + hh, el]);
      }
    }

    // ---------- timeline ----------
    const tip = h('div', { class: 'tip', hidden: true, 'aria-hidden': 'true' });
    const chart = h('div', { class: 'tl', role: 'group', 'aria-label': t(X.lineTitle) });
    let dots = [];
    function drawLine() {
      const P = period(); const rows = lanes(); const few = ex.who && inFamily(famOf(ex.who)).length > rows.length;
      const names = chart.clientWidth < 520 ? 116 : 150; chart.style.setProperty('--names', names + 'px');
      const W = Math.max(120, chart.clientWidth - names); const px = (y) => (Math.min(Math.max(y, P.from), P.to) - P.from) / (P.to - P.from) * W;
      const bands = X.bands.filter((b) => b.to > P.from && b.from < P.to);
      const shade = () => bands.map((b) => h('span', { class: 'band', style: `left:${px(b.from)}px;width:${Math.max(3, px(b.to) - px(b.from))}px` }));
      const now = () => ex.now && h('span', { class: 'tl-now', style: `left:${px(ex.now.y)}px` });
      dots = [];
      const every = Math.max(1, Math.ceil(46 / (P.step / (P.to - P.from) * W))); const ticks = [];
      for (let y = Math.ceil(P.from / P.step) * P.step, i = 0; y < P.to; y += P.step, i++) if (i % every === 0 && px(y) < W - 34) ticks.push(h('span', { class: 'tick', style: `left:${px(y)}px` }, String(y)));
      const bandNames = bands.map((b) => h('span', { class: 'band-name', style: `left:${px(b.from)}px` }, t(b.name)));
      chart.replaceChildren(
        h('div', { class: 'tl-top', 'aria-hidden': 'true' }, h('div', { class: 'tl-bands' }, bandNames), h('div', { class: 'tl-axis' }, ticks)),
        ...rows.map((l, row) => {
          const level = [];
          const marks = l.events.map((e) => {
            const x = px(e.y); let k = 0; while (level[k] !== undefined && x - level[k] < 11 && k < 2) k++; level[k] = x;
            dots.push([x, row, [0, -10, 10][k], e]);
            return h('span', { class: `dot${e.status === 'possible' ? ' maybe' : ''}${e === ex.now ? ' on' : ''}`, style: `left:${x}px;top:calc(50% + ${[0, -10, 10][k]}px)` });
          });
          return h('div', { class: `lane ${color(l.fam)}${l.dim ? ' dim' : ''}` },
            h('button', { type: 'button', class: 'lane-name ui-focus', 'aria-pressed': String(ex.who === l.id), onclick: () => { pick.value = l.id; pick.dispatchEvent(new Event('change')); } }, l.name),
            h('div', { class: 'track', 'aria-hidden': 'true' }, shade(), l.bar && h('span', { class: `life${l.bar.bornKnown ? '' : ' from'}${l.bar.endKnown ? '' : ' to'}`, style: `left:${px(l.bar.from)}px;width:${Math.max(0, px(l.bar.to) - px(l.bar.from))}px` }), now(), marks));
        }), tip);
      // A name wider than its band ends where the band ends. A name that would run into the one before it is left out.
      let end = -8; bandNames.forEach((el, i) => { const w = el.offsetWidth, a = px(bands[i].from), b = px(bands[i].to); const x = Math.max(0, Math.min(w > b - a && i < bands.length - 1 ? b - w - 10 : a, W - w)); el.style.left = x + 'px'; if (x < end + 8) el.hidden = true; else end = x + w; });
      note.hidden = !few;
    }
    const hit = (e) => {
      const lanesNow = [...chart.querySelectorAll('.lane')]; let best = null;
      for (const [x, row, dy, ev] of dots) { const r = lanesNow[row].querySelector('.track').getBoundingClientRect(); const d = Math.hypot(e.clientX - r.left - x, (e.clientY - r.top - r.height / 2 - dy) * 0.8); if (d < 24 && (!best || d < best[0])) best = [d, ev, r.left + x, r.top + r.height / 2 + dy]; }
      return best;
    };
    chart.addEventListener('click', (e) => { if (e.target.closest('.lane-name')) return; const b = hit(e); if (b) show(b[1]); });
    chart.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'touch') return; const b = hit(e); tip.hidden = !b; chart.style.cursor = b ? 'pointer' : ''; if (!b) return;
      const r = chart.getBoundingClientRect(); tip.replaceChildren(h('strong', {}, t(b[1].when)), ' ', t(b[1].text).split(/(?<=[.!?])\s/)[0]);
      const w = tip.offsetWidth; tip.style.left = Math.min(Math.max(0, b[2] - r.left - w / 2), r.width - w) + 'px'; tip.style.top = b[3] - r.top + 16 + 'px';
    });
    chart.addEventListener('pointerleave', () => { tip.hidden = true; });
    const note = h('p', { class: 'soft' }, t(X.oneEvent));

    // ---------- the current event in words ----------
    function drawCard() {
      const e = ex.now; if (!e) { card.replaceChildren(h('p', {}, t(X.none))); return; }
      const fam = ex.who ? famOf(ex.who) : e.branch.length === 1 ? e.branch[0] : '';
      card.className = `ex-card ${fam ? color(fam) : ''}`;
      const place = e.at && C.places[e.at];
      // On a narrow screen only one map shows. If the reader keeps the close-up, say so when the event is outside it.
      const beyond = place?.lon !== undefined && ex.view === 'near' && !close.includes(e.at) && h('p', { class: 'soft ex-beyond' }, t(X.beyond), ' ',
        h('button', { type: 'button', class: 'btn btn-quiet btn-small ui-press ui-focus', onclick: () => { pickView('wide'); views.children[0].focus({ preventScroll: true }); } }, t(X.toWide)));
      const who = e.people.map((p) => people.get(p)).filter((p) => p && p.id !== 'roman');
      card.replaceChildren(h('div', { class: 'ex-words' },
        h('h2', { class: 'ex-when' }, t(e.when)), h('p', { class: 'ex-where' }, place ? t(place.name) : t(X.noPlace)), beyond, h('p', { class: 'ex-text' }, t(e.text)), cert(e.status),
        who.length > 0 && h('ul', { class: 'ex-people' }, who.map((p) => h('li', {}, h('a', { class: 'ui-focus', href: href('person', p.id) }, face(p), h('span', {}, nameOf(p)))))),
        e.docs.length > 0 && docLinks(e.docs), compareLink(e.compare)),
      ...[shots(e.photos.slice(0, 1))].filter(Boolean));
      wake(card);
    }

    // ---------- everything together ----------
    const all = h('div', { class: 'ex-list' });
    const fillList = () => { all.replaceChildren(h('h2', {}, t(X.list)), list.length ? timeline(list) : h('p', {}, t(X.none))); wake(all); };
    const key = h('ul', { class: 'ex-key soft' }, ['sure', 'maybe', 'area'].map((k) => h('li', {}, h('span', { class: 'mark ' + k, 'aria-hidden': 'true' }, h('span', { class: 'mark-dot' })), t(X.key[k]))));
    const legend = h('ul', { class: 'fams' }, C.branches.map((b) => h('li', { class: color(b.id) }, t(b.name))), h('li', { class: 'fam-many' }, t(X.several)));
    const mapRow = h('div', { class: 'ex-maps' }, maps.map((m) => h('figure', { 'data-kind': m.kind }, m.box, h('figcaption', { class: 'soft' }, t(X[m.kind])))));

    function draw() {
      list = C.events.filter((e) => inPeriod(e) && (fits(e) || e === linked && who === ex.who));
      if (!list.includes(ex.now)) { ex.now = list[0] || null; ex.chosen = false; follow(ex.now); }
      example.hidden = !!ex.who;
      const i = list.indexOf(ex.now);
      for (const b of years.children) b.setAttribute('aria-pressed', String(b.dataset.id === ex.when));
      for (const b of ways.children) b.setAttribute('aria-pressed', String(b.dataset.id === ex.as));
      for (const b of views.children) b.setAttribute('aria-pressed', String(b.dataset.id === ex.view));
      mapRow.dataset.view = ex.view;
      count.textContent = list.length ? fill(X.count, { n: i + 1, total: list.length }) : '';
      back.disabled = i <= 0; next.disabled = i < 0 || i >= list.length - 1;
      main.hidden = ex.as !== 'map'; all.hidden = !main.hidden;
      if (main.hidden) { fillList(); return; }
      all.replaceChildren();
      const far = [...new Set(list.filter((e) => e.at && C.places[e.at].lon === undefined).map((e) => t(C.places[e.at].name)))];
      off.textContent = far.length ? fill(X.offMap, { p: far.join(', ') }) : '';
      legend.hidden = !!ex.who; maps.forEach(drawMap); drawLine(); drawCard();
    }

    // The buttons and the words of the event are one block, so the words that change are next to the button that changes them.
    const main = h('div', { class: 'ex-main' },
      h('div', { class: 'ex-where-box' }, views, mapRow, key, off),
      h('div', { class: 'ex-now' }, h('div', { class: 'ex-step' }, back, count, next), card),
      h('div', { class: 'ex-when-box' }, chart, legend, note, h('p', { class: 'soft' }, t(X.borders))));
    const example = h('p', { class: 'soft ex-example' }, h('a', { class: 'ui-link ui-focus', href: href('explore', X.example.who) }, t(X.example.link)), '. ' + t(X.example.text));
    const root = h('div', { class: 'wrap ex' },
      h('div', { class: 'ex-pick' }, h('div', { class: 'ex-who' }, h('label', { for: 'ex-who' }, t(X.who)), pick), years, ways, example),
      main, all);
    let width = 0; watch?.disconnect();
    watch = new ResizeObserver(() => { if (!root.isConnected) { watch.disconnect(); return; } if (chart.clientWidth !== width) { width = chart.clientWidth; draw(); } });
    watch.observe(chart);
    // Names are measured, so measure again when the real letters have arrived.
    document.fonts?.ready.then(() => { if (root.isConnected) draw(); });
    const again = () => { if (root.isConnected) draw(); else document.fonts.removeEventListener('loadingdone', again); };
    document.fonts?.addEventListener('loadingdone', again);
    return root;
  }
  return { page };
}
