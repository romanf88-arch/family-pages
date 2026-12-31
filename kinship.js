// Who is who: how each person is tied to Roman, and what their close relatives are to them.
// app.js hands in its helpers, so this file knows nothing about the rest of the site.
export function makeKinship(site) {
  const { h, t, href, face, people, fam, nick: nameOf } = site;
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
  // Past great-great-grandparents the word gets too long to read, so say whose parent it is and how far back.
  const relation = (p) => {
    const n = direct(p.id) ? chain(p.id).length - 1 : 0;
    return n > 4 ? `${t(p.rel)}, ${site.many(n, site.C.ui.tree.rowsBack)}` : term(p.id) || t(p.rel);
  };

  // Each step from Roman to the person, with the word for it: father, mother, mother, brother.
  const steps = (id) => h('ol', { class: 'chain' }, chain(id).map((p, i, all) =>
    h('li', { class: fam(p.branch) }, h('a', { class: 'ui-focus', href: href(p.id === 'roman' ? 'tree' : 'person', p.id === 'roman' ? '' : p.id), 'aria-current': i === all.length - 1 ? 'true' : null }, face(p),
      h('span', {}, i > 0 && h('span', { class: 'soft' }, label(p)), h('span', { class: 'chain-name' }, nameOf(p)))))));

  const last = (id) => site.C.kin[id]?.as.en.split(' ').at(-1); // husband, son, brother
  const isChild = (id) => ['son', 'daughter'].includes(last(id)); const isSpouse = (id) => ['husband', 'wife'].includes(last(id));

  // What someone near to p is to p: his wife, her daughter, their brother. The words that say how sure we are stay with it.
  function tie(p, { id }) {
    const x = people.get(id);
    const kin = site.C.kin; const u = site.C.ui.tree;
    const said = (y) => (direct(y.id) ? y.rel : kin[y.id].as);
    const man = (y) => (direct(y.id) ? y.role === 'father' : /(father|brother|husband|son|nephew)$/.test(kin[y.id].as.en));
    const say = (word, doubtful) => { // the weakest claim on the way is the one we can make
      const weak = doubtful.map((y) => u.hedges.findIndex((w) => said(y).en.toLowerCase().includes(w.en))).filter((i) => i >= 0);
      const out = (weak.length ? t(u.hedges[Math.min(...weak)]) + ' ' : '') + t(u.ties[word]); return out[0].toUpperCase() + out.slice(1);
    };
    const of = (y, a, b) => (man(y) ? a : b);
    if (kin[x.id]?.to === p.id) { const s = t(kin[x.id].as); return s[0].toUpperCase() + s.slice(1); }
    if (x.child === p.id) return say(of(x, 'father', 'mother'), [x]);
    if (x.child && x.child === kin[p.id]?.to && kin[p.id].sibling) return say(of(x, 'father', 'mother'), [p, x]); // a brother or sister has the same parents
    if (p.child === x.id) return say(of(x, 'son', 'daughter'), [p]);
    if (p.child && p.child === x.child) return p.child === 'roman' ? t(x.rel) : say(of(x, 'husband', 'wife'), [p, x]);
    if (p.child && kin[x.id]?.to === p.child) return say(of(x, 'son', 'daughter'), [p, x]); // a brother or sister of the child who leads to Roman
    if (kin[p.id]?.to !== x.id) {
      if (isSpouse(p.id) && isChild(x.id)) return say(of(x, 'son', 'daughter'), [x]);
      if (isChild(p.id) && isSpouse(x.id)) return say(of(x, 'father', 'mother'), [p]);
      return say(of(x, 'brother', 'sister'), [p, x]);
    }
    const role = last(p.id);
    return say({ husband: 'wife', wife: 'husband', father: of(x, 'son', 'daughter'), nephew: of(x, 'uncle', 'aunt'),
      son: of(x, 'father', 'mother'), daughter: of(x, 'father', 'mother'), brother: of(x, 'brother', 'sister'), sister: of(x, 'brother', 'sister') }[role], [p]);
  }
  return { chain, term, relation, steps, tie };
}
