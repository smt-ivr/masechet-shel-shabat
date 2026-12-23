// ============================================================
//  student-requests-ui.js — פניות נבחנים מהאזור האישי (לצוות, באתר)
//  כפתור "פניות נבחנים" עם מונה בפס העליון, וחלון טיפול:
//  עדכון פרטים – רואים פרטים נוכחיים מול מבוקשים, אפשר לערוך, ובלחיצה מעדכנים את קובץ הלקוחות
//  תשובה לנבחן, דחייה, סגירה ופתיחה מחדש. הכול נרשם ביומן הפעולות
// ============================================================
(function () {
  'use strict';
  const API = '/masechet/api/student-requests';
  const FIELDS = { first: 'שם פרטי', last: 'שם משפחה', phone1: 'טלפון', phone2: 'טלפון נוסף' };
  const FILTERS = [['active', 'פעילות'], ['open', 'ממתינות'], ['answered', 'נענו'], ['approved', 'אושרו'], ['rejected', 'נדחו'], ['closed', 'סגורות'], ['all', 'הכול']];
  const $ = (id) => document.getElementById(id);
  const esc = (t) => String(t == null ? '' : t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let filter = 'active', list = [], counts = {}, openId = null, busy = false;

  async function call(method, path, body) {
    const r = await fetch(API + path, { method, credentials: 'same-origin', headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
    const j = await r.json().catch(() => null);
    if (!r.ok || !j || !j.ok) throw new Error((j && j.error && j.error.message) || 'שגיאת תקשורת');
    return j.data;
  }

  function css() {
    if ($('msrq-style')) return;
    const st = document.createElement('style');
    st.id = 'msrq-style';
    st.textContent = `
      .msrq, .msrq * { box-sizing: border-box; font-family: 'Rubik', system-ui, Arial, sans-serif; }
      .msrq { position: fixed; inset: 0; z-index: 9400; background: rgba(3,27,79,.45); display: flex; align-items: center; justify-content: center; padding: 16px; direction: rtl; text-align: right; color: #1d2433; }
      .msrq-card { background: #f6f8fc; border-radius: 16px; width: min(980px, 100%); height: min(88vh, 900px); display: flex; flex-direction: column; overflow: hidden; box-shadow: 0 24px 70px rgba(0,0,0,.3); }
      .msrq-head { background: #031b4f; color: #fff; padding: 14px 18px; display: flex; align-items: center; gap: 10px; }
      .msrq-head h2 { margin: 0; font-size: 1.15rem; flex: 1; }
      .msrq-x { background: none; border: none; color: #fff; font-size: 1.3rem; cursor: pointer; }
      .msrq-filters { display: flex; gap: 6px; padding: 10px 14px; background: #fff; border-bottom: 1px solid #e3e7ef; flex-wrap: wrap; }
      .msrq-f { border: 1px solid #d8dde8; background: #fff; border-radius: 999px; padding: 5px 13px; font-size: .86rem; cursor: pointer; color: #4a5468; }
      .msrq-f.on { background: #031b4f; border-color: #031b4f; color: #fff; }
      .msrq-f b { font-weight: 700; margin-right: 3px; }
      .msrq-body { flex: 1; overflow: auto; padding: 14px; }
      .msrq-item { background: #fff; border: 1px solid #e3e7ef; border-radius: 12px; margin-bottom: 10px; overflow: hidden; }
      .msrq-item.unread { border-color: #9fb6ea; box-shadow: 0 0 0 3px rgba(3,27,79,.06); }
      .msrq-row { display: flex; align-items: center; gap: 12px; padding: 11px 14px; cursor: pointer; }
      .msrq-row .t { flex: 1; min-width: 0; }
      .msrq-row .t b { display: block; }
      .msrq-row .t small { color: #6c757d; }
      .msrq-dot { width: 9px; height: 9px; border-radius: 50%; background: #dc3545; flex-shrink: 0; }
      .msrq-st { font-size: .76rem; font-weight: 700; padding: 4px 10px; border-radius: 999px; white-space: nowrap; }
      .msrq-st.open { background: #fff4d6; color: #8a5a00; } .msrq-st.answered { background: #e6edfb; color: #031b4f; }
      .msrq-st.approved { background: #e3f5ee; color: #12805c; } .msrq-st.rejected { background: #fde8e6; color: #c0352b; } .msrq-st.closed { background: #eef0f4; color: #6c757d; }
      .msrq-detail { border-top: 1px solid #e3e7ef; padding: 14px; background: #fafbfd; }
      .msrq-tbl { width: 100%; border-collapse: collapse; margin-bottom: 12px; font-size: .92rem; }
      .msrq-tbl th, .msrq-tbl td { padding: 7px 8px; border-bottom: 1px solid #e8ebf2; text-align: right; }
      .msrq-tbl th { color: #6c757d; font-weight: 600; font-size: .82rem; }
      .msrq-tbl input { width: 100%; padding: 6px 8px; border: 1px solid #ced4da; border-radius: 6px; font: inherit; }
      .msrq-tbl input.chg { border-color: #12805c; background: #f0fbf6; font-weight: 600; }
      .msrq-bub { max-width: 85%; padding: 8px 12px; border-radius: 12px; margin-bottom: 8px; white-space: pre-line; font-size: .93rem; }
      .msrq-bub small { display: block; color: #6c757d; font-size: .74rem; margin-bottom: 2px; }
      .msrq-bub.student { background: #fff; border: 1px solid #e3e7ef; margin-left: auto; }
      .msrq-bub.staff { background: #e6edfb; margin-right: auto; }
      .msrq-reply textarea { width: 100%; min-height: 60px; padding: 8px 10px; border: 1px solid #ced4da; border-radius: 8px; font: inherit; resize: vertical; }
      .msrq-acts { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 8px; align-items: center; }
      .msrq-btn { border: 1px solid #031b4f; background: #031b4f; color: #fff; border-radius: 8px; padding: 7px 14px; font-size: .9rem; cursor: pointer; display: inline-flex; gap: 6px; align-items: center; text-decoration: none; }
      .msrq-btn.ok { background: #12805c; border-color: #12805c; }
      .msrq-btn.no { background: #fff; color: #c0352b; border-color: #e9b4ae; }
      .msrq-btn.sec { background: #fff; color: #031b4f; }
      .msrq-btn:disabled { opacity: .55; cursor: default; }
      .msrq-empty { text-align: center; color: #6c757d; padding: 40px; }
      .msrq-err { color: #c0352b; font-size: .9rem; margin-top: 6px; }`;
    document.head.appendChild(st);
  }

  async function refreshBadge() {
    const b = $('msReqBadge');
    if (!b) return;
    try {
      const d = await call('GET', '/count');
      const n = d.unread || 0;
      b.textContent = n > 9 ? '9+' : String(n);
      b.style.display = n ? '' : 'none';
    } catch (e) { b.style.display = 'none'; if (!refreshBadge.retried) { refreshBadge.retried = true; setTimeout(refreshBadge, 4000); } }
  }

  async function load() {
    const body = $('msrq-body');
    if (!body) return;
    try {
      const d = await call('GET', '?status=' + filter);
      list = d.requests; counts = d.counts || {};
    } catch (e) { body.innerHTML = `<div class="msrq-empty">${esc(e.message)}</div>`; return; }
    paint();
  }

  function countOf(f) {
    if (f === 'all') return Object.values(counts).reduce((a, b) => a + b, 0);
    if (f === 'active') return (counts.open || 0) + (counts.answered || 0);
    return counts[f] || 0;
  }

  function detailHtml(r) {
    let chg = '';
    if (r.kind === 'details' && r.changes) {
      const editable = ['open', 'answered'].includes(r.status);
      const keys = Object.keys(FIELDS).filter((k) => k in r.changes || editable);
      chg = `<table class="msrq-tbl"><thead><tr><th>שדה</th><th>כרגע במערכת</th><th>${editable ? 'מבוקש (אפשר לערוך)' : 'עודכן ל'}</th></tr></thead><tbody>
        ${keys.map((k) => {
          const cur = (r.current || {})[k] || '';
          const val = k in r.changes ? r.changes[k] : cur;
          return `<tr><td>${FIELDS[k]}</td><td dir="${k.startsWith('phone') ? 'ltr' : 'rtl'}" style="color:#6c757d">${esc(cur || '—')}</td>
            <td>${editable ? `<input data-f="${k}" data-cur="${esc(cur)}" value="${esc(val)}" class="${val !== cur ? 'chg' : ''}" ${k.startsWith('phone') ? 'dir="ltr" inputmode="tel"' : ''} maxlength="30">` : `<b>${esc(val || '(ריק)')}</b>`}</td></tr>`;
        }).join('')}</tbody></table>`;
    }
    const msgs = r.msgs.map((m) => `<div class="msrq-bub ${m.sender}"><small>${m.sender === 'student' ? 'הנבחן' : esc(m.author)} · ${esc(m.created_at)}</small>${esc(m.body)}</div>`).join('');
    const active = ['open', 'answered'].includes(r.status);
    return `<div class="msrq-detail" data-id="${r.id}">
      ${chg}${msgs || '<div style="color:#6c757d;font-size:.9rem;margin-bottom:8px">אין הודעה מצורפת</div>'}
      <div class="msrq-reply"><textarea data-reply placeholder="תשובה לנבחן (תופיע לו באזור האישי)…" maxlength="2000"></textarea></div>
      <div class="msrq-acts">
        ${active && r.kind === 'details' ? '<button class="msrq-btn ok" data-act="approve"><i class="fa fa-check"></i> אישור ועדכון במערכת</button>' : ''}
        ${active && r.kind !== 'details' ? '<button class="msrq-btn ok" data-act="approve"><i class="fa fa-check"></i> סימון כטופל</button>' : ''}
        <button class="msrq-btn" data-act="reply"><i class="fa fa-reply"></i> שליחת תשובה</button>
        ${active ? '<button class="msrq-btn no" data-act="reject"><i class="fa fa-times"></i> דחייה</button>' : ''}
        ${r.status !== 'closed' ? '<button class="msrq-btn sec" data-act="close"><i class="fa fa-archive"></i> סגירה</button>' : '<button class="msrq-btn sec" data-act="reopen"><i class="fa fa-undo"></i> פתיחה מחדש</button>'}
        <a class="msrq-btn sec" target="_blank" rel="noopener" href="/masechet/api/clients/personal-area?zeout=${encodeURIComponent(r.zeout)}"><i class="fa fa-external-link"></i> לאזור האישי</a>
        ${window.globalClientsMap && window.globalClientsMap[r.zeout] && window.openClientCard ? '<button class="msrq-btn sec" data-act="card"><i class="fa fa-address-card-o"></i> כרטיס לקוח</button>' : ''}
        ${r.handled_name ? `<span style="color:#6c757d;font-size:.82rem">טופל ע"י ${esc(r.handled_name)} · ${esc(r.handled_at)}</span>` : ''}
      </div>
      <div class="msrq-err" data-err></div>
    </div>`;
  }

  function paint() {
    const f = $('msrq-filters');
    if (f) f.innerHTML = FILTERS.map(([k, t]) => `<button class="msrq-f ${filter === k ? 'on' : ''}" data-filter="${k}">${t} <b>${countOf(k)}</b></button>`).join('');
    const body = $('msrq-body');
    if (!list.length) { body.innerHTML = '<div class="msrq-empty"><i class="fa fa-inbox" style="font-size:2rem;display:block;margin-bottom:8px;color:#c3cbe0"></i>אין פניות</div>'; return; }
    body.innerHTML = list.map((r) => `
      <div class="msrq-item ${r.unread ? 'unread' : ''}">
        <div class="msrq-row" data-open="${r.id}">
          ${r.unread ? '<span class="msrq-dot" title="חדש"></span>' : ''}
          <div class="t"><b>${esc(r.name)} <span style="color:#6c757d;font-weight:400" dir="ltr">${esc(r.zeout)}</span></b>
            <small>${esc(r.kind_name)} · ${esc(r.subject)} · ${esc(r.updated_at)}</small></div>
          <span class="msrq-st ${r.status}">${esc(r.status_name)}</span>
          <i class="fa fa-chevron-${openId === r.id ? 'up' : 'down'}" style="color:#9aa3b5"></i>
        </div>
        ${openId === r.id ? detailHtml(r) : ''}
      </div>`).join('');
  }

  async function act(id, action, box) {
    if (busy) return;
    const r = list.find((x) => x.id === id);
    const note = box.querySelector('[data-reply]').value.trim();
    const err = box.querySelector('[data-err]');
    err.textContent = '';
    if (action === 'card') { window.openClientCard(r.zeout); return; }
    if (action === 'reply' && !note) { box.querySelector('[data-reply]').focus(); err.textContent = 'כתבו תשובה'; return; }
    const body = { body: note };
    if (action === 'approve' && r.kind === 'details') {
      const changes = {};
      box.querySelectorAll('[data-f]').forEach((i) => { if (i.value.trim() !== i.dataset.cur) changes[i.dataset.f] = i.value.trim(); });
      if (!Object.keys(changes).length) { err.textContent = 'אין שינוי לעדכן'; return; }
      const sum = Object.entries(changes).map(([k, v]) => `${FIELDS[k]}: ${v || '(ריק)'}`).join('\n');
      if (!confirm(`לעדכן בקובץ הלקוחות במערכת הטלפונית?\n\n${r.name} (${r.zeout})\n${sum}`)) return;
      body.changes = changes;
    }
    if (action === 'reject' && !note && !confirm('לדחות בלי לכתוב סיבה?')) return;
    busy = true;
    box.querySelectorAll('button').forEach((b) => { b.disabled = true; });
    try {
      await call('POST', `/${id}/${action}`, body);
      if (action === 'approve' && r.kind === 'details' && window.globalClientsMap && window.globalClientsMap[r.zeout]) {
        const c = window.globalClientsMap[r.zeout];
        const map = { first: 'firstName', last: 'lastName', phone1: 'phone1', phone2: 'phone2' };
        Object.entries(body.changes).forEach(([k, v]) => { c[map[k]] = v; });
      }
      await load();
      refreshBadge();
    } catch (e) {
      err.textContent = e.message;
      box.querySelectorAll('button').forEach((b) => { b.disabled = false; });
    }
    busy = false;
  }

  function open() {
    css();
    if ($('msrq')) return;
    const ov = document.createElement('div');
    ov.id = 'msrq';
    ov.className = 'msrq';
    ov.innerHTML = `<div class="msrq-card">
      <div class="msrq-head"><i class="fa fa-inbox"></i><h2>פניות נבחנים</h2><button class="msrq-x" aria-label="סגירה">✕</button></div>
      <div class="msrq-filters" id="msrq-filters"></div>
      <div class="msrq-body" id="msrq-body"><div class="msrq-empty"><i class="fa fa-spinner fa-spin"></i> טוען…</div></div></div>`;
    document.body.appendChild(ov);
    ov.querySelector('.msrq-x').onclick = () => ov.remove();
    ov.addEventListener('click', (e) => {
      if (e.target === ov) return ov.remove();
      const fb = e.target.closest('[data-filter]');
      if (fb) { filter = fb.dataset.filter; openId = null; load(); return; }
      const ob = e.target.closest('[data-open]');
      if (ob) {
        const id = Number(ob.dataset.open);
        openId = openId === id ? null : id;
        const r = list.find((x) => x.id === id);
        if (openId && r && r.unread) { r.unread = false; call('POST', `/${id}/read`).then(refreshBadge).catch(() => {}); }
        paint();
        return;
      }
      const ab = e.target.closest('[data-act]');
      if (ab) { const box = ab.closest('[data-id]'); act(Number(box.dataset.id), ab.dataset.act, box); }
    });
    ov.addEventListener('input', (e) => { if (e.target.dataset.f) e.target.classList.toggle('chg', e.target.value.trim() !== e.target.dataset.cur); });
    load();
  }

  function init() {
    const btn = $('msReqBtn');
    if (!btn) return;
    btn.addEventListener('click', () => { if (!btn.classList.contains('ms-perm-locked')) open(); });
    setTimeout(refreshBadge, 1500);
    setInterval(() => { if (!document.hidden) refreshBadge(); }, 60000);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
