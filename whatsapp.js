/* whatsapp.js - WhatsApp inbox inside the CRM.
   Talks only to your own Apps Script backend (which talks to Meta's official Cloud API). No secrets or tokens are ever in the browser. */
const WAUI = (() => {
  const S = { convs: [], labels: [], execs: [], configured: true, filter: 'all', q: '', sel: null, th: null, reply: null, ver: '', loaded: false, gtab: 'image' };
  const MEDIA = new Map(), QUEUE = []; let running = 0, io = null;
  const g = id => document.getElementById(id);
  const DOCS = ['application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.ms-powerpoint', 'application/vnd.openxmlformats-officedocument.presentationml.presentation', 'text/plain'];
  const LIM = { image: 5, video: 12, document: 10 };   // MB, same as the server
  const EMOJI = '😀 😁 😂 🤣 😊 😍 😘 😎 🤔 😅 😉 🙂 🙏 👍 👌 👏 🙌 💪 🔥 🎉 ✅ ❌ ⭐ ❤️ 💯 📞 📍 📷 🎥 📄 💰 🕒 👋 🤝 😢 😮 🥳 👀 ✨ 💡'.split(' ');

  const initials = n => (String(n).replace(/[^A-Za-z0-9 ]/g, '').trim().split(/\s+/).map(w => w[0]).slice(0, 2).join('') || '#').toUpperCase();
  const tm = iso => new Date(iso).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
  const dayLabel = iso => { const d = new Date(iso), n = new Date(), y = new Date(n - 864e5), k = x => x.toDateString(); return k(d) === k(n) ? 'Today' : k(d) === k(y) ? 'Yesterday' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }); };
  const listTime = iso => new Date(iso).toDateString() === new Date().toDateString() ? tm(iso) : new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  const linkify = s => esc(s).replace(/(https?:\/\/[^\s<]+)/g, u => { const m = u.match(/^(.*?)([.,!?)]*)$/); return `<a href="${m[1]}" target="_blank" rel="noopener noreferrer">${m[1]}</a>${m[2]}`; });
  const ticks = m => m.dir !== 'out' ? '' : ({ sending: '🕓', sent: '✓', delivered: '✓✓', read: '<span class="rd">✓✓</span>', failed: '<span class="er">⚠</span>' }[m.status] || '✓');
  const b64Blob = (d, mime) => { const bin = atob(d), a = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i); return new Blob([a], { type: mime }); };

  /* ---------- small modal helper ---------- */
  function modal(html, cls) {
    const d = document.createElement('dialog'); d.className = 'wa-modal ' + (cls || '');
    d.innerHTML = html; document.body.appendChild(d);
    d.addEventListener('close', () => d.remove());
    d.querySelectorAll('[data-close]').forEach(b => b.onclick = () => d.close());
    d.showModal(); return d;
  }

  /* ---------- media (downloaded on demand, kept only in browser memory) ---------- */
  function pump() {
    while (running < 2 && QUEUE.length) {
      const j = QUEUE.shift(); running++;
      api('waMedia', { msgId: j.id }).then(d => j.res(d.tooBig ? d : { url: URL.createObjectURL(b64Blob(d.data, d.mime)), mime: d.mime, filename: d.filename }), j.rej).finally(() => { running--; pump(); });
    }
  }
  function getMedia(id) {
    if (MEDIA.has(id)) return MEDIA.get(id);
    const p = new Promise((res, rej) => { QUEUE.push({ id, res, rej }); pump(); });
    MEDIA.set(id, p); p.catch(() => MEDIA.delete(id)); return p;
  }
  function revokeAll() { MEDIA.forEach(p => p.then(r => r && r.url && URL.revokeObjectURL(r.url)).catch(() => {})); MEDIA.clear(); QUEUE.length = 0; }
  function lazyThumb(btn) {
    getMedia(btn.dataset.id).then(r => { btn.innerHTML = r.tooBig ? '<span class="wa-ph">Too large to preview</span>' : `<img alt="Photo" src="${r.url}">`; }).catch(() => { btn.innerHTML = '<span class="wa-ph">Not available</span>'; });
  }
  function watchThumbs(root) {
    const els = root.querySelectorAll('.wa-img[data-id]:not([data-w])');
    if (!io && 'IntersectionObserver' in window) io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { io.unobserve(e.target); lazyThumb(e.target); } }), { root: g('waMsgs'), rootMargin: '150px' });
    els.forEach(el => { el.dataset.w = 1; io ? io.observe(el) : lazyThumb(el); });
  }

  /* ---------- conversation list ---------- */
  const listSkeleton = () => Array.from({ length: 6 }, () => '<li class="wa-conv"><span class="sk sk-circle" style="width:44px;height:44px"></span><div class="wa-cm"><span class="sk" style="width:55%;height:1rem"></span><span class="sk" style="width:80%;height:.8rem;margin-top:.5rem"></span></div></li>').join('');

  function visible() {
    const q = S.q.trim().toLowerCase(), dq = q.replace(/\D/g, ''), me = USER.User_ID;
    return S.convs.filter(c => (!q || c.name.toLowerCase().includes(q) || (dq && c.phone.includes(dq))) &&
      (S.filter === 'all' || (S.filter === 'unread' && c.unread > 0) || (S.filter === 'mine' && c.assignedTo === me) || (S.filter === 'none' && !c.assignedTo)));
  }
  function renderList() {
    const rows = visible(), mgr = USER.Role === 'Manager', un = S.convs.filter(c => c.unread > 0).length;
    g('waFilters').innerHTML = [['all', 'All'], ['unread', 'Unread' + (un ? ' (' + un + ')' : '')], ['mine', 'Mine'], ...(mgr ? [['none', 'Unassigned']] : [])]
      .map(([k, t]) => `<button type="button" data-f="${k}" class="${S.filter === k ? 'on' : ''}">${t}</button>`).join('');
    g('waConvs').innerHTML = (!S.configured ? `<li class="wa-note">WhatsApp is not connected yet. ${mgr ? 'Click ⚙ to see what is missing.' : 'Ask a manager to finish the setup.'}</li>` : '') +
      (rows.map(c => `<li class="wa-conv${c.id === S.sel ? ' on' : ''}${c.unread ? ' unread' : ''}" data-id="${esc(c.id)}" tabindex="0" role="button">
        <span class="wa-av">${esc(initials(c.name))}</span>
        <div class="wa-cm"><div class="wa-cn"><b>${esc(c.name)}</b><time>${listTime(c.lastAt)}</time></div>
        <div class="wa-cl"><span class="wa-prev">${c.lastDir === 'out' ? '✓ ' : ''}${esc(c.last)}</span>${c.unread ? `<span class="wa-un">${c.unread}</span>` : ''}</div>
        <small>${esc('+' + c.phone)}${c.label ? ' · ' + esc(c.label) : ''}${mgr && c.assignedName ? ' · ' + esc(c.assignedName) : mgr && !c.assignedTo ? ' · Unassigned' : ''}</small></div></li>`).join('')
        || (S.configured ? '<li class="wa-note">No conversations yet. Messages from clients appear here by themselves.</li>' : ''));
  }
  function badge() {
    const n = S.convs.filter(c => c.unread > 0).length, b = g('waBadge');
    if (b) { b.textContent = n; b.hidden = !n; }
  }

  /* ---------- chat ---------- */
  function msgHtml(m) {
    const cls = m.dir === 'note' ? 'note' : m.dir === 'out' ? 'out' : 'in';
    let h = '';
    if (m.replyTo && m.replyText) h += `<div class="wa-q">${esc(m.replyText)}</div>`;
    if (m.dir === 'note') h += `<div class="wa-nl">📝 Internal note${m.by ? ' · ' + esc(m.by) : ''} (not sent to the client)</div>`;
    if (m.type === 'template') h += '<div class="wa-nl">📋 Template message</div>';
    if (m.hasMedia) {
      h += m.type === 'image' ? `<button type="button" class="wa-img" data-act="view" data-id="${esc(m.id)}" aria-label="Open photo"><span class="wa-ph">📷 Loading…</span></button>`
        : m.type === 'video' ? `<button type="button" class="wa-vid" data-act="view" data-id="${esc(m.id)}" aria-label="Play video"><span class="wa-ph">🎥</span><span class="wa-play">▶</span></button>`
        : m.type === 'audio' ? `<button type="button" class="wa-doc" data-act="view" data-id="${esc(m.id)}">🎤 Voice message ▶</button>`
        : `<button type="button" class="wa-doc" data-act="doc" data-id="${esc(m.id)}">📄 <b>${esc(m.filename || 'Document')}</b> ⬇</button>`;
    }
    const text = ['text', 'template', 'location', 'unsupported', 'note'].indexOf(m.type) >= 0 ? m.body : m.caption;
    if (text) h += `<div class="wa-t">${linkify(text)}</div>`;
    h += `<div class="wa-mt">${m.dir === 'out' && m.by ? esc(m.by) + ' · ' : ''}${tm(m.at)} ${ticks(m)}</div>`;
    if (m.status === 'failed' && m.error) h += `<div class="wa-err">${esc(m.error)}</div>`;
    return `<div class="wa-m ${cls}" data-id="${esc(m.id)}">${h}${m.dir !== 'note' ? '<button type="button" class="wa-rp" data-act="reply" title="Reply" aria-label="Reply">↩</button>' : ''}</div>`;
  }
  function renderMsgs(stick) {
    const box = g('waMsgs'); if (!box || !S.th) return;
    const atEnd = stick || box.scrollHeight - box.scrollTop - box.clientHeight < 80;
    let day = '', h = '';
    S.th.messages.forEach(m => { const d = dayLabel(m.at); if (d !== day) { day = d; h += `<div class="wa-day"><span>${esc(d)}</span></div>`; } h += msgHtml(m); });
    box.innerHTML = h || '<div class="wa-empty">No messages yet.</div>';
    watchThumbs(box);
    if (atEnd) box.scrollTop = box.scrollHeight;
  }
  function renderHeader() {
    const t = S.th, c = t.conv, until = t.windowUntil ? tm(t.windowUntil) : '';
    g('waHead').innerHTML = `<button type="button" class="ghost wa-back" data-act="back" aria-label="Back to the list">←</button><span class="wa-av">${esc(initials(c.name))}</span>
      <div class="wa-hm"><b>${esc(c.name)}</b><small>+${esc(c.phone)}</small></div>
      <span class="wa-win ${t.windowOpen ? 'open' : 'closed'}" title="WhatsApp only allows free messages within 24 hours of the client's last message">${t.windowOpen ? '24h window open until ' + esc(until) : 'Window closed · templates only'}</span>
      <button type="button" class="ghost wa-infob" data-act="info" aria-label="Client details">ℹ</button>`;
  }
  function renderFoot() {
    const t = S.th, f = g('waFoot');
    if (!t.windowOpen) {
      f.innerHTML = '<div class="wa-closed"><span>The 24-hour window is closed. WhatsApp only allows an approved template message now.</span><button type="button" data-act="tpl">Send a template</button></div>';
      return;
    }
    f.innerHTML = `<div class="wa-replybar" id="waReply" hidden></div>
      <div class="wa-emoji" id="waEmoji" hidden>${EMOJI.map(e => `<button type="button" data-e="${e}">${e}</button>`).join('')}</div>
      <div class="wa-comp">
        <button type="button" class="ghost" data-act="emoji" aria-label="Emoji">😊</button>
        <button type="button" class="ghost" data-act="attach" aria-label="Attach a photo, video or document">📎</button>
        <button type="button" class="ghost" data-act="link" aria-label="Share a link">🔗</button>
        <textarea id="waText" rows="1" maxlength="4096" placeholder="Type a message" aria-label="Message"></textarea>
        <button type="button" data-act="send">Send</button>
        <input type="file" id="waFile" hidden accept="image/jpeg,image/png,video/mp4,video/3gpp,application/pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt">
      </div>`;
    showReply();
  }
  function showReply() {
    const r = g('waReply'); if (!r) return;
    r.hidden = !S.reply; r.innerHTML = S.reply ? `<span>↩ Replying to: ${esc(S.reply.text)}</span><button type="button" class="ghost" data-act="noreply" aria-label="Cancel reply">✕</button>` : '';
  }

  /* ---------- right side: client, label, owner, notes, gallery ---------- */
  function renderInfo() {
    const t = S.th, c = t.conv, mgr = USER.Role === 'Manager', keep = (g('waNoteText') || {}).value || '';
    const notes = t.messages.filter(m => m.dir === 'note'), media = t.messages.filter(m => m.hasMedia);
    const cat = { image: media.filter(m => m.type === 'image'), video: media.filter(m => m.type === 'video'), document: media.filter(m => m.type === 'document' || m.type === 'audio') };
    const cl = t.client ? Object.entries(t.client).map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('') : '';
    g('waInfo').innerHTML = `<div class="wa-ih"><button type="button" class="ghost wa-back2" data-act="chat" aria-label="Back to the chat">←</button><b>Client details</b></div>
      <div class="wa-ib"><div class="wa-prof"><span class="wa-av big">${esc(initials(c.name))}</span><b>${esc(c.name)}</b><span>+${esc(c.phone)}</span></div>
      ${cl ? `<dl class="kv">${cl}</dl>` : '<p class="hint">Not linked to a client record.</p>'}
      <label for="waLabel">Lead status</label><select id="waLabel"><option value="">—</option>${S.labels.map(l => `<option${c.label === l ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>
      <label for="waAssign">Assigned to</label>${mgr ? `<select id="waAssign"><option value="">Unassigned</option>${S.execs.map(e => `<option value="${esc(e.id)}"${c.assignedTo === e.id ? ' selected' : ''}>${esc(e.name)}</option>`).join('')}</select>` : `<div>${esc(c.assignedName || 'You')}</div>`}
      <h3>Internal notes <small>(never sent to WhatsApp)</small></h3>
      <ul class="wa-notes">${notes.map(n => `<li><span>${esc(n.body)}</span><small>${esc(n.by)} · ${new Date(n.at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</small></li>`).join('') || '<li class="hint">No notes yet.</li>'}</ul>
      <textarea id="waNoteText" rows="2" maxlength="1000" placeholder="Add a note for your team"></textarea><button type="button" data-act="note">Add note</button>
      <h3>Shared media</h3><div class="wa-gt">${[['image', 'Photos'], ['video', 'Videos'], ['document', 'Files']].map(([k, n]) => `<button type="button" data-g="${k}" class="${S.gtab === k ? 'on' : ''}">${n} (${cat[k].length})</button>`).join('')}</div>
      <div class="wa-gal">${cat[S.gtab].map(m => S.gtab === 'image' ? `<button type="button" class="wa-img sm" data-act="view" data-id="${esc(m.id)}"><span class="wa-ph">📷</span></button>`
        : `<button type="button" class="wa-doc" data-act="${m.type === 'document' ? 'doc' : 'view'}" data-id="${esc(m.id)}">${m.type === 'video' ? '🎥 Video' : m.type === 'audio' ? '🎤 Voice message' : '📄 ' + esc(m.filename || 'Document')} <small>${tm(m.at)}</small></button>`).join('') || '<p class="hint">Nothing shared yet.</p>'}</div></div>`;
    if (keep) g('waNoteText').value = keep;
    watchThumbs(g('waInfo'));
  }

  /* ---------- opening a chat ---------- */
  async function open(id) {
    S.sel = id; S.reply = null; revokeAll(); g('waRoot').dataset.view = 'chat'; renderList();
    g('waChat').innerHTML = '<div class="wa-head" id="waHead"></div><div class="wa-msgs" id="waMsgs"><div class="wa-empty"><span class="sk" style="width:60%;height:2.4rem;margin:.5rem"></span><span class="sk" style="width:45%;height:2.4rem;margin:.5rem 0 .5rem auto"></span></div></div><div class="wa-foot" id="waFoot"></div>';
    try { S.th = await api('waThread', { convId: id }); } catch (e) { toast(e.message, true); g('waChat').innerHTML = `<div class="wa-empty">${esc(e.message)}</div>`; return; }
    if (S.sel !== id) return;
    renderHeader(); renderMsgs(true); renderFoot(); renderInfo();
    if (S.th.conv.unread > 0) api('waRead', { convId: id }).then(r => { const c = S.convs.find(x => x.id === id); if (r.read && c) { c.unread = 0; renderList(); badge(); } }).catch(() => {});
  }
  async function refreshThread() {
    if (!S.sel) return;
    try {
      const id = S.sel, t = await api('waThread', { convId: id }); if (S.sel !== id) return;
      const was = S.th && S.th.windowOpen; S.th = t;
      renderHeader(); renderMsgs(false); if (was !== t.windowOpen) renderFoot(); renderInfo();
      if (t.conv.unread > 0 && !document.hidden) api('waRead', { convId: id }).then(r => { const c = S.convs.find(x => x.id === id); if (r.read && c) { c.unread = 0; renderList(); badge(); } }).catch(() => {});
    } catch (e) { /* the next check tries again */ }
  }

  /* ---------- sending ---------- */
  function push(tmp) { S.th.messages.push(tmp); renderMsgs(true); }
  async function sendText() {
    const ta = g('waText'); if (!ta) return;
    const text = ta.value.trim(); if (!text) return;
    const reply = S.reply, tmp = { id: 'tmp' + Date.now(), dir: 'out', type: 'text', body: text, status: 'sending', at: new Date().toISOString(), by: USER.Full_Name, replyTo: reply && reply.id, replyText: reply && reply.text };
    ta.value = ''; ta.style.height = ''; S.reply = null; showReply(); push(tmp);
    try { const r = await api('waSend', { convId: S.sel, kind: 'text', text, replyTo: reply ? reply.id : undefined }); tmp.id = r.id; tmp.status = r.status; }
    catch (e) { tmp.status = 'failed'; tmp.error = e.message; toast(e.message, true); }
    renderMsgs(true); load(true, true);
  }
  const fileKind = f => /^image\/(jpeg|png)$/.test(f.type) ? 'image' : /^video\/(mp4|3gpp)$/.test(f.type) ? 'video' : DOCS.indexOf(f.type) >= 0 ? 'document' : null;
  function attach(file) {
    const kind = fileKind(file);
    if (!kind) return toast('This file type is not supported. Use JPG/PNG photos, MP4 videos, or PDF/Office/text files.', true);
    if (file.size > LIM[kind] * 1048576) return toast('That file is too large. The limit for ' + kind + 's is ' + LIM[kind] + ' MB.', true);
    const url = URL.createObjectURL(file);
    const pv = kind === 'image' ? `<img src="${url}" alt="Preview">` : kind === 'video' ? `<video src="${url}" controls playsinline></video>` : `<div class="wa-docprev">📄 ${esc(file.name)}<small>${(file.size / 1024).toFixed(0)} KB</small></div>`;
    const d = modal(`<form><h2>Send ${kind}</h2><div class="wa-prev-media">${pv}</div><label for="waCap">Caption (optional)</label><input id="waCap" maxlength="1024" autocomplete="off">
      <div class="pager"><button type="button" class="ghost" data-close>Cancel</button><button type="submit">Send</button></div></form>`);
    d.addEventListener('close', () => URL.revokeObjectURL(url));
    d.querySelector('form').onsubmit = ev => {
      ev.preventDefault(); const cap = d.querySelector('#waCap').value; d.close();
      const reply = S.reply, tmp = { id: 'tmp' + Date.now(), dir: 'out', type: kind, body: '', caption: cap, filename: file.name, hasMedia: false, status: 'sending', at: new Date().toISOString(), by: USER.Full_Name };
      S.reply = null; showReply(); push(tmp);
      const fr = new FileReader();
      fr.onload = async () => {
        try { const r = await api('waSend', { convId: S.sel, kind, caption: cap || undefined, replyTo: reply ? reply.id : undefined, media: { mime: file.type, filename: file.name, data: String(fr.result).split(',')[1] } }); tmp.id = r.id; tmp.status = r.status; tmp.hasMedia = true; }
        catch (e) { tmp.status = 'failed'; tmp.error = e.message; toast(e.message, true); }
        renderMsgs(true); load(true, true);
      };
      fr.readAsDataURL(file);
    };
  }
  function shareLink() {
    const d = modal(`<form><h2>Share a link</h2><p class="hint">Website, product, service or Google Maps location. WhatsApp shows a preview when it can.</p>
      <label for="waUrl">Link</label><input id="waUrl" type="url" required placeholder="https://" autocomplete="off"><label for="waMsg">Message (optional)</label><input id="waMsg" maxlength="500" autocomplete="off">
      <div class="pager"><button type="button" class="ghost" data-close>Cancel</button><button type="submit">Insert</button></div></form>`);
    d.querySelector('form').onsubmit = ev => {
      ev.preventDefault(); const u = d.querySelector('#waUrl').value.trim(), m = d.querySelector('#waMsg').value.trim();
      if (!/^https?:\/\/\S+$/i.test(u)) return toast('Enter a link that starts with http:// or https://', true);
      const ta = g('waText'); ta.value = (m ? m + '\n' : '') + u; d.close(); ta.focus();
    };
  }
  async function templates() {
    const d = modal('<form><h2>Send a template</h2><p class="hint" id="waTplMsg">Loading approved templates…</p></form>');
    let list = [];
    try { list = (await api('waTemplates')).templates; } catch (e) { d.querySelector('#waTplMsg').textContent = e.message; d.querySelector('form').insertAdjacentHTML('beforeend', '<div class="pager"><button type="button" class="ghost" data-close>Close</button></div>'); d.querySelector('[data-close]').onclick = () => d.close(); return; }
    if (!list.length) { d.querySelector('#waTplMsg').textContent = 'No approved templates found. Create one in WhatsApp Manager and wait for Meta to approve it.'; d.querySelector('form').insertAdjacentHTML('beforeend', '<div class="pager"><button type="button" class="ghost" data-close>Close</button></div>'); d.querySelector('[data-close]').onclick = () => d.close(); return; }
    const f = d.querySelector('form');
    f.innerHTML = `<h2>Send a template</h2><label for="waTplSel">Template</label><select id="waTplSel">${list.map((t, i) => `<option value="${i}">${esc(t.name)} (${esc(t.lang)}, ${esc(t.category)})</option>`).join('')}</select>
      <div id="waTplPar"></div><div class="wa-tplprev" id="waTplPrev"></div><p class="hint">Templates can be charged by Meta, depending on their category.</p>
      <div class="pager"><button type="button" class="ghost" data-close>Cancel</button><button type="submit">Send</button></div>`;
    f.querySelector('[data-close]').onclick = () => d.close();
    const draw = () => {
      const t = list[+f.querySelector('#waTplSel').value];
      f.querySelector('#waTplPar').innerHTML = Array.from({ length: t.params }, (_, i) => `<label for="waP${i}">Value for {{${i + 1}}}</label><input id="waP${i}" maxlength="1024" required autocomplete="off">`).join('');
      const pv = () => { f.querySelector('#waTplPrev').textContent = t.body.replace(/\{\{(\d+)\}\}/g, (m, n) => (f.querySelector('#waP' + (n - 1)) || {}).value || m); };
      f.querySelectorAll('#waTplPar input').forEach(i => i.oninput = pv); pv();
    };
    f.querySelector('#waTplSel').onchange = draw; draw();
    f.onsubmit = async ev => {
      ev.preventDefault(); const t = list[+f.querySelector('#waTplSel').value], params = Array.from({ length: t.params }, (_, i) => f.querySelector('#waP' + i).value.trim());
      try { await api('waSend', { convId: S.sel, kind: 'template', template: { name: t.name, lang: t.lang, params } }); d.close(); toast('Template sent'); await refreshThread(); load(true, true); }
      catch (e) { toast(e.message, true); }
    };
  }

  /* ---------- media viewer ---------- */
  async function view(id) {
    const list = S.th.messages.filter(m => m.hasMedia && (m.type === 'image' || m.type === 'video' || m.type === 'audio')), idx = list.findIndex(m => m.id === id);
    const m = S.th.messages.find(x => x.id === id); if (!m) return;
    const d = modal('<div class="wa-lbx"><div class="wa-lbm" id="waLbm"><p>Loading…</p></div><div class="wa-lbc" id="waLbc"></div><div class="pager"><button type="button" class="ghost" id="waPrev">←</button><a class="wa-dl" id="waDl" download>Download</a><button type="button" class="ghost" id="waNext">→</button><button type="button" class="ghost" data-close>Close</button></div></div>', 'big');
    const show = async mm => {
      const box = d.querySelector('#waLbm'); box.innerHTML = '<p>Loading…</p>';
      d.querySelector('#waLbc').innerHTML = `${mm.caption ? '<div>' + linkify(mm.caption) + '</div>' : ''}<small>${new Date(mm.at).toLocaleString('en-GB')}</small>`;
      try {
        const r = await getMedia(mm.id);
        if (r.tooBig) { box.innerHTML = `<p>This file is ${(r.size / 1048576).toFixed(1)} MB, too large to preview here.</p>`; d.querySelector('#waDl').hidden = true; return; }
        box.innerHTML = r.mime.indexOf('video/') === 0 ? `<video src="${r.url}" controls autoplay playsinline></video>` : r.mime.indexOf('audio/') === 0 ? `<audio src="${r.url}" controls autoplay></audio>` : `<img src="${r.url}" alt="Photo">`;
        const a = d.querySelector('#waDl'); a.hidden = false; a.href = r.url; a.download = r.filename || 'whatsapp-media';
      } catch (e) { box.innerHTML = `<p>${esc(e.message)}</p>`; }
    };
    let cur = Math.max(idx, 0);
    const go = k => { cur = (cur + k + list.length) % list.length; show(list[cur]); };
    d.querySelector('#waPrev').onclick = () => go(-1); d.querySelector('#waNext').onclick = () => go(1);
    d.querySelectorAll('#waPrev,#waNext').forEach(b => b.hidden = list.length < 2);
    d.addEventListener('keydown', e => { if (e.key === 'ArrowLeft' && list.length > 1) go(-1); if (e.key === 'ArrowRight' && list.length > 1) go(1); });
    show(idx >= 0 ? list[idx] : m);
  }
  async function download(id) {
    try { const r = await getMedia(id); if (r.tooBig) return toast('This file is too large to download here.', true); const a = document.createElement('a'); a.href = r.url; a.download = r.filename || 'document'; a.click(); }
    catch (e) { toast(e.message, true); }
  }

  /* ---------- manager settings ---------- */
  async function settings() {
    const d = modal('<div><h2>WhatsApp settings</h2><p class="hint" id="waSt">Loading…</p></div>');
    try {
      const s = await api('waStatus'), ok = v => v ? '✅' : '❌';
      d.querySelector('div').innerHTML = `<h2>WhatsApp settings</h2><ul class="wa-st"><li>${ok(s.token)} Access token (WA_TOKEN)</li><li>${ok(s.phoneId)} Phone number ID (WA_PHONE_ID)</li><li>${ok(s.waba)} Business account ID (WA_WABA_ID), needed for templates</li><li>${ok(s.hookKey)} Webhook key (WA_HOOK_KEY)</li>
        <li>${ok(s.autoClient)} Create a client for unknown numbers</li><li>🔌 Graph API version: ${esc(s.version)}</li><li>📥 Last message received: ${s.lastWebhook ? esc(s.lastWebhook) + ' UTC' : 'none yet'}</li></ul>
        <p class="hint">These values are stored safely in Apps Script (Project Settings &gt; Script Properties). They are never sent to this page.</p><div id="waCk" class="hint"></div>
        <div class="pager"><button type="button" class="ghost" data-close>Close</button><button type="button" id="waTest">Test connection</button></div>`;
      d.querySelector('[data-close]').onclick = () => d.close();
      d.querySelector('#waTest').onclick = async () => { const o = d.querySelector('#waCk'); o.textContent = 'Asking Meta…'; try { const r = await api('waCheck'); o.textContent = `✅ ${r.name} · ${r.phone} · quality ${r.quality} · ${r.templates}`; } catch (e) { o.textContent = '❌ ' + e.message; } };
    } catch (e) { d.querySelector('#waSt').textContent = e.message; }
  }

  /* ---------- events ---------- */
  function wire() {
    const root = g('waRoot'); if (root.dataset.wired) return; root.dataset.wired = 1;
    g('waSearch').oninput = e => { S.q = e.target.value; renderList(); };
    g('waFilters').onclick = e => { const b = e.target.closest('[data-f]'); if (b) { S.filter = b.dataset.f; renderList(); } };
    g('waConvs').onclick = e => { const li = e.target.closest('.wa-conv[data-id]'); if (li) open(li.dataset.id); };
    g('waConvs').onkeydown = e => { if (e.key === 'Enter') { const li = e.target.closest('.wa-conv[data-id]'); if (li) open(li.dataset.id); } };
    g('waSettings').onclick = settings;
    root.onclick = e => {
      const b = e.target.closest('[data-act],[data-g],[data-e]'); if (!b) return;
      if (b.dataset.g) { S.gtab = b.dataset.g; renderInfo(); return; }
      if (b.dataset.e) { const ta = g('waText'); ta.setRangeText(b.dataset.e, ta.selectionStart, ta.selectionEnd, 'end'); ta.focus(); return; }
      const id = (b.closest('[data-id]') || {}).dataset && b.closest('[data-id]').dataset.id, a = b.dataset.act;
      if (a === 'view') view(id); else if (a === 'doc') download(id);
      else if (a === 'reply') { const m = S.th.messages.find(x => x.id === id); if (m && !String(m.id).startsWith('tmp')) { S.reply = { id: m.id, text: (m.body || m.caption || '[media]').slice(0, 80) }; showReply(); const t = g('waText'); if (t) t.focus(); } }
      else if (a === 'noreply') { S.reply = null; showReply(); }
      else if (a === 'send') sendText();
      else if (a === 'emoji') g('waEmoji').hidden = !g('waEmoji').hidden;
      else if (a === 'attach') g('waFile').click();
      else if (a === 'link') shareLink();
      else if (a === 'tpl') templates();
      else if (a === 'back') { root.dataset.view = 'list'; }
      else if (a === 'info') { root.dataset.view = 'info'; }
      else if (a === 'chat') { root.dataset.view = 'chat'; }
      else if (a === 'note') { const t = g('waNoteText'), text = t.value.trim(); if (!text) return; api('waNote', { convId: S.sel, text }).then(() => { t.value = ''; return refreshThread(); }).catch(e => toast(e.message, true)); }
    };
    root.onchange = e => {
      if (e.target.id === 'waFile') { const f = e.target.files[0]; e.target.value = ''; if (f) attach(f); }
      else if (e.target.id === 'waLabel') api('waLabel', { convId: S.sel, label: e.target.value }).then(() => { S.th.conv.label = e.target.value; const c = S.convs.find(x => x.id === S.sel); if (c) c.label = e.target.value; renderList(); toast('Lead status updated'); }).catch(er => toast(er.message, true));
      else if (e.target.id === 'waAssign') api('waAssign', { convId: S.sel, assignTo: e.target.value }).then(() => { toast('Chat assigned'); load(true, true); refreshThread(); }).catch(er => { toast(er.message, true); refreshThread(); });
    };
    root.onkeydown = e => { if (e.target.id === 'waText' && e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendText(); } };
    root.oninput = e => { if (e.target.id === 'waText') { e.target.style.height = 'auto'; e.target.style.height = Math.min(e.target.scrollHeight, 140) + 'px'; } };
  }

  /* ---------- public ---------- */
  async function load(force, silent) {
    wire();
    if (!silent && !S.loaded) g('waConvs').innerHTML = listSkeleton();
    g('waSettings').hidden = USER.Role !== 'Manager';
    try {
      const d = await api('waList');
      S.convs = d.rows; S.labels = d.labels; S.execs = d.execs; S.configured = d.configured; S.ver = d.ver; S.loaded = true;
      renderList(); badge();
      if (S.sel && (silent || force)) refreshThread();
    } catch (e) { if (!silent) g('waConvs').innerHTML = `<li class="wa-note">${esc(e.message)}</li>`; }
  }
  return {
    show() { wire(); if (S.loaded) { renderList(); if (S.sel) refreshThread(); load(false, true); } else load(false, false); },
    hide() {},
    load,
    onVersion(r) {   // called every few seconds by the page's live-update check
      if (typeof r.wu === 'number') { const b = g('waBadge'); if (b && !(TAB === 'whatsapp' && S.loaded)) { b.textContent = r.wu; b.hidden = !r.wu; } }
      if (TAB === 'whatsapp' && S.loaded && r.wv !== S.ver) load(true, true);
    },
    reset() { Object.assign(S, { convs: [], sel: null, th: null, reply: null, ver: '', loaded: false, q: '', filter: 'all' }); revokeAll(); const b = g('waBadge'); if (b) b.hidden = true; if (g('waChat')) g('waChat').innerHTML = '<div class="wa-empty">Select a conversation to start.</div>'; }
  };
})();
window.WA = WAUI;
