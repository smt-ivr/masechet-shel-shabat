// ============================================================
//  schema.js — טבלאות מסכת של שבת (קידומת ms_) במסד D1 המשותף yemot-pay
//  נוצרות / מתעדכנות אוטומטית בבקשה הראשונה (כמו migrate.js באסיפה).
// ============================================================

const MIGRATIONS = [
  {
    version: 1,
    name: 'auth_logs_settings',
    sql: [
      // משתמשים: שם משתמש + סיסמה, או כתובת IP מורשית
      `CREATE TABLE IF NOT EXISTS ms_accounts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        rule_type TEXT NOT NULL CHECK (rule_type IN ('user', 'ip')),
        username TEXT COLLATE NOCASE,
        email TEXT COLLATE NOCASE,
        password_hash TEXT,
        password_salt TEXT,
        legacy_sha256 TEXT,
        ip TEXT,
        display_name TEXT NOT NULL,
        is_admin INTEGER NOT NULL DEFAULT 0,
        active INTEGER NOT NULL DEFAULT 1,
        last_used_at TEXT,
        created_at TEXT NOT NULL
      )`,
      `CREATE UNIQUE INDEX IF NOT EXISTS ms_accounts_username ON ms_accounts(username) WHERE rule_type = 'user'`,
      `CREATE UNIQUE INDEX IF NOT EXISTS ms_accounts_email ON ms_accounts(email) WHERE email IS NOT NULL AND email != ''`,
      `CREATE UNIQUE INDEX IF NOT EXISTS ms_accounts_ip ON ms_accounts(ip) WHERE rule_type = 'ip'`,

      // חיבורים פעילים (עוגייה). נשמר רק גיבוב של הטוקן
      `CREATE TABLE IF NOT EXISTS ms_sessions (
        token_hash TEXT PRIMARY KEY,
        account_id INTEGER NOT NULL,
        ip TEXT,
        expires_at TEXT NOT NULL,
        created_at TEXT NOT NULL
      )`,

      // יומן כניסות
      `CREATE TABLE IF NOT EXISTS ms_login_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        created_at TEXT NOT NULL,
        success INTEGER NOT NULL,
        method TEXT,
        username TEXT,
        account_id INTEGER,
        ip TEXT,
        user_agent TEXT
      )`,
      `CREATE INDEX IF NOT EXISTS ms_login_log_ip ON ms_login_log(ip, created_at)`,

      // יומן פעולות – כל פעולה במערכת
      `CREATE TABLE IF NOT EXISTS ms_action_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        created_at TEXT NOT NULL,
        account_id INTEGER,
        account_name TEXT,
        ip TEXT,
        kind TEXT NOT NULL,
        action TEXT NOT NULL,
        target TEXT,
        details TEXT,
        status TEXT
      )`,
      `CREATE INDEX IF NOT EXISTS ms_action_log_time ON ms_action_log(created_at)`,

      // הגדרות המערכת: טוקנים, מפתחות ופרטי מייל – נערכות בדף הניהול
      `CREATE TABLE IF NOT EXISTS ms_settings (
        key TEXT PRIMARY KEY,
        value TEXT,
        updated_at TEXT NOT NULL
      )`,
    ],
  },
  {
    // כניסה בסיסמה בלבד: הסיסמה מזהה את המשתמש, ולכן היא ייחודית
    version: 2,
    name: 'password_only_login',
    sql: [
      `CREATE UNIQUE INDEX IF NOT EXISTS ms_accounts_password ON ms_accounts(password_hash) WHERE rule_type = 'user' AND password_hash IS NOT NULL`,
    ],
  },
  {
    // משתמש = שם ומייל. בתוכו: סיסמה, כתובות IP (כמה שרוצים) והרשאות.
    // הודעה בראש האתר: סגירה נשמרת בחשבון המשתמש
    version: 3,
    name: 'users_ips_permissions_announcement',
    sql: [
      `CREATE TABLE IF NOT EXISTS ms_user_ips (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        account_id INTEGER NOT NULL,
        ip TEXT NOT NULL,
        label TEXT,
        created_at TEXT NOT NULL
      )`,
      `CREATE UNIQUE INDEX IF NOT EXISTS ms_user_ips_ip ON ms_user_ips(ip)`,
      `ALTER TABLE ms_accounts ADD COLUMN permissions TEXT NOT NULL DEFAULT '[]'`,
      `ALTER TABLE ms_accounts ADD COLUMN announcement_dismissed TEXT`,
      `ALTER TABLE ms_sessions ADD COLUMN method TEXT`,
      // משתמשי IP קיימים → משתמש רגיל עם כתובת IP
      `INSERT INTO ms_user_ips (account_id, ip, created_at) SELECT id, ip, created_at FROM ms_accounts WHERE rule_type = 'ip' AND ip IS NOT NULL`,
      `DELETE FROM ms_sessions WHERE account_id IN (SELECT id FROM ms_accounts WHERE rule_type = 'ip')`,
      `UPDATE ms_accounts SET rule_type = 'user', ip = NULL WHERE rule_type = 'ip'`,
      // כל המשתמשים הקיימים ממשיכים לעבוד כרגיל – כל ההרשאות באתר
      `UPDATE ms_accounts SET permissions = '["clients_view","clients_edit","nedarim_charge","exams_view","exams_manage","old_site"]'`,
    ],
  },
  {
    // סינון מילים: "הצג טקסט מלא" נשמר לחיבור (מחשב) מסוים
    version: 4,
    name: 'session_unfiltered',
    sql: [`ALTER TABLE ms_sessions ADD COLUMN unfiltered INTEGER NOT NULL DEFAULT 0`],
  },
  {
    // יומן: מאיזה אתר בוצעה הפעולה. הודעות למשתמשים עם אישור קריאה
    version: 5,
    name: 'log_site_and_messages',
    sql: [
      `ALTER TABLE ms_action_log ADD COLUMN site TEXT`,
      `CREATE TABLE IF NOT EXISTS ms_messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        body TEXT NOT NULL,
        important INTEGER NOT NULL DEFAULT 0,
        audience TEXT NOT NULL DEFAULT 'all',
        created_by INTEGER,
        created_by_name TEXT,
        created_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS ms_message_recipients (
        message_id INTEGER NOT NULL,
        account_id INTEGER NOT NULL,
        seen_at TEXT,
        read_at TEXT,
        PRIMARY KEY (message_id, account_id)
      )`,
      `CREATE INDEX IF NOT EXISTS ms_message_recipients_account ON ms_message_recipients(account_id, read_at)`,
    ],
  },
  {
    // סינון המילים הוסר – העמודה כבר לא בשימוש
    version: 6,
    name: 'drop_session_unfiltered',
    sql: [`ALTER TABLE ms_sessions DROP COLUMN unfiltered`],
  },
  {
    // הודעות: באיזה אתר מוצגות, השהיה לפני "קראתי", מאיזה אתר נמסרה ונקראה, ותשובות
    version: 7,
    name: 'messages_site_delay_replies',
    sql: [
      `ALTER TABLE ms_messages ADD COLUMN target_site TEXT NOT NULL DEFAULT 'new'`,
      `ALTER TABLE ms_messages ADD COLUMN read_delay INTEGER NOT NULL DEFAULT 0`,
      `ALTER TABLE ms_message_recipients ADD COLUMN seen_site TEXT`,
      `ALTER TABLE ms_message_recipients ADD COLUMN read_site TEXT`,
      `CREATE TABLE IF NOT EXISTS ms_message_replies (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        message_id INTEGER NOT NULL,
        account_id INTEGER NOT NULL,
        sender TEXT NOT NULL CHECK (sender IN ('user', 'admin')),
        author_name TEXT,
        body TEXT NOT NULL,
        site TEXT,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS ms_message_replies_msg ON ms_message_replies(message_id, account_id)`,
    ],
  },
  {
    // יומן חסימות נטפרי מכל האתר (חדש, ישן, ניהול, מסך כניסה) – כולל קבצים וספריות שנחסמו
    version: 8,
    name: 'netfree_log',
    sql: [
      `CREATE TABLE IF NOT EXISTS ms_netfree_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        created_at TEXT NOT NULL,
        account_id INTEGER,
        account_name TEXT,
        ip TEXT,
        site TEXT,
        page TEXT,
        source TEXT,
        url TEXT,
        what TEXT,
        reason TEXT,
        block_url TEXT,
        confirmed INTEGER NOT NULL DEFAULT 1,
        user_agent TEXT
      )`,
      `CREATE INDEX IF NOT EXISTS ms_netfree_log_time ON ms_netfree_log(created_at)`,
      `CREATE INDEX IF NOT EXISTS ms_netfree_log_ip ON ms_netfree_log(ip, created_at)`,
      // חסימות שכבר נרשמו ביומן הפעולות עוברות גם ליומן החדש
      `INSERT INTO ms_netfree_log (created_at, account_id, account_name, ip, site, source, url, what, reason, confirmed)
       SELECT created_at, account_id, account_name, ip, site, 'api', json_extract(details, '$.פעולה'), target, json_extract(details, '$.סיבה'), 1
       FROM ms_action_log WHERE kind = 'netfree'`,
    ],
  },
  {
    // הגרלות: כל הגרלה משויכת למבחן (פעיל או קודם), הזוכים נשמרים עם כל הפרטים ומצב הטעינה בנדרים
    version: 9,
    name: 'lotteries',
    sql: [
      `CREATE TABLE IF NOT EXISTS ms_lotteries (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        exam_key TEXT NOT NULL,
        exam_name TEXT,
        title TEXT NOT NULL,
        statuses TEXT NOT NULL DEFAULT '[]',
        min_score INTEGER NOT NULL DEFAULT 0,
        exclude_previous INTEGER NOT NULL DEFAULT 1,
        pool_size INTEGER NOT NULL DEFAULT 0,
        prize_amount REAL NOT NULL DEFAULT 0,
        prize_expiration TEXT,
        prize_limited_id TEXT,
        prize_comment TEXT,
        notes TEXT,
        created_by INTEGER,
        created_by_name TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT
      )`,
      `CREATE INDEX IF NOT EXISTS ms_lotteries_exam ON ms_lotteries(exam_key)`,
      `CREATE TABLE IF NOT EXISTS ms_lottery_winners (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        lottery_id INTEGER NOT NULL,
        position INTEGER NOT NULL DEFAULT 1,
        zeout TEXT NOT NULL,
        name TEXT,
        status_code TEXT,
        phone TEXT,
        phone2 TEXT,
        exam_phone TEXT,
        score INTEGER,
        points TEXT,
        exam_date TEXT,
        city TEXT,
        prize_amount REAL,
        load_status TEXT NOT NULL DEFAULT 'none',
        load_message TEXT,
        tlush_id TEXT,
        nedarim_client_id TEXT,
        loaded_at TEXT,
        loaded_by TEXT,
        notes TEXT
      )`,
      `CREATE INDEX IF NOT EXISTS ms_lottery_winners_lottery ON ms_lottery_winners(lottery_id)`,
    ],
  },
  {
    // שלבי פרסים בהגרלה (למשל 2 זוכים × 100 ועוד 5 × 50) ותבניות להגרלה השבועית
    version: 10,
    name: 'lottery_tiers_templates',
    sql: [
      `ALTER TABLE ms_lotteries ADD COLUMN prize_tiers TEXT`,
      `CREATE TABLE IF NOT EXISTS ms_lottery_templates (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        items TEXT NOT NULL DEFAULT '[]',
        settings TEXT,
        created_by_name TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT
      )`,
    ],
  },
  {
    // היסטוריית ה-Webhook של הרישום מהטלפון לנדרים פלוס
    version: 11,
    name: 'webhook_log',
    sql: [
      `CREATE TABLE IF NOT EXISTS ms_webhook_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        created_at TEXT NOT NULL,
        ip TEXT,
        method TEXT,
        zeout TEXT,
        first_name TEXT,
        last_name TEXT,
        phone1 TEXT,
        phone2 TEXT,
        group_code TEXT,
        group_name TEXT,
        result TEXT NOT NULL,
        spoken TEXT,
        nedarim_message TEXT,
        params TEXT,
        sent TEXT,
        duration_ms INTEGER,
        retried_from INTEGER,
        by_name TEXT
      )`,
      `CREATE INDEX IF NOT EXISTS ms_webhook_log_created ON ms_webhook_log(created_at)`,
      `CREATE INDEX IF NOT EXISTS ms_webhook_log_zeout ON ms_webhook_log(zeout)`,
    ],
  },
  {
    // הרשאות מפורטות, הרשאות לפי דרך כניסה, ויומן פעולות מובן (תיאור, תחום, דרך הכניסה)
    version: 12,
    name: 'granular_permissions_activity_log',
    sql: [
      `ALTER TABLE ms_accounts ADD COLUMN method_permissions TEXT`,
      `ALTER TABLE ms_accounts ADD COLUMN perm_version INTEGER NOT NULL DEFAULT 1`,
      `ALTER TABLE ms_action_log ADD COLUMN login_method TEXT`,
      `ALTER TABLE ms_action_log ADD COLUMN summary TEXT`,
      `ALTER TABLE ms_action_log ADD COLUMN area TEXT`,
      `ALTER TABLE ms_action_log ADD COLUMN category TEXT`,
      `UPDATE ms_action_log SET category = CASE
         WHEN kind IN ('auth','netfree','cleanup') AND action NOT LIKE '%הודעה%' THEN 'security'
         WHEN kind = 'admin' OR action LIKE '%הודעה%' THEN 'activity'
         WHEN kind = 'write' AND action IN ('נדרים: טעינה','נדרים: פריקת טעינה','נדרים: שמירת לקוח','נדרים: הוספת כרטיס מגנטי') THEN 'activity'
         WHEN kind = 'write' AND action NOT LIKE 'ימות:%' AND action NOT LIKE 'נדרים:%' THEN 'activity'
         WHEN action LIKE 'נדרים: טעינת זכייה%' OR action LIKE 'נדרים: ביטול טעינת זכייה%' THEN 'activity'
         ELSE 'technical' END`,
      `UPDATE ms_action_log SET area = CASE
         WHEN kind = 'netfree' THEN 'netfree'
         WHEN kind IN ('auth','cleanup') AND action NOT LIKE '%הודעה%' THEN 'auth'
         WHEN action LIKE '%הגרל%' OR action LIKE '%זכייה%' THEN 'lottery'
         WHEN action LIKE '%הודעה%' THEN 'messages'
         WHEN action LIKE '%Webhook%' OR action LIKE '%רישום%' THEN 'webhook'
         WHEN action LIKE 'נדרים:%' THEN 'nedarim'
         WHEN kind = 'admin' THEN 'admin'
         WHEN action LIKE 'ימות:%' THEN 'yemot'
         ELSE 'other' END`,
      `UPDATE ms_action_log SET login_method = CASE WHEN target = 'סיסמה' THEN 'password' WHEN target LIKE 'IP%' THEN 'ip' WHEN target LIKE 'Google%' THEN 'google' END
       WHERE kind = 'auth' AND action = 'כניסה'`,
      `CREATE INDEX IF NOT EXISTS ms_action_log_cat ON ms_action_log(category, id)`,
      `CREATE INDEX IF NOT EXISTS ms_action_log_acc ON ms_action_log(account_id, id)`,
    ],
  },
  {
    // סגירת ההודעה על כניסה מוגבלת עד היציאה מהחשבון – נשמרת בחיבור עצמו
    version: 13,
    name: 'session_limited_dismissed',
    sql: [`ALTER TABLE ms_sessions ADD COLUMN limited_dismissed INTEGER`],
  },
  {
    // האזור האישי לנבחנים: חיבורים, יומן כניסות, והמבחנים הקודמים שנקלטו מימות
    version: 14,
    name: 'student_area',
    sql: [
      `CREATE TABLE IF NOT EXISTS ms_student_sessions (
        token_hash TEXT PRIMARY KEY,
        zeout TEXT NOT NULL,
        ip TEXT,
        user_agent TEXT,
        nedarim_client_id TEXT,
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        last_seen TEXT
      )`,
      `CREATE INDEX IF NOT EXISTS ms_student_sessions_zeout ON ms_student_sessions(zeout)`,
      `CREATE TABLE IF NOT EXISTS ms_student_logins (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        created_at TEXT NOT NULL,
        zeout TEXT,
        success INTEGER NOT NULL,
        reason TEXT,
        ip TEXT,
        user_agent TEXT
      )`,
      `CREATE INDEX IF NOT EXISTS ms_student_logins_ip ON ms_student_logins(ip, created_at)`,
      `CREATE INDEX IF NOT EXISTS ms_student_logins_zeout ON ms_student_logins(zeout, created_at)`,
      `CREATE TABLE IF NOT EXISTS ms_exam_archive (
        path TEXT PRIMARY KEY,
        name TEXT,
        number INTEGER,
        title TEXT,
        questions INTEGER,
        correct TEXT,
        participants INTEGER,
        avg_score INTEGER,
        synced_at TEXT,
        ok INTEGER NOT NULL DEFAULT 0
      )`,
      `CREATE TABLE IF NOT EXISTS ms_exam_results (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        exam_path TEXT NOT NULL,
        zeout TEXT NOT NULL,
        date TEXT,
        time TEXT,
        score INTEGER,
        points TEXT,
        answers TEXT
      )`,
      `CREATE INDEX IF NOT EXISTS ms_exam_results_zeout ON ms_exam_results(zeout)`,
      `CREATE INDEX IF NOT EXISTS ms_exam_results_exam ON ms_exam_results(exam_path)`,
    ],
  },
  {
    // כניסה של איש צוות לאזור האישי של נבחן (מכרטיס הלקוח)
    version: 15,
    name: 'student_staff_view',
    sql: [
      `ALTER TABLE ms_student_sessions ADD COLUMN staff_account_id INTEGER`,
      `ALTER TABLE ms_student_sessions ADD COLUMN staff_name TEXT`,
    ],
  },
  {
    // הודעה בעיצוב חגיגי (פרסומת) עם כפתור קישור + הודעת ההשקה של האזור האישי (בינתיים רק למנהל הראשי)
    version: 16,
    name: 'message_promo',
    sql: [
      `ALTER TABLE ms_messages ADD COLUMN theme TEXT NOT NULL DEFAULT ''`,
      `ALTER TABLE ms_messages ADD COLUMN link_url TEXT`,
      `ALTER TABLE ms_messages ADD COLUMN link_text TEXT`,
      `INSERT INTO ms_messages (title, body, important, audience, target_site, read_delay, created_by, created_by_name, created_at, theme, link_url, link_text)
       SELECT 'חדש: האזור האישי לנבחנים', 'האזור האישי החדש עלה לאוויר! כל נבחן רואה עכשיו הכול במקום אחד:\n• כל המבחנים שלו – הנוכחי וכל הקודמים, עם פירוט מלא לכל שאלה\n• מגמת ציונים, ממוצע, ציון שיא והשוואה לממוצע הנבחנים\n• זכיות בהגרלות, יתרת כרטיס נדרים והיסטוריית טעינות\n• כניסה מאובטחת עם מספר זהות ו-4 הספרות האחרונות של הטלפון\n\nלצוות: בכל כרטיס לקוח יש כפתור "לאזור האישי" – רואים בדיוק מה שהנבחן רואה.\nהכתובת הישנה בנטליפיי מעבירה לכאן אוטומטית.', 1, 'selected', 'both', 0, 1, 'שימי טרייטל', datetime('now', '+2 hours'), 'promo', 'https://smti.uk/masechet/personal', 'לאזור האישי'
       WHERE EXISTS (SELECT 1 FROM ms_accounts WHERE id = 1)`,
      `INSERT INTO ms_message_recipients (message_id, account_id)
       SELECT id, 1 FROM ms_messages WHERE theme = 'promo' AND title = 'חדש: האזור האישי לנבחנים'`,
    ],
  },
  {
    // פניות מהאזור האישי של הנבחנים (עדכון פרטים, בירור על מבחן, פנייה כללית) + שיחה עם הצוות
    version: 17,
    name: 'student_requests',
    sql: [
      `CREATE TABLE IF NOT EXISTS ms_student_requests (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        zeout TEXT NOT NULL,
        name TEXT,
        kind TEXT NOT NULL,
        subject TEXT,
        current TEXT,
        changes TEXT,
        status TEXT NOT NULL DEFAULT 'open',
        staff_unread INTEGER NOT NULL DEFAULT 1,
        student_unread INTEGER NOT NULL DEFAULT 0,
        handled_by INTEGER,
        handled_name TEXT,
        handled_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS ms_student_requests_zeout ON ms_student_requests(zeout, id)`,
      `CREATE INDEX IF NOT EXISTS ms_student_requests_status ON ms_student_requests(status, id)`,
      `CREATE TABLE IF NOT EXISTS ms_student_request_msgs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        request_id INTEGER NOT NULL,
        sender TEXT NOT NULL,
        author TEXT,
        body TEXT NOT NULL,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS ms_student_request_msgs_req ON ms_student_request_msgs(request_id, id)`,
    ],
  },
  {
    // הודעת ההשקה: נוסח קצר בכרטיסיות, ומוצגת שוב
    version: 18,
    name: 'promo_message_v2',
    sql: [
      `UPDATE ms_messages SET body = 'כל נבחן רואה עכשיו הכול במקום אחד\n• המבחנים שלו|הנוכחי וכל הקודמים, פירוט לכל שאלה\n• מגמת ציונים|ממוצע, ציון שיא והשוואה לכולם\n• זכיות וכרטיס נדרים|הגרלות, יתרה והיסטוריית טעינות\n• כניסה מאובטחת|מספר זהות ו-4 ספרות הטלפון\nבכל כרטיס לקוח: כפתור "לאזור האישי" – רואים בדיוק מה שהנבחן רואה' WHERE theme = 'promo' AND title = 'חדש: האזור האישי לנבחנים'`,
      `UPDATE ms_message_recipients SET seen_at = NULL, seen_site = NULL, read_at = NULL, read_site = NULL
       WHERE message_id IN (SELECT id FROM ms_messages WHERE theme = 'promo' AND title = 'חדש: האזור האישי לנבחנים')`,
    ],
  },  {
    // עיצוב לכל הודעה (צבע, אייקון, תגית, כרטיסיות, הערה, שליחה למייל) + שליחה למייל פעם אחת לכל נמען
    version: 19,
    name: 'message_design',
    sql: [
      `ALTER TABLE ms_messages ADD COLUMN design TEXT`,
      `ALTER TABLE ms_message_recipients ADD COLUMN emailed_at TEXT`,
      `ALTER TABLE ms_message_recipients ADD COLUMN emailed_to TEXT`,
      `UPDATE ms_messages SET design = '{"color": "navy", "icon": "user", "badge": "חדש במערכת", "sub": "כל נבחן רואה עכשיו הכול במקום אחד", "feats": [{"icon": "list", "t": "המבחנים שלו", "d": "הנוכחי וכל הקודמים, פירוט לכל שאלה"}, {"icon": "chart", "t": "מגמת ציונים", "d": "ממוצע, ציון שיא והשוואה לכולם"}, {"icon": "trophy", "t": "זכיות וכרטיס נדרים", "d": "הגרלות, יתרה והיסטוריית טעינות"}, {"icon": "shield", "t": "כניסה מאובטחת", "d": "מספר זהות ו-4 ספרות הטלפון"}], "note": "בכל כרטיס לקוח: כפתור ״לאזור האישי״ – רואים בדיוק מה שהנבחן רואה", "email": true}', body = 'מעכשיו כל נבחן נכנס עם מספר זהות ורואה את כל ההיסטוריה שלו, מכל מכשיר.'
       WHERE theme = 'promo' AND title = 'חדש: האזור האישי לנבחנים'`,
      `UPDATE ms_message_recipients SET seen_at = NULL, seen_site = NULL, read_at = NULL, read_site = NULL
       WHERE message_id IN (SELECT id FROM ms_messages WHERE theme = 'promo' AND title = 'חדש: האזור האישי לנבחנים')`,
    ],
  },
  {
    // כמה פעמים כל נמען שלח לעצמו הודעה למייל + חסימת נבחנים מהאזור האישי
    version: 20,
    name: 'message_email_count_student_blocks',
    sql: [
      `ALTER TABLE ms_message_recipients ADD COLUMN email_count INTEGER NOT NULL DEFAULT 0`,
      `UPDATE ms_message_recipients SET email_count = 1 WHERE emailed_at IS NOT NULL`,
      `CREATE TABLE IF NOT EXISTS ms_student_blocks (
        zeout TEXT PRIMARY KEY,
        name TEXT,
        reason TEXT,
        created_by_name TEXT,
        created_at TEXT NOT NULL
      )`,
    ],
  },
];

let ready = null;

async function run(env) {
  await env.DB.prepare(
    'CREATE TABLE IF NOT EXISTS ms_schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)',
  ).run();
  const { results } = await env.DB.prepare('SELECT version FROM ms_schema_migrations').all();
  const done = new Set(results.map((r) => r.version));
  for (const m of MIGRATIONS) {
    if (done.has(m.version)) continue;
    await env.DB.batch([
      ...m.sql.map((s) => env.DB.prepare(s)),
      env.DB.prepare('INSERT INTO ms_schema_migrations (version, name, applied_at) VALUES (?, ?, ?)').bind(
        m.version, m.name, new Date().toISOString(),
      ),
    ]);
  }
}

export function ensureSchema(env) {
  if (!ready) ready = run(env).catch((e) => { ready = null; throw e; });
  return ready;
}
