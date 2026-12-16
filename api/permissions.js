// ============================================================
//  permissions.js — הרשאות משתמש (מפורטות)
//  לכל משתמש רשימת הרשאות. "ניהול המערכת" (admin) כולל את כולן.
//  אפשר להגדיר למשתמש הרשאות שונות לכל דרך כניסה (סיסמה / IP / Google):
//  method_permissions = { password: [...], ip: [...], google: [...] } – דרך כניסה שמופיעה שם
//  מקבלת את הרשימה שלה במקום ההרשאות הרגילות ('admin' ברשימה = ניהול המערכת בכניסה הזו).
//  השרת חוסם כל פעולה שאין לה הרשאה – האתר רק מסתיר את הכפתורים.
// ============================================================
import { forbidden } from './http.js';

export const PERMISSION_GROUPS = [
  { key: 'clients', label: 'לקוחות', icon: 'fa-users', items: {
    clients_view: ['צפייה בלקוחות', 'רשימת הלקוחות, הפרטים, הנקודות וההקלטות'],
    clients_add: ['הוספת לקוחות', 'לקוח חדש בקובץ הלקוחות וכרטיס חדש בנדרים'],
    clients_edit: ['עריכת פרטי לקוחות', 'שם, טלפונים, סיסמה ופרטים בנדרים'],
    clients_status: ['שינוי סטטוס', 'תלמוד תורה / ישיבה קטנה / ישיבה גדולה / אברכים'],
    clients_delete: ['מחיקת לקוחות', 'הסרת לקוח מקובץ הלקוחות'],
  } },
  { key: 'nedarim', label: 'נדרים פלוס', icon: 'fa-credit-card', items: {
    nedarim_load: ['טעינת כסף', 'טעינה לכרטיס לקוח'],
    nedarim_unload: ['ביטול טעינה', 'פריקת טעינה שבוצעה'],
    nedarim_cards: ['כרטיסים מגנטיים', 'שיוך כרטיס ללקוח'],
  } },
  { key: 'exams', label: 'מבחנים', icon: 'fa-graduation-cap', items: {
    exams_view: ['צפייה במבחנים', 'תוצאות, מבחנים קודמים ושמיעת שאלות'],
    exams_questions: ['עריכת שאלות', 'הקלטות השאלות והתשובות הנכונות'],
    exams_close: ['סגירת מבחן', 'העברת המבחן לארכיון'],
  } },
  { key: 'lottery', label: 'הגרלות', icon: 'fa-trophy', items: {
    lottery_view: ['צפייה בהגרלות', 'ההגרלות והזוכים'],
    lottery_manage: ['ביצוע ועריכת הגרלות', 'הגרלה, שמירה, עריכה, מחיקה ותבניות'],
    lottery_load: ['טעינת זכיות', 'טעינת הזכיות לזוכים בנדרים'],
  } },
  { key: 'other', label: 'כללי', icon: 'fa-cog', items: {
    old_site: ['אתר ישן', 'כניסה לאתר הישן'],
  } },
];

export const PERMISSIONS = Object.fromEntries([
  ...PERMISSION_GROUPS.flatMap((g) => Object.entries(g.items).map(([k, [label]]) => [k, label])),
  ['admin', 'ניהול המערכת'],
]);

export const METHODS = { password: 'סיסמה', ip: 'כתובת IP', google: 'Google' };

// ההרשאות הישנות (לפני הפירוט) → ההרשאות החדשות
const LEGACY = {
  clients_view: ['clients_view'],
  clients_edit: ['clients_add', 'clients_edit', 'clients_status', 'clients_delete'],
  nedarim_charge: ['nedarim_load', 'nedarim_unload', 'nedarim_cards', 'lottery_load'],
  exams_view: ['exams_view', 'lottery_view'],
  exams_manage: ['exams_questions', 'exams_close', 'lottery_view', 'lottery_manage'],
  old_site: ['old_site'],
};

// ברירת מחדל למשתמש חדש: כל העבודה באתר, בלי ניהול המערכת
export const DEFAULT_PERMISSIONS = Object.keys(PERMISSIONS).filter((p) => p !== 'admin');

const parse = (raw, fallback) => {
  if (Array.isArray(raw)) return raw;
  try { const v = JSON.parse(raw || ''); return v ?? fallback; } catch { return fallback; }
};

export function cleanPermissions(input, allowAdmin = false) {
  return [...new Set((Array.isArray(input) ? input : []).filter((p) => PERMISSIONS[p] && (allowAdmin || p !== 'admin')))];
}

// ההרשאות השמורות של המשתמש (ממיר את הפורמט הישן)
export function storedPermissions(account) {
  const list = parse(account?.permissions, []);
  if ((account?.perm_version || 1) < 2) return cleanPermissions([...new Set(list.flatMap((p) => LEGACY[p] || []))]);
  return cleanPermissions(list);
}

export function methodPermissions(account) {
  const raw = parse(account?.method_permissions, {});
  const out = {};
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    for (const m of Object.keys(METHODS)) if (Array.isArray(raw[m])) out[m] = cleanPermissions(raw[m], true);
  }
  return out;
}

export function cleanMethodPermissions(input) {
  const out = {};
  if (input && typeof input === 'object') {
    for (const m of Object.keys(METHODS)) if (Array.isArray(input[m])) out[m] = cleanPermissions(input[m], true);
  }
  return out;
}

const ALL = () => Object.keys(PERMISSIONS);

// ההרשאות בפועל – לפי דרך הכניסה של החיבור
export function permissionsOf(account, method = account?.s_method || null) {
  if (!account) return [];
  const byMethod = methodPermissions(account);
  if (method && byMethod[method]) return byMethod[method].includes('admin') ? ALL() : byMethod[method];
  if (account.is_admin) return ALL();
  return storedPermissions(account);
}

// לאתר: השמות הכלליים שהאתר מסתיר כפתורים לפיהם (השרת בודק את ההרשאה המפורטת)
export function clientPermissions(list) {
  const s = new Set(list);
  const any = (...k) => k.some((x) => s.has(x));
  const out = [];
  if (s.has('clients_view')) out.push('clients_view');
  if (any('clients_add', 'clients_edit', 'clients_status', 'clients_delete')) out.push('clients_edit');
  if (any('nedarim_load', 'nedarim_unload', 'nedarim_cards', 'lottery_load')) out.push('nedarim_charge');
  if (any('exams_view', 'lottery_view')) out.push('exams_view');
  if (any('exams_questions', 'exams_close', 'lottery_manage')) out.push('exams_manage');
  if (s.has('old_site')) out.push('old_site');
  if (s.has('admin')) out.push('admin');
  return out;
}

export const can = (ctx, perm) => permissionsOf(ctx?.account).includes(perm);

export function requirePermission(ctx, perm) {
  if (!can(ctx, perm)) throw forbidden(`אין לכם הרשאה: ${PERMISSIONS[perm] || perm}${methodNote(ctx)}`);
}

export function requireAnyPermission(ctx, perms) {
  if (!perms.some((p) => can(ctx, p))) throw forbidden(`אין לכם הרשאה: ${perms.map((p) => PERMISSIONS[p]).join(' / ')}${methodNote(ctx)}`);
}

export function requireAll(ctx, perms) {
  const missing = perms.filter((p) => !can(ctx, p));
  if (missing.length) throw forbidden(`אין לכם הרשאה: ${missing.map((p) => PERMISSIONS[p]).join(', ')}${methodNote(ctx)}`);
}

function methodNote(ctx) {
  const m = ctx?.account?.s_method;
  return m && methodPermissions(ctx.account)[m] ? ` (בכניסה עם ${METHODS[m]})` : '';
}
