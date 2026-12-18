// check.mjs: checks your code the way a reviewer would.
//
// Run it in this folder:
//
//     node check.mjs
//
// Each line says PASS or FAIL, and a FAIL line says what came back instead. It reads your files fresh
// every time, so just run it again after a change. The checks read your HTML and CSS as text and call your
// JavaScript functions with values of their own, so they run without a browser. You do not need to change
// this file.

import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { inspect, isDeepStrictEqual } from 'node:util';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';

const SECONDS = 5;                                // the most time one check may take
const HERE = path.dirname(fileURLToPath(import.meta.url));

// ---------------------------------------------------------------- what the checks use
const CHECKS = [];

function check(name, fn) {
  CHECKS.push({ name, fn });
}

class Failed extends Error {}

function fail(message) {
  throw new Failed(message);
}

function show(value) {
  const text = inspect(value, { depth: 5, breakLength: Infinity, maxArrayLength: 40, maxStringLength: 200 });
  return text.length > 400 ? `${text.slice(0, 400)} (and more)` : text;
}

// expect(actual, wanted): the same value, compared all the way down (arrays and objects too).
function expect(actual, wanted, what = '') {
  if (!isDeepStrictEqual(actual, wanted)) {
    fail(`${what ? `${what}: ` : ''}got ${show(actual)}, expected ${show(wanted)}`);
  }
}

// ok(test, message): fail with the message when the test is false.
function ok(test, message) {
  if (!test) fail(message);
}

// near(actual, wanted): numbers equal to within a small tolerance (for sums of decimals).
function near(actual, wanted, what = '', tolerance = 1e-6) {
  if (typeof actual !== 'number' || !(Math.abs(actual - wanted) <= tolerance)) {
    fail(`${what ? `${what}: ` : ''}got ${show(actual)}, expected ${wanted}`);
  }
}

// throws(fn, what): the call must throw an Error; gives back its message.
function throws(fn, what) {
  try {
    fn();
  } catch (err) {
    if (err instanceof Failed || isTodo(err)) throw err;
    return String(err && err.message);
  }
  return fail(`${what}: expected an error, but it gave an answer instead`);
}

// randomFrom(0.5, 0.1): a stand-in for Math.random that gives these numbers in turn, then again.
function randomFrom(...values) {
  let i = 0;
  const random = () => {
    random.calls += 1;
    const v = values[i % values.length];
    i += 1;
    return v;
  };
  random.calls = 0;
  return random;
}

// fakeStorage(): a stand-in for localStorage. Like the real one, it keeps every value as text.
function fakeStorage(start = {}) {
  const data = new Map(Object.entries(start).map(([k, v]) => [k, String(v)]));
  return {
    data,
    get length() { return data.size; },
    key: (i) => [...data.keys()][i] ?? null,
    getItem: (k) => (data.has(String(k)) ? data.get(String(k)) : null),
    setItem: (k, v) => { data.set(String(k), String(v)); },
    removeItem: (k) => { data.delete(String(k)); },
    clear: () => { data.clear(); },
  };
}

// load('./tasks.js'): your module, loaded fresh, or a message that says why it would not load.
async function load(file) {
  try {
    return await import(`${pathToFileURL(path.join(HERE, file)).href}?fresh=${Date.now()}`);
  } catch (err) {
    parentPort.postMessage({ type: 'fatal', text: `${file} could not be loaded, so no check ran.\n${describe(err)}` });
    setInterval(() => {}, 60000);              // wait here until the supervisor stops this thread
    return new Promise(() => {});
  }
}

function isTodo(err) {
  return err instanceof Error && /^TODO \d+/.test(err.message);
}

// Where an error happened in your files: "tasks.js line 42".
function whereIn(err) {
  for (const line of String(err && err.stack).split('\n')) {
    const m = line.match(/file:\/\/\/?(.+?):(\d+):\d+\)?$/);
    if (!m) continue;
    const name = path.basename(decodeURIComponent(m[1]).replace(/\?fresh=\d+$/, ''));
    if (name !== 'check.mjs') return `${name} line ${m[2]}`;
  }
  return '';
}

function describe(err) {
  if (err instanceof Failed) return err.message;
  if (isTodo(err)) return `not written yet: ${err.message}`;
  if (!(err instanceof Error)) return `your code threw ${show(err)}, not an Error`;
  const where = whereIn(err);
  let text = `${err.name}: ${err.message}${where ? ` (${where})` : ''}`;
  if (err.name === 'ReferenceError' && /\b(document|window|localStorage|requestAnimationFrame)\b/.test(err.message)) {
    text += '\nThe checks run without a page: keep code that uses the page in main.js';
  } else if (err.name === 'SyntaxError' && !where) {
    const at = String(err.stack).split('\n')[0];
    if (at.includes('file:')) text += `\nat ${at.replace(/^file:\/\/\/?/, '')}`;
  }
  return text;
}

// ---------------------------------------------------------------- reading your HTML and CSS files
// The checks read your files as text, the way a reviewer reads the source. They never open a browser, so
// what a page looks like is for you to test by hand (the test plan in the guide).

// fileText('index.html'): the text of a file in this folder, or a FAIL that says it is missing.
function fileText(file) {
  const full = path.join(HERE, file);
  if (!existsSync(full)) fail(`${file} is missing: it should be in this folder, next to check.mjs`);
  return readFileSync(full, 'utf8');
}

// fileExists('images/one.webp'), and fileSize('images/one.webp') in bytes.
function fileExists(file) {
  return existsSync(path.join(HERE, file));
}

function fileSize(file) {
  return statSync(path.join(HERE, file)).size;
}

const VOID_TAGS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source',
  'track', 'wbr']);
const RAW_TAGS = new Set(['script', 'style', 'textarea', 'title']);
const TAG_RE = /<!--[\s\S]*?(?:-->|$)|<![^>]*>|<[/]([a-zA-Z][\w-]*)\s*>|<([a-zA-Z][\w-]*)((?:\s+[^\s"'>/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*([/]?)>/g;
const ATTR_RE = /([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', copy: '(c)', middot: '-' };

function decode(textIn) {
  return textIn.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, name) => {
    if (name[0] === '#') {
      const code = name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : Number(name.slice(1));
      return Number.isFinite(code) ? String.fromCodePoint(code) : all;
    }
    return ENTITIES[name.toLowerCase()] ?? all;
  });
}

// page('index.html'): the page as a tree. Each element is { tag, attrs, children, parent, line, file }, and
// the text between tags is kept as { text } children. find(), first() and text() below work on it.
// parseHtml(text, name) does the same for HTML that is not in a file, such as what a component draws.
function page(file) {
  return parseHtml(fileText(file), file);
}

function parseHtml(source, file) {
  const starts = [0];
  for (let i = source.indexOf('\n'); i !== -1; i = source.indexOf('\n', i + 1)) starts.push(i + 1);
  const lineOf = (index) => {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= index) lo = mid; else hi = mid - 1;
    }
    return lo + 1;
  };
  const root = { tag: '#document', attrs: {}, children: [], parent: null, line: 1, file };
  let node = root;
  let last = 0;
  const re = new RegExp(TAG_RE.source, 'g');
  for (let m = re.exec(source); m; m = re.exec(source)) {
    if (m.index > last) node.children.push({ text: decode(source.slice(last, m.index)) });
    last = re.lastIndex;
    if (m[1]) {
      const name = m[1].toLowerCase();
      for (let n = node; n && n !== root; n = n.parent) {
        if (n.tag === name) {
          node = n.parent;
          break;
        }
      }
    } else if (m[2]) {
      const name = m[2].toLowerCase();
      const attrs = {};
      for (const a of m[3].matchAll(ATTR_RE)) attrs[a[1].toLowerCase()] = decode(a[2] ?? a[3] ?? a[4] ?? '');
      const el = { tag: name, attrs, children: [], parent: node, line: lineOf(m.index), file };
      node.children.push(el);
      if (RAW_TAGS.has(name)) {
        const close = source.toLowerCase().indexOf(`</${name}`, last);
        const end = close === -1 ? source.length : close;
        el.children.push({ text: name === 'title' || name === 'textarea' ? decode(source.slice(last, end)) : source.slice(last, end) });
        last = close === -1 ? source.length : source.indexOf('>', close) + 1;
        re.lastIndex = last;
      } else if (!VOID_TAGS.has(name) && !m[4]) {
        node = el;
      }
    }
  }
  if (last < source.length) node.children.push({ text: decode(source.slice(last)) });
  return root;
}

function parseSelector(selector) {
  const steps = [];
  let comb = ' ';
  for (const token of selector.trim().replace(/\s*>\s*/g, ' > ').split(/\s+/)) {
    if (token === '>') {
      comb = '>';
      continue;
    }
    const m = /^([a-zA-Z][\w-]*|\*)?((?:#[\w-]+|\.[\w-]+|\[[^\]]+\])*)$/.exec(token);
    if (!m) throw new Error(`check.mjs cannot read the selector "${selector}"`);
    const simple = { tag: m[1] && m[1] !== '*' ? m[1].toLowerCase() : null, id: null, classes: [], attrs: [] };
    for (const part of m[2].match(/#[\w-]+|\.[\w-]+|\[[^\]]+\]/g) || []) {
      if (part[0] === '#') simple.id = part.slice(1);
      else if (part[0] === '.') simple.classes.push(part.slice(1));
      else {
        const a = /^\[\s*([\w:-]+)\s*(?:([~^$*|]?=)\s*["']?([^"'\]]*)["']?\s*)?\]$/.exec(part);
        simple.attrs.push({ name: a[1].toLowerCase(), op: a[2] || null, value: a[3] ?? null });
      }
    }
    steps.push({ simple, comb });
    comb = ' ';
  }
  return steps;
}

function matchesSimple(el, s) {
  if (!el.tag || el.tag === '#document') return false;
  if (s.tag && el.tag !== s.tag) return false;
  if (s.id && el.attrs.id !== s.id) return false;
  const classes = (el.attrs.class || '').split(/\s+/);
  if (s.classes.some((c) => !classes.includes(c))) return false;
  return s.attrs.every(({ name, op, value }) => {
    if (!(name in el.attrs)) return false;
    const v = el.attrs[name];
    if (op === '=') return v === value;
    if (op === '^=') return v.startsWith(value);
    if (op === '$=') return v.endsWith(value);
    if (op === '*=') return v.includes(value);
    if (op === '~=') return v.split(/\s+/).includes(value);
    return true;
  });
}

function matchesAt(el, steps, i) {
  if (!matchesSimple(el, steps[i].simple)) return false;
  if (i === 0) return true;
  if (steps[i].comb === '>') return Boolean(el.parent) && matchesAt(el.parent, steps, i - 1);
  for (let p = el.parent; p; p = p.parent) if (matchesAt(p, steps, i - 1)) return true;
  return false;
}

function allElements(root) {
  const out = [];
  const walk = (n) => {
    for (const c of n.children || []) {
      if (c.tag) {
        out.push(c);
        walk(c);
      }
    }
  };
  walk(root);
  return out;
}

// find(root, 'section > h2'): every element inside root that matches, in page order. A selector is tags,
// #ids, .classes and [attributes] (also [attr="value"], ^= $= *= ~=), joined by spaces or >.
function find(root, selector) {
  const steps = parseSelector(selector);
  return allElements(root).filter((el) => matchesAt(el, steps, steps.length - 1));
}

// first(root, 'h1'): the first match, or null.
function first(root, selector) {
  return find(root, selector)[0] ?? null;
}

function rawText(n) {
  if (n.text !== undefined) return n.text;
  if (n.tag === 'script' || n.tag === 'style' || n.tag === 'template') return '';
  if (n.tag === 'br') return ' ';
  if (n.tag === 'img') return ` ${n.attrs.alt ?? ''} `;
  return n.children.map(rawText).join('');
}

// text(el): the words inside an element (with the alt text of images), runs of spaces made one.
function text(el) {
  return el ? rawText(el).replace(/\s+/g, ' ').trim() : '';
}

// at(el): "index.html line 12", for messages.
function at(el) {
  return `${el.file} line ${el.line}`;
}

// tagOf(el): a short picture of an element for messages, such as <img src="photo.webp">.
function tagOf(el) {
  const keys = ['id', 'class', 'href', 'src', 'name', 'type', 'for'].filter((k) => k in el.attrs);
  return `<${el.tag}${keys.map((k) => ` ${k}="${el.attrs[k]}"`).join('')}>`;
}

// css('style.css'): the rules of a style sheet, in order: { selectors, decls, media, line, file }. A rule
// inside @media keeps its condition in media (null outside); @keyframes and @font-face are left out.
// decls maps each property (lower case) to its last value, as written.
function css(file) {
  const source = fileText(file).replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' '));
  const rules = [];
  let i = 0;
  const lineAt = (pos) => source.slice(0, pos).split('\n').length;
  const skipBlock = () => {
    let depth = 1;
    while (i < source.length && depth > 0) {
      if (source[i] === '{') depth += 1;
      else if (source[i] === '}') depth -= 1;
      i += 1;
    }
  };
  const readBlock = (media) => {
    while (i < source.length) {
      const open = source.indexOf('{', i);
      const close = source.indexOf('}', i);
      const semi = source.indexOf(';', i);
      if (close !== -1 && (open === -1 || close < open)) {
        i = close + 1;
        return;
      }
      if (open === -1) {
        i = source.length;
        return;
      }
      if (semi !== -1 && semi < open && source.slice(i, semi).trim().startsWith('@')) {
        i = semi + 1;
        continue;
      }
      const prelude = source.slice(i, open).trim();
      const line = lineAt(open);
      i = open + 1;
      if (/^@media/i.test(prelude)) {
        const inner = prelude.replace(/^@media\s*/i, '');
        readBlock(media ? `${media} and ${inner}` : inner);
        continue;
      }
      if (/^@(supports|layer|container)/i.test(prelude)) {
        readBlock(media);
        continue;
      }
      if (prelude.startsWith('@')) {
        skipBlock();
        continue;
      }
      const end = source.indexOf('}', i);
      const body = source.slice(i, end === -1 ? source.length : end);
      i = end === -1 ? source.length : end + 1;
      const decls = {};
      for (const part of body.split(';')) {
        const c = part.indexOf(':');
        if (c > 0) decls[part.slice(0, c).trim().toLowerCase()] = part.slice(c + 1).trim().replace(/\s+/g, ' ');
      }
      const selectors = prelude.split(',').map((s) => s.trim().replace(/\s+/g, ' ')).filter(Boolean);
      rules.push({ selectors, decls, media, line, file });
    }
  };
  readBlock(null);
  return rules;
}

// rulesFor(rules, '.card'): the rules whose selector list has exactly this selector.
function rulesFor(rules, selector) {
  const wanted = selector.trim().replace(/\s+/g, ' ');
  return rules.filter((r) => r.selectors.includes(wanted));
}

// prop(rules, '.card', 'display'): the last value given to a property for a selector, outside media
// queries; prop(rules, '.card', 'display', 'min-width') looks only inside media queries whose condition
// includes that text. null when it is never set.
function prop(rules, selector, property, mediaText = null) {
  let value = null;
  for (const r of rulesFor(rules, selector)) {
    const inMedia = mediaText === null ? r.media === null : r.media !== null && r.media.includes(mediaText);
    if (inMedia && property in r.decls) value = r.decls[property];
  }
  return value;
}

// ---------------------------------------------------------------- the supervisor (the first thread)
// The checks run in a second thread, so a loop that never ends can be stopped after SECONDS and the
// checks after it still run.
function runFrom(from) {
  return new Promise((resolve) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: { from }, stdout: true, stderr: true });
    let total = 0;
    let passed = 0;
    let current = null;
    let logs = [];
    let timer = null;
    let settled = false;
    const finish = (stoppedAt) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      worker.terminate();
      resolve({ total, passed, stoppedAt });
    };
    const report = (good, name, detail) => {
      console.log(`  ${good ? 'PASS' : 'FAIL'}  ${name}`);
      if (detail) for (const line of detail.split('\n')) console.log(`        ${line}`);
      for (const line of logs.slice(0, 5)) console.log(`        console.log in your code: ${line}`);
      if (logs.length > 5) console.log(`        (and ${logs.length - 5} more console.log lines)`);
      logs = [];
    };
    worker.stdout.on('data', (d) => process.stdout.write(d));
    worker.stderr.on('data', (d) => process.stdout.write(d));
    worker.on('message', (m) => {
      if (m.type === 'total') total = m.n;
      if (m.type === 'done') finish(null);         // every check ran: stop the thread, even if a tool it used is open
      if (m.type === 'log') logs.push(m.text);
      if (m.type === 'fatal') {
        console.log(m.text);
        finish(null);
      }
      if (m.type === 'start') {
        current = m;
        clearTimeout(timer);
        timer = setTimeout(() => {
          report(false, m.name, `still running after ${SECONDS} seconds: look for a loop that never ends`);
          finish(m.i);
        }, SECONDS * 1000);
      }
      if (m.type === 'result') {
        clearTimeout(timer);
        current = null;
        if (m.ok) passed += 1;
        report(m.ok, m.name, m.detail);
      }
    });
    worker.on('error', (err) => {
      if (settled) return;
      if (current) {
        report(false, current.name, describe(err));
        finish(current.i);
      } else {
        console.log(describe(err));
        finish(null);
      }
    });
    worker.on('exit', () => {
      if (current && !settled) {
        report(false, current.name, 'it waited for something that never happened (a Promise that never settles?)');
        finish(current.i);
      } else {
        finish(null);
      }
    });
  });
}

if (isMainThread) {
  console.log('Checking your code\n');
  let from = 0;
  let total = 0;
  let passed = 0;
  for (;;) {
    const r = await runFrom(from);
    total = Math.max(total, r.total);
    passed += r.passed;
    if (r.stoppedAt === null) break;
    from = r.stoppedAt + 1;
  }
  if (total > 0) console.log(`\n${passed} of ${total} checks passed.`);
  process.exit(total > 0 && passed === total ? 0 : 1);
}

// ---------------------------------------------------------------- the checks (the second thread)
for (const level of ['log', 'info', 'warn', 'error', 'debug']) {
  console[level] = (...args) => parentPort.postMessage({
    type: 'log', text: args.map((a) => (typeof a === 'string' ? a : show(a))).join(' ').slice(0, 300),
  });
}

// Folio: five pages (index, projects, about, contact and 404), one style sheet, and the pictures.
const PAGES = ['index.html', 'projects.html', 'about.html', 'contact.html', '404.html'];
const MAIN_PAGES = PAGES.slice(0, 4);
const MAX_KB = 150;

const pages = () => Object.fromEntries(PAGES.map((file) => [file, page(file)]));

// An element written out as text (its tag, its attributes and its words, all the way down), to compare the
// copies of the header and the footer. Attributes named in skip are left out.
function shape(el, skip = []) {
  if (el.text !== undefined) return el.text.replace(/\s+/g, ' ').trim();
  const attrs = Object.keys(el.attrs).filter((k) => !skip.includes(k)).sort()
    .map((k) => ` ${k}="${el.attrs[k]}"`).join('');
  const inner = el.children.map((c) => shape(c, skip)).filter(Boolean).join(' ');
  return `<${el.tag}${attrs}>${inner}</${el.tag}>`;
}

// 'index.html', './' and '' all mean the home page.
const pageOf = (href) => (href === './' || href === '' ? 'index.html' : href);

// ---------------------------------------------------------------- the pages and their heads (TODO 4)
check('the five pages are there: index, projects, about, contact and 404', () => {
  for (const file of PAGES) ok(fileExists(file), `${file} is missing: it should be next to check.mjs`);
});

check('every page has lang, charset, a viewport, the favicon and style.css', () => {
  for (const [file, doc] of Object.entries(pages())) {
    ok(first(doc, 'html[lang]'), `${file}: <html> needs lang="en"`);
    ok(first(doc, 'meta[charset]') && first(doc, 'meta[name="viewport"]'), `${file}: the charset or the viewport line is missing`);
    ok(first(doc, 'link[rel="icon"]'), `${file}: no <link rel="icon" href="favicon.svg">`);
    ok(first(doc, 'link[rel="stylesheet"][href="style.css"]'), `${file}: no <link rel="stylesheet" href="style.css">`);
  }
});

check('each page has its own title, and no two pages share one', () => {
  const seen = new Map();
  for (const [file, doc] of Object.entries(pages())) {
    const title = text(first(doc, 'title'));
    ok(title.length >= 10 && title.length <= 70, `${file}: the title "${title}" should be 10 to 70 characters (TODO 4)`);
    ok(!seen.has(title), `${file} and ${seen.get(title)} have the same title, "${title}": give each page its own (TODO 4)`);
    seen.set(title, file);
  }
});

check('the four main pages each have a meta description of 50 to 160 characters, all different', () => {
  const seen = new Map();
  for (const file of MAIN_PAGES) {
    const meta = first(page(file), 'meta[name="description"]');
    if (!meta) fail(`${file}: no <meta name="description" content="..."> yet (TODO 4)`);
    const words = (meta.attrs.content || '').trim();
    ok(words.length >= 50 && words.length <= 160,
      `${at(meta)}: the description has ${words.length} characters; search results show about 50 to 160 (TODO 4)`);
    ok(!seen.has(words), `${file} has the same description as ${seen.get(words)}: each page needs its own (TODO 4)`);
    seen.set(words, file);
  }
});

// ---------------------------------------------------------------- the shared header and footer (TODO 1)
check('index.html has the header: a link home with the name, and a nav of four links', () => {
  const header = first(page('index.html'), 'header.site-head');
  if (!header) fail('index.html has no <header class="site-head"> yet (TODO 1)');
  const home = first(header, 'a.site-name');
  ok(home && pageOf(home.attrs.href ?? '') === 'index.html' && text(home) !== '',
    `${at(header)}: the header should start with <a class="site-name" href="index.html"> and the name (TODO 1)`);
  const nav = first(header, 'nav.site-nav');
  if (!nav) fail(`${at(header)}: no <nav class="site-nav"> in the header yet (TODO 1)`);
  expect(find(nav, 'ul li a').map((a) => pageOf(a.attrs.href ?? '')), MAIN_PAGES, 'the links of the nav, in order');
  ok(find(nav, 'a').every((a) => text(a) !== ''), `${at(nav)}: every link of the nav needs words`);
});

check('every page has the same header as index.html', () => {
  const all = pages();
  const model = first(all['index.html'], 'header.site-head');
  if (!model) fail('index.html has no <header class="site-head"> yet (TODO 1)');
  const wanted = shape(model, ['aria-current']);
  for (const file of PAGES.slice(1)) {
    const header = first(all[file], 'header.site-head');
    if (!header) fail(`${file} has no <header class="site-head"> yet: copy it from index.html (TODO 1)`);
    ok(shape(header, ['aria-current']) === wanted, `${at(header)}: this header is not the same as the one in index.html (TODO 1)`);
  }
});

check('each page marks its own link with aria-current="page"; the 404 page marks none', () => {
  for (const [file, doc] of Object.entries(pages())) {
    const marked = find(doc, 'nav a[aria-current]');
    if (file === '404.html') {
      ok(marked.length === 0, '404.html: it is none of the four pages, so no link gets aria-current (TODO 1)');
      continue;
    }
    ok(marked.length === 1, `${file}: exactly one link of the nav needs aria-current="page" (it has ${marked.length}) (TODO 1)`);
    ok(marked[0].attrs['aria-current'] === 'page' && pageOf(marked[0].attrs.href ?? '') === file,
      `${at(marked[0])}: in ${file}, aria-current="page" belongs on the link to ${file} (TODO 1)`);
  }
});

check('every page ends with the same footer as index.html', () => {
  const all = pages();
  const model = first(all['index.html'], 'footer.site-foot');
  if (!model) fail('index.html has no <footer class="site-foot"> yet (TODO 1)');
  ok(find(model, 'a').some((a) => (a.attrs.href || '').startsWith('mailto:')), `${at(model)}: the footer should hold your email as a mailto: link`);
  for (const file of PAGES.slice(1)) {
    const footer = first(all[file], 'footer.site-foot');
    if (!footer) fail(`${file} has no <footer class="site-foot"> yet: copy it from index.html (TODO 1)`);
    ok(shape(footer) === shape(model), `${at(footer)}: this footer is not the same as the one in index.html (TODO 1)`);
  }
});

check('every page has one h1, a main with id="main", and headings that do not skip a level', () => {
  for (const [file, doc] of Object.entries(pages())) {
    ok(first(doc, 'main#main'), `${file}: no <main id="main"> (the skip link leads there)`);
    const h1s = find(doc, 'h1');
    ok(h1s.length === 1, `${file}: a page needs exactly one h1 (it has ${h1s.length})`);
    let last = 0;
    for (const h of find(doc, '*').filter((el) => /^h[1-6]$/.test(el.tag))) {
      const level = Number(h.tag[1]);
      ok(level <= last + 1, `${at(h)}: an ${h.tag} after an h${last} skips a level`);
      last = level;
    }
  }
});

check('every link and image inside the site leads to a file that exists', () => {
  for (const [file, doc] of Object.entries(pages())) {
    const targets = [...find(doc, 'a[href]').map((el) => [el, el.attrs.href]),
      ...find(doc, 'link[href]').map((el) => [el, el.attrs.href]),
      ...find(doc, 'img[src]').map((el) => [el, el.attrs.src])];
    for (const [el, url] of targets) {
      if (/^[a-z][a-z0-9+.-]*:/i.test(url) || url.startsWith('#')) continue;      // https:, mailto:, #top
      ok(!url.startsWith('/'), `${at(el)}: "${url}" starts with /, which on GitHub Pages leaves your site; write it without the /`);
      const [rest, hash] = url.split('#');
      let target = rest.split('?')[0];
      if (target === '' || target.endsWith('/')) target += 'index.html';
      ok(fileExists(target), `${at(el)}: "${url}" leads nowhere: there is no ${target}`);
      if (hash && target.endsWith('.html')) {
        ok(first(page(target), `#${hash}`), `${at(el)}: "${url}": ${target} has no element with id="${hash}"`);
      }
    }
  }
});

// ---------------------------------------------------------------- the projects (TODO 2)
check('the projects page has at least three projects, each an article with an h2, words and links', () => {
  const projects = find(page('projects.html'), 'article.project');
  ok(projects.length >= 3, `projects.html has ${projects.length} <article class="project">; show at least three (TODO 2)`);
  for (const article of projects) {
    ok(article.attrs.id, `${at(article)}: give the article an id, such as id="day-board", so other pages can link to it`);
    ok(first(article, 'h2') && text(first(article, 'h2')) !== '', `${at(article)}: the project needs an h2 with its name`);
    ok(find(article, 'p').some((p) => text(p).length >= 40), `${at(article)}: write a sentence or two about the project`);
    ok(find(article, 'a[href]').length >= 1, `${at(article)}: link to the project, live and on GitHub`);
  }
});

check('every project has a screenshot with alt text that says what it shows', () => {
  const projects = find(page('projects.html'), 'article.project');
  ok(projects.length >= 3, `projects.html has ${projects.length} projects; show at least three (TODO 2)`);
  for (const article of projects) {
    const img = first(article, 'img');
    if (!img) fail(`${at(article)}: the project needs a screenshot (an img) (TODO 2)`);
    const alt = (img.attrs.alt || '').trim();
    ok(alt.split(/\s+/).length >= 4, `${at(img)}: the alt text should say what the screenshot shows, in a few words`);
    ok(!/^(an? )?(image|picture|photo|graphic) of\b/i.test(alt),
      `${at(img)}: do not start the alt with "image of" or "picture of": screen readers already say it is an image`);
    ok(!alt.includes('.png') && !alt.includes('.webp'), `${at(img)}: the alt text should describe the picture, not name the file`);
  }
});

// ---------------------------------------------------------------- the pictures (TODO 5)
check('every image has alt, and a width and a height so the page does not jump as it loads', () => {
  for (const [file, doc] of Object.entries(pages())) {
    for (const img of find(doc, 'img')) {
      ok('alt' in img.attrs, `${at(img)}: every img needs an alt (alt="" only for pure decoration)`);
      ok(Number(img.attrs.width) > 0 && Number(img.attrs.height) > 0,
        `${at(img)}: give the img width and height, the size of the file in pixels (TODO 5)`);
    }
  }
});

check('the screenshots are small copies in images/: WebP, AVIF or JPEG, at most 150 KB each', () => {
  for (const [file, doc] of Object.entries(pages())) {
    for (const img of find(doc, 'img[src]')) {
      const src = img.attrs.src;
      if (/[.]svg$/i.test(src)) continue;
      ok(src.startsWith('images/'), `${at(img)}: "${src}" is a full-size original: use a smaller copy in images/ (TODO 5)`);
      ok(/[.](webp|avif|jpe?g)$/i.test(src), `${at(img)}: save "${src}" as WebP (or AVIF or JPEG): PNG is far bigger for screenshots (TODO 5)`);
      if (fileExists(src)) {
        const kb = Math.round(fileSize(src) / 1024);
        ok(kb <= MAX_KB, `${at(img)}: ${src} is ${kb} KB; make it ${MAX_KB} KB or less (TODO 5)`);
      }
    }
  }
});

check('the first picture of the home page loads at once; the screenshots further down are lazy', () => {
  const hero = first(page('index.html'), 'img');
  if (hero) ok(hero.attrs.loading !== 'lazy', `${at(hero)}: the first picture on the first screen should not be lazy (TODO 5)`);
  const shots = find(page('projects.html'), 'article.project img');
  for (const img of shots.slice(1)) {
    ok(img.attrs.loading === 'lazy', `${at(img)}: add loading="lazy": this screenshot is further down the page (TODO 5)`);
  }
});

// ---------------------------------------------------------------- contact and 404 (TODOs 3 and 6)
check('the contact page lists an email link (mailto:) and at least two more ways to reach you', () => {
  const list = first(page('contact.html'), 'ul.contact-list');
  if (!list) fail('contact.html has no <ul class="contact-list"> yet (TODO 3)');
  const links = find(list, 'li a[href]').map((a) => a.attrs.href);
  ok(links.some((href) => href.startsWith('mailto:')), `${at(list)}: one of the links should be mailto:your-address (TODO 3)`);
  ok(links.filter((href) => href.startsWith('https://')).length >= 2,
    `${at(list)}: add at least two more ways to reach you, as full https:// links (TODO 3)`);
});

check('the 404 page says the page was not found and links back to the home page', () => {
  const main = first(page('404.html'), 'main#main');
  if (!main) fail('404.html has no <main id="main"> yet (TODO 6)');
  ok(/not found/i.test(text(first(main, 'h1'))), `${at(main)}: the h1 should say Page not found (TODO 6)`);
  ok(find(main, 'p').some((p) => text(p).length >= 30), `${at(main)}: add a sentence that says what happened (TODO 6)`);
  ok(find(main, 'a[href]').some((a) => pageOf(a.attrs.href) === 'index.html'), `${at(main)}: link to the home page, index.html (TODO 6)`);
});

// ---------------------------------------------------------------- the style sheet (TODO 7)
check('style.css lays out the nav as a row that wraps: flex, flex-wrap and no bullets', () => {
  const rules = css('style.css');
  expect(prop(rules, '.site-nav ul', 'display'), 'flex', '.site-nav ul display (TODO 7)');
  expect(prop(rules, '.site-nav ul', 'flex-wrap'), 'wrap', '.site-nav ul flex-wrap (TODO 7)');
  const bullets = prop(rules, '.site-nav ul', 'list-style') ?? prop(rules, '.site-nav ul', 'list-style-type');
  ok(bullets && bullets.includes('none'), '.site-nav ul needs list-style: none, so the links have no bullets (TODO 7)');
});

check('style.css marks the current page: a rule for .site-nav a[aria-current="page"]', () => {
  const rule = css('style.css').find((r) => r.media === null && r.selectors.some((s) => s.includes('aria-current')));
  if (!rule) fail('no rule for .site-nav a[aria-current="page"] in style.css yet (TODO 7)');
  ok(Object.keys(rule.decls).some((k) => k.startsWith('text-decoration') || k === 'font-weight' || k.startsWith('border')),
    `style.css line ${rule.line}: make the current page stand out, such as bold with a thick underline (TODO 7)`);
});

check('one style sheet for the site: no style attributes and no style elements in the pages', () => {
  for (const [file, doc] of Object.entries(pages())) {
    for (const el of find(doc, '[style]')) fail(`${at(el)}: move this style attribute into style.css`);
    for (const el of find(doc, 'style')) fail(`${at(el)}: move this <style> into style.css`);
  }
});

parentPort.postMessage({ type: 'total', n: CHECKS.length });
for (let i = workerData.from; i < CHECKS.length; i += 1) {
  const { name, fn } = CHECKS[i];
  parentPort.postMessage({ type: 'start', i, name });
  let detail = null;
  try {
    await fn();
  } catch (err) {
    detail = describe(err);
  }
  parentPort.postMessage({ type: 'result', i, name, ok: detail === null, detail });
}
parentPort.postMessage({ type: 'done' });
