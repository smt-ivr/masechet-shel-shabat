// ============================================================
//  settings.js — הגדרות המערכת, שמורות במסד (ms_settings) ולא במשתני סביבה
//  טוקן ימות, פרטי נדרים, Google, ומייל (Resend). נערכות בדף הניהול.
//  ערכים סודיים לא חוזרים לדפדפן – רק האם הם מוגדרים וארבע הספרות האחרונות.
// ============================================================
import { badRequest, israelNow } from './http.js';
import { DEFAULT_PATHS, PATH_FIELDS, validatePaths } from './yemot-paths.js';

// סטטוס הלקוח בקובץ ימות הוא מספר. כאן השם של כל מספר
export const DEFAULT_STATUSES = [
  { code: '1', name: 'תלמוד תורה' },
  { code: '2', name: 'ישיבה קטנה' },
  { code: '3', name: 'ישיבה גדולה' },
  { code: '4', name: 'אברכים ונשואים' },
];

export function validateStatuses(input) {
  let list = input;
  if (typeof list === 'string') { try { list = JSON.parse(list); } catch { throw badRequest('רשימת הסטטוסים אינה תקינה'); } }
  if (!Array.isArray(list)) throw badRequest('רשימת הסטטוסים אינה תקינה');
  const out = [];
  const seen = new Set();
  for (const it of list) {
    const code = String(it?.code ?? '').trim().replace(/,/g, '');
    const name = String(it?.name ?? '').trim().slice(0, 60);
    if (!code && !name) continue;
    if (!/^[\w\u0590-\u05FF-]{1,10}$/.test(code)) throw badRequest(`קוד סטטוס לא תקין: ${code || '(ריק)'}`);
    if (!name) throw badRequest(`חסר שם לסטטוס ${code}`);
    if (seen.has(code)) throw badRequest(`הקוד ${code} מופיע פעמיים`);
    seen.add(code);
    out.push({ code, name });
  }
  if (!out.length) throw badRequest('צריך לפחות סטטוס אחד');
  return out.slice(0, 30);
}

export function getStatuses(raw) {
  try { return validateStatuses(raw); } catch { return DEFAULT_STATUSES; }
}

export const DEFAULT_WELCOME = {
  welcome_subject: 'פרטי כניסה למערכת מסכת של שבת',
  welcome_title: 'נפתח לכם חשבון במערכת מסכת של שבת',
  welcome_body: 'שלום {שם},\n\nנפתח עבורכם חשבון במערכת הניהול של מסכת של שבת. הכניסה היא בסיסמה בלבד.\n\nאלה פרטי הכניסה שלכם:',
  welcome_button: 'כניסה למערכת',
  welcome_note: 'מומלץ לשמור את המייל הזה במקום בטוח ולא להעביר את הסיסמה לאחרים.',
};

// מפתח → [אורך מרבי, סודי?]
const FIELDS = {
  yemot_token: [300, true],
  nedarim_mosad_id: [20, false],
  nedarim_api_password: [200, true],
  google_enabled: [1, false],
  google_client_id: [200, false],
  resend_api_key: [200, true],
  mail_from: [200, false],
  site_url: [300, false],
  welcome_subject: [200, false],
  welcome_title: [200, false],
  welcome_body: [4000, false],
  welcome_button: [60, false],
  welcome_note: [1000, false],
  announcement_enabled: [1, false],
  announcement_text: [300, false],
  limited_notice_enabled: [1, false],
  limited_notice_text: [400, false],
  limited_notice_button_on: [1, false],
  limited_notice_button: [80, false],
  limited_notice_dismiss: [10, false],
  limited_notice_sites: [10, false],
  no_perm_mode: [10, false],
  no_perm_text: [300, false],
  student_enabled: [1, false],
  student_closed_text: [300, false],
  student_login: [10, false],
  student_notice: [600, false],
  login_student_on: [1, false],
  login_student_title: [80, false],
  login_student_text: [160, false],
  login_student_url: [300, false],
  student_show_answers: [1, false],
  student_show_card: [1, false],
  student_pass_score: [3, false],
  yemot_paths: [20000, false],
  client_statuses: [2000, false],
  webhook_config: [8000, false],
};

const DEFAULTS = {
  google_enabled: '0',
  mail_from: 'מסכת של שבת <masechet@smti.uk>',
  site_url: 'https://smti.uk/masechet/',
  announcement_enabled: '1',
  limited_notice_enabled: '1',
  limited_notice_text: 'ההתחברות בוצעה עם {דרך} ולכן האפשרויות מוגבלות. כדי לקבל את כל ההרשאות יש להתחבר עם {דרך מלאה}',
  limited_notice_button_on: '1',
  limited_notice_button: 'התחברות עם {דרך מלאה}',
  limited_notice_dismiss: 'tab',
  limited_notice_sites: 'both',
  no_perm_mode: 'disable',
  no_perm_text: 'אין לכם הרשאה ל{פעולה}',
  student_enabled: '1',
  student_closed_text: 'האזור האישי סגור כרגע. נסו שוב מאוחר יותר',
  student_login: 'phone4',
  student_notice: '',
  login_student_on: '1',
  login_student_title: 'אתר זה מיועד למנהלים בלבד.',
  login_student_text: 'נבחנים? לחצו כאן לכניסה לאזור האישי',
  login_student_url: '/masechet/personal',
  student_show_answers: '1',
  student_show_card: '1',
  student_pass_score: '80',
  yemot_paths: JSON.stringify(DEFAULT_PATHS),
  client_statuses: JSON.stringify(DEFAULT_STATUSES),
  announcement_text: 'הפיתוח של האתר החדש הושלם! אין צורך להשתמש יותר באתר הישן',
  ...DEFAULT_WELCOME,
};

let cache = null;

export function clearSettingsCache() {
  cache = null;
}

export async function getConfig(env) {
  if (cache && cache.at > Date.now() - 30000) return cache.values;
  const { results } = await env.DB.prepare('SELECT key, value FROM ms_settings').all();
  const saved = Object.fromEntries(results.map((r) => [r.key, r.value]));
  const values = {};
  for (const k of Object.keys(FIELDS)) {
    const v = saved[k];
    values[k] = v !== undefined && v !== null && v !== '' ? v : DEFAULTS[k] ?? '';
  }
  values.google_enabled = values.google_enabled === '1';
  values.announcement_enabled = values.announcement_enabled === '1';
  values.limited_notice_enabled = values.limited_notice_enabled === '1';
  values.limited_notice_button_on = values.limited_notice_button_on === '1';
  if (!['reload', 'tab', 'login', 'never'].includes(values.limited_notice_dismiss)) values.limited_notice_dismiss = 'tab';
  if (!['both', 'new', 'old'].includes(values.limited_notice_sites)) values.limited_notice_sites = 'both';
  if (!['disable', 'hide'].includes(values.no_perm_mode)) values.no_perm_mode = 'disable';
  values.student_enabled = values.student_enabled === '1';
  values.student_show_answers = values.student_show_answers === '1';
  values.student_show_card = values.student_show_card === '1';
  values.login_student_on = values.login_student_on === '1';
  if (!['phone4', 'password', 'either'].includes(values.student_login)) values.student_login = 'phone4';
  cache = { at: Date.now(), values };
  return values;
}

// לדף הניהול – בלי הערכים הסודיים עצמם
export async function publicSettings(env) {
  const c = await getConfig(env);
  const out = { defaults: DEFAULT_WELCOME, yemot_path_fields: PATH_FIELDS };
  for (const [k, [, secret]] of Object.entries(FIELDS)) {
    if (secret) {
      out[`${k}_set`] = !!c[k];
      out[`${k}_hint`] = c[k] ? `••••${String(c[k]).slice(-4)}` : '';
    } else {
      out[k] = c[k];
    }
  }
  return out;
}

// עדכון: שדה סודי ריק = ללא שינוי; clear: [מפתחות] = מחיקה
const LABELS = {
  yemot_token: 'טוקן ימות', nedarim_mosad_id: 'מספר מוסד בנדרים', nedarim_api_password: 'מפתח נדרים',
  google_enabled: 'כניסה עם Google', google_client_id: 'Google Client ID', resend_api_key: 'מפתח Resend',
  mail_from: 'שולח המייל', site_url: 'כתובת האתר', welcome_subject: 'נושא מייל הפתיחה', welcome_title: 'כותרת מייל הפתיחה',
  welcome_body: 'גוף מייל הפתיחה', welcome_button: 'כפתור מייל הפתיחה', welcome_note: 'הערת מייל הפתיחה',
  announcement_enabled: 'הצגת ההודעה', announcement_text: 'טקסט ההודעה', yemot_paths: 'כתובות במערכת ימות', client_statuses: 'סטטוסים של לקוחות', webhook_config: 'הגדרות Webhook',
  limited_notice_enabled: 'הודעה על כניסה מוגבלת', limited_notice_text: 'טקסט ההודעה על כניסה מוגבלת',
  limited_notice_button_on: 'כפתור התחברות בהודעה', limited_notice_button: 'טקסט כפתור ההתחברות', limited_notice_dismiss: 'סגירת ההודעה',
  limited_notice_sites: 'באיזה אתר מוצגת ההודעה', no_perm_mode: 'כפתורים ללא הרשאה', no_perm_text: 'הודעה על פעולה ללא הרשאה',
  student_enabled: 'האזור האישי לנבחנים', student_closed_text: 'הודעה כשהאזור האישי סגור', student_login: 'כניסה לאזור האישי',
  student_notice: 'הודעה באזור האישי', login_student_on: 'הודעה לנבחנים במסך הכניסה', login_student_title: 'כותרת ההודעה במסך הכניסה', login_student_text: 'טקסט ההודעה במסך הכניסה', login_student_url: 'קישור ההודעה במסך הכניסה', student_show_answers: 'תשובות נכונות במבחנים קודמים', student_show_card: 'כרטיס נדרים באזור האישי',
  student_pass_score: 'ציון עובר',
};

// מחזיר רק את מה שבאמת השתנה – לתיעוד ביומן הפעולות
export async function updateSettings(env, body) {
  const now = israelNow();
  const stmts = [];
  const changed = [];
  const { results } = await env.DB.prepare('SELECT key, value FROM ms_settings').all();
  const saved = Object.fromEntries(results.map((r) => [r.key, r.value]));
  for (const [k, [max, secret]] of Object.entries(FIELDS)) {
    if (body[k] === undefined) continue;
    let v = k === 'google_enabled' || k === 'announcement_enabled' || k === 'limited_notice_enabled' || k === 'limited_notice_button_on' || ['student_enabled', 'student_show_answers', 'student_show_card', 'login_student_on'].includes(k) ? (body[k] ? '1' : '0') : String(body[k] ?? '').slice(0, max);
    if (k === 'yemot_paths') v = JSON.stringify(validatePaths(body[k]));
    if (k === 'client_statuses') v = JSON.stringify(validateStatuses(body[k]));
    if (k === 'webhook_config') v = JSON.stringify(body[k] && typeof body[k] === 'object' ? body[k] : {});
    if (k !== 'welcome_body' && k !== 'welcome_note') v = v.trim();
    if (secret && !v) continue;
    if (k === 'resend_api_key' && !/^re_[\w-]{10,}$/.test(v)) throw badRequest('מפתח Resend אמור להתחיל ב-re_');
    if (k === 'nedarim_mosad_id' && v && !/^\d+$/.test(v)) throw badRequest('מספר מוסד בנדרים חייב להיות מספר');
    if (k === 'site_url' && v && !/^https:\/\//.test(v)) throw badRequest('כתובת האתר חייבת להתחיל ב-https://');
    if (k === 'login_student_url' && v && !/^(https:\/\/|\/)/.test(v)) throw badRequest('הקישור בהודעה במסך הכניסה חייב להתחיל ב-https:// או ב-/');
    if (k === 'student_pass_score' && !/^\d{1,3}$/.test(v)) throw badRequest('ציון עובר חייב להיות מספר בין 0 ל-100');
    const before = saved[k] !== undefined && saved[k] !== null && saved[k] !== '' ? saved[k] : DEFAULTS[k] ?? '';
    if (v === before) continue;
    stmts.push(
      env.DB.prepare(
        'INSERT INTO ms_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at',
      ).bind(k, v, now),
    );
    changed.push(LABELS[k] || k);
  }
  for (const k of Array.isArray(body.clear) ? body.clear : []) {
    if (FIELDS[k]) {
      stmts.push(env.DB.prepare('DELETE FROM ms_settings WHERE key = ?').bind(k));
      changed.push(`${LABELS[k] || k} (נמחק)`);
    }
  }
  if (stmts.length) await env.DB.batch(stmts);
  cache = null;
  return changed;
}

export function fillTemplate(text, vars) {
  return String(text || '').replace(/\{([^{}]+)\}/g, (m, k) => (vars[k.trim()] !== undefined ? vars[k.trim()] : m));
}
