// ============================================================
//  webhook-admin.js — ניהול ה-Webhook של הרישום מהטלפון (מנהל בלבד)
//  הגדרות, היסטוריה עם סינון, שליחה מחדש של רישום שנכשל, ובדיקה בלי שליחה
// ============================================================
import { json, readJson, str, israelNow, badRequest, notFound } from './http.js';
import { getConfig, updateSettings } from './settings.js';
import { logAction } from './audit.js';
import {
  WEBHOOK_DEFAULTS, RESULT_NAMES, validateWebhookConfig, webhookConfig,
  buildRegistration, sendToNedarim, spoken, logWebhook,
} from '../nedarim-card/webhook.js';

const RESULTS = Object.keys(RESULT_NAMES);

function webhookUrl(cfg) {
  const base = (cfg.site_url || 'https://smti.uk/masechet/').replace(/\/?$/, '/');
  return base + 'nedarim-card/webhook';
}

function rowOut(r) {
  let params = {}; let sent = null;
  try { params = JSON.parse(r.params || '{}'); } catch { params = {}; }
  try { sent = r.sent ? JSON.parse(r.sent) : null; } catch { sent = null; }
  return { ...r, params, sent, result_name: RESULT_NAMES[r.result] || r.result };
}

async function overview(env, url) {
  const cfg = await getConfig(env);
  const limit = Math.min(Math.max(parseInt(url.searchParams.get('limit') || '50', 10) || 50, 1), 300);
  const offset = Math.max(parseInt(url.searchParams.get('offset') || '0', 10) || 0, 0);
  const where = []; const vals = [];
  const result = url.searchParams.get('result');
  if (result === 'failed') where.push("result IN ('error','comm','config')");
  else if (RESULTS.includes(result)) { where.push('result = ?'); vals.push(result); }
  const from = str(url.searchParams.get('from'), 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(from)) { where.push('created_at >= ?'); vals.push(from); }
  const to = str(url.searchParams.get('to'), 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(to)) { where.push('created_at < ?'); vals.push(to + ' 99'); }
  const q = str(url.searchParams.get('q'), 100);
  if (q) { where.push('(zeout LIKE ? OR first_name LIKE ? OR last_name LIKE ? OR phone1 LIKE ? OR phone2 LIKE ? OR nedarim_message LIKE ? OR params LIKE ?)'); vals.push(...Array(7).fill(`%${q}%`)); }
  const W = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const { results } = await env.DB.prepare(`SELECT * FROM ms_webhook_log ${W} ORDER BY id DESC LIMIT ? OFFSET ?`).bind(...vals, limit + 1, offset).all();
  const sum = await env.DB.prepare(
    `SELECT COUNT(*) total,
      SUM(CASE WHEN created_at > ? THEN 1 ELSE 0 END) day,
      SUM(CASE WHEN created_at > ? THEN 1 ELSE 0 END) week,
      SUM(CASE WHEN result = 'ok' THEN 1 ELSE 0 END) ok,
      SUM(CASE WHEN result = 'exists' THEN 1 ELSE 0 END) exist,
      SUM(CASE WHEN result IN ('error','comm','config') THEN 1 ELSE 0 END) failed,
      SUM(CASE WHEN result IN ('error','comm','config') AND created_at > ? THEN 1 ELSE 0 END) failed_week,
      MAX(created_at) last
     FROM ms_webhook_log`,
  ).bind(israelNow(-86400000), israelNow(-7 * 86400000), israelNow(-7 * 86400000)).first();
  // רישומים שנכשלו ועוד לא נשלחו מחדש בהצלחה
  const pending = await env.DB.prepare(
    `SELECT COUNT(*) n FROM ms_webhook_log f WHERE f.result IN ('error','comm','config')
     AND NOT EXISTS (SELECT 1 FROM ms_webhook_log r WHERE r.retried_from = f.id AND r.result IN ('ok','exists'))`,
  ).first();
  const retriedOk = new Set();
  const ids = results.map((r) => r.id);
  if (ids.length) {
    const { results: rr } = await env.DB.prepare(
      `SELECT retried_from FROM ms_webhook_log WHERE result IN ('ok','exists') AND retried_from IN (${ids.map(() => '?').join(',')})`,
    ).bind(...ids).all();
    rr.forEach((x) => retriedOk.add(x.retried_from));
  }
  return json({
    config: webhookConfig(cfg),
    defaults: WEBHOOK_DEFAULTS,
    results: RESULT_NAMES,
    url: webhookUrl(cfg),
    nedarim_ready: !!(cfg.nedarim_mosad_id && cfg.nedarim_api_password),
    mail_ready: !!(cfg.resend_api_key && cfg.mail_from),
    rows: results.slice(0, limit).map((r) => ({ ...rowOut(r), fixed: retriedOk.has(r.id) })),
    more: results.length > limit,
    summary: { ...sum, pending: pending?.n || 0 },
  });
}

const FIELD_NAMES = { first: 'שם פרטי', last: 'שם משפחה', zeout: 'ת"ז', phone1: 'טלפון 1', phone2: 'טלפון 2', group: 'קבוצה' };

async function saveConfig(request, env, ctx) {
  const b = await readJson(request);
  const before = webhookConfig(await getConfig(env));
  const next = validateWebhookConfig(b.config || {});
  const changes = {};
  if (before.enabled !== next.enabled) changes['מצב'] = next.enabled ? 'הופעל' : 'כובה';
  if (before.token !== next.token) changes['קוד אבטחה'] = next.token ? (before.token ? 'הוחלף' : 'הוגדר') : 'הוסר';
  for (const k of Object.keys(FIELD_NAMES)) if (before.fields[k] !== next.fields[k]) changes[`פרמטר ${FIELD_NAMES[k]}`] = `${before.fields[k]} ← ${next.fields[k]}`;
  if (before.skip_value !== next.skip_value) changes['ערך דילוג'] = next.skip_value || '(ללא)';
  if (before.require_zeout !== next.require_zeout) changes['חובת ת"ז'] = next.require_zeout ? 'כן' : 'לא';
  if (before.require_name !== next.require_name) changes['חובת שם מלא'] = next.require_name ? 'כן' : 'לא';
  if (before.send_group !== next.send_group) changes['שליחת קבוצה'] = next.send_group ? 'כן' : 'לא';
  if (before.notify_errors !== next.notify_errors) changes['מייל על שגיאה'] = next.notify_errors ? 'כן' : 'לא';
  if (before.comment !== next.comment) changes['הערה בכרטיס'] = 'עודכנה';
  const msgs = Object.keys(next.messages).filter((k) => before.messages[k] !== next.messages[k]);
  if (msgs.length) changes['הודעות'] = msgs.map((k) => RESULT_NAMES[k] || k).join(', ');
  if (Object.keys(changes).length) {
    await updateSettings(env, { webhook_config: next });
    await logAction(env, request, ctx, { kind: 'admin', action: 'עדכון הגדרות Webhook', details: changes });
  }
  return json({ config: next, changed: Object.keys(changes).length });
}

// שליחה מחדש של רישום מההיסטוריה (גם כשה-Webhook כבוי)
async function retry(request, env, ctx, id) {
  const row = await env.DB.prepare('SELECT * FROM ms_webhook_log WHERE id = ?').bind(id).first();
  if (!row) throw notFound('הרישום לא נמצא');
  const cfg = await getConfig(env);
  if (!cfg.nedarim_mosad_id || !cfg.nedarim_api_password) throw badRequest('מספר מוסד או מפתח נדרים לא הוגדרו בהגדרות');
  const wh = webhookConfig(cfg);
  let params = {};
  try { params = JSON.parse(row.params || '{}'); } catch { params = {}; }
  const reg = buildRegistration(cfg, wh, params);
  if (reg.missing) throw badRequest(`אי אפשר לשלוח: ${reg.missing}`);
  const started = Date.now();
  const r = await sendToNedarim(cfg, reg.query, env);
  const newId = await logWebhook(env, {
    created_at: israelNow(), ip: '', method: 'RETRY', params, person: reg.person, sent: reg.query,
    result: r.result, nedarim_message: r.nedarim_message, spoken: spoken(wh, r.result, r.nedarim_message),
    duration_ms: Date.now() - started, retried_from: id, by_name: ctx?.account?.display_name || '',
  });
  const name = `${reg.person.first} ${reg.person.last}`.trim();
  await logAction(env, request, ctx, {
    kind: 'write', action: 'שליחה מחדש של רישום לנדרים', target: name || reg.person.zeout,
    details: { 'ת"ז': reg.person.zeout, תוצאה: RESULT_NAMES[r.result], פירוט: r.nedarim_message },
    status: RESULT_NAMES[r.result],
  });
  return json({ id: newId, result: r.result, result_name: RESULT_NAMES[r.result], message: r.nedarim_message });
}

// בדיקה בלי שליחה: מה היה נשלח לנדרים ומה היה מושמע
async function test(request, env) {
  const b = await readJson(request);
  const cfg = await getConfig(env);
  const wh = b.config ? validateWebhookConfig(b.config) : webhookConfig(cfg);
  const params = {};
  for (const [k, v] of Object.entries(b.params || {})) if (/^[A-Za-z0-9_]{1,40}$/.test(k)) params[k] = String(v).slice(0, 200);
  const reg = buildRegistration(cfg, wh, params);
  let result = 'ok';
  if (wh.token && params.token !== wh.token) result = 'bad_token';
  else if (!wh.enabled) result = 'disabled';
  else if (reg.missing) result = 'missing';
  else if (!cfg.nedarim_mosad_id || !cfg.nedarim_api_password) result = 'config';
  return json({
    result, result_name: RESULT_NAMES[result], person: reg.person, missing: reg.missing,
    query: result === 'ok' ? reg.query : null,
    spoken: spoken(wh, result, reg.missing),
  });
}

async function clearLog(request, env, ctx, url) {
  const days = parseInt(url.searchParams.get('older_than_days') || '', 10);
  if (!(days >= 0)) throw badRequest('חסר מספר ימים');
  const before = israelNow(-days * 86400000);
  const r = await env.DB.prepare('DELETE FROM ms_webhook_log WHERE created_at < ?').bind(before).run();
  const n = r.meta?.changes || 0;
  await logAction(env, request, ctx, { kind: 'admin', action: 'ניקוי היסטוריית Webhook', details: { 'ישן מ-': days ? `${days} ימים` : 'הכול', נמחקו: n } });
  return json({ deleted: n });
}

async function failedCount(env, since) {
  const r = await env.DB.prepare("SELECT COUNT(*) n, MAX(id) last FROM ms_webhook_log WHERE id > ? AND result IN ('error','comm','config')").bind(Number(since) || 0).first();
  return json({ count: r?.n || 0, last: r?.last || 0 });
}

export async function handleWebhookAdmin(request, env, ctx, sub, url) {
  const m = request.method;
  if (sub === 'webhook' && m === 'GET') return overview(env, url);
  if (sub === 'webhook/config' && m === 'PUT') return saveConfig(request, env, ctx);
  if (sub === 'webhook/test' && m === 'POST') return test(request, env);
  if (sub === 'webhook/count' && m === 'GET') return failedCount(env, url.searchParams.get('since'));
  if (sub === 'webhook/log' && m === 'DELETE') return clearLog(request, env, ctx, url);
  const rm = sub.match(/^webhook\/(\d+)\/retry$/);
  if (rm && m === 'POST') return retry(request, env, ctx, Number(rm[1]));
  throw notFound('הכתובת לא נמצאה');
}
