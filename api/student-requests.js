// ============================================================
//  student-requests.js — פניות מהאזור האישי של הנבחנים
//  סוגים: details (עדכון פרטים אישיים), exam (בירור על מבחן), general (פנייה כללית)
//  סטטוס: open (ממתינה לצוות), answered (הצוות ענה), approved (אושרה), rejected (נדחתה), closed (סגורה)
//  עדכון פרטים: הצוות רואה את הפרטים הנוכחיים מול המבוקשים, יכול לערוך, ובלחיצה מעדכן את קובץ הלקוחות בימות
// ============================================================
import { json, badRequest, notFound, forbidden, readJson, israelNow, ApiError } from './http.js';
import { session, readClients, yemot, enabledConfig, normId, yemotBase, memo } from './student.js';
import { getConfig } from './settings.js';
import { getPaths } from './yemot-paths.js';
import { requirePermission } from './permissions.js';
import { logAction } from './audit.js';

export const KINDS = { details: 'עדכון פרטים אישיים', exam: 'בירור על מבחן', general: 'פנייה כללית' };
export const STATUSES = { open: 'ממתינה לטיפול', answered: 'נענתה', approved: 'אושרה', rejected: 'נדחתה', closed: 'סגורה' };
const FIELDS = { first: 'שם פרטי', last: 'שם משפחה', phone1: 'טלפון', phone2: 'טלפון נוסף' };
const MAX_OPEN = 3;
const MAX_PER_DAY = 8;

const clean = (v, n) => String(v ?? '').replace(/[,\r\n]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const text = (v, n = 2000) => String(v ?? '').replace(/\r/g, '').trim().slice(0, n);
const parse = (v) => { try { return v ? JSON.parse(v) : null; } catch { return null; } };

// בדיקת הפרטים המבוקשים: שמות בלי פסיקים, טלפון 9–10 ספרות או ריק (רק לטלפון נוסף)
function validChanges(raw, current) {
  const out = {};
  for (const k of Object.keys(FIELDS)) {
    if (raw?.[k] === undefined) continue;
    let v = clean(raw[k], 30);
    if (k.startsWith('phone')) {
      v = v.replace(/\D/g, '');
      if (v && !/^0\d{8,9}$/.test(v)) throw badRequest(`${FIELDS[k]} לא תקין (9–10 ספרות, מתחיל ב-0)`);
      if (k === 'phone1' && !v) throw badRequest('חובה להשאיר מספר טלפון');
    } else if (!v) throw badRequest(`חסר ${FIELDS[k]}`);
    if (v !== (current?.[k] || '')) out[k] = v;
  }
  return out;
}

async function msgsFor(env, ids) {
  if (!ids.length) return [];
  const { results } = await env.DB.prepare(`SELECT * FROM ms_student_request_msgs WHERE request_id IN (${ids.map(() => '?').join(',')}) ORDER BY id`).bind(...ids).all();
  return results;
}

function shape(r, msgs, forStaff) {
  return {
    id: r.id, kind: r.kind, kind_name: KINDS[r.kind] || r.kind, subject: r.subject || '', status: r.status, status_name: STATUSES[r.status] || r.status,
    current: parse(r.current), changes: parse(r.changes), created_at: r.created_at, updated_at: r.updated_at,
    handled_name: r.handled_name || null, handled_at: r.handled_at || null,
    unread: !!(forStaff ? r.staff_unread : r.student_unread),
    ...(forStaff ? { zeout: r.zeout, name: r.name || '' } : {}),
    msgs: msgs.filter((m) => m.request_id === r.id).map((m) => ({ sender: m.sender, author: forStaff || m.sender === 'student' ? m.author : 'צוות מסכת של שבת', body: m.body, created_at: m.created_at })),
  };
}

// ===== צד הנבחן =====
export async function studentRequests(request, env, sub) {
  const s = await session(request, env);
  const m = request.method;
  const id = s.zeout;
  if (sub === 'requests' && m === 'GET') {
    const { results } = await env.DB.prepare('SELECT * FROM ms_student_requests WHERE zeout = ? ORDER BY updated_at DESC, id DESC LIMIT 50').bind(id).all();
    const msgs = await msgsFor(env, results.map((r) => r.id));
    const out = results.map((r) => shape(r, msgs, false));
    if (!s.staff_account_id && results.some((r) => r.student_unread)) await env.DB.prepare('UPDATE ms_student_requests SET student_unread = 0 WHERE zeout = ?').bind(id).run();
    return json({ requests: out, kinds: KINDS });
  }
  if (s.staff_account_id) throw forbidden('בצפייה של איש צוות לא שולחים פניות בשם הנבחן');

  if (sub === 'requests' && m === 'POST') {
    const b = await readJson(request);
    const kind = KINDS[b.kind] ? b.kind : 'general';
    const body = text(b.body);
    const today = israelNow().slice(0, 10);
    const [open, day] = await Promise.all([
      env.DB.prepare("SELECT COUNT(*) n FROM ms_student_requests WHERE zeout = ? AND status IN ('open','answered')").bind(id).first(),
      env.DB.prepare('SELECT COUNT(*) n FROM ms_student_requests WHERE zeout = ? AND created_at >= ?').bind(id, today).first(),
    ]);
    if (open.n >= MAX_OPEN) throw badRequest(`יש לכם כבר ${open.n} פניות פתוחות. אפשר להוסיף תגובה לפנייה קיימת`);
    if (day.n >= MAX_PER_DAY) throw badRequest('הגעתם למספר הפניות המרבי להיום. נסו שוב מחר');
    const cfg = await enabledConfig(env);
    const c = (await readClients(env, cfg, getPaths(cfg.yemot_paths))).get(id);
    if (!c) throw notFound('מספר הזהות לא נמצא');
    const current = { first: c.first, last: c.last, phone1: c.phone1, phone2: c.phone2 };
    let changes = null;
    let subject = clean(b.subject, 80);
    if (kind === 'details') {
      changes = validChanges(b.changes || {}, current);
      if (!Object.keys(changes).length) throw badRequest('לא שיניתם אף פרט');
      subject = 'עדכון ' + Object.keys(changes).map((k) => FIELDS[k]).join(', ');
    } else {
      if (!subject) throw badRequest('חסר נושא לפנייה');
      if (!body) throw badRequest('חסר תוכן לפנייה');
    }
    const now = israelNow();
    const name = `${c.first} ${c.last}`.trim();
    const r = await env.DB.prepare('INSERT INTO ms_student_requests (zeout, name, kind, subject, current, changes, status, staff_unread, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, \'open\', 1, ?, ?)')
      .bind(id, name, kind, subject, JSON.stringify(current), changes ? JSON.stringify(changes) : null, now, now).run();
    const rid = r.meta.last_row_id;
    if (body) await env.DB.prepare("INSERT INTO ms_student_request_msgs (request_id, sender, author, body, created_at) VALUES (?, 'student', ?, ?, ?)").bind(rid, name, body, now).run();
    return json({ id: rid });
  }

  const mm = sub.match(/^requests\/(\d+)\/(reply|cancel)$/);
  if (mm && m === 'POST') {
    const r = await env.DB.prepare('SELECT * FROM ms_student_requests WHERE id = ? AND zeout = ?').bind(Number(mm[1]), id).first();
    if (!r) throw notFound('הפנייה לא נמצאה');
    const now = israelNow();
    if (mm[2] === 'cancel') {
      if (r.status !== 'open') throw badRequest('אפשר לבטל רק פנייה שעדיין ממתינה לטיפול');
      await env.DB.batch([
        env.DB.prepare("UPDATE ms_student_requests SET status = 'closed', updated_at = ?, staff_unread = 0 WHERE id = ?").bind(now, r.id),
        env.DB.prepare("INSERT INTO ms_student_request_msgs (request_id, sender, author, body, created_at) VALUES (?, 'student', ?, 'הפנייה בוטלה על ידי הנבחן', ?)").bind(r.id, r.name, now),
      ]);
      return json({ cancelled: true });
    }
    const body = text((await readJson(request)).body);
    if (!body) throw badRequest('חסר תוכן');
    if (r.status === 'closed') throw badRequest('הפנייה סגורה. אפשר לפתוח פנייה חדשה');
    const n = await env.DB.prepare("SELECT COUNT(*) n FROM ms_student_request_msgs WHERE request_id = ? AND sender = 'student' AND created_at >= ?").bind(r.id, israelNow().slice(0, 10)).first();
    if (n.n >= 15) throw badRequest('יותר מדי תגובות היום בפנייה הזו');
    await env.DB.batch([
      env.DB.prepare("INSERT INTO ms_student_request_msgs (request_id, sender, author, body, created_at) VALUES (?, 'student', ?, ?, ?)").bind(r.id, r.name, body, now),
      env.DB.prepare("UPDATE ms_student_requests SET status = CASE WHEN status IN ('answered','approved','rejected') THEN 'open' ELSE status END, staff_unread = 1, updated_at = ? WHERE id = ?").bind(now, r.id),
    ]);
    return json({ sent: true });
  }
  throw notFound('הכתובת לא נמצאה');
}

// ===== עדכון קובץ הלקוחות בימות (שם וטלפונים בלבד; ת"ז, סיסמה וסטטוס נשארים) =====
async function applyToClientsFile(env, zeout, changes) {
  const cfg = await getConfig(env);
  const paths = getPaths(cfg.yemot_paths);
  const d = await yemot(env, cfg, 'GetTextFile', { what: `ivr2:${paths.clients_file}` });
  if (d.responseStatus && d.responseStatus !== 'OK') throw new ApiError(502, 'upstream', 'לא ניתן לקרוא את קובץ הלקוחות מימות');
  const lines = String(d.contents || '').split('\n');
  let found = false;
  for (let i = 1; i < lines.length; i++) {
    const cr = /\r$/.test(lines[i]) ? '\r' : '';
    const cols = lines[i].replace(/\r$/, '').split(',');
    if (normId(cols[0]) !== zeout) continue;
    while (cols.length < 7) cols.push('');
    if (changes.first !== undefined) cols[2] = changes.first;
    if (changes.last !== undefined) cols[3] = changes.last;
    if (changes.phone1 !== undefined) cols[5] = changes.phone1;
    if (changes.phone2 !== undefined) cols[6] = changes.phone2;
    lines[i] = cols.join(',') + cr;
    found = true;
    break;
  }
  if (!found) throw notFound('הנבחן לא נמצא בקובץ הלקוחות');
  const form = new URLSearchParams({ token: cfg.yemot_token, what: `ivr2:${paths.clients_file}`, contents: lines.join('\n') });
  const r = await fetch(`${yemotBase(env)}UploadTextFile`, { method: 'POST', body: form });
  const res = await r.json().catch(() => ({}));
  if (res.responseStatus !== 'OK') throw new ApiError(502, 'upstream', 'העדכון בימות נכשל: ' + (res.message || 'שגיאה'));
  memo.delete('clients');
}

// ===== צד הצוות (באתר: /masechet/api/student-requests/...) =====
export async function staffRequests(request, env, ctx, sub) {
  requirePermission(ctx, 'clients_view');
  const m = request.method;
  const who = ctx.account.display_name || 'צוות';
  if (sub === 'student-requests/count' && m === 'GET') {
    const r = await env.DB.prepare("SELECT SUM(CASE WHEN status = 'open' THEN 1 ELSE 0 END) open, SUM(staff_unread) unread FROM ms_student_requests").first();
    return json({ open: r.open || 0, unread: r.unread || 0 });
  }
  if (sub === 'student-requests' && m === 'GET') {
    const sp = new URL(request.url).searchParams;
    const f = sp.get('status') || 'active';
    const z = normId(sp.get('zeout') || '');
    const conds = [], args = [];
    if (f === 'active') conds.push("status IN ('open','answered')");
    else if (f !== 'all') { conds.push('status = ?'); args.push(f); }
    if (z) { conds.push('zeout = ?'); args.push(z); }
    const st = env.DB.prepare(`SELECT * FROM ms_student_requests ${conds.length ? 'WHERE ' + conds.join(' AND ') : ''} ORDER BY (status = 'open') DESC, updated_at DESC LIMIT 300`);
    const { results } = await (args.length ? st.bind(...args) : st).all();
    const msgs = await msgsFor(env, results.map((r) => r.id));
    const c = await env.DB.prepare('SELECT status, COUNT(*) n FROM ms_student_requests GROUP BY status').all();
    return json({ requests: results.map((r) => shape(r, msgs, true)), counts: Object.fromEntries(c.results.map((x) => [x.status, x.n])), kinds: KINDS, statuses: STATUSES });
  }
  const mm = sub.match(/^student-requests\/(\d+)(?:\/(read|reply|approve|reject|close|reopen))?$/);
  if (!mm) throw notFound('הכתובת לא נמצאה');
  const r = await env.DB.prepare('SELECT * FROM ms_student_requests WHERE id = ?').bind(Number(mm[1])).first();
  if (!r) throw notFound('הפנייה לא נמצאה');
  const act = mm[2];
  const now = israelNow();
  if (!act && m === 'GET') {
    const msgs = await msgsFor(env, [r.id]);
    return json({ request: shape(r, msgs, true) });
  }
  if (!act && m === 'DELETE') {
    requirePermission(ctx, 'clients_edit');
    await env.DB.batch([
      env.DB.prepare('DELETE FROM ms_student_request_msgs WHERE request_id = ?').bind(r.id),
      env.DB.prepare('DELETE FROM ms_student_requests WHERE id = ?').bind(r.id),
    ]);
    await logAction(env, request, ctx, { kind: 'admin', action: 'מחיקת פנייה של נבחן', target: `${r.name || ''} (${r.zeout}) – ${r.subject || ''}`.trim(), area: 'clients' });
    return json({ deleted: true });
  }
  if (m !== 'POST') throw notFound('הכתובת לא נמצאה');
  if (act === 'read') {
    await env.DB.prepare('UPDATE ms_student_requests SET staff_unread = 0 WHERE id = ?').bind(r.id).run();
    return json({ read: true });
  }
  const b = await readJson(request).catch(() => ({}));
  const note = text(b.body);
  const target = `${r.name || ''} (${r.zeout}) – ${r.subject || KINDS[r.kind]}`;
  const stmts = [];
  const addMsg = (body) => stmts.push(env.DB.prepare("INSERT INTO ms_student_request_msgs (request_id, sender, author, body, created_at) VALUES (?, 'staff', ?, ?, ?)").bind(r.id, who, body, now));
  const setStatus = (status) => stmts.push(env.DB.prepare('UPDATE ms_student_requests SET status = ?, staff_unread = 0, student_unread = 1, handled_by = ?, handled_name = ?, handled_at = ?, updated_at = ? WHERE id = ?')
    .bind(status, ctx.account.id, who, now, now, r.id));

  if (act === 'reply') {
    if (!note) throw badRequest('חסר תוכן לתשובה');
    addMsg(note);
    setStatus(b.close ? 'closed' : (r.status === 'open' ? 'answered' : r.status));
    await env.DB.batch(stmts);
    await logAction(env, request, ctx, { kind: 'admin', action: 'תשובה לפנייה של נבחן', target, area: 'clients' });
    return json({ ok: true });
  }
  if (act === 'approve') {
    if (r.kind === 'details') {
      requirePermission(ctx, 'clients_edit');
      if (!['open', 'answered'].includes(r.status)) throw badRequest('הפנייה כבר טופלה');
      const changes = validChanges(b.changes || parse(r.changes) || {}, parse(r.current) || {});
      if (!Object.keys(changes).length) throw badRequest('אין שינוי לעדכן');
      await applyToClientsFile(env, r.zeout, changes);
      stmts.push(env.DB.prepare('UPDATE ms_student_requests SET changes = ? WHERE id = ?').bind(JSON.stringify(changes), r.id));
      addMsg(`הפרטים עודכנו: ${Object.entries(changes).map(([k, v]) => `${FIELDS[k]}: ${v || '(ריק)'}`).join(' · ')}${note ? '\n' + note : ''}`);
      setStatus('approved');
      await env.DB.batch(stmts);
      await logAction(env, request, ctx, {
        kind: 'yemot', action: 'אישור עדכון פרטים של נבחן', target, area: 'clients', category: 'change',
        details: Object.fromEntries(Object.entries(changes).map(([k, v]) => [FIELDS[k], `${(parse(r.current) || {})[k] || '(ריק)'} ← ${v || '(ריק)'}`])),
      });
      return json({ approved: true, changes });
    }
    addMsg(note || 'הפנייה טופלה');
    setStatus('approved');
    await env.DB.batch(stmts);
    await logAction(env, request, ctx, { kind: 'admin', action: 'סימון פנייה של נבחן כטופלה', target, area: 'clients' });
    return json({ approved: true });
  }
  if (act === 'reject') {
    addMsg(note ? `הבקשה נדחתה: ${note}` : 'הבקשה נדחתה');
    setStatus('rejected');
    await env.DB.batch(stmts);
    await logAction(env, request, ctx, { kind: 'admin', action: 'דחיית פנייה של נבחן', target, area: 'clients' });
    return json({ rejected: true });
  }
  if (act === 'close' || act === 'reopen') {
    if (note) addMsg(note);
    stmts.push(env.DB.prepare('UPDATE ms_student_requests SET status = ?, staff_unread = 0, student_unread = ?, updated_at = ? WHERE id = ?').bind(act === 'close' ? 'closed' : 'open', note ? 1 : 0, now, r.id));
    await env.DB.batch(stmts);
    await logAction(env, request, ctx, { kind: 'admin', action: act === 'close' ? 'סגירת פנייה של נבחן' : 'פתיחה מחדש של פנייה', target, area: 'clients' });
    return json({ ok: true });
  }
  throw notFound('הכתובת לא נמצאה');
}
