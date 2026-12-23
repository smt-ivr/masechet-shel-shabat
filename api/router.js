// ============================================================
//  router.js — כל ה-API של מסכת של שבת: /masechet/api/...
//  ללא כניסה:  auth/login, auth/google, auth/options, auth/me, auth/logout
//  עם כניסה:   status, client/browser-cleanup, yemot/<Method>, nedarim
//  מנהל בלבד:  admin/...
// ============================================================
import { json, errorResponse, notFound, readJson, str, clientIp } from './http.js';
import { ensureSchema } from './schema.js';
import { login, loginGoogle, loginOptions, logout, authenticate, publicAccountFull, dismissLimited } from './auth.js';
import { proxyYemot, proxyNedarim, connectionStatus } from './proxy.js';
import { handleAdmin } from './admin.js';
import { logAction } from './audit.js';
import { getConfig, getStatuses } from './settings.js';
import { getPaths } from './yemot-paths.js';
import { myMessages, markRead, userReply, emailMessage } from './messages.js';
import { sha256Hex } from './auth.js';
import { reportBlock } from './netfree.js';
import { handleLotteries } from './lotteries.js';
import { staffOpenStudent } from './student.js';
import { staffRequests } from './student-requests.js';

// מפתחות שהאתר הישן שמר בדפדפן (טוקנים וסיסמאות) – נמחקים ומדווחים
const KNOWN_BROWSER_KEYS = [
  'yemotToken', 'yemotUsername', 'yemotPassword', 'nedarimMosadId', 'nedarimPassword',
  'msAdminToken', 'ymgr_apiToken', 'ymgr_systemNumber', 'ymgr_password',
];

async function browserCleanup(request, env, ctx) {
  const b = await readJson(request).catch(() => ({}));
  const found = (Array.isArray(b.found) ? b.found : [])
    .filter((k) => KNOWN_BROWSER_KEYS.includes(k))
    .slice(0, 20);
  await logAction(env, request, ctx, {
    kind: 'cleanup',
    action: 'ניקוי דפדפן',
    target: found.length ? `נמצאו ונמחקו ${found.length} פריטים` : 'לא נמצאו נתונים שמורים',
    details: found.length ? { 'פריטים שנמחקו': found.join(', '), דפדפן: str(request.headers.get('user-agent'), 150) } : null,
    status: found.length ? 'נמחק' : 'נקי',
  });
  return json({ logged: true });
}

// ===== הודעה בראש האתר: הטקסט בהגדרות; סגירה נשמרת בחשבון המשתמש (לא בדפדפן) =====
// מזהה ההודעה = גיבוב של הטקסט, כך ששינוי הטקסט מציג אותה מחדש לכולם
async function announcement(request, env, ctx, action) {
  const cfg = await getConfig(env);
  const id = (await sha256Hex(cfg.announcement_text || '')).slice(0, 16);
  if (action === 'dismiss' || action === 'restore') {
    await env.DB.prepare('UPDATE ms_accounts SET announcement_dismissed = ? WHERE id = ?')
      .bind(action === 'dismiss' ? id : null, ctx.account.id).run();
    await logAction(env, request, ctx, { kind: 'auth', action: action === 'dismiss' ? 'סגירת הודעה' : 'הצגת הודעה מחדש', target: cfg.announcement_text });
    return json({ show: action === 'restore' && cfg.announcement_enabled, text: cfg.announcement_text });
  }
  return json({ show: cfg.announcement_enabled && !!cfg.announcement_text && ctx.account.announcement_dismissed !== id, text: cfg.announcement_text });
}

export async function handleApi(request, env, path) {
  try {
    if (!env.DB) throw new Error('D1 binding DB is missing');
    await ensureSchema(env);
    const url = new URL(request.url);
    const m = request.method;

    if (path === 'auth/login' && m === 'POST') return await login(request, env);
    if (path === 'auth/google' && m === 'POST') return await loginGoogle(request, env);
    if (path === 'auth/options' && m === 'GET') return await loginOptions(env);
    if (path === 'auth/logout' && m === 'POST') return await logout(request, env);
    // חסימת נטפרי בדפדפן המשתמש – גם בלי כניסה (מסך הכניסה עצמו יכול להיחסם)
    if (path === 'client/netfree-block' && m === 'POST') return await reportBlock(request, env);

    const ctx = await authenticate(request, env);

    if (path === 'auth/limited-dismiss' && m === 'POST') return await dismissLimited(env, ctx);
    if (path === 'auth/me' && m === 'GET') return json({ user: await publicAccountFull(env, ctx.account), ip: clientIp(request) });
    if (path === 'status' && m === 'GET') return json(await connectionStatus(env));
    // הכתובות בימות שהאתר עובד איתן (נערכות בהגדרות הניהול)
    if (path === 'config' && m === 'GET') {
      const cfg = await getConfig(env);
      return json({ paths: getPaths(cfg.yemot_paths), statuses: getStatuses(cfg.client_statuses) });
    }
    // הגרלות
    if (path === 'lotteries' || path.startsWith('lotteries/')) return await handleLotteries(request, env, ctx, path.slice('lotteries'.length).replace(/^\//, ''), url);
    if (path === 'announcement' && m === 'GET') return await announcement(request, env, ctx);
    if (path === 'announcement/dismiss' && m === 'POST') return await announcement(request, env, ctx, 'dismiss');
    if (path === 'announcement/restore' && m === 'POST') return await announcement(request, env, ctx, 'restore');
    if (path === 'client/browser-cleanup' && m === 'POST') return await browserCleanup(request, env, ctx);
    // הודעות מהמנהל
    if (path === 'messages' && m === 'GET') return await myMessages(request, env, ctx);
    const msgAction = path.match(/^messages\/(\d+)\/(read|reply|email)$/);
    if (msgAction && m === 'POST') {
      if (msgAction[2] === 'email') return await emailMessage(request, env, ctx, Number(msgAction[1]));
      return msgAction[2] === 'read'
        ? await markRead(request, env, ctx, Number(msgAction[1]))
        : await userReply(request, env, ctx, Number(msgAction[1]));
    }
    if (path === 'student-requests' || path.startsWith('student-requests/')) return await staffRequests(request, env, ctx, path);
    if (path === 'clients/personal-area' && (m === 'POST' || m === 'GET')) return await staffOpenStudent(request, env, ctx);
    if (path.startsWith('yemot/')) return await proxyYemot(request, env, ctx, path.slice('yemot/'.length));
    if (path === 'nedarim' && m === 'GET') return await proxyNedarim(request, env, ctx);
    if (path.startsWith('admin/')) return await handleAdmin(request, env, ctx, path.slice('admin/'.length), url);

    throw notFound('הכתובת לא נמצאה');
  } catch (err) {
    return errorResponse(err);
  }
}
