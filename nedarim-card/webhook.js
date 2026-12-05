// Webhook לרישום מימות המשיח → כרטיס לקוח בנדרים פלוס
// https://smti.uk/masechet/nedarim-card/webhook
//
// מספר המוסד ומפתח ה-API של נדרים נלקחים מהגדרות המערכת במסד (ms_settings).
// כל ההגדרות של ה-Webhook (הפעלה, שמות הפרמטרים, ההודעות שמושמעות, ההערה בכרטיס, קוד אבטחה)
// נערכות בדף הניהול בלשונית "Webhook", וכל קריאה נשמרת בהיסטוריה (ms_webhook_log).

import { ensureSchema } from '../api/schema.js';
import { getConfig, getStatuses, fillTemplate } from '../api/settings.js';
import { badRequest, israelNow } from '../api/http.js';
import { sendMail, mailReady, validEmail } from '../api/mail.js';

const NEDARIM_URL = 'https://www.matara.pro/nedarimplus/Mechubad/Reports/ManageReports.aspx';

export const WEBHOOK_DEFAULTS = {
  enabled: true,
  token: '',                 // ריק = בלי בדיקה. אחרת השלוחה צריכה לשלוח ?token=...
  fields: { first: 'P000', last: 'P001', zeout: 'EnterId', phone1: 'P051', phone2: 'P052', group: 'P050' },
  skip_value: 'Next',        // ערך שמשמעותו "דילוג" (למשל טלפון 2)
  require_zeout: false,
  require_name: false,
  send_group: true,
  comment: 'נוצר באופן אוטומטי דרך מערכת מסכת של שבת, באמצעות S.M.T, בתאריך {תאריך עברי} ({תאריך}) בשעה {שעה}, שלוחה: {שלוחה}, מזהה הרשמה: {מזהה הרשמה}, קטגוריה: {קטגוריה}',
  notify_errors: false,
  messages: {
    ok: 'הרישום בוצע בהצלחה',
    exists: 'הלקוח כבר רשום במערכת',
    error: 'אירעה שגיאה: {שגיאה}',
    missing: 'לא התקבלו פרטי רישום',
    disabled: 'הרישום סגור כעת',
    config: 'שגיאת הגדרות בשרת',
    comm: 'שגיאת תקשורת',
    bad_token: 'אין הרשאה',
  },
};

export const RESULT_NAMES = {
  ok: 'נרשם בהצלחה', exists: 'כבר רשום', error: 'שגיאה מנדרים', missing: 'חסרים פרטים',
  disabled: 'ה-Webhook כבוי', config: 'חסרות הגדרות נדרים', comm: 'תקלת תקשורת', bad_token: 'קוד אבטחה שגוי',
};

const PARAM_RE = /^[A-Za-z0-9_]{1,40}$/;
const s = (v, max) => String(v ?? '').trim().slice(0, max);

// בדיקה וניקוי של ההגדרות מהטופס
export function validateWebhookConfig(input) {
  let c = input;
  if (typeof c === 'string') { try { c = JSON.parse(c); } catch { throw badRequest('הגדרות ה-Webhook אינן תקינות'); } }
  if (!c || typeof c !== 'object') throw badRequest('הגדרות ה-Webhook אינן תקינות');
  const D = WEBHOOK_DEFAULTS;
  const out = {
    enabled: c.enabled !== false,
    token: s(c.token, 80),
    fields: {},
    skip_value: s(c.skip_value ?? D.skip_value, 30),
    require_zeout: !!c.require_zeout,
    require_name: !!c.require_name,
    send_group: c.send_group !== false,
    comment: s(c.comment ?? D.comment, 1000),
    notify_errors: !!c.notify_errors,
    messages: {},
  };
  if (out.token && !/^[\w-]{4,80}$/.test(out.token)) throw badRequest('קוד האבטחה יכול להכיל רק אותיות באנגלית, ספרות, מקף וקו תחתון (לפחות 4)');
  for (const k of Object.keys(D.fields)) {
    const v = s(c.fields?.[k] || D.fields[k], 40);
    if (!PARAM_RE.test(v)) throw badRequest(`שם פרמטר לא תקין: ${v}`);
    out.fields[k] = v;
  }
  for (const k of Object.keys(D.messages)) out.messages[k] = s(c.messages?.[k] || D.messages[k], 200);
  return out;
}

export function webhookConfig(cfg) {
  try { return validateWebhookConfig(cfg.webhook_config || {}); } catch { return validateWebhookConfig({}); }
}

// ניקוי תווים ששוברים את מחרוזת ההשמעה (נקודה, מקף, = , & , גרשיים, פסיק)
const clean = (str) => String(str ?? '').replace(/[.\-=&"',]/g, ' ').replace(/\s+/g, ' ').trim();

const yemot = (text) =>
  new Response(`id_list_message=t-${clean(text)}&`, {
    status: 200,
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });

async function readParams(request) {
  const params = Object.fromEntries(new URL(request.url).searchParams);
  if (request.method === 'POST') {
    const type = request.headers.get('content-type') || '';
    if (type.includes('application/x-www-form-urlencoded') || type.includes('multipart/form-data')) {
      const form = await request.formData();
      for (const [k, v] of form) params[k] = String(v);
    }
  }
  return params;
}

// הפרמטרים לשמירה בהיסטוריה – בלי קוד האבטחה ובלי סיסמאות
function safeParams(p) {
  const out = {};
  for (const [k, v] of Object.entries(p)) {
    if (/^(token|apipassword|password|pass)$/i.test(k)) continue;
    out[k] = String(v).slice(0, 300);
  }
  return out;
}

// מכין את הרישום מתוך הפרמטרים. מחזיר את פרטי הלקוח ואת הבקשה לנדרים (בלי שליחה)
export function buildRegistration(cfg, wh, p) {
  const f = wh.fields;
  const statuses = getStatuses(cfg.client_statuses);
  const skip = wh.skip_value ? wh.skip_value.toLowerCase() : null;
  const val = (k) => {
    const v = s(p[f[k]], 100);
    return skip && v.toLowerCase() === skip ? '' : v;
  };
  const person = {
    first: val('first'), last: val('last'), zeout: val('zeout'),
    phone1: val('phone1'), phone2: val('phone2'), group_code: val('group'),
  };
  person.group_name = (statuses.find((x) => x.code === person.group_code) || {}).name || '';
  const vars = {
    'תאריך עברי': p.HebrewDate || '', 'תאריך': p.Date || '', 'שעה': p.Time || '', 'שלוחה': p.Folder || '',
    'מזהה הרשמה': p.Booking || '', 'קטגוריה': person.group_code, 'שם הקטגוריה': person.group_name,
    'שם': `${person.first} ${person.last}`.trim(), 'תז': person.zeout, 'טלפון': person.phone1, 'טלפון מתקשר': p.ApiPhone || '',
  };
  const comments = fillTemplate(wh.comment, vars);
  const q = {
    Action: 'SaveClientCard', FamilyName: person.last, FirstName: person.first, Zeout: person.zeout, Phone1: person.phone1,
  };
  if (person.phone2) q.Phone2 = person.phone2;
  if (wh.send_group && person.group_name) q.Groupe = person.group_name;
  q.Comments = comments;
  let missing = '';
  if (!person.zeout && !person.first && !person.last) missing = 'לא התקבלו שם ות"ז';
  else if (wh.require_zeout && !person.zeout) missing = 'חסרה ת"ז';
  else if (wh.require_name && (!person.first || !person.last)) missing = 'חסר שם פרטי או שם משפחה';
  return { person, query: q, missing };
}

// שליחה לנדרים. מחזיר { result, nedarim_message }
export async function sendToNedarim(cfg, query, env) {
  const url = (env && env.NEDARIM_TEST_URL) || NEDARIM_URL;
  const q = new URLSearchParams({ ...query, MosadId: cfg.nedarim_mosad_id, ApiPassword: cfg.nedarim_api_password });
  let data;
  try {
    const res = await fetch(`${url}?${q.toString()}`);
    const text = await res.text();
    try { data = JSON.parse(text); } catch { return { result: 'comm', nedarim_message: `תשובה לא צפויה מנדרים (${res.status}): ${text.slice(0, 150)}` }; }
  } catch (e) {
    return { result: 'comm', nedarim_message: String(e && e.message || e).slice(0, 200) };
  }
  if (data.Result === 'OK') return { result: 'ok', nedarim_message: data.Message || 'OK' };
  const msg = String(data.Message || 'תקלה ברישום');
  if (msg.includes('כבר רשום') || msg.includes('כבר קיים')) return { result: 'exists', nedarim_message: msg };
  return { result: 'error', nedarim_message: msg };
}

export function spoken(wh, result, nedMsg) {
  return fillTemplate(wh.messages[result] || wh.messages.error, { 'שגיאה': nedMsg || '' });
}

export async function logWebhook(env, row) {
  try {
    const r = await env.DB.prepare(
      `INSERT INTO ms_webhook_log (created_at, ip, method, zeout, first_name, last_name, phone1, phone2, group_code, group_name,
        result, spoken, nedarim_message, params, sent, duration_ms, retried_from, by_name)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(
      row.created_at, row.ip || '', row.method || '', row.person?.zeout || '', row.person?.first || '', row.person?.last || '',
      row.person?.phone1 || '', row.person?.phone2 || '', row.person?.group_code || '', row.person?.group_name || '',
      row.result, s(row.spoken, 300), s(row.nedarim_message, 500), JSON.stringify(row.params || {}).slice(0, 4000),
      row.sent ? JSON.stringify(row.sent).slice(0, 2000) : null, row.duration_ms || 0, row.retried_from || null, row.by_name || null,
    ).run();
    return r.meta.last_row_id;
  } catch (e) {
    console.error('webhook log failed:', e);
    return 0;
  }
}

const isError = (r) => ['error', 'comm', 'config'].includes(r);

export async function notifyWebhookError(env, cfg, { person, result, nedarim_message, when }) {
  try {
    if (!mailReady(cfg)) return;
    const { results } = await env.DB.prepare("SELECT email FROM ms_accounts WHERE is_admin = 1 AND active = 1 AND email IS NOT NULL AND email != ''").all();
    const to = [...new Set(results.map((a) => a.email.trim().toLowerCase()).filter(validEmail))];
    const admin = (cfg.site_url || 'https://smti.uk/masechet/').replace(/\/?$/, '/') + 'admin';
    const name = `${person.first} ${person.last}`.trim() || '(ללא שם)';
    await Promise.all(to.map((addr) => sendMail(cfg, {
      to: addr,
      subject: `רישום בטלפון נכשל: ${name}`,
      title: 'רישום לנדרים פלוס מהטלפון נכשל',
      preheader: `${RESULT_NAMES[result]}: ${nedarim_message || ''}`,
      paragraphs: ['רישום שהגיע מהשלוחה בטלפון לא נקלט בנדרים פלוס. אפשר לשלוח אותו שוב מדף הניהול, בלשונית Webhook.'],
      details: [['שם', name], ['ת"ז', person.zeout || '-'], ['טלפון', person.phone1 || '-'], ['תוצאה', RESULT_NAMES[result]], ['פירוט', nedarim_message || '-'], ['זמן', when]],
      button: { label: 'לצפייה ולשליחה מחדש', url: admin },
    })));
  } catch (e) {
    console.error('[webhook mail]', e);
  }
}

export async function handleWebhook(request, env, ctx) {
  const started = Date.now();
  const log = { created_at: israelNow(), ip: request.headers.get('cf-connecting-ip') || '', method: request.method, params: {} };
  let wh = WEBHOOK_DEFAULTS;
  let cfg = null;
  const finish = async (result, extra = {}) => {
    Object.assign(log, extra, { result, duration_ms: Date.now() - started });
    log.spoken = spoken(wh, result, log.nedarim_message);
    try { await logWebhook(env, log); } catch { /* ignore */ }
    if (cfg && wh.notify_errors && isError(result)) {
      const job = notifyWebhookError(env, cfg, { person: log.person || {}, result, nedarim_message: log.nedarim_message, when: log.created_at });
      if (ctx && ctx.waitUntil) ctx.waitUntil(job); else await job;
    }
    return yemot(log.spoken);
  };
  try {
    await ensureSchema(env);
    cfg = await getConfig(env);
    wh = webhookConfig(cfg);
    const p = await readParams(request);
    log.params = safeParams(p);
    const reg = buildRegistration(cfg, wh, p);
    log.person = reg.person;

    if (wh.token && p.token !== wh.token) return finish('bad_token');
    if (!wh.enabled) return finish('disabled');
    if (reg.missing) return finish('missing', { nedarim_message: reg.missing });
    if (!cfg.nedarim_mosad_id || !cfg.nedarim_api_password) return finish('config', { nedarim_message: 'מספר מוסד או מפתח נדרים לא הוגדרו' });

    log.sent = reg.query;
    const r = await sendToNedarim(cfg, reg.query, env);
    return finish(r.result, { nedarim_message: r.nedarim_message });
  } catch (err) {
    console.error('Webhook error:', err);
    return finish('comm', { nedarim_message: String(err && err.message || err).slice(0, 200) });
  }
}
