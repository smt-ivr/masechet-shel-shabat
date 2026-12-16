// ============================================================
//  activity.js — תיאור מובן של פעולות שעוברות דרך השרת לימות ולנדרים
//  ("הוספת לקוח: משה כהן", "שינוי סטטוס ל'ישיבה גדולה'", "סגירת מבחן: בראשית", "טעינת ₪50 לישראל ישראלי")
//  והבדיקה אילו הרשאות צריך לשינוי בקובץ הלקוחות (הוספה / עריכה / סטטוס / מחיקה)
// ============================================================
import { getStatuses } from './settings.js';
import { normalizePath } from './yemot-paths.js';

const YEMOT_BASE = 'https://www.call2all.co.il/ym/api/';
const NEDARIM_URL = 'https://www.matara.pro/nedarimplus/Mechubad/Reports/ManageReports.aspx';

const COLS = { 1: 'סיסמה', 2: 'שם פרטי', 3: 'שם משפחה', 4: 'סטטוס', 5: 'טלפון 1', 6: 'טלפון 2' };
const inside = (p, base) => !!p && !!base && (p === base || p.startsWith(base + '/'));
const lastSeg = (p) => String(p || '').split('/').filter(Boolean).pop() || '';
const list = (arr, n = 5) => arr.slice(0, n).join(', ') + (arr.length > n ? ` ועוד ${arr.length - n}` : '');

async function readYemotText(cfg, what) {
  try {
    const r = await fetch(`${YEMOT_BASE}GetTextFile?token=${encodeURIComponent(cfg.yemot_token)}&what=${encodeURIComponent(what)}`);
    const d = await r.json();
    if (d.responseStatus && d.responseStatus !== 'OK') return null;
    return typeof d.contents === 'string' ? d.contents : '';
  } catch { return null; }
}

function parseClients(text) {
  const map = new Map();
  for (const raw of String(text || '').split('\n')) {
    const line = raw.replace(/\r$/, '');
    if (!line.trim()) continue;
    const cols = line.split(',').map((c) => c.trim());
    if (!cols[0]) continue;
    while (cols.length < 7) cols.push('');
    map.set(cols[0], cols);
  }
  return map;
}

const fullName = (cols) => `${cols[2] || ''} ${cols[3] || ''}`.trim() || cols[0];

// השוואה בין קובץ הלקוחות הנוכחי בימות לבין מה שנשמר
export async function clientsFileChange(cfg, what, newText) {
  const oldText = await readYemotText(cfg, what);
  if (oldText === null) return null;
  const before = parseClients(oldText);
  const after = parseClients(newText);
  const statuses = getStatuses(cfg.client_statuses);
  const sName = (c) => (statuses.find((s) => s.code === c) || {}).name || c || 'ללא סטטוס';
  const out = { added: [], removed: [], status: [], edited: [] };
  for (const [z, cols] of after) {
    const old = before.get(z);
    if (!old) { out.added.push({ zeout: z, name: fullName(cols) }); continue; }
    const diff = [];
    for (let i = 1; i < Math.max(cols.length, old.length); i++) if ((cols[i] || '') !== (old[i] || '')) diff.push(i);
    if (!diff.length) continue;
    if (diff.includes(4)) out.status.push({ zeout: z, name: fullName(cols), from: sName(old[4]), to: sName(cols[4]) });
    const other = diff.filter((i) => i !== 4);
    if (other.length) out.edited.push({ zeout: z, name: fullName(cols), fields: other.map((i) => COLS[i] || `עמודה ${i + 1}`) });
  }
  for (const [z, cols] of before) if (!after.has(z)) out.removed.push({ zeout: z, name: fullName(cols) });

  const perms = [];
  if (out.added.length) perms.push('clients_add');
  if (out.edited.length) perms.push('clients_edit');
  if (out.status.length) perms.push('clients_status');
  if (out.removed.length) perms.push('clients_delete');

  const parts = [];
  if (out.added.length === 1) parts.push(`הוספת לקוח: ${out.added[0].name} (${out.added[0].zeout})`);
  else if (out.added.length) parts.push(`הוספת ${out.added.length} לקוחות: ${list(out.added.map((x) => x.name))}`);
  if (out.status.length) {
    const tos = [...new Set(out.status.map((x) => x.to))];
    if (out.status.length === 1) parts.push(`שינוי סטטוס: ${out.status[0].name} – מ"${out.status[0].from}" ל"${out.status[0].to}"`);
    else if (tos.length === 1) parts.push(`שינוי סטטוס ל"${tos[0]}" ל-${out.status.length} לקוחות: ${list(out.status.map((x) => x.name))}`);
    else parts.push(`שינוי סטטוס ל-${out.status.length} לקוחות: ${list(out.status.map((x) => `${x.name} ← ${x.to}`))}`);
  }
  if (out.edited.length === 1) parts.push(`עדכון פרטי לקוח: ${out.edited[0].name} (${out.edited[0].fields.join(', ')})`);
  else if (out.edited.length) parts.push(`עדכון פרטים ל-${out.edited.length} לקוחות: ${list(out.edited.map((x) => x.name))}`);
  if (out.removed.length === 1) parts.push(`מחיקת לקוח: ${out.removed[0].name} (${out.removed[0].zeout})`);
  else if (out.removed.length) parts.push(`מחיקת ${out.removed.length} לקוחות: ${list(out.removed.map((x) => x.name))}`);

  const details = {};
  if (out.added.length) details['נוספו'] = out.added.map((x) => `${x.name} (${x.zeout})`).join(', ');
  if (out.status.length) details['סטטוס'] = out.status.map((x) => `${x.name}: ${x.from} ← ${x.to}`).join(', ');
  if (out.edited.length) details['עודכנו'] = out.edited.map((x) => `${x.name}: ${x.fields.join('/')}`).join(', ');
  if (out.removed.length) details['נמחקו'] = out.removed.map((x) => `${x.name} (${x.zeout})`).join(', ');
  details['לקוחות בקובץ'] = `${before.size} ← ${after.size}`;

  return {
    perms,
    summary: parts.join(' · ') || 'שמירת קובץ הלקוחות (ללא שינוי בפועל)',
    details,
    area: 'clients',
  };
}

// שינוי בשאלות המבחן (examination.ini: שורות 001=3)
async function examAnswersChange(cfg, what, newText) {
  const parse = (t) => Object.fromEntries(String(t || '').split('\n').map((l) => l.trim().match(/^(\d{3})=(\d+)$/)).filter(Boolean).map((m) => [m[1], m[2]]));
  const oldText = await readYemotText(cfg, what);
  const after = parse(newText);
  const n = Object.keys(after).length;
  if (oldText === null) return { summary: `עדכון שאלות המבחן (${n} שאלות)`, area: 'exams' };
  const before = parse(oldText);
  const parts = [];
  const added = Object.keys(after).filter((k) => !(k in before));
  const removed = Object.keys(before).filter((k) => !(k in after));
  const changed = Object.keys(after).filter((k) => k in before && before[k] !== after[k]);
  if (added.length) parts.push(`נוספו ${added.length === 1 ? 'שאלה' : 'שאלות'} ${added.map(Number).join(', ')}`);
  if (changed.length) parts.push(`שונתה התשובה הנכונה ב${changed.length === 1 ? 'שאלה' : 'שאלות'} ${changed.map((k) => `${Number(k)} (מ-${before[k]} ל-${after[k]})`).join(', ')}`);
  if (removed.length) parts.push(`נמחקו ${removed.length === 1 ? 'שאלה' : 'שאלות'} ${removed.map(Number).join(', ')}`);
  return { summary: `עדכון שאלות המבחן: ${parts.join(' · ') || 'ללא שינוי'} (סה"כ ${n} שאלות)`, area: 'exams' };
}

// ימות: הרשאות נדרשות ותיאור הפעולה. paths = הכתובות מההגדרות
export async function describeYemot(cfg, paths, method, params) {
  const what = normalizePath(params.what || params.path || '') || '';
  const target = normalizePath(params.target || '') || '';
  const exam = paths.exam_folder;
  const archive = paths.archive_folder;
  if (method === 'UploadTextFile' && what === paths.clients_file) {
    const ch = await clientsFileChange(cfg, params.what, String(params.contents || ''));
    return ch ? ch : { perms: ['clients_edit'], summary: 'שמירת קובץ הלקוחות', area: 'clients' };
  }
  if (method === 'UploadTextFile' && what === `${exam}/examination.ini`) {
    return { perms: ['exams_questions'], ...(await examAnswersChange(cfg, params.what, String(params.contents || ''))) };
  }
  if (method === 'UploadFile') {
    const q = lastSeg(what).match(/^(\d{3})\.(wav|mp3)$/i);
    if (q && inside(what, exam) && !inside(what, archive)) return { perms: ['exams_questions'], summary: `העלאת הקלטה לשאלה ${Number(q[1])}`, area: 'exams' };
    return { perms: ['exams_questions'], summary: `העלאת קובץ: ${what}`, area: 'exams' };
  }
  if (method === 'UploadTextFile') return { perms: ['exams_questions'], summary: `שמירת קובץ: ${what}`, area: 'exams' };
  if (method === 'UpdateExtension') {
    if (inside(what, archive)) return { perms: ['exams_close'], summary: `סגירת מבחן: ${lastSeg(what)}`, area: 'exams' };
    return { perms: ['exams_close'], summary: `עדכון שלוחה: ${what}`, area: 'exams' };
  }
  if (method === 'FileAction') {
    const action = String(params.action || '').toLowerCase();
    if (inside(target, archive)) return { perms: ['exams_close'], summary: null, area: 'exams' }; // חלק מסגירת המבחן
    const q = lastSeg(what).match(/^(\d{3})\.(wav|mp3)$/i);
    if (action === 'delete' && q) return { perms: ['exams_questions'], summary: `מחיקת הקלטת שאלה ${Number(q[1])}`, area: 'exams' };
    return { perms: ['exams_questions'], summary: `פעולה על קבצים (${action || '?'}): ${what}`, area: 'exams' };
  }
  return { perms: [], summary: null };
}

async function nedarimClientName(cfg, clientId) {
  if (!clientId) return '';
  try {
    const p = new URLSearchParams({ Action: 'GetClientCard', MosadId: cfg.nedarim_mosad_id, ApiPassword: cfg.nedarim_api_password, ClientId: clientId });
    const d = await (await fetch(`${NEDARIM_URL}?${p}`)).json();
    const name = `${d.FirstName || ''} ${d.FamilyName || ''}`.trim();
    return name ? `${name}${d.Zeout ? ` (${d.Zeout})` : ''}` : '';
  } catch { return ''; }
}

const money = (v) => { const n = Number(v); return Number.isFinite(n) ? `₪${n.toLocaleString('he-IL')}` : `₪${v}`; };

// נדרים: הרשאה נדרשת
export function nedarimPermission(action, params) {
  switch (action) {
    case 'SaveClientCard': return params.get('ClientId') ? 'clients_edit' : 'clients_add';
    case 'SetClientMagneticCard': return 'nedarim_cards';
    case 'AddTlush': return 'nedarim_load';
    case 'PrikatTlush': return 'nedarim_unload';
    default: return null;
  }
}

// נדרים: תיאור אחרי ביצוע מוצלח
export async function describeNedarim(cfg, action, p, ok) {
  const get = (k) => p[k] || '';
  const fail = ok ? '' : ' – נכשל';
  switch (action) {
    case 'SaveClientCard': {
      const name = `${get('FirstName')} ${get('FamilyName')}`.trim() || get('Zeout');
      return { summary: `${get('ClientId') ? 'עדכון כרטיס לקוח בנדרים' : 'יצירת לקוח חדש בנדרים'}: ${name}${get('Zeout') ? ` (${get('Zeout')})` : ''}${fail}`, area: 'clients' };
    }
    case 'SetClientMagneticCard': {
      const who = (await nedarimClientName(cfg, get('ClientId'))) || `לקוח ${get('ClientId')}`;
      return { summary: `${String(get('Remove')) === '1' ? 'הסרת' : 'שיוך'} כרטיס מגנטי ${get('MagneticCard')} ל${who}${fail}`, area: 'nedarim' };
    }
    case 'AddTlush': {
      const who = (await nedarimClientName(cfg, get('ClientId'))) || `לקוח ${get('ClientId')}`;
      return { summary: `טעינת ${money(get('Amount'))} ל${who}${get('Comments') ? ` – ${get('Comments')}` : ''}${fail}`, area: 'nedarim' };
    }
    case 'PrikatTlush':
      return { summary: `ביטול טעינה מס' ${get('TlushId')}${fail}`, area: 'nedarim' };
    default: return { summary: null };
  }
}
