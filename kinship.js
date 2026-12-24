// Who is who: how each person is tied to Roman, and a chart of one person's parents and grandparents.
// app.js hands in its helpers, so this file knows nothing about the rest of the site.
export function makeKinship(site) {
  const { h, t, href, face, people, fam, tiles, cert, nick: nameOf } = site;
  const direct = (id) => people.get(id)?.child !== undefined; // on the direct line from Roman, or Roman
  const label = (p) => (direct(p.id) ? t(p.role === 'mother' ? site.C.ui.tree.mother : site.C.ui.tree.father) : t(site.C.kin[p.id].as));

  // The steps from Roman to a person, Roman first.
  function chain(id) {
    const steps = []; let p = people.get(id);
    while (p) { steps.unshift(p); p = people.get(direct(p.id) ? p.child : site.C.kin[p.id]?.to); }
    return steps;
  }
  // “Roman’s great-grandmother”, for people on the direct line.
  function term(id) {
    const n = chain(id).length - 1; const p = people.get(id); const u = site.C.ui.tree;
    if (!direct(id) || n < 1) return '';
    const word = n === 1 ? t(u[p.role]) : (site.lang === 'ru' ? 'пра' : 'great-').repeat(n - 2) + t(u.grand[p.role]);
    const out = t(u.of).replace('{t}', word); return out[0].toUpperCase() + out.slice(1);
  }
  const relation = (p) => term(p.id) || t(p.rel);

  // Each step from Roman to the person, with the word for it: father, mother, mother, brother.
  const steps = (id, page = 'tree') => h('ol', { class: 'chain' }, chain(id).map((p, i, all) =>
    h('li', { class: fam(p.branch) }, h('a', { class: 'ui-focus', href: href(page, p.id === 'roman' ? '' : p.id), 'aria-current': i === all.length - 1 ? 'true' : null }, face(p),
      h('span', {}, i > 0 && h('span', { class: 'soft' }, label(p)), h('span', { class: 'chain-name' }, nameOf(p)))))));

  // Father on the left and mother on the right. Roman's two sides keep the order of the first page.
  function parentsOf(p) {
    if (!p) return [null, null];
    if (p.id === 'roman') return p.parents;
    const from = p.parents || (site.C.kin[p.id]?.sibling ? people.get(site.C.kin[p.id].to).parents : null) || [];
    return ['father', 'mother'].map((r) => from.find((x) => x.role === r));
  }
  function closeTo(p) {
    const out = new Map(); const add = (x) => { if (x && x.id !== p.id && x.id !== 'roman') out.set(x.id, x); };
    const kin = site.C.kin; const near = kin[p.id]?.to; const child = people.get(p.child);
    if (child) { (child.parents || []).forEach(add); if (child.id !== 'roman') add(child); } // husband or wife, and the child who leads to Roman
    if (near) add(people.get(near));
    for (const [id, k] of Object.entries(kin)) if (k.to === p.id || (near && kin[p.id].sibling && k.to === near && k.sibling)) add(people.get(id));
    return [...out.values()];
  }

  function chart(p) {
    const u = site.C.ui.tree; const rows = [[p]];
    for (let g = 0; g < 3; g++) { const next = rows.at(-1).flatMap(parentsOf); if (!next.some(Boolean)) break; rows.push(next); }
    const cell = (x, below, first) => {
      if (x === null || (!x && !below)) return h('li', { class: 'cell blank', 'aria-hidden': 'true' });
      if (!x) return h('li', { class: 'cell unknown' }, h('span', { class: 'node' }, h('span', { class: 'node-face', 'aria-hidden': 'true' }, '?'), h('span', { class: 'soft' }, t(u.notKnown))));
      const inside = [face(x), h('span', { class: 'node-name' }, first ? t(x.name) : nameOf(x))];
      return h('li', { class: `cell ${fam(x.branch)} link-${x.link || 'family'}` }, first ? h('span', { class: 'node node-main' }, inside) : h('a', { class: 'node ui-focus', href: href('tree', x.id), title: t(x.name) }, inside, h('span', { class: 'sr' }, ', ' + relation(x))));
    };
    return h('div', { class: 'gens', role: 'group', 'aria-label': t(u.chart) }, rows.map((row, g) =>
      h('ul', { class: `gen gen-${g}` }, row.map((x, i) => cell(x, g ? rows[g - 1][i >> 1] : true, g === 0)))));
  }

  // The chart, then what we know about the person in the middle of it.
  function view(id) {
    const u = site.C.ui.tree; const p = people.get(id) || site.C.tree; const top = p.id === 'roman';
    const near = top ? [] : closeTo(p); const words = site.C.lives[p.id]?.[0] || p.note;
    const dated = site.C.events.some((e) => e.people.includes(p.id));
    return [
      h('div', {}, chart(p), h('ul', { class: 'fams fams-under', 'aria-label': t(u.colors) }, site.C.branches.map((b) => h('li', { class: fam(b.id) }, t(b.name))))),
      !top && h('section', { class: `who ${fam(p.branch)}` },
        h('div', { class: 'who-text' }, h('h2', {}, t(p.name)), h('p', { class: 'who-rel' }, relation(p), p.dates && `, ${t(p.dates)}`),
          words && h('p', {}, t(words)), h('p', {}, cert(p.link)),
          h('p', { class: 'actions' }, h('a', { class: 'btn btn-main ui-press ui-press--on-dark ui-focus', href: href('person', p.id) }, t(u.more).replace('{n}', nameOf(p))),
            dated && h('a', { class: 'btn btn-quiet ui-press ui-focus', href: href('explore', p.id) }, t(u.onMap)))),
        h('div', {}, h('h3', { class: 'h4' }, t(u.toRoman).replace('{n}', nameOf(p))), steps(p.id), h('p', { class: 'more' }, h('a', { class: 'ui-link ui-focus', href: href('tree') }, t(u.start))))),
      near.length > 0 && h('section', {}, h('h2', {}, t(u.close)), tiles(near)),
    ];
  }
  return { chain, term, relation, steps, view };
}
