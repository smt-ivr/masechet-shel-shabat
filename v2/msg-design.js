// ============================================================
//  msg-design.js — עיצוב ההודעות (משותף לאתר ולתצוגה המקדימה בניהול)
//  כל הודעה מקבלת כרטיס מעוצב: צבע, אייקון, תגית, שורת משנה, טקסט, כרטיסיות, הערה מודגשת וכפתור.
//  design (JSON): { color, icon, badge, sub, feats: [{ icon, t, d }], note, email }
// ============================================================
(function () {
  'use strict';
  if (window.MsDesign) return;
  const esc = (t) => String(t == null ? '' : t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // [כהה, בסיס, בהיר, הדגשה]
  const COLORS = {
    navy: ['#0b2259', '#163a8f', '#2f5fd0', '#c98a12', 'כחול'],
    green: ['#053b2a', '#0f6b4c', '#22a074', '#d6b13a', 'ירוק'],
    gold: ['#4d3200', '#9a5f05', '#df9f1f', '#ffe08a', 'זהב'],
    red: ['#430b0b', '#951c1c', '#d24a3f', '#f2b632', 'אדום'],
    purple: ['#26104a', '#4a2a8f', '#7a55d4', '#f2b632', 'סגול'],
    teal: ['#04343e', '#0d6474', '#1f9db2', '#f2b632', 'טורקיז'],
    dark: ['#0d1117', '#1f2937', '#475569', '#f2b632', 'כהה'],
  };
  const ICONS = {
    bell: ['פעמון', '<path d="M6 16V11a6 6 0 1 1 12 0v5l2 2H4l2-2z"/><path d="M10 20a2 2 0 0 0 4 0"/>'],
    msg: ['הודעה', '<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/>'],
    megaphone: ['רמקול', '<path d="M3 10v4a1 1 0 0 0 1 1h2l5 4V5L6 9H4a1 1 0 0 0-1 1z"/><path d="M15 8a5 5 0 0 1 0 8M18 5a9 9 0 0 1 0 14"/>'],
    star: ['כוכב', '<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9L12 3z"/>'],
    spark: ['ניצוץ', '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5L18 18M6 18l2.5-2.5M15.5 8.5L18 6"/>'],
    gift: ['מתנה', '<rect x="3" y="8" width="18" height="13" rx="2"/><path d="M3 12h18M12 8v13M12 8S10 3 7.5 4.5 9 8 12 8zM12 8s2-5 4.5-3.5S15 8 12 8z"/>'],
    trophy: ['גביע', '<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4z"/><path d="M17 5h3v2a4 4 0 0 1-3 4M7 5H4v2a4 4 0 0 0 3 4"/>'],
    user: ['אזור אישי', '<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="11" r="2.5"/><path d="M5.5 17c.8-2 2-3 3.5-3s2.7 1 3.5 3M14 9h4M14 13h4"/>'],
    users: ['אנשים', '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.5 3.3-5.5 6.5-5.5s5.7 2 6.5 5.5"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14.5c2 .7 3.2 2.6 3.5 5.5"/>'],
    list: ['רשימה', '<path d="M9 6h11M9 12h11M9 18h11"/><path d="M4 6l1 1 2-2M4 12l1 1 2-2M4 18l1 1 2-2"/>'],
    book: ['ספר', '<path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2V5z"/><path d="M4 19a2 2 0 0 1 2-2h13"/>'],
    chart: ['גרף', '<path d="M3 3v18h18"/><path d="M7 15l4-4 3 3 6-7"/>'],
    card: ['כרטיס', '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18M7 15h4"/>'],
    shield: ['אבטחה', '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6l8-3z"/><path d="M9 12l2 2 4-4"/>'],
    calendar: ['לוח שנה', '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>'],
    clock: ['שעון', '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'],
    phone: ['טלפון', '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z"/>'],
    check: ['וי', '<circle cx="12" cy="12" r="9"/><path d="M8 12l3 3 5-6"/>'],
    alert: ['אזהרה', '<path d="M12 3l10 18H2L12 3z"/><path d="M12 10v5M12 18h.01"/>'],
    info: ['מידע', '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5h.01"/>'],
    settings: ['הגדרות', '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/>'],
    link: ['קישור', '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>'],
    mail: ['מייל', '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/>'],
    copy: ['העתקה', '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>'],
  };
  const svg = (k) => `<svg viewBox="0 0 24 24" aria-hidden="true">${(ICONS[k] || ICONS.star)[1]}</svg>`;
  const safeUrl = (u) => (/^https?:\/\//.test(u || '') ? u : '');

  // HTML שהמנהל הדביק: רק תגיות ותכונות בטוחות (בלי סקריפטים, אירועים וקישורי javascript)
  const OK_TAGS = new Set(['P', 'BR', 'B', 'STRONG', 'I', 'EM', 'U', 'S', 'SPAN', 'DIV', 'UL', 'OL', 'LI', 'H1', 'H2', 'H3', 'H4', 'H5', 'A', 'IMG', 'TABLE', 'THEAD', 'TBODY', 'TR', 'TD', 'TH', 'HR', 'BLOCKQUOTE', 'SMALL', 'CENTER', 'SECTION', 'MARK', 'SUP', 'SUB', 'CODE', 'PRE', 'FIGURE', 'FIGCAPTION']);
  const OK_ATTR = new Set(['style', 'href', 'src', 'alt', 'title', 'width', 'height', 'align', 'valign', 'colspan', 'rowspan', 'dir', 'target', 'bgcolor', 'color', 'border', 'cellpadding', 'cellspacing']);
  function cleanHtml(html) {
    const doc = new DOMParser().parseFromString(`<div>${html || ''}</div>`, 'text/html');
    const walk = (el) => {
      [...el.children].forEach((c) => {
        if (!OK_TAGS.has(c.tagName)) { if (['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'FORM', 'INPUT', 'BUTTON', 'TEXTAREA', 'SELECT', 'LINK', 'META', 'SVG', 'MATH'].includes(c.tagName)) c.remove(); else { walk(c); c.replaceWith(...c.childNodes); } return; }
        [...c.attributes].forEach((a) => {
          const n = a.name.toLowerCase(), v = a.value.trim();
          if (!OK_ATTR.has(n)) c.removeAttribute(a.name);
          else if ((n === 'href' || n === 'src') && !/^(https?:|mailto:|tel:)/i.test(v)) c.removeAttribute(a.name);
          else if (n === 'style' && /expression|javascript:|url\s*\(/i.test(v)) c.removeAttribute(a.name);
        });
        if (c.tagName === 'A') { c.setAttribute('target', '_blank'); c.setAttribute('rel', 'noopener'); }
        walk(c);
      });
    };
    const root = doc.body.firstElementChild;
    walk(root);
    return root.innerHTML;
  }

  function normalize(m) {
    let d = m.design;
    if (typeof d === 'string') { try { d = JSON.parse(d); } catch (e) { d = null; } }
    const legacy = !(d && typeof d === 'object');
    d = legacy ? {} : d;
    return {
      plain: legacy || !!d.plain,
      color: COLORS[d.color] ? d.color : (m.important ? 'gold' : 'navy'),
      icon: ICONS[d.icon] ? d.icon : (m.important ? 'bell' : 'msg'),
      badge: d.badge || '', sub: d.sub || '', note: d.note || '', email: !!d.email,
      html: !!d.html,
      email_max: Math.min(Math.max(parseInt(d.email_max, 10) || 1, 1), 10), replies: d.replies !== false,
      feats: Array.isArray(d.feats) ? d.feats.filter((f) => f && (f.t || f.d)) : [],
    };
  }

  function css() {
    if (document.getElementById('msd-style')) return;
    const st = document.createElement('style');
    st.id = 'msd-style';
    st.textContent = `
      .msd, .msd * { box-sizing: border-box; }
      .msd { direction: rtl; text-align: right; font-family: 'Rubik', 'Heebo', system-ui, -apple-system, 'Segoe UI', Arial, sans-serif; color: #1d2433; background: #fff; border-radius: 20px; overflow: hidden; }
      .msd svg { width: 22px; height: 22px; fill: none; stroke: currentColor; stroke-width: 1.9; stroke-linecap: round; stroke-linejoin: round; }
      .msd.plain { box-shadow: 0 6px 20px rgba(11,34,89,.08); }
      .msd-ph { display: flex; align-items: center; gap: 10px; padding: 16px 18px 0; }
      .msd-ph h2 { margin: 0; font-size: 1.12rem; font-weight: 700; color: #17203a; }
      .msd-pi { display: inline-grid; place-items: center; width: 34px; height: 34px; border-radius: 10px; background: #eef2fb; flex-shrink: 0; }
      .msd-pi svg { width: 18px; height: 18px; }
      .msd.plain .msd-body { padding-top: 10px; }
      .msd-plink { display: inline-block; margin: 4px 0 10px; padding: 8px 16px; border-radius: 10px; background: #163a8f; color: #fff !important; text-decoration: none; font-weight: 600; }
      .msd-hero { position: relative; overflow: hidden; padding: 26px 24px 22px; text-align: center; color: #fff; }
      .msd-hero::before, .msd-hero::after { content: ''; position: absolute; border-radius: 50%; background: rgba(255,255,255,.07); pointer-events: none; }
      .msd-hero::before { width: 220px; height: 220px; top: -95px; left: -60px; }
      .msd-hero::after { width: 140px; height: 140px; bottom: -65px; right: -30px; }
      .msd-badge { position: relative; display: inline-block; padding: 4px 14px; border-radius: 20px; font-size: .78rem; font-weight: 800; letter-spacing: .03em; color: #2b1f00; background: linear-gradient(90deg, #f7cf5a, #f2a81d); box-shadow: 0 4px 14px rgba(242,168,29,.4); margin-bottom: 4px; }
      .msd-icon { position: relative; width: 68px; height: 68px; margin: 10px auto 10px; border-radius: 20px; display: flex; align-items: center; justify-content: center; background: rgba(255,255,255,.13); border: 1px solid rgba(255,255,255,.25); box-shadow: 0 10px 30px rgba(0,0,0,.22), inset 0 1px 0 rgba(255,255,255,.2); animation: msdFloat 3.2s ease-in-out infinite; }
      .msd-icon svg { width: 34px; height: 34px; }
      .msd-title { position: relative; margin: 0; font-size: 1.45rem; font-weight: 800; line-height: 1.3; color: #fff; }
      .msd-sub { position: relative; margin: 6px 0 0; font-size: .97rem; color: rgba(255,255,255,.8); }
      .msd-body { padding: 18px 20px 6px; }
      .msd-text { white-space: pre-line; line-height: 1.75; font-size: 1rem; margin-bottom: 12px; }
      .msd-html { line-height: 1.7; font-size: 1rem; margin-bottom: 12px; overflow-wrap: anywhere; }
      .msd-html img { max-width: 100%; height: auto; }
      .msd-html table { max-width: 100%; }
      .msd-html a { color: inherit; }
      .msd-feats { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-bottom: 12px; }
      .msd-feats.one { grid-template-columns: 1fr; }
      @media (max-width: 520px) { .msd-feats { grid-template-columns: 1fr; } }
      .msd-feat { display: flex; gap: 11px; align-items: flex-start; padding: 12px; border-radius: 14px; background: linear-gradient(180deg, #f7f9fe, #fff); border: 1px solid #e6ebf6; }
      .msd-feat-ic { flex-shrink: 0; width: 40px; height: 40px; border-radius: 12px; display: flex; align-items: center; justify-content: center; color: #fff; box-shadow: 0 6px 14px rgba(0,0,0,.15); }
      .msd-feat b { display: block; font-size: .95rem; }
      .msd-feat span { font-size: .84rem; color: #5b6478; line-height: 1.45; }
      .msd-note { display: flex; gap: 10px; align-items: center; margin-bottom: 12px; padding: 10px 12px; border-radius: 12px; background: #fff8e6; border: 1px solid #f3dca0; color: #6b4e00; font-size: .9rem; }
      .msd-note svg { color: #c48a00; flex-shrink: 0; }
      .msd-cta { display: flex; align-items: center; justify-content: center; gap: 8px; padding: 13px 20px; border-radius: 14px; background: linear-gradient(90deg, #f7cf5a, #f2a81d); color: #2b1f00 !important; font-weight: 800; font-size: 1.05rem; text-decoration: none !important; box-shadow: 0 10px 24px rgba(242,168,29,.35); transition: transform .15s, box-shadow .15s; }
      .msd-cta:hover { transform: translateY(-2px); box-shadow: 0 14px 30px rgba(242,168,29,.45); }
      .msd-url { display: flex; align-items: center; gap: 6px; margin: 8px 0 4px; padding: 6px 6px 6px 10px; border: 1px dashed #cfd6e6; border-radius: 10px; background: #f8fafd; }
      .msd-url svg { width: 17px; height: 17px; color: #8a94aa; flex-shrink: 0; }
      .msd-url code { flex: 1; min-width: 0; direction: ltr; text-align: left; font-family: ui-monospace, Menlo, Consolas, monospace; font-size: .85rem; color: #33405c; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; user-select: all; }
      .msd-mini { border: 1px solid #d8dfee; background: #fff; color: #33405c; border-radius: 8px; padding: 5px 10px; font-size: .82rem; font-weight: 600; cursor: pointer; display: inline-flex; gap: 5px; align-items: center; white-space: nowrap; font-family: inherit; }
      .msd-mini svg { width: 15px; height: 15px; }
      .msd-mini:hover:not(:disabled) { border-color: #9fb0d4; }
      .msd-mini:disabled { opacity: .7; cursor: default; }
      .msd-mini.done { color: #12805c; border-color: #b7e2d0; background: #f0fbf6; }
      .msd-actions { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin: 6px 0 8px; }
      .msd-actions small { color: #6c757d; font-size: .8rem; }
      .msd.inline { border: 1px solid #e6ebf6; border-radius: 16px; }
      .msd.inline .msd-hero { padding: 18px 16px 16px; }
      .msd.inline .msd-icon { width: 54px; height: 54px; border-radius: 16px; margin: 8px auto 6px; }
      .msd.inline .msd-icon svg { width: 28px; height: 28px; }
      .msd.inline .msd-title { font-size: 1.2rem; }
      .msd.inline .msd-body { padding: 14px 14px 4px; }
      @keyframes msdFloat { 0%,100% { transform: translateY(0); } 50% { transform: translateY(-5px); } }`;
    document.head.appendChild(st);
  }

  // m: { id, title, body, important, link_url, link_text, design, emailed_at, emailed_to }
  // opts: { inline, emailable (מציג כפתור "שלחו לי למייל"), preview }
  function card(m, opts = {}) {
    css();
    const d = normalize(m);
    const c = COLORS[d.color];
    const u = safeUrl(m.link_url);
    const heroBg = `background: radial-gradient(circle at 15% 0%, ${c[2]} 0%, transparent 55%), radial-gradient(circle at 100% 100%, ${c[3]} 0%, transparent 50%), linear-gradient(135deg, ${c[0]} 0%, ${c[1]} 60%, ${c[2]} 100%)`;
    const featBg = `background: linear-gradient(135deg, ${c[1]}, ${c[2]})`;
    const sent = Number(m.email_count) || (m.emailed_at ? 1 : 0);
    const left = d.email_max - sent;
    const emailBtn = d.email && (opts.emailable || opts.preview)
      ? (left <= 0
        ? `<button type="button" class="msd-mini done" disabled>${svg('check')} נשלח למייל${m.emailed_to ? ' ' + esc(m.emailed_to) : ''}</button>`
        : `<button type="button" class="msd-mini" data-msd-email="${esc(m.id || '')}">${svg('mail')} ${sent ? 'שלחו לי שוב למייל' : 'שלחו לי את ההודעה למייל'}</button><small>${d.email_max === 1 ? 'אפשר פעם אחת' : `נשארו ${left} מתוך ${d.email_max}`}</small>`)
      : '';
    if (d.plain) {
      return `<div class="msd plain${opts.inline ? ' inline' : ''}">
      <div class="msd-ph"><span class="msd-pi" style="color:${c[1]}">${svg(m.important ? 'bell' : 'msg')}</span><h2>${esc(m.title || '')}</h2></div>
      <div class="msd-body">
        ${m.body ? (d.html ? `<div class="msd-html">${cleanHtml(m.body)}</div>` : `<div class="msd-text">${esc(m.body)}</div>`) : ''}
        ${u ? `<a class="msd-plink" href="${esc(u)}" target="_blank" rel="noopener">${esc(m.link_text || 'לפרטים')} ←</a>
          <div class="msd-url">${svg('link')}<code>${esc(u)}</code><button type="button" class="msd-mini" data-msd-copy="${esc(u)}">${svg('copy')} העתקה</button></div>` : ''}
        ${emailBtn ? `<div class="msd-actions">${emailBtn}</div>` : ''}
      </div>
    </div>`;
    }
    return `<div class="msd${opts.inline ? ' inline' : ''}">
      <div class="msd-hero" style="${heroBg}">
        ${d.badge ? `<span class="msd-badge">${esc(d.badge)}</span>` : ''}
        <div class="msd-icon">${svg(d.icon)}</div>
        <h2 class="msd-title">${esc(m.title || '')}</h2>
        ${d.sub ? `<p class="msd-sub">${esc(d.sub)}</p>` : ''}
      </div>
      <div class="msd-body">
        ${m.body ? (d.html ? `<div class="msd-html">${cleanHtml(m.body)}</div>` : `<div class="msd-text">${esc(m.body)}</div>`) : ''}
        ${d.feats.length ? `<div class="msd-feats${d.feats.length === 1 ? ' one' : ''}">${d.feats.map((f) => `<div class="msd-feat"><div class="msd-feat-ic" style="${featBg}">${svg(f.icon)}</div><div><b style="color:${c[0]}">${esc(f.t)}</b>${f.d ? `<span>${esc(f.d)}</span>` : ''}</div></div>`).join('')}</div>` : ''}
        ${d.note ? `<div class="msd-note">${svg('spark')}<div>${esc(d.note)}</div></div>` : ''}
        ${u ? `<a class="msd-cta" href="${esc(u)}" target="_blank" rel="noopener">${esc(m.link_text || 'לפרטים')} <span aria-hidden="true">←</span></a>
          <div class="msd-url">${svg('link')}<code>${esc(u)}</code><button type="button" class="msd-mini" data-msd-copy="${esc(u)}">${svg('copy')} העתקה</button></div>` : ''}
        ${emailBtn ? `<div class="msd-actions">${emailBtn}</div>` : ''}
      </div>
    </div>`;
  }

  // העתקת קישור (בכל מקום שהכרטיס מוצג)
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-msd-copy]');
    if (!b) return;
    const url = b.dataset.msdCopy;
    const done = () => { b.classList.add('done'); b.innerHTML = `${svg('check')} הועתק`; setTimeout(() => { b.classList.remove('done'); b.innerHTML = `${svg('copy')} העתקה`; }, 2000); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(done, () => { prompt('העתיקו את הקישור:', url); });
    else prompt('העתיקו את הקישור:', url);
  });

  window.MsDesign = { COLORS, ICONS, svg, card, css, normalize, esc, cleanHtml };
})();
