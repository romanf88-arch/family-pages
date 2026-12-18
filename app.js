import { decrypt, fromKeyText } from './crypto.js?v=271ef30693';
import './kit.js?v=271ef30693';

const LANG = 'fp:lang';
const DRAFT = 'fp:answers';
const NOTES = 'fp:photo-notes';
const PAGES = ['story', 'family', 'tree', 'person', 'photos', 'add', 'documents', 'questions'];
const NAV = ['story', 'tree', 'photos', 'documents', 'questions'];
const INSIDE = { family: 'story', person: 'tree', add: 'photos' };
const MAX_FILES = 20;
const MAX_BYTES = 20 * 1024 * 1024;
const PIC_TYPES = /^image\/(jpeg|png|webp|gif|heic|heif|tiff)$/;

const app = document.getElementById('app');
const UI = window.BetterUI;
let C = null;
let key = null;
let lang = 'en';
let route = { page: 'story', id: '' };
let photos = [];
let batchSent = 0;
const people = new Map();

// ---------- small helpers ----------

const t = (pair) => (pair ? pair[lang] ?? pair.en : '');
const uid = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');

function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k in el && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat(Infinity)) if (kid !== null && kid !== undefined && kid !== false) el.append(kid);
  return el;
}

const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode: nothing to do */ } },
  drop(k) { try { localStorage.removeItem(k); } catch { /* same */ } },
};

const href = (page, id = '') => `#k=${key.text}/${page}${id ? '/' + id : ''}`;

function readHash() {
  const m = /^#k=([^/]*)(?:\/([\w-]+))?(?:\/([\w-]+))?/.exec(location.hash);
  return { keyText: m?.[1] || '', page: PAGES.includes(m?.[2]) ? m[2] : 'story', id: m?.[3] || '' };
}

const go = (page, id, label, cls) => h('a', { class: cls, href: href(page, id) }, label);

const many = (n, forms) => {
  const f = forms[lang];
  if (lang === 'en') return `${n} ${f[n === 1 ? 0 : 1]}`;
  const k = { one: 0, few: 1 }[new Intl.PluralRules('ru').select(n)] ?? 2;
  return `${n} ${f[k]}`;
};

const out = (s) => (!s.url ? h('span', {}, t(s.label)) :
  h('a', { class: 'ui-link ui-focus', href: s.url, target: '_blank', rel: 'noopener noreferrer' },
    t(s.label), h('span', { class: 'sr' }, ` (${t(C.ui.docs.opensNew)})`)));

const cert = (status) =>
  h('span', { class: `cert cert-${status}` }, h('span', { class: 'cert-line', 'aria-hidden': 'true' }), t(C.certainty[status].name));

const say = (text, kind = 'note') => h('p', { class: `say say-${kind}`, role: kind === 'error' ? 'alert' : 'status' }, text);

// ---------- frame ----------

function header() {
  const n = C.ui.nav;
  const pick = (l, label) =>
    h('button', { type: 'button', class: 'ui-focus', lang: l, 'aria-pressed': String(lang === l), onclick: () => setLang(l) }, label);
  const seg = h('div', { class: 'seg', role: 'group', 'aria-label': t(C.ui.language) }, pick('en', 'English'), pick('ru', 'Русский'));
  return h('header', { class: 'top' },
    h('a', { class: 'skip', href: '#main', onclick: (e) => { e.preventDefault(); document.getElementById('main')?.focus(); } }, t(C.ui.skip)),
    h('div', { class: 'wrap top-in' },
      h('nav', { 'aria-label': t(C.ui.menu) },
        NAV.map((p) => h('a', { href: href(p), class: 'ui-focus', 'aria-current': route.page === p ? 'page' : INSIDE[route.page] === p ? 'true' : null }, t(n[p])))),
      seg));
}

function footer() {
  return h('footer', { class: 'mast' },
    h('div', { class: 'wrap' },
      h('p', { class: 'mast-name' }, t(C.ui.siteName)),
      h('p', {}, t(C.ui.private)),
      h('p', {}, t(C.ui.aiNote)),
      h('p', {}, `${t(C.ui.updated)}: `, h('time', { datetime: C.updated }, niceDate(C.updated)))));
}

const niceDate = (iso) =>
  new Intl.DateTimeFormat(lang === 'ru' ? 'ru-RU' : 'en-US', { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(iso + 'T12:00:00Z'));

const pageHead = (title, intro, ...more) =>
  h('div', { class: 'head' }, h('div', { class: 'wrap' }, h('h1', { tabindex: '-1' }, title)),
    h('div', { class: 'dado' }, h('div', { class: 'wrap' }, h('p', { class: 'lead' }, intro), more)));

function certKey() {
  return h('section', { class: 'key', 'aria-label': t(C.ui.keyTitle) },
    h('h2', { class: 'h3' }, t(C.ui.keyTitle)),
    h('dl', {}, Object.keys(C.certainty).map((s) => h('div', {}, h('dt', {}, cert(s)), h('dd', {}, t(C.certainty[s].text))))));
}

// ---------- people and families ----------

const initial = (p) => [...t(p.short || p.name)][0];
// A face, or the first letter of the name when we have no photo.
const face = (p) => (p.face
  ? h('img', { class: 'face', alt: '', width: '240', height: '240', 'data-src': p.face })
  : h('span', { class: 'face face-none', 'aria-hidden': 'true' }, initial(p)));
const inFamily = (id) => [...people.values()].filter((p) => p.branch === id);
const isPhoto = (p) => !p.scan && !p.page;
const familyPhotos = (id) => C.gallery.filter((p) => isPhoto(p) && p.branch.includes(id));
const familyDocs = (id) => C.documents.filter((d) => d.branch === id);
const branchOf = (id) => C.branches.find((b) => b.id === id);
const questionsAbout = (test) => C.questionGroups.flatMap((g) => g.questions.filter((q) => test(q, g)));

const personTile = (p) =>
  h('li', {}, h('a', { class: 'tile ui-focus', href: href('person', p.id) }, face(p),
    h('span', { class: 'tile-text' }, h('span', { class: 'tile-name' }, t(p.name)), p.rel && h('span', { class: 'soft' }, t(p.rel)))));
const tiles = (list) => h('ul', { class: 'tiles' }, list.map(personTile));

function askList(list) {
  return h('ul', { class: 'asks' }, list.map((q) => {
    const pic = C.gallery.find((p) => p.id === q.photo);
    return h('li', {}, pic && shot(pic, [pic], 'shot shot-small'),
      h('div', { class: 'ask-text' }, h('p', { class: 'ask-q' }, t(q.q)), q.why && h('p', { class: 'soft' }, t(q.why))),
      h('a', { class: 'btn btn-quiet btn-small ui-press ui-focus', href: href('questions', q.id) }, t(C.ui.answer), h('span', { class: 'sr' }, ': ' + t(q.q))));
  }));
}

const docList = (list) =>
  h('ul', { class: 'asks doclist' }, list.map((d) => {
    const pics = photosById(d.photos);
    return h('li', {}, pics[0] && shot(pics[0], pics, 'shot shot-small'),
      h('div', { class: 'ask-text' }, h('p', {}, go('documents', d.id, t(d.title), 'ui-link ui-focus')), h('p', { class: 'soft' }, t(d.kind))), cert(d.status));
  }));

// What happened when. Each line links to the records behind it.
const timeline = (list) =>
  h('ol', { class: 'line' }, list.map((e) =>
    h('li', { class: `on-${e.status}` },
      h('div', { class: 'line-text' }, h('p', { class: 'when' }, t(e.when)), h('p', {}, t(e.text)), cert(e.status),
        e.docs.length > 0 && h('p', { class: 'soft' }, t(C.ui.family.source) + ': ', e.docs.map((id, i) => [i > 0 && ', ', go('documents', id, t(C.documents.find((d) => d.id === id).title), 'ui-link ui-focus')]))),
      shots(e.photos))));
const eventLines = (list) =>
  h('ul', { class: 'plain dates-list' }, list.map((e) => h('li', {}, h('strong', {}, t(e.when)), ' ', t(e.text))));

// ---------- story ----------

function storyPage() {
  const x = C.hero;
  const n = C.ui.counts;
  return [
    h('div', { class: 'head head-home' },
      h('div', { class: 'wrap' }, h('h1', { tabindex: '-1' }, t(x.title)),
        h('ul', { class: 'wall' }, x.wall.map((id) => people.get(id)).map((p) =>
          h('li', {}, h('a', { class: 'ui-focus', href: href('person', p.id) }, face(p), h('span', {}, t(p.short || p.name))))))),
      h('div', { class: 'dado' }, h('div', { class: 'wrap' },
        h('p', { class: 'lead' }, t(x.lead)),
        h('p', { class: 'actions' },
          go('questions', '', t(x.primary), 'btn btn-main ui-press ui-press--on-dark ui-focus'),
          go('add', '', t(x.secondary), 'btn btn-line ui-press ui-press--on-dark ui-focus'))))),
    h('div', { class: 'wrap flow' },
      h('section', {}, h('h2', {}, t(C.familiesTitle)),
        h('ul', { class: 'doors' }, C.branches.map((b) => {
          const some = inFamily(b.id);
          const faces = some.filter((p) => p.face);
          return h('li', {}, h('a', { class: 'door ui-focus', href: href('family', b.id) },
            faces.length > 0 && h('span', { class: 'door-faces' }, faces.slice(0, 4).map(face)),
            h('span', { class: 'door-name' }, t(b.name)), h('span', {}, t(b.who)),
            h('span', { class: 'soft' }, [[some, n.people], [familyPhotos(b.id), n.photos], [familyDocs(b.id), n.records]].filter(([list]) => list.length).map(([list, forms]) => many(list.length, forms)).join(', '))));
        }))),
      h('section', {},
        h('h2', {}, t(C.findsTitle)),
        h('div', { class: 'mosaic' }, C.finds.map((f) => {
          const pic = C.gallery.find((p) => p.id === f.photo);
          return h('article', { class: f.size === 'large' ? 'find find-big' : 'find' },
            pic && shot(pic, [pic]),
            h('div', { class: 'find-text' }, cert(f.status), h('h3', {}, t(f.title)), h('p', {}, t(f.text)),
              h('p', { class: 'more' }, go('documents', f.doc, t(C.ui.seeDocument), 'ui-link ui-focus'))));
        }))),
      h('section', {}, h('h2', {}, t(C.askTitle)), askList(C.askFirst.map((id) => questionsAbout((q) => q.id === id)[0])),
        h('p', { class: 'actions' }, go('questions', '', t(C.ui.allQuestions), 'btn btn-main ui-press ui-press--on-dark ui-focus'))),
      certKey()),
  ];
}

// ---------- one family ----------

function familyPage() {
  const b = branchOf(route.id) || C.branches[0];
  const u = C.ui.family;
  const pics = familyPhotos(b.id);
  return [
    pageHead(t(b.name), t(b.who)),
    h('div', { class: 'wrap flow' },
      h('nav', { class: 'switch', 'aria-label': t(u.switcher) }, C.branches.map((x) =>
        h('a', { href: href('family', x.id), class: 'ui-focus', 'aria-current': x === b ? 'page' : null }, t(x.name)))),
      h('section', { class: 'reading' }, b.paragraphs.map((p) => h('p', {}, t(p))),
        h('p', { class: 'next' }, h('strong', {}, t(C.ui.stillMissing) + ': '), t(b.next))),
      h('section', {}, h('h2', {}, t(u.people)), tiles(inFamily(b.id))),
      h('section', {}, h('h2', {}, t(u.timeline)), timeline(C.events.filter((e) => e.main && e.branch.includes(b.id)))),
      h('section', {}, h('h2', {}, t(u.photos)),
        pics.length
          ? [h('ul', { class: 'strip' }, pics.slice(0, 8).map((p) => h('li', {}, shot(p, pics)))),
            h('p', { class: 'actions' }, go('photos', 'family-' + b.id, t(u.allPhotos), 'btn btn-quiet ui-press ui-focus'))]
          : [h('p', {}, t(u.noPhotos)), h('p', { class: 'actions' }, go('add', '', t(C.ui.photos.add), 'btn btn-quiet ui-press ui-focus'))]),
      h('section', {}, h('h2', {}, t(u.records)), docList(familyDocs(b.id)),
        h('p', { class: 'actions' }, go('documents', 'family-' + b.id, t(u.allRecords), 'btn btn-quiet ui-press ui-focus'))),
      h('section', {}, h('h2', {}, t(u.ask)), askList(questionsAbout((q, g) => g.branch === b.id)))),
  ];
}

// ---------- tree ----------

function personItem(p, top, next) {
  const u = C.ui.tree;
  return h('li', { class: top ? 'root' : `on-${p.link}${next ? ' then-' + next.link : ''}` },
    h('div', { class: 'person' }, face(p),
      h('div', { class: 'person-text' },
        p.role && h('p', { class: 'role' }, t(p.role === 'mother' ? u.motherOf : u.fatherOf)),
        h('p', { class: 'name' }, top ? t(p.name) : h('a', { href: href('person', p.id), class: 'ui-focus' }, t(p.name))),
        p.dates && h('p', { class: 'dates' }, t(p.dates)),
        p.link && cert(p.link))),
    p.parents && h('ul', {}, p.parents.map((x, i, all) => personItem(x, false, all[i + 1]))));
}

function treePage() {
  const u = C.ui.tree;
  return [pageHead(t(u.title), t(u.intro)), h('div', { class: 'wrap flow' }, certKey(), h('ul', { class: 'tree' }, personItem(C.tree, true)))];
}

// ---------- one person ----------

function personPage() {
  const p = people.get(route.id);
  if (!p || p.id === 'roman') return treePage();
  const u = C.ui.person;
  const child = people.get(p.child);
  const pics = C.gallery.filter((x) => isPhoto(x) && x.people?.includes(p.id));
  const life = C.events.filter((e) => e.people.includes(p.id));
  const bio = C.lives[p.id] || (p.note ? [p.note] : []);
  const docs = C.documents.filter((d) => d.people?.includes(p.id) || d.id === p.doc);
  const asks = questionsAbout((q) => q.about?.includes(p.id));
  const b = branchOf(p.branch);
  return [
    pageHead(t(p.name), [t(p.rel), p.dates && t(p.dates)].filter(Boolean).join(', ')),
    h('div', { class: 'wrap flow' },
      h('p', { class: 'back' }, go('tree', '', t(u.back), 'ui-link ui-focus'), go('family', b.id, t(b.name), 'ui-link ui-focus')),
      h('section', { class: 'bio' }, face(p),
        h('div', { class: 'reading' }, bio.map((x) => h('p', {}, t(x))),
          h('p', { class: 'know' }, h('strong', {}, t(u.know) + ': '), cert(p.link)),
          p.proof && h('p', { class: 'next' }, h('strong', {}, t(C.ui.tree.proof) + ': '), t(p.proof)))),
      (p.parents || (child && child.id !== 'roman')) && h('div', { class: 'kin' },
        p.parents && h('section', {}, h('h2', {}, t(u.parents)), tiles(p.parents)),
        child && child.id !== 'roman' && h('section', {}, h('h2', {}, t(u.children)), tiles([child]))),
      life.length > 0 && h('section', {}, h('h2', {}, t(u.life)), timeline(life)),
      pics.length > 0 && h('section', {}, h('h2', {}, t(C.ui.family.photos)), gallery(pics)),
      docs.length > 0 && h('section', {}, h('h2', {}, t(C.ui.family.records)), docList(docs)),
      asks.length > 0 && h('section', {}, h('h2', {}, t(u.ask)), askList(asks))),
  ];
}

// ---------- documents ----------

let docFilter = 'all';
const familyIn = (id) => (id?.startsWith('family-') && branchOf(id.slice(7)) ? id.slice(7) : null);

function recordBody(d) {
  const u = C.ui.docs;
  const native = d.lang === lang;
  const oLang = { lang: d.lang };
  if (d.text) {
    const col = (title, paras, attrs) => h('div', {}, h('h4', {}, title), paras.map((p) => h('p', attrs, p)));
    return h('div', { class: native ? 'texts one' : 'texts' },
      col(t(u.original), d.text.orig, oLang), !native && col(t(u.translation), d.text[lang], {}));
  }
  if (!d.rows) return null;
  return h('table', { class: native ? 'rec one' : 'rec' },
    h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, h('span', { class: 'sr' }, t(u.field))),
      h('th', { scope: 'col' }, t(u.original)), !native && h('th', { scope: 'col' }, t(u.translation)))),
    h('tbody', {}, d.rows.map((r) => h('tr', {},
      h('th', { scope: 'row' }, r.label[lang]),
      h('td', { ...oLang, 'data-h': t(u.original) }, r.value.orig),
      !native && h('td', { 'data-h': t(u.translation) }, r.value[lang])))));
}

function recordFold(d, open) {
  const body = recordBody(d);
  return body && h('details', { class: 'ui-disclosure fold', open },
    h('summary', { class: 'ui-focus' }, t(d.lang === lang ? C.ui.docs.openSame : C.ui.docs.open), h('span', { class: 'ui-chevron', 'aria-hidden': 'true' })), body);
}

function docsPage() {
  const u = C.ui.docs;
  docFilter = familyIn(route.id) || docFilter;
  const list = h('div', { class: 'docs' });
  const fill = () => {
    list.replaceChildren(...C.branches.flatMap((b) => familyDocs(b.id)).filter((d) => docFilter === 'all' || d.branch === docFilter).map((d) =>
      h('article', { class: 'doc', id: 'd-' + d.id },
        h('div', { class: 'doc-top' }, cert(d.status), h('p', { class: 'soft' }, `${t(d.kind)}, ${t(u.langs[d.lang])}`)),
        h('h2', { tabindex: '-1' }, t(d.title)),
        proofs(d.photos),
        h('h3', { class: 'h4' }, t(u.shows)), h('p', {}, t(d.shows)),
        recordFold(d, route.id === d.id),
        usedIn((e) => e.docs.includes(d.id), u.timeline),
        d.missing && [h('h3', { class: 'h4' }, t(u.missing)), h('p', {}, t(d.missing))],
        h('h3', { class: 'h4' }, t(u.source)),
        h('ul', { class: 'plain' }, d.sources.map((s) => h('li', {}, out(s)))),
        h('p', { class: 'soft' }, `${t(u.checked)}: ${t(d.checked)}`))));
    wake(list);
  };
  const btn = (id, label) => h('button', { type: 'button', class: 'ui-focus', 'aria-pressed': String(docFilter === id), onclick: (e) => {
    docFilter = id;
    for (const b of e.currentTarget.parentNode.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b === e.currentTarget));
    fill();
  } }, label);
  fill();
  return [pageHead(t(u.title), t(u.intro)),
    h('div', { class: 'wrap flow' },
      h('div', { class: 'seg seg-wide', role: 'group', 'aria-label': t(u.title) }, btn('all', t(u.all)), C.branches.map((b) => btn(b.id, t(b.name)))),
      list,
      h('section', {}, h('h2', {}, t(u.ruledOut)), h('ul', { class: 'bul' }, C.ruledOut.map((x) => h('li', {}, t(x))))))];
}

// ---------- sending ----------

async function post(payload) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 120000);
  try {
    const res = await fetch(C.endpoint, {
      method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ ...payload, token: C.token }), signal: ctl.signal,
    });
    const body = await res.json();
    if (!body.ok) throw new Error(body.error || 'refused');
  } finally {
    clearTimeout(timer);
  }
}

// ---------- questions ----------

const emptyDraft = () => ({ name: '', answers: {}, sendId: uid() });
function readDraft() {
  try {
    const d = JSON.parse(store.get(DRAFT));
    if (d && typeof d.answers === 'object') return { ...emptyDraft(), ...d };
  } catch { /* damaged draft: start again */ }
  return emptyDraft();
}

function questionsPage() {
  const u = C.ui.form;
  const draft = readDraft();
  let busy = false;
  const all = C.questionGroups.flatMap((g) => g.questions);
  const filled = () => all.filter((q) => (draft.answers[q.id] || '').trim());
  const save = () => { draft.sendId = uid(); store.set(DRAFT, JSON.stringify(draft)); };
  const counters = [];
  const count = h('span', { class: 'count' });
  const refresh = () => {
    counters.forEach((f) => f());
    count.textContent = `${filled().length} / ${all.length} ${t(u.answered)}`;
  };

  const name = h('input', { id: 'who', type: 'text', autocomplete: 'name', class: 'field ui-field', maxlength: '120', value: draft.name,
    oninput: (e) => { draft.name = e.target.value; save(); nameErr.hidden = true; e.target.removeAttribute('aria-invalid'); } });
  const nameErr = h('p', { class: 'say say-error', id: 'who-err', hidden: true }, t(u.needName));
  name.setAttribute('aria-describedby', 'who-err');

  const groups = C.questionGroups.map((g, i) => {
    const num = h('span', { class: 'soft' });
    counters.push(() => {
      const n = g.questions.filter((q) => (draft.answers[q.id] || '').trim()).length;
      num.textContent = `${n} / ${g.questions.length}`;
    });
    return h('details', { class: 'ui-disclosure group', open: i === 0 || g.questions.some((q) => q.id === route.id || draft.answers[q.id]) },
      h('summary', { class: 'ui-focus' }, h('h2', { class: 'h3' }, t(g.title)), num, h('span', { class: 'ui-chevron', 'aria-hidden': 'true' })),
      h('div', { class: 'group-in' }, g.questions.map((q) => {
        const box = h('textarea', { id: 'q-' + q.id, class: 'field ui-field', rows: '2', maxlength: '8000', 'aria-describedby': q.why ? 'w-' + q.id : null,
          oninput: (e) => { draft.answers[q.id] = e.target.value; save(); grow(e.target); refresh(); msg.replaceChildren(); } });
        box.value = draft.answers[q.id] || '';
        const pic = C.gallery.find((p) => p.id === q.photo);
        return h('div', { class: 'q' }, h('label', { for: 'q-' + q.id }, t(q.q)),
          q.why && h('p', { class: 'soft', id: 'w-' + q.id }, `${t(u.why)}: ${t(q.why)}`),
          pic ? h('div', { class: 'q-pic' }, shot(pic, [pic], 'shot shot-small'), box) : box);
      })));
  });

  const asText = () => [`${t(u.name)}: ${draft.name}`, '', ...filled().flatMap((q) => [t(q.q), draft.answers[q.id].trim(), ''])].join('\n');
  const msg = h('div', { class: 'msg', 'aria-live': 'polite' });
  const copyBtn = () => h('button', { type: 'button', class: 'btn btn-quiet ui-press ui-focus', onclick: async (e) => {
    const b = e.currentTarget;
    try {
      await navigator.clipboard.writeText(asText());
      b.textContent = t(u.copied);
      setTimeout(() => { b.textContent = t(u.copy); }, 2500);
    } catch {
      const area = h('textarea', { class: 'field', rows: '8', readonly: true });
      area.value = asText();
      msg.append(say(t(u.copyFailed)), area);
      area.select();
    }
  } }, t(u.copy));

  const send = h('button', { type: 'submit', class: 'btn btn-main ui-press ui-press--on-dark ui-focus' }, t(u.send));
  const form = h('form', { novalidate: true, class: 'form', onsubmit: async (e) => {
    e.preventDefault();
    if (busy) return;
    msg.replaceChildren();
    if (!draft.name.trim()) {
      nameErr.hidden = false; name.setAttribute('aria-invalid', 'true'); name.focus(); UI?.shake?.(name);
      return;
    }
    if (!filled().length) { msg.replaceChildren(say(t(u.needAnswer), 'error')); return; }
    if (!C.endpoint) { msg.replaceChildren(say(t(u.off)), copyBtn()); return; }
    busy = true; send.disabled = true; send.textContent = t(u.sending) + '…';
    try {
      await post({ type: 'answers', id: draft.sendId, name: draft.name.trim(), lang,
        answers: filled().map((q) => ({ id: q.id, question: q.q.en, answer: draft.answers[q.id].trim() })) });
      store.set(DRAFT, JSON.stringify({ ...emptyDraft(), name: draft.name }));
      const done = h('div', { class: 'done' }, h('h2', { tabindex: '-1' }, t(u.sentTitle)), h('p', {}, t(u.sentText)),
        h('p', { class: 'actions' },
          h('button', { type: 'button', class: 'btn btn-main ui-press ui-press--on-dark ui-focus', onclick: () => render(true) }, t(u.more)),
          go('add', '', t(u.addPhotos), 'btn btn-quiet ui-press ui-focus')));
      form.replaceWith(done);
      done.querySelector('h2').focus();
    } catch {
      msg.replaceChildren(say(t(u.failed), 'error'), copyBtn());
    } finally {
      busy = false; send.disabled = false; send.textContent = t(u.send);
    }
  } },
  !C.endpoint && say(t(u.off)),
  h('div', { class: 'q' }, h('label', { for: 'who' }, t(u.name)), name, nameErr),
  groups,
  h('div', { class: 'bar' }, h('div', { class: 'bar-in' }, h('p', {}, count, h('span', { class: 'soft' }, t(u.saved))), send), msg));
  refresh();
  setTimeout(() => form.querySelectorAll('textarea').forEach(grow));
  return [pageHead(t(u.title), t(u.intro)), h('div', { class: 'wrap flow narrow' }, form)];
}

function grow(el) {
  if (!el.value) { el.style.height = ''; return; }
  el.style.height = 'auto';
  el.style.height = el.scrollHeight + 4 + 'px';
}

// ---------- adding photos ----------

async function prepare(file) {
  if (file.type === 'application/pdf') return { mime: file.type, blob: file };
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const k = Math.min(1, 2600 / Math.max(bmp.width, bmp.height));
    const c = h('canvas', { width: Math.round(bmp.width * k), height: Math.round(bmp.height * k) });
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close();
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.9));
    if (blob) return { mime: 'image/jpeg', blob };
  } catch { /* a format this browser cannot open: send the file as it is */ }
  return { mime: file.type || 'image/heic', blob: file };
}

const toBase64 = (blob) => new Promise((ok, no) => {
  const r = new FileReader();
  r.onload = () => ok(String(r.result).split(',')[1]);
  r.onerror = () => no(r.error);
  r.readAsDataURL(blob);
});

const isPic = (f) => PIC_TYPES.test(f.type) || f.type === 'application/pdf' || (!f.type && /\.(heic|heif|jpe?g|png)$/i.test(f.name));

function addPage() {
  const u = C.ui.photos;
  const draft = readDraft();
  let busy = false;
  const msg = h('div', { class: 'msg', 'aria-live': 'polite' });
  const list = h('ul', { class: 'picks' });
  const name = h('input', { id: 'pwho', type: 'text', autocomplete: 'name', class: 'field ui-field', maxlength: '120', value: draft.name,
    oninput: (e) => { const d = readDraft(); d.name = e.target.value; store.set(DRAFT, JSON.stringify(d)); } });

  const add = (files) => {
    const notes = [];
    for (const f of files) {
      if (!isPic(f)) { notes.push(`${t(u.wrongType)} ${f.name}`); continue; }
      if (f.size > MAX_BYTES) { notes.push(`${t(u.tooBig)} ${f.name}`); continue; }
      if (photos.length >= MAX_FILES) { notes.push(t(u.tooMany)); break; }
      photos.push({ id: uid(), file: f, who: '', url: URL.createObjectURL(f) });
    }
    msg.replaceChildren(...notes.map((n) => say(n, 'error')));
    draw();
  };

  const row = (p) => {
    const box = h('textarea', { id: 'who-' + p.id, class: 'field ui-field', rows: '4', maxlength: '2000', 'aria-describedby': 'guide-' + p.id,
      oninput: (e) => { p.who = e.target.value; e.target.removeAttribute('aria-invalid'); grow(e.target); } });
    box.value = p.who;
    const thumb = h('img', { src: p.url, alt: '', class: 'thumb' });
    thumb.addEventListener('error', () => thumb.replaceWith(h('span', { class: 'thumb thumb-file' }, p.file.name.split('.').pop().toUpperCase())), { once: true });
    return h('li', { class: 'pick' },
      h('div', { class: 'pick-pic' }, thumb,
        h('button', { type: 'button', class: 'btn btn-quiet btn-small ui-press ui-focus', onclick: () => {
          URL.revokeObjectURL(p.url); photos = photos.filter((x) => x !== p); draw(); input.focus();
        } }, t(u.remove), h('span', { class: 'sr' }, ' ' + p.file.name))),
      h('div', { class: 'pick-text q' }, h('label', { for: box.id }, t(u.tell)), h('p', { class: 'soft', id: 'guide-' + p.id }, t(u.guide)), box));
  };
  const draw = () => { list.replaceChildren(...photos.map(row)); send.hidden = !photos.length; whoBox.hidden = !photos.length; };

  const input = h('input', { type: 'file', id: 'pick', multiple: true, accept: 'image/*,application/pdf,.heic,.heif', class: 'sr',
    onchange: (e) => { add([...e.target.files]); e.target.value = ''; } });
  const zone = h('div', { class: 'zone' },
    h('p', { class: 'zone-text' }, h('span', { class: 'only-mouse' }, t(u.drop) + ' '), h('span', { class: 'zone-now' }, t(u.dropNow))),
    input, h('label', { for: 'pick', class: 'btn btn-main ui-press ui-press--on-dark' }, t(u.choose)),
    h('p', { class: 'zone-after' }, t(u.after)),
    h('p', { class: 'soft' }, t(u.limits)));

  const whoBox = h('div', { class: 'q', hidden: true }, h('label', { for: 'pwho' }, t(C.ui.form.name)), name);
  const send = h('button', { type: 'submit', class: 'btn btn-main ui-press ui-press--on-dark ui-focus', hidden: true }, t(u.send));

  const form = h('form', { novalidate: true, class: 'form', onsubmit: async (e) => {
    e.preventDefault();
    if (busy) return;
    msg.replaceChildren();
    if (!photos.length) { msg.replaceChildren(say(t(u.needPhoto), 'error')); return; }
    if (!name.value.trim()) { msg.replaceChildren(say(t(C.ui.form.needName), 'error')); name.focus(); return; }
    const blank = photos.find((p) => !p.who.trim());
    if (blank) {
      const el = document.getElementById('who-' + blank.id);
      el.setAttribute('aria-invalid', 'true'); msg.replaceChildren(say(t(u.needCaption), 'error')); el.focus();
      return;
    }
    busy = true; send.disabled = true;
    const queue = [...photos];
    const batch = uid();
    let failed = 0;
    batchSent = 0;
    for (const [i, p] of queue.entries()) {
      send.textContent = t(u.sendingOf).replace('{n}', i + 1).replace('{total}', queue.length);
      try {
        const ready = await prepare(p.file);
        await post({ type: 'photo', id: p.id, batch, total: queue.length, name: name.value.trim(), who: p.who, where: '', when: '',
          file: p.file.name, mime: ready.mime, body: await toBase64(ready.blob) });
        URL.revokeObjectURL(p.url);
        photos = photos.filter((x) => x !== p);
        batchSent++;
      } catch { failed++; }
    }
    busy = false; send.disabled = false; send.textContent = t(u.send);
    draw();
    if (failed) { msg.replaceChildren(say(t(u.failed), 'error')); return; }
    const done = h('div', { class: 'done' }, h('h2', { tabindex: '-1' }, t(u.sentTitle)), h('p', {}, t(u.sentText)),
      h('p', { class: 'actions' }, h('button', { type: 'button', class: 'btn btn-main ui-press ui-press--on-dark ui-focus', onclick: () => render(true) }, t(u.again))));
    form.replaceWith(done);
    done.querySelector('h2').focus();
  } }, C.endpoint ? [zone, msg, whoBox, list, send] : say(t(u.off)));
  form.addPhotos = C.endpoint ? add : null;
  form.id = 'photo-form';
  draw();

  return [pageHead(t(u.title), t(u.intro)), h('div', { class: 'wrap flow narrow' }, form)];
}

// ---------- pictures ----------

const picCache = new Map();
function loadPic(file) {
  if (!picCache.has(file)) {
    const job = fetch(file).then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.arrayBuffer(); })
      .then((b) => decrypt(new Uint8Array(b), key.bytes)).then((b) => URL.createObjectURL(new Blob([b], { type: 'image/jpeg' })));
    job.catch(() => picCache.delete(file));
    picCache.set(file, job);
  }
  return picCache.get(file);
}
// Pictures wait in data-src until they are close to the screen.
function fetchInto(img) {
  const file = img.dataset.src;
  if (!file) return;
  delete img.dataset.src;
  loadPic(file).then((src) => { img.src = src; }).catch(() => { img.classList.add('lost'); });
}
const near = new IntersectionObserver((list) => {
  for (const x of list) if (x.isIntersecting) { near.unobserve(x.target); fetchInto(x.target); }
}, { rootMargin: '600px' });
const wake = (root) => root.querySelectorAll('img[data-src]').forEach((img) => near.observe(img));

const photosById = (ids = []) => ids.map((id) => C.gallery.find((p) => p.id === id)).filter(Boolean);
// Keeps the right space for a picture before it arrives.
const shaped = (img, p) => { img.style.aspectRatio = `${p.w} / ${p.h}`; return img; };
// A picture that opens the viewer. `list` is what Next and Previous go through.
const shot = (p, list, cls = 'shot') =>
  h('button', { type: 'button', class: `${cls} ui-focus ${p.w > p.h * 1.05 ? 'wide' : 'tall'}`, 'aria-label': `${t(C.ui.photos.larger)}: ${t(p.alt)}`, onclick: () => openViewer(list, p) },
    shaped(h('img', { alt: '', width: String(p.w), height: String(p.h), 'data-src': p.thumb }), p));
const photoCard = (p, list) =>
  h('li', { class: 'card', id: 'p-' + p.id }, shot(p, list), h('p', {}, t(p.caption)), p.when && h('p', { class: 'soft' }, t(p.when)));
const gallery = (list) => h('ul', { class: 'gallery' }, list.map((p) => photoCard(p, list)));
const shots = (ids) => {
  const list = photosById(ids);
  return list.length ? h('ul', { class: 'shots' }, list.map((p) => h('li', {}, shot(p, list)))) : null;
};

// Scans and photos of a record, with a word on what each one is.
const proofs = (ids) => {
  const list = photosById(ids);
  return list.length ? h('ul', { class: 'proofs' }, list.map((p) => h('li', {}, shot(p, list), h('p', { class: 'soft' }, t(p.caption))))) : null;
};
const usedIn = (test, title) => {
  const list = C.events.filter(test);
  return list.length > 0 && h('div', {}, h('h3', { class: 'h4' }, t(title)), eventLines(list));
};

let photoFilter = 'all';

function photosPage() {
  const u = C.ui.photos;
  const all = C.gallery.filter(isPhoto);
  const pages = C.gallery.filter((p) => p.page);
  photoFilter = ['unknown', 'pages'].includes(route.id) ? route.id : familyIn(route.id) || photoFilter;
  const body = h('div', { class: 'eras' });
  const fill = () => {
    const list = photoFilter === 'all' ? all : photoFilter === 'pages' ? [] : photoFilter === 'unknown' ? all.filter((p) => p.ask) : familyPhotos(photoFilter);
    const groups = C.eras.map((x) => [x, list.filter((p) => p.era === x.id)]).filter(([, some]) => some.length);
    const sheets = ['all', 'pages'].includes(photoFilter) ? pages : pages.filter((p) => p.branch.includes(photoFilter));
    const parts = [...groups.map(([x, some]) => ({ name: t(x.name), some, list })), ...(sheets.length ? [{ name: t(u.pages), note: t(u.pagesIntro), some: sheets, list: sheets }] : [])];
    body.replaceChildren(...[
      photoFilter === 'unknown' && h('p', {}, t(u.unknownIntro)),
      parts.length > 1 && h('nav', { class: 'jump', 'aria-label': t(u.jump) }, h('span', { class: 'soft' }, t(u.jump) + ':'), parts.map((x, i) =>
        h('button', { type: 'button', class: 'ui-link ui-focus', onclick: () => { const to = document.getElementById('part-' + i); to.scrollIntoView(); to.focus({ preventScroll: true }); } }, x.name))),
      parts.map((x, i) => h('section', {}, h('h2', { id: 'part-' + i, tabindex: '-1' }, x.name), x.note && h('p', {}, x.note), h('ul', { class: 'gallery' }, x.some.map((p) => photoCard(p, x.list))))),
      !parts.length && h('p', {}, t(u.none)),
    ].flat().filter(Boolean));
    wake(body);
  };
  const pick = (id, label) => h('button', { type: 'button', class: 'ui-focus', 'aria-pressed': String(photoFilter === id), onclick: (e) => {
    photoFilter = id;
    for (const b of e.currentTarget.parentNode.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b === e.currentTarget));
    history.replaceState(null, '', href('photos', id === 'all' ? '' : ['unknown', 'pages'].includes(id) ? id : 'family-' + id));
    route.id = '';
    fill();
  } }, label);
  fill();
  return [
    pageHead(t(u.galleryHead), t(u.galleryIntro), h('p', { class: 'actions' }, go('add', '', t(u.add), 'btn btn-main ui-press ui-press--on-dark ui-focus'))),
    h('div', { class: 'wrap flow' },
      h('div', { class: 'seg seg-wide', role: 'group', 'aria-label': t(u.filter) },
        pick('all', t(u.all)), C.branches.filter((b) => familyPhotos(b.id).length).map((b) => pick(b.id, t(b.name))), pick('unknown', t(u.unknown)), pick('pages', t(u.pages))),
      body),
  ];
}

// ---------- the photo viewer ----------

const readNotes = () => { try { return JSON.parse(store.get(NOTES)) || {}; } catch { return {}; } };

function noteForm(p) {
  const u = C.ui.photos;
  const note = readNotes()[p.id] || { text: '', sendId: uid() };
  const keep = () => {
    const all = readNotes();
    if (note.text.trim()) all[p.id] = note; else delete all[p.id];
    store.set(NOTES, JSON.stringify(all));
  };
  let busy = false;
  const msg = h('div', { class: 'msg', 'aria-live': 'polite' });
  const box = h('textarea', { id: 'note', class: 'field ui-field', rows: '3', maxlength: '4000', 'aria-describedby': 'note-guide',
    oninput: (e) => { note.text = e.target.value; note.sendId = uid(); keep(); msg.replaceChildren(); } });
  box.value = note.text;
  const name = h('input', { id: 'note-who', type: 'text', autocomplete: 'name', class: 'field ui-field', maxlength: '120', value: readDraft().name,
    oninput: (e) => { const d = readDraft(); d.name = e.target.value; store.set(DRAFT, JSON.stringify(d)); } });
  const send = h('button', { type: 'submit', class: 'btn btn-main ui-press ui-press--on-dark ui-focus' }, t(u.sendNote));
  const form = h('form', { novalidate: true, class: 'note', onsubmit: async (e) => {
    e.preventDefault();
    if (busy) return;
    if (!note.text.trim()) { msg.replaceChildren(say(t(u.noteEmpty), 'error')); box.focus(); return; }
    if (!name.value.trim()) { msg.replaceChildren(say(t(C.ui.form.needName), 'error')); name.focus(); return; }
    if (!C.endpoint) { msg.replaceChildren(say(t(u.off))); return; }
    busy = true; send.disabled = true; send.textContent = t(C.ui.form.sending) + '…';
    try {
      await post({ type: 'answers', id: note.sendId, name: name.value.trim(), lang,
        answers: [{ id: 'photo-' + p.id, question: 'Photo: ' + p.caption.en, answer: note.text.trim() }] });
      note.text = '';
      keep();
      const done = say(t(u.noteSent));
      done.tabIndex = -1;
      form.replaceWith(done);
      done.focus();
    } catch { msg.replaceChildren(say(t(u.noteFailed), 'error')); }
    busy = false; send.disabled = false; send.textContent = t(u.sendNote);
  } },
  h('div', { class: 'q' }, h('label', { for: 'note' }, t(u.know)), h('p', { class: 'soft', id: 'note-guide' }, t(u.guide)), box),
  h('div', { class: 'q' }, h('label', { for: 'note-who' }, t(C.ui.form.name)), name), msg, send);
  return form;
}

let viewer = null;
function closeViewer() { const box = viewer; viewer = null; if (box?.open) box.close(); }

function openViewer(list, first) {
  const u = C.ui.photos;
  closeViewer();
  let at = list.indexOf(first);
  const onPhotos = route.page === 'photos';
  const back = /\/photos\/(unknown|pages|family-[\w-]+)$/.test(location.hash) ? location.hash : href('photos');
  const inside = h('div', { class: 'view-in' });
  const box = h('dialog', { class: 'view', 'aria-label': t(u.galleryHead) }, inside);
  const arrow = (d, cls, label) => h('button', { type: 'button', class: `btn btn-quiet btn-small ui-press ui-focus ${cls}`, 'aria-label': t(label),
    onclick: () => { step(d); inside.querySelector('.' + cls).focus(); } }, h('span', { class: d < 0 ? 'ui-chevron to-left' : 'ui-chevron', 'aria-hidden': 'true' }));
  const step = (d) => { at = (at + d + list.length) % list.length; draw(); };
  const draw = () => {
    const p = list[at];
    const w = p.written;
    const docs = C.documents.filter((d) => d.photos?.includes(p.id));
    const say2 = (text, x) => t(text).replace('{a}', t(C.albums[x.album])).replace('{n}', x.n);
    const sheet = (x) => C.gallery.find((s) => s.page && s.from.album === x.album && s.from.n === x.n);
    const paper = (x) => { const s = !p.page && sheet(x); return s && [' ', h('button', { type: 'button', class: 'ui-link ui-focus', onclick: () => openViewer(C.gallery.filter((q) => q.page && q.from.album === x.album), s) }, t(u.wholePage))]; };
    const cut = photosById(p.parts);
    const shown = (p.people || []).map((id) => people.get(id)).filter(Boolean);
    const big = shaped(h('img', { alt: t(p.alt), width: String(p.w), height: String(p.h), class: 'view-pic' }), p);
    loadPic(p.thumb).then((src) => { if (!big.src) big.src = src; }).catch(() => {});
    loadPic(p.file).then((src) => { big.src = src; }).catch(() => big.classList.add('lost'));
    inside.replaceChildren(
      h('div', { class: 'view-bar' },
        list.length > 1 ? h('div', { class: 'view-steps' }, arrow(-1, 'view-prev', u.prev),
          h('p', { 'aria-live': 'polite' }, t(u.of).replace('{n}', at + 1).replace('{total}', list.length)), arrow(1, 'view-next', u.next)) : h('span'),
        h('button', { type: 'button', class: 'btn btn-quiet btn-small ui-press ui-focus view-close', onclick: () => box.close() }, t(u.close))),
      h('div', { class: 'view-body' },
        h('div', { class: 'view-frame' }, big),
        h('div', { class: 'view-text' },
          h('h2', { class: 'h3' }, t(p.caption)), p.when && h('p', { class: 'soft' }, t(p.when)), !p.page && cert(p.status),
          w && h('div', {}, h('h3', { class: 'h4' }, t(u.written)), h('p', { class: 'written', lang: w.lang }, w.orig), w[lang] !== w.orig && h('p', {}, w[lang])),
          p.adds && h('div', {}, !p.page && h('h3', { class: 'h4' }, t(u.adds)), h('p', {}, t(p.adds))),
          cut.length > 0 && h('div', {}, h('h3', { class: 'h4' }, t(u.parts)), h('ul', { class: 'parts' }, cut.map((x) => h('li', {}, shot(x, cut, 'shot shot-small'))))),
          usedIn((e) => e.photos.includes(p.id), u.inTimeline),
          shown.length > 0 && h('div', {}, h('h3', { class: 'h4' }, t(p.scan ? u.about : u.shown)), h('ul', { class: 'plain' }, shown.map((x) => h('li', {}, go('person', x.id, t(x.name), 'ui-link ui-focus'))))),
          docs.length > 0 && h('div', {}, h('h3', { class: 'h4' }, t(u.inRecords)), h('ul', { class: 'plain' }, docs.map((d) => h('li', {}, go('documents', d.id, t(d.title), 'ui-link ui-focus'))))),
          h('div', {}, h('h3', { class: 'h4' }, t(p.scan ? C.ui.docs.source : u.foundAt)), h('ul', { class: 'plain' },
            p.sent && h('li', {}, t(p.sent)),
            p.from && h('li', {}, say2(['both'].includes(p.from.album) ? u.albumPhoto : u.albumPage, p.from), paper(p.from)),
            p.pasted && h('li', {}, say2(u.also, p.pasted), paper(p.pasted)),
            p.from && h('li', {}, out({ label: u.familySite, url: C.albums.site })),
            p.scan && docs.flatMap((d) => d.sources).map((x) => h('li', {}, out(x))))),
          !p.scan && noteForm(p))));
    wake(inside);
    inside.scrollTop = 0;
    if (onPhotos) history.replaceState(null, '', href('photos', p.id));
  };
  box.addEventListener('keydown', (e) => {
    if (list.length < 2 || /^(INPUT|TEXTAREA)$/.test(e.target.tagName) || !/^Arrow(Left|Right)$/.test(e.key)) return;
    e.preventDefault();
    step(e.key === 'ArrowRight' ? 1 : -1);
    inside.querySelector('.view-close').focus();
  });
  // A click on the dark edge closes the viewer, and so does a link to another page.
  box.addEventListener('click', (e) => { if (e.target === box || e.target.closest('a[href^="#"]')) box.close(); });
  box.addEventListener('close', () => {
    if (viewer === box) viewer = null;
    if (!viewer) document.documentElement.classList.remove('viewing');
    box.remove();
    if (onPhotos && location.hash === href('photos', list[at].id)) {
      history.replaceState(null, '', back);
      document.getElementById('p-' + list[at].id)?.querySelector('button')?.focus();
    }
  });
  viewer = box;
  document.documentElement.classList.add('viewing');
  document.body.append(box);
  draw();
  box.showModal();
  inside.querySelector('.view-close').focus();
}

// Dropping a file anywhere on the page never opens it and loses the form.
const dragHasFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
addEventListener('dragover', (e) => { if (dragHasFiles(e)) { e.preventDefault(); document.body.classList.add('dragging'); } });
addEventListener('dragleave', (e) => { if (!e.relatedTarget) document.body.classList.remove('dragging'); });
addEventListener('drop', (e) => {
  if (!dragHasFiles(e)) return;
  e.preventDefault();
  document.body.classList.remove('dragging');
  document.getElementById('photo-form')?.addPhotos?.([...e.dataTransfer.files]);
});
addEventListener('paste', (e) => {
  const files = [...(e.clipboardData?.files || [])];
  const add = document.getElementById('photo-form')?.addPhotos;
  if (files.length && add) { e.preventDefault(); add(files); }
});
addEventListener('beforeunload', (e) => { if (photos.length) e.preventDefault(); });

// ---------- drawing the page ----------

const views = { story: storyPage, family: familyPage, tree: treePage, person: personPage, documents: docsPage, questions: questionsPage, photos: photosPage, add: addPage };
const pageTitle = () => {
  if (route.page === 'family') return t((branchOf(route.id) || C.branches[0]).name);
  if (route.page === 'person') return t(people.get(route.id)?.name || C.ui.nav.tree);
  return t(route.page === 'add' ? C.ui.photos.title : C.ui.nav[route.page]);
};

function render(focus) {
  document.documentElement.lang = lang;
  document.title = route.page === 'story' ? t(C.ui.siteName) : `${pageTitle()} | ${t(C.ui.siteName)}`;
  app.replaceChildren(header(), h('main', { id: 'main', tabindex: '-1' }, views[route.page]()), footer());
  app.querySelectorAll('.seg:not(.seg-wide)').forEach((s) => UI?.segmented?.(s));
  wake(app);
  const pic = route.page === 'photos' && C.gallery.find((p) => p.id === route.id);
  const target = route.id && document.getElementById({ photos: 'p-', documents: 'd-', questions: 'q-' }[route.page] + route.id);
  if (target && route.page === 'questions') {
    target.scrollIntoView({ block: 'center' });
    target.focus({ preventScroll: true });
  } else if (target) {
    const spot = target.querySelector('h2') || target;
    if (spot === target) target.tabIndex = -1;
    target.scrollIntoView();
    spot.focus({ preventScroll: true });
  } else if (focus) {
    scrollTo(0, 0);
    app.querySelector('h1').focus({ preventScroll: true });
  }
  if (pic) openViewer(C.gallery.filter((p) => (pic.page ? p.page : pic.scan ? p === pic : isPhoto(p))), pic);
}

function setLang(next) {
  if (next === lang) return;
  lang = next;
  store.set(LANG, next);
  const y = scrollY;
  const open = [...app.querySelectorAll('details')].map((d) => d.open);
  const keep = route.id;
  if (['documents', 'photos', 'questions'].includes(route.page)) route.id = '';
  render();
  route.id = keep;
  app.querySelectorAll('details').forEach((d, i) => { if (open[i] !== undefined) d.open = open[i]; });
  scrollTo(0, y);
  app.querySelector(`.top .seg button[lang="${next}"]`)?.focus({ preventScroll: true });
}

function show(id) {
  app.replaceChildren();
  document.getElementById(id).hidden = false;
}

async function start() {
  const now = readHash();
  const bytes = fromKeyText(now.keyText);
  if (!bytes) return show('locked');
  let res;
  try {
    res = await fetch('data.bin?v=271ef30693');
    if (!res.ok) throw new Error(String(res.status));
    res = new Uint8Array(await res.arrayBuffer());
  } catch { return show('trouble'); }
  try {
    C = JSON.parse(new TextDecoder().decode(await decrypt(res, bytes)));
  } catch { return show('locked'); }
  key = { bytes, text: now.keyText };
  const index = (p, child) => { people.set(p.id, { ...p, child }); (p.parents || []).forEach((x) => index(x, p.id)); };
  index(C.tree, null);
  C.relatives.forEach((p) => people.set(p.id, p));
  route = { page: now.page, id: now.id };
  const saved = store.get(LANG);
  lang = saved === 'en' || saved === 'ru' ? saved : (navigator.languages || [navigator.language]).some((l) => /^(ru|uk|be)/i.test(l)) ? 'ru' : 'en';
  UI?.init?.(document);
  render();
  addEventListener('hashchange', () => {
    const n = readHash();
    if (n.keyText !== key.text) { location.reload(); return; }
    route = { page: n.page, id: n.id };
    closeViewer();
    if (n.page === 'documents') docFilter = 'all';
    if (n.page === 'photos') photoFilter = 'all';
    render(true);
  });
}

start();
