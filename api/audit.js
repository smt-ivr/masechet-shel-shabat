// ============================================================
//  audit.js — יומן פעולות: כל פעולה במערכת נרשמת עם המשתמש, הכתובת והזמן
//  kind: read (קריאה) / write (שינוי) / admin (ניהול) / auth (כניסה ויציאה)
// ============================================================
import { clientIp, israelNow } from './http.js';

// פרמטרים שלעולם לא נשמרים ביומן
const SECRET_KEYS = /^(token|apipassword|password|password_hash|password_salt|resend_api_key|yemot_token|nedarim_api_password|credential)$/i;

export function safeDetails(obj, maxLen = 300) {
  const out = {};
  for (const [k, v] of Object.entries(obj || {})) {
    if (SECRET_KEYS.test(k)) continue;
    if (v instanceof File || (v && typeof v === 'object' && 'size' in v && 'name' in v)) {
      out[k] = `[קובץ ${v.name || ''} ${v.size || 0} bytes]`;
      continue;
    }
    const s = typeof v === 'string' ? v : JSON.stringify(v);
    out[k] = s && s.length > maxLen ? `${s.slice(0, maxLen)}… (${s.length} תווים)` : s;
  }
  return out;
}

// מאיזה אתר הגיעה הפנייה (לפי הדף שממנו נשלחה): new / old / admin
export function siteOf(request) {
  let path = '';
  try { path = new URL(request.headers.get('Referer') || '').pathname; } catch { return null; }
  if (path.startsWith('/masechet/old')) return 'old';
  if (path.startsWith('/masechet/admin')) return 'admin';
  if (path.startsWith('/masechet')) return 'new';
  return null;
}

// תחום הפעולה – לסינון ולאייקון ביומן
export function areaOf(kind, action = '') {
  if (kind === 'auth' && !/הודעה/.test(action)) return 'auth';
  if (kind === 'netfree') return 'netfree';
  if (kind === 'cleanup') return 'auth';
  if (/הגרל|זכייה/.test(action)) return 'lottery';
  if (/הודעה/.test(action)) return 'messages';
  if (/מבחן|שאל|הקלט/.test(action)) return 'exams';
  if (/Webhook|רישום/.test(action)) return 'webhook';
  if (/לקוח|סטטוס/.test(action)) return 'clients';
  if (/נדרים|טעינ|כרטיס/.test(action)) return 'nedarim';
  if (kind === 'admin') return 'admin';
  if (/^ימות/.test(action)) return 'yemot';
  return 'other';
}

// activity = פעולה מובנת (סגירת מבחן, הוספת לקוח, טעינה...); security = כניסות, נטפרי, ניקוי; technical = פניות לימות / נדרים
function categoryOf(kind, action, summary) {
  if (summary) return 'activity';
  if (/הגרל|זכייה|Webhook/.test(action)) return 'activity';
  if (/הודעה/.test(action) && kind !== 'netfree') return 'activity';
  if (['auth', 'netfree', 'cleanup'].includes(kind)) return 'security';
  if (kind === 'admin') return 'activity';
  if (kind === 'write' && !/^(ימות|נדרים):/.test(action)) return 'activity';
  return 'technical';
}

export async function logAction(env, request, ctx, { kind, action, target = '', details = null, status = 'ok', summary = null, area = null, category = null }) {
  try {
    await env.DB.prepare(
      `INSERT INTO ms_action_log (created_at, account_id, account_name, ip, kind, action, target, details, status, site, login_method, summary, area, category)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(
        israelNow(),
        ctx?.account?.id || null,
        ctx?.account?.display_name || null,
        clientIp(request),
        kind,
        action,
        String(target || '').slice(0, 300),
        details ? JSON.stringify(details).slice(0, 4000) : null,
        String(status || '').slice(0, 200),
        siteOf(request),
        ctx?.account?.s_method || null,
        summary ? String(summary).slice(0, 500) : null,
        area || areaOf(kind, action),
        category || categoryOf(kind, action, summary),
      )
      .run();
  } catch (e) {
    console.error('audit log failed:', e);
  }
}
