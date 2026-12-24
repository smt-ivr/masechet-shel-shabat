// ============================================================
//  auth.js — כניסה למערכת והרשאות (בסגנון אסיפה, מערכת אחת)
//  POST /auth/login   { password }            — סיסמה בלבד (כמו אסיפה, בלי שם משתמש)
//                     בלי פרטים: כניסה אוטומטית לפי IP מורשה
//  POST /auth/google  { credential }           — כניסה עם Google לפי המייל
//  POST /auth/logout
//  GET  /auth/me                               — המשתמש המחובר
//  GET  /auth/options                          — מזהה Google למסך הכניסה
//  החיבור נשמר בעוגייה מאובטחת (HttpOnly) ל-30 יום – הדפדפן לא שומר טוקנים.
// ============================================================
import { ApiError, unauthorized, forbidden, badRequest, readJson, str, clientIp, israelNow, json } from './http.js';
import { getConfig, fillTemplate } from './settings.js';
import { logAction } from './audit.js';
import { smtPass } from './smt-pass.js';
import { permissionsOf, requirePermission, clientPermissions, METHODS, PERMISSIONS } from './permissions.js';

const SESSION_DAYS = 30;
const MAX_FAILS = 8; // ניסיונות כושלים מאותה כתובת ברבע שעה
const ITERATIONS = 100000;
const COOKIE = 'ms_session';

const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const randomToken = () =>
  b64(crypto.getRandomValues(new Uint8Array(32))).replace(/[+/=]/g, (c) => ({ '+': '-', '/': '_', '=': '' }[c]));

export async function sha256Hex(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function hashPassword(password, salt = b64(crypto.getRandomValues(new Uint8Array(16)))) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(salt), iterations: ITERATIONS },
    key,
    256,
  );
  return { hash: b64(bits), salt };
}

// מלח אחיד למערכת (נוצר פעם אחת ונשמר במסד). כך הסיסמה לבדה מאתרת את המשתמש בשאילתה אחת
async function systemSalt(env) {
  const row = await env.DB.prepare("SELECT value FROM ms_settings WHERE key = 'auth_salt'").first();
  if (row && row.value) return row.value;
  const salt = b64(crypto.getRandomValues(new Uint8Array(16)));
  await env.DB.prepare("INSERT OR IGNORE INTO ms_settings (key, value, updated_at) VALUES ('auth_salt', ?, ?)").bind(salt, israelNow()).run();
  return (await env.DB.prepare("SELECT value FROM ms_settings WHERE key = 'auth_salt'").first()).value;
}

export async function passwordKey(env, password) {
  return (await hashPassword(password, await systemSalt(env))).hash;
}

function sameHash(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

export const normalizeEmail = (e) => String(e || '').trim().toLowerCase();

// method: איך נכנסו בחיבור הזה – password / ip / google
export function publicAccount(a, method = a.s_method || null) {
  return {
    id: a.id,
    method,
    method_name: METHODS[method] || '',
    name: a.display_name,
    email: a.email || null,
    is_admin: permissionsOf(a, method).includes('admin'),
    permissions: clientPermissions(permissionsOf(a, method)),
    detailed_permissions: permissionsOf(a, method),
  };
}

// כניסה מוגבלת: דרך הכניסה הנוכחית נותנת פחות הרשאות מדרך כניסה אחרת שזמינה למשתמש
export async function limitedNotice(env, a, method) {
  if (!method) return null;
  const cfg = await getConfig(env);
  if (!cfg.limited_notice_enabled) return null;
  const mine = new Set(permissionsOf(a, method));
  const available = [];
  if (a.password_hash || a.legacy_sha256) available.push('password');
  if (a.email && cfg.google_enabled && cfg.google_client_id) available.push('google');
  if ((await env.DB.prepare('SELECT 1 FROM ms_user_ips WHERE account_id = ? LIMIT 1').bind(a.id).first())) available.push('ip');
  const better = available.filter((m) => {
    if (m === method) return false;
    const other = permissionsOf(a, m);
    return other.length > mine.size && [...mine].every((p) => other.includes(p));
  });
  if (!better.length) return null;
  const vars = { 'דרך': METHODS[method], 'דרך מלאה': better.map((m) => METHODS[m]).join(' או ') };
  return {
    text: fillTemplate(cfg.limited_notice_text, vars),
    better,
    // ההרשאות שיתקבלו בכניסה בדרך אחרת – כדי לומר "כדי לקבל הרשאה זו התחברו עם..."
    gain: [...new Set(better.flatMap((m) => permissionsOf(a, m)))].filter((p) => !mine.has(p)),
    button: cfg.limited_notice_button_on ? fillTemplate(cfg.limited_notice_button, vars) : '',
    dismiss: cfg.limited_notice_dismiss,           // reload / tab / login / never
    dismissed: cfg.limited_notice_dismiss === 'login' && !!a.s_limited_dismissed,
    sites: cfg.limited_notice_sites,               // both / new / old
  };
}

// איך מציגים באתר כפתורים שאין למשתמש הרשאה אליהם
async function uiSettings(env) {
  const cfg = await getConfig(env);
  return { no_perm_mode: cfg.no_perm_mode, no_perm_text: cfg.no_perm_text, perm_names: PERMISSIONS };
}

export async function publicAccountFull(env, a, method = a.s_method || null) {
  return { ...publicAccount(a, method), limited: await limitedNotice(env, a, method), ui: await uiSettings(env) };
}

// "סגירה עד היציאה מהחשבון" – נשמר בחיבור הנוכחי
export async function dismissLimited(env, ctx) {
  await env.DB.prepare('UPDATE ms_sessions SET limited_dismissed = 1 WHERE token_hash = ?').bind(ctx.sessionHash).run();
  return json({ dismissed: true });
}

async function loginLog(env, request, { success, method, username, accountId }) {
  try {
    await env.DB.prepare(
      'INSERT INTO ms_login_log (created_at, success, method, username, account_id, ip, user_agent) VALUES (?, ?, ?, ?, ?, ?, ?)',
    )
      .bind(israelNow(), success ? 1 : 0, method, username || null, accountId || null, clientIp(request),
        (request.headers.get('user-agent') || '').slice(0, 300))
      .run();
  } catch (e) {
    console.error('login log failed:', e);
  }
}

async function checkRateLimit(env, request) {
  const since = israelNowMinus(15);
  const fails = await env.DB.prepare('SELECT COUNT(*) n FROM ms_login_log WHERE ip = ? AND success = 0 AND created_at > ?')
    .bind(clientIp(request), since)
    .first();
  if (fails.n >= MAX_FAILS) throw new ApiError(429, 'too_many_attempts', 'יותר מדי ניסיונות כניסה שגויים. נסו שוב בעוד רבע שעה');
}

function israelNowMinus(minutes) {
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).format(new Date(Date.now() - minutes * 60000));
}

function sessionCookie(token, maxAge) {
  return `${COOKIE}=${token}; Path=/masechet; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
}

function readCookie(request) {
  const raw = request.headers.get('Cookie') || '';
  for (const part of raw.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === COOKIE) return v.join('=');
  }
  return '';
}

async function openSession(env, request, account, method) {
  const token = randomToken();
  await env.DB.batch([
    env.DB.prepare('INSERT INTO ms_sessions (token_hash, account_id, ip, method, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(
      await sha256Hex(token), account.id, clientIp(request), method,
      new Date(Date.now() + SESSION_DAYS * 86400000).toISOString(), israelNow(),
    ),
    env.DB.prepare('UPDATE ms_accounts SET last_used_at = ? WHERE id = ?').bind(israelNow(), account.id),
    env.DB.prepare('DELETE FROM ms_sessions WHERE expires_at < ?').bind(new Date().toISOString()),
  ]);
  return json({ authorized: true, user: await publicAccountFull(env, account, method) }, 200, {
    'Set-Cookie': sessionCookie(token, SESSION_DAYS * 86400),
  });
}

// איתור משתמש לפי סיסמה. משתמש שהועבר מהמערכת הקודמת (SHA-256) משודרג אוטומטית בכניסה הראשונה
async function findByPassword(env, password) {
  const key = await passwordKey(env, password);
  const a = await env.DB.prepare('SELECT * FROM ms_accounts WHERE password_hash = ? AND active = 1').bind(key).first();
  if (a) return a;
  const legacy = await env.DB.prepare('SELECT * FROM ms_accounts WHERE legacy_sha256 = ? AND active = 1')
    .bind(await sha256Hex(password)).first();
  if (!legacy) return null;
  await env.DB.prepare("UPDATE ms_accounts SET password_hash = ?, password_salt = 'system', legacy_sha256 = NULL WHERE id = ?")
    .bind(key, legacy.id).run();
  return legacy;
}

export async function login(request, env) {
  const body = await readJson(request).catch(() => ({}));
  const password = String(body.password || '');
  const ip = clientIp(request);

  await checkRateLimit(env, request);

  let account = null;
  if (password) {
    account = await findByPassword(env, password);
  } else if (ip) {
    // כתובת IP מורשית – שייכת למשתמש אחד (אצלו ברשימת הכתובות)
    account = await env.DB.prepare(
      'SELECT a.* FROM ms_user_ips i JOIN ms_accounts a ON a.id = i.account_id WHERE i.ip = ? AND a.active = 1',
    ).bind(ip).first();
  }

  // כניסה לפי IP בלי הצלחה היא בדיקה שקטה – לא נרשמת ככישלון
  if (password || account) {
    await loginLog(env, request, {
      success: !!account, method: password ? 'password' : 'ip',
      username: account ? account.display_name : (password ? 'סיסמה שגויה' : ip), accountId: account?.id,
    });
  }
  if (!account) {
    if (!password) return json({ authorized: false, ip });
    throw new ApiError(401, 'bad_credentials', 'הסיסמה שגויה');
  }
  await logAction(env, request, { account: { ...account, s_method: password ? 'password' : 'ip' } }, { kind: 'auth', action: 'כניסה', target: password ? 'סיסמה' : `IP מורשה (${ip})` });
  return openSession(env, request, account, password ? 'password' : 'ip');
}

export async function loginOptions(env) {
  const c = await getConfig(env);
  return json({
    google_client_id: c.google_enabled && c.google_client_id ? c.google_client_id : null,
    student_note: c.login_student_on ? { title: c.login_student_title || '', text: c.login_student_text || '', url: c.login_student_url || '/masechet/personal' } : null,
  });
}

// כניסה עם Google: Google מאמת את החתימה (tokeninfo); בודקים שהאסימון הונפק לאתר שלנו,
// שהמייל מאומת, ושיש משתמש פעיל עם המייל הזה
export async function loginGoogle(request, env) {
  const cfg = await getConfig(env);
  if (!cfg.google_enabled || !cfg.google_client_id) throw new ApiError(403, 'google_off', 'הכניסה עם Google אינה זמינה');
  const body = await readJson(request);
  const credential = str(body.credential, 4096);
  if (!credential) throw badRequest('חסר אסימון Google');
  await checkRateLimit(env, request);

  let g = await smtPass(credential, 'masechet', cfg.google_client_id);
  if (!g) {
    const res = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`);
    g = res.ok ? await res.json() : null;
  }
  if (!g || !g.email || g.aud !== cfg.google_client_id || String(g.email_verified) !== 'true' || Number(g.exp) * 1000 < Date.now()) {
    throw new ApiError(401, 'google_failed', 'האימות מול Google נכשל. נסו שוב');
  }
  const email = normalizeEmail(g.email);
  const account = await env.DB.prepare('SELECT * FROM ms_accounts WHERE email = ? AND active = 1').bind(email).first();
  await loginLog(env, request, { success: !!account, method: 'google', username: email, accountId: account?.id });
  if (!account) throw new ApiError(401, 'no_user', `אין במערכת משתמש פעיל עם המייל ${g.email}. פנו למנהל המערכת`);
  await logAction(env, request, { account: { ...account, s_method: 'google' } }, { kind: 'auth', action: 'כניסה', target: `Google (${email})` });
  return openSession(env, request, account, 'google');
}

export async function logout(request, env) {
  const token = readCookie(request);
  let ctx = null;
  try { ctx = await authenticate(request, env); } catch { /* כבר מנותק */ }
  if (token) await env.DB.prepare('DELETE FROM ms_sessions WHERE token_hash = ?').bind(await sha256Hex(token)).run();
  if (ctx) await logAction(env, request, ctx, { kind: 'auth', action: 'יציאה' });
  return json({ logged_out: true }, 200, { 'Set-Cookie': sessionCookie('', 0) });
}

// הקשר הבקשה: { account } – זורק 401 אם אין חיבור תקף
export async function authenticate(request, env) {
  const token = readCookie(request);
  if (!token) throw unauthorized();
  const row = await env.DB.prepare(
    `SELECT a.*, s.expires_at AS s_expires, s.ip AS s_ip, s.method AS s_method, s.limited_dismissed AS s_limited_dismissed FROM ms_sessions s JOIN ms_accounts a ON a.id = s.account_id
     WHERE s.token_hash = ? AND a.active = 1`,
  ).bind(await sha256Hex(token)).first();
  if (!row || row.s_expires < new Date().toISOString()) throw unauthorized('פג תוקף הכניסה, יש להיכנס מחדש');
  // כניסה לפי IP תקפה רק מאותה כתובת, וכל עוד הכתובת עדיין ברשימה של המשתמש
  if (row.s_method === 'ip') {
    const ip = clientIp(request);
    const ok = ip === row.s_ip && (await env.DB.prepare('SELECT 1 FROM ms_user_ips WHERE account_id = ? AND ip = ?').bind(row.id, ip).first());
    if (!ok) throw unauthorized('הכתובת שלכם השתנתה, יש להיכנס מחדש');
  }
  return { account: row, sessionHash: await sha256Hex(token) };
}

export function requireAdmin(ctx) {
  requirePermission(ctx, 'admin');
}

// בדיקה שקטה (לדפים שמוגשים מהשרת, למשל האתר הישן): מחובר ועם ההרשאה
export async function hasPagePermission(request, env, perm) {
  try { return permissionsOf((await authenticate(request, env)).account).includes(perm); } catch { return false; }
}
