{
const $ = id => document.getElementById(id);
const PREVIEW = 1600, KEY = 'manga-ager-1';
if (window.pdfjsLib) pdfjsLib.GlobalWorkerOptions.workerSrc = new URL('lib/pdf.worker.min.js', document.baseURI).href;

const fresh = () => ({ style: 'magazine', set: { ...STYLES.magazine.set }, age: 100, seed: 1, side: 'left', res: '1600', view: '' });
let S = fresh();
try {
  const o = JSON.parse(localStorage.getItem(KEY)) || {};
  for (const k of ['side', 'res', 'seed', 'view']) if (o[k]) S[k] = o[k];
  if (STYLES[o.style]) { S.style = o.style; S.age = o.age ?? 100; S.set = { ...STYLES[o.style].set }; for (const k in S.set) if (o.set?.[k] >= 0) S.set[k] = o.set[k]; }
} catch {}
const remember = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch {} };

/* A page is {w, h, paint(maxSide) -> canvas}; w and h are its size in PDF points. */
let pages = [], book = 'sample', cur = 0, busy = false, cancel = false, turn = 0, doc = null;
let ager;
const say = t => { $('msg').textContent = t; };

function blank(w, h) {
  const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h));
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); return [c, g];
}
const isSpread = p => p.w > p.h;
function gutterOf(i) { return isSpread(pages[i]) ? 'center' : (i % 2 === 0) === (S.side === 'left') ? 'right' : 'left'; }
function backOf(i) { const j = i ^ 1; return j < pages.length && !isSpread(pages[i]) && !isSpread(pages[j]) ? j : -1; }

/* Small texture cache, so that turning pages and exporting reuse each leaf */
const cache = new Map();
async function load(i, side) {
  const key = i + '@' + side;
  let hit = cache.get(key);
  if (hit) { cache.delete(key); cache.set(key, hit); return hit; }
  const from = pages, c = await pages[i].paint(Math.min(side, ager.maxSide));
  if (from !== pages) throw new Error('stale');
  hit = { tex: ager.texture(c), canvas: c, w: c.width, h: c.height };
  const twin = cache.get(key); if (twin) { ager.free(hit.tex); return twin; }
  cache.set(key, hit);
  while (cache.size > (busy ? 4 : 12)) { const [k, v] = cache.entries().next().value; cache.delete(k); ager.free(v.tex); }
  return hit;
}
function flush() { for (const v of cache.values()) ager.free(v.tex); cache.clear(); }

const job = (i, art, back) => ({ art: art.tex, back: back && back.tex, w: art.w, h: art.h, style: S.style, set: aged(S.set, S.age), gutter: gutterOf(i), seed: S.seed * 1009 + i * 131 });

/* The open book: which pages lie side by side, left to right */
const bookView = () => (S.view || ($('view').clientWidth > 620 ? 'book' : 'single')) === 'book';
function leaves(i) {
  if (!bookView() || isSpread(pages[i])) return [i];
  const right = gutterOf(i) === 'left', j = right ? i + 1 : i - 1;
  if (!pages[j] || isSpread(pages[j])) return [i];
  return right ? [j, i] : [i, j];
}
let now = null;
function lay(canvas, pic) {
  const H = Math.max(...now.map(p => p.art.h)), ws = now.map(p => Math.round(p.art.w * H / p.art.h));
  canvas.width = ws.reduce((x, y) => x + y); canvas.height = H;
  const g = canvas.getContext('2d'); let x = 0;
  now.forEach((p, n) => { g.drawImage(pic(p), x, 0, ws[n], H); x += ws[n]; });
}
function redraw(swatches) {
  if (!now) return;
  lay($('after'), p => ager.draw(job(p.i, p.art, p.back)));
  if (swatches) for (const k in STYLES) {
    const t = $('t-' + k), { i, art, back } = now[0], w = 640;
    t.width = 340; t.height = 300;
    t.getContext('2d').drawImage(ager.draw({ ...job(i, art, back), w, h: Math.round(w * art.h / art.w), style: k, set: STYLES[k].set }), 0, 0);
  }
}
let frame = 0;
const soon = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; redraw(); }); };
const leaf = async i => { const b = backOf(i); return { i, art: await load(i, PREVIEW), back: b < 0 ? null : await load(b, PREVIEW) }; };

async function show(i) {
  cur = Math.max(0, Math.min(pages.length - 1, i));
  const me = ++turn, set = leaves(cur), lo = Math.min(...set), hi = Math.max(...set);
  $('num').value = lo === hi ? lo + 1 : (lo + 1) + '-' + (hi + 1); $('total').textContent = pages.length;
  $('prev').disabled = !lo; $('next').disabled = hi === pages.length - 1;
  for (const b of $('strip').children) { const on = set.includes(+b.dataset.i); b.toggleAttribute('aria-current', on); if (on && +b.dataset.i === lo) center(b); }
  try {
    const got = []; for (const n of set) got.push(await leaf(n));
    if (me !== turn) return;
    now = got; lay($('before'), p => p.art.canvas);
    $('sheet').classList.toggle('book', got.length > 1 || isSpread(pages[cur]));
    redraw(true); fit();
    if (hi + 1 < pages.length) for (const n of leaves(hi + 1)) { if (me !== turn || busy) return; await leaf(n); }
  } catch (e) { if (me === turn && e.message !== 'stale') say('Page ' + (cur + 1) + ' could not be read. The other pages may still work.'); }
}
const go = step => { if (busy || !pages.length) return; const set = leaves(cur), t = step > 0 ? Math.max(...set) + 1 : Math.min(...set) - 1; if (pages[t]) show(t); };
function center(b) { const s = $('strip'); s.scrollTo(b.offsetLeft - (s.clientWidth - b.offsetWidth) / 2, b.offsetTop - (s.clientHeight - b.offsetHeight) / 2); }

let big = false;
function fit() {
  if (!now) return;
  const v = $('view'), W = v.clientWidth - 40, H = v.clientHeight - 36, { width: w, height: h } = $('after');
  const k = big ? Math.max(1, Math.min(W / w, H / h) * 1.6) : Math.min(W / w, H / h);
  $('sheet').style.width = Math.floor(w * k) + 'px'; $('sheet').style.height = Math.floor(h * k) + 'px';
}
function zoom(on, e) {
  const r = $('sheet').getBoundingClientRect(), fx = e ? (e.clientX - r.left) / r.width : .5, fy = e ? (e.clientY - r.top) / r.height : .3;
  big = on; $('zoom').setAttribute('aria-pressed', on); fit();
  const v = $('view'); v.scrollTo($('sheet').offsetWidth * fx - v.clientWidth / 2, $('sheet').offsetHeight * fy - v.clientHeight / 2);
}

/* Page strip: small pictures drawn one at a time, only once they scroll into view */
let queue = [], drawing = false;
const seen = new IntersectionObserver(es => { for (const e of es) if (e.isIntersecting) { seen.unobserve(e.target); queue.push(e.target); } pump(); }, { root: $('strip'), rootMargin: '200px' });
async function pump() {
  if (drawing) return; drawing = true;
  while (queue.length && !busy) {
    const b = queue.shift(), p = pages[b.dataset.i];
    if (!b.isConnected || !p) continue;
    try { const c = await p.paint(190); if (b.isConnected) b.firstChild.replaceWith(c); } catch {}
  }
  drawing = false;
}
function strip() {
  seen.disconnect(); queue = [];
  $('strip').replaceChildren(...pages.map((p, i) => {
    const b = document.createElement('button'), c = document.createElement('i'), n = document.createElement('span');
    b.dataset.i = i; b.setAttribute('aria-label', 'Page ' + (i + 1)); c.style.width = Math.round(76 * p.w / p.h) + 'px'; n.textContent = i + 1; b.append(c, n); seen.observe(b); return b;
  }));
}

/* ---------- opening files ---------- */
async function pdfPages(file) {
  if (!window.pdfjsLib) throw new Error('lib');
  const task = pdfjsLib.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false });
  const d = await task.promise, out = [];
  for (let n = 1; n <= d.numPages; n++) {
    const p = await d.getPage(n), v = p.getViewport({ scale: 1 });
    out.push({ w: v.width, h: v.height, async paint(side) {
      const pg = await d.getPage(n), vp = pg.getViewport({ scale: side / Math.max(v.width, v.height) });
      const [c, g] = blank(vp.width, vp.height);
      await pg.render({ canvasContext: g, viewport: vp }).promise; pg.cleanup(); return c;
    } });
    if (n % 20 === 0) say('Opening ' + file.name + ': ' + n + ' of ' + d.numPages + ' pages');
  }
  return [out, d];
}
async function imagePage(file) {
  const b = await createImageBitmap(file), k = 842 / Math.max(b.width, b.height), w = b.width, h = b.height; b.close();
  return { w: w * k, h: h * k, async paint(side) {
    const bm = await createImageBitmap(file), z = Math.min(1, side / Math.max(w, h)), [c, g] = blank(w * z, h * z);
    g.imageSmoothingQuality = 'high'; g.drawImage(bm, 0, 0, c.width, c.height); bm.close(); return c;
  } };
}
let opening = 0;
async function open(list) {
  if (busy) return say('Finish or cancel the current save first.');
  const me = ++opening;
  const isPdf = f => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);
  const pdf = list.find(isPdf);
  const imgs = list.filter(f => /^image\/(png|jpeg|webp)$/.test(f.type)).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  if (!pdf && !imgs.length) return say('That file type will not open here. Use a PDF, PNG, JPG or WebP.');
  say('Opening ' + (pdf || imgs[0]).name);
  let got = [], d = null, bad = 0;
  try {
    if (pdf) [got, d] = await pdfPages(pdf);
    else for (const f of imgs) { try { got.push(await imagePage(f)); } catch { bad++; } }
  } catch (e) {
    if (me !== opening) return;
    return say(e.name === 'PasswordException' ? 'This PDF is locked with a password. Remove the password, then open it again.' : pdf.name + ' could not be opened. It may be damaged.');
  }
  if (me !== opening || busy) { d?.destroy(); return; }
  if (!got.length) return say('Those images could not be read.');
  flush(); now = null; doc?.destroy(); doc = d;
  pages = got; book = (pdf || imgs[0]).name.replace(/\.[^.]+$/, '') || 'manga';
  const more = pdf ? list.filter(isPdf).length - 1 : 0;
  say(got.length + (got.length === 1 ? ' page opened' : ' pages opened') + (bad ? '. ' + bad + ' images could not be read.' : '') + (more ? '. Only the first PDF was opened.' : ''));
  $('name').textContent = book; big = false; $('zoom').setAttribute('aria-pressed', false); strip();
  await show(0);
}

/* ---------- saving ---------- */
const jpeg = c => new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no(new Error('encode')), 'image/jpeg', .9));
async function render(i, side) {
  const b = backOf(i), art = await load(i, side), back = b < 0 ? null : await load(b, side);
  const c = document.createElement('canvas'); c.width = art.w; c.height = art.h;
  c.getContext('2d').drawImage(ager.draw(job(i, art, back)), 0, 0);
  return c;
}
const saver = window.claude?.use ? window.claude.use('downloads').catch(() => null) : null;
let ready = null;
async function save(name, blob) {
  ready = [name, blob];
  if (!saver) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000); ready = null; return 'Saved ' + name + '.';
  }
  const dl = await saver;
  if (!dl) { ready = null; return 'This view cannot save files. Open the page in claude.ai while signed in.'; }
  try { await dl.save({ filename: name, data: blob }); ready = null; return 'Saved ' + name + '.'; }
  catch (e) {
    if (e.code === 'declined' || e.code === 'rate_limited') return 'Not saved yet. The file is still ready.';
    ready = null;
    return e.code === 'too_large' ? 'The file is too large for this app. Choose a lower quality.' : 'This app could not save the file. Try it in a browser on a computer.';
  }
}
const status = t => { $('stat').textContent = t; $('stat').hidden = !t; };
function setBusy(on) {
  busy = on; $('stop').hidden = !on; $('bar').hidden = !on; $('go').hidden = on;
  document.querySelectorAll('button:not(#stop),input,select').forEach(e => e.disabled = on);
  $('pdf').textContent = ready ? 'Save the finished file' : 'Save PDF';
}
async function run(work) {
  cancel = false; ready = null; setBusy(true); flush(); $('bar').value = 0; let t = '';
  try { t = await work(+S.res); }
  catch (e) { t = e.message === 'cancel' ? 'Cancelled.' : 'Saving failed. Try a lower quality, or fewer pages.'; }
  setBusy(false); status(t);
  sync(); flush(); show(cur); pump();
}
$('pdf').onclick = async () => {
  if (ready) { status(await save(...ready)); setBusy(false); return; }
  run(async side => {
    const out = await PDFLib.PDFDocument.create(), n = pages.length;
    for (let i = 0; i < n; i++) {
      status('Aging page ' + (i + 1) + ' of ' + n);
      const c = await render(i, side), img = await out.embedJpg(await (await jpeg(c)).arrayBuffer());
      c.width = 0;
      const p = pages[i]; out.addPage([p.w, p.h]).drawImage(img, { x: 0, y: 0, width: p.w, height: p.h });
      $('bar').value = (i + 1) / n;
      await new Promise(r => setTimeout(r));
      if (cancel) throw new Error('cancel');
    }
    status('Putting the PDF together');
    const bytes = await out.save();
    if (cancel) throw new Error('cancel');
    return save(book + ' aged.pdf', new Blob([bytes], { type: 'application/pdf' }));
  });
};
$('jpg').onclick = () => run(async side => {
  const parts = []; for (const i of leaves(cur)) parts.push(await render(i, side));
  const H = Math.max(...parts.map(c => c.height)), ws = parts.map(c => Math.round(c.width * H / c.height)), [c, g] = blank(ws.reduce((x, y) => x + y), H);
  let x = 0; parts.forEach((p, n) => { g.drawImage(p, x, 0, ws[n], H); x += ws[n]; });
  return save(book + ' page ' + $('num').value + '.jpg', await jpeg(c));
});
$('stop').onclick = () => { cancel = true; status('Cancelling'); };

/* ---------- controls ---------- */
$('styles').innerHTML = Object.entries(STYLES).map(([k, s]) => `<button id="s-${k}" data-k="${k}"><canvas id="t-${k}" width="340" height="300" aria-hidden="true"></canvas><span>${s.name}<small>${s.note}</small></span></button>`).join('');
$('sliders').innerHTML = SLIDERS.map(([k, n, max]) => `<div class="row"><label for="r-${k}">${n}</label><output id="o-${k}" for="r-${k}"></output><input id="r-${k}" type="range" min="0" max="${max}"></div>`).join('');
const fill = (e, v) => { e.value = v; e.style.setProperty('--v', 100 * v / e.max + '%'); };
function sync() {
  for (const k in STYLES) $('s-' + k).setAttribute('aria-pressed', k === S.style);
  for (const [k] of SLIDERS) { fill($('r-' + k), S.set[k]); $('o-' + k).textContent = S.set[k]; }
  fill($('age'), S.age); $('side').value = S.side; $('res').value = S.res;
  const b = bookView(); $('book').setAttribute('aria-pressed', b); $('single').setAttribute('aria-pressed', !b);
  $('strip').style.setProperty('--paper', `rgb(${STYLES[S.style].paper})`);
  $('reset').disabled = S.age === 100 && SLIDERS.every(([k]) => S.set[k] === STYLES[S.style].set[k]);
}
const changed = () => { if (ready) { ready = null; setBusy(false); } status(''); sync(); remember(); soon(); };
const pick = k => { S.style = k; S.set = { ...STYLES[k].set }; S.age = 100; changed(); };
$('styles').onclick = e => { const b = e.target.closest('button'); if (b && b.dataset.k !== S.style) pick(b.dataset.k); };
$('age').oninput = e => { S.age = +e.target.value; if (Math.abs(S.age - 100) < 5) S.age = 100; changed(); };
$('sliders').oninput = e => { S.set[e.target.id.slice(2)] = +e.target.value; changed(); };
$('reset').onclick = () => pick(S.style);
$('mix').onclick = () => { S.seed = 1 + Math.floor(Math.random() * 1e6); changed(); };
$('side').onchange = e => { S.side = e.target.value; changed(); show(cur); };
$('res').onchange = e => { S.res = e.target.value; changed(); };
for (const v of ['book', 'single']) $(v).onclick = () => { S.view = v; sync(); remember(); show(cur); };
$('prev').onclick = () => go(-1); $('next').onclick = () => go(1);
$('num').onfocus = e => e.target.select();
$('num').onchange = e => { const n = parseInt(e.target.value, 10); show(n ? n - 1 : cur); };
$('strip').onclick = e => { const b = e.target.closest('button'); if (b) show(+b.dataset.i); };
const divide = v => { $('cut').value = v; $('sheet').style.setProperty('--cut', v + '%'); };
const compare = on => { $('sheet').classList.toggle('compare', on); $('compare').setAttribute('aria-pressed', on); if (on) divide(50); };
$('cut').oninput = e => divide(e.target.value);
$('compare').onclick = () => compare(!$('sheet').classList.contains('compare'));
$('zoom').onclick = () => zoom(!big);
$('sheet').ondblclick = e => zoom(!big, e);
$('file').onchange = e => { const l = [...e.target.files]; e.target.value = ''; if (l.length) open(l); };
let over = 0; const drop = on => { if (!on) over = 0; $('drop').hidden = !on; };
addEventListener('dragenter', e => { e.preventDefault(); over++; drop(true); });
addEventListener('dragleave', () => { if (--over <= 0) drop(false); });
addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', e => { e.preventDefault(); drop(false); const l = [...e.dataTransfer.files]; if (l.length) open(l); });
addEventListener('keydown', e => {
  if (/INPUT|SELECT/.test(e.target.tagName) || e.metaKey || e.ctrlKey || e.altKey || busy) return;
  const f = { ArrowLeft: () => go(-1), ArrowRight: () => go(1), c: () => $('compare').click(), z: () => zoom(!big) }[e.key];
  if (f) { e.preventDefault(); f(); }
});
let was = null;
const ro = new ResizeObserver(() => { const b = bookView(); if (was !== null && was !== b && now && !busy) { sync(); show(cur); } was = b; fit(); }); ro.observe($('view'));

/* ---------- original sample pages ---------- */
function sample(n) {
  return { w: 550, h: 800, async paint(side) {
    const k = side / 1600, [c, g] = blank(1100 * k, side); g.scale(k, k); g.lineJoin = 'round';
    let s = n * 7919 + 17; const R = (a, b) => { s = (s * 48271) % 2147483647; return a + (b - a) * s / 2147483647; };
    const say2 = (x, y, a, b) => { g.fillStyle = '#fff'; g.strokeStyle = '#000'; g.lineWidth = 4; g.beginPath(); g.ellipse(x, y, 140, 72, 0, 0, 7); g.fill(); g.stroke();
      g.fillStyle = '#000'; g.font = '700 32px "Zen Kaku Gothic New",sans-serif'; g.textAlign = 'center'; g.fillText(a, x, y - 6); g.fillText(b, x, y + 32); };
    const kinds = {
      hills(y, h) {
        g.fillStyle = '#000'; for (let j = 0, v = y; v < y + h; v += 9, j++) for (let x = 70 + (j % 2) * 9; x < 1030; x += 18) { g.beginPath(); g.arc(x, v, Math.max(.6, 4.6 - 5 * (v - y) / h), 0, 7); g.fill(); }
        for (const [o, a] of [[.42, 60], [.66, 34]]) { g.beginPath(); g.moveTo(70, y + h); for (let x = 70; x <= 1030; x += 10) g.lineTo(x, y + h * o + Math.sin(x / 120 + n + o * 9) * a + Math.sin(x / 47) * 12); g.lineTo(1030, y + h); g.fillStyle = '#fff'; g.fill(); g.lineWidth = 6; g.strokeStyle = '#000'; g.stroke(); }
        g.lineWidth = 3; for (let i = 0; i < 70; i++) { const x = R(70, 1030), b = y + h - R(0, 40); g.beginPath(); g.moveTo(x, b); g.quadraticCurveTo(x + 6, b - 30, x + R(8, 30), b - R(40, 95)); g.stroke(); }
        say2(245, y + 100, 'It’s quiet', 'today...'); },
      speed(y, h) {
        const X = 550, Y = y + h / 2; g.fillStyle = '#000';
        for (let i = 0; i < 190; i++) { const a = R(0, 6.283), r = R(150, 260), t = R(.003, .016); g.beginPath(); g.moveTo(X + Math.cos(a) * r * 1.4, Y + Math.sin(a) * r * .8); g.lineTo(X + Math.cos(a - t) * 1200, Y + Math.sin(a - t) * 1200); g.lineTo(X + Math.cos(a + t) * 1200, Y + Math.sin(a + t) * 1200); g.fill(); }
        g.save(); g.translate(X, Y); g.rotate(-.09); g.font = '900 128px "Dela Gothic One","Arial Black",sans-serif'; g.textAlign = 'center'; g.lineWidth = 26; g.strokeStyle = '#fff'; g.strokeText('WHOOM', 0, 46); g.fillText('WHOOM', 0, 46); g.restore(); },
      night(y, h) {
        g.fillStyle = '#0c0c0c'; g.fillRect(70, y, 960, h); g.fillStyle = '#fff'; g.beginPath(); g.arc(R(700, 900), y + 125, 72, 0, 7); g.fill();
        for (let i = 0; i < 45; i++) g.fillRect(R(80, 1020), R(y + 10, y + h * .5), 3, 3);
        for (let x = 70; x < 1030;) { const w = R(60, 130), t = R(y + h * .5, y + h * .82); g.fillStyle = '#fff'; g.fillRect(x, t, w, y + h - t); g.lineWidth = 5; g.strokeStyle = '#000'; g.strokeRect(x, t, w, y + h - t); g.fillStyle = '#000'; for (let v = t + 20; v < y + h - 24; v += 36) for (let u = x + 13; u < x + w - 18; u += 27) if (R(0, 1) < .55) g.fillRect(u, v, 13, 20); x += w; } },
    };
    [['hills', 'speed', 'night'], ['night', 'hills', 'speed'], ['speed', 'night', 'hills'], ['hills', 'night', 'speed']][n].forEach((t, i) => {
      const y = [70, 590, 1090][i], h = [490, 470, 440][i]; g.save(); g.beginPath(); g.rect(70, y, 960, h); g.clip(); kinds[t](y, h); g.restore(); g.lineWidth = 7; g.strokeStyle = '#000'; g.strokeRect(70, y, 960, h); });
    return c;
  } };
}

sync();
try { ager = new Ager(); } catch (e) { console.error(e); }
if (!ager) { say('This browser cannot run the paper effect because WebGL 2 is off. Try a current Chrome, Safari or Firefox.'); document.querySelectorAll('button,input,select').forEach(e => e.disabled = true); }
else {
  ager.canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); cancel = true; say('The graphics memory ran out. Reload the page and choose a lower quality.'); });
  pages = [0, 1, 2, 3].map(sample); strip();
  Promise.race([Promise.all([document.fonts.load('400 40px "Dela Gothic One"'), document.fonts.load('700 32px "Zen Kaku Gothic New"')]).catch(() => {}), new Promise(r => setTimeout(r, 1500))]).then(() => { if (book === 'sample') show(1); });
}
}
