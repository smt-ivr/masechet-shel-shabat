// ============================================================
//  student.js — האזור האישי לנבחנים: /masechet/personal
//  כניסה: מספר זהות + קוד (4 ספרות אחרונות של הטלפון / הסיסמה מקובץ הלקוחות – לפי ההגדרה)
//  הנתונים נקראים בשרת מימות ומנדרים (הטוקנים במסד, לא בדפדפן):
//    פרטים אישיים וסטטוס – קובץ הלקוחות; נקודות – קובץ הנקודות;
//    המבחן הנוכחי – נקרא בכל כניסה; מבחנים קודמים – נשמרים במסד (ms_exam_*) ומתעדכנים ברקע;
//    זכיות – מההגרלות; כרטיס נדרים – יתרה וטעינות.
//  חיבור נבחן נפרד לגמרי מחיבור הצוות (עוגייה אחרת, טבלה אחרת, בלי הרשאות ניהול).
// ============================================================
import { ApiError, json, errorResponse, notFound, badRequest, unauthorized, readJson, clientIp, israelNow } from './http.js';
import { ensureSchema } from './schema.js';
import { getConfig, getStatuses } from './settings.js';
import { getPaths, normalizePath } from './yemot-paths.js';
import { sha256Hex, requireAdmin } from './auth.js';
import { requirePermission } from './permissions.js';
import { studentRequests } from './student-requests.js';
import { logAction } from './audit.js';

const YEMOT_BASE = 'https://www.call2all.co.il/ym/api/';
const NEDARIM_URL = 'https://www.matara.pro/nedarimplus/Mechubad/Reports/ManageReports.aspx';
const COOKIE = 'ms_student';
const SESSION_DAYS = 30;
const MAX_IP_FAILS = 12;   // ניסיונות כושלים מאותה כתובת ברבע שעה
const MAX_ID_FAILS = 5;    // ניסיונות כושלים לאותו מספר זהות ברבע שעה
const LIST_EVERY_MIN = 10; // בדיקת מבחנים קודמים חדשים בימות – לכל היותר פעם ב-10 דקות
const SYNC_BATCH = 10;     // כמה מבחנים קודמים נקלטים בבקשה אחת (כל מבחן = 2 פניות לימות)

// ===== עזרים =====
export const yemotBase = (env) => (env && env.YEMOT_TEST_URL) || YEMOT_BASE;
const nedarimBase = (env) => (env && env.NEDARIM_TEST_URL) || NEDARIM_URL;
const digits = (v) => String(v ?? '').replace(/\D/g, '');
export const normId = (v) => { const d = digits(v); return d ? d.padStart(9, '0') : ''; };

function minutesAgo(min) {
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).format(new Date(Date.now() - min * 60000));
}

export async function yemot(env, cfg, method, params) {
  if (!cfg.yemot_token) throw new ApiError(503, 'not_configured', 'המערכת עדיין לא מחוברת. נסו שוב מאוחר יותר');
  const q = new URLSearchParams({ token: cfg.yemot_token, ...params });
  const r = await fetch(`${yemotBase(env)}${method}?${q.toString()}`);
  const text = await r.text();
  try { return JSON.parse(text); } catch { throw new ApiError(502, 'upstream', 'שגיאה בקריאת הנתונים, נסו שוב בעוד רגע'); }
}

// מטמון קצר בזיכרון (לכל מופע של השרת) – כדי שכמה נבחנים שנכנסים יחד לא יקראו את אותו קובץ שוב ושוב
export const memo = new Map();
async function cached(key, ttlMs, fn) {
  const hit = memo.get(key);
  if (hit && hit.until > Date.now()) return hit.value;
  const value = await fn();
  memo.set(key, { value, until: Date.now() + ttlMs });
  return value;
}

// קובץ הלקוחות: ת"ז, סיסמה, שם פרטי, שם משפחה, סטטוס, טלפון, טלפון 2
export async function readClients(env, cfg, paths) {
  return cached('clients', 60000, async () => {
    const d = await yemot(env, cfg, 'GetTextFile', { what: `ivr2:${paths.clients_file}` });
    if (d.responseStatus && d.responseStatus !== 'OK') throw new ApiError(502, 'upstream', 'לא ניתן לקרוא כרגע את רשימת הנבחנים. נסו שוב מאוחר יותר');
    const map = new Map();
    const lines = String(d.contents || '').split('\n');
    for (let i = 1; i < lines.length; i++) {
      const cols = lines[i].replace(/\r$/, '').split(',').map((c) => c.trim());
      const id = normId(cols[0]);
      if (!id) continue;
      map.set(id, {
        zeout: cols[0], password: cols[1] || '', first: cols[2] || '', last: cols[3] || '',
        status: cols[4] || '', phone1: cols[5] || '', phone2: cols[6] || '',
      });
    }
    return map;
  });
}

async function readPoints(env, cfg, paths) {
  return cached('points', 60000, async () => {
    const map = new Map();
    try {
      const d = await yemot(env, cfg, 'GetTextFile', { what: `ivr2:${paths.points_file}` });
      for (const line of String(d.contents || '').split('\n')) {
        const m = line.trim().match(/list_all_information-(.+)-points_total=(\d+)/);
        if (m) map.set(normId(m[1]), Number(m[2]));
      }
    } catch { /* בלי נקודות */ }
    return map;
  });
}

async function readYmgr(env, cfg, folder) {
  const d = await yemot(env, cfg, 'RenderYMGRFile', { wath: `ivr2:${folder}/ExaminationLogOK.ymgr`, convertType: 'json', notLoadLang: '1' });
  if (d.responseStatus === 'OK') return Array.isArray(d.data) ? d.data : [];
  if (d.responseStatus === 'Exception' && /retrieving file path/i.test(d.message || '')) return [];
  throw new ApiError(502, 'upstream', 'שגיאה בקריאת תוצאות המבחן');
}

async function readCorrect(env, cfg, folder) {
  try {
    const d = await yemot(env, cfg, 'GetTextFile', { what: `ivr2:${folder}/examination.ini` });
    if (d.responseStatus && d.responseStatus !== 'OK') return {};
    const out = {};
    for (const line of String(d.contents || '').split('\n')) {
      const m = line.trim().match(/^(\d{3})=(\d+)$/);
      if (m) out[Number(m[1])] = m[2];
    }
    return out;
  } catch { return {}; }
}

// שורה מיומן המבחן → תוצאה מקוצרת
function rowResult(r) {
  const answers = [];
  for (let i = 1; i <= 30; i++) {
    const a = r[`Q${i}Answer`], s = r[`Q${i}Score`];
    if ((a === undefined || a === '') && (s === undefined || s === '')) continue;
    answers.push([i, String(a ?? ''), Number(s) || 0]);
  }
  return {
    zeout: normId(r.EnterId), date: String(r.Date || ''), time: String(r.Time || ''),
    score: Number.parseInt(r.QuestionScoreTotal, 10) || 0, points: String(r.PointsAdd ?? ''), answers,
  };
}

// "55 מבחן שבת פרשת מיקץ" → { number: 55, title: 'מבחן שבת פרשת מיקץ' }
function examTitle(name) {
  const m = String(name || '').trim().match(/^(\d+)\s*[-.]?\s*(.*)$/);
  return m ? { number: Number(m[1]), title: m[2] || name } : { number: null, title: String(name || '') };
}

async function getMeta(env, key) {
  const r = await env.DB.prepare('SELECT value FROM ms_settings WHERE key = ?').bind(key).first();
  return r ? r.value : null;
}
async function setMeta(env, key, value) {
  await env.DB.prepare('INSERT INTO ms_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at')
    .bind(key, String(value), israelNow()).run();
}

// ===== מבחנים קודמים: נקלטים למסד (מבחן שנסגר כבר לא משתנה) =====
export async function syncArchive(env, { limit = SYNC_BATCH, force = false } = {}) {
  const cfg = await getConfig(env);
  const paths = getPaths(cfg.yemot_paths);
  const listed = await yemot(env, cfg, 'GetIVR2Dir', { path: paths.archive_folder });
  if (listed.responseStatus !== 'OK') {
    if (/does not exist/i.test(listed.message || '')) return { listed: 0, synced: 0, pending: 0 };
    throw new ApiError(502, 'upstream', 'לא ניתן לקרוא את רשימת המבחנים הקודמים');
  }
  await setMeta(env, 'student_archive_listed_at', israelNow());
  const dirs = (listed.dirs || []).map((d) => ({ path: normalizePath(d.path || `${paths.archive_folder}/${d.name}`), name: String(d.name || '') }))
    .filter((d) => d.path);
  const { results: known } = await env.DB.prepare('SELECT path, ok, synced_at FROM ms_exam_archive').all();
  const knownMap = new Map(known.map((k) => [k.path, k]));
  const listedSet = new Set(dirs.map((d) => d.path));

  // תיקייה שנמחקה או שינתה שם בימות – יוצאת גם מכאן
  const gone = known.filter((k) => !listedSet.has(k.path)).map((k) => k.path);
  for (const p of gone) {
    await env.DB.batch([
      env.DB.prepare('DELETE FROM ms_exam_results WHERE exam_path = ?').bind(p),
      env.DB.prepare('DELETE FROM ms_exam_archive WHERE path = ?').bind(p),
    ]);
  }

  const retryBefore = minutesAgo(60);
  const todo = dirs.filter((d) => {
    const k = knownMap.get(d.path);
    return force || !k || (!k.ok && k.synced_at < retryBefore);
  }).sort((a, b) => (examTitle(b.name).number || 0) - (examTitle(a.name).number || 0));

  let synced = 0;
  for (const d of todo.slice(0, limit)) {
    const t = examTitle(d.name);
    try {
      const [rows, correct] = await Promise.all([readYmgr(env, cfg, d.path), readCorrect(env, cfg, d.path)]);
      const results = rows.map(rowResult).filter((r) => r.zeout);
      const stmts = [env.DB.prepare('DELETE FROM ms_exam_results WHERE exam_path = ?').bind(d.path)];
      for (const r of results) {
        stmts.push(env.DB.prepare('INSERT INTO ms_exam_results (exam_path, zeout, date, time, score, points, answers) VALUES (?, ?, ?, ?, ?, ?, ?)')
          .bind(d.path, r.zeout, r.date, r.time, r.score, r.points, JSON.stringify(r.answers)));
      }
      const scores = results.map((r) => r.score);
      stmts.push(env.DB.prepare(
        `INSERT INTO ms_exam_archive (path, name, number, title, questions, correct, participants, avg_score, synced_at, ok)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
         ON CONFLICT(path) DO UPDATE SET name = excluded.name, number = excluded.number, title = excluded.title, questions = excluded.questions,
           correct = excluded.correct, participants = excluded.participants, avg_score = excluded.avg_score, synced_at = excluded.synced_at, ok = 1`,
      ).bind(d.path, d.name, t.number, t.title, Object.keys(correct).length || Math.max(0, ...results.map((r) => r.answers.length)),
        JSON.stringify(correct), new Set(results.map((r) => r.zeout)).size,
        scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : null, israelNow()));
      for (let i = 0; i < stmts.length; i += 80) await env.DB.batch(stmts.slice(i, i + 80));
      synced++;
    } catch (e) {
      console.error('archive sync failed', d.path, e);
      await env.DB.prepare(
        `INSERT INTO ms_exam_archive (path, name, number, title, synced_at, ok) VALUES (?, ?, ?, ?, ?, 0)
         ON CONFLICT(path) DO UPDATE SET synced_at = excluded.synced_at, ok = 0`,
      ).bind(d.path, d.name, t.number, t.title, israelNow()).run();
    }
  }
  return { listed: dirs.length, synced, pending: Math.max(0, todo.length - synced), removed: gone.length };
}

async function maybeSync(env, wctx) {
  const last = await getMeta(env, 'student_archive_listed_at');
  if (last && last > minutesAgo(LIST_EVERY_MIN)) return;
  const job = syncArchive(env).catch((e) => console.error('background archive sync', e));
  if (wctx && wctx.waitUntil) wctx.waitUntil(job); else await job;
}

// ===== חיבור =====
function cookieHeader(token, maxAge) {
  return `${COOKIE}=${token}; Path=/masechet; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
}
function readCookie(request) {
  for (const part of (request.headers.get('Cookie') || '').split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === COOKIE) return v.join('=');
  }
  return '';
}
function randomToken() {
  const b = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function session(request, env) {
  const token = readCookie(request);
  if (!token) throw unauthorized('נדרשת כניסה');
  const hash = await sha256Hex(token);
  const s = await env.DB.prepare('SELECT * FROM ms_student_sessions WHERE token_hash = ?').bind(hash).first();
  if (!s || s.expires_at < new Date().toISOString()) throw unauthorized('פג תוקף הכניסה, יש להיכנס מחדש');
  if (!s.staff_account_id && await isBlocked(env, s.zeout)) {
    await env.DB.prepare('DELETE FROM ms_student_sessions WHERE zeout = ? AND staff_account_id IS NULL').bind(s.zeout).run();
    throw unauthorized(BLOCK_TEXT);
  }
  return { ...s, hash };
}

async function logLogin(env, request, zeout, success, reason) {
  try {
    await env.DB.prepare('INSERT INTO ms_student_logins (created_at, zeout, success, reason, ip, user_agent) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(israelNow(), zeout || null, success ? 1 : 0, reason || null, clientIp(request), (request.headers.get('user-agent') || '').slice(0, 300)).run();
  } catch (e) { console.error('student login log', e); }
}

async function checkLimits(env, request, zeout) {
  const since = minutesAgo(15);
  const ip = await env.DB.prepare('SELECT COUNT(*) n FROM ms_student_logins WHERE ip = ? AND success = 0 AND created_at > ?').bind(clientIp(request), since).first();
  if (ip.n >= MAX_IP_FAILS) throw new ApiError(429, 'too_many_attempts', 'יותר מדי ניסיונות שגויים. נסו שוב בעוד רבע שעה');
  if (zeout) {
    const id = await env.DB.prepare("SELECT COUNT(*) n FROM ms_student_logins WHERE zeout = ? AND success = 0 AND reason = 'code' AND created_at > ?").bind(zeout, since).first();
    if (id.n >= MAX_ID_FAILS) throw new ApiError(429, 'too_many_attempts', 'יותר מדי ניסיונות שגויים למספר הזהות הזה. נסו שוב בעוד רבע שעה');
  }
}

const LOGIN_HINT = {
  phone4: 'הקישו את 4 הספרות האחרונות של מספר הטלפון הרשום',
  password: 'הקישו את הסיסמה האישית שלכם במערכת הטלפונית',
  either: 'הקישו את 4 הספרות האחרונות של הטלפון, או את הסיסמה האישית',
};

function codeMatches(mode, client, code) {
  const c = digits(code);
  if (!c) return false;
  const phoneOk = c.length === 4 && [client.phone1, client.phone2].some((p) => digits(p).length >= 4 && digits(p).slice(-4) === c);
  const passOk = !!client.password && digits(client.password) === c;
  if (mode === 'password') return passOk;
  if (mode === 'either') return phoneOk || passOk;
  return phoneOk;
}

const BLOCK_TEXT = 'הגישה שלכם לאזור האישי נחסמה. לפרטים פנו להנהלת המבחנים';
async function isBlocked(env, zeout) {
  if (!zeout) return false;
  return !!(await env.DB.prepare('SELECT 1 FROM ms_student_blocks WHERE zeout = ?').bind(zeout).first());
}

export async function enabledConfig(env) {
  const cfg = await getConfig(env);
  if (!cfg.student_enabled) throw new ApiError(503, 'disabled', cfg.student_closed_text || 'האזור האישי סגור כרגע');
  return cfg;
}

async function checkId(request, env) {
  const cfg = await enabledConfig(env);
  const b = await readJson(request).catch(() => ({}));
  const id = normId(b.id);
  if (id.length !== 9 || id === '000000000') throw badRequest('יש להקליד מספר זהות תקין');
  await checkLimits(env, request, null);
  const clients = await readClients(env, cfg, getPaths(cfg.yemot_paths));
  const c = clients.get(id);
  if (!c) {
    await logLogin(env, request, id, false, 'unknown_id');
    throw notFound('מספר הזהות לא נמצא ברשימת הנבחנים');
  }
  if (await isBlocked(env, id)) { await logLogin(env, request, id, false, 'blocked'); throw new ApiError(403, 'blocked', BLOCK_TEXT); }
  return json({ exists: true, first_name: c.first || '', mode: cfg.student_login, hint: LOGIN_HINT[cfg.student_login] || LOGIN_HINT.phone4 });
}

async function login(request, env) {
  const cfg = await enabledConfig(env);
  const b = await readJson(request).catch(() => ({}));
  const id = normId(b.id);
  if (id.length !== 9) throw badRequest('יש להקליד מספר זהות תקין');
  await checkLimits(env, request, id);
  const c = (await readClients(env, cfg, getPaths(cfg.yemot_paths))).get(id);
  if (!c) { await logLogin(env, request, id, false, 'unknown_id'); throw notFound('מספר הזהות לא נמצא ברשימת הנבחנים'); }
  if (await isBlocked(env, id)) { await logLogin(env, request, id, false, 'blocked'); throw new ApiError(403, 'blocked', BLOCK_TEXT); }
  if (!codeMatches(cfg.student_login, c, b.code)) {
    await logLogin(env, request, id, false, 'code');
    throw new ApiError(401, 'wrong_code', cfg.student_login === 'password' ? 'הסיסמה שגויה' : 'הקוד שגוי');
  }
  const token = randomToken();
  await env.DB.batch([
    env.DB.prepare('INSERT INTO ms_student_sessions (token_hash, zeout, ip, user_agent, created_at, expires_at, last_seen) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind(await sha256Hex(token), id, clientIp(request), (request.headers.get('user-agent') || '').slice(0, 300), israelNow(),
        new Date(Date.now() + SESSION_DAYS * 86400000).toISOString(), israelNow()),
    env.DB.prepare('DELETE FROM ms_student_sessions WHERE expires_at < ?').bind(new Date().toISOString()),
  ]);
  await logLogin(env, request, id, true, null);
  return json({ ok: true }, 200, { 'Set-Cookie': cookieHeader(token, SESSION_DAYS * 86400) });
}

async function logout(request, env) {
  const token = readCookie(request);
  if (token) await env.DB.prepare('DELETE FROM ms_student_sessions WHERE token_hash = ?').bind(await sha256Hex(token)).run();
  return json({ ok: true }, 200, { 'Set-Cookie': cookieHeader('', 0) });
}

// ===== איש צוות נכנס לאזור האישי של נבחן (מכרטיס הלקוח באתר) =====
// חיבור קצר (שעתיים), מסומן כצפייה של איש צוות, ונרשם ביומן הפעולות. לא נרשם ככניסה של הנבחן
const STAFF_HOURS = 2;
export async function staffOpenStudent(request, env, ctx) {
  requirePermission(ctx, 'clients_view');
  const isGet = request.method === 'GET';
  // קישור ישיר (נפתח בלשונית חדשה בלי מסך ביניים) – רק מתוך האתר עצמו
  if (isGet && !['same-origin', 'none', null].includes(request.headers.get('sec-fetch-site'))) throw badRequest('קישור לא תקין');
  const b = isGet ? { zeout: new URL(request.url).searchParams.get('zeout') } : await readJson(request).catch(() => ({}));
  const id = normId(b.zeout);
  if (id.length !== 9) throw badRequest('מספר זהות לא תקין');
  const cfg = await getConfig(env);
  const c = (await readClients(env, cfg, getPaths(cfg.yemot_paths))).get(id);
  if (!c) throw notFound('מספר הזהות לא נמצא בקובץ הלקוחות');
  const token = randomToken();
  const staffName = ctx.account.display_name || '';
  await env.DB.batch([
    env.DB.prepare('INSERT INTO ms_student_sessions (token_hash, zeout, ip, user_agent, created_at, expires_at, last_seen, staff_account_id, staff_name) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(await sha256Hex(token), id, clientIp(request), (request.headers.get('user-agent') || '').slice(0, 300), israelNow(),
        new Date(Date.now() + STAFF_HOURS * 3600000).toISOString(), israelNow(), ctx.account.id, staffName),
    env.DB.prepare('DELETE FROM ms_student_sessions WHERE expires_at < ?').bind(new Date().toISOString()),
  ]);
  const name = `${c.first} ${c.last}`.trim() || id;
  await logAction(env, request, ctx, {
    kind: 'admin', action: 'כניסה לאזור האישי של נבחן', target: `${name} (${c.zeout})`,
    summary: `כניסה לאזור האישי של ${name} (${c.zeout})`, area: 'clients', category: 'activity',
  });
  if (isGet) return new Response(null, { status: 302, headers: { Location: '/masechet/personal', 'Set-Cookie': cookieHeader(token, STAFF_HOURS * 3600), 'Cache-Control': 'no-store' } });
  return json({ url: '/masechet/personal' }, 200, { 'Set-Cookie': cookieHeader(token, STAFF_HOURS * 3600) });
}

// ===== הנתונים של הנבחן =====
function statusName(cfg, v) {
  const s = getStatuses(cfg.client_statuses).find((x) => x.code === v || x.name === v);
  return s ? s.name : (v || '');
}

async function me(request, env, wctx) {
  const s = await session(request, env);
  const cfg = await enabledConfig(env);
  const paths = getPaths(cfg.yemot_paths);
  const id = s.zeout;
  await env.DB.prepare('UPDATE ms_student_sessions SET last_seen = ? WHERE token_hash = ?').bind(israelNow(), s.hash).run();

  const [clients, points, currentRows] = await Promise.all([
    readClients(env, cfg, paths),
    readPoints(env, cfg, paths),
    cached('current_exam', 45000, () => readYmgr(env, cfg, paths.exam_folder)).catch(() => null),
  ]);
  const c = clients.get(id);
  if (!c) throw unauthorized('מספר הזהות כבר לא מופיע ברשימת הנבחנים');

  const exams = [];
  // המבחן הנוכחי (עדיין פתוח) – בלי התשובות הנכונות
  if (currentRows) {
    const mine = currentRows.map(rowResult).filter((r) => r.zeout === id);
    const all = currentRows.map((r) => Number.parseInt(r.QuestionScoreTotal, 10) || 0);
    for (const r of mine) {
      exams.push({
        key: 'current', current: true, number: null, title: 'המבחן הנוכחי', date: r.date, time: r.time, score: r.score, points: r.points,
        avg: all.length ? Math.round(all.reduce((a, b) => a + b, 0) / all.length) : null, participants: new Set(currentRows.map((x) => normId(x.EnterId))).size,
        questions: r.answers.map(([n, a, sc]) => ({ n, answer: a, ok: sc > 0, score: sc })),
      });
    }
  }
  // מבחנים קודמים מהמסד
  const { results: past } = await env.DB.prepare(
    `SELECT r.*, a.name, a.number, a.title, a.correct, a.participants, a.avg_score FROM ms_exam_results r
     JOIN ms_exam_archive a ON a.path = r.exam_path WHERE r.zeout = ? ORDER BY a.number DESC, r.id DESC`,
  ).bind(id).all();
  for (const r of past) {
    let correct = {}; let ans = [];
    try { correct = JSON.parse(r.correct || '{}'); } catch { /* */ }
    try { ans = JSON.parse(r.answers || '[]'); } catch { /* */ }
    exams.push({
      key: r.exam_path, current: false, number: r.number, title: r.title || r.name, date: r.date, time: r.time, score: r.score, points: r.points,
      avg: r.avg_score, participants: r.participants,
      questions: ans.map(([n, a, sc]) => ({ n, answer: a, ok: sc > 0, score: sc, correct: cfg.student_show_answers ? (correct[n] ?? null) : null })),
    });
  }

  const { results: winsRows } = await env.DB.prepare(
    `SELECT w.position, w.score, w.prize_amount AS w_amount, w.load_status, w.loaded_at, l.title, l.exam_name, l.prize_amount, l.created_at
     FROM ms_lottery_winners w JOIN ms_lotteries l ON l.id = w.lottery_id WHERE w.zeout = ? ORDER BY l.created_at DESC`,
  ).bind(id).all().catch(() => ({ results: [] }));
  const wins = winsRows.map((w) => ({
    title: w.title, exam: w.exam_name ? examTitle(w.exam_name).title : '', date: w.created_at,
    amount: w.w_amount ?? w.prize_amount ?? 0, loaded: w.load_status === 'ok', loaded_at: w.loaded_at,
  }));

  const { results: logins } = await env.DB.prepare('SELECT created_at, ip, user_agent FROM ms_student_logins WHERE zeout = ? AND success = 1 ORDER BY id DESC LIMIT 8').bind(id).all();
  const pending = await env.DB.prepare('SELECT COUNT(*) n FROM ms_exam_archive').first();

  await maybeSync(env, wctx);

  const pass = Number(cfg.student_pass_score) || 80;
  const scored = exams.map((e) => e.score);
  return json({
    profile: {
      zeout: c.zeout, first: c.first, last: c.last, status: statusName(cfg, c.status),
      phone1: c.phone1, phone2: c.phone2, points: points.has(id) ? points.get(id) : null,
    },
    settings: { notice: cfg.student_notice || '', pass_score: pass, show_card: !!cfg.student_show_card, show_answers: !!cfg.student_show_answers },
    exams,
    stats: {
      count: exams.length,
      avg: scored.length ? Math.round(scored.reduce((a, b) => a + b, 0) / scored.length) : null,
      best: scored.length ? Math.max(...scored) : null,
      passed: scored.filter((x) => x >= pass).length,
      wins: wins.length,
      won_total: wins.reduce((a, w) => a + (Number(w.amount) || 0), 0),
    },
    wins,
    logins,
    archive_ready: pending.n > 0,
    staff: s.staff_account_id ? { name: s.staff_name || 'איש צוות' } : null,
    requests_unread: (await env.DB.prepare('SELECT COUNT(*) n FROM ms_student_requests WHERE zeout = ? AND student_unread = 1').bind(id).first()).n,
  });
}

// כרטיס נדרים: יתרה, כרטיסים וטעינות (נטען בנפרד – לוקח כמה שניות)
async function card(request, env) {
  const s = await session(request, env);
  const cfg = await enabledConfig(env);
  if (!cfg.student_show_card) throw notFound('לא זמין');
  if (!cfg.nedarim_mosad_id || !cfg.nedarim_api_password) return json({ available: false });
  const auth = `MosadId=${encodeURIComponent(cfg.nedarim_mosad_id)}&ApiPassword=${encodeURIComponent(cfg.nedarim_api_password)}`;
  let clientId = s.nedarim_client_id;
  if (!clientId) {
    const table = await cached('nedarim_table', 120000, async () => (await fetch(`${nedarimBase(env)}?Action=GetClient_Table&${auth}`)).json());
    const row = (table && table.data || []).find((x) => normId(x.Zeout) === s.zeout);
    if (!row) return json({ available: true, found: false });
    clientId = String(row.ClientId);
    await env.DB.prepare('UPDATE ms_student_sessions SET nedarim_client_id = ? WHERE token_hash = ?').bind(clientId, s.hash).run();
  }
  const d = await (await fetch(`${nedarimBase(env)}?Action=GetClientCard&${auth}&ClientId=${encodeURIComponent(clientId)}`)).json();
  if (d.Result !== 'OK') throw new ApiError(502, 'upstream', 'לא ניתן לקרוא כרגע את נתוני הכרטיס');
  const money = (v) => Number.parseFloat(String(v ?? '').replace(/[₪,\s]/g, '')) || 0;
  return json({
    available: true, found: true,
    balance: money(d.TotalFreeAmount),
    cards: (d.Cards || []).filter((x) => !x.RemovedDate || !String(x.RemovedDate).trim()).map((x) => ({ last4: String(x.CardNumber || '').slice(-4), added: x.AddedDate || '' })),
    loads: (d.Tlushim || []).map((t) => ({ date: t.Date || '', amount: money(t.Amount), comment: t.Comments || '', expires: t.Expiration || t.ExpirationDate || '', removed: !!(t.PrikaDate || t.IsPrika) })),
  });
}

// ===== נקודת הכניסה =====
export async function handleStudent(request, env, wctx, sub) {
  try {
    if (!env.DB) throw new Error('D1 binding DB is missing');
    await ensureSchema(env);
    const m = request.method;
    if (sub === 'options' && m === 'GET') {
      const cfg = await getConfig(env);
      return json({ enabled: !!cfg.student_enabled, closed_text: cfg.student_closed_text || '', mode: cfg.student_login, hint: LOGIN_HINT[cfg.student_login] || LOGIN_HINT.phone4 });
    }
    if (sub === 'check' && m === 'POST') return await checkId(request, env);
    if (sub === 'login' && m === 'POST') return await login(request, env);
    if (sub === 'logout' && m === 'POST') return await logout(request, env);
    if (sub === 'me' && m === 'GET') return await me(request, env, wctx);
    if (sub === 'card' && m === 'GET') return await card(request, env);
    if (sub === 'requests' || sub.startsWith('requests/')) return await studentRequests(request, env, sub);
    throw notFound('הכתובת לא נמצאה');
  } catch (err) {
    return errorResponse(err);
  }
}

// ===== ניהול: סטטיסטיקה, כניסות, וקליטת המבחנים הקודמים =====
export async function handleStudentAdmin(request, env, ctx, sub) {
  requireAdmin(ctx);
  const m = request.method;
  if (sub === 'students' && m === 'GET') {
    const today = israelNow().slice(0, 10);
    const [act, tod, uniq, fails, ex, res, logins, listed] = await Promise.all([
      env.DB.prepare('SELECT COUNT(*) n FROM ms_student_sessions WHERE expires_at > ?').bind(new Date().toISOString()).first(),
      env.DB.prepare('SELECT COUNT(*) n FROM ms_student_logins WHERE success = 1 AND created_at >= ?').bind(today).first(),
      env.DB.prepare('SELECT COUNT(DISTINCT zeout) n FROM ms_student_logins WHERE success = 1 AND created_at >= ?').bind(minutesAgo(30 * 24 * 60)).first(),
      env.DB.prepare('SELECT COUNT(*) n FROM ms_student_logins WHERE success = 0 AND created_at >= ?').bind(today).first(),
      env.DB.prepare('SELECT COUNT(*) n, SUM(CASE WHEN ok = 0 THEN 1 ELSE 0 END) bad FROM ms_exam_archive').first(),
      env.DB.prepare('SELECT COUNT(*) n FROM ms_exam_results').first(),
      env.DB.prepare('SELECT created_at, zeout, success, reason, ip, user_agent FROM ms_student_logins ORDER BY id DESC LIMIT 100').all(),
      getMeta(env, 'student_archive_listed_at'),
    ]);
    const blocks = (await env.DB.prepare('SELECT zeout, name, reason, created_by_name, created_at FROM ms_student_blocks ORDER BY created_at DESC').all()).results;
    // שמות הנבחנים מקובץ הלקוחות (אם אפשר)
    let names = new Map();
    try {
      const cfg = await getConfig(env);
      const cl = await readClients(env, cfg, getPaths(cfg.yemot_paths));
      names = new Map([...cl].map(([k, v]) => [k, `${v.first} ${v.last}`.trim()]));
    } catch { /* בלי שמות */ }
    return json({
      stats: { active_sessions: act.n, logins_today: tod.n, students_30d: uniq.n, fails_today: fails.n, exams: ex.n, exams_failed: ex.bad || 0, results: res.n, listed_at: listed },
      logins: logins.results.map((l) => ({ ...l, name: names.get(l.zeout) || '' })),
      blocks: blocks.map((x) => ({ ...x, name: names.get(x.zeout) || x.name || '' })),
    });
  }
  if (sub === 'students/sync' && m === 'POST') {
    const r = await syncArchive(env, { limit: SYNC_BATCH });
    if (r.synced) await logAction(env, request, ctx, { kind: 'admin', action: 'קליטת מבחנים קודמים לאזור האישי', target: `${r.synced} מבחנים`, summary: `נקלטו ${r.synced} מבחנים קודמים לאזור האישי של הנבחנים`, area: 'exams' });
    return json(r);
  }
  if (sub === 'students/resync' && m === 'POST') {
    await env.DB.batch([env.DB.prepare('DELETE FROM ms_exam_results'), env.DB.prepare('DELETE FROM ms_exam_archive')]);
    await logAction(env, request, ctx, { kind: 'admin', action: 'קליטה מחדש של המבחנים הקודמים', target: 'האזור האישי', summary: 'נמחקו המבחנים הקודמים שנקלטו לאזור האישי, והם נקלטים מחדש מימות', area: 'exams' });
    return json(await syncArchive(env, { limit: SYNC_BATCH }));
  }
  if (sub === 'students/blocks' && m === 'POST') {
    const b = await readJson(request).catch(() => ({}));
    const id = normId(b.zeout);
    if (id.length !== 9 || id === '000000000') throw badRequest('יש להקליד מספר זהות תקין');
    const reason = String(b.reason ?? '').trim().slice(0, 200);
    let name = '';
    try { const cfg = await getConfig(env); const c = (await readClients(env, cfg, getPaths(cfg.yemot_paths))).get(id); name = c ? `${c.first} ${c.last}`.trim() : ''; } catch { /* */ }
    await env.DB.batch([
      env.DB.prepare('INSERT INTO ms_student_blocks (zeout, name, reason, created_by_name, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(zeout) DO UPDATE SET reason = excluded.reason, created_by_name = excluded.created_by_name, created_at = excluded.created_at')
        .bind(id, name, reason, ctx.account.display_name, israelNow()),
      env.DB.prepare('DELETE FROM ms_student_sessions WHERE zeout = ? AND staff_account_id IS NULL').bind(id),
    ]);
    await logAction(env, request, ctx, { kind: 'admin', action: 'חסימת נבחן מהאזור האישי', target: name ? `${name} (${id})` : id, details: reason ? { סיבה: reason } : undefined, area: 'admin' });
    return json({ blocked: true, name });
  }
  const unblock = sub.match(/^students\/blocks\/(\d{5,9})$/);
  if (unblock && m === 'DELETE') {
    const id = normId(unblock[1]);
    const row = await env.DB.prepare('SELECT name FROM ms_student_blocks WHERE zeout = ?').bind(id).first();
    if (!row) throw notFound('הנבחן לא חסום');
    await env.DB.prepare('DELETE FROM ms_student_blocks WHERE zeout = ?').bind(id).run();
    await logAction(env, request, ctx, { kind: 'admin', action: 'ביטול חסימת נבחן', target: row.name ? `${row.name} (${id})` : id, area: 'admin' });
    return json({ unblocked: true });
  }
  if (sub === 'students/logout-all' && m === 'POST') {
    await env.DB.prepare('DELETE FROM ms_student_sessions').run();
    await logAction(env, request, ctx, { kind: 'admin', action: 'ניתוק כל הנבחנים מהאזור האישי', target: 'האזור האישי', area: 'admin' });
    return json({ ok: true });
  }
  throw notFound('הכתובת לא נמצאה');
}
