// Who stands where in a family: everyone's generation, their closest relatives, and a drawing of one family.
// Nothing here touches the page, so tests/family.test.mjs can check it without a browser.
// `tree` is the direct line (each person with their parents), `relatives` are the others,
// and `kin` says who each of the others is tied to, and how.

export function makeFamily({ tree, relatives, kin }) {
  const all = new Map();
  (function walk(p, gen, child) {
    all.set(p.id, { p, gen, child });
    for (const x of p.parents || []) walk(x, gen + 1, p.id);
  })(tree, 0, null);
  for (const p of relatives) all.set(p.id, { p });

  const get = (id) => all.get(id)?.p;
  const direct = (id) => all.get(id)?.child !== undefined;
  const word = (id) => kin[id]?.as.en.split(' ').at(-1); // husband, sister, son
  const is = (id, ...words) => words.includes(word(id));
  const tied = (id, ...words) => relatives.filter((p) => kin[p.id].to === id && is(p.id, ...words)).map((p) => p.id);
  const uniq = (list, not) => [...new Set(list)].filter((x) => x && x !== not);

  // Roman is 0, his parents 1. A brother, sister, husband, or wife is in the same generation as the person they are tied to.
  const gen = (id) => {
    const x = all.get(id);
    return x.gen ??= gen(kin[id].to) + (is(id, 'father', 'mother') ? 1 : is(id, 'son', 'daughter', 'nephew', 'niece') ? -1 : 0);
  };

  const born = (id) => tied(id, 'son', 'daughter');
  const beside = (id) => tied(id, 'brother', 'sister');
  function partners(id) {
    const child = get(all.get(id).child);
    return uniq([...(child?.parents || []).map((p) => p.id), ...tied(id, 'husband', 'wife'), is(id, 'husband', 'wife') && kin[id].to], id);
  }
  function parents(id) {
    const own = [...(get(id).parents || []).map((p) => p.id), ...tied(id, 'father', 'mother')];
    if (own.length) return own;
    if (is(id, 'brother', 'sister')) return parents(kin[id].to);
    if (is(id, 'son', 'daughter')) return uniq([kin[id].to, ...partners(kin[id].to)]);
    return [];
  }
  function siblings(id) {
    if (is(id, 'son', 'daughter')) return uniq(born(kin[id].to), id);
    const first = is(id, 'brother', 'sister') ? kin[id].to : id;
    return uniq([first, ...beside(first)], id);
  }
  function children(id) {
    const child = all.get(id).child;
    return uniq([child, ...(child ? beside(child) : []), ...[id, ...partners(id)].flatMap(born), is(id, 'father', 'mother') && kin[id].to]);
  }
  // Relatives who are neither: a nephew, or the uncle or aunt he is tied to.
  const others = (id) => uniq([...tied(id, 'nephew', 'niece'), is(id, 'nephew', 'niece') && kin[id].to]);
  const near = (id) => ({ parents: parents(id), siblings: siblings(id), partners: partners(id), children: children(id), others: others(id) });

  // ---------- the drawing of one family ----------

  // The rows run from Roman up. `x` counts in cells, and a row never has two people closer than one cell.
  // A `bond` is a couple (or one parent) and their children, so it is what the lines are drawn from.
  // A nephew whose parent we don't know gets a cell for that parent, named “?” and his own id.
  function drawing(branch) {
    const root = [...all.values()].find((x) => x.gen === 2 && x.p.branch === branch).p;
    const rows = []; const bonds = [];
    const seat = (id, g, key) => { (rows[g] ||= []).push({ id, key }); };
    const bond = (mates, kids) => { if (mates.length > 1 || (mates.length && kids.length) || kids.length > 1) bonds.push({ parents: mates, children: kids }); };

    // One person of the direct line, their brothers and sisters on the outer side, and everyone above them.
    // `key` puts people in order from left to right, and `room` is the share of the row this person may use.
    function place(p, key, room) {
      const g = gen(p.id); const out = p.role === 'father' ? -1 : 1;
      seat(p.id, g, key);
      // Someone whose husband or wife has brothers and sisters of their own goes to the outer end, so the lines do not cross.
      const inLaws = (id) => tied(id, 'husband', 'wife').some((m) => beside(m).length);
      const blocks = [...beside(p.id).sort((a, b) => inLaws(a) - inLaws(b)), ...tied(p.id, 'nephew', 'niece').map((id) => '?' + id)];
      blocks.forEach((id, i) => {
        const at = key + out * room * (0.5 + 0.45 * (i + 1) / (blocks.length + 1)); const step = room * 0.02 / (blocks.length + 1);
        if (id[0] === '?') { seat(id, g, at); seat(id.slice(1), g - 1, at); bond([id], [id.slice(1)]); return; }
        const mates = tied(id, 'husband', 'wife'); const kids = born(id);
        [id, ...mates].forEach((x, n) => seat(x, g, at + n * step));
        kids.forEach((x, n) => seat(x, g - 1, at + n * step));
        bond([id, ...mates], kids);
        for (const m of mates) {
          const up = tied(m, 'father', 'mother'); const more = beside(m);
          up.forEach((x, n) => seat(x, g + 1, at + n * step));
          more.forEach((x, n) => seat(x, g, at + (mates.length + 1 + n) * step));
          bond(up, [m, ...more]);
        }
      });
      const mine = out < 0 ? [...blocks].reverse().concat(p.id) : [p.id, ...blocks];
      bond((p.parents || []).map((x) => x.id), mine);
      for (const x of p.parents || []) place(x, key + (x.role === 'father' ? -0.22 : 0.22) * room, room * 0.2);
    }
    const child = get(all.get(root.id).child); const mate = child.parents.find((x) => x !== root);
    place(root, 0, 1);
    seat(mate.id, 2, root.role === 'father' ? 1e-6 : -1e-6);
    const kids = beside(child.id);
    [...kids, child.id].forEach((id, i) => seat(id, 1, i * 1e-3));
    bond(root.role === 'father' ? [root.id, mate.id] : [mate.id, root.id], [...kids, child.id]);
    seat(tree.id, 0, 0); bond([child.id], [tree.id]);

    // Put each row in order, one cell apart, then move people so that children stand under their parents.
    const x = new Map();
    for (const row of rows) { row.sort((a, b) => a.key - b.key); row.forEach((c, i) => x.set(c.id, i - row.length / 2)); }
    const pair = new Set(bonds.filter((b) => b.parents.length === 2).map((b) => b.parents.join()));
    const mean = (ids) => ids.reduce((sum, id) => sum + x.get(id), 0) / ids.length;
    for (let turn = 0; turn < 400; turn++) {
      const pull = new Map();
      for (const b of bonds) {
        if (!b.parents.length || !b.children.length) continue;
        const gap = mean(b.parents) - mean(b.children);
        for (const id of b.children) pull.set(id, [...(pull.get(id) || []), gap]);
        for (const id of b.parents) pull.set(id, [...(pull.get(id) || []), -gap]);
      }
      for (const row of rows) {
        // A couple moves as one. Neighbors that would end up closer than a cell are joined and moved together.
        const units = [];
        for (const c of row) {
          const before = units.at(-1);
          if (before && pair.has([before.ids.at(-1), c.id].join())) before.ids.push(c.id); else units.push({ ids: [c.id] });
        }
        const runs = [];
        for (const u of units) {
          const pulls = u.ids.flatMap((id) => pull.get(id) || []);
          let run = { ids: u.ids, n: 1, at: x.get(u.ids[0]) + (pulls.length ? pulls.reduce((a, b) => a + b, 0) / pulls.length / 2 : 0) };
          while (runs.length && runs.at(-1).at + runs.at(-1).ids.length > run.at + 1e-9) {
            const a = runs.pop();
            run = { ids: [...a.ids, ...run.ids], n: a.n + run.n, at: (a.at * a.n + (run.at - a.ids.length) * run.n) / (a.n + run.n) };
          }
          runs.push(run);
        }
        for (const run of runs) run.ids.forEach((id, i) => x.set(id, run.at + i));
      }
    }
    const left = Math.min(...x.values());
    const at = (id) => Math.round((x.get(id) - left) * 4) / 4;
    return { cols: Math.max(...rows.flat().map((c) => at(c.id))) + 1, rows: rows.map((row, g) => ({ gen: g, cells: row.map((c) => ({ id: c.id, x: at(c.id) })) })), bonds };
  }

  return { gen, direct, near, drawing };
}
