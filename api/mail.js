// ============================================================
//  mail.js — שליחת מיילים דרך Resend (הועתק מאסיפה)
//  המפתח והשולח נשמרים במסד (ms_settings) ונערכים בדף הניהול
//  התבנית בנויה מטבלאות וסגנונות פנימיים כדי שתיראה אותו דבר ב-Gmail, Outlook ובטלפון.
// ============================================================
import { ApiError, badRequest } from './http.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const FONT = `system-ui,-apple-system,'Segoe UI',Arial,sans-serif`;
const C = { bg: '#f1f5f9', card: '#ffffff', border: '#e2e8f0', text: '#0f172a', body: '#334155', muted: '#64748b', primary: '#2563eb', dark: '#1e3a8a', soft: '#eff6ff' };

export const validEmail = e => /^[^\s@<>"']+@[^\s@<>"']+\.[a-z]{2,}$/i.test(String(e || ''));
export const normalizeEmail = e => String(e || '').trim().toLowerCase();

// cfg = getConfig(env) מתוך settings.js
export const mailReady = cfg => !!(cfg.resend_api_key && cfg.mail_from);

// מעטפת אחידה: פס עליון, כרטיס, שורות פרטים, כפתור והערה
export function renderMail({ title, preheader = '', paragraphs = [], details = [], button, note }) {
    const p = t => `<p style="margin:0 0 14px;font-size:16px;line-height:1.7;color:${C.body};white-space:pre-line">${esc(t)}</p>`;
    const rows = details.length ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:6px 0 20px;background:${C.soft};border:1px solid #dbeafe;border-radius:12px">
        ${details.map(([k, v, ltr]) => `<tr><td style="padding:11px 16px;font-size:14px;color:${C.muted};white-space:nowrap;width:1%">${esc(k)}</td>
            <td style="padding:11px 16px;font-size:16px;font-weight:700;color:${C.text}"${ltr ? ' dir="ltr" align="right"' : ''}>${esc(v)}</td></tr>`).join('')}
        </table>` : '';
    const cta = button ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:4px 0 10px"><tr>
        <td style="border-radius:10px;background:${C.primary}" bgcolor="${C.primary}">
        <a href="${esc(button.url)}" style="display:inline-block;padding:13px 30px;font-size:16px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:10px;font-family:${FONT}">${esc(button.label)}</a></td></tr></table>` : '';
    const noteBox = note ? `<div style="margin-top:18px;padding:12px 16px;border-radius:10px;background:#f8fafc;border:1px solid ${C.border};font-size:13px;color:${C.muted};line-height:1.6">${esc(note)}</div>` : '';
    return `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${esc(title)}</title></head>
<body style="margin:0;padding:0;background:${C.bg};font-family:${FONT}" dir="rtl">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.bg}"><tr><td align="center" style="padding:28px 12px">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px">
    <tr><td style="background:${C.dark};background-image:linear-gradient(160deg,${C.dark},#172554);border-radius:16px 16px 0 0;padding:22px 28px" bgcolor="${C.dark}">
      <table role="presentation" cellpadding="0" cellspacing="0"><tr>
        <td style="width:42px;height:42px;border-radius:10px;background:#ffffff;text-align:center;vertical-align:middle"><img src="https://smt-tel-manager.netlify.app/smt.png" alt="" width="32" style="width:32px;height:auto;border:0;vertical-align:middle"></td>
        <td style="padding-right:12px;font-family:${FONT}"><div style="font-size:19px;font-weight:800;color:#ffffff">מסכת של שבת</div>
          <div style="font-size:13px;color:#93c5fd">מערכת ניהול</div></td>
      </tr></table></td></tr>
    <tr><td style="background:${C.card};border:1px solid ${C.border};border-top:0;border-radius:0 0 16px 16px;padding:28px" dir="rtl">
      <h1 style="margin:0 0 18px;font-size:22px;line-height:1.4;color:${C.text};font-family:${FONT}">${esc(title)}</h1>
      ${paragraphs.filter(Boolean).map(p).join('')}${rows}${cta}${noteBox}
    </td></tr>
    <tr><td style="padding:18px 8px;text-align:center;font-size:12px;color:${C.muted};line-height:1.8">
      מייל זה נשלח אוטומטית ממערכת מסכת של שבת</td></tr>
  </table>
</td></tr></table></body></html>`;
}

// מייל פתיחת חשבון — הטקסטים נערכים בדף הניהול. password רק אם הוזנה ברגע השליחה (סיסמאות לא נשמרות)
export function welcomeMail(cfg, { displayName, password, email, google }, fill) {
    const site = cfg.site_url || 'https://smti.uk/masechet/';
    const vars = { 'שם': displayName || '', 'מייל': email || '' };
    const t = text => fill(text, vars).replace(/ ,/g, ',').replace(/  +/g, ' ');
    const details = [['שם', displayName || '']];
    if (password) details.push(['סיסמה', password, true]);
    details.push(['כתובת האתר', site.replace(/^https?:\/\//, '').replace(/\/$/, ''), true]);
    return {
        to: email,
        subject: t(cfg.welcome_subject),
        title: t(cfg.welcome_title),
        preheader: 'פרטי הכניסה שלכם למערכת מסכת של שבת',
        paragraphs: t(cfg.welcome_body).split(/\n\s*\n/).map(x => x.trim()).filter(Boolean),
        details,
        button: { label: t(cfg.welcome_button) || 'כניסה למערכת', url: site },
        note: [
            google ? `אפשר גם להיכנס בלחיצה על "המשך עם Google" עם החשבון ${email}, בלי סיסמה.` : '',
            password ? t(cfg.welcome_note) : 'את הסיסמה תקבלו בנפרד ממנהל המערכת.'
        ].filter(Boolean).join(' ')
    };
}

function textVersion(m) {
    return [m.title, ...(m.paragraphs || []), ...(m.details || []).map(([k, v]) => `${k}: ${v}`),
        m.button ? `${m.button.label}: ${m.button.url}` : '', m.note || ''].filter(Boolean).join('\n\n');
}

export const preview = m => ({ to: m.to, from: null, subject: m.subject, html: renderMail(m) });

export async function sendMail(cfg, m) {
    if (!mailReady(cfg)) throw new ApiError(409, 'mail_off', 'שליחת מיילים עדיין לא הוגדרה — הזינו מפתח Resend בהגדרות הניהול');
    const to = normalizeEmail(m.to);
    if (!validEmail(to)) throw badRequest('כתובת המייל של הנמען אינה תקינה');
    const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${cfg.resend_api_key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: cfg.mail_from, to: [to], subject: m.subject, html: renderMail(m), text: textVersion(m) })
    });
    if (!res.ok) {
        let reason = '';
        try { reason = (await res.json()).message || ''; } catch (e) { /* ignore */ }
        console.error('[mail]', res.status, reason);
        throw new ApiError(502, 'mail_failed', `שליחת המייל נכשלה${reason ? `: ${reason}` : ''}`);
    }
    return { sent: true, to };
}

// ===== מייל בעיצוב של כרטיס ההודעה (v2/msg-design.js) – טבלאות וסגנון פנימי, כך שייראה זהה בכל תוכנות המייל =====
const D_PALETTE = {
  navy: ['#0b2259', '#163a8f', '#2f5fd0', '#c98a12'], green: ['#053b2a', '#0f6b4c', '#22a074', '#d6b13a'],
  gold: ['#4d3200', '#9a5f05', '#df9f1f', '#ffe08a'], red: ['#430b0b', '#951c1c', '#d24a3f', '#f2b632'],
  purple: ['#26104a', '#4a2a8f', '#7a55d4', '#f2b632'], teal: ['#04343e', '#0d6474', '#1f9db2', '#f2b632'],
  dark: ['#0d1117', '#1f2937', '#475569', '#f2b632'],
};
export function renderDesignedMail({ title, body, design = {}, url, linkText, siteBase }) {
  const c = D_PALETTE[design.color] || D_PALETTE.navy;
  const icon = (k, size) => `<img src="${siteBase}/masechet/mi/${encodeURIComponent(k || 'star')}.png" width="${size}" height="${size}" alt="" style="display:block;width:${size}px;height:${size}px;border:0">`;
  const F = FONT;
  const feats = (design.feats || []).filter((f) => f && (f.t || f.d));
  const featRows = [];
  for (let i = 0; i < feats.length; i += 2) featRows.push(feats.slice(i, i + 2));
  const featCell = (f) => f ? `<td width="50%" valign="top" style="padding:5px">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f7f9fe;border:1px solid #e6ebf6;border-radius:14px"><tr>
        <td width="52" valign="top" style="padding:12px 12px 12px 0">
          <table role="presentation" cellpadding="0" cellspacing="0"><tr><td width="40" height="40" align="center" valign="middle" bgcolor="${c[1]}" style="width:40px;height:40px;border-radius:12px;background:${c[1]};background-image:linear-gradient(135deg,${c[1]},${c[2]})">${icon(f.icon, 22)}</td></tr></table></td>
        <td valign="top" style="padding:12px 10px 12px 12px;font-family:${F}" dir="rtl">
          <div style="font-size:15px;font-weight:700;color:${c[0]}">${esc(f.t)}</div>
          ${f.d ? `<div style="font-size:13px;color:#5b6478;line-height:1.5;margin-top:2px">${esc(f.d)}</div>` : ''}</td>
      </tr></table></td>` : '<td width="50%" style="padding:5px"></td>';
  return `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${esc(title)}</title></head>
<body style="margin:0;padding:0;background:#eef1f7;font-family:${F}" dir="rtl">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(design.sub || String(body || '').replace(/<[^>]+>/g, ' ').slice(0, 140))}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef1f7"><tr><td align="center" style="padding:28px 12px">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:580px;background:#ffffff;border-radius:22px;overflow:hidden;box-shadow:0 18px 50px rgba(3,27,79,.15)">
    ${design.plain ? `<tr><td style="padding:22px 24px 0;font-family:${F}" dir="rtl"><div style="font-size:21px;font-weight:800;color:#17203a">${esc(title)}</div></td></tr>` : `    <tr><td align="center" bgcolor="${c[1]}" style="padding:30px 24px 26px;background:${c[1]};background-image:radial-gradient(circle at 15% 0%,${c[2]} 0%,transparent 55%),radial-gradient(circle at 100% 100%,${c[3]} 0%,transparent 50%),linear-gradient(135deg,${c[0]} 0%,${c[1]} 60%,${c[2]} 100%);text-align:center;font-family:${F}">
      ${design.badge ? `<table role="presentation" cellpadding="0" cellspacing="0" align="center"><tr><td bgcolor="#f2b632" style="padding:4px 14px;border-radius:20px;background:#f2b632;background-image:linear-gradient(90deg,#f7cf5a,#f2a81d);font-size:12px;font-weight:800;color:#2b1f00;font-family:${F}">${esc(design.badge)}</td></tr></table>` : ''}
      <table role="presentation" cellpadding="0" cellspacing="0" align="center" style="margin:14px auto 12px"><tr><td width="68" height="68" align="center" valign="middle" style="width:68px;height:68px;border-radius:20px;background:rgba(255,255,255,.14);border:1px solid rgba(255,255,255,.28)">${icon(design.icon, 34)}</td></tr></table>
      <div style="font-size:24px;line-height:1.3;font-weight:800;color:#ffffff;font-family:${F}">${esc(title)}</div>
      ${design.sub ? `<div style="margin-top:6px;font-size:15px;color:#e3e9f8;font-family:${F}">${esc(design.sub)}</div>` : ''}
    </td></tr>
`}
    <tr><td style="padding:20px 20px 8px;font-family:${F}" dir="rtl">
      ${body ? (design.html ? `<div style="font-size:16px;line-height:1.75;color:#1d2433;margin:0 5px 12px">${body}</div>` : `<div style="font-size:16px;line-height:1.75;color:#1d2433;white-space:pre-line;margin:0 5px 12px">${esc(body)}</div>`) : ''}
      ${featRows.length ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:8px">${featRows.map((r) => `<tr>${featCell(r[0])}${featCell(r[1])}</tr>`).join('')}</table>` : ''}
      ${design.note ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:4px 0 14px"><tr><td style="padding:11px 14px;border-radius:12px;background:#fff8e6;border:1px solid #f3dca0;color:#6b4e00;font-size:14px;line-height:1.55;font-family:${F}">✦&nbsp; ${esc(design.note)}</td></tr></table>` : ''}
      ${url ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:6px 0 8px"><tr><td align="center" bgcolor="#f2b632" style="border-radius:14px;background:#f2b632;background-image:linear-gradient(90deg,#f7cf5a,#f2a81d)">
          <a href="${esc(url)}" style="display:block;padding:14px 20px;font-size:17px;font-weight:800;color:#2b1f00;text-decoration:none;font-family:${F}">${esc(linkText || 'לפרטים')} &larr;</a></td></tr></table>
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 14px"><tr><td style="padding:9px 12px;border:1px dashed #cfd6e6;border-radius:10px;background:#f8fafd;font-family:ui-monospace,Menlo,Consolas,monospace;font-size:13px;color:#33405c;direction:ltr;text-align:left;word-break:break-all"><a href="${esc(url)}" style="color:#33405c;text-decoration:none">${esc(url)}</a></td></tr></table>` : ''}
    </td></tr>
    <tr><td style="padding:14px 20px 20px;border-top:1px solid #eef1f6;text-align:center;font-size:12px;color:#8a94aa;font-family:${F}">מסכת של שבת · ההודעה נשלחה לבקשתכם מתוך האתר</td></tr>
  </table>
</td></tr></table></body></html>`;
}

export async function sendHtmlMail(cfg, { to, subject, html, text }) {
  if (!mailReady(cfg)) throw new ApiError(409, 'mail_off', 'שליחת מיילים עדיין לא הוגדרה');
  const addr = normalizeEmail(to);
  if (!validEmail(addr)) throw badRequest('כתובת המייל אינה תקינה');
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${cfg.resend_api_key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: cfg.mail_from, to: [addr], subject, html, text }),
  });
  if (!res.ok) {
    let reason = '';
    try { reason = (await res.json()).message || ''; } catch (e) { /* */ }
    throw new ApiError(502, 'mail_failed', `שליחת המייל נכשלה${reason ? `: ${reason}` : ''}`);
  }
  return { sent: true, to: addr };
}
