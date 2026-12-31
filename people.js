// The People page: a search by name, and a drawing of each family with a card for the person the reader chose.
// app.js hands in its helpers, so this file knows nothing about the rest of the site.
import { makeSearch } from './search.js?v=72ba90318c';

const SVG = 'http://www.w3.org/2000/svg';
const OLD = 5; // from this generation up, the rows wait behind a button

export function makePeople(site) {
  const { h, t, href, face, people, fam, cert, inFamily, nick, many } = site;
  const kinship = site.kinship;
  let older = new Set(); // the families whose older rows the reader has opened

  // ---------- finding someone ----------

  function finder() {
    const C = site.C; const u = C.ui.tree; const l = site.lang;
    const all = [...people.values()].filter((p) => C.stories[p.id]);
    const search = makeSearch(all.map((p) => ({ id: p.id, names: [p.name.en, p.name.ru, p.short?.en, p.short?.ru].filter(Boolean),
      texts: [C.stories[p.id].open, ...C.stories[p.id].parts.flatMap((x) => x.text)].map((x) => x[l]) })));
    const count = h('p', { class: 'soft', role: 'status' }); const list = h('ul', { class: 'found' });
    const hit = ({ id, line }) => { const p = people.get(id); return h('li', { class: fam(p.branch) }, h('a', { class: 'hit ui-focus', href: href('person', id) }, face(p),
      h('span', {}, h('span', { class: 'hit-name' }, t(p.name)), h('span', { class: 'soft' }, [kinship.relation(p), p.dates && t(p.dates)].filter(Boolean).join(', ')), line && h('span', { class: 'hit-line' }, line)))); };
    const fill = () => {
      const { found, near } = search(box.value); const typed = box.value.trim().length > 1;
      count.textContent = !typed ? '' : !found.length ? t(u.foundNone) : near ? t(u.foundNear) : `${t(u.found)}: ${many(found.length, C.ui.counts.people)}`;
      list.replaceChildren(...found.map(hit)); site.wake(list);
    };
    const box = h('input', { id: 'find', type: 'search', class: 'field ui-field', autocomplete: 'off', spellcheck: 'false', enterkeyhint: 'search', 'aria-describedby': 'find-hint', oninput: fill });
    return h('form', { class: 'finder', role: 'search', onsubmit: (e) => { e.preventDefault(); const first = list.querySelector('a'); if (first) first.click(); else fill(); } },
      h('label', { for: 'find' }, t(u.find)), h('p', { class: 'soft', id: 'find-hint' }, t(u.findHint)), box, count, list);
  }

  // ---------- the drawing ----------

  // The first drawing: Roman, his parents, and his grandparents.
  function first() {
    const [mother, father] = site.C.tree.parents; const grand = [...mother.parents, ...father.parents];
    return { cols: 4, bonds: [{ parents: [mother.id, father.id], children: ['roman'] }, ...[mother, father].map((p) => ({ parents: p.parents.map((x) => x.id), children: [p.id] }))],
      rows: [{ gen: 0, cells: [{ id: 'roman', x: 1.5 }] }, { gen: 1, cells: [{ id: mother.id, x: 0.5 }, { id: father.id, x: 2.5 }] }, { gen: 2, cells: grand.map((p, x) => ({ id: p.id, x })) }] };
  }

  const newRecords = (id) => site.docsAbout(id).filter((d) => d.added >= site.C.newSince).length;

  function drawing(shown, chosen, open) {
    const C = site.C; const u = C.ui.tree; const whole = shown !== 'near';
    const d = whole ? site.family.drawing(shown) : first();
    const old = d.rows.filter((r) => r.gen >= OLD);
    if (old.some((r) => r.cells.some((c) => c.id === chosen))) older.add(shown);
    const rowName = (g) => (whole ? (u.rows[g] ? t(u.rows[g]) : many(g, u.rowsBack)) : t([u.rows[0], u.rowParents, u.rowGrand][g]));

    const cell = ({ id, x }) => {
      const at = `--at:${Math.round(x * 4) + 1}`;
      if (id[0] === '?') return h('li', { class: 'cell unknown', style: at, 'data-id': id }, h('span', { class: 'node' }, h('span', { class: 'node-face', 'aria-hidden': 'true' }, '?'), h('span', { class: 'node-rel' }, t(u.someone))));
      const p = people.get(id); const added = newRecords(id);
      if (id === 'roman') return h('li', { class: 'cell', style: at, 'data-id': id }, h('span', { class: 'node' }, face(p), h('span', { class: 'node-name' }, t(p.name))));
      return h('li', { class: `cell ${fam(p.branch)}`, style: at, 'data-id': id },
        h('a', { class: 'node ui-focus', href: href('tree', id), 'aria-expanded': String(id === chosen), onclick: (e) => { if (plainClick(e)) pick(id); } },
          face(p), added > 0 && h('span', { class: 'node-new', 'aria-hidden': 'true' }, '+' + added),
          h('span', { class: 'node-name' }, nick(p)), h('span', { class: 'node-rel' }, t(p.rel)),
          added > 0 && h('span', { class: 'sr' }, `, ${added} ${t(u.addedShort).replace('{d}', site.newDay())}`)));
    };
    const lines = document.createElementNS(SVG, 'svg'); lines.setAttribute('class', 'lines'); lines.setAttribute('aria-hidden', 'true');
    const rows = [...d.rows].reverse().map((r) => h('section', { class: 'row', 'data-gen': String(r.gen), hidden: r.gen >= OLD && !older.has(shown) }, h('h3', { class: 'row-name' }, rowName(r.gen)), h('ul', { class: 'cells' }, r.cells.map(cell))));
    const box = h('div', { class: `drawing ${whole ? fam(shown) : 'drawing-first'}`, style: `--n:${d.cols * 4};--cols:${d.cols}` }, lines, rows);
    const more = old.length > 0 && h('button', { type: 'button', class: 'btn btn-quiet btn-small ui-press ui-focus', 'aria-expanded': String(older.has(shown)), onclick: () => {
      const show = !older.has(shown); if (show) older.add(shown); else older.delete(shown);
      for (const r of rows) if (Number(r.dataset.gen) >= OLD) r.hidden = !show;
      more.setAttribute('aria-expanded', String(show)); more.textContent = moreText(); trace();
    } }, '');
    const moreText = () => (older.has(shown) ? t(u.olderHide) : `${t(u.older)} (${old.length})`);
    if (more) more.textContent = moreText();

    // ---------- the card under a row ----------
    function card(id) {
      const p = people.get(id); const s = C.stories[id]; const docs = site.docsAbout(id); const added = newRecords(id);
      return h('li', { class: `pcard ${fam(p.branch)}` },
        h('div', { class: 'pcard-top' }, h('h3', { tabindex: '-1' }, t(p.name)),
          h('button', { type: 'button', class: 'btn btn-quiet btn-small ui-press ui-focus', onclick: () => pick('') }, t(u.closeCard))),
        h('p', { class: 'who-rel' }, [kinship.relation(p), p.dates && t(p.dates)].filter(Boolean).join(', ')),
        h('p', { class: 'pcard-open' }, t(s.open)),
        h('p', { class: 'pcard-facts' }, h('span', { class: 'know' }, h('strong', {}, t(C.ui.person.know) + ':'), cert(p.link)), docs.length > 0 && h('span', { class: 'soft' }, many(docs.length, C.ui.counts.records) + (added ? `, ${t(u.added).replace('{n}', added).replace('{d}', site.newDay())}` : ''))),
        h('p', { class: 'actions' }, h('a', { class: 'btn btn-main ui-press ui-press--on-dark ui-focus', href: href('person', id) }, t(u.more).replace('{n}', nick(p))),
          C.events.some((e) => e.people.includes(id)) && h('a', { class: 'btn btn-quiet ui-press ui-focus', href: href('explore', id) }, t(u.onMap)),
          !whole && h('a', { class: 'btn btn-quiet ui-press ui-focus', href: href('tree', 'family-' + p.branch), onclick: (e) => { if (plainClick(e)) go(p.branch, id); } }, t(u.openFamily))));
    }
    const cellOf = (id) => box.querySelector(`[data-id="${CSS.escape(id)}"]`);
    // The card goes after the last person on the same line. On a phone one generation takes several lines.
    function seat() {
      const it = box.querySelector('.pcard'); const from = chosen && cellOf(chosen); if (!it || !from) return;
      it.hidden = true;
      const last = [...from.parentNode.querySelectorAll('.cell')].filter((x) => x.offsetTop === from.offsetTop).at(-1);
      it.hidden = false;
      if (last.nextSibling !== it) last.after(it);
      const a = from.getBoundingClientRect(); it.style.setProperty('--from', `${(a.left + a.right) / 2 - it.getBoundingClientRect().left}px`);
    }
    function put(id) {
      box.querySelector('.pcard')?.remove(); box.querySelectorAll('a[aria-expanded="true"]').forEach((a) => a.setAttribute('aria-expanded', 'false'));
      chosen = id; if (!id) return;
      cellOf(id).querySelector('a').setAttribute('aria-expanded', 'true'); cellOf(id).parentNode.append(card(id));
    }
    // Opens a person's card, or closes it, and keeps what the reader clicked where it was on the screen.
    function pick(id) {
      const from = cellOf(id || chosen).querySelector('a'); const top = from.getBoundingClientRect().top;
      put(id === chosen ? '' : id); site.moved(chosen || (whole ? 'family-' + shown : '')); settle();
      scrollBy(0, from.getBoundingClientRect().top - top);
      if (!chosen) { from.focus({ preventScroll: true }); return; }
      const it = box.querySelector('.pcard'); it.querySelector('h3').focus({ preventScroll: true });
      const under = it.getBoundingClientRect().bottom - innerHeight + 16;
      if (under > 0) scrollBy({ top: Math.min(under, Math.max(0, from.getBoundingClientRect().top - 16)), behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    }

    // ---------- the lines ----------
    // They are measured from the page, so they fit any size of text. Solid, dashed, and dotted say how sure we are.
    function trace() {
      lines.replaceChildren(); seat();
      if (getComputedStyle(lines).display === 'none') return;
      const base = box.getBoundingClientRect(); lines.setAttribute('width', base.width); lines.setAttribute('height', base.height);
      const spot = (id) => {
        const li = box.querySelector(`[data-id="${CSS.escape(id)}"]`); if (!li || li.closest('.row').hidden) return null;
        const r = li.firstChild.getBoundingClientRect(); const f = (li.querySelector('.face, .node-face') || li.firstChild).getBoundingClientRect();
        return { x: (r.left + r.right) / 2 - base.left, top: r.top - base.top, bottom: r.bottom - base.top, mid: (f.top + f.bottom) / 2 - base.top, left: r.left - base.left, right: r.right - base.left };
      };
      const order = ['possible', 'family', 'record']; const sure = (id) => people.get(id)?.link || 'family';
      const line = (kind, ...points) => { const el = document.createElementNS(SVG, 'path'); el.setAttribute('class', 'l-' + kind); el.setAttribute('d', 'M' + points.map((p) => p.map((n) => Math.round(n * 2) / 2).join(' ')).join('L')); lines.append(el); };
      for (const { parents, children } of d.bonds) {
        const up = parents.map(spot).filter(Boolean); const down = children.map((id) => [id, spot(id)]).filter(([, s]) => s);
        const kinds = parents.map(sure).sort((a, b) => order.indexOf(a) - order.indexOf(b));
        if (up.length === 2) line(kinds[0], [up[0].right, up[0].mid], [up[1].left, up[1].mid]);
        if (!down.length || (!up.length && down.length < 2)) continue;
        const bar = Math.min(...down.map(([, s]) => s.top)) - 18; const xs = down.map(([, s]) => s.x);
        const strong = kinds.at(-1) || 'family';
        if (up.length) { const x = up.length === 2 ? (up[0].right + up[1].left) / 2 : up[0].x; line(strong, [x, up.length === 2 ? up[0].mid : up[0].bottom], [x, bar]); xs.push(x); }
        if (Math.max(...xs) - Math.min(...xs) > 1) line(down.length > 1 ? 'record' : strong, [Math.min(...xs), bar], [Math.max(...xs), bar]);
        for (const [id, s] of down) line(site.family.direct(id) && up.length ? strong : sure(id), [s.x, bar], [s.x, s.top]);
      }
    }
    settle = trace;
    new ResizeObserver(trace).observe(box);
    if (chosen) put(chosen);
    return [more && h('p', { class: 'older' }, more), box];
  }

  const plainClick = (e) => { if (e.ctrlKey || e.metaKey || e.shiftKey) return false; e.preventDefault(); return true; };
  // Everyone by name, so that nobody is out of sight on the first screen of the page. The nearest generations come first.
  const everyone = () => h('section', {}, h('h2', { class: 'h3' }, t(site.C.ui.tree.everyone)), h('div', { class: 'index' }, site.C.branches.map((b) =>
    h('section', { class: fam(b.id) }, h('h3', {}, h('a', { class: 'ui-focus', href: href('tree', 'family-' + b.id), onclick: (e) => { if (plainClick(e)) go(b.id, ''); } }, t(b.name))),
      h('ul', {}, inFamily(b.id).filter((p) => p.id !== 'roman').map((p) => {
        const n = newRecords(p.id);
        return h('li', {}, h('a', { class: 'ui-focus', href: href('person', p.id) }, h('span', {}, t(p.name)), n > 0 && h('span', { class: 'plus', 'aria-hidden': 'true' }, '+' + n), n > 0 && h('span', { class: 'sr' }, `, ${n} ${t(site.C.ui.tree.addedShort).replace('{d}', site.newDay())}`)));
      }))))));

  let go = () => {}; let settle = () => {}; // both belong to the drawing on the screen

  // The address says which family (family-…) or which person. Without either, the page starts at Roman.
  function page(id) {
    const C = site.C; const u = C.ui.tree; const b = id.startsWith('family-') && site.branchOf(id.slice(7)); const p = people.get(id);
    let shown = b ? b.id : p && p.id !== 'roman' ? p.branch : 'near';
    const place = h('div', { class: 'place' });
    const button = (v, name) => h('button', { type: 'button', class: 'ui-focus', 'data-id': v, onclick: () => go(v, '') }, name);
    const tabs = h('div', { class: 'seg seg-wide', role: 'group', 'aria-label': t(u.choose) }, button('near', t(u.chart)), C.branches.map((x) => button(x.id, t(x.name))));
    const draw = (chosen) => {
      for (const x of tabs.children) x.setAttribute('aria-pressed', String(x.dataset.id === shown));
      place.replaceChildren(...[...drawing(shown, chosen), shown === 'near' && everyone()].filter(Boolean)); site.wake(place);
    };
    const title = h('h2', { class: 'h3', tabindex: '-1' }, t(u.choose));
    go = (v, chosen) => {
      shown = v; site.moved(chosen || (v === 'near' ? '' : 'family-' + v)); draw(chosen);
      if (tabs.contains(document.activeElement)) return;
      settle(); title.scrollIntoView(); (place.querySelector('.pcard h3') || title).focus({ preventScroll: true });
    };
    draw(p && p.id !== 'roman' ? p.id : '');
    return h('div', { class: 'wrap flow flow-tight' }, finder(),
      h('section', { class: 'families' }, title, tabs, place, h('p', { class: 'soft' }, t(u.addedKey).replace('{d}', site.newDay()))),
      site.certFold());
  }
  return { page, newRecords, settle: () => settle() };
}
