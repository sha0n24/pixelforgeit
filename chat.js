/* chat.js - internal messaging between Managers and Sales Executives.
   Talks only to the site's own backend. Every rule (who may talk to whom, who may read what) is enforced on the server. */
const CHAT = (() => {
  const S = { users: [], sel: null, th: null, q: '', loaded: false, ver: '', counts: {}, unread: 0, polled: false };
  const g = id => document.getElementById(id);
  const initials = n => (String(n).replace(/[^A-Za-z0-9 ]/g, '').trim().split(/\s+/).map(w => w[0]).slice(0, 2).join('') || '#').toUpperCase();
  const tm = iso => new Date(iso).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
  const day = iso => { const d = new Date(iso), n = new Date(), y = new Date(n - 864e5), k = x => x.toDateString(); return k(d) === k(n) ? 'Today' : k(d) === k(y) ? 'Yesterday' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }); };
  const when = iso => new Date(iso).toDateString() === new Date().toDateString() ? tm(iso) : new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  const link = s => esc(s).replace(/(https?:\/\/[^\s<]+)/g, u => { const m = u.match(/^(.*?)([.,!?)]*)$/); return `<a href="${m[1]}" target="_blank" rel="noopener noreferrer">${m[1]}</a>${m[2]}`; });
  const cls = r => r === 'Manager' ? 'mgr' : 'exe';
  const status = (p) => p.online ? 'Online' : p.seen ? 'Last seen ' + when(p.seen) + (new Date(p.seen).toDateString() === new Date().toDateString() ? '' : '') : 'Offline';

  function setUnread(n) {
    S.unread = n; const b = g('chatBadge');
    if (b) { b.textContent = n; b.hidden = !n; }
    document.title = (n ? '(' + n + ') ' : '') + PAGE_TITLE;
  }

  /* ---------- people list ---------- */
  function renderList() {
    const q = S.q.trim().toLowerCase();
    const rows = S.users.filter(u => !q || u.name.toLowerCase().includes(q) || u.role.toLowerCase().includes(q) || (u.last || '').toLowerCase().includes(q));
    g('msUsers').innerHTML = rows.map(u => `<li class="ms-user${u.id === S.sel ? ' on' : ''}${u.unread ? ' unread' : ''}" data-id="${esc(u.id)}" tabindex="0" role="button" aria-label="${esc(u.name)}${u.unread ? ', ' + u.unread + ' unread' : ''}">
        <span class="ms-av ${cls(u.role)}">${esc(initials(u.name))}<i class="ms-dot${u.online ? ' on' : ''}" title="${u.online ? 'Online' : 'Offline'}"></i></span>
        <div class="ms-um"><div class="ms-un"><b>${esc(u.name)}</b>${u.lastAt ? `<time>${when(u.lastAt)}</time>` : ''}</div>
        <div class="ms-ul"><span class="ms-prev">${u.last ? (u.lastMine ? 'You: ' : '') + esc(u.last) : `<em>${esc(u.role)} · start a conversation</em>`}</span>${u.unread ? `<span class="ms-unb">${u.unread}</span>` : ''}</div>
        ${u.last ? `<small class="ms-role ${cls(u.role)}">${esc(u.role)}</small>` : ''}</div></li>`).join('')
      || `<li class="ms-note">${S.users.length ? 'Nobody matches your search.' : 'There is nobody to message yet.'}</li>`;
  }
  async function fetchList() {
    const d = await api('chatList');
    S.users = d.rows; S.ver = d.ver; S.loaded = true; S.counts = {};
    d.rows.forEach(u => { S.counts[u.id] = u.unread; });
    setUnread(d.total);
    return d;
  }

  /* ---------- conversation ---------- */
  function msgHtml(m) {
    const t = m.deleted ? '<span class="ms-del">🚫 This message was deleted</span>' : link(m.body);
    const tick = !m.mine || m.deleted ? '' : m.failed ? '<span class="er" title="Not sent">⚠</span>' : m.sending ? '🕓' : m.read ? '<span class="rd" title="Read">✓✓</span>' : '<span title="Sent">✓</span>';
    return `<div class="ms-m ${m.mine ? 'mine' : 'theirs'}${m.failed ? ' failed' : ''}" data-id="${esc(m.id)}"><div class="ms-t">${t}</div>
      <div class="ms-mt">${tm(m.at)} ${tick}</div>${m.failed ? `<button type="button" class="ms-retry" data-act="retry">Not sent. Tap to try again</button>` : ''}
      ${m.mine && !m.deleted && !m.sending && !m.failed ? '<button type="button" class="ms-x" data-act="del" title="Delete my message" aria-label="Delete my message">🗑</button>' : ''}</div>`;
  }
  function renderMsgs(stick) {
    const box = g('msMsgs'); if (!box || !S.th) return;
    const atEnd = stick || box.scrollHeight - box.scrollTop - box.clientHeight < 80;
    let d = '', h = '';
    S.th.messages.forEach(m => { const x = day(m.at); if (x !== d) { d = x; h += `<div class="ms-day"><span>${esc(x)}</span></div>`; } h += msgHtml(m); });
    box.innerHTML = h || '<div class="ms-empty">No messages yet. Say hello 👋</div>';
    if (atEnd) box.scrollTop = box.scrollHeight;
  }
  function renderHead() {
    const p = S.th.peer;
    g('msHead').innerHTML = `<button type="button" class="ghost ms-back" data-act="back" aria-label="Back to the list">←</button>
      <span class="ms-av ${cls(p.role)}">${esc(initials(p.name))}<i class="ms-dot${p.online ? ' on' : ''}"></i></span>
      <div class="ms-hm"><b>${esc(p.name)}</b><small>${esc(p.role)} · <span class="${p.online ? 'ms-on' : ''}">${esc(status(p))}</span></small></div>`;
  }
  function chatShell() {
    g('msChat').innerHTML = `<div class="ms-head" id="msHead"></div><div class="ms-msgs" id="msMsgs" aria-live="polite"></div>
      <div class="ms-foot"><div class="ms-stat" id="msStat" role="status"></div><div class="ms-comp">
        <textarea id="msText" rows="1" maxlength="2000" placeholder="Type a message (Enter = send, Shift+Enter = new line)" aria-label="Message"></textarea>
        <button type="button" data-act="send">Send</button></div></div>`;
  }
  async function open(id) {
    S.sel = id; S.th = null; g('msRoot').dataset.view = 'chat'; renderList();
    g('msChat').innerHTML = '<div class="ms-head"><span class="sk" style="width:200px;height:2rem"></span></div><div class="ms-msgs"><span class="sk" style="width:55%;height:2.4rem;margin:.4rem"></span><span class="sk" style="width:40%;height:2.4rem;margin:.4rem 0 .4rem auto"></span></div><div class="ms-foot"></div>';
    try { S.th = await api('chatThread', { peerId: id }); } catch (e) { toast(e.message, true); g('msChat').innerHTML = `<div class="ms-empty">${esc(e.message)}</div>`; return; }
    if (S.sel !== id) return;
    chatShell(); renderHead(); renderMsgs(true); g('msText').focus();
    markRead();
  }
  async function markRead() {
    const u = S.users.find(x => x.id === S.sel);
    if (!u || !u.unread || document.hidden) return;
    try { await api('chatRead', { peerId: S.sel }); u.unread = 0; S.counts[u.id] = 0; setUnread(S.users.reduce((s, x) => s + x.unread, 0)); renderList(); } catch (e) { /* tried again next time */ }
  }
  async function refreshThread() {
    if (!S.sel) return;
    try {
      const id = S.sel, t = await api('chatThread', { peerId: id }); if (S.sel !== id || !S.th) return;
      const pending = S.th.messages.filter(m => m.sending || m.failed);
      S.th = t; pending.forEach(m => S.th.messages.push(m));
      S.ver = t.ver; renderHead(); renderMsgs(false);
      if (t.messages.some(m => !m.mine && !m.read)) { const u = S.users.find(x => x.id === id); if (u) u.unread = Math.max(u.unread, 1); markRead(); }
    } catch (e) { /* the next check tries again */ }
  }

  /* ---------- sending and deleting ---------- */
  function flash(text, bad) { const s = g('msStat'); if (!s) return; s.textContent = text; s.className = 'ms-stat' + (bad ? ' bad' : ''); clearTimeout(flash.t); flash.t = setTimeout(() => { s.textContent = ''; }, 2500); }
  async function deliver(tmp) {
    try { const r = await api('chatSend', { peerId: S.sel, text: tmp.body }); tmp.id = r.id; tmp.at = r.at; tmp.sending = false; tmp.failed = false; flash('Sent ✓'); }
    catch (e) { tmp.sending = false; tmp.failed = true; flash(e.message, true); toast(e.message, true); }
    renderMsgs(true); fetchList().then(renderList).catch(() => {});
  }
  function send() {
    const ta = g('msText'); if (!ta || !S.sel || !S.th) return;
    const text = ta.value.replace(/\s+$/, '').replace(/^\s+/, ''); if (!text) return;
    if (text.length > 2000) return flash('A message can have at most 2000 characters.', true);
    const tmp = { id: 'tmp' + Date.now(), mine: true, body: text, at: new Date().toISOString(), read: false, sending: true };
    ta.value = ''; ta.style.height = ''; S.th.messages.push(tmp); renderMsgs(true); deliver(tmp);
  }
  async function del(id) {
    if (!confirm('Delete this message for everyone?')) return;
    try { await api('chatDelete', { msgId: id }); const m = S.th.messages.find(x => x.id === id); if (m) { m.deleted = true; m.body = ''; } renderMsgs(false); fetchList().then(renderList).catch(() => {}); flash('Message deleted'); }
    catch (e) { toast(e.message, true); }
  }

  /* ---------- notifications ---------- */
  function desktop(u) {
    if ('Notification' in window && Notification.permission === 'granted' && document.hidden) { try { new Notification('New message from ' + u.name, { body: u.last }); } catch (e) {} }
  }
  async function announce() {   // a new message arrived while you are on another page: say who wrote
    const before = Object.assign({}, S.counts);
    try { await fetchList(); } catch (e) { return; }
    S.users.forEach(u => { if (u.unread > (before[u.id] || 0)) { toast('New message from ' + u.name + ': ' + u.last, false); desktop(u); } });
  }

  /* ---------- events ---------- */
  function wire() {
    const root = g('msRoot'); if (root.dataset.wired) return; root.dataset.wired = 1;
    g('msSearch').oninput = e => { S.q = e.target.value; renderList(); };
    g('msUsers').onclick = e => { const li = e.target.closest('.ms-user[data-id]'); if (li) open(li.dataset.id); };
    g('msUsers').onkeydown = e => { if (e.key === 'Enter') { const li = e.target.closest('.ms-user[data-id]'); if (li) open(li.dataset.id); } };
    const nb = g('msNotify');
    if ('Notification' in window && Notification.permission === 'default') nb.hidden = false;
    nb.onclick = () => Notification.requestPermission().then(p => { nb.hidden = true; toast(p === 'granted' ? 'Desktop notifications are on' : 'Notifications stay off'); });
    root.onclick = e => {
      const b = e.target.closest('[data-act]'); if (!b) return;
      const a = b.dataset.act, id = (b.closest('[data-id]') || {}).dataset ? b.closest('[data-id]').dataset.id : '';
      if (a === 'send') send(); else if (a === 'back') root.dataset.view = 'list';
      else if (a === 'del') del(id);
      else if (a === 'retry') { const m = S.th.messages.find(x => x.id === id); if (m) { m.failed = false; m.sending = true; renderMsgs(true); deliver(m); } }
    };
    root.onkeydown = e => { if (e.target.id === 'msText' && e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } };   // Enter sends, Shift+Enter = new line
    root.oninput = e => { if (e.target.id === 'msText') { e.target.style.height = 'auto'; e.target.style.height = Math.min(e.target.scrollHeight, 140) + 'px'; } };
  }

  /* ---------- public ---------- */
  async function load(force, silent) {
    wire();
    if (!silent && !S.loaded) g('msUsers').innerHTML = Array.from({ length: 5 }, () => '<li class="ms-user"><span class="sk sk-circle" style="width:44px;height:44px"></span><div class="ms-um"><span class="sk" style="width:55%;height:1rem"></span><span class="sk" style="width:80%;height:.8rem;margin-top:.5rem"></span></div></li>').join('');
    try { await fetchList(); renderList(); if (S.sel && S.th && (silent || force)) refreshThread(); }
    catch (e) { if (!silent) g('msUsers').innerHTML = `<li class="ms-note">${esc(e.message)}</li>`; }
  }
  return {
    load,
    onVersion(r) {   // called by the page's live-update check (every 4 s on this page, 15 s elsewhere)
      if (typeof r.cu !== 'number') return;
      const prev = S.unread; setUnread(r.cu);
      const here = TAB === 'chat' && S.loaded;
      if (here) { if (r.cv !== S.ver) load(true, true); }
      else if (S.polled && r.cu > prev) announce();
      else if (!S.polled && r.cu > 0) toast('You have ' + r.cu + ' unread message' + (r.cu > 1 ? 's' : '') + ' in Messages', false);
      S.polled = true;
    },
    reset() { Object.assign(S, { users: [], sel: null, th: null, q: '', loaded: false, ver: '', counts: {}, unread: 0, polled: false }); const b = g('chatBadge'); if (b) b.hidden = true; if (g('msChat')) g('msChat').innerHTML = '<div class="ms-empty">Select a person to start a conversation.</div>'; document.title = PAGE_TITLE; }
  };
})();
window.CHAT = CHAT;
