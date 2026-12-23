// ============================================================
//  messages-ui.js — הודעות מהמנהל (משותף לאתר החדש ולאתר הישן)
//  • הודעה חשובה קופצת; "קראתי" נפתח אחרי ההשהיה שהמנהל קבע (ספירה לאחור)
//  • הודעה רגילה חדשה – הודעה קטנה בפינה
//  • רשימת הודעות עם התשובות, ואפשרות לענות
//  • השרת רושם "נמסרה" ברגע שההודעה נשלחת למשתמש, ו"נקראה" כשמאשרים
//  העיצוב כאן חל רק על חלונות ההודעות (קידומת msm-) – לא על האתר
// ============================================================
(function () {
  if (window.MsMessages) return;
  const API = '/masechet/api/';
  let site = 'new';
  let messages = [];
  let badgeEl = null;
  let floatingBtn = null;
  const popupShown = new Set();
  const toastShown = new Set();

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const $ = (id) => document.getElementById(id);

  async function call(method, path, body) {
    const res = await fetch(API + path, {
      method, credentials: 'same-origin',
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => null);
    if (!data || !data.ok) throw new Error(data && data.error ? data.error.message : 'שגיאת תקשורת');
    return data.data;
  }

  function injectStyle() {
    if ($('msm-style')) return;
    const css = `
      .msm, .msm * { box-sizing: border-box; font-family: 'Rubik', system-ui, -apple-system, 'Segoe UI', Arial, sans-serif; }
      .msm { direction: rtl; text-align: right; color: #1d2433; }
      .msm-overlay { position: fixed; inset: 0; z-index: 9600; background: rgba(3,27,79,.45); display: flex; align-items: center; justify-content: center; padding: 16px; }
      .msm-card { background: #fff; border-radius: 12px; width: min(540px, 100%); max-height: 90vh; display: flex; flex-direction: column; box-shadow: 0 24px 70px rgba(0,0,0,.3); overflow: hidden; }
      .msm-head { padding: 14px 18px; display: flex; align-items: center; justify-content: space-between; gap: 10px; font-weight: 700; font-size: 1.1rem; }
      .msm-head.imp { background: #fff3cd; color: #856404; border-bottom: 1px solid #ffeeba; }
      .msm-head.reg { background: #031b4f; color: #fff; }
      .msm-x { background: none; border: none; color: inherit; font-size: 1.2rem; cursor: pointer; padding: 0 4px; }
      .msm-body { padding: 16px 18px; overflow: auto; }
      .msm-text { white-space: pre-line; line-height: 1.7; font-size: 1rem; }
      .msm-meta { color: #6c757d; font-size: .82rem; margin-top: 6px; }
      .msm-foot { padding: 12px 18px; border-top: 1px solid #e9ecef; background: #f8f9fb; display: flex; gap: 8px; align-items: center; justify-content: space-between; flex-wrap: wrap; }
      .msm-btn { border: 1px solid #031b4f; background: #031b4f; color: #fff; border-radius: 6px; padding: 8px 18px; font-size: .95rem; cursor: pointer; }
      .msm-btn.sec { background: #fff; color: #031b4f; }
      .msm-btn:disabled { opacity: .55; cursor: not-allowed; }
      .msm-reply { display: flex; gap: 6px; margin-top: 10px; }
      .msm-reply textarea { flex: 1; min-height: 38px; max-height: 120px; resize: vertical; padding: 8px 10px; border: 1px solid #ced4da; border-radius: 6px; font-size: .95rem; }
      .msm-thread { margin-top: 10px; display: flex; flex-direction: column; gap: 6px; }
      .msm-bubble { padding: 7px 11px; border-radius: 10px; font-size: .92rem; white-space: pre-line; max-width: 90%; }
      .msm-bubble.user { background: #fff7e6; align-self: flex-start; }
      .msm-bubble.admin { background: #eef2f8; align-self: flex-end; }
      .msm-bubble small { display: block; color: #6c757d; font-size: .75rem; margin-bottom: 2px; }
      .msm-item { border: 1px solid #e0e2e8; border-radius: 8px; margin-bottom: 8px; background: #fff; }
      .msm-item.unread { background: #f4f8ff; border-color: #c6d8fb; }
      .msm-item summary { cursor: pointer; padding: 10px 12px; display: flex; justify-content: space-between; gap: 10px; align-items: center; list-style: none; }
      .msm-item summary::-webkit-details-marker { display: none; }
      .msm-item.unread summary b { font-weight: 700; }
      .msm-item .msm-inner { padding: 0 12px 12px; }
      .msm-toast { position: fixed; top: 84px; left: 16px; z-index: 9550; width: min(360px, calc(100% - 32px)); background: #fff; border: 1px solid #e0e2e8; border-right: 4px solid #031b4f; border-radius: 8px; padding: 12px 14px; box-shadow: 0 8px 24px rgba(0,0,0,.14); display: flex; gap: 10px; align-items: flex-start; }
      .msm-float { position: fixed; bottom: 18px; left: 18px; z-index: 9500; width: 52px; height: 52px; border-radius: 50%; border: none; background: #031b4f; color: #fff; font-size: 1.3rem; cursor: pointer; box-shadow: 0 6px 18px rgba(0,0,0,.25); }
      .msm-badge { position: absolute; top: -6px; left: -6px; min-width: 19px; height: 19px; padding: 0 5px; border-radius: 10px; background: #dc3545; color: #fff; font-size: 11px; font-weight: 700; line-height: 19px; text-align: center; }
      .msm-empty { color: #6c757d; text-align: center; padding: 20px; }
      .msm-link { display: inline-flex; align-items: center; gap: 6px; margin-top: 10px; padding: 7px 16px; border-radius: 8px; background: #f2b632; color: #1d2433; font-weight: 700; text-decoration: none; font-size: .92rem; }
      /* הודעה חגיגית (פרסומת) */
      .msm-promo .msm-card { width: min(560px, 100%); border-radius: 22px; animation: msmPop .45s cubic-bezier(.2,.9,.3,1.25); }
      .msm-promo-hero { position: relative; overflow: hidden; padding: 30px 26px 26px; text-align: center; color: #fff; background: radial-gradient(circle at 15% 0%, #2f5fd0 0%, transparent 55%), radial-gradient(circle at 100% 100%, #c98a12 0%, transparent 50%), linear-gradient(135deg, #0b2259 0%, #163a8f 60%, #1d47a8 100%); }
      .msm-promo-hero::before, .msm-promo-hero::after { content: ''; position: absolute; border-radius: 50%; background: rgba(255,255,255,.07); }
      .msm-promo-hero::before { width: 220px; height: 220px; top: -90px; left: -60px; }
      .msm-promo-hero::after { width: 140px; height: 140px; bottom: -60px; right: -30px; }
      .msm-promo-badge { display: inline-block; position: relative; padding: 4px 14px; border-radius: 20px; background: linear-gradient(90deg, #f7cf5a, #f2a81d); color: #3b2a00; font-size: .78rem; font-weight: 800; letter-spacing: .04em; box-shadow: 0 4px 14px rgba(242,168,29,.45); }
      .msm-promo-icon { position: relative; width: 74px; height: 74px; margin: 16px auto 12px; border-radius: 22px; display: flex; align-items: center; justify-content: center; font-size: 2.2rem; background: rgba(255,255,255,.12); border: 1px solid rgba(255,255,255,.25); box-shadow: 0 10px 30px rgba(0,0,0,.25), inset 0 1px 0 rgba(255,255,255,.2); animation: msmFloat 3s ease-in-out infinite; }
      .msm-promo-title { position: relative; font-size: 1.55rem; font-weight: 800; line-height: 1.3; margin: 0; }
      .msm-promo-body { padding: 20px 22px 6px; }
      .msm-promo-body .msm-text { font-size: 1rem; line-height: 1.85; }
      .msm-promo-cta { display: flex; align-items: center; justify-content: center; gap: 8px; margin: 18px 0 6px; padding: 13px 20px; border-radius: 14px; background: linear-gradient(90deg, #f7cf5a, #f2a81d); color: #2b1f00; font-weight: 800; font-size: 1.05rem; text-decoration: none; box-shadow: 0 10px 24px rgba(242,168,29,.4); transition: transform .15s, box-shadow .15s; }
      .msm-promo-cta:hover { transform: translateY(-2px); box-shadow: 0 14px 30px rgba(242,168,29,.5); }
      .msm-promo .msm-foot { border-top: none; background: #fff; padding: 6px 24px 20px; }
      .msm-promo-sub { position: relative; margin: 8px 0 0; color: #c9d5f3; font-size: .98rem; }
      .msm-feats { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
      @media (max-width: 520px) { .msm-feats { grid-template-columns: 1fr; } }
      .msm-feat { display: flex; gap: 11px; align-items: flex-start; padding: 12px; border-radius: 14px; background: linear-gradient(180deg, #f7f9fe, #fff); border: 1px solid #e6ebf6; }
      .msm-feat-ic { flex-shrink: 0; width: 40px; height: 40px; border-radius: 12px; display: flex; align-items: center; justify-content: center; background: linear-gradient(135deg, #163a8f, #2f5fd0); color: #fff; box-shadow: 0 6px 14px rgba(22,58,143,.25); }
      .msm-feat-ic svg, .msm-promo-icon svg, .msm-note svg { width: 22px; height: 22px; fill: none; stroke: currentColor; stroke-width: 1.9; stroke-linecap: round; stroke-linejoin: round; }
      .msm-promo-icon svg { width: 36px; height: 36px; }
      .msm-feat b { display: block; font-size: .95rem; color: #0b2259; }
      .msm-feat span { font-size: .84rem; color: #5b6478; line-height: 1.45; }
      .msm-note { display: flex; gap: 10px; align-items: center; margin-top: 12px; padding: 10px 12px; border-radius: 12px; background: #fff8e6; border: 1px solid #f3dca0; color: #6b4e00; font-size: .9rem; }
      .msm-note svg { color: #c48a00; flex-shrink: 0; }
      .msm-pin { border-radius: 14px; overflow: hidden; border: 1px solid #e6ebf6; margin-bottom: 8px; }
      .msm-pin .msm-promo-hero { padding: 20px 18px 18px; }
      .msm-pin .msm-promo-icon { width: 56px; height: 56px; margin: 12px auto 8px; border-radius: 16px; }
      .msm-pin .msm-promo-title { font-size: 1.25rem; }
      .msm-pin .msm-promo-body { padding: 14px 14px 4px; background: #fff; }
      .msm-pin .msm-promo-cta { margin: 14px 0 10px; }
      @keyframes msmPop { from { opacity: 0; transform: scale(.85) translateY(20px); } to { opacity: 1; transform: none; } }
      @keyframes msmFloat { 0%,100% { transform: translateY(0); } 50% { transform: translateY(-6px); } }`;
    const st = document.createElement('style');
    st.id = 'msm-style';
    st.textContent = css;
    document.head.appendChild(st);
  }

  function threadHtml(m) {
    if (!m.replies || !m.replies.length) return '';
    return `<div class="msm-thread">${m.replies.map((r) => `
      <div class="msm-bubble ${r.sender === 'admin' ? 'admin' : 'user'}">
        <small>${r.sender === 'admin' ? 'מנהל' + (r.author ? ': ' + esc(r.author) : '') : 'אני'} · ${esc(r.created_at)}</small>${esc(r.body)}
      </div>`).join('')}</div>`;
  }

  function replyBox(m) {
    return `<div class="msm-reply"><textarea data-reply-for="${m.id}" placeholder="כתבו תשובה…" maxlength="2000"></textarea>
      <button type="button" class="msm-btn sec" data-send-reply="${m.id}">↩ שלח</button></div>`;
  }

  // כפתור "קראתי" עם ספירה לאחור לפי ההשהיה שהמנהל קבע
  function readButton(m, onDone) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'msm-btn';
    let left = Math.max(0, parseInt(m.read_delay, 10) || 0);
    const paint = () => {
      btn.disabled = left > 0;
      btn.innerHTML = left > 0 ? `⏱ קראתי (${left})` : '✓ קראתי';
    };
    paint();
    if (left > 0) {
      const t = setInterval(() => { left--; paint(); if (left <= 0) clearInterval(t); }, 1000);
    }
    btn.onclick = async () => { btn.disabled = true; await markRead(m.id); onDone && onDone(); };
    return btn;
  }

  async function markRead(id) {
    try { await call('POST', `messages/${id}/read`); } catch (e) { /* ננסה שוב */ }
    await load(true);
  }

  async function sendReply(id, textarea, btn) {
    const body = textarea.value.trim();
    if (!body) { textarea.focus(); return; }
    btn.disabled = true;
    try {
      await call('POST', `messages/${id}/reply`, { body });
      textarea.value = '';
      await load(true);
      if ($('msm-list')) renderList(id);
      // התשובה מופיעה מיד גם בחלון הקופץ
      const m = messages.find((x) => x.id === id);
      document.querySelectorAll(`.msm-overlay[data-msg-id="${id}"] .msm-thread-wrap`).forEach((w) => { if (m) w.innerHTML = threadHtml(m); });
    } catch (e) { alert(e.message); }
    btn.disabled = false;
  }

  function bindReplies(root) {
    root.querySelectorAll('[data-send-reply]').forEach((b) => {
      b.onclick = () => sendReply(Number(b.dataset.sendReply), root.querySelector(`[data-reply-for="${b.dataset.sendReply}"]`), b);
    });
  }

  // ===== הודעה חשובה – קופצת =====
  function safeUrl(u) { return /^https?:\/\//.test(u || '') ? u : ''; }
  function linkHtml(m) {
    const u = safeUrl(m.link_url);
    return u ? `<a class="msm-link" href="${esc(u)}" target="_blank" rel="noopener">${esc(m.link_text || 'לפרטים')} ←</a>` : '';
  }

  // אייקונים לכרטיס החגיגי (לפי מילות מפתח בכותרת של כל שורה)
  const IC = {
    list: '<path d="M9 6h11M9 12h11M9 18h11"/><path d="M4 6l1 1 2-2M4 12l1 1 2-2M4 18l1 1 2-2"/>',
    chart: '<path d="M3 3v18h18"/><path d="M7 15l4-4 3 3 6-7"/>',
    trophy: '<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4z"/><path d="M17 5h3v2a4 4 0 0 1-3 4M7 5H4v2a4 4 0 0 0 3 4"/>',
    shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6l8-3z"/><path d="M9 12l2 2 4-4"/>',
    card: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18M7 15h4"/>',
    user: '<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="11" r="2.5"/><path d="M5.5 17c.8-2 2-3 3.5-3s2.7 1 3.5 3M14 9h4M14 13h4"/>',
    star: '<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9L12 3z"/>',
    spark: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5L18 18M6 18l2.5-2.5M15.5 8.5L18 6"/>',
  };
  const svg = (k) => `<svg viewBox="0 0 24 24" aria-hidden="true">${IC[k] || IC.star}</svg>`;
  function featIcon(t) {
    if (/מבחן|מבחנים|שאל/.test(t)) return 'list';
    if (/ציון|ציונים|מגמ|ממוצע/.test(t)) return 'chart';
    if (/זכי|הגרל/.test(t)) return 'trophy';
    if (/כרטיס|יתרה|טעינ/.test(t)) return 'card';
    if (/כניסה|מאובטח|אבטח|סיסמ/.test(t)) return 'shield';
    return 'star';
  }
  // גוף ההודעה: שורה ראשונה = כותרת משנה; "• כותרת|תיאור" = כרטיסיית תכונה; שאר השורות = הערה מודגשת
  function promoBody(text) {
    const lines = String(text || '').split('\n').map((l) => l.trim()).filter(Boolean);
    const sub = lines.length && !/^[•\-*]/.test(lines[0]) ? lines.shift() : '';
    const feats = [], notes = [];
    lines.forEach((l) => {
      const m = l.match(/^[•\-*]\s*(.+)$/);
      if (m) { const [t, d] = m[1].split('|'); feats.push({ t: t.trim(), d: (d || '').trim() }); } else notes.push(l);
    });
    return {
      sub,
      html: `${feats.length ? `<div class="msm-feats">${feats.map((f) => `<div class="msm-feat"><div class="msm-feat-ic">${svg(featIcon(f.t + ' ' + f.d))}</div><div><b>${esc(f.t)}</b>${f.d ? `<span>${esc(f.d)}</span>` : ''}</div></div>`).join('')}</div>` : ''}
        ${notes.map((n) => `<div class="msm-note">${svg('spark')}<div>${esc(n)}</div></div>`).join('')}`,
    };
  }

  // אותו עיצוב, בתוך רשימת ההודעות
  function promoInline(m) {
    const pb = promoBody(m.body);
    const u = safeUrl(m.link_url);
    return `<div class="msm-pin"><div class="msm-promo-hero"><span class="msm-promo-badge">חדש במערכת</span>
      <div class="msm-promo-icon">${svg('user')}</div><h3 class="msm-promo-title">${esc(m.title)}</h3>${pb.sub ? `<p class="msm-promo-sub">${esc(pb.sub)}</p>` : ''}</div>
      <div class="msm-promo-body">${pb.html}${u ? `<a class="msm-promo-cta" href="${esc(u)}" target="_blank" rel="noopener">${esc(m.link_text || 'לפרטים')} <span aria-hidden="true">←</span></a>` : ''}</div></div>`;
  }

  // הודעה חגיגית – כרטיס מעוצב עם כפתור
  function showPromo(m) {
    popupShown.add(m.id);
    const ov = document.createElement('div');
    ov.className = 'msm msm-overlay msm-promo';
    ov.dataset.msgId = String(m.id);
    ov.setAttribute('role', 'dialog');
    const u = safeUrl(m.link_url);
    const pb = promoBody(m.body);
    ov.innerHTML = `
      <div class="msm-card">
        <div class="msm-promo-hero">
          <span class="msm-promo-badge">חדש במערכת</span>
          <div class="msm-promo-icon">${svg('user')}</div>
          <h2 class="msm-promo-title">${esc(m.title)}</h2>
          ${pb.sub ? `<p class="msm-promo-sub">${esc(pb.sub)}</p>` : ''}
        </div>
        <div class="msm-promo-body">
          ${pb.html}
          ${u ? `<a class="msm-promo-cta" href="${esc(u)}" target="_blank" rel="noopener">${esc(m.link_text || 'לפרטים')} <span aria-hidden="true">←</span></a>` : ''}
        </div>
        <div class="msm-foot"><span class="msm-meta" style="margin:0">${esc(m.created_by_name || '')}</span><span class="msm-read"></span></div>
      </div>`;
    document.body.appendChild(ov);
    ov.querySelector('.msm-read').appendChild(readButton(m, () => ov.remove()));
  }

  function showImportant(m) {
    if (m.theme === 'promo') return showPromo(m);
    popupShown.add(m.id);
    const ov = document.createElement('div');
    ov.className = 'msm msm-overlay';
    ov.dataset.msgId = String(m.id);
    ov.setAttribute('role', 'alertdialog');
    ov.innerHTML = `
      <div class="msm-card">
        <div class="msm-head imp"><span>⚠ ${esc(m.title)}</span></div>
        <div class="msm-body">
          <div class="msm-text">${esc(m.body)}</div>${linkHtml(m)}
          <div class="msm-meta">${esc(m.created_by_name || '')} · ${esc(m.created_at)}</div>
          <div class="msm-thread-wrap">${threadHtml(m)}</div>
          ${replyBox(m)}
        </div>
        <div class="msm-foot"><span class="msm-meta" style="margin:0">יש לאשר שקראתם את ההודעה</span><span class="msm-read"></span></div>
      </div>`;
    document.body.appendChild(ov);
    ov.querySelector('.msm-read').appendChild(readButton(m, () => ov.remove()));
    bindReplies(ov);
  }

  // ===== הודעה רגילה חדשה – בפינה =====
  function showToast(list) {
    list.forEach((m) => toastShown.add(m.id));
    let t = $('msm-toast');
    if (!t) { t = document.createElement('div'); t.id = 'msm-toast'; t.className = 'msm msm-toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
    const m = list[0];
    t.innerHTML = `
      <span style="color:#031b4f; font-size:1.2rem; line-height:1">✉</span>
      <div style="flex:1; min-width:0">
        <b>${list.length > 1 ? `${list.length} הודעות חדשות` : 'הודעה חדשה'}</b>
        <div style="font-size:.9rem; margin-top:2px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap">${esc(m.title)}</div>
        <button type="button" class="msm-btn" style="margin-top:8px; padding:5px 14px; font-size:.85rem" id="msm-toast-open">הצג</button>
      </div>
      <button type="button" class="msm-x" style="color:#6c757d; font-size:1rem" id="msm-toast-x" aria-label="סגירה">✕</button>`;
    t.style.display = 'flex';
    $('msm-toast-x').onclick = () => { t.style.display = 'none'; };
    $('msm-toast-open').onclick = () => { t.style.display = 'none'; openList(m.id); };
  }

  // ===== רשימת ההודעות =====
  function openList(focusId) {
    const t = $('msm-toast'); if (t) t.style.display = 'none';
    let ov = $('msm-list');
    if (!ov) {
      ov = document.createElement('div');
      ov.id = 'msm-list';
      ov.className = 'msm msm-overlay';
      ov.innerHTML = `<div class="msm-card" style="width:min(620px,100%)">
        <div class="msm-head reg"><span>✉ הודעות</span><button type="button" class="msm-x" aria-label="סגירה">✕</button></div>
        <div class="msm-body" id="msm-list-body"></div></div>`;
      document.body.appendChild(ov);
      ov.querySelector('.msm-x').onclick = () => ov.remove();
      ov.addEventListener('click', (e) => { if (e.target === ov) ov.remove(); });
    }
    renderList(focusId);
  }

  function renderList(focusId) {
    const body = $('msm-list-body');
    if (!body) return;
    const openIds = new Set([...body.querySelectorAll('details[open]')].map((d) => d.dataset.id));
    if (focusId) openIds.add(String(focusId));
    if (!messages.length) { body.innerHTML = '<div class="msm-empty">אין הודעות</div>'; return; }
    body.innerHTML = messages.map((m) => `
      <details class="msm-item ${m.read_at ? '' : 'unread'}" data-id="${m.id}" ${openIds.has(String(m.id)) ? 'open' : ''}>
        <summary><b>${m.theme === 'promo' ? '✨ ' : m.important ? '<span style="color:#dc3545">⚠</span> ' : ''}${esc(m.title)}</b>
          <span class="msm-meta" style="margin:0; white-space:nowrap">${esc(m.created_at)}</span></summary>
        <div class="msm-inner">
          ${m.theme === 'promo' ? promoInline(m) : `<div class="msm-text">${esc(m.body)}</div>${linkHtml(m)}`}
          <div class="msm-meta">${esc(m.created_by_name || '')}${m.read_at ? ' · נקראה ' + esc(m.read_at) : ''}</div>
          ${threadHtml(m)}
          ${replyBox(m)}
          ${!m.read_at && m.read_delay > 0 ? '<div class="msm-read-slot" style="margin-top:10px"></div>' : ''}
        </div>
      </details>`).join('');
    bindReplies(body);
    body.querySelectorAll('details').forEach((d) => {
      const m = messages.find((x) => String(x.id) === d.dataset.id);
      if (!m || m.read_at) return;
      const handle = () => {
        if (!d.open) return;
        if (m.read_delay > 0) {
          const slot = d.querySelector('.msm-read-slot');
          if (slot && !slot.firstChild) slot.appendChild(readButton(m));
        } else {
          markRead(m.id); // פתיחה = קריאה
        }
      };
      d.addEventListener('toggle', handle);
      if (d.open) handle();
    });
  }

  function paintBadge(n) {
    const txt = n > 9 ? '9+' : String(n);
    if (badgeEl) { badgeEl.textContent = txt; badgeEl.style.display = n ? '' : 'none'; }
    if (floatingBtn) {
      const b = floatingBtn.querySelector('.msm-badge');
      b.textContent = txt; b.style.display = n ? '' : 'none';
    }
  }

  let loading = false;
  let lastSig = '';
  async function load(force) {
    if (loading && force !== true) return;
    loading = true;
    let r;
    try { r = await call('GET', `messages?site=${site}`); } catch (e) { return; } finally { loading = false; }
    // רק אם משהו השתנה – כדי לא להפריע למי שכותב תשובה
    const sig = JSON.stringify([r.unread, (r.messages || []).map((m) => [m.id, m.read_at, m.title, m.body, m.important, m.read_delay, (m.replies || []).length])]);
    if (sig === lastSig && force !== true) return;
    lastSig = sig;
    messages = r.messages || [];
    paintBadge(r.unread || 0);
    const imp = messages.find((m) => m.important && !m.read_at && !popupShown.has(m.id));
    if (imp) showImportant(imp);
    const fresh = messages.filter((m) => !m.important && !m.read_at && m.is_new && !toastShown.has(m.id));
    if (fresh.length) showToast(fresh);
    renderList();
    if (window.MsMessages.onChange) window.MsMessages.onChange(messages, r.unread || 0);
  }

  window.MsMessages = {
    // opts: { site: 'new'|'old', badge: אלמנט למספר שלא נקראו, floating: כפתור צף (לאתר הישן) }
    init(opts = {}) {
      site = opts.site === 'old' ? 'old' : 'new';
      badgeEl = opts.badge || null;
      injectStyle();
      if (opts.floating) {
        floatingBtn = document.createElement('button');
        floatingBtn.type = 'button';
        floatingBtn.className = 'msm msm-float';
        floatingBtn.title = 'הודעות';
        floatingBtn.innerHTML = '✉<span class="msm-badge" style="display:none"></span>';
        floatingBtn.onclick = () => openList();
        document.body.appendChild(floatingBtn);
      }
      load(true);
      // הודעות חדשות נבדקות כל 5 שניות, רק כשהדף פתוח לפני המשתמש
      setInterval(() => { if (!document.hidden) load(); }, 5000);
      document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });
    },
    open: openList,
    messages: () => messages,
    reload: () => load(true),
  };
})();
