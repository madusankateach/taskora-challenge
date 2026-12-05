(() => {
    'use strict';

    const FIREBASE_CONFIG = {
        apiKey: "AIzaSyBAxDHE_Rw4h3dSjz8dOpdWTjgzsofr7r0",
        authDomain: "taskora-3b076.firebaseapp.com",
        databaseURL: "https://taskora-3b076-default-rtdb.asia-southeast1.firebasedatabase.app",
        projectId: "taskora-3b076",
        storageBucket: "taskora-3b076.firebasestorage.app",
        messagingSenderId: "964721609188",
        appId: "1:964721609188:web:01a77fcd63b270bb069ff1"
    };

    const LEDGER_KEY = 'taskora_battle_ledger_v2';
    const ACTIVE_CODE_KEY = 'taskora_active_battle_code_v2';
    const MINI_TASK_BATTLE_PTS = 10;

    let fb = null;
    let currentUid = null;
    let activeCode = localStorage.getItem(ACTIVE_CODE_KEY) || '';
    let activeRoom = null;
    let activeRoomUnsub = null;
    let lobbiesUnsub = null;
    let openLobbies = [];
    let uiTab = 'battle';      // 'battle' | 'lobbies' | 'history'
    let subMode = 'create';    // 'create' | 'join'
    let selectedMode = 'focus'; // 'focus' | 'focus_tasks'
    let selectedTaskId = '';
    let arenaOpen = false;
    let lastShownResultCode = '';
    let syncTimer = null;

    const getState = () => (typeof window.taskoraGetAppState === 'function' ? window.taskoraGetAppState() : window.appState);
    const esc = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;');
    const toast = (msg, type = 'info') => (typeof window.showToast === 'function' ? window.showToast(msg, type) : console.log('[Challenge]', msg));

    function getLedger() {
        try { return JSON.parse(localStorage.getItem(LEDGER_KEY) || '{}'); } catch { return {}; }
    }
    function setLedger(obj) {
        try { localStorage.setItem(LEDGER_KEY, JSON.stringify(obj)); } catch {}
    }

    function getPlayerIdentity() {
        const st = getState();
        const name = (st?.settings?.profileName || '').trim() || 'Player ' + String(currentUid || '0000').slice(-4).toUpperCase();
        const avatar = st?.settings?.profileAvatar || '';
        const pts = Number(st?.profile?.totalPoints) || 0;
        const level = typeof window.getLevelInfo === 'function' ? window.getLevelInfo(pts).level : 1;
        return { name, avatar, level };
    }

    function getDueEligibleTasks() {
        const st = getState();
        if (!st || !Array.isArray(st.tasks)) return [];
        return st.tasks.filter(t => {
            if (t.completed || t.isBattlePomodoro) return false;
            const daysLeft = typeof window.calculateDaysLeft === 'function' ? window.calculateDaysLeft(t.dueDate) : 0;
            const openMinis = (t.miniTasks || []).filter(m => !m.done);
            return daysLeft <= 0 && openMinis.length > 0;
        });
    }

    function getChallengeHistory() {
        const st = getState();
        if (!st || !Array.isArray(st.history)) return [];
        return st.history.filter(h => h.type === 'challenge').slice(0, 30);
    }

    function injectStyles() {
        if (document.getElementById('taskoraChallengeThemeStyle')) return;
        const style = document.createElement('style');
        style.id = 'taskoraChallengeThemeStyle';
        style.textContent = `
            #challengeModal {
                position: fixed !important;
                inset: 0 !important;
                z-index: 42 !important;
                display: none;
                flex-direction: column;
                background:
                    radial-gradient(60% 40% at 90% -5%, var(--accent-glow) 0%, transparent 70%),
                    radial-gradient(50% 35% at -10% 30%, rgba(34, 211, 238, 0.07) 0%, transparent 70%),
                    var(--bg-base) !important;
                color: #f1f5f9;
                overflow: hidden;
            }
            #challengeModal.open { display: flex !important; }

            .ch-topbar {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 12px;
                padding: calc(env(safe-area-inset-top, 0px) + 12px) 16px 10px;
                max-width: 42rem;
                width: 100%;
                margin: 0 auto;
                box-sizing: border-box;
                border-bottom: 1px solid rgba(255, 255, 255, 0.06);
                background: color-mix(in srgb, var(--bg-base) 82%, transparent);
                backdrop-filter: blur(20px);
                -webkit-backdrop-filter: blur(20px);
                flex-shrink: 0;
            }
            .ch-topbar-left { display: flex; align-items: center; gap: 12px; min-width: 0; }
            .ch-topbar-title { margin: 0; font-size: 20px; font-weight: 800; letter-spacing: -0.02em; color: #fff; line-height: 1.15; }
            .ch-topbar-sub { font-size: 11px; font-weight: 600; color: #8b97ad; display: flex; align-items: center; gap: 6px; }
            .ch-icon-btn {
                position: relative;
                width: 40px;
                height: 40px;
                border-radius: 14px;
                display: flex;
                align-items: center;
                justify-content: center;
                background: rgba(255, 255, 255, 0.05);
                border: 1px solid rgba(255, 255, 255, 0.08);
                color: #cbd5e1;
                flex-shrink: 0;
            }
            .ch-bell-badge {
                position: absolute;
                top: -4px;
                right: -4px;
                min-width: 18px;
                height: 18px;
                padding: 0 5px;
                border-radius: 99px;
                background: #f43f5e;
                color: #fff;
                font-size: 10px;
                font-weight: 800;
                display: flex;
                align-items: center;
                justify-content: center;
                border: 2px solid var(--bg-base);
            }
            .ch-bell-badge.hidden { display: none !important; }

            .ch-scroll {
                flex: 1;
                overflow-y: auto;
                -webkit-overflow-scrolling: touch;
                padding: 14px 16px calc(32px + env(safe-area-inset-bottom, 0px));
                max-width: 42rem;
                width: 100%;
                margin: 0 auto;
                box-sizing: border-box;
                space-y: 14px;
            }
            .ch-card {
                border-radius: 24px;
                padding: 16px;
                background: linear-gradient(160deg, rgba(26, 34, 56, 0.82), rgba(12, 17, 30, 0.96));
                border: 1px solid rgba(255, 255, 255, 0.08);
                box-shadow: 0 18px 38px -22px rgba(0, 0, 0, 0.85), inset 0 1px 0 rgba(255, 255, 255, 0.05);
                margin-bottom: 12px;
            }
            .ch-hero-card {
                border-radius: 28px;
                padding: 18px 16px;
                border: 1px solid rgba(255, 255, 255, 0.1);
                background:
                    radial-gradient(110% 90% at 0% 0%, var(--accent-glow), transparent 60%),
                    linear-gradient(165deg, rgba(28, 38, 68, 0.84), rgba(8, 12, 24, 0.96));
                box-shadow: 0 24px 48px -26px rgba(0, 0, 0, 0.85), inset 0 1px 0 rgba(255, 255, 255, 0.08);
                margin-bottom: 12px;
            }
            .ch-nav-tabs {
                display: grid;
                grid-template-columns: repeat(3, 1fr);
                gap: 4px;
                padding: 4px;
                border-radius: 18px;
                background: rgba(255, 255, 255, 0.04);
                border: 1px solid rgba(255, 255, 255, 0.07);
                margin-bottom: 14px;
            }
            .ch-nav-tabs button {
                padding: 9px 6px;
                border-radius: 14px;
                font-size: 12px;
                font-weight: 700;
                color: #8b97ad;
                display: flex;
                align-items: center;
                justify-content: center;
                gap: 6px;
            }
            .ch-nav-tabs button.on {
                color: #fff;
                background: linear-gradient(135deg, var(--accent-primary), color-mix(in srgb, var(--accent-primary) 55%, #22d3ee));
                box-shadow: 0 8px 18px -8px var(--accent-primary);
            }

            .ch-seg2 {
                display: grid;
                grid-template-columns: 1fr 1fr;
                gap: 6px;
                padding: 4px;
                border-radius: 16px;
                background: rgba(255, 255, 255, 0.05);
                border: 1px solid rgba(255, 255, 255, 0.06);
            }
            .ch-seg2 button {
                padding: 10px 8px;
                border-radius: 12px;
                font-size: 12px;
                font-weight: 700;
                color: #94a3b8;
                display: flex;
                align-items: center;
                justify-content: center;
                gap: 6px;
            }
            .ch-seg2 button.on {
                background: rgba(255, 255, 255, 0.1);
                color: #fff;
                border: 1px solid rgba(255, 255, 255, 0.1);
            }

            .ch-mode-grid {
                display: grid;
                grid-template-columns: 1fr 1fr;
                gap: 8px;
                margin-top: 10px;
            }
            .ch-mode-opt {
                text-align: left;
                padding: 12px;
                border-radius: 18px;
                background: rgba(255, 255, 255, 0.035);
                border: 1px solid rgba(255, 255, 255, 0.08);
                color: #cbd5e1;
            }
            .ch-mode-opt.on {
                background: color-mix(in srgb, var(--accent-primary) 16%, rgba(13, 18, 32, 0.9));
                border-color: var(--accent-primary);
                box-shadow: 0 0 0 1px var(--accent-glow);
                color: #fff;
            }
            .ch-mode-opt i { font-size: 15px; color: var(--accent-primary); margin-bottom: 6px; display: block; }
            .ch-mode-opt b { display: block; font-size: 12.5px; font-weight: 800; }
            .ch-mode-opt span { display: block; font-size: 10.5px; color: #8b97ad; margin-top: 2px; }

            .ch-lbl { display: block; font-size: 11px; font-weight: 700; color: #8b97ad; margin: 12px 2px 6px; }
            .ch-field {
                width: 100%;
                box-sizing: border-box;
                padding: 12px 14px;
                border-radius: 16px !important;
                background: rgba(255, 255, 255, 0.06) !important;
                border: 1px solid rgba(255, 255, 255, 0.09) !important;
                color: #fff;
                font-size: 13.5px;
                font-weight: 600;
            }
            .ch-btn-primary {
                width: 100%;
                margin-top: 14px;
                padding: 13px 16px;
                border-radius: 18px;
                font-size: 13.5px;
                font-weight: 800;
                color: #fff;
                background: linear-gradient(135deg, var(--accent-primary), color-mix(in srgb, var(--accent-primary) 55%, #22d3ee));
                box-shadow: 0 14px 28px -12px var(--accent-primary), inset 0 1px 0 rgba(255, 255, 255, 0.25);
                display: flex;
                align-items: center;
                justify-content: center;
                gap: 8px;
            }
            .ch-btn-primary:disabled { opacity: 0.45; box-shadow: none; }
            .ch-btn-ghost {
                width: 100%;
                padding: 11px 14px;
                border-radius: 16px;
                font-size: 12px;
                font-weight: 700;
                color: #cbd5e1;
                background: rgba(255, 255, 255, 0.05);
                border: 1px solid rgba(255, 255, 255, 0.09);
                display: flex;
                align-items: center;
                justify-content: center;
                gap: 7px;
            }
            .ch-btn-danger {
                color: #fda4af;
                background: rgba(244, 63, 94, 0.12);
                border-color: rgba(244, 63, 94, 0.28);
            }

            .ch-vs-grid {
                display: grid;
                grid-template-columns: 1fr 36px 1fr;
                gap: 8px;
                align-items: center;
                margin-top: 12px;
            }
            .ch-fighter {
                padding: 12px 8px;
                border-radius: 20px;
                background: rgba(255, 255, 255, 0.04);
                border: 1px solid rgba(255, 255, 255, 0.07);
                text-align: center;
                min-width: 0;
            }
            .ch-av {
                width: 44px;
                height: 44px;
                border-radius: 16px;
                margin: 0 auto 6px;
                display: grid;
                place-items: center;
                font-size: 16px;
                font-weight: 800;
                color: #fff;
                background: linear-gradient(135deg, var(--accent-primary), #22d3ee);
            }
            .ch-av.rival { background: linear-gradient(135deg, #334155, #6366f1); }
            .ch-vs-badge {
                width: 34px;
                height: 34px;
                border-radius: 50%;
                margin: 0 auto;
                display: grid;
                place-items: center;
                font-size: 11px;
                font-weight: 900;
                color: #fff;
                background: rgba(255, 255, 255, 0.08);
                border: 1px solid rgba(255, 255, 255, 0.12);
            }
            .ch-pbar { height: 6px; border-radius: 99px; background: rgba(255, 255, 255, 0.09); overflow: hidden; margin-top: 8px; }
            .ch-pbar i { display: block; height: 100%; border-radius: 99px; background: linear-gradient(90deg, var(--accent-primary), #22d3ee); transition: width 0.3s; }
            .ch-pbar.rival i { background: linear-gradient(90deg, #34d399, #22d3ee); }

            .ch-ring-wrap {
                position: relative;
                width: min(68vw, 250px);
                aspect-ratio: 1;
                margin: 14px auto;
                display: grid;
                place-items: center;
            }
            .ch-ring-wrap svg { position: absolute; inset: 0; width: 100%; height: 100%; transform: rotate(-90deg); }
            .ch-ring-track { fill: none; stroke: rgba(255, 255, 255, 0.08); stroke-width: 7; }
            .ch-ring-prog {
                fill: none;
                stroke: var(--accent-primary);
                stroke-width: 7;
                stroke-linecap: round;
                stroke-dasharray: 282.743;
                stroke-dashoffset: 0;
                transition: stroke-dashoffset 0.35s linear, stroke 0.25s;
            }
            .ch-ring-prog.break { stroke: #34d399; }
            .ch-ring-center { text-align: center; z-index: 1; }
            .ch-clock { font-size: clamp(32px, 9vw, 46px); font-weight: 800; color: #fff; letter-spacing: -0.03em; font-variant-numeric: tabular-nums; line-height: 1; }
            .ch-phase-pill {
                display: inline-flex;
                align-items: center;
                gap: 5px;
                padding: 4px 10px;
                border-radius: 99px;
                font-size: 10px;
                font-weight: 800;
                letter-spacing: 0.06em;
                text-transform: uppercase;
                background: color-mix(in srgb, var(--accent-primary) 18%, transparent);
                border: 1px solid color-mix(in srgb, var(--accent-primary) 35%, transparent);
                color: #c7d2fe;
                margin-bottom: 6px;
            }
            .ch-phase-pill.break {
                background: rgba(16, 185, 129, 0.16);
                border-color: rgba(52, 211, 153, 0.35);
                color: #6ee7b7;
            }

            .ch-pomo-bar {
                display: grid;
                grid-template-columns: 0.85fr 1.3fr 0.85fr;
                gap: 8px;
                margin-top: 10px;
            }
            .ch-pomo-btn {
                min-height: 56px;
                border-radius: 16px;
                display: flex;
                flex-direction: column;
                align-items: center;
                justify-content: center;
                gap: 4px;
                font-weight: 800;
                font-size: 11px;
                background: rgba(255, 255, 255, 0.06);
                border: 1px solid rgba(255, 255, 255, 0.09);
                color: #cbd5e1;
            }
            .ch-pomo-btn.main {
                background: linear-gradient(135deg, var(--accent-primary), color-mix(in srgb, var(--accent-primary) 55%, #22d3ee));
                border-color: transparent;
                color: #fff;
                box-shadow: 0 10px 22px -10px var(--accent-primary);
            }
            .ch-pomo-btn:disabled { opacity: 0.4; }

            .ch-code-box {
                font-size: 26px;
                font-weight: 800;
                letter-spacing: 0.28em;
                color: #fff;
                text-align: center;
                padding: 12px;
                border-radius: 16px;
                background: rgba(255, 255, 255, 0.05);
                border: 1px dashed rgba(255, 255, 255, 0.18);
                margin: 10px 0;
                font-variant-numeric: tabular-nums;
            }
            .ch-pill {
                display: inline-flex;
                align-items: center;
                gap: 5px;
                padding: 4px 10px;
                border-radius: 99px;
                font-size: 10.5px;
                font-weight: 700;
                background: rgba(255, 255, 255, 0.06);
                border: 1px solid rgba(255, 255, 255, 0.08);
                color: #cbd5e1;
            }
            .ch-pill.live { background: rgba(16, 185, 129, 0.14); border-color: rgba(52, 211, 153, 0.3); color: #6ee7b7; }
            .ch-pill.pts { background: rgba(245, 158, 11, 0.14); border-color: rgba(251, 191, 36, 0.3); color: #fbbf24; }
            .ch-mini-row {
                display: flex;
                align-items: center;
                gap: 10px;
                padding: 10px 12px;
                border-radius: 14px;
                background: rgba(255, 255, 255, 0.04);
                border: 1px solid rgba(255, 255, 255, 0.06);
                margin-top: 6px;
            }
            .ch-result-overlay {
                position: fixed;
                inset: 0;
                z-index: 60;
                display: flex;
                align-items: center;
                justify-content: center;
                padding: 20px;
                background: rgba(2, 4, 10, 0.82);
                backdrop-filter: blur(14px);
            }
            .ch-result-box {
                width: 100%;
                max-width: 360px;
                border-radius: 28px;
                padding: 24px 20px;
                text-align: center;
                border: 1px solid rgba(255, 255, 255, 0.12);
                background:
                    radial-gradient(90% 60% at 50% 0%, var(--accent-glow), transparent 75%),
                    linear-gradient(165deg, #162038, #080c18);
                box-shadow: 0 28px 70px rgba(0, 0, 0, 0.8);
            }
        `;
        document.head.appendChild(style);
    }

    function ensureDom() {
        injectStyles();
        let modal = document.getElementById('challengeModal');
        if (!modal) {
            modal = document.createElement('div');
            modal.id = 'challengeModal';
            document.body.appendChild(modal);
        }
        if (!modal.dataset.built) {
            modal.dataset.built = '1';
            modal.innerHTML = `
                <div class="ch-topbar">
                    <div class="ch-topbar-left">
                        <button type="button" class="td-back" onclick="closeChallenges()" aria-label="Back">
                            <i class="fa-solid fa-chevron-left"></i>
                        </button>
                        <div>
                            <div class="ch-topbar-sub" id="chSubStatus"><span class="ch-live-dot"></span><span>Focus Battle</span></div>
                            <h2 class="ch-topbar-title" id="chMainTitle">Challenge</h2>
                        </div>
                    </div>
                    <div class="flex items-center gap-2 shrink-0">
                        <button type="button" class="ch-icon-btn" id="chBellBtn" onclick="openNotifModal()" aria-label="Notifications">
                            <i class="fa-regular fa-bell text-xs"></i>
                            <span id="chBellBadge" class="ch-bell-badge hidden">0</span>
                        </button>
                    </div>
                </div>
                <div class="ch-scroll" id="challengeBody"></div>
                <div id="challengeResultMount"></div>
            `;
        }
        syncNotificationBell();
    }

    function syncNotificationBell() {
        const badge = document.getElementById('chBellBadge');
        if (!badge) return;
        const st = getState();
        const unread = (st?.notifications || []).filter(n => !n.read).length;
        badge.textContent = unread > 9 ? '9+' : String(unread);
        badge.classList.toggle('hidden', unread === 0);
    }

    if (typeof window.updateBellBadge === 'function' && !window.updateBellBadge.__chHooked) {
        const origBadge = window.updateBellBadge;
        window.updateBellBadge = function () {
            origBadge.apply(this, arguments);
            syncNotificationBell();
        };
        window.updateBellBadge.__chHooked = true;
    }

    async function ensureFirebase() {
        if (fb && currentUid) return fb;
        const [appMod, authMod, dbMod] = await Promise.all([
            import('https://www.gstatic.com/firebasejs/13.3.0/firebase-app.js'),
            import('https://www.gstatic.com/firebasejs/13.3.0/firebase-auth.js'),
            import('https://www.gstatic.com/firebasejs/13.3.0/firebase-database.js')
        ]);
        const app = appMod.getApps().length ? appMod.getApp() : appMod.initializeApp(FIREBASE_CONFIG);
        const auth = authMod.getAuth(app);
        const db = dbMod.getDatabase(app);

        if (!auth.currentUser) {
            const cred = await authMod.signInAnonymously(auth);
            currentUid = cred.user.uid;
        } else {
            currentUid = auth.currentUser.uid;
        }
        fb = { db, ...dbMod };
        return fb;
    }

    function generateRoomCode() {
        const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
        let out = '';
        for (let i = 0; i < 6; i++) out += chars[Math.floor(Math.random() * chars.length)];
        return out;
    }

    function getPlayerMetrics(ch, player) {
        if (!player) return { focusMs: 0, miniDone: 0, battleScore: 0, pct: 0 };
        const goalMs = Math.max(1, Number(ch.goalMinutes || 25)) * 60000;
        let focusMs = Number(player.elapsedMs || 0);
        if (player.runningSince && ch.status === 'active') {
            focusMs += Math.max(0, Date.now() - Number(player.runningSince));
        }
        focusMs = Math.min(goalMs, focusMs);
        const focusMin = Math.floor(focusMs / 60000);
        const miniDone = Number(player.miniTasksDone || 0);
        const battleScore = ch.mode === 'focus_tasks'
            ? focusMin + (miniDone * MINI_TASK_BATTLE_PTS)
            : focusMin;
        const pct = Math.min(100, Math.round((focusMs / goalMs) * 100));
        return { focusMs, focusMin, miniDone, battleScore, pct };
    }

    function applyStakeIfNeeded(code, stake) {
        const amount = Math.max(0, Number(stake) || 0);
        if (!amount) return true;
        const ledger = getLedger();
        if (ledger[code]?.staked) return true;
        const st = getState();
        if (!st || (Number(st.profile.totalPoints) || 0) < amount) {
            toast(`Need ${amount} PTS to join`, 'penalty');
            return false;
        }
        st.profile.totalPoints = Math.max(0, st.profile.totalPoints - amount);
        ledger[code] = { ...(ledger[code] || {}), staked: amount };
        setLedger(ledger);
        window.taskoraLogChallengePoints?.(-amount, `Battle #${code}`, 'Entry stake');
        window.saveStateToStorage?.();
        window.renderDashboardCard?.();
        return true;
    }

    function refundStakeIfNeeded(code) {
        const ledger = getLedger();
        const entry = ledger[code];
        if (!entry || !entry.staked || entry.settled) return;
        const st = getState();
        if (st) {
            st.profile.totalPoints = (Number(st.profile.totalPoints) || 0) + entry.staked;
            window.taskoraLogChallengePoints?.(entry.staked, `Battle #${code}`, 'Stake refunded');
            window.saveStateToStorage?.();
            window.renderDashboardCard?.();
        }
        entry.settled = true;
        setLedger(ledger);
    }

    function settleMatchResult(ch) {
        if (!ch || ch.status !== 'completed' || !currentUid) return;
        const ledger = getLedger();
        const entry = ledger[ch.code] || {};
        const stake = Number(ch.stake) || 0;
        const players = ch.players || {};
        const uids = Object.keys(players);
        const me = players[currentUid];
        const rivalUid = uids.find(u => u !== currentUid);
        const rival = rivalUid ? players[rivalUid] : null;
        if (!me) return;

        const myM = getPlayerMetrics(ch, me);
        const rvM = getPlayerMetrics(ch, rival);
        const isTie = myM.battleScore === rvM.battleScore;
        const iWon = !isTie && myM.battleScore > rvM.battleScore;

        if (!entry.settled) {
            const st = getState();
            const payout = isTie ? stake : (iWon ? stake * 2 : 0);
            if (st && payout > 0) {
                st.profile.totalPoints = (Number(st.profile.totalPoints) || 0) + payout;
                window.taskoraLogChallengePoints?.(
                    payout,
                    `Battle #${ch.code}`,
                    isTie ? 'Draw refund' : 'Victory reward'
                );
                window.saveStateToStorage?.();
                window.renderDashboardCard?.();
            }
            window.taskoraAddNotification?.(
                'challenge',
                isTie ? 'Battle ended in a tie' : (iWon ? 'Battle victory!' : 'Battle finished'),
                isTie
                    ? `Match #${ch.code} tied (${myM.battleScore} pts). Stake returned.`
                    : iWon
                        ? `You won Battle #${ch.code} (${myM.battleScore} vs ${rvM.battleScore})!`
                        : `Rival won Battle #${ch.code} (${rvM.battleScore} vs ${myM.battleScore}).`,
                'challenge'
            );
            ledger[ch.code] = { ...entry, settled: true, iWon, isTie, payout };
            setLedger(ledger);
        }

        if (lastShownResultCode !== ch.code) {
            lastShownResultCode = ch.code;
            const snap = window.taskoraGetBattlePomodoroSnapshot?.();
            if (snap?.task?.id) window.taskoraStopBattlePomodoroForResult?.(snap.task.id);
            renderResultModal(ch, myM, rvM, ledger[ch.code]);
        }
    }

    function renderResultModal(ch, myM, rvM, settlement) {
        const mount = document.getElementById('challengeResultMount');
        if (!mount) return;
        const { iWon, isTie, payout } = settlement || {};
        const title = isTie ? 'Draw Match' : iWon ? 'Victory!' : 'Defeat';
        const icon = isTie ? 'fa-handshake' : iWon ? 'fa-trophy' : 'fa-shield-halved';
        const badgeColor = isTie ? '#22d3ee' : iWon ? '#34d399' : '#f43f5e';
        mount.innerHTML = `
            <div class="ch-result-overlay" onclick="if(event.target===this) window.chDismissResult()">
                <div class="ch-result-box">
                    <div style="width:58px;height:58px;border-radius:20px;margin:0 auto 12px;display:grid;place-items:center;font-size:24px;color:${badgeColor};background:rgba(255,255,255,0.06);border:1px solid rgba(255,255,255,0.1)">
                        <i class="fa-solid ${icon}"></i>
                    </div>
                    <h3 style="margin:0;font-size:22px;font-weight:800;color:#fff">${title}</h3>
                    <div style="margin-top:6px;font-size:12px;color:#8b97ad">You ${myM.battleScore} pts · Rival ${rvM.battleScore} pts</div>
                    <div style="margin:14px 0;padding:12px;border-radius:16px;background:rgba(255,255,255,0.05);border:1px solid rgba(255,255,255,0.08)">
                        <div style="font-size:10px;text-transform:uppercase;letter-spacing:.08em;color:#8b97ad;font-weight:700">Reward</div>
                        <div style="font-size:20px;font-weight:800;color:#fbbf24;margin-top:2px">+${Number(payout) || 0} PTS</div>
                    </div>
                    <button type="button" class="ch-btn-primary" onclick="window.chLeaveRoom()">Done</button>
                </div>
            </div>
        `;
    }

    window.chDismissResult = () => {
        const mount = document.getElementById('challengeResultMount');
        if (mount) mount.innerHTML = '';
    };

    function subscribeRoom(code) {
        if (activeRoomUnsub) { activeRoomUnsub(); activeRoomUnsub = null; }
        activeCode = code;
        localStorage.setItem(ACTIVE_CODE_KEY, code);
        if (!fb) return;

        const roomRef = fb.ref(fb.db, `challenges/${code}`);
        activeRoomUnsub = fb.onValue(roomRef, (snap) => {
            const val = snap.val();
            if (!val) {
                activeRoom = null;
                activeCode = '';
                localStorage.removeItem(ACTIVE_CODE_KEY);
                arenaOpen = false;
                renderChallengeView();
                return;
            }
            activeRoom = val;
            if (val.status === 'active' && currentUid && val.players?.[currentUid]) {
                window.taskoraEnsureBattlePomodoro?.(val, val.players[currentUid]);
            }
            if (val.status === 'completed') {
                settleMatchResult(val);
            }
            renderChallengeView();
        }, (err) => {
            toast('Sync error: ' + err.message, 'penalty');
        });
    }

    function subscribeLobbies() {
        if (lobbiesUnsub || !fb) return;
        const listRef = fb.ref(fb.db, 'challenges');
        lobbiesUnsub = fb.onValue(listRef, (snap) => {
            const all = snap.val() || {};
            const now = Date.now();
            openLobbies = Object.values(all)
                .filter(r => r && r.status === 'waiting' && r.isPublic && Object.keys(r.players || {}).length < 2 && (now - Number(r.createdAt || 0)) < 6 * 3600000)
                .sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0));
            if (uiTab === 'lobbies') renderChallengeView();
        });
    }

    window.chCreateRoom = async () => {
        try {
            await ensureFirebase();
            const goalMinutes = Math.max(5, Math.min(240, Number(document.getElementById('chGoalInput')?.value) || 25));
            const stake = Math.max(0, Math.min(5000, Number(document.getElementById('chStakeInput')?.value) || 50));
            const isPublic = !!document.getElementById('chPublicInput')?.checked;

            if (selectedMode === 'focus_tasks' && !selectedTaskId) {
                const due = getDueEligibleTasks();
                if (!due.length) {
                    toast('Add mini-tasks to a due task first', 'penalty');
                    return;
                }
                selectedTaskId = due[0].id;
            }

            const code = generateRoomCode();
            if (!applyStakeIfNeeded(code, stake)) return;

            const me = getPlayerIdentity();
            const chosenTask = selectedMode === 'focus_tasks'
                ? getState()?.tasks?.find(t => t.id === selectedTaskId)
                : null;

            const roomData = {
                code,
                hostUid: currentUid,
                mode: selectedMode,
                goalMinutes,
                stake,
                isPublic,
                status: 'waiting',
                createdAt: Date.now(),
                players: {
                    [currentUid]: {
                        uid: currentUid,
                        name: me.name,
                        avatar: me.avatar,
                        level: me.level,
                        ready: true,
                        elapsedMs: 0,
                        runningSince: null,
                        miniTasksDone: 0,
                        taskId: chosenTask ? chosenTask.id : '',
                        taskTitle: chosenTask ? chosenTask.title : ''
                    }
                }
            };

            await fb.set(fb.ref(fb.db, `challenges/${code}`), roomData);
            subscribeRoom(code);
            toast(`Room ${code} created`, 'success');
        } catch (err) {
            toast(err.message || 'Could not create room', 'penalty');
        }
    };

    window.chJoinRoom = async (codeOverride) => {
        try {
            await ensureFirebase();
            const raw = codeOverride || document.getElementById('chJoinCodeInput')?.value || '';
            const code = String(raw).trim().toUpperCase();
            if (code.length < 4) { toast('Enter valid room code', 'penalty'); return; }

            const snap = await fb.get(fb.ref(fb.db, `challenges/${code}`));
            const room = snap.val();
            if (!room) { toast('Room not found', 'penalty'); return; }
            const players = room.players || {};
            if (!players[currentUid] && Object.keys(players).length >= 2) {
                toast('Room is full', 'penalty');
                return;
            }
            if (room.status === 'completed') { toast('Match already ended', 'penalty'); return; }

            if (room.mode === 'focus_tasks' && !players[currentUid]) {
                const due = getDueEligibleTasks();
                if (!due.length) {
                    toast('Mode 2 requires a due task with mini-tasks', 'penalty');
                    return;
                }
                if (!selectedTaskId || !due.some(t => t.id === selectedTaskId)) selectedTaskId = due[0].id;
            }

            if (!applyStakeIfNeeded(code, room.stake)) return;

            const me = getPlayerIdentity();
            const chosenTask = room.mode === 'focus_tasks'
                ? getState()?.tasks?.find(t => t.id === selectedTaskId)
                : null;

            const updates = {
                [`challenges/${code}/players/${currentUid}`]: players[currentUid] || {
                    uid: currentUid,
                    name: me.name,
                    avatar: me.avatar,
                    level: me.level,
                    ready: true,
                    elapsedMs: 0,
                    runningSince: null,
                    miniTasksDone: 0,
                    taskId: chosenTask ? chosenTask.id : '',
                    taskTitle: chosenTask ? chosenTask.title : ''
                }
            };
            if (room.status === 'waiting') {
                updates[`challenges/${code}/status`] = 'active';
                updates[`challenges/${code}/startedAt`] = Date.now();
            }

            await fb.update(fb.ref(fb.db), updates);
            uiTab = 'battle';
            arenaOpen = true;
            subscribeRoom(code);
        } catch (err) {
            toast(err.message || 'Join failed', 'penalty');
        }
    };

    window.chCancelWaiting = async () => {
        if (!activeRoom || !fb) return;
        const code = activeRoom.code;
        try {
            refundStakeIfNeeded(code);
            await fb.remove(fb.ref(fb.db, `challenges/${code}`));
            activeRoom = null;
            activeCode = '';
            localStorage.removeItem(ACTIVE_CODE_KEY);
            renderChallengeView();
            toast('Room cancelled', 'info');
        } catch (err) {
            toast(err.message, 'penalty');
        }
    };

    window.chLeaveRoom = () => {
        window.chDismissResult();
        const snap = window.taskoraGetBattlePomodoroSnapshot?.();
        if (snap?.task?.id) window.taskoraStopBattlePomodoroForResult?.(snap.task.id);
        if (activeRoomUnsub) { activeRoomUnsub(); activeRoomUnsub = null; }
        activeRoom = null;
        activeCode = '';
        arenaOpen = false;
        localStorage.removeItem(ACTIVE_CODE_KEY);
        renderChallengeView();
    };

    window.chToggleArenaTimer = async () => {
        if (!activeRoom || activeRoom.status !== 'active' || !fb || !currentUid) return;
        const me = activeRoom.players?.[currentUid];
        if (!me) return;
        const bTask = window.taskoraEnsureBattlePomodoro?.(activeRoom, me);
        if (!bTask) return;

        window.taskoraBattlePomodoroLocalToggle?.(bTask.id);
        const snap = window.taskoraGetBattlePomodoroSnapshot?.();
        const running = !!(snap?.timer && snap.timer.endsAt && snap.timer.phase === 'work');
        const doneMs = (Number(bTask.focus?.doneSec) || 0) * 1000;

        await fb.update(fb.ref(fb.db, `challenges/${activeRoom.code}/players/${currentUid}`), {
            elapsedMs: doneMs,
            runningSince: running ? Date.now() : null
        });
    };

    window.chRestartArenaPhase = () => {
        const snap = window.taskoraGetBattlePomodoroSnapshot?.();
        const st = getState();
        if (!snap?.task || !st?.focusTimer || st.focusTimer.taskId !== snap.task.id) return;
        const ft = st.focusTimer;
        ft.pausedLeft = ft.phaseMin * 60000;
        ft.endsAt = null;
        window.saveStateToStorage?.();
        window.taskoraRenderBattlePomodoroUI?.();
    };

    window.chSkipArenaPhase = async () => {
        const snap = window.taskoraGetBattlePomodoroSnapshot?.();
        const st = getState();
        if (!snap?.task || !st?.focusTimer || st.focusTimer.taskId !== snap.task.id) return;
        const ft = st.focusTimer;
        const f = snap.task.focus;
        if (ft.phase === 'work') {
            const long = ((f.sessions || 0) + 1) % f.every === 0;
            const bm = long ? f.longMin : f.shortMin;
            st.focusTimer = { taskId: snap.task.id, phase: long ? 'long' : 'short', phaseMin: bm, endsAt: null, pausedLeft: bm * 60000 };
        } else {
            const wm = f.workMin;
            st.focusTimer = { taskId: snap.task.id, phase: 'work', phaseMin: wm, endsAt: null, pausedLeft: wm * 60000 };
        }
        window.saveStateToStorage?.();
        if (activeRoom && fb && currentUid) {
            await fb.update(fb.ref(fb.db, `challenges/${activeRoom.code}/players/${currentUid}`), {
                elapsedMs: (Number(f.doneSec) || 0) * 1000,
                runningSince: null
            });
        }
        window.taskoraRenderBattlePomodoroUI?.();
    };

    window.chCompleteMiniTask = async (taskId, miniId) => {
        if (!activeRoom || activeRoom.status !== 'active' || !fb || !currentUid) return;
        const st = getState();
        const task = st?.tasks?.find(t => t.id === taskId);
        const mini = task?.miniTasks?.find(m => m.id === miniId);
        if (!task || !mini || mini.done) return;

        if (typeof window.toggleMiniTask === 'function') {
            window.toggleMiniTask(taskId, miniId);
        }
        const me = activeRoom.players?.[currentUid] || {};
        const nextCount = (Number(me.miniTasksDone) || 0) + 1;
        await fb.update(fb.ref(fb.db, `challenges/${activeRoom.code}/players/${currentUid}`), {
            miniTasksDone: nextCount
        });
        toast(`+${MINI_TASK_BATTLE_PTS} Battle PTS`, 'success');
    };

    window.chFinishBattle = async () => {
        if (!activeRoom || !fb || !currentUid) return;
        const snap = window.taskoraGetBattlePomodoroSnapshot?.();
        const doneMs = snap?.task?.focus ? (Number(snap.task.focus.doneSec) || 0) * 1000 : Number(activeRoom.players?.[currentUid]?.elapsedMs || 0);
        if (snap?.task?.id) window.taskoraStopBattlePomodoroForResult?.(snap.task.id);

        await fb.update(fb.ref(fb.db), {
            [`challenges/${activeRoom.code}/players/${currentUid}/elapsedMs`]: doneMs,
            [`challenges/${activeRoom.code}/players/${currentUid}/runningSince`]: null,
            [`challenges/${activeRoom.code}/status`]: 'completed',
            [`challenges/${activeRoom.code}/endedAt`]: Date.now()
        });
    };

    window.taskoraBattlePomodoroSync = async () => {
        if (!activeRoom || activeRoom.status !== 'active' || !fb || !currentUid) return;
        const snap = window.taskoraGetBattlePomodoroSnapshot?.();
        const doneMs = snap?.task?.focus ? (Number(snap.task.focus.doneSec) || 0) * 1000 : 0;
        await fb.update(fb.ref(fb.db, `challenges/${activeRoom.code}/players/${currentUid}`), {
            elapsedMs: doneMs,
            runningSince: null
        });
    };

    window.taskoraBattlePomodoroGoalComplete = () => {
        window.chFinishBattle();
    };

    window.taskoraRenderBattlePomodoroUI = () => {
        if (!activeRoom || !arenaOpen) return;
        const snap = window.taskoraGetBattlePomodoroSnapshot?.();
        const me = activeRoom.players?.[currentUid];
        const rivalUid = Object.keys(activeRoom.players || {}).find(u => u !== currentUid);
        const rival = rivalUid ? activeRoom.players[rivalUid] : null;
        if (!me) return;

        const ft = snap?.timer;
        const phase = ft ? ft.phase : 'work';
        const isBreak = phase !== 'work';
        const phaseTotalMs = (ft ? ft.phaseMin : (snap?.defaults?.work || 25)) * 60000;
        const leftMs = snap?.phaseLeft ?? phaseTotalMs;
        const running = !!(ft && ft.endsAt);

        const clockEl = document.getElementById('baClock');
        if (clockEl && typeof window.fmtClock === 'function') clockEl.textContent = window.fmtClock(leftMs);

        const ringEl = document.getElementById('baRingProg');
        if (ringEl) {
            const ratio = Math.max(0, Math.min(1, leftMs / Math.max(1, phaseTotalMs)));
            ringEl.style.strokeDashoffset = String(282.743 * (1 - ratio));
            ringEl.classList.toggle('break', isBreak);
        }

        const pillEl = document.getElementById('baPhasePill');
        if (pillEl) {
            pillEl.textContent = phase === 'work' ? 'Focus' : phase === 'long' ? 'Long Break' : 'Short Break';
            pillEl.classList.toggle('break', isBreak);
        }

        const myM = getPlayerMetrics(activeRoom, me);
        const rvM = getPlayerMetrics(activeRoom, rival);
        const myScoreEl = document.getElementById('baMyScore');
        const rvScoreEl = document.getElementById('baRvScore');
        const myBarEl = document.getElementById('baMyBar');
        const rvBarEl = document.getElementById('baRvBar');
        if (myScoreEl) myScoreEl.textContent = activeRoom.mode === 'focus_tasks' ? `${myM.battleScore} pts` : `${myM.focusMin}m`;
        if (rvScoreEl) rvScoreEl.textContent = activeRoom.mode === 'focus_tasks' ? `${rvM.battleScore} pts` : `${rvM.focusMin}m`;
        if (myBarEl) myBarEl.style.width = `${myM.pct}%`;
        if (rvBarEl) rvBarEl.style.width = `${rvM.pct}%`;

        const btnIcon = document.getElementById('baToggleIcon');
        const btnLbl = document.getElementById('baToggleLbl');
        if (btnIcon) btnIcon.className = `fa-solid ${running ? 'fa-pause' : 'fa-play'}`;
        if (btnLbl) btnLbl.textContent = running ? 'Pause' : 'Start';
    };

    function renderArenaView(body) {
        const ch = activeRoom;
        const me = ch.players?.[currentUid] || {};
        const rivalUid = Object.keys(ch.players || {}).find(u => u !== currentUid);
        const rival = rivalUid ? ch.players[rivalUid] : null;
        window.taskoraEnsureBattlePomodoro?.(ch, me);
        const snap = window.taskoraGetBattlePomodoroSnapshot?.();
        const myM = getPlayerMetrics(ch, me);
        const rvM = getPlayerMetrics(ch, rival);
        const task = ch.mode === 'focus_tasks' ? getState()?.tasks?.find(t => t.id === me.taskId) : null;
        const minis = task?.miniTasks || [];

        body.innerHTML = `
            <div class="ch-hero-card">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
                    <span class="ch-pill live"><i class="fa-solid fa-bolt"></i> ${ch.mode === 'focus_tasks' ? 'Focus + Tasks' : 'Focus Timer'}</span>
                    <span class="ch-pill pts"><i class="fa-solid fa-coins"></i> Pot ${(Number(ch.stake) || 0) * 2} PTS</span>
                </div>

                <div class="ch-vs-grid">
                    <div class="ch-fighter">
                        <div class="ch-av">${esc((me.name || 'Y')[0].toUpperCase())}</div>
                        <div style="font-size:12px;font-weight:800;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(me.name || 'You')}</div>
                        <div id="baMyScore" style="font-size:13px;font-weight:800;color:#22d3ee;margin-top:2px">${ch.mode === 'focus_tasks' ? myM.battleScore + ' pts' : myM.focusMin + 'm'}</div>
                        <div class="ch-pbar"><i id="baMyBar" style="width:${myM.pct}%"></i></div>
                    </div>
                    <div class="ch-vs-badge">VS</div>
                    <div class="ch-fighter">
                        <div class="ch-av rival">${esc((rival?.name || '?')[0].toUpperCase())}</div>
                        <div style="font-size:12px;font-weight:800;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(rival?.name || 'Rival')}</div>
                        <div id="baRvScore" style="font-size:13px;font-weight:800;color:#34d399;margin-top:2px">${ch.mode === 'focus_tasks' ? rvM.battleScore + ' pts' : rvM.focusMin + 'm'}</div>
                        <div class="ch-pbar rival"><i id="baRvBar" style="width:${rvM.pct}%"></i></div>
                    </div>
                </div>

                <div class="ch-ring-wrap">
                    <svg viewBox="0 0 100 100">
                        <circle class="ch-ring-track" cx="50" cy="50" r="45"></circle>
                        <circle id="baRingProg" class="ch-ring-prog" cx="50" cy="50" r="45"></circle>
                    </svg>
                    <div class="ch-ring-center">
                        <div id="baPhasePill" class="ch-phase-pill">Focus</div>
                        <div id="baClock" class="ch-clock">${typeof window.fmtClock === 'function' ? window.fmtClock(snap?.phaseLeft || 1500000) : '25:00'}</div>
                        <div style="font-size:11px;color:#8b97ad;margin-top:6px;font-weight:700">Goal ${ch.goalMinutes}m</div>
                    </div>
                </div>

                <div class="ch-pomo-bar">
                    <button type="button" class="ch-pomo-btn" onclick="window.chRestartArenaPhase()" aria-label="Restart">
                        <i class="fa-solid fa-rotate-left"></i>
                        <span>Restart</span>
                    </button>
                    <button type="button" class="ch-pomo-btn main" onclick="window.chToggleArenaTimer()">
                        <i id="baToggleIcon" class="fa-solid fa-play"></i>
                        <span id="baToggleLbl">Start</span>
                    </button>
                    <button type="button" class="ch-pomo-btn" onclick="window.chSkipArenaPhase()" aria-label="Skip">
                        <i class="fa-solid fa-forward-step"></i>
                        <span>Skip</span>
                    </button>
                </div>
            </div>

            ${ch.mode === 'focus_tasks' ? `
                <div class="ch-card">
                    <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px">
                        <b style="font-size:13px;color:#fff">${esc(task?.title || me.taskTitle || 'Locked Task')}</b>
                        <span class="ch-pill pts">+${MINI_TASK_BATTLE_PTS} pts / task</span>
                    </div>
                    ${minis.length ? minis.map(m => `
                        <div class="ch-mini-row">
                            <button type="button" ${m.done ? 'disabled' : ''} onclick="window.chCompleteMiniTask('${task.id}','${m.id}')"
                                style="width:22px;height:22px;border-radius:7px;border:1.5px solid ${m.done ? '#34d399' : 'rgba(255,255,255,.28)'};background:${m.done ? '#10b981' : 'transparent'};color:#05070d;display:grid;place-items:center;font-size:11px;flex-shrink:0">
                                <i class="fa-solid fa-check"></i>
                            </button>
                            <span style="flex:1;font-size:12.5px;color:${m.done ? '#64748b' : '#f1f5f9'};text-decoration:${m.done ? 'line-through' : 'none'}">${esc(m.title)}</span>
                            <span style="font-size:11px;font-weight:800;color:#fbbf24">+${MINI_TASK_BATTLE_PTS}</span>
                        </div>
                    `).join('') : '<div style="font-size:12px;color:#8b97ad">No mini-tasks</div>'}
                </div>
            ` : ''}

            <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:8px">
                <button type="button" class="ch-btn-ghost" onclick="arenaOpen=false;renderChallengeView()">
                    <i class="fa-solid fa-arrow-left"></i> Lobby
                </button>
                <button type="button" class="ch-btn-ghost ch-btn-danger" onclick="window.chFinishBattle()">
                    <i class="fa-solid fa-flag-checkered"></i> End Match
                </button>
            </div>
        `;
        window.taskoraRenderBattlePomodoroUI?.();
    }

    function renderChallengeView() {
        const modal = document.getElementById('challengeModal');
        const body = document.getElementById('challengeBody');
        const titleEl = document.getElementById('chMainTitle');
        const subEl = document.getElementById('chSubStatus');
        if (!modal || !body) return;

        syncNotificationBell();

        if (activeRoom && activeRoom.status === 'active' && arenaOpen) {
            if (titleEl) titleEl.textContent = 'Arena';
            if (subEl) subEl.innerHTML = `<span class="ch-live-dot"></span><span>Room #${esc(activeRoom.code)}</span>`;
            renderArenaView(body);
            return;
        }

        if (titleEl) titleEl.textContent = 'Challenge';
        if (subEl) subEl.innerHTML = `<span class="ch-live-dot"></span><span>${currentUid ? 'Connected' : 'Connecting…'}</span>`;

        const navHtml = `
            <div class="ch-nav-tabs">
                <button type="button" class="${uiTab === 'battle' ? 'on' : ''}" onclick="window.chSetTab('battle')">
                    <i class="fa-solid fa-fire"></i> Battle
                </button>
                <button type="button" class="${uiTab === 'lobbies' ? 'on' : ''}" onclick="window.chSetTab('lobbies')">
                    <i class="fa-solid fa-users"></i> Lobbies (${openLobbies.length})
                </button>
                <button type="button" class="${uiTab === 'history' ? 'on' : ''}" onclick="window.chSetTab('history')">
                    <i class="fa-solid fa-clock-rotate-left"></i> History
                </button>
            </div>
        `;

        if (uiTab === 'lobbies') {
            body.innerHTML = navHtml + (openLobbies.length ? openLobbies.map(r => {
                const host = Object.values(r.players || {})[0] || {};
                return `
                    <div class="ch-card" style="display:flex;align-items:center;justify-content:space-between;gap:12px">
                        <div style="min-width:0">
                            <div style="font-size:13.5px;font-weight:800;color:#fff">${esc(host.name || 'Player')}</div>
                            <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:6px">
                                <span class="ch-pill">${r.mode === 'focus_tasks' ? 'Focus + Tasks' : 'Focus'}</span>
                                <span class="ch-pill">${r.goalMinutes}m</span>
                                <span class="ch-pill pts">${r.stake} PTS</span>
                            </div>
                        </div>
                        <button type="button" onclick="window.chJoinRoom('${esc(r.code)}')"
                            style="padding:10px 16px;border-radius:14px;font-size:12px;font-weight:800;color:#fff;background:linear-gradient(135deg,var(--accent-primary),#22d3ee);flex-shrink:0">
                            Join
                        </button>
                    </div>
                `;
            }).join('') : `<div class="ch-card" style="text-align:center;padding:28px 16px;color:#8b97ad;font-size:12.5px">No open rooms right now</div>`);
            return;
        }

        if (uiTab === 'history') {
            const hist = getChallengeHistory();
            body.innerHTML = navHtml + (hist.length ? hist.map(h => {
                const pos = Number(h.pointsDelta) >= 0;
                return `
                    <div class="ch-card" style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:13px 15px">
                        <div style="min-width:0">
                            <div style="font-size:13px;font-weight:700;color:#fff">${esc(h.taskTitle || 'Battle')}</div>
                            <div style="font-size:11px;color:#8b97ad;margin-top:2px">${esc(h.note || '')} · ${new Date(h.timestamp).toLocaleDateString()}</div>
                        </div>
                        <span style="font-size:13px;font-weight:800;color:${pos ? '#34d399' : '#fda4af'}">${pos ? '+' : ''}${h.pointsDelta}</span>
                    </div>
                `;
            }).join('') : `<div class="ch-card" style="text-align:center;padding:28px 16px;color:#8b97ad;font-size:12.5px">No matches yet</div>`);
            return;
        }

        // Active or Waiting Room Banner
        if (activeRoom && activeRoom.status === 'waiting') {
            body.innerHTML = navHtml + `
                <div class="ch-hero-card" style="text-align:center">
                    <div style="display:flex;justify-content:center;gap:6px">
                        <span class="ch-pill live">Waiting for rival</span>
                        <span class="ch-pill pts">${activeRoom.stake} PTS</span>
                    </div>
                    <div class="ch-code-box">${esc(activeRoom.code)}</div>
                    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:12px">
                        <button type="button" class="ch-btn-ghost" onclick="navigator.clipboard?.writeText('${esc(activeRoom.code)}');toast('Code copied','success')">
                            <i class="fa-regular fa-copy"></i> Copy Code
                        </button>
                        <button type="button" class="ch-btn-ghost ch-btn-danger" onclick="window.chCancelWaiting()">
                            <i class="fa-solid fa-xmark"></i> Cancel
                        </button>
                    </div>
                </div>
            `;
            return;
        }

        if (activeRoom && activeRoom.status === 'active') {
            body.innerHTML = navHtml + `
                <div class="ch-hero-card">
                    <div style="display:flex;align-items:center;justify-content:space-between">
                        <span class="ch-pill live"><span class="ch-live-dot"></span> Live Match #${esc(activeRoom.code)}</span>
                        <span class="ch-pill pts">${(Number(activeRoom.stake) || 0) * 2} PTS</span>
                    </div>
                    <button type="button" class="ch-btn-primary" onclick="arenaOpen=true;renderChallengeView()">
                        <i class="fa-solid fa-play"></i> Enter Arena
                    </button>
                </div>
            `;
            return;
        }

        // Create / Join Setup
        const dueTasks = getDueEligibleTasks();
        if (!selectedTaskId && dueTasks.length) selectedTaskId = dueTasks[0].id;

        body.innerHTML = navHtml + `
            <div class="ch-card">
                <div class="ch-seg2">
                    <button type="button" class="${subMode === 'create' ? 'on' : ''}" onclick="window.chSetSubMode('create')">
                        <i class="fa-solid fa-plus"></i> Create
                    </button>
                    <button type="button" class="${subMode === 'join' ? 'on' : ''}" onclick="window.chSetSubMode('join')">
                        <i class="fa-solid fa-right-to-bracket"></i> Join Code
                    </button>
                </div>

                ${subMode === 'create' ? `
                    <div class="ch-mode-grid">
                        <button type="button" class="ch-mode-opt ${selectedMode === 'focus' ? 'on' : ''}" onclick="window.chSetMode('focus')">
                            <i class="fa-solid fa-hourglass-half"></i>
                            <b>Mode 1 · Focus</b>
                            <span>Pomodoro timer race</span>
                        </button>
                        <button type="button" class="ch-mode-opt ${selectedMode === 'focus_tasks' ? 'on' : ''}" onclick="window.chSetMode('focus_tasks')">
                            <i class="fa-solid fa-list-check"></i>
                            <b>Mode 2 · Focus + Tasks</b>
                            <span>+${MINI_TASK_BATTLE_PTS} pts per mini-task</span>
                        </button>
                    </div>

                    ${selectedMode === 'focus_tasks' ? `
                        <label class="ch-lbl">Due Task</label>
                        ${dueTasks.length ? `
                            <select class="ch-field" onchange="window.chSelectTask(this.value)">
                                ${dueTasks.map(t => `<option value="${esc(t.id)}" ${t.id === selectedTaskId ? 'selected' : ''}>${esc(t.title)} (${(t.miniTasks || []).filter(m => !m.done).length} mini-tasks)</option>`).join('')}
                            </select>
                        ` : `
                            <div style="padding:11px 12px;border-radius:14px;background:rgba(244,63,94,0.1);border:1px solid rgba(244,63,94,0.25);font-size:12px;color:#fda4af">
                                No due tasks with mini-tasks available today
                            </div>
                        `}
                    ` : ''}

                    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
                        <div>
                            <label class="ch-lbl">Focus Goal (min)</label>
                            <input id="chGoalInput" class="ch-field" type="number" min="5" max="240" value="25">
                        </div>
                        <div>
                            <label class="ch-lbl">Stake (PTS)</label>
                            <input id="chStakeInput" class="ch-field" type="number" min="0" max="5000" value="50">
                        </div>
                    </div>

                    <label style="display:flex;align-items:center;justify-content:space-between;margin-top:12px;padding:10px 12px;border-radius:14px;background:rgba(255,255,255,0.04)">
                        <span style="font-size:12.5px;font-weight:700;color:#e2e8f0">Public Lobby</span>
                        <input id="chPublicInput" type="checkbox" checked>
                    </label>

                    <button type="button" class="ch-btn-primary" onclick="window.chCreateRoom()">
                        <i class="fa-solid fa-bolt"></i> Create Room
                    </button>
                ` : `
                    <label class="ch-lbl">Room Code</label>
                    <input id="chJoinCodeInput" class="ch-field" type="text" maxlength="6" placeholder="ABC123" style="text-transform:uppercase;letter-spacing:.2em;font-weight:800;text-align:center">

                    ${dueTasks.length ? `
                        <label class="ch-lbl">Due Task (for Mode 2 rooms)</label>
                        <select class="ch-field" onchange="window.chSelectTask(this.value)">
                            ${dueTasks.map(t => `<option value="${esc(t.id)}" ${t.id === selectedTaskId ? 'selected' : ''}>${esc(t.title)}</option>`).join('')}
                        </select>
                    ` : ''}

                    <button type="button" class="ch-btn-primary" onclick="window.chJoinRoom()">
                        <i class="fa-solid fa-arrow-right"></i> Join Battle
                    </button>
                `}
            </div>
        `;
    }

    window.chSetTab = (t) => { uiTab = t; renderChallengeView(); };
    window.chSetSubMode = (m) => { subMode = m; renderChallengeView(); };
    window.chSetMode = (m) => { selectedMode = m; renderChallengeView(); };
    window.chSelectTask = (id) => { selectedTaskId = id; };

    window.openChallenges = async () => {
        ensureDom();
        const modal = document.getElementById('challengeModal');
        modal.classList.add('open');
        if (activeCode) arenaOpen = true;
        renderChallengeView();

        try {
            await ensureFirebase();
            subscribeLobbies();
            if (activeCode) subscribeRoom(activeCode);
            renderChallengeView();
        } catch (err) {
            toast('Firebase offline: ' + err.message, 'penalty');
        }

        if (!syncTimer) {
            syncTimer = setInterval(() => {
                if (activeRoom && activeRoom.status === 'active' && arenaOpen) {
                    window.taskoraRenderBattlePomodoroUI?.();
                }
            }, 1000);
        }
    };

    window.closeChallenges = () => {
        const modal = document.getElementById('challengeModal');
        if (modal) modal.classList.remove('open');
    };
})();