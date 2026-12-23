// ============================================================
//  student-requests-ui.js — לשונית "פניות נבחנים" באתר + לשונית "פניות" בכרטיס הלקוח
//  רשימה (סינון לפי סטטוס וחיפוש) ולצידה מסך טיפול:
//  עדכון פרטים – פרטים נוכחיים מול מבוקשים, עריכה לפני אישור, ובלחיצה עדכון קובץ הלקוחות בימות.
//  תשובה לנבחן, דחייה, סגירה ופתיחה מחדש. הכול נרשם ביומן הפעולות
// ============================================================
(function () {
  'use strict';
  const API = '/masechet/api/student-requests';
  const FIELDS = { first: 'שם פרטי', last: 'שם משפחה', phone1: 'טלפון', phone2: 'טלפון נוסף' };
  const FILTERS = [['active', 'פעילות'], ['open', 'ממתינות'], ['answered', 'נענו'], ['approved', 'אושרו'], ['rejected', 'נדחו'], ['closed', 'סגורות'], ['all', 'הכול']];
  const KIND_ICON = { details: 'fa-id-card-o', exam: 'fa-pencil-square-o', general: 'fa-comment-o' };
  const $ = (id) => document.getElementById(id);
  // רשימת הלקוחות של האתר (משתנה גלובלי של app.js – לא נמצא על window)
  const clientsMap = () => { try { return globalClientsMap || {}; } catch (e) { return window.globalClientsMap || {}; } }; // eslint-disable-line no-undef
  function openCard(zeout) {
    const fn = typeof openClientCard === 'function' ? openClientCard : window.openClientCard; // eslint-disable-line no-undef
    if (!clientsMap()[zeout] || typeof fn !== 'function') {
      alert(Object.keys(clientsMap()).length ? 'מספר הזהות הזה לא נמצא בקובץ הלקוחות' : 'רשימת הלקוחות עדיין נטענת, נסו שוב בעוד רגע');
      return;
    }
    fn(zeout);
  }
  const esc = (t) => String(t == null ? '' : t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let filter = 'active', query = '', list = [], counts = {}, selId = null, busy = false, loaded = false;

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
      #view-requests { padding: 0; }
      .rqv { display: flex; flex-direction: column; flex: 1; min-height: 0; gap: 14px; padding: 4px 0 0; }
      .rqv-top { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; background: #fff; border: 1px solid var(--border-color, #e3e7ef); border-radius: 12px; padding: 12px 14px; }
      .rqv-stats { display: flex; gap: 8px; flex-wrap: wrap; flex: 1; }
      .rqv-f { border: 1px solid #dde2ec; background: #fff; border-radius: 999px; padding: 6px 14px; font-size: .88rem; cursor: pointer; color: #4a5468; font-family: inherit; display: inline-flex; align-items: center; gap: 6px; transition: all .15s; }
      .rqv-f:hover { border-color: var(--primary-color, #031b4f); color: var(--primary-color, #031b4f); }
      .rqv-f.on { background: var(--primary-color, #031b4f); border-color: var(--primary-color, #031b4f); color: #fff; }
      .rqv-f b { background: rgba(0,0,0,.08); border-radius: 10px; padding: 0 7px; font-size: .78rem; }
      .rqv-f.on b { background: rgba(255,255,255,.2); }
      .rqv-search { position: relative; width: 260px; max-width: 100%; }
      .rqv-search input { width: 100%; padding: 8px 34px 8px 12px; border: 1px solid #dde2ec; border-radius: 10px; font-family: inherit; font-size: .92rem; }
      .rqv-search i { position: absolute; right: 12px; top: 50%; transform: translateY(-50%); color: #9aa3b5; }
      .rqv-main { display: grid; grid-template-columns: 380px minmax(0, 1fr); gap: 14px; flex: 1; min-height: 0; }
      @media (max-width: 900px) { .rqv-main { grid-template-columns: 1fr; } .rqv-detail { min-height: 300px; } }
      .rqv-list { background: #fff; border: 1px solid var(--border-color, #e3e7ef); border-radius: 12px; overflow: auto; }
      .rqv-item { display: flex; gap: 11px; padding: 13px 14px; border-bottom: 1px solid #eef1f6; cursor: pointer; position: relative; transition: background .12s; }
      .rqv-item:hover { background: #f7f9fd; }
      .rqv-item.sel { background: #eef3ff; }
      .rqv-item.sel::before { content: ''; position: absolute; right: 0; top: 0; bottom: 0; width: 4px; background: var(--primary-color, #031b4f); }
      .rqv-av { width: 40px; height: 40px; border-radius: 12px; display: flex; align-items: center; justify-content: center; background: linear-gradient(135deg, #163a8f, #2f5fd0); color: #fff; flex-shrink: 0; font-size: 1.05rem; }
      .rqv-av.details { background: linear-gradient(135deg, #0f6b4c, #22a074); }
      .rqv-av.exam { background: linear-gradient(135deg, #9a5f05, #df9f1f); }
      .rqv-it { flex: 1; min-width: 0; }
      .rqv-it .n { display: flex; align-items: center; gap: 6px; font-weight: 600; }
      .rqv-it .n span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .rqv-it .s { color: #4a5468; font-size: .86rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; margin-top: 2px; }
      .rqv-it .m { color: #8a94aa; font-size: .78rem; margin-top: 3px; display: flex; gap: 8px; align-items: center; }
      .rqv-dot { width: 8px; height: 8px; border-radius: 50%; background: #dc3545; flex-shrink: 0; }
      .rqv-st { font-size: .72rem; font-weight: 700; padding: 2px 9px; border-radius: 999px; white-space: nowrap; }
      .rqv-st.open { background: #fff4d6; color: #8a5a00; } .rqv-st.answered { background: #e6edfb; color: #031b4f; }
      .rqv-st.approved { background: #e3f5ee; color: #12805c; } .rqv-st.rejected { background: #fde8e6; color: #c0352b; } .rqv-st.closed { background: #eef0f4; color: #6c757d; }
      .rqv-detail { background: #fff; border: 1px solid var(--border-color, #e3e7ef); border-radius: 12px; overflow: auto; display: flex; flex-direction: column; }
      .rqv-empty { margin: auto; text-align: center; color: #8a94aa; padding: 40px 20px; }
      .rqv-empty i { font-size: 2.6rem; color: #cdd4e3; display: block; margin-bottom: 10px; }
      .rqv-dh { display: flex; align-items: center; gap: 12px; padding: 16px 18px; border-bottom: 1px solid #eef1f6; flex-wrap: wrap; }
      .rqv-dh .av { width: 48px; height: 48px; border-radius: 14px; font-size: 1.15rem; }
      .rqv-del { color: #c0352b !important; } .rqv-del:hover { background: #fde8e6 !important; border-color: #f1c4c4 !important; }
      .rqv-name { color: inherit; text-decoration: none; } .rqv-name:hover { color: #1e4398; text-decoration: underline; }
      .rqv-dh h3 { margin: 0; font-size: 1.15rem; }
      .rqv-dh .sub { color: #6c757d; font-size: .86rem; margin-top: 2px; }
      .rqv-dh .acts { margin-right: auto; display: flex; gap: 6px; flex-wrap: wrap; }
      .rqv-sec { padding: 16px 18px; border-bottom: 1px solid #eef1f6; }
      .rqv-sec h4 { margin: 0 0 10px; font-size: .92rem; color: #4a5468; display: flex; align-items: center; gap: 7px; }
      .rqv-tbl { width: 100%; border-collapse: separate; border-spacing: 0; font-size: .93rem; border: 1px solid #e8ebf2; border-radius: 10px; overflow: hidden; }
      .rqv-tbl th, .rqv-tbl td { padding: 9px 10px; text-align: right; border-bottom: 1px solid #eef1f6; }
      .rqv-tbl tr:last-child td { border-bottom: none; }
      .rqv-tbl th { background: #f7f9fd; color: #6c757d; font-weight: 600; font-size: .82rem; }
      .rqv-tbl td.cur { color: #6c757d; }
      .rqv-tbl input { width: 100%; padding: 7px 9px; border: 1px solid #ced4da; border-radius: 7px; font: inherit; }
      .rqv-tbl input.chg { border-color: #12805c; background: #f0fbf6; font-weight: 600; }
      .rqv-tbl tr.changed td:first-child { font-weight: 600; }
      .rqv-thread { display: flex; flex-direction: column; gap: 10px; }
      .rqv-bub { max-width: 80%; padding: 10px 13px; border-radius: 14px; white-space: pre-line; font-size: .93rem; line-height: 1.55; }
      .rqv-bub small { display: block; color: #6c757d; font-size: .75rem; margin-bottom: 3px; }
      .rqv-bub.student { background: #f4f6fa; border: 1px solid #e6eaf2; align-self: flex-start; border-top-right-radius: 4px; }
      .rqv-bub.staff { background: #e6edfb; align-self: flex-end; border-top-left-radius: 4px; }
      .rqv-reply { padding: 14px 18px 18px; margin-top: auto; background: #fafbfd; }
      .rqv-reply textarea { width: 100%; min-height: 70px; padding: 10px 12px; border: 1px solid #ced4da; border-radius: 10px; font: inherit; resize: vertical; background: #fff; }
      .rqv-acts { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 10px; align-items: center; }
      .rqv-btn { border: 1px solid var(--primary-color, #031b4f); background: var(--primary-color, #031b4f); color: #fff; border-radius: 9px; padding: 8px 15px; font-size: .9rem; cursor: pointer; display: inline-flex; gap: 7px; align-items: center; text-decoration: none; font-family: inherit; }
      .rqv-btn.ok { background: #12805c; border-color: #12805c; }
      .rqv-btn.no { background: #fff; color: #c0352b; border-color: #e9b4ae; }
      .rqv-btn.sec { background: #fff; color: var(--primary-color, #031b4f); border-color: #d3d9e6; }
      .rqv-btn.sm { padding: 6px 11px; font-size: .84rem; }
      .rqv-btn:disabled { opacity: .55; cursor: default; }
      .rqv-err { color: #c0352b; font-size: .9rem; margin-top: 8px; }
      .rqv-meta { color: #8a94aa; font-size: .8rem; }
      /* כרטיס לקוח */
      .rqc-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 12px; }
      .rqc-item { display: flex; align-items: center; gap: 12px; padding: 11px 13px; border: 1px solid #e3e7ef; border-radius: 10px; margin-bottom: 8px; cursor: pointer; background: #fff; }
      .rqc-item:hover { border-color: #b9c8ef; background: #f7f9fd; }`;
    document.head.appendChild(st);
  }

  // ===== מונה =====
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

  // ===== הלשונית =====
  function shell() {
    const v = $('view-requests');
    if (!v || v.dataset.built) return;
    v.dataset.built = '1';
    v.innerHTML = `<div class="rqv">
      <div class="rqv-top"><div class="rqv-stats" id="rqvFilters"></div>
        <div class="rqv-search"><i class="fa fa-search"></i><input id="rqvSearch" placeholder="חיפוש לפי שם, ת&quot;ז או נושא"></div>
        <button class="rqv-btn sec sm" id="rqvReload" title="רענון"><i class="fa fa-refresh"></i></button></div>
      <div class="rqv-main"><div class="rqv-list" id="rqvList"></div><div class="rqv-detail" id="rqvDetail"></div></div></div>`;
    $('rqvSearch').addEventListener('input', (e) => { query = e.target.value.trim(); paintList(); });
    $('rqvReload').addEventListener('click', () => load());
    v.addEventListener('click', onClick);
    v.addEventListener('input', (e) => { if (e.target.dataset.f) { e.target.classList.toggle('chg', e.target.value.trim() !== e.target.dataset.cur); e.target.closest('tr').classList.toggle('changed', e.target.value.trim() !== e.target.dataset.cur); } });
  }

  async function load() {
    css(); shell();
    if (!loaded) $('rqvList').innerHTML = '<div class="rqv-empty"><i class="fa fa-spinner fa-spin"></i>טוען…</div>';
    try {
      const d = await call('GET', '?status=' + filter);
      list = d.requests; counts = d.counts || {}; loaded = true;
    } catch (e) { $('rqvList').innerHTML = `<div class="rqv-empty"><i class="fa fa-exclamation-circle"></i>${esc(e.message)}</div>`; return; }
    paintList(); paintDetail();
  }

  function countOf(f) {
    if (f === 'all') return Object.values(counts).reduce((a, b) => a + b, 0);
    if (f === 'active') return (counts.open || 0) + (counts.answered || 0);
    return counts[f] || 0;
  }
  const initials = (n) => String(n || '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('') || '?';
  const shown = () => (query ? list.filter((r) => `${r.name} ${r.zeout} ${r.subject} ${r.kind_name}`.includes(query)) : list);

  function paintList() {
    $('rqvFilters').innerHTML = FILTERS.map(([k, t]) => `<button class="rqv-f ${filter === k ? 'on' : ''}" data-filter="${k}">${t} <b>${countOf(k)}</b></button>`).join('');
    const items = shown();
    $('rqvList').innerHTML = items.length ? items.map((r) => `
      <div class="rqv-item ${selId === r.id ? 'sel' : ''}" data-sel="${r.id}">
        <div class="rqv-av ${r.kind}"><i class="fa ${KIND_ICON[r.kind] || 'fa-comment-o'}"></i></div>
        <div class="rqv-it">
          <div class="n">${r.unread ? '<span class="rqv-dot" title="חדש"></span>' : ''}<span>${esc(r.name || r.zeout)}</span></div>
          <div class="s">${esc(r.subject || r.kind_name)}</div>
          <div class="m"><span class="rqv-st ${r.status}">${esc(r.status_name)}</span><span>${esc(r.updated_at)}</span></div>
        </div>
      </div>`).join('') : `<div class="rqv-empty"><i class="fa fa-inbox"></i>${query ? 'לא נמצאו פניות' : 'אין פניות'}</div>`;
  }

  function detailHtml(r) {
    const active = ['open', 'answered'].includes(r.status);
    let chg = '';
    if (r.kind === 'details' && r.changes) {
      const keys = Object.keys(FIELDS).filter((k) => k in r.changes || active);
      chg = `<div class="rqv-sec"><h4><i class="fa fa-exchange"></i> ${active ? 'הפרטים המבוקשים – אפשר לערוך לפני האישור' : 'הפרטים שעודכנו'}</h4>
        <table class="rqv-tbl"><thead><tr><th>שדה</th><th>כרגע במערכת</th><th>${active ? 'מבוקש' : 'עודכן ל'}</th></tr></thead><tbody>
        ${keys.map((k) => {
          const cur = (r.current || {})[k] || '';
          const val = k in r.changes ? r.changes[k] : cur;
          const ltr = k.startsWith('phone') ? 'dir="ltr"' : '';
          return `<tr class="${val !== cur ? 'changed' : ''}"><td>${FIELDS[k]}</td><td class="cur" ${ltr}>${esc(cur || '—')}</td>
            <td>${active ? `<input data-f="${k}" data-cur="${esc(cur)}" value="${esc(val)}" class="${val !== cur ? 'chg' : ''}" ${ltr} ${k.startsWith('phone') ? 'inputmode="tel"' : ''} maxlength="30">` : `<b ${ltr}>${esc(val || '(ריק)')}</b>`}</td></tr>`;
        }).join('')}</tbody></table></div>`;
    }
    const msgs = r.msgs.map((m) => `<div class="rqv-bub ${m.sender}"><small>${m.sender === 'student' ? esc(r.name || 'הנבחן') : esc(m.author)} · ${esc(m.created_at)}</small>${esc(m.body)}</div>`).join('');
    return `
      <div class="rqv-dh">
        <div class="rqv-av av ${r.kind}">${esc(initials(r.name))}</div>
        <div><h3><a href="#" data-act="card" class="rqv-name" title="פתיחת כרטיס הלקוח">${esc(r.name || 'נבחן')}</a></h3><div class="sub"><span dir="ltr">${esc(r.zeout)}</span> · <i class="fa ${KIND_ICON[r.kind] || 'fa-comment-o'}"></i> ${esc(r.kind_name)} · נפתחה ${esc(r.created_at)}</div></div>
        <div class="acts">
          <span class="rqv-st ${r.status}" style="align-self:center">${esc(r.status_name)}</span>
          <button class="rqv-btn sm" data-act="card"><i class="fa fa-address-card-o"></i> פתיחת כרטיס לקוח</button>
          <button class="rqv-btn sec sm rqv-del" data-act="delete" title="מחיקת הפנייה"><i class="fa fa-trash"></i></button>
        </div>
      </div>
      <div class="rqv-sec" style="border-bottom:none"><h4><i class="fa fa-tag"></i> ${esc(r.subject || r.kind_name)}</h4></div>
      ${chg}
      <div class="rqv-sec"><h4><i class="fa fa-comments-o"></i> השיחה</h4>
        <div class="rqv-thread">${msgs || '<div class="rqv-meta">אין הודעה מצורפת</div>'}</div>
        ${r.handled_name ? `<div class="rqv-meta" style="margin-top:10px">טופל ע"י ${esc(r.handled_name)} · ${esc(r.handled_at)}</div>` : ''}
      </div>
      <div class="rqv-reply" data-id="${r.id}">
        <textarea data-reply placeholder="תשובה לנבחן – תופיע לו באזור האישי…" maxlength="2000"></textarea>
        <div class="rqv-acts">
          ${active && r.kind === 'details' ? '<button class="rqv-btn ok" data-act="approve"><i class="fa fa-check"></i> אישור ועדכון במערכת</button>' : ''}
          ${active && r.kind !== 'details' ? '<button class="rqv-btn ok" data-act="approve"><i class="fa fa-check"></i> סימון כטופל</button>' : ''}
          <button class="rqv-btn" data-act="reply"><i class="fa fa-reply"></i> שליחת תשובה</button>
          ${active ? '<button class="rqv-btn no" data-act="reject"><i class="fa fa-times"></i> דחייה</button>' : ''}
          ${r.status !== 'closed' ? '<button class="rqv-btn sec" data-act="close"><i class="fa fa-archive"></i> סגירה</button>' : '<button class="rqv-btn sec" data-act="reopen"><i class="fa fa-undo"></i> פתיחה מחדש</button>'}
        </div>
        <div class="rqv-err" data-err></div>
      </div>`;
  }

  function paintDetail() {
    const d = $('rqvDetail');
    const r = list.find((x) => x.id === selId);
    d.innerHTML = r ? detailHtml(r) : '<div class="rqv-empty"><i class="fa fa-hand-pointer-o"></i>בחרו פנייה מהרשימה</div>';
  }

  function select(id) {
    selId = id;
    const r = list.find((x) => x.id === id);
    if (r && r.unread) { r.unread = false; call('POST', `/${id}/read`).then(refreshBadge).catch(() => {}); }
    paintList(); paintDetail();
  }

  async function act(action, box) {
    if (busy) return;
    const r = list.find((x) => x.id === selId);
    if (!r) return;
    if (action === 'card') { openCard(r.zeout); return; }
    if (action === 'delete') {
      if (!confirm(`למחוק לגמרי את הפנייה "${r.subject || r.kind_name}" של ${r.name || r.zeout}?\nהיא תימחק גם מהאזור האישי של הנבחן, ואי אפשר לשחזר`)) return;
      busy = true;
      try { await call('DELETE', `/${r.id}`); selId = null; await load(); refreshBadge(); }
      catch (e) { alert(e.message); }
      busy = false;
      return;
    }
    const ta = box.querySelector('[data-reply]');
    const note = ta.value.trim();
    const err = box.querySelector('[data-err]');
    err.textContent = '';
    if (action === 'reply' && !note) { ta.focus(); err.textContent = 'כתבו תשובה'; return; }
    const body = { body: note };
    if (action === 'approve' && r.kind === 'details') {
      const changes = {};
      document.querySelectorAll('#rqvDetail [data-f]').forEach((i) => { if (i.value.trim() !== i.dataset.cur) changes[i.dataset.f] = i.value.trim(); });
      if (!Object.keys(changes).length) { err.textContent = 'אין שינוי לעדכן'; return; }
      const sum = Object.entries(changes).map(([k, v]) => `${FIELDS[k]}: ${v || '(ריק)'}`).join('\n');
      if (!confirm(`לעדכן בקובץ הלקוחות במערכת הטלפונית?\n\n${r.name} (${r.zeout})\n${sum}`)) return;
      body.changes = changes;
    }
    if (action === 'reject' && !note && !confirm('לדחות בלי לכתוב סיבה?')) return;
    busy = true;
    box.querySelectorAll('button').forEach((b) => { b.disabled = true; });
    try {
      await call('POST', `/${r.id}/${action}`, body);
      if (action === 'approve' && body.changes && clientsMap()[r.zeout]) {
        const c = clientsMap()[r.zeout];
        const map = { first: 'firstName', last: 'lastName', phone1: 'phone1', phone2: 'phone2' };
        Object.entries(body.changes).forEach(([k, v]) => { c[map[k]] = v; });
      }
      await load();
      if (!list.find((x) => x.id === selId)) { filter = 'all'; await load(); }
      refreshBadge();
    } catch (e) {
      err.textContent = e.message;
      box.querySelectorAll('button').forEach((b) => { b.disabled = false; });
    }
    busy = false;
  }

  function onClick(e) {
    const f = e.target.closest('[data-filter]');
    if (f) { filter = f.dataset.filter; load(); return; }
    const s = e.target.closest('[data-sel]');
    if (s) { select(Number(s.dataset.sel)); return; }
    const a = e.target.closest('[data-act]');
    if (a) { e.preventDefault(); act(a.dataset.act, a.closest('.rqv-reply') || $('rqvDetail')); }
  }

  // פתיחת פנייה מסוימת בלשונית (מכרטיס הלקוח)
  async function openRequest(id) {
    const card = $('clientCardModal');
    if (card) card.classList.add('hidden');
    const nav = document.querySelector('.main-nav-btn[data-target="view-requests"]');
    if (nav) nav.click();
    filter = 'all';
    await load();
    select(id);
  }

  // ===== כרטיס לקוח: לשונית "פניות" =====
  async function loadCardTab(zeout) {
    const box = $('tab-requests');
    const cnt = $('cardReqCount');
    if (!box) return;
    css();
    box.innerHTML = '<div class="rqv-empty"><i class="fa fa-spinner fa-spin"></i>טוען…</div>';
    if (cnt) cnt.style.display = 'none';
    let items = [];
    try { items = (await call('GET', '?status=all&zeout=' + encodeURIComponent(zeout))).requests; }
    catch (e) { box.innerHTML = `<div class="rqv-empty">${esc(e.message)}</div>`; return; }
    const z = $('clientCardModal') && $('clientCardModal').dataset.zeout;
    if (z !== zeout) return; // נפתח כרטיס אחר בינתיים
    const open = items.filter((r) => ['open', 'answered'].includes(r.status)).length;
    if (cnt && items.length) { cnt.textContent = String(open || items.length); cnt.style.background = open ? '#dc3545' : '#8a94aa'; cnt.style.display = ''; }
    box.innerHTML = `<div class="rqc-head"><div><b>פניות מהאזור האישי</b> <span class="rqv-meta">${items.length ? `${items.length} פניות${open ? `, ${open} פעילות` : ''}` : ''}</span></div></div>
      ${items.length ? items.map((r) => `<div class="rqc-item" data-open-rq="${r.id}">
          <div class="rqv-av ${r.kind}" style="width:36px;height:36px;border-radius:10px"><i class="fa ${KIND_ICON[r.kind] || 'fa-comment-o'}"></i></div>
          <div class="rqv-it"><div class="n">${r.unread ? '<span class="rqv-dot"></span>' : ''}<span>${esc(r.subject || r.kind_name)}</span></div>
            <div class="m">${esc(r.kind_name)} · ${esc(r.created_at)}</div></div>
          <span class="rqv-st ${r.status}">${esc(r.status_name)}</span><i class="fa fa-chevron-left" style="color:#9aa3b5"></i></div>`).join('')
        : '<div class="rqv-empty"><i class="fa fa-inbox"></i>הנבחן עדיין לא שלח פניות</div>'}`;
  }

  function init() {
    const nav = document.querySelector('.main-nav-btn[data-target="view-requests"]');
    if (nav) nav.addEventListener('click', () => { if (!nav.classList.contains('ms-perm-locked')) load(); });
    const tabBox = $('tab-requests');
    if (tabBox) tabBox.addEventListener('click', (e) => { const it = e.target.closest('[data-open-rq]'); if (it) openRequest(Number(it.dataset.openRq)); });
    // כל פתיחה של כרטיס לקוח טוענת גם את הפניות שלו
    const wrap = () => {
      if (typeof window.openClientCard !== 'function' || window.openClientCard.__rq) return;
      const orig = window.openClientCard;
      const wrapped = async function (zeout) { const r = await orig.apply(this, arguments); loadCardTab(String(zeout)); return r; };
      wrapped.__rq = true;
      window.openClientCard = wrapped;
      try { openClientCard = wrapped; } catch (e) { /* */ } // eslint-disable-line no-global-assign
    };
    wrap(); setTimeout(wrap, 0);
    setTimeout(refreshBadge, 1500);
    setInterval(() => { if (!document.hidden) { refreshBadge(); if ($('view-requests') && $('view-requests').classList.contains('active') && !busy && !document.querySelector('#rqvDetail textarea:focus')) load(); } }, 60000);
  }
  window.MsStudentRequests = { open: openRequest, reload: load };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
