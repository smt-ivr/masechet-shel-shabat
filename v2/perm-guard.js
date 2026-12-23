// ============================================================
//  perm-guard.js — הרשאות באתר (חדש וישן)
//  1. כפתור שאין למשתמש הרשאה אליו – מוצג מושבת עם מנעול, ולחיצה עליו מציגה הודעה
//     (או מוסתר לגמרי – לפי ההגדרה בניהול).
//  2. כל חסימה של השרת (403) מוצגת כהודעה – גם באתר הישן.
//  3. ההודעה על כניסה מוגבלת ("נכנסתם עם X – לכל ההרשאות התחברו עם Y"), כולל אופן הסגירה.
//  השרת חוסם כל פעולה ממילא – כאן רק התצוגה.
// ============================================================
(function () {
    if (window.MsPermGuard) return;

    // כפתור → ההרשאות (מספיקה אחת מהן) ושם הפעולה להודעה
    var RULES = [
        { sel: '.main-nav-btn[data-target="view-exams"]', perms: ['exams_view'], noHide: true },
        { sel: '.main-nav-btn[data-target="view-clients"]', perms: ['clients_view'], noHide: true },
        { sel: '[onclick*="LotteryManager.open()"]', perms: ['lottery_view', 'lottery_manage'] },
        { sel: '[onclick*="CloseExamManager"]', perms: ['exams_close'] },
        { sel: '#btnManageQuestions, #openAddQuestionBtn, #saveQuestionsBtn, #saveNewQuestionBtn, #confirmReplaceFileBtn, [onclick*="openReplaceModal"]', perms: ['exams_questions'] },
        { sel: '#saveYemotBtn', perms: ['clients_edit', 'clients_status', 'clients_add', 'clients_delete'] },
        { sel: '#saveNedarimBtn', perms: ['clients_edit', 'clients_add'] },
        { sel: '#openAddCardBtn, #saveNewCardBtn', perms: ['nedarim_cards'] },
        { sel: '#openAddTlushBtn, #saveNewTlushBtn', perms: ['nedarim_load'] },
        { sel: '[onclick*="prikTlush"]', perms: ['nedarim_unload'] },
        { sel: 'a[href="/masechet/old/"]', perms: ['old_site'] },
        { sel: '#openPersonalAreaBtn', perms: ['clients_view'] },
        { sel: '.main-nav-btn[data-target="view-requests"]', perms: ['clients_view'], noHide: true },
        { sel: '.lot-need-manage', perms: ['lottery_manage'] },
        { sel: '.lot-need-charge', perms: ['lottery_load'] },
        { sel: '#msBulkBar [data-act="status"]', perms: ['clients_status'] },
        { sel: '.td-status', perms: ['clients_status'], noHide: true, quiet: true },
    ];

    var user = null;
    var site = 'new';
    var closedNow = false;   // סגירה "עד רענון הדף"
    var started = false;

    var METHOD_NAMES = { password: 'סיסמה', ip: 'כתובת IP', google: 'Google' };

    function has(p) {
        if (!user) return true; // לפני שיש משתמש – לא נועלים כלום
        var list = user.detailed_permissions;
        if (!Array.isArray(list)) return true;
        return list.indexOf('admin') >= 0 || list.indexOf(p) >= 0;
    }
    function hasAny(perms) { for (var i = 0; i < perms.length; i++) if (has(perms[i])) return true; return false; }
    function mode() { return (user && user.ui && user.ui.no_perm_mode) || 'disable'; }
    function permName(p) { return (user && user.ui && user.ui.perm_names && user.ui.perm_names[p]) || 'פעולה זו'; }
    function fill(t, vars) { return String(t || '').replace(/\{([^}]+)\}/g, function (m, k) { return vars[k] != null ? vars[k] : m; }); }

    // ===== עיצוב =====
    function injectStyle() {
        if (document.getElementById('msPermGuardStyle')) return;
        var st = document.createElement('style');
        st.id = 'msPermGuardStyle';
        st.textContent = [
            '.ms-perm-locked { opacity: .5 !important; cursor: not-allowed !important; filter: grayscale(.5); }',
            '.ms-perm-locked:not(.td-status)::after { content: "\\f023"; font-family: FontAwesome; font-weight: normal; margin-right: 6px; font-size: .85em; }',
            '.ms-perm-locked.td-status::after { content: none; }',
            '.ms-perm-hidden { display: none !important; }',
            '#msPermToast { position: fixed; bottom: 22px; left: 50%; transform: translateX(-50%) translateY(20px); opacity: 0; transition: opacity .2s, transform .2s;',
            '  z-index: 100000; background: #1f2937; color: #fff; border-radius: 12px; padding: 12px 16px; box-shadow: 0 12px 34px rgba(0,0,0,.3);',
            '  display: flex; align-items: center; gap: 10px; flex-wrap: wrap; justify-content: center; max-width: min(560px, calc(100vw - 32px)); font-size: .95rem; direction: rtl; font-family: inherit; }',
            '#msPermToast.show { opacity: 1; transform: translateX(-50%) translateY(0); }',
            '#msPermToast .fa-lock { color: #fbbf24; }',
            '#msPermToast small { display: block; color: #d1d5db; font-size: .85rem; margin-top: 2px; }',
            '#msPermToast button { background: #fbbf24; color: #1f2937; border: none; border-radius: 7px; padding: 5px 12px; font: inherit; font-size: .85rem; font-weight: 600; cursor: pointer; }',
            '#msPermToast button[data-x] { background: none; color: #9ca3af; padding: 2px 6px; font-size: 1rem; }',
            '#msLimitedBar { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; justify-content: center; background: #fff4d6; color: #5c3d00;',
            '  border-bottom: 1px solid #f1d38a; padding: 8px 16px; font-size: .92rem; direction: rtl; font-family: inherit; }',
            '#msLimitedBar [data-login] { background: #8a5a00; color: #fff; border: none; padding: 4px 12px; border-radius: 6px; font: inherit; font-size: .85rem; cursor: pointer; }',
            '#msLimitedBar [data-close] { background: none; border: none; color: #8a5a00; font-size: 1.1rem; cursor: pointer; }',
        ].join('\n');
        (document.head || document.documentElement).appendChild(st);
    }

    // ===== התחברות בדרך אחרת =====
    function betterLogin() {
        if (site === 'new' && typeof window.msOpenBetterLogin === 'function') return window.msOpenBetterLogin();
        location.href = '/masechet/#ms-login';
    }
    function betterName() {
        var b = (user && user.limited && user.limited.better) || [];
        return b.map(function (m) { return METHOD_NAMES[m]; }).filter(Boolean).join(' או ');
    }

    // ===== הודעה קופצת =====
    var toastTimer = null;
    function toast(text, perms) {
        injectStyle();
        var t = document.getElementById('msPermToast');
        if (!t) {
            t = document.createElement('div');
            t.id = 'msPermToast';
            t.setAttribute('role', 'alert');
            document.body.appendChild(t);
        }
        t.innerHTML = '<i class="fa fa-lock"></i><div data-body></div>';
        var body = t.querySelector('[data-body]');
        body.appendChild(document.createTextNode(text));
        // ההרשאה תתקבל בכניסה בדרך אחרת?
        var lim = user && user.limited;
        var gain = (lim && lim.gain) || [];
        var helps = lim && (!perms || !perms.length || perms.some(function (p) { return gain.indexOf(p) >= 0; }));
        if (helps && betterName()) {
            var sm = document.createElement('small');
            sm.textContent = 'כדי לקבל הרשאה זו יש להתחבר עם ' + betterName();
            body.appendChild(sm);
            var b = document.createElement('button');
            b.type = 'button';
            b.textContent = 'התחברות עם ' + betterName();
            b.onclick = function () { hideToast(); betterLogin(); };
            t.appendChild(b);
        }
        var x = document.createElement('button');
        x.type = 'button'; x.setAttribute('data-x', ''); x.title = 'סגירה';
        x.innerHTML = '<i class="fa fa-times"></i>';
        x.onclick = hideToast;
        t.appendChild(x);
        // מציגים אחרי ציור – כדי שהמעבר יעבוד
        requestAnimationFrame(function () { t.classList.add('show'); });
        clearTimeout(toastTimer);
        toastTimer = setTimeout(hideToast, 6000);
    }
    function hideToast() {
        var t = document.getElementById('msPermToast');
        if (t) t.classList.remove('show');
    }
    function noPermText(perms) {
        var tpl = (user && user.ui && user.ui.no_perm_text) || 'אין לכם הרשאה ל{פעולה}';
        return fill(tpl, { 'פעולה': permName(perms[0]), 'הרשאה': permName(perms[0]) });
    }

    // ===== נעילת כפתורים =====
    function ruleFor(el) {
        for (var i = 0; i < RULES.length; i++) {
            var r = RULES[i];
            if (el.closest && el.closest(r.sel) && !hasAny(r.perms)) return r;
        }
        return null;
    }
    function apply() {
        if (!document.body) return;
        var hide = mode() === 'hide';
        RULES.forEach(function (r) {
            var ok = hasAny(r.perms);
            var els = document.querySelectorAll(r.sel);
            for (var i = 0; i < els.length; i++) {
                var el = els[i];
                var lockIt = !ok && !(hide && !r.noHide);
                var hideIt = !ok && hide && !r.noHide;
                el.classList.toggle('ms-perm-locked', lockIt);
                el.classList.toggle('ms-perm-hidden', hideIt);
                if (lockIt && !r.quiet) {
                    if (!el.hasAttribute('data-ms-title')) el.setAttribute('data-ms-title', el.getAttribute('title') || '');
                    el.setAttribute('title', noPermText(r.perms));
                    el.setAttribute('aria-disabled', 'true');
                } else if (el.hasAttribute('data-ms-title')) {
                    var old = el.getAttribute('data-ms-title');
                    if (old) el.setAttribute('title', old); else el.removeAttribute('title');
                    el.removeAttribute('data-ms-title');
                    el.removeAttribute('aria-disabled');
                }
            }
        });
    }
    var pending = false;
    function schedule() {
        if (pending) return;
        pending = true;
        requestAnimationFrame(function () { pending = false; apply(); });
    }

    // לחיצה על כפתור נעול – לפני שהקוד של האתר מקבל אותה
    function onClick(e) {
        if (!user) return;
        var r = ruleFor(e.target);
        if (!r) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        toast(noPermText(r.perms), r.perms);
    }

    // ===== חסימה מהשרת (403) – מוצגת כהודעה =====
    function wrapFetch() {
        if (!window.fetch || window.fetch.__msGuard) return;
        var orig = window.fetch;
        var wrapped = function (input, init) {
            var url = typeof input === 'string' ? input : (input && input.url) || '';
            return orig.apply(window, arguments).then(function (res) {
                if (res.status === 403 && /\/masechet\/api\//.test(new URL(url, location.href).pathname)) {
                    res.clone().json().then(function (j) {
                        if (j && j.error && j.error.code === 'forbidden') toast(j.error.message || 'אין הרשאה לפעולה זו', null);
                    }).catch(function () {});
                }
                return res;
            });
        };
        wrapped.__msGuard = true;
        window.fetch = wrapped;
    }

    // ===== הודעה על כניסה מוגבלת =====
    var CLOSED_KEY = 'ms_limited_closed';
    function isClosed(lim) {
        if (lim.dismiss === 'never') return false;
        if (closedNow) return true;
        if (lim.dismiss === 'login') return !!lim.dismissed;
        if (lim.dismiss === 'tab') {
            try { return sessionStorage.getItem(CLOSED_KEY) === lim.text; } catch (e) { return false; }
        }
        return false; // reload – רק בזיכרון
    }
    function closeBar(bar, lim) {
        closedNow = true;
        bar.style.display = 'none';
        if (lim.dismiss === 'tab') { try { sessionStorage.setItem(CLOSED_KEY, lim.text); } catch (e) {} }
        if (lim.dismiss === 'login') {
            lim.dismissed = true;
            fetch('/masechet/api/auth/limited-dismiss', { method: 'POST', credentials: 'same-origin' }).catch(function () {});
            // הכניסה השמורה באתר החדש – שלא תחזור עד שהשרת יענה
            try {
                var s = JSON.parse(localStorage.getItem('ms_user') || 'null');
                if (s && s.limited) { s.limited.dismissed = true; localStorage.setItem('ms_user', JSON.stringify(s)); }
            } catch (e) {}
        }
    }
    function renderBar() {
        var lim = user && user.limited;
        var bar = document.getElementById('msLimitedBar');
        var show = lim && lim.text && (!lim.sites || lim.sites === 'both' || lim.sites === site) && !isClosed(lim);
        if (!show) { if (bar) bar.style.display = 'none'; return; }
        if (!document.body) return;
        injectStyle();
        if (!bar) {
            bar = document.createElement('div');
            bar.id = 'msLimitedBar';
            bar.innerHTML = '<i class="fa fa-lock"></i> <span data-t></span><button type="button" data-login></button>'
                + '<button type="button" data-close title="סגירה"><i class="fa fa-times"></i></button>';
            var header = document.querySelector('header');
            if (header && header.parentNode) header.parentNode.insertBefore(bar, header.nextSibling);
            else document.body.insertBefore(bar, document.body.firstChild);
            bar.querySelector('[data-login]').onclick = betterLogin;
        }
        bar.querySelector('[data-t]').textContent = lim.text;
        var btn = bar.querySelector('[data-login]');
        var better = (lim.better || [])[0];
        if (lim.button) {
            btn.innerHTML = '<i class="fa fa-' + (better === 'google' ? 'google' : 'key') + '"></i> ';
            btn.appendChild(document.createTextNode(lim.button));
            btn.style.display = '';
        } else {
            btn.style.display = 'none';
        }
        var x = bar.querySelector('[data-close]');
        x.style.display = lim.dismiss === 'never' ? 'none' : '';
        x.onclick = function () { closeBar(bar, lim); };
        bar.style.display = 'flex';
    }

    function start() {
        if (started || !document.body) return;
        started = true;
        injectStyle();
        document.addEventListener('click', onClick, true);
        new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true });
        apply();
        renderBar();
    }

    window.MsPermGuard = {
        has: has,
        hasAny: hasAny,
        toast: toast,
        setUser: function (u) {
            user = u || null;
            if (document.body) { start(); apply(); renderBar(); }
        },
        // האתר הישן: טוענים את המשתמש מהשרת
        init: function (opts) {
            site = (opts && opts.site) || 'new';
            if (site === 'old') {
                fetch('/masechet/api/auth/me', { credentials: 'same-origin' })
                    .then(function (r) { return r.json(); })
                    .then(function (j) { if (j && j.ok) window.MsPermGuard.setUser(j.data.user); })
                    .catch(function () {});
            }
            if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
            else start();
        },
    };

    wrapFetch();
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { if (user) start(); });
})();
