// NeoXAI Browser: asks the NeoXAI server for one action at a time, shows it, and carries it out in the tab where the task started.
const $ = id => document.getElementById(id);
const DEFAULTS = { server: 'https://chat.neoxai.website', shots: true, approveAll: false };
const MAX_STEPS = 30;
const RISKY_WORDS = /\b(buy|pay|purchase|checkout|check out|place order|order now|send|post|publish|tweet|reply|delete|remove|transfer|confirm|subscribe|unsubscribe|sign up|accept|agree|submit|book now|reserve|donate)\b/i;

let cfg = { ...DEFAULTS }, running = false, stopFlag = false, waiting = null;

/* ---------- settings ---------- */
chrome.storage.local.get(DEFAULTS).then(v => { cfg = { ...DEFAULTS, ...v }; $('server').value = cfg.server; $('shots').checked = cfg.shots; $('approveAll').checked = cfg.approveAll; });
const save = () => { cfg = { server: ($('server').value.trim() || DEFAULTS.server).replace(/\/+$/, ''), shots: $('shots').checked, approveAll: $('approveAll').checked }; chrome.storage.local.set(cfg); };
['server', 'shots', 'approveAll'].forEach(id => $(id).addEventListener('change', save));
$('gear').onclick = () => { const s = $('settings'); s.hidden = !s.hidden; $('gear').setAttribute('aria-expanded', String(!s.hidden)); };

/* ---------- log ---------- */
const log = $('log');
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const push = node => { const i = $('intro'); if (i) i.remove(); log.appendChild(node); log.scrollTop = log.scrollHeight; return node; };
const say = (text, cls = 'bot') => push(el('div', 'msg ' + cls, text));
const LABEL = { click: 'Click', type: 'Type', select: 'Choose', scroll: 'Scroll', navigate: 'Open', back: 'Back', wait: 'Wait' };
function stepLine(a, desc, ok = true) {
  const d = el('div', 'step' + (ok ? '' : ' fail')); d.append(el('span', 'k', LABEL[a.action] || a.action), el('span', null, desc)); return push(d);
}
const status = (on, text) => { $('status').hidden = !on; if (text) $('statusText').textContent = text; $('go').disabled = on; };

/* ---------- waiting for the person: approve a risky step, or answer a question ---------- */
function askApproval(title, detail) {
  return new Promise(res => {
    const c = el('div', 'approve'); c.append(el('b', null, title), el('p', null, detail));
    const acts = el('div', 'acts'), yes = el('button', 'yes', 'Allow'), no = el('button', null, 'Don’t allow'); yes.type = no.type = 'button';
    acts.append(yes, no); c.appendChild(acts); push(c); yes.focus();
    const done = v => { waiting = null; c.querySelectorAll('button').forEach(b => b.disabled = true); c.querySelector('p').textContent += v ? ' (allowed)' : ' (not allowed)'; res(v); };
    yes.onclick = () => done(true); no.onclick = () => done(false); waiting = () => done(false);
  });
}
function askReply(question) {
  return new Promise(res => {
    say(question);
    const c = el('div', 'reply'), ta = el('textarea'); ta.rows = 2; ta.placeholder = 'Your answer…'; ta.setAttribute('aria-label', 'Your answer');
    const acts = el('div', 'acts'), yes = el('button', 'yes', 'Continue'), no = el('button', null, 'Stop'); yes.type = no.type = 'button';
    acts.append(yes, no); c.append(ta, acts); push(c); ta.focus();
    const done = v => { waiting = null; c.remove(); if (v) say(v, 'user'); res(v); };
    yes.onclick = () => done(ta.value.trim() || 'Go ahead.'); no.onclick = () => done(null); waiting = () => done(null);
    ta.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); yes.click(); } });
  });
}

/* ---------- runs inside the page: list what can be clicked or typed into ---------- */
function snapshot() {
  const SEL = 'a[href],button,input:not([type=hidden]),select,textarea,summary,[role=button],[role=link],[role=tab],[role=menuitem],[role=checkbox],[role=radio],[role=option],[role=switch],[role=combobox],[role=textbox],[contenteditable=""],[contenteditable=true],[onclick],[tabindex]:not([tabindex="-1"])';
  document.querySelectorAll('[data-neoxai-id]').forEach(e => e.removeAttribute('data-neoxai-id'));
  const vis = e => { const r = e.getBoundingClientRect(); if (r.width < 2 || r.height < 2) return false; const s = getComputedStyle(e); if (s.visibility === 'hidden' || s.display === 'none' || +s.opacity === 0) return false; return r.bottom > -innerHeight * 0.5 && r.top < innerHeight * 1.5; };
  const label = e => (e.getAttribute('aria-label') || e.innerText || e.value || e.getAttribute('placeholder') || e.getAttribute('title') || e.getAttribute('alt') || (e.querySelector && e.querySelector('img[alt]') ? e.querySelector('img[alt]').alt : '') || e.name || '').replace(/\s+/g, ' ').trim().slice(0, 90);
  const secret = e => e.type === 'password' || /cc-|one-time-code/.test(e.autocomplete || '') || /card.?number|cvc|cvv|security code/i.test((e.name || '') + ' ' + (e.id || '') + ' ' + (e.getAttribute('aria-label') || ''));
  const out = []; let n = 0;
  for (const e of document.querySelectorAll(SEL)) {
    if (out.length >= 220) break; if (!vis(e) || e.closest('[aria-hidden=true]')) continue;
    const id = ++n; e.setAttribute('data-neoxai-id', id);
    const tag = e.tagName.toLowerCase(), it = { id, tag, text: label(e) };
    if (e.type && tag === 'input') it.type = e.type; if (e.getAttribute('role')) it.role = e.getAttribute('role');
    if (secret(e)) { it.type = 'secret'; } else if ((tag === 'input' || tag === 'textarea') && e.value && e.type !== 'submit' && e.type !== 'button') it.value = String(e.value).slice(0, 60);
    if (tag === 'select') it.value = e.options[e.selectedIndex] ? e.options[e.selectedIndex].text : '';
    if (tag === 'a' && e.href && !e.href.startsWith('javascript:')) it.href = e.href.slice(0, 160);
    if (e.disabled) it.text += ' (disabled)';
    out.push(it);
  }
  const text = (document.body ? document.body.innerText : '').replace(/\n{3,}/g, '\n\n').slice(0, 6000);
  return { url: location.href, title: document.title, text, elements: out, scroll: Math.round(scrollY) + ' of ' + Math.max(0, document.documentElement.scrollHeight - innerHeight) };
}

/* ---------- runs inside the page: carry out one action ---------- */
function act(a) {
  const flash = e => { try { const r = e.getBoundingClientRect(), o = document.createElement('div');
    o.style.cssText = `position:fixed;left:${r.left - 4}px;top:${r.top - 4}px;width:${r.width + 8}px;height:${r.height + 8}px;border:3px solid #7c5cff;border-radius:8px;box-shadow:0 0 0 4px rgba(124,92,255,.25);z-index:2147483647;pointer-events:none;transition:opacity .4s`;
    document.documentElement.appendChild(o); setTimeout(() => { o.style.opacity = '0'; setTimeout(() => o.remove(), 450); }, 700); } catch (x) {} };
  if (a.action === 'scroll') { scrollBy({ top: (a.direction === 'up' ? -1 : 1) * innerHeight * 0.8, behavior: 'instant' }); return { ok: true, result: 'scrolled ' + (a.direction || 'down') }; }
  if (a.action === 'back') { history.back(); return { ok: true, result: 'went back' }; }
  const e = document.querySelector(`[data-neoxai-id="${Number(a.id)}"]`);
  if (!e) return { ok: false, result: 'element ' + a.id + ' is no longer on the page' };
  e.scrollIntoView({ block: 'center', inline: 'nearest' }); flash(e);
  const secret = e.type === 'password' || /cc-|one-time-code/.test(e.autocomplete || '') || /card.?number|cvc|cvv|security code/i.test((e.name || '') + ' ' + (e.id || '') + ' ' + (e.getAttribute('aria-label') || ''));
  if (a.action === 'click') {
    e.focus({ preventScroll: true });
    for (const t of ['pointerdown', 'mousedown', 'pointerup', 'mouseup']) e.dispatchEvent(new (t.startsWith('pointer') ? PointerEvent : MouseEvent)(t, { bubbles: true, cancelable: true, view: window }));
    e.click(); return { ok: true, result: 'clicked' };
  }
  if (a.action === 'type') {
    if (secret) return { ok: false, result: 'refused: this is a password or payment field, the person must type it' };
    e.focus();
    const text = String(a.text || '');
    if (e.isContentEditable) { document.execCommand('selectAll', false); document.execCommand('insertText', false, text); }
    else { const proto = e.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype; const set = Object.getOwnPropertyDescriptor(proto, 'value').set;
      set.call(e, text); e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); }
    if (a.enter) {
      for (const t of ['keydown', 'keypress', 'keyup']) e.dispatchEvent(new KeyboardEvent(t, { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true }));
      if (e.form) { try { e.form.requestSubmit(); } catch (x) { e.form.submit(); } }
    }
    return { ok: true, result: 'typed' + (a.enter ? ' and pressed Enter' : '') };
  }
  if (a.action === 'select') {
    if (e.tagName !== 'SELECT') { e.click(); return { ok: true, result: 'opened the list' }; }
    const want = String(a.value || '').toLowerCase(), o = [...e.options].find(o => o.text.toLowerCase() === want || o.value.toLowerCase() === want) || [...e.options].find(o => o.text.toLowerCase().includes(want));
    if (!o) return { ok: false, result: 'no option matching "' + a.value + '"' };
    e.value = o.value; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); return { ok: true, result: 'chose "' + o.text + '"' };
  }
  return { ok: false, result: 'unknown action' };
}

/* ---------- helpers that talk to Chrome ---------- */
const inPage = async (tabId, func, args = []) => { const [r] = await chrome.scripting.executeScript({ target: { tabId }, func, args }); return r && r.result; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
function settle(tabId, ms = 8000) {   // wait for a page load to finish, if one starts
  return new Promise(res => {
    let started = false; const t = setTimeout(done, ms), early = setTimeout(() => { if (!started) done(); }, 1200);
    function on(id, info) { if (id !== tabId) return; if (info.status === 'loading') started = true; if (info.status === 'complete' && started) done(); }
    function done() { clearTimeout(t); clearTimeout(early); chrome.tabs.onUpdated.removeListener(on); setTimeout(res, 400); }
    chrome.tabs.onUpdated.addListener(on);
  });
}
const blocked = url => !/^https?:/i.test(url || '') || /^https:\/\/(chrome\.google\.com\/webstore|chromewebstore\.google\.com)/i.test(url);
async function shot(windowId) {
  if (!cfg.shots) return '';
  try { return await chrome.tabs.captureVisibleTab(windowId, { format: 'jpeg', quality: 45 }); } catch (e) { return ''; }
}
function describe(a, page) {
  const t = page && page.elements.find(x => x.id === a.id);
  const name = t ? (t.text ? `“${t.text}”` : t.tag) : '';
  switch (a.action) {
    case 'click': return `Click ${name}`; case 'type': return `Type “${a.text}” into ${name}${a.enter ? ' and press Enter' : ''}`;
    case 'select': return `Choose “${a.value}” in ${name}`; case 'navigate': return `Open ${a.url}`; case 'scroll': return `Scroll ${a.direction || 'down'}`;
    case 'back': return 'Go back'; default: return a.reason || a.action;
  }
}

/* ---------- the task loop ---------- */
async function run(task) {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab) return say('I could not find the current tab.', 'err');
  if (blocked(tab.url)) return say('Chrome does not let extensions work on this page (like new tabs, settings or the Chrome Web Store). Open a normal website and try again.', 'err');
  running = true; stopFlag = false; status(true, 'Reading the page…'); say(task, 'user');
  const steps = []; let fullTask = task;
  try {
    for (let i = 0; i < MAX_STEPS && !stopFlag; i++) {
      const cur = await chrome.tabs.get(tab.id).catch(() => null);
      if (!cur) { say('The tab was closed, so I stopped.', 'err'); break; }
      if (blocked(cur.url)) { say('This page can’t be controlled by extensions, so I stopped here.', 'err'); break; }
      status(true, 'Reading the page…');
      let page; try { page = await inPage(tab.id, snapshot); } catch (e) { await sleep(800); page = await inPage(tab.id, snapshot).catch(() => null); }
      if (!page) { say('I could not read this page.', 'err'); break; }
      const screenshot = cur.active ? await shot(cur.windowId) : '';
      status(true, 'Thinking…');
      let a;
      try {
        const r = await fetch(cfg.server + '/api/agent', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ task: fullTask, steps, page, screenshot }) });
        a = await r.json().catch(() => ({}));
        if (!r.ok) { say(a.error || ('The NeoXAI server answered ' + r.status + '.'), 'err'); break; }
      } catch (e) { say('I could not reach NeoXAI at ' + cfg.server + '. Check your connection or the server in Settings.', 'err'); break; }
      if (stopFlag) break;
      if (a.action === 'done') { say(a.message || 'Done.'); break; }
      if (a.action === 'ask') {
        status(true, 'Waiting for you…');
        const ans = await askReply(a.message || 'What should I do next?');
        if (ans == null || stopFlag) { say('Stopped.', 'err'); break; }
        fullTask += '\nThe person replied: ' + ans; steps.push({ action: a, result: 'asked; the person replied: ' + ans }); continue;
      }
      const target = page.elements.find(x => x.id === a.id);
      if ((a.action === 'type') && target && target.type === 'secret') {
        steps.push({ action: a, result: 'refused: secret field' });
        const ans = await askReply('This box is for a password or payment details, so please type it yourself in the page, then press Continue.');
        if (ans == null || stopFlag) { say('Stopped.', 'err'); break; } continue;
      }
      const desc = describe(a, page);
      const risky = a.risky || (a.action === 'click' && target && RISKY_WORDS.test(target.text)) || (a.action === 'type' && a.enter && target && target.tag === 'textarea');
      if (risky || (cfg.approveAll && a.action !== 'scroll' && a.action !== 'wait')) {
        status(true, 'Waiting for you…');
        const ok = await askApproval(risky ? 'This step needs your OK' : 'Next step', desc + (a.reason ? ' — ' + a.reason : ''));
        if (stopFlag) break;
        if (!ok) { steps.push({ action: a, result: 'the person did not allow this step; do something else or ask' }); stepLine(a, desc + ' (skipped)', false); continue; }
      }
      status(true, a.reason || desc);
      let res;
      if (a.action === 'navigate') { await chrome.tabs.update(tab.id, { url: a.url }); await settle(tab.id, 15000); res = { ok: true, result: 'opened' }; }
      else if (a.action === 'wait') { await sleep(1500); res = { ok: true, result: 'waited' }; }
      else {
        const p = settle(tab.id);
        res = await inPage(tab.id, act, [a]).catch(e => ({ ok: false, result: 'could not run on this page: ' + (e.message || e) }));
        await p;
      }
      stepLine(a, desc + (res && !res.ok ? ' — ' + res.result : ''), res && res.ok);
      steps.push({ action: a, result: (res && res.result) || 'no result' });
      if (i === MAX_STEPS - 1) say('I stopped after ' + MAX_STEPS + ' steps. Tell me what to do next.');
    }
    if (stopFlag) say('Stopped.', 'err');
  } finally { running = false; status(false); if (waiting) waiting(); }
}

/* ---------- input ---------- */
const box = $('task');
box.addEventListener('input', () => { box.style.height = 'auto'; box.style.height = Math.min(box.scrollHeight, 160) + 'px'; });
box.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('form').requestSubmit(); } });
$('form').onsubmit = e => { e.preventDefault(); const t = box.value.trim(); if (!t || running) return; box.value = ''; box.style.height = 'auto'; run(t); };
$('stop').onclick = () => { stopFlag = true; if (waiting) waiting(); status(true, 'Stopping…'); };
document.querySelectorAll('.ideas button').forEach(b => b.onclick = () => { box.value = b.textContent; box.focus(); });
