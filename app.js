const db = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
const SUBJECTS = ['বাংলা','ইংরেজি','বাংলাদেশ বিষয়াবলি','আন্তর্জাতিক বিষয়াবলি','গাণিতিক যুক্তি','সাধারণ বিজ্ঞান','কম্পিউটার ও তথ্য প্রযুক্তি','মানসিক দক্ষতা','নৈতিকতা, মূল্যবোধ ও সু-শাসন','ভূগোল, পরিবেশ ও দুর্যোগ ব্যবস্থাপনা'];
const $ = s => document.querySelector(s), app = $('#app');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const say = t => $('#msg').textContent = t || '';
let tick;
async function rpc(f, a) { const {data, error} = await db.rpc(f, a); if (error) throw Error(error.message); return data; }
const run = fn => async (...a) => { say(''); try { await fn(...a); } catch (e) { say(e.message + (/fetch/i.test(e.message) ? '\nCannot reach the database. If the project is paused, restore it in Supabase, then retry.' : '')); } };
function show(html) { clearInterval(tick); app.innerHTML = html; }
function on(sel, fn, ev = 'click') { app.querySelectorAll(sel).forEach(el => el['on' + ev] = run(() => fn(el))); }
function save(name, blob) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); }

function streak(d) {
  const by = {}; d.days.forEach(([u, day]) => (by[day] ||= new Set()).add(u));
  const ok = Object.keys(by).filter(k => by[k].size >= d.members).sort();
  if (!ok.length) return [0, 0];
  const today = new Date().toLocaleDateString('en-CA', {timeZone: 'Asia/Dhaka'});
  let cur = 0, best = 0, grace = -99, i = 0;
  for (let t = Date.parse(ok[0]); t <= Date.parse(today); t += 864e5, i++) {
    const day = new Date(t).toISOString().slice(0, 10);
    if (ok.includes(day)) cur++;
    else if (day !== today) { if (i - grace >= 7) grace = i; else cur = 0; }
    best = Math.max(best, cur);
  }
  return [cur, best];
}

const pages = {
 async Home() {
  const d = await rpc('dashboard'), [c, b] = streak(d);
  show(`<p>Streak <b>${c}</b> days. Best ${b}. MIN days used ${d.min_days}.</p>
  <h2>Start an exam</h2><select id="type"><option value="short">Short (10)</option><option value="long">Long (30)</option><option value="mock">Mock (200)</option></select>
  <select id="sub">${SUBJECTS.map(s => `<option>${s}</option>`).join('')}</select> <input id="topic" placeholder="Topic (optional)">
  <label><input type="checkbox" id="part"> Allow a partial exam if questions are short</label><button id="go">Start exam</button>
  <h2>Shared by your partner</h2>${d.invites.map(x => `<button data-join="${x.grp}">Take ${esc(x.type)} (${x.total})</button>`).join('') || 'None yet. Every exam one of you starts appears for the other here.'}
  <h2>Your exams</h2>${d.mine.map(x => `<button data-open="${x.id}">#${x.id} ${x.type}: ${x.done ? x.score + '/' + x.total : 'resume'}</button> `).join('') || 'No exams yet. Import a pack, then start one.'}`);
  on('#go', async () => openExam(await rpc('start_exam', {p_type: $('#type').value, p_subject: $('#sub').value, p_topic: $('#topic').value.trim(), p_partial: $('#part').checked})));
  on('[data-join]', async el => openExam(await rpc('join_exam', {p_grp: el.dataset.join})));
  on('[data-open]', el => openExam(+el.dataset.open));
 },
 async Import() {
  show(`<h2>Import packs</h2><input type="file" id="file" accept=".json"><textarea id="json" placeholder="Paste pack JSON (one pack, or a backup list)"></textarea><button id="imp">Import</button>`);
  on('#file', async el => $('#json').value = await el.files[0].text(), 'change');
  on('#imp', async () => {
   const parsed = JSON.parse($('#json').value), list = [].concat(parsed);
   const errors = list.flatMap(validate); if (errors.length) throw Error(errors.join('\n'));
   const out = []; for (const p of list) out.push(p.pack_id + ': ' + await rpc('import_pack', {p}));
   say(out.join('\n'));
  });
 },
 async Reader() {
  const packs = await rpc('export_packs');
  show(`<h2>Notes and written answers</h2><input id="find" placeholder="Search subject, topic, date, source, keyword">
  <p><button id="md">Download Markdown zip</button> <button id="bk">Download JSON backup</button></p><div id="list"></div>`);
  const entries = packs.flatMap(p => { const g = {};
   [...p.mcqs.map(x => [x, 0]), ...(p.written_items || []).map(x => [x, 1])].forEach(([x, w]) => {
    const e = g[x.subject + '|' + x.topic] ||= {p, subject: x.subject, topic: x.topic, w: [], src: new Set()};
    if (w) e.w.push(x); if (x.source?.doc) e.src.add(`${x.source.doc}, ${x.source.locator || ''} (${x.source.confidence || 'unverified'})`);
   }); return Object.values(g); });
  const text = e => `${e.p.study_notes_md ? 'Pack notes\n' + e.p.study_notes_md + '\n\n' : ''}${e.w.map(w => w.prompt + '\n' + w.model_answer_md).join('\n\n')}\n\nSources\n${[...e.src].join('\n')}`;
  const draw = () => { const k = $('#find').value.toLowerCase();
   $('#list').innerHTML = entries.filter(e => (e.subject + e.topic + e.p.date + text(e)).toLowerCase().includes(k))
    .map(e => `<details class="q"><summary>${esc(e.subject)}: ${esc(e.topic)}, ${esc(e.p.date)}</summary>${esc(text(e))}</details>`).join('') || 'Nothing found.'; };
  draw(); $('#find').oninput = draw;
  on('#bk', () => save('duobcs-backup.json', new Blob([JSON.stringify(packs, null, 1)])));
  on('#md', async () => { const z = new JSZip(), f = s => String(s).replace(/[\/\\:*?"<>|]/g, '-');
   entries.forEach(e => z.file(`archive/${f(e.subject)}/${f(e.topic)}/${f(e.p.date)}_${f(e.p.pack_id)}.md`, text(e)));
   save('duobcs-notes.zip', await z.generateAsync({type: 'blob'})); });
 },
 async Mistakes() {
  show(`<h2>Mistake bank</h2><p>Wrong and skipped questions from the last <input id="days" type="number" value="60" min="1"> days</p><button id="csv">Download CSV</button>`);
  on('#csv', async () => { const r = await rpc('mistakes', {p_days: +$('#days').value});
   if (!r.length) return say('No mistakes in that period.');
   const cell = v => { let s = typeof v === 'object' && v ? JSON.stringify(v) : String(v ?? ''); if (/^[=+\-@]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
   save('mistakes.csv', new Blob(['\ufeff' + [Object.keys(r[0]), ...r.map(Object.values)].map(x => x.map(cell).join(',')).join('\n')])); });
 }
};

function validate(p) {
 const e = [], bad = m => e.push(`${p?.pack_id || 'pack'}: ${m}`);
 if (p?.schema_version !== '2.0') bad('schema_version must be "2.0"');
 if (!p?.pack_id || !p.title) bad('pack_id and title are required');
 const m = /^(\d\d)\/(\d\d)\/(\d{4})$/.exec(p?.date), d = m && new Date(Date.UTC(m[3], m[2] - 1, m[1]));
 if (!d || d.getUTCDate() != m[1] || d.getUTCMonth() != m[2] - 1) bad('date must be a real dd/mm/yyyy date');
 if (!['FULL','MIN'].includes(p?.mode_tag)) bad('mode_tag must be FULL or MIN');
 if (!p?.mcqs?.length) bad('mcqs is empty');
 const ids = new Set();
 (p?.mcqs || []).forEach((q, i) => { const at = `mcqs[${i}] `;
  if (!q.id || ids.has(q.id)) bad(at + 'missing or duplicate id'); ids.add(q.id);
  if (!SUBJECTS.includes(q.subject)) bad(at + 'unknown subject');
  if (!q.topic || !q.question) bad(at + 'topic and question are required');
  if (!['A','B','C','D'].every(k => q.options?.[k])) bad(at + 'needs options A to D');
  if (!['A','B','C','D'].includes(q.answer)) bad(at + 'answer must be A to D');
  if (q.source) q.source.confidence ||= 'unverified';
 });
 (p?.written_items || []).forEach((w, i) => { if (!SUBJECTS.includes(w.subject) || !w.prompt || !w.model_answer_md) bad(`written_items[${i}] is incomplete`); });
 return e;
}

async function openExam(id) {
 const x = await rpc('get_exam', {p_id: id}), key = 'draft' + id;
 let ans = x.answers; if (!x.done) try { ans = JSON.parse(localStorage.getItem(key)) || {}; } catch {}
 const result = q => { const mine = ans[q.id], miss = mine !== q.answer, pm = q.peer !== q.answer;
  const tag = !x.has_peer ? '' : miss && pm ? 'Shared trap' : miss ? 'My blind spot' : pm ? 'Partner blind spot' : '';
  const s = q.source || {};
  return `<p class="${miss ? 'bad' : 'ok'}">Yours: ${mine || 'skipped'}. Correct: ${q.answer}.${x.has_peer ? ' Partner: ' + (q.peer || 'skipped') + '.' : ''} <b>${tag}</b></p>
  ${esc(q.explanation)}\nTrap: ${esc(q.trap)}\nSource: ${esc([s.doc, s.locator, s.excerpt, s.confidence].filter(Boolean).join(', '))}
  <p><select data-fix="${q.id}">${['A','B','C','D'].map(k => `<option ${k === q.answer ? 'selected' : ''}>${k}</option>`).join('')}</select> <button data-save="${q.id}">Correct the answer key</button> <button data-flag="${q.id}" data-on="${q.flagged}">${q.flagged ? 'Unflag' : 'Flag question'}</button></p>`; };
 show(`<h2>${x.done ? `Score ${x.score}/${x.items.length} (${x.correct} right, ${x.wrong} wrong)` : 'Exam in progress'}${x.type === 'mock' && x.items.length < 200 ? ', partial' : ''}</h2><p id="clock"></p>
 ${x.items.map((q, i) => `<div class="q"><b>${i + 1}. ${esc(q.question)}</b>${['A','B','C','D'].map(k => `<label><input type="radio" name="q${q.id}" value="${k}" data-q="${q.id}" ${ans[q.id] === k ? 'checked' : ''} ${x.done ? 'disabled' : ''}> ${k}. ${esc(q.options[k])}</label>`).join('')}${x.done ? result(q) : `<button data-clear="${q.id}">Clear</button>`}</div>`).join('')}
 ${x.done ? '' : '<button id="sub">Submit answers</button> <span id="confirm"></span>'}`);
 const keep = () => { try { localStorage.setItem(key, JSON.stringify(ans)); } catch {} };
 if (!x.done) {
  const clock = () => { let s = Math.floor((Date.now() - Date.parse(x.started)) / 1000);
   const left = x.type === 'mock'; if (left) s = 7200 - s;
   $('#clock').textContent = (left ? (s < 0 ? 'Over time by ' : 'Time left ') : 'Elapsed ') + new Date(Math.abs(s) * 1000).toISOString().slice(11, 19); };
  clock(); tick = setInterval(clock, 1000);
  on('[data-q]', el => { ans[el.dataset.q] = el.value; keep(); }, 'change');
  on('[data-clear]', el => { delete ans[el.dataset.clear]; app.querySelectorAll(`[data-q="${el.dataset.clear}"]`).forEach(r => r.checked = false); keep(); });
  on('#sub', () => { $('#confirm').innerHTML = `${x.items.length - Object.keys(ans).length} unanswered. <button id="yes">Confirm submit</button>`;
   on('#yes', async () => { await rpc('submit_exam', {p_id: id, p_answers: ans}); try { localStorage.removeItem(key); } catch {} await openExam(id); scrollTo(0, 0); }); });
 } else {
  const fix = async (q, a, f) => { await rpc('fix_question', {p_qid: q, p_answer: a, p_flag: f}); await openExam(id); say('Saved and regraded.'); };
  on('[data-save]', el => fix(+el.dataset.save, $(`[data-fix="${el.dataset.save}"]`).value, false));
  on('[data-flag]', el => fix(+el.dataset.flag, null, el.dataset.on !== 'true'));
 }
}

function login() {
 $('#nav').hidden = true;
 show(`<input id="em" type="email" placeholder="Email"> <input id="pw" type="password" placeholder="Password"> <button id="in">Sign in</button>`);
 on('#in', async () => { const {error} = await db.auth.signInWithPassword({email: $('#em').value, password: $('#pw').value}); if (error) throw error; await start(); });
}
const start = run(async () => {
 const {data} = await db.auth.getSession(); if (!data.session) return login();
 const nav = $('#nav'); nav.hidden = false;
 nav.innerHTML = Object.keys(pages).map(n => `<button>${n}</button>`).join('') + '<button>Sign out</button>';
 [...nav.children].forEach(b => b.onclick = run(async () => { if (b.textContent === 'Sign out') { await db.auth.signOut(); return login(); } await pages[b.textContent](); }));
 await pages.Home();
});
start();
