// ============================================================
//  session.js — מסך הכניסה (אותה לוגיקה של אסיפה, סיסמה בלבד)
//  כניסה שמורה → האתר נפתח מיד (מסך הכניסה לא מוצג), והכניסה נבדקת מול השרת ברקע.
//  אחרת: הטופס פתוח מיד, ובמקביל בדיקת IP מורשית (כניסה אוטומטית רק אם עוד לא הקלידו).
//  החיבור עצמו בעוגייה מאובטחת בשרת. בדפדפן נשמר רק שם המשתמש לתצוגה (ms_user) – לא טוקנים.
//  בכניסה: טוקנים וסיסמאות ישנים נמחקים מהדפדפן, והשרת מקבל דיווח מה נמצא ונמחק.
// ============================================================

// ===== הכתובות בימות שהאתר עובד איתן – נטענות מהשרת (הגדרות הניהול) אחרי הכניסה =====
window.MS_PATHS = {
    clients_file: 'EnterID/ListAllInformation.ini',
    points_file: 'Points/Split/points_total.ini',
    points_report: 'Points/Split/points_total.ymgr',
    recordings_folder: '1/2/1/Record',
    exam_folder: '2/1',
    archive_folder: '2/1/מבחנים-קודמים',
};
// msPath('exam_folder') → "2/1"   ·   msIvr('exam_folder', 'examination.ini') → "ivr2:/2/1/examination.ini"
window.msPath = (key) => String(window.MS_PATHS[key] || '').replace(/^\/+|\/+$/g, '');
window.msIvr = (key, sub) => 'ivr2:/' + window.msPath(key) + (sub ? '/' + sub : '');
// סטטוס הלקוח: בקובץ ימות שמור מספר, באתר מוצג השם (נערך בהגדרות הניהול)
window.MS_STATUSES = [
    { code: '1', name: 'תלמוד תורה' },
    { code: '2', name: 'ישיבה קטנה' },
    { code: '3', name: 'ישיבה גדולה' },
    { code: '4', name: 'אברכים ונשואים' },
];
window.msStatusName = (code) => {
    const c = String(code == null ? '' : code).trim();
    if (!c) return '';
    const s = window.MS_STATUSES.find((x) => x.code === c || x.name === c);
    return s ? s.name : c;
};
// קוד מתוך קוד או שם (למשל בייבוא מנדרים, ששם נשמר שם)
window.msStatusCode = (v) => {
    const c = String(v == null ? '' : v).trim();
    const s = window.MS_STATUSES.find((x) => x.code === c || x.name === c);
    return s ? s.code : c;
};
// בחירת סטטוס: רשימה נפתחת במקום הקלדה
window.msStatusOptions = (current, emptyLabel = 'ללא סטטוס') => {
    const esc = (t) => String(t).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
    const cur = String(current == null ? '' : current).trim();
    let html = `<option value="">${esc(emptyLabel)}</option>`;
    window.MS_STATUSES.forEach((s) => { html += `<option value="${esc(s.code)}"${s.code === cur ? ' selected' : ''}>${esc(s.code)} · ${esc(s.name)}</option>`; });
    if (cur && !window.MS_STATUSES.some((s) => s.code === cur)) html += `<option value="${esc(cur)}" selected>${esc(cur)} (לא מוגדר)</option>`;
    return html;
};

const MsSession = (() => {
    const API = '/masechet/api/';
    const USER_KEY = 'ms_user';
    const CLEAN_FLAG = 'msBrowserCleanupReported';
    // מפתחות ישנים שבהם נשמרו טוקנים וסיסמאות (באתר החדש ובאתר הישן)
    const LEGACY_KEYS = [
        'yemotToken', 'yemotUsername', 'yemotPassword', 'nedarimMosadId', 'nedarimPassword',
        'msAdminToken', 'ymgr_apiToken', 'ymgr_systemNumber', 'ymgr_password',
    ];

    const store = {
        get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
        set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* ignore */ } },
        del(k) { try { localStorage.removeItem(k); } catch (e) { /* ignore */ } },
    };

    let user = null;
    let resolveReady;
    const readyPromise = new Promise((r) => { resolveReady = r; });
    const rawFetch = window.fetch.bind(window);
    const $ = (id) => document.getElementById(id);

    // timeoutMs — הבדיקות ברקע לא נתקעות לעולם
    async function call(method, path, body, timeoutMs = 15000) {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), timeoutMs);
        let res;
        try {
            res = await rawFetch(API + path, {
                method, credentials: 'same-origin', signal: ctrl.signal,
                headers: body ? { 'Content-Type': 'application/json' } : {},
                body: body ? JSON.stringify(body) : undefined,
            });
        } catch (e) {
            throw new Error(e.name === 'AbortError' ? 'השרת לא ענה בזמן, נסו שוב' : 'אין חיבור לשרת');
        } finally {
            clearTimeout(timer);
        }
        const data = await res.json().catch(() => null);
        if (!data || !data.ok) {
            const e = new Error(data && data.error ? data.error.message : 'אין חיבור לשרת');
            e.status = res.status;
            throw e;
        }
        return data.data;
    }

    function clearSession() { store.del(USER_KEY); }
    // נשמר רק מה שצריך כדי לצייר את הפס העליון מיד (שם, הרשאות, מצב ההודעה) – לא טוקנים
    function savedAnnouncement() {
        try { return (JSON.parse(store.get(USER_KEY) || 'null') || {}).announcement || null; } catch (e) { return null; }
    }
    function saveSession(u) {
        const ann = (u && u.announcement) || savedAnnouncement();
        store.set(USER_KEY, JSON.stringify(Object.assign({}, u, ann ? { announcement: ann } : {})));
    }

    // ===== ניקוי הדפדפן =====
    async function cleanBrowser() {
        store.del('completionAnnouncementDismissed'); // הסגירה נשמרת עכשיו בחשבון
        store.del('autoSyncOnLoad'); // הנתונים נטענים תמיד אחרי הכניסה
        const found = LEGACY_KEYS.filter((k) => store.get(k) !== null);
        found.forEach((k) => store.del(k));
        // מדווחים תמיד כשנמצא משהו, ופעם אחת לכל דפדפן גם כשהוא נקי
        if (!found.length && store.get(CLEAN_FLAG) === '1') return;
        try {
            await call('POST', 'client/browser-cleanup', { found }, 8000);
            store.set(CLEAN_FLAG, '1');
        } catch (e) { /* ננסה בכניסה הבאה */ }
    }

    // ===== פס עליון: שם, ניהול, יציאה (בעיצוב הקיים של האתר) =====
    function renderTopBar() {
        // הכפתורים כתובים ב-HTML; כאן רק מעדכנים (בלי להוסיף/להזיז אלמנטים)
        if (typeof window.msRenderTopBar === 'function') window.msRenderTopBar(Object.assign({}, user, { announcement: savedAnnouncement() }));
        const out = $('logoutBtn');
        if (out) out.onclick = user.method === 'ip' ? openPasswordLogin : logout;
    }

    function showSite() {
        const overlay = $('auth-overlay');
        if (overlay) overlay.style.display = 'none';
        document.documentElement.classList.remove('ms-auth-pending');
        document.body.classList.remove('ms-locked');
    }

    // חזרה למסך הכניסה (כניסה שפגה באמצע העבודה)
    let loginAgainShown = false;
    function showLoginAgain(message) {
        if (loginAgainShown) return;
        loginAgainShown = true;
        clearSession();
        user = null; // הכניסה הבאה תטען את האתר מחדש
        const flicker = $('noFlickerStyle');
        if (flicker) flicker.remove();
        document.documentElement.classList.add('ms-auth-pending');
        document.body.classList.add('ms-locked');
        const overlay = $('auth-overlay');
        overlay.style.display = '';
        $('lgCancel').classList.add('hidden');
        $('authMessage').innerHTML = `<i class="fa fa-lock"></i>${message}`;
        resetButton();
        $('passwordInput').value = '';
        $('passwordInput').focus();
        // אחרי כניסה מחדש – טוענים את האתר מחדש כדי שהנתונים יעלו נקי
        reloadAfterLogin = true;
        // קודם בודקים IP מורשה – אם המחשב מורשה, נכנסים שוב אוטומטית
        call('POST', 'auth/login', {}, 8000)
            .then((r) => { if (r.authorized && !$('passwordInput').value) finish(r.user); })
            .catch(() => {});
    }

    // מסך הכניסה מעל האתר, כשכבר מחוברים (לפי IP) – כניסה בסיסמה, עם אפשרות ביטול
    function openPasswordLogin() {
        const overlay = $('auth-overlay');
        const flicker = $('noFlickerStyle');
        if (flicker) flicker.remove();
        overlay.style.display = '';
        document.body.classList.add('ms-locked');
        $('authMessage').innerHTML = `<i class="fa fa-lock"></i>מחוברים${{ ip: ' לפי כתובת IP', google: ' עם Google', password: ' בסיסמה' }[user.method] || ''} כ"${String(user.name || '').replace(/[<>&"]/g, '')}". התחברו מחדש כדי לקבל את כל ההרשאות`;
        $('loginError').classList.add('hidden');
        $('lgCancel').classList.remove('hidden');
        resetButton();
        $('passwordInput').value = '';
        $('passwordInput').focus();
        reloadAfterLogin = true;
    }
    function closePasswordLogin() {
        $('auth-overlay').style.display = 'none';
        document.body.classList.remove('ms-locked');
        $('lgCancel').classList.add('hidden');
        reloadAfterLogin = false;
    }

    let reloadAfterLogin = false;
    let done = false;

    async function finish(u) {
        const prev = user;
        user = u;
        saveSession(u);
        applyPermissions();
        // טוענים מחדש רק כשהכניסה באמת התחלפה (ולא כשבדיקת הרקע מחזירה את אותה כניסה)
        if (reloadAfterLogin && (!prev || prev.id !== u.id || prev.method !== u.method)) return location.reload();
        if (done) { renderTopBar(); return; }
        done = true;
        renderTopBar();
        showSite();
        await loadPaths();
        resolveReady(u);
        cleanBrowser();
        loadAnnouncement();
        // הודעות מהמנהל (messages-ui.js): המספר שלא נקראו על "אזור אישי"
        if (window.MsMessages) MsMessages.init({ site: 'new', badge: $('msMsgBadge') });
        // הגיעו מהאתר הישן בלחיצה על "התחברות עם..." – פותחים את מסך הכניסה
        if (location.hash === '#ms-login') {
            history.replaceState(null, '', location.pathname + location.search);
            openPasswordLogin();
        }
    }

    // התחברות בדרך אחרת (מההודעה על כניסה מוגבלת) – מסך הכניסה מעל האתר, עם אפשרות ביטול
    window.msOpenBetterLogin = function () { if (user) openPasswordLogin(); };

    async function loadPaths() {
        try {
            const cfg = await call('GET', 'config', null, 8000);
            Object.assign(window.MS_PATHS, cfg.paths || {});
            if (Array.isArray(cfg.statuses) && cfg.statuses.length) window.MS_STATUSES = cfg.statuses;
            document.dispatchEvent(new Event('ms-config'));
        } catch (e) { /* ברירת המחדל */ }
    }

    // ===== הרשאות: מה שאין למשתמש הרשאה אליו מוסתר באתר (והשרת חוסם ממילא) =====
    const ALL_PERMS = ['clients_view', 'clients_edit', 'nedarim_charge', 'exams_view', 'exams_manage', 'old_site', 'admin'];
    function applyPermissions() {
        const have = new Set((user && user.permissions) || []);
        const root = document.documentElement;
        ALL_PERMS.forEach((p) => root.classList.toggle('ms-no-' + p, !have.has(p)));
        // בלי צפייה במבחנים – פותחים את לשונית הלקוחות
        if (!have.has('exams_view') && have.has('clients_view')) {
            const tab = document.querySelector('.main-nav-btn[data-target="view-clients"]');
            if (tab && !tab.classList.contains('active')) tab.click();
        }
    }
    const can = (p) => !!(user && user.permissions && user.permissions.includes(p));

    // ===== הודעה בראש האתר – מהשרת; סגירה נשמרת בחשבון המשתמש =====
    async function loadAnnouncement() {
        try {
            const r = await call('GET', 'announcement', null, 8000);
            setAnnouncement(r);
        } catch (e) { /* ההודעה נשארת מוסתרת */ }
    }
    // ההודעה תופסת תמיד את אותו מקום – מסתירים רק את התוכן, כך שהפס העליון לא משנה גובה
    function setAnnouncement(r) {
        const box = $('completionAnnouncement');
        if (!box) return;
        const text = box.querySelector('.completion-announcement span');
        if (text && r.text) text.textContent = r.text;
        box.style.visibility = r.show ? 'visible' : 'hidden';
        if (user) saveSession(Object.assign({}, user, { announcement: { show: !!r.show, text: r.text || '' } }));
    }
    window.dismissCompletionAnnouncement = async function () {
        const box = $('completionAnnouncement');
        if (box) box.style.visibility = 'hidden';
        if (user) saveSession(Object.assign({}, user, { announcement: { show: false, text: (savedAnnouncement() || {}).text || '' } }));
        try { await call('POST', 'announcement/dismiss', null, 8000); } catch (e) { /* ignore */ }
    };
    window.showCompletionAnnouncement = async function () {
        try { setAnnouncement(await call('POST', 'announcement/restore', null, 8000)); } catch (e) { /* ignore */ }
    };

    function resetButton() {
        const btn = $('loginBtn');
        btn.disabled = false;
        btn.innerHTML = '<span>כניסה</span><i class="fa fa-arrow-left"></i>';
    }

    async function logout() {
        try { await call('POST', 'auth/logout', null, 8000); } catch (e) { /* ignore */ }
        clearSession();
        location.reload();
    }

    // ===== כניסה עם Google =====
    // הכפתור הרשמי של Google; אחרי בחירת חשבון השרת בודק שיש משתמש פעיל עם אותו מייל
    // ההודעה לנבחנים במסך הכניסה – נשלטת מהגדרות הניהול
    function applyStudentNote(n) {
        const a = document.querySelector('.lg-student');
        if (!a) return;
        if (!n || (!n.title && !n.text)) { a.style.display = 'none'; return; }
        const esc = (t) => String(t || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
        a.href = /^(https:\/\/|\/)/.test(n.url || '') ? n.url : '/masechet/personal';
        const sp = a.querySelector('span');
        if (sp) sp.innerHTML = `${n.title ? `<b>${esc(n.title)}</b> ` : ''}${esc(n.text)}`;
        a.style.display = '';
    }
    async function setupGoogle(showError) {
        let clientId;
        let opts;
        try { opts = await call('GET', 'auth/options', null, 8000); } catch (e) { return; }
        applyStudentNote(opts.student_note);
        clientId = opts.google_client_id;
        if (!clientId) return;
        await new Promise((resolve, reject) => {
            const s = document.createElement('script');
            s.src = 'https://accounts.google.com/gsi/client?hl=he';
            s.async = true;
            s.onload = resolve;
            s.onerror = reject;
            document.head.appendChild(s);
        }).catch(() => null);
        if (!window.google || !google.accounts || !google.accounts.id) return;
        google.accounts.id.initialize({
            client_id: clientId,
            ux_mode: 'popup',
            callback: async (resp) => {
                $('loginError').classList.add('hidden');
                try { finish((await call('POST', 'auth/google', { credential: resp.credential })).user); }
                catch (e) { showError(e.message); }
            },
        });
        const slot = $('googleSlot');
        google.accounts.id.renderButton(slot, { theme: 'outline', size: 'large', text: 'continue_with', shape: 'pill', locale: 'he', width: Math.min(360, slot.clientWidth || 320) });
        slot.classList.remove('hidden');
        $('googleOr').classList.remove('hidden');
    }

    function setupLogin() {
        const pass = $('passwordInput'), btn = $('loginBtn'), msg = $('authMessage');
        const showError = (text) => { $('loginErrorText').textContent = text; $('loginError').classList.remove('hidden'); };
        $('lgCancel').onclick = closePasswordLogin;

        // הצגת סיסמה + Caps Lock
        $('lgEye').onclick = () => {
            const show = pass.type === 'password';
            pass.type = show ? 'text' : 'password';
            $('lgEye').innerHTML = `<i class="fa ${show ? 'fa-eye-slash' : 'fa-eye'}"></i>`;
            pass.focus();
        };
        const caps = (e) => { if (e.getModifierState) $('lgCaps').classList.toggle('hidden', !e.getModifierState('CapsLock')); };
        pass.addEventListener('keydown', caps);
        pass.addEventListener('keyup', caps);

        // כניסה בסיסמה
        $('loginForm').onsubmit = async (e) => {
            e.preventDefault();
            $('loginError').classList.add('hidden');
            if (!pass.value) return showError('יש להזין סיסמה');
            btn.disabled = true;
            btn.innerHTML = '<i class="fa fa-spinner fa-spin"></i><span>מאמת...</span>';
            try {
                const r = await call('POST', 'auth/login', { password: pass.value });
                finish(r.user);
            } catch (er) {
                showError(er.message);
                resetButton();
                pass.select();
            }
        };

        // כניסה שמורה בזיכרון — האתר נפתח מיד, והכניסה נבדקת מול השרת ברקע.
        // אם היא כבר לא תקפה – חוזרים למסך הכניסה.
        let saved = null;
        try { saved = JSON.parse(store.get(USER_KEY) || 'null'); } catch (e) { /* ignore */ }
        if (saved) {
            finish(saved);
            call('GET', 'auth/me', null, 8000)
                .then((r) => finish(r.user))
                .catch((e) => { if (e.status === 401) showLoginAgain('הכניסה פגה — הזינו סיסמה'); });
            setupGoogle(showError);
            return;
        }

        // אין כניסה שמורה: הטופס פתוח מיד, ובדיקת ה-IP רצה במקביל.
        // כניסה אוטומטית לפי IP — רק אם עוד לא התחילו להקליד.
        document.body.classList.add('ms-locked');
        pass.focus();
        const typing = () => pass.value || !btn.querySelector('.fa-arrow-left');
        (async () => {
            // חיבור קיים בעוגייה (למשל אחרי ניקוי הזיכרון בדפדפן)
            try { return finish((await call('GET', 'auth/me', null, 8000)).user); } catch (e) { /* לא מחובר */ }
            try {
                const r = await call('POST', 'auth/login', {}, 8000);
                if (r.authorized && !typing()) return finish(r.user);
                if (!done) msg.innerHTML = '<i class="fa fa-lock"></i>כתובת ה-IP אינה מורשית — הזינו סיסמה';
            } catch (e) {
                if (!done) msg.innerHTML = '<i class="fa fa-lock"></i>הזינו סיסמה';
            }
        })();

        setupGoogle(showError);
    }

    // כניסה שפגה באמצע העבודה → חוזרים למסך הכניסה
    window.fetch = async (input, init) => {
        const res = await rawFetch(input, init);
        const url = typeof input === 'string' ? input : input && input.url;
        if (res.status === 401 && done && url && url.includes('/masechet/api/') && !url.includes('/masechet/api/auth/')) {
            showLoginAgain('הכניסה פגה — הזינו סיסמה');
        }
        return res;
    };


    // חסימות נטפרי: מזוהות ומדווחות ב-netfree-watch.js (נטען לפני הקובץ הזה)

    // הגיעו בלחיצה מהאזור האישי של SMT (smti.uk/my): מחליפים אישור חתום בחיבור רגיל. לא הצליח? נשארים במסך הכניסה הרגיל
    async function smtEnter(project, exchange) {
      if (location.hash !== '#smt') return;
      history.replaceState(null, '', location.pathname + location.search);
      try {
        const r = await fetch('/my/api/pass', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ to: project }), signal: AbortSignal.timeout(8000) });
        const { pass } = await r.json();
        if (pass) await exchange(pass);
      } catch (e) { /* מסך הכניסה הרגיל */ }
    }
    const enterFromSmt = () => smtEnter('masechet', async (credential) => saveSession((await call('POST', 'auth/google', { credential })).user));
    const startLogin = () => (location.hash === '#smt' ? enterFromSmt().then(setupLogin) : setupLogin());

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', startLogin);
    else startLogin();

    return {
        ready: () => readyPromise,
        user: () => user,
        can,
        logout,
    };
})();
