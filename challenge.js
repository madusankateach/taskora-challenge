/**
 * ============================================================================
 * TASKORA FOCUS BATTLE ARENA — LIVE FIREBASE MODULE (challenge.js)
 * ============================================================================
 * Drop-in replacement for Taskora's challenge.js.
 *
 * Features:
 *  - 100% live Firebase Realtime Database & Firebase Auth integration
 *    using your existing initialized Firebase app (getApp / getAuth / getDatabase).
 *  - Full 8-screen tactical esports UI inspired by the Arena design:
 *      1. Create Battle (Title, Focus Goal slider/stepper, Stake presets, Deadline)
 *      2. Waiting Radar (6-char Invite Code, Copy Invite, animated Emerald Radar)
 *      3. Battle Joining (Live Firebase code lookup, Stake/Goal/Deadline, YOU vs RIVAL)
 *      4. Live Battle Arena (Full-screen Pomodoro Ring + live YOU vs RIVAL progress)
 *      5. Battle End (Victory Trophy / Defeat Crossed Swords + Prize Claim transaction)
 *      6. Find a Battle (Public matchmaking List view)
 *      7. Available Battles (Public matchmaking Grid view + Firebase Diagnostics gear)
 *      8. Battle Lobby (Profile + Points, Create/Join CTAs, Active Matches, Record & History)
 *  - Zero browser alert() or confirm() dialogs (uses themed in-app modals & toasts).
 *  - Preserves all Taskora global hooks & Pomodoro synchronization.
 * ============================================================================
 */

import { getApp } from "https://www.gstatic.com/firebasejs/13.3.0/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/13.3.0/firebase-auth.js";
import {
  getDatabase,
  ref,
  get,
  set,
  update,
  onValue,
  runTransaction,
  remove,
} from "https://www.gstatic.com/firebasejs/13.3.0/firebase-database.js";

(function () {
  /* ==========================================================================
     1. FIREBASE & CORE STATE INITIALIZATION
     ========================================================================== */
  const app = getApp();
  const auth = getAuth(app);
  const db = getDatabase(app);

  let uid = null;
  let playerProfile = null;
  let allChallenges = {};
  let publicChallenges = {};
  let activeCode = "";
  let ticker = null;
  let resultShownCode = "";
  let currentView = "lobby"; // 'lobby' | 'create' | 'find' | 'join' | 'match'
  let findLayout = "grid"; // 'grid' | 'list'
  let expandedHistoryCode = null;
  let statusBannerMsg = "";
  let joinPreview = null; // Live Firebase lookup preview for Battle Joining screen
  let joinLookupPending = false;
  let joinLookupError = "";

  // Form state kept in memory so re-renders never wipe user selections
  const createForm = {
    title: "Focus Battle",
    goalMinutes: 60,
    stake: 100,
    deadlineHours: 10,
  };
  let joinInputCode = "";

  window.taskoraFullHistory = false;

  const stakePending = new Set();
  const myCodes = new Set();
  try {
    JSON.parse(localStorage.getItem("taskora_challenge_codes") || "[]").forEach((c) =>
      myCodes.add(c)
    );
  } catch (e) {
    console.warn("[Taskora challenge] Could not parse stored challenge codes:", e);
  }

  const listeners = {};

  /* ==========================================================================
     2. SAFE UTILITIES & TASKORA HOST APP BRIDGES
     ========================================================================== */
  const $ = (id) => document.getElementById(id);

  const safe = (v) => String(v || "Player").trim().slice(0, 24) || "Player";

  const esc = (v) =>
    String(v ?? "").replace(/[&<>"']/g, (c) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    })[c]);

  const state = () =>
    typeof window.taskoraGetAppState === "function" ? window.taskoraGetAppState() : null;

  const save = () => {
    if (typeof window.saveStateToStorage === "function") window.saveStateToStorage();
  };

  const points = () => Number(state()?.profile?.totalPoints || 0);

  function notifyToast(msg, type = "info") {
    if (typeof window.showToast === "function") {
      window.showToast(msg, type);
      return;
    }
    // Lightweight fallback toast if host app toast is unavailable
    let stack = $("tkaToastStack");
    if (!stack) {
      stack = document.createElement("div");
      stack.id = "tkaToastStack";
      stack.className = "tka-toast-stack";
      document.body.appendChild(stack);
    }
    const el = document.createElement("div");
    el.className = `tka-toast tka-toast-${type}`;
    el.textContent = msg;
    stack.appendChild(el);
    setTimeout(() => {
      el.style.opacity = "0";
      setTimeout(() => el.remove(), 250);
    }, 3200);
  }

  function showError(msg) {
    console.warn("[Taskora challenge]", msg);
    setStatusMessage(msg, true);
    notifyToast(msg, "penalty");
  }

  function setStatusMessage(msg, isError = false) {
    statusBannerMsg = msg || "";
    const hostStatus = $("challengeStatus");
    if (hostStatus) hostStatus.textContent = statusBannerMsg;
    const bar = $("tkaStatusBar");
    const txt = $("tkaStatusText");
    if (bar && txt) {
      txt.textContent = statusBannerMsg;
      bar.classList.toggle("tka-hidden", !statusBannerMsg);
      bar.classList.toggle("tka-status-err", !!isError);
    }
  }

  function permHint(e) {
    const m = String((e && e.message) || e);
    return /permission[_ ]denied/i.test(m)
      ? m +
          " — your Firebase Realtime Database rules block this action. Publish the Taskora rules (see Taskora_Firebase_Checklist.md)."
      : m;
  }

  function remember(code) {
    myCodes.add(code);
    try {
      localStorage.setItem("taskora_challenge_codes", JSON.stringify([...myCodes]));
    } catch (e) {
      /* ignore quota errors */
    }
  }

  async function indexCode(code) {
    remember(code);
    try {
      await set(ref(db, "users/" + uid + "/challengeCodes/" + code), true);
    } catch (e) {
      console.warn("Challenge index not saved:", permHint(e));
    }
  }

  function changePoints(delta) {
    const s = state();
    if (!s || !s.profile) throw Error("Taskora profile is not ready");
    const before = points();
    s.profile.totalPoints = Math.max(0, before + delta);
    const actual = s.profile.totalPoints - before;
    save();
    if (actual && typeof window.taskoraLogChallengePoints === "function") {
      window.taskoraLogChallengePoints(
        actual,
        "Focus Battle",
        actual > 0 ? "Challenge reward claimed" : "Challenge stake paid"
      );
    }
  }

  function elapsed(m) {
    let n = Number(m?.elapsedMs || 0);
    if (m?.runningSince) n += Math.max(0, Date.now() - Number(m.runningSince));
    return n;
  }

  function fmt(ms) {
    const sec = Math.max(0, Math.floor(ms / 1000));
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    return (
      (h ? String(h).padStart(2, "0") + ":" : "") +
      String(m).padStart(2, "0") +
      ":" +
      String(s).padStart(2, "0")
    );
  }

  function getMyDisplayName() {
    return safe(playerProfile?.name || $("challengePlayerName")?.value || "Player");
  }

  function copyTextSafe(text, label = "Invite code") {
    let copied = false;
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      copied = document.execCommand("copy");
      ta.remove();
    } catch (_) {
      copied = false;
    }
    if (!copied && navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).catch(() => {});
    }
    notifyToast(`${label} ${text} copied!`, "success");
  }

  /* ==========================================================================
     3. SCOPED TACTICAL ARENA STYLESHEET & SVG ASSETS
     ========================================================================== */
  function injectArenaStyles() {
    if ($("taskoraArenaStyles")) return;
    const style = document.createElement("style");
    style.id = "taskoraArenaStyles";
    style.textContent = `
      /* Taskora Arena Redesign — Scoped Tactical Dark Esports Theme */
      .tka-shell {
        font-family: 'Inter', system-ui, -apple-system, sans-serif;
        color: #f8fafc;
        max-width: 720px;
        margin: 0 auto;
        width: 100%;
      }
      .tka-shell *, .tka-modal *, .tka-timer-overlay * {
        box-sizing: border-box;
      }
      .tka-hidden { display: none !important; }
      .tka-tabular { font-variant-numeric: tabular-nums; }

      /* Tactical Card Surfaces */
      .tka-card {
        background: linear-gradient(180deg, rgba(20, 27, 42, 0.96) 0%, rgba(12, 17, 29, 0.99) 100%);
        border: 1px solid rgba(255, 255, 255, 0.08);
        border-radius: 22px;
        padding: 22px;
        box-shadow: 0 22px 48px -18px rgba(0, 0, 0, 0.78), inset 0 1px 0 rgba(255, 255, 255, 0.06);
        animation: tkaFadeUp 0.22s ease-out;
      }
      .tka-subcard {
        background: rgba(13, 19, 32, 0.88);
        border: 1px solid rgba(255, 255, 255, 0.075);
        border-radius: 16px;
      }
      @keyframes tkaFadeUp {
        from { opacity: 0; transform: translateY(7px); }
        to { opacity: 1; transform: translateY(0); }
      }

      /* Hide legacy top Focus Battle card (.ch-hero) so Lobby card is unified */
      .ch-hero.tka-legacy-hidden {
        display: none !important;
      }

      /* Full-screen Responsive Match Overlay (all post-creation battle views) */
      #tkaMatchOverlay {
        position: fixed !important;
        inset: 0 !important;
        width: 100vw;
        height: 100dvh;
        z-index: 9985 !important;
        background: radial-gradient(circle at 18% 12%, rgba(34, 245, 158, 0.11), transparent 42%),
                    radial-gradient(circle at 82% 14%, rgba(250, 204, 21, 0.08), transparent 40%),
                    radial-gradient(circle at 50% 90%, rgba(255, 107, 107, 0.08), transparent 44%),
                    #070b14 !important;
        display: none;
        flex-direction: column;
        overflow-y: auto;
        -webkit-overflow-scrolling: touch;
        padding: max(16px, env(safe-area-inset-top)) max(14px, env(safe-area-inset-right)) max(22px, env(safe-area-inset-bottom)) max(14px, env(safe-area-inset-left));
      }
      #tkaMatchOverlay.active {
        display: flex !important;
      }
      .tka-fullscreen-inner {
        width: 100%;
        max-width: 560px;
        margin: auto;
      }
      .tka-no-scroll {
        overflow: hidden !important;
      }

      /* Top Status Banner */
      .tka-status-bar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        padding: 10px 14px;
        margin-bottom: 14px;
        border-radius: 14px;
        font-size: 12px;
        font-weight: 600;
        background: rgba(34, 245, 158, 0.1);
        border: 1px solid rgba(34, 245, 158, 0.28);
        color: #a7f3d0;
      }
      .tka-status-bar.tka-status-err {
        background: rgba(255, 107, 107, 0.12);
        border-color: rgba(255, 107, 107, 0.35);
        color: #fecaca;
      }
      .tka-status-close {
        background: transparent;
        border: none;
        color: inherit;
        opacity: 0.75;
        cursor: pointer;
        padding: 4px;
      }

      /* Buttons */
      .tka-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 8px;
        border: none;
        border-radius: 13px;
        font-weight: 900;
        letter-spacing: 0.06em;
        text-transform: uppercase;
        cursor: pointer;
        transition: transform 0.15s ease, box-shadow 0.2s ease, filter 0.2s ease, background 0.2s ease;
        min-height: 44px;
        padding: 12px 18px;
        font-size: 12px;
      }
      .tka-btn:disabled { opacity: 0.48; cursor: not-allowed; }
      .tka-btn:active:not(:disabled) { transform: scale(0.985); }

      .tka-btn-emerald {
        background: linear-gradient(135deg, #27f7a1 0%, #10d884 100%);
        color: #04150e;
        box-shadow: 0 0 24px rgba(34, 245, 158, 0.34), inset 0 1px 0 rgba(255, 255, 255, 0.42);
      }
      .tka-btn-emerald:hover:not(:disabled) {
        transform: translateY(-1px);
        box-shadow: 0 0 32px rgba(34, 245, 158, 0.52);
      }

      .tka-btn-gold {
        background: linear-gradient(135deg, #fde047 0%, #f59e0b 100%);
        color: #1c1303;
        box-shadow: 0 0 22px rgba(250, 204, 21, 0.32), inset 0 1px 0 rgba(255, 255, 255, 0.45);
      }
      .tka-btn-gold:hover:not(:disabled) {
        transform: translateY(-1px);
        box-shadow: 0 0 30px rgba(250, 204, 21, 0.48);
      }

      .tka-btn-warm {
        background: linear-gradient(135deg, #facc15 0%, #fb923c 55%, #ff6b6b 100%);
        color: #1d0c04;
        box-shadow: 0 0 22px rgba(251, 146, 60, 0.34), inset 0 1px 0 rgba(255, 255, 255, 0.4);
      }
      .tka-btn-warm:hover:not(:disabled) {
        transform: translateY(-1px);
        box-shadow: 0 0 30px rgba(255, 107, 107, 0.48);
      }

      .tka-btn-coral {
        background: linear-gradient(135deg, #fb923c 0%, #ff6363 100%);
        color: #1f0909;
        box-shadow: 0 0 20px rgba(255, 107, 107, 0.3);
      }
      .tka-btn-coral:hover:not(:disabled) {
        transform: translateY(-1px);
        box-shadow: 0 0 28px rgba(255, 107, 107, 0.48);
      }

      .tka-btn-outline-coral {
        background: rgba(255, 107, 107, 0.06);
        border: 1px solid rgba(251, 146, 60, 0.58);
        color: #fb923c;
      }
      .tka-btn-outline-coral:hover:not(:disabled) {
        background: rgba(251, 146, 60, 0.14);
        border-color: rgba(251, 146, 60, 0.92);
      }

      .tka-btn-ghost {
        background: rgba(255, 255, 255, 0.05);
        border: 1px solid rgba(255, 255, 255, 0.1);
        color: #cbd5e1;
      }
      .tka-btn-ghost:hover:not(:disabled) {
        background: rgba(255, 255, 255, 0.1);
        color: #ffffff;
      }

      .tka-btn-emerald-outline {
        background: rgba(34, 245, 158, 0.1);
        border: 1px solid rgba(34, 245, 158, 0.45);
        color: #6ee7b7;
      }
      .tka-btn-emerald-outline:hover:not(:disabled) {
        background: rgba(34, 245, 158, 0.18);
      }

      .tka-back-btn {
        background: transparent;
        border: none;
        color: #94a3b8;
        font-size: 11px;
        font-weight: 800;
        letter-spacing: 0.1em;
        text-transform: uppercase;
        display: inline-flex;
        align-items: center;
        gap: 6px;
        cursor: pointer;
        padding: 6px 4px;
      }
      .tka-back-btn:hover { color: #ffffff; }

      /* Typography Helpers */
      .tka-eyebrow {
        font-size: 10px;
        font-weight: 900;
        letter-spacing: 0.24em;
        text-transform: uppercase;
        color: #34d399;
      }
      .tka-title {
        font-size: 24px;
        font-weight: 900;
        letter-spacing: -0.02em;
        color: #ffffff;
        margin: 4px 0 0;
        line-height: 1.15;
      }
      .tka-subtitle {
        font-size: 12px;
        color: #94a3b8;
        margin: 4px 0 0;
      }
      .tka-label {
        display: block;
        font-size: 11px;
        font-weight: 800;
        letter-spacing: 0.14em;
        text-transform: uppercase;
        color: #cbd5e1;
        margin-bottom: 8px;
      }

      /* Form Inputs & Slider */
      .tka-input {
        width: 100%;
        border-radius: 13px;
        background: #0b111e;
        border: 1px solid rgba(255, 255, 255, 0.11);
        color: #ffffff;
        font-size: 14px;
        font-weight: 600;
        padding: 12px 14px;
        outline: none;
        transition: border-color 0.18s ease, box-shadow 0.18s ease;
      }
      .tka-input:focus {
        border-color: rgba(34, 245, 158, 0.72);
        box-shadow: 0 0 0 3px rgba(34, 245, 158, 0.14);
      }
      .tka-input-mono {
        font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
        letter-spacing: 0.2em;
        text-transform: uppercase;
        font-weight: 800;
      }

      input[type="range"].tka-slider {
        -webkit-appearance: none;
        appearance: none;
        width: 100%;
        height: 6px;
        border-radius: 999px;
        background: #233049;
        outline: none;
      }
      input[type="range"].tka-slider::-webkit-slider-thumb {
        -webkit-appearance: none;
        appearance: none;
        width: 20px;
        height: 20px;
        border-radius: 50%;
        background: #22f59e;
        border: 3px solid #09131e;
        box-shadow: 0 0 14px rgba(34, 245, 158, 0.85);
        cursor: pointer;
      }
      input[type="range"].tka-slider::-moz-range-thumb {
        width: 20px;
        height: 20px;
        border-radius: 50%;
        background: #22f59e;
        border: 3px solid #09131e;
        box-shadow: 0 0 14px rgba(34, 245, 158, 0.85);
        cursor: pointer;
      }

      /* Stake / Goal / Deadline Quick-Access Preset Pills (up to 3) */
      .tka-stake-grid {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 9px;
      }
      .tka-stake-pill {
        padding: 11px 8px;
        border-radius: 12px;
        background: #0b111e;
        border: 1px solid rgba(255, 255, 255, 0.1);
        color: #cbd5e1;
        font-size: 12px;
        font-weight: 800;
        cursor: pointer;
        transition: all 0.16s ease;
        white-space: nowrap;
      }
      .tka-stake-pill.active {
        background: rgba(34, 245, 158, 0.15);
        border-color: #22f59e;
        color: #6ee7b7;
        box-shadow: 0 0 16px rgba(34, 245, 158, 0.24);
      }

      /* Custom Stepper + Direct Number Input Row */
      .tka-custom-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        border-radius: 13px;
        background: #0b111e;
        border: 1px solid rgba(255, 255, 255, 0.11);
        padding: 4px 6px;
        margin-top: 9px;
      }
      .tka-step-btn {
        width: 38px;
        height: 36px;
        border-radius: 9px;
        background: rgba(255, 255, 255, 0.04);
        border: none;
        color: #cbd5e1;
        font-size: 15px;
        font-weight: 900;
        cursor: pointer;
        flex-shrink: 0;
        transition: background 0.15s ease, color 0.15s ease;
      }
      .tka-step-btn:hover {
        background: rgba(255, 255, 255, 0.1);
        color: #ffffff;
      }
      .tka-custom-num-wrap {
        flex: 1;
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 6px;
        min-width: 0;
      }
      .tka-custom-num {
        width: 78px;
        background: transparent;
        border: none;
        color: #ffffff;
        font-size: 15px;
        font-weight: 900;
        text-align: center;
        outline: none;
        font-variant-numeric: tabular-nums;
      }
      .tka-custom-unit {
        font-size: 11px;
        font-weight: 700;
        color: #64748b;
        text-transform: uppercase;
      }

      /* Fighter Avatar */
      .tka-avatar {
        width: 44px;
        height: 44px;
        border-radius: 50%;
        border: 2px solid #22f59e;
        box-shadow: 0 0 16px rgba(34, 245, 158, 0.4);
        background: linear-gradient(135deg, #064e3b 0%, #0f172a 100%);
        display: inline-flex;
        align-items: center;
        justify-content: center;
        position: relative;
        overflow: hidden;
        flex-shrink: 0;
        font-weight: 900;
        font-size: 13px;
        color: #ffffff;
      }
      .tka-avatar.rival {
        border-color: #ff6b6b;
        box-shadow: 0 0 16px rgba(255, 107, 107, 0.42);
        background: linear-gradient(135deg, #7f1d1d 0%, #0f172a 100%);
      }
      .tka-avatar.amber {
        border-color: #facc15;
        box-shadow: 0 0 14px rgba(250, 204, 21, 0.35);
        background: linear-gradient(135deg, #78350f 0%, #0f172a 100%);
      }
      .tka-avatar.lg { width: 54px; height: 54px; font-size: 15px; }
      .tka-avatar.sm { width: 38px; height: 38px; font-size: 12px; }

      /* Lobby Grids */
      .tka-grid-2 {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 14px;
      }
      @media (max-width: 640px) {
        .tka-grid-2 { grid-template-columns: 1fr; }
        .tka-card { padding: 16px; border-radius: 18px; }
      }

      /* Radar Scanner (Screen 2) */
      .tka-radar-wrap {
        position: relative;
        width: 204px;
        height: 204px;
        margin: 22px auto;
        display: flex;
        align-items: center;
        justify-content: center;
      }
      .tka-radar-dish {
        position: relative;
        width: 100%;
        height: 100%;
        border-radius: 50%;
        border: 1px solid rgba(34, 245, 158, 0.38);
        background: radial-gradient(circle at center, rgba(34, 245, 158, 0.14) 0%, #091318 72%);
        overflow: hidden;
        box-shadow: 0 0 36px rgba(34, 245, 158, 0.16), inset 0 0 28px rgba(34, 245, 158, 0.16);
      }
      .tka-radar-ring {
        position: absolute;
        border-radius: 50%;
        border: 1px solid rgba(34, 245, 158, 0.22);
      }
      .tka-radar-sweep {
        position: absolute;
        inset: 0;
        border-radius: 50%;
        background: conic-gradient(from 0deg, rgba(34, 245, 158, 0.44) 0deg, rgba(34, 245, 158, 0.12) 44deg, transparent 78deg, transparent 360deg);
        animation: tkaRadarSpin 3.4s linear infinite;
      }
      .tka-radar-blip {
        position: absolute;
        width: 9px;
        height: 9px;
        border-radius: 50%;
        animation: tkaBlip 2.1s ease-in-out infinite;
      }
      @keyframes tkaRadarSpin {
        from { transform: rotate(0deg); }
        to { transform: rotate(360deg); }
      }
      @keyframes tkaBlip {
        0%, 100% { transform: scale(1); opacity: 0.95; }
        50% { transform: scale(1.45); opacity: 0.4; }
      }

      /* Progress Bars (Live Arena) */
      .tka-prog-track {
        height: 8px;
        border-radius: 999px;
        background: rgba(148, 163, 184, 0.16);
        overflow: hidden;
      }
      .tka-prog-fill {
        height: 100%;
        border-radius: 999px;
        background: linear-gradient(90deg, #10b981 0%, #22f59e 100%);
        box-shadow: 0 0 12px rgba(34, 245, 158, 0.65);
        transition: width 0.5s ease;
      }
      .tka-prog-fill.rival {
        background: linear-gradient(90deg, #fb923c 0%, #ff5252 100%);
        box-shadow: 0 0 12px rgba(255, 107, 107, 0.6);
      }

      /* Full-screen Live Arena Overlay (#battleTimerScreen) */
      #battleTimerScreen.tka-upgraded {
        position: fixed !important;
        inset: 0 !important;
        width: 100vw;
        height: 100dvh;
        z-index: 9990 !important;
        background: radial-gradient(circle at 20% 10%, rgba(34, 245, 158, 0.1), transparent 40%),
                    radial-gradient(circle at 80% 15%, rgba(255, 107, 107, 0.1), transparent 40%),
                    rgba(7, 10, 18, 0.98) !important;
        backdrop-filter: blur(14px);
        display: none;
        flex-direction: column;
        padding: max(14px, env(safe-area-inset-top)) max(12px, env(safe-area-inset-right)) max(18px, env(safe-area-inset-bottom)) max(12px, env(safe-area-inset-left));
        overflow-y: auto;
        -webkit-overflow-scrolling: touch;
      }
      #battleTimerScreen.tka-upgraded.active {
        display: flex !important;
      }
      #battleTimerScreen.tka-upgraded > .tka-card {
        margin: auto;
      }

      /* Responsive refinements for compact mobile viewports */
      @media (max-width: 420px) {
        .tka-title { font-size: 20px; }
        .tka-radar-wrap { width: 168px; height: 168px; margin: 16px auto; }
        .tka-ring-box { width: 178px !important; height: 178px !important; }
        #battleTimerClock { font-size: 30px !important; }
        .tka-btn { padding: 10px 12px; font-size: 11px; }
      }

      /* Result & Confirmation Modals */
      .tka-modal-backdrop,
      #battleResultModal.tka-upgraded {
        position: fixed !important;
        inset: 0 !important;
        z-index: 9995 !important;
        background: rgba(4, 7, 14, 0.84) !important;
        backdrop-filter: blur(8px);
        display: none;
        align-items: center;
        justify-content: center;
        padding: 16px;
        overflow-y: auto;
      }
      .tka-modal-backdrop.active,
      #battleResultModal.tka-upgraded.active {
        display: flex !important;
      }

      /* Fallback Toast Stack */
      .tka-toast-stack {
        position: fixed;
        bottom: 18px;
        right: 16px;
        z-index: 9999;
        display: flex;
        flex-direction: column;
        gap: 8px;
        max-width: 320px;
      }
      .tka-toast {
        padding: 11px 14px;
        border-radius: 12px;
        font-size: 12px;
        font-weight: 700;
        background: #131c2e;
        border: 1px solid rgba(255, 255, 255, 0.14);
        color: #f8fafc;
        box-shadow: 0 12px 30px rgba(0, 0, 0, 0.55);
        transition: opacity 0.25s ease;
      }
      .tka-toast-success { border-color: rgba(34, 245, 158, 0.45); color: #a7f3d0; }
      .tka-toast-penalty { border-color: rgba(255, 107, 107, 0.45); color: #fecaca; }
    `;
    document.head.appendChild(style);
  }

  function avatarHTML(name, variant = "", size = "") {
    const initials = (String(name || "P").trim().slice(0, 2) || "P").toUpperCase();
    const fill = variant === "rival" ? "#ff6b6b" : variant === "amber" ? "#facc15" : "#22f59e";
    return `
      <div class="tka-avatar ${variant} ${size}">
        <svg viewBox="0 0 64 64" style="position:absolute;inset:0;width:100%;height:100%;opacity:0.32" aria-hidden="true">
          <circle cx="32" cy="24" r="12" fill="${fill}" />
          <path d="M12 58 C14 42, 50 42, 52 58 Z" fill="${fill}" />
        </svg>
        <span style="position:relative;z-index:1">${esc(initials)}</span>
      </div>
    `;
  }

  function trophySVG(size = 96) {
    return `
      <svg viewBox="0 0 120 120" width="${size}" height="${size}" style="display:block;margin:0 auto;filter:drop-shadow(0 0 24px rgba(250,204,21,0.5))" aria-hidden="true">
        <defs>
          <linearGradient id="tkaGoldCup" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stop-color="#fef08a" />
            <stop offset="50%" stop-color="#f59e0b" />
            <stop offset="100%" stop-color="#b45309" />
          </linearGradient>
        </defs>
        <path d="M32 28 C14 28, 14 58, 36 58" fill="none" stroke="url(#tkaGoldCup)" stroke-width="6.5" stroke-linecap="round" />
        <path d="M88 28 C106 28, 106 58, 84 58" fill="none" stroke="url(#tkaGoldCup)" stroke-width="6.5" stroke-linecap="round" />
        <path d="M30 20 H90 V46 C90 66, 75 76, 60 76 C45 76, 30 66, 30 46 Z" fill="url(#tkaGoldCup)" />
        <path d="M40 26 H48 V46 C48 56, 52 62, 56 66 C45 64, 40 55, 40 46 Z" fill="#fef9c3" opacity="0.45" />
        <rect x="54" y="75" width="12" height="16" rx="3" fill="url(#tkaGoldCup)" />
        <rect x="38" y="90" width="44" height="8" rx="4" fill="url(#tkaGoldCup)" />
        <rect x="32" y="98" width="56" height="10" rx="4" fill="#92400e" />
      </svg>
    `;
  }

  function crossedSwordsSVG(size = 96) {
    return `
      <svg viewBox="0 0 120 120" width="${size}" height="${size}" style="display:block;margin:0 auto;filter:drop-shadow(0 0 22px rgba(255,107,107,0.45))" aria-hidden="true">
        <defs>
          <linearGradient id="tkaBlade" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stop-color="#f8fafc" />
            <stop offset="60%" stop-color="#94a3b8" />
            <stop offset="100%" stop-color="#475569" />
          </linearGradient>
        </defs>
        <g transform="rotate(45 60 60)">
          <path d="M55 12 L60 4 L65 12 L65 80 H55 Z" fill="url(#tkaBlade)" />
          <rect x="44" y="78" width="32" height="7" rx="3.5" fill="#f59e0b" />
          <rect x="56" y="85" width="8" height="18" rx="3" fill="#7c2d12" />
          <circle cx="60" cy="105" r="5" fill="#fbbf24" />
        </g>
        <g transform="rotate(-45 60 60)">
          <path d="M55 12 L60 4 L65 12 L65 80 H55 Z" fill="url(#tkaBlade)" />
          <rect x="44" y="78" width="32" height="7" rx="3.5" fill="#f59e0b" />
          <rect x="56" y="85" width="8" height="18" rx="3" fill="#7c2d12" />
          <circle cx="60" cy="105" r="5" fill="#fbbf24" />
        </g>
      </svg>
    `;
  }

  function hourglassSVG(size = 86) {
    return `
      <svg viewBox="0 0 100 100" width="${size}" height="${size}" style="display:block;margin:0 auto;filter:drop-shadow(0 0 20px rgba(250,204,21,0.35))" aria-hidden="true">
        <rect x="24" y="12" width="52" height="8" rx="4" fill="#fbbf24" />
        <rect x="24" y="80" width="52" height="8" rx="4" fill="#fbbf24" />
        <path d="M30 20 H70 L54 48 L70 80 H30 L46 48 Z" fill="rgba(255,255,255,0.12)" stroke="#94a3b8" stroke-width="3" />
        <path d="M38 76 H62 L50 56 Z" fill="#f59e0b" />
      </svg>
    `;
  }

  /* ==========================================================================
     4. OVERLAYS & MODALS (MATCH FULLSCREEN, TIMER ARENA, RESULT, CONFIRM, POINTS)
     ========================================================================== */
  function hideLegacyHeroCard() {
    const legacyHero =
      $("challengePlayerName")?.closest(".ch-hero") ||
      $("chHeroPlayerName")?.closest(".ch-hero") ||
      document.querySelector(".ch-hero");
    if (legacyHero) {
      legacyHero.classList.add("tka-legacy-hidden");
    }
  }

  function syncBodyScrollLock() {
    const hasFullscreen =
      $("tkaMatchOverlay")?.classList.contains("active") ||
      $("battleTimerScreen")?.classList.contains("active");
    document.body.classList.toggle("tka-no-scroll", !!hasFullscreen);
  }

  function ensureArenaOverlays() {
    injectArenaStyles();
    hideLegacyHeroCard();

    // 0) Full-screen Match Overlay for all post-creation & active match views
    if (!$("tkaMatchOverlay")) {
      const ov = document.createElement("div");
      ov.id = "tkaMatchOverlay";
      ov.innerHTML = `<div id="tkaMatchOverlayInner" class="tka-fullscreen-inner"></div>`;
      document.body.appendChild(ov);
    }

    // 1) Upgrade or create #battleTimerScreen (Screen 4: Battle in Progress)
    let timerScreen = $("battleTimerScreen");
    if (!timerScreen) {
      timerScreen = document.createElement("div");
      timerScreen.id = "battleTimerScreen";
      document.body.appendChild(timerScreen);
    }
    if (!timerScreen.classList.contains("tka-upgraded")) {
      timerScreen.classList.add("tka-upgraded");
      timerScreen.innerHTML = `
        <div class="tka-card" style="width:100%;max-width:520px;">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px;">
            <button type="button" class="tka-back-btn" onclick="taskoraCloseBattleTimer()">
              <i class="fa-solid fa-chevron-left"></i> LOBBY
            </button>
            <div style="display:flex;align-items:center;gap:6px;min-width:0;">
              <span style="width:8px;height:8px;border-radius:50%;background:#22f59e;box-shadow:0 0 10px #22f59e;flex-shrink:0;"></span>
              <span id="battleTimerTitle" style="font-size:11px;font-weight:900;letter-spacing:0.16em;text-transform:uppercase;color:#cbd5e1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">FOCUS BATTLE</span>
            </div>
            <button type="button" onclick="taskoraLeaveBattleFromTimer()" style="background:transparent;border:none;color:#fb7185;font-size:11px;font-weight:800;letter-spacing:0.08em;cursor:pointer;padding:6px 4px;">
              FORFEIT
            </button>
          </div>

          <div style="text-align:center;margin-bottom:18px;">
            <div style="font-size:22px;font-weight:900;letter-spacing:-0.01em;color:#fff;">BATTLE IN PROGRESS</div>
            <div id="battleTimerGoal" style="font-size:11px;color:#94a3b8;margin-top:3px;">Live Arena</div>
          </div>

          <!-- Dual Fighter Progress Split (YOU vs RIVAL) -->
          <div style="display:grid;grid-template-columns:1fr auto 1fr;align-items:center;gap:12px;margin-bottom:20px;">
            <div style="min-width:0;">
              <div style="display:flex;align-items:center;gap:9px;margin-bottom:8px;">
                <div class="tka-avatar sm"><span id="battleMyAvatar">YO</span></div>
                <div style="min-width:0;">
                  <div id="battleMyName" style="font-size:12px;font-weight:900;color:#34d399;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">YOU</div>
                  <div id="battleMyElapsedSub" class="tka-tabular" style="font-size:10px;color:#94a3b8;">00:00</div>
                </div>
              </div>
              <div class="tka-prog-track">
                <div id="battleMyProgress" class="tka-prog-fill" style="width:0%"></div>
              </div>
              <div id="battleMyProgressText" class="tka-tabular" style="font-size:20px;font-weight:900;color:#22f59e;margin-top:6px;">0%</div>
            </div>

            <div style="font-size:22px;font-weight:300;color:#475569;user-select:none;">/</div>

            <div style="min-width:0;text-align:right;">
              <div style="display:flex;align-items:center;justify-content:flex-end;gap:9px;margin-bottom:8px;">
                <div style="min-width:0;">
                  <div id="battleOppName" style="font-size:12px;font-weight:900;color:#fb7185;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">RIVAL</div>
                  <div id="battleOppElapsedSub" class="tka-tabular" style="font-size:10px;color:#94a3b8;">00:00</div>
                </div>
                <div class="tka-avatar rival sm"><span id="battleOppAvatar">?</span></div>
              </div>
              <div class="tka-prog-track" style="display:flex;justify-content:flex-end;">
                <div id="battleOppProgress" class="tka-prog-fill rival" style="width:0%"></div>
              </div>
              <div id="battleOppProgressText" class="tka-tabular" style="font-size:20px;font-weight:900;color:#ff6b6b;margin-top:6px;">0%</div>
            </div>
          </div>

          <!-- Centerpiece Dual-Gradient Circular Pomodoro Ring -->
          <div style="position:relative;display:flex;align-items:center;justify-content:center;margin:10px 0 18px;">
            <div class="tka-ring-box" style="position:relative;width:206px;height:206px;display:flex;align-items:center;justify-content:center;">
              <svg viewBox="0 0 110 110" style="width:100%;height:100%;transform:rotate(-90deg);filter:drop-shadow(0 0 20px rgba(34,245,158,0.22));">
                <defs>
                  <linearGradient id="tkaRingWork" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stop-color="#22f59e" />
                    <stop offset="65%" stop-color="#34d399" />
                    <stop offset="100%" stop-color="#f59e0b" />
                  </linearGradient>
                  <linearGradient id="tkaRingBreak" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stop-color="#38bdf8" />
                    <stop offset="100%" stop-color="#a78bfa" />
                  </linearGradient>
                </defs>
                <circle cx="55" cy="55" r="51" fill="none" stroke="rgba(255,255,255,0.05)" stroke-width="1.2" />
                <circle cx="55" cy="55" r="45" fill="none" stroke="rgba(255,255,255,0.09)" stroke-width="6.5" />
                <circle
                  id="battleTimerRingProgress"
                  cx="55"
                  cy="55"
                  r="45"
                  fill="none"
                  stroke="url(#tkaRingWork)"
                  stroke-width="6.5"
                  stroke-linecap="round"
                  style="transition:stroke-dashoffset 0.5s linear;"
                />
              </svg>
              <div style="position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;">
                <div id="battleTimerClock" class="tka-tabular" style="font-size:36px;font-weight:900;color:#fff;letter-spacing:-0.02em;line-height:1;">25:00</div>
                <div id="battlePomodoroPhase" style="font-size:10px;font-weight:800;letter-spacing:0.14em;color:#34d399;margin-top:6px;">POMODORO FOCUS</div>
                <div id="battlePomodoroSession" style="font-size:10px;color:#94a3b8;margin-top:2px;">Session 1</div>
              </div>
            </div>
          </div>

          <!-- Controls -->
          <div style="display:flex;align-items:center;justify-content:center;gap:10px;flex-wrap:wrap;margin-bottom:16px;">
            <button id="battleTimerToggle" type="button" class="tka-btn tka-btn-emerald" onclick="taskoraToggleBattleTimer()" style="min-width:146px;">
              <i class="fa-solid fa-play"></i><small style="font-size:12px;">START FOCUS</small>
            </button>
            <button id="battleSkipBtn" type="button" class="tka-btn tka-btn-ghost" onclick="taskoraBattleSkip()">
              <i class="fa-solid fa-forward-step"></i><small style="font-size:11px;">GO TO BREAK</small>
            </button>
            <button id="battleRestartBtn" type="button" class="tka-btn tka-btn-ghost" onclick="taskoraBattleRestart()" title="Restart section" style="padding:12px 14px;">
              <i class="fa-solid fa-rotate-left"></i>
            </button>
          </div>

          <div id="battlePomodoroHint" style="text-align:center;font-size:11px;color:#94a3b8;margin-bottom:14px;">
            Work time counts toward your battle score. Break time does not.
          </div>

          <!-- Bottom Tactical HUD Bar -->
          <div class="tka-subcard" style="padding:12px 14px;display:grid;grid-template-columns:repeat(3,1fr);gap:8px;align-items:center;">
            <div>
              <div style="font-size:9px;font-weight:800;letter-spacing:0.14em;color:#64748b;">DEADLINE</div>
              <div id="battleTimerDeadline" class="tka-tabular" style="font-size:12px;font-weight:900;color:#e2e8f0;margin-top:2px;">--:--</div>
            </div>
            <div style="text-align:center;">
              <div style="font-size:9px;font-weight:800;letter-spacing:0.14em;color:#64748b;">ENGINE</div>
              <div style="font-size:11px;font-weight:800;color:#34d399;margin-top:2px;">Pomodoro</div>
            </div>
            <div style="text-align:right;">
              <div style="font-size:9px;font-weight:800;letter-spacing:0.14em;color:#64748b;">PRIZE POOL</div>
              <div class="tka-tabular" style="font-size:12px;font-weight:900;color:#facc15;margin-top:2px;"><span id="battleTimerStake">0</span> PTS</div>
            </div>
          </div>
        </div>
      `;
    }

    // 2) Upgrade or create #battleResultModal (Screen 5: Battle End)
    let resultModal = $("battleResultModal");
    if (!resultModal) {
      resultModal = document.createElement("div");
      resultModal.id = "battleResultModal";
      document.body.appendChild(resultModal);
    }
    if (!resultModal.classList.contains("tka-upgraded")) {
      resultModal.classList.add("tka-upgraded");
      resultModal.innerHTML = `
        <div class="tka-card" style="width:100%;max-width:410px;text-align:center;">
          <div id="battleResultEyebrow" class="tka-eyebrow" style="color:#94a3b8;">BATTLE END</div>
          <div id="battleResultTitle" style="font-size:30px;font-weight:900;margin-top:6px;letter-spacing:0.02em;color:#22f59e;">VICTORY!</div>
          <div id="battleResultIcon" style="margin:20px 0;"></div>
          <div id="battlePrizeAmount" class="tka-tabular" style="font-size:34px;font-weight:900;color:#22f59e;">+200 PTS</div>
          <p id="battleResultText" style="font-size:12px;color:#cbd5e1;margin:8px 0 4px;line-height:1.55;"></p>
          <p id="battlePrizeStatus" style="font-size:11px;color:#94a3b8;margin:0 0 20px;"></p>
          <div style="display:flex;flex-direction:column;gap:10px;">
            <button id="battleClaimButton" type="button" class="tka-btn tka-btn-emerald" style="width:100%;" onclick="taskoraClaimPrize()">
              CLAIM PRIZE
            </button>
            <button type="button" class="tka-btn tka-btn-outline-coral" style="width:100%;" onclick="taskoraCloseResult()">
              RETURN TO LOBBY
            </button>
          </div>
        </div>
      `;
    }

    // 3) Dedicated Confirmation Modal (replaces confirm() completely)
    if (!$("tkaConfirmModal")) {
      const m = document.createElement("div");
      m.id = "tkaConfirmModal";
      m.className = "tka-modal-backdrop";
      m.innerHTML = `
        <div class="tka-card" style="width:100%;max-width:380px;text-align:center;">
          <div style="width:48px;height:48px;border-radius:16px;background:rgba(255,107,107,0.14);border:1px solid rgba(255,107,107,0.32);color:#ff6b6b;display:flex;align-items:center;justify-content:center;font-size:20px;margin:0 auto 14px;">
            <i class="fa-solid fa-triangle-exclamation"></i>
          </div>
          <div id="tkaConfirmTitle" style="font-size:18px;font-weight:900;color:#fff;">Cancel Challenge?</div>
          <p id="tkaConfirmBody" style="font-size:12px;color:#94a3b8;margin:8px 0 20px;line-height:1.55;">
            Are you sure you want to leave this battle? If the match is active, your rival wins by forfeit.
          </p>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
            <button id="tkaConfirmNo" type="button" class="tka-btn tka-btn-ghost">STAY IN</button>
            <button id="tkaConfirmYes" type="button" class="tka-btn tka-btn-coral">CONFIRM</button>
          </div>
        </div>
      `;
      document.body.appendChild(m);
    }

    // 4) Dedicated Not Enough Points Modal
    if (!$("tkaPointsModal")) {
      const m = document.createElement("div");
      m.id = "tkaPointsModal";
      m.className = "tka-modal-backdrop";
      m.innerHTML = `
        <div class="tka-card" style="width:100%;max-width:380px;text-align:center;">
          <div style="width:48px;height:48px;border-radius:16px;background:rgba(250,204,21,0.14);border:1px solid rgba(250,204,21,0.32);color:#facc15;display:flex;align-items:center;justify-content:center;font-size:20px;margin:0 auto 14px;">
            <i class="fa-solid fa-coins"></i>
          </div>
          <div id="tkaPointsTitle" style="font-size:18px;font-weight:900;color:#fff;">Not Enough Points</div>
          <p id="tkaPointsMessage" style="font-size:12px;color:#94a3b8;margin:8px 0 16px;line-height:1.55;"></p>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:18px;">
            <div class="tka-subcard" style="padding:12px;">
              <div style="font-size:10px;font-weight:800;color:#64748b;">YOUR POINTS</div>
              <div id="tkaPointsCurrent" class="tka-tabular" style="font-size:18px;font-weight:900;color:#fff;margin-top:3px;">0</div>
            </div>
            <div class="tka-subcard" style="padding:12px;">
              <div style="font-size:10px;font-weight:800;color:#facc15;">REQUIRED</div>
              <div id="tkaPointsNeeded" class="tka-tabular" style="font-size:18px;font-weight:900;color:#facc15;margin-top:3px;">0</div>
            </div>
          </div>
          <button type="button" class="tka-btn tka-btn-ghost" style="width:100%;" onclick="taskoraClosePointsModal()">CLOSE</button>
        </div>
      `;
      document.body.appendChild(m);
    }

    // 5) Dedicated Edit Name Modal (works even if host modal is missing)
    if (!$("tkaNameModal")) {
      const m = document.createElement("div");
      m.id = "tkaNameModal";
      m.className = "tka-modal-backdrop";
      m.innerHTML = `
        <div class="tka-card" style="width:100%;max-width:380px;">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:14px;">
            <div style="font-size:16px;font-weight:900;color:#fff;letter-spacing:0.04em;">EDIT FIGHTER NAME</div>
            <button type="button" onclick="taskoraCloseNameEdit()" style="background:transparent;border:none;color:#94a3b8;cursor:pointer;padding:4px;"><i class="fa-solid fa-xmark"></i></button>
          </div>
          <label class="tka-label" for="tkaNameInput">Fighter Name</label>
          <input id="tkaNameInput" type="text" maxlength="24" class="tka-input" placeholder="Enter your fighter name" />
          <div id="tkaNameError" style="font-size:11px;color:#fb7185;min-height:18px;margin-top:6px;"></div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:12px;">
            <button type="button" class="tka-btn tka-btn-ghost" onclick="taskoraCloseNameEdit()">CANCEL</button>
            <button id="tkaNameSaveBtn" type="button" class="tka-btn tka-btn-emerald" onclick="taskoraSavePlayerName()">SAVE NAME</button>
          </div>
        </div>
      `;
      document.body.appendChild(m);
    }

    // 6) Firebase Diagnostics Modal (accessible via gear icon in Available Battles)
    if (!$("tkaDiagModal")) {
      const m = document.createElement("div");
      m.id = "tkaDiagModal";
      m.className = "tka-modal-backdrop";
      m.innerHTML = `
        <div class="tka-card" style="width:100%;max-width:480px;">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:12px;">
            <div>
              <div class="tka-eyebrow">FIREBASE CONNECTION</div>
              <div style="font-size:16px;font-weight:900;color:#fff;margin-top:2px;">Realtime DB Diagnostics</div>
            </div>
            <button type="button" onclick="document.getElementById('tkaDiagModal').classList.remove('active')" style="background:transparent;border:none;color:#94a3b8;cursor:pointer;padding:6px;">
              <i class="fa-solid fa-xmark"></i>
            </button>
          </div>
          <pre id="tkaDiagOut" class="tka-subcard" style="padding:12px;font-size:11px;line-height:1.5;color:#cbd5e1;white-space:pre-wrap;word-break:break-word;max-height:260px;overflow-y:auto;margin:0 0 14px;">Click Run Check to verify your Firebase Auth and Realtime Database rules.</pre>
          <div style="display:flex;gap:10px;">
            <button type="button" class="tka-btn tka-btn-emerald" style="flex:1;" onclick="taskoraFirebaseCheck()">RUN FIREBASE CHECK</button>
            <button type="button" class="tka-btn tka-btn-ghost" onclick="document.getElementById('tkaDiagModal').classList.remove('active')">CLOSE</button>
          </div>
        </div>
      `;
      document.body.appendChild(m);
    }
  }

  /* ==========================================================================
     5. FIREBASE REALTIME LISTENERS & SETTLEMENT LOGIC
     ========================================================================== */
  function watchCode(code) {
    if (listeners[code]) return listeners[code].ready;
    let done;
    const ready = new Promise((r) => {
      done = r;
    });
    const unsub = onValue(
      ref(db, "challenges/" + code),
      (snap) => {
        const ch = snap.val();
        if (ch) {
          const previousStatus = allChallenges[code]?.status;
          ch.code = code;
          allChallenges[code] = ch;
          if (ch.status === "active" && previousStatus === "ready") {
            activeCode = code;
            currentView = "match";
          }
          if (ch.status === "ready") {
            payMyStake(code, ch);
            if (
              Object.keys(ch.members || {}).length === 2 &&
              Object.values(ch.members || {}).every((m) => m.stakePaid === true)
            ) {
              autoStartReadyChallenge(code);
            }
          }
          if (ch.status !== "open") {
            remove(ref(db, "publicChallenges/" + code)).catch(() => {});
          }
          if (ch.status === "active") finishIfDeadline(ch);
          applySettlement(ch);
          if (ch.status === "cancelled") refundCancelledStake(code, ch);
        } else {
          delete allChallenges[code];
        }
        done(!!ch);
        render();
      },
      (err) => {
        showError("Cannot read challenge " + code + ": " + permHint(err));
        done(false);
      }
    );
    listeners[code] = { unsub, ready };
    return ready;
  }

  function unwatchCode(code) {
    if (listeners[code]) {
      try {
        listeners[code].unsub();
      } catch (e) {
        /* ignore */
      }
      delete listeners[code];
    }
    delete allChallenges[code];
  }

  async function applySettlement() {
    /* Reward is paid only after the winner presses CLAIM PRIZE. */
  }

  async function finishIfDeadline(ch) {
    if (ch.status !== "active" || Date.now() < Number(ch.endsAt)) return;
    await runTransaction(ref(db, "challenges/" + ch.code), (cur) => {
      if (!cur || cur.status !== "active" || Date.now() < Number(cur.endsAt)) return;
      cur.status = "failed";
      cur.endedAt = Date.now();
      cur.failureReason = "deadline";
      return cur;
    });
  }

  async function payMyStake(code, ch) {
    const me = ch?.members?.[uid];
    if (!me || me.stakePaid || stakePending.has(code)) return;
    stakePending.add(code);
    try {
      if (points() < Number(ch.stake)) {
        throw Error("Not enough points to pay your challenge stake.");
      }
      const tx = await runTransaction(ref(db, "challenges/" + code + "/members/" + uid), (cur) => {
        if (!cur || cur.stakePaid) return;
        cur.stakePaid = true;
        cur.stakePaidAt = Date.now();
        return cur;
      });
      if (tx.committed) changePoints(-Number(ch.stake));
    } catch (e) {
      console.warn("Challenge stake deduction:", e.message);
      setStatusMessage(e.message, true);
    } finally {
      stakePending.delete(code);
    }
  }

  async function refundCancelledStake(code, ch) {
    const me = ch?.members?.[uid];
    if (ch?.status !== "cancelled" || !me?.stakePaid || me.refundApplied || stakePending.has("refund:" + code))
      return;
    stakePending.add("refund:" + code);
    try {
      const tx = await runTransaction(ref(db, "challenges/" + code + "/members/" + uid), (cur) => {
        if (!cur || !cur.stakePaid || cur.refundApplied) return;
        cur.refundApplied = true;
        cur.refundedAt = Date.now();
        return cur;
      });
      if (tx.committed) {
        changePoints(Number(ch.stake || 0));
        notifyToast("Challenge cancelled. Your stake was refunded.", "success");
      }
    } catch (e) {
      console.warn("Challenge stake refund:", e.message);
    } finally {
      stakePending.delete("refund:" + code);
    }
  }

  async function autoStartReadyChallenge(code) {
    try {
      await runTransaction(ref(db, "challenges/" + code), (cur) => {
        if (
          !cur ||
          cur.status !== "ready" ||
          Object.keys(cur.members || {}).length !== 2 ||
          !Object.values(cur.members || {}).every((m) => m.stakePaid === true)
        ) {
          return;
        }
        cur.status = "active";
        cur.startedAt = Date.now();
        cur.endsAt = cur.startedAt + Number(cur.deadlineHours || 1) * 3600000;
        return cur;
      });
    } catch (e) {
      showError("Could not start battle automatically: " + permHint(e));
    }
  }

  function watchAll() {
    myCodes.forEach(watchCode);
    onValue(
      ref(db, "users/" + uid + "/challengeCodes"),
      (snap) => {
        Object.keys(snap.val() || {}).forEach((c) => {
          remember(c);
          watchCode(c);
        });
      },
      (err) => showError("Cannot read your challenge list: " + permHint(err))
    );
    onValue(
      ref(db, "publicChallenges"),
      (snap) => {
        publicChallenges = snap.val() || {};
        renderPublicChallenges();
        if (currentView === "find" || currentView === "join") render();
      },
      (err) =>
        showError(
          "Cannot load public challenges: " +
            permHint(err) +
            " Add authenticated read access for /publicChallenges in Realtime Database rules."
        )
    );
  }

  /* ==========================================================================
     6. SCREEN RENDERERS (ALL 8 SCREENS WIRED TO LIVE FIREBASE DATA)
     ========================================================================== */

  /** Registration Gate (shown if player has not saved users/{uid}/playerProfile) */
  function renderRegistrationView() {
    return `
      <div class="tka-card" style="max-width:440px;margin:0 auto;text-align:center;">
        <div class="tka-eyebrow">TASKORA ARENA</div>
        <h2 class="tka-title">ENTER THE ARENA</h2>
        <p class="tka-subtitle" style="margin-bottom:20px;">Choose your Fighter Name to generate your Firebase Player ID.</p>

        <div style="text-align:left;margin-bottom:14px;">
          <label class="tka-label" for="tkaRegNameInput">FIGHTER NAME</label>
          <input
            id="tkaRegNameInput"
            type="text"
            maxlength="24"
            value="${esc($("challengePlayerName")?.value || "")}"
            placeholder="e.g. CyberMonk"
            class="tka-input"
          />
        </div>

        <button id="tkaRegSaveBtn" type="button" class="tka-btn tka-btn-emerald" style="width:100%;" onclick="taskoraRegisterPlayer()">
          <i class="fa-solid fa-shield-halved"></i> SAVE NAME &amp; CREATE PLAYER ID
        </button>
        <div id="tkaRegMsg" style="font-size:11px;color:#fde68a;margin-top:12px;min-height:16px;"></div>
      </div>
    `;
  }
  /** SCREEN 8: BATTLE LOBBY (Unified with Focus Battle title from removed first card) */
  function renderLobbyView(mine, history) {
    const wins = history.filter(([, h]) => h.status === "completed" && h.winnerUid === uid).length;
    const losses = history.filter(([, h]) => h.status === "completed" && h.winnerUid !== uid).length;
    const expired = history.filter(([, h]) => h.status === "failed" || h.status === "cancelled").length;
    const visibleHistory = window.taskoraFullHistory ? history : history.slice(0, 4);
    const displayName = getMyDisplayName();
    const pid = playerProfile?.playerId || (uid ? "TAS-" + uid.slice(0, 8).toUpperCase() : "TAS-PLAYER");

    return `
      <div class="tka-card">
        <div style="text-align:center;margin-bottom:18px;">
          <div class="tka-eyebrow">TASKORA ARENA · BATTLE LOBBY</div>
          <h2 class="tka-title">FOCUS BATTLE</h2>
          <p class="tka-subtitle">Compete 1v1 in real-time Pomodoro focus duels</p>
        </div>

        <!-- Player Profile Bar -->
        <div class="tka-subcard" style="padding:14px 16px;display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:16px;">
          <div style="display:flex;align-items:center;gap:12px;min-width:0;">
            ${avatarHTML(displayName, "", "")}
            <div style="min-width:0;">
              <div style="display:flex;align-items:center;gap:6px;">
                <span style="font-size:15px;font-weight:900;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(displayName)}</span>
                <button type="button" onclick="taskoraEditPlayerName()" title="Edit Fighter Name" style="background:transparent;border:none;color:#94a3b8;cursor:pointer;padding:4px;">
                  <i class="fa-solid fa-pen-to-square" style="font-size:12px;"></i>
                </button>
              </div>
              <div style="font-size:11px;font-family:ui-monospace,monospace;color:#64748b;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(pid)}</div>
            </div>
          </div>
          <div style="text-align:right;flex-shrink:0;">
            <div style="font-size:10px;font-weight:800;letter-spacing:0.14em;color:#94a3b8;">POINTS</div>
            <div class="tka-tabular" style="display:flex;align-items:center;justify-content:flex-end;gap:6px;margin-top:2px;">
              <span style="font-size:20px;font-weight:900;color:#fff;">${points().toLocaleString()}</span>
              <i class="fa-solid fa-coins" style="color:#facc15;font-size:14px;"></i>
            </div>
          </div>
        </div>

        <!-- Dual Primary Action CTAs -->
        <div class="tka-grid-2" style="margin-bottom:20px;">
          <button type="button" class="tka-btn tka-btn-emerald" onclick="taskoraSetArenaView('create')">
            <i class="fa-solid fa-plus"></i> CREATE BATTLE
          </button>
          <button type="button" class="tka-btn tka-btn-warm" onclick="taskoraSetArenaView('find')">
            <i class="fa-solid fa-bolt"></i> JOIN BATTLE
          </button>
        </div>

        <!-- Split Grid: Active Matches + Record -->
        <div class="tka-grid-2">
          <!-- Left: YOUR ACTIVE MATCHES -->
          <div style="display:flex;flex-direction:column;">
            <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;padding:0 2px;">
              <span style="font-size:11px;font-weight:900;letter-spacing:0.14em;color:#cbd5e1;">YOUR ACTIVE MATCHES</span>
              <span style="font-size:11px;font-weight:800;color:#34d399;">${mine.length} active</span>
            </div>
            <div style="display:flex;flex-direction:column;gap:9px;flex:1;">
              ${
                mine.length
                  ? mine
                      .map(([code, ch]) => {
                        const opp = Object.values(ch.members || {}).find((m) => m.uid !== uid);
                        const isLive = ch.status === "active";
                        const badgeBg = isLive
                          ? "rgba(34,245,158,0.16);color:#6ee7b7;"
                          : "rgba(250,204,21,0.15);color:#fde047;";
                        return `
                          <button type="button" onclick="taskoraOpenBet('${esc(code)}')" class="tka-subcard" style="width:100%;padding:12px;display:flex;align-items:center;justify-content:space-between;gap:10px;text-align:left;cursor:pointer;transition:border-color 0.16s;">
                            <div style="display:flex;align-items:center;gap:10px;min-width:0;">
                              ${avatarHTML(opp ? opp.name : ch.title, isLive ? "" : "amber", "sm")}
                              <div style="min-width:0;">
                                <div style="font-size:13px;font-weight:800;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(ch.title || "Focus Battle")}</div>
                                <div style="font-size:11px;color:#94a3b8;margin-top:3px;display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                                  <span style="color:#facc15;font-weight:700;">${Number(ch.stake || 0) * 2} pts</span>
                                  <span>· ${Number(ch.goalMinutes || 0)}m</span>
                                  <span style="font-size:9px;font-weight:900;padding:2px 6px;border-radius:6px;text-transform:uppercase;background:${badgeBg}">${esc(ch.status || "open")}</span>
                                </div>
                              </div>
                            </div>
                            <i class="fa-solid fa-chevron-right" style="font-size:11px;color:#64748b;"></i>
                          </button>
                        `;
                      })
                      .join("")
                  : `
                    <div class="tka-subcard" style="padding:22px 14px;text-align:center;">
                      <div style="font-size:12px;color:#94a3b8;">No active matches yet.</div>
                      <button type="button" onclick="taskoraSetArenaView('create')" style="margin-top:8px;background:transparent;border:none;color:#34d399;font-size:12px;font-weight:800;cursor:pointer;">
                        Create a battle or join an invite code →
                      </button>
                    </div>
                  `
              }
            </div>
          </div>

          <!-- Right: YOUR RECORD -->
          <div style="display:flex;flex-direction:column;">
            <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;padding:0 2px;">
              <span style="font-size:11px;font-weight:900;letter-spacing:0.14em;color:#cbd5e1;">YOUR RECORD</span>
              <span style="font-size:11px;color:#64748b;font-weight:700;">${history.length} matches</span>
            </div>
            <div class="tka-subcard" style="padding:14px;flex:1;display:flex;flex-direction:column;">
              <div style="display:grid;grid-template-columns:repeat(3,1fr);text-align:center;padding-bottom:12px;border-bottom:1px solid rgba(255,255,255,0.07);">
                <div>
                  <div style="font-size:11px;color:#94a3b8;font-weight:600;">Won</div>
                  <div class="tka-tabular" style="font-size:22px;font-weight:900;color:#22f59e;margin-top:2px;">${wins}</div>
                </div>
                <div style="border-left:1px solid rgba(255,255,255,0.07);border-right:1px solid rgba(255,255,255,0.07);">
                  <div style="font-size:11px;color:#94a3b8;font-weight:600;">Lost</div>
                  <div class="tka-tabular" style="font-size:22px;font-weight:900;color:#ff6b6b;margin-top:2px;">${losses}</div>
                </div>
                <div>
                  <div style="font-size:11px;color:#94a3b8;font-weight:600;">Expired</div>
                  <div class="tka-tabular" style="font-size:22px;font-weight:900;color:#fbbf24;margin-top:2px;">${expired}</div>
                </div>
              </div>

              <div style="display:flex;flex-direction:column;gap:7px;margin-top:12px;flex:1;">
                ${
                  visibleHistory.length
                    ? visibleHistory
                        .map(([code, h]) => {
                          const isWin = h.status === "completed" && h.winnerUid === uid;
                          const isLoss = h.status === "completed" && h.winnerUid !== uid;
                          const outcomeLabel = isWin
                            ? `+${Number(h.stake || 0) * 2} PTS`
                            : isLoss
                            ? `−${Number(h.stake || 0)} PTS`
                            : h.status === "cancelled"
                            ? "CANCELLED"
                            : "EXPIRED";
                          const outcomeColor = isWin ? "#22f59e" : isLoss ? "#ff6b6b" : "#94a3b8";
                          const isOpen = expandedHistoryCode === code;
                          const opp = Object.values(h.members || {}).find((m) => m.uid !== uid);
                          return `
                            <div style="border-radius:11px;background:#0b111e;border:1px solid rgba(255,255,255,0.06);overflow:hidden;">
                              <button type="button" onclick="taskoraToggleHistoryRow('${esc(code)}')" style="width:100%;padding:9px 11px;background:transparent;border:none;display:flex;align-items:center;justify-content:space-between;gap:8px;cursor:pointer;text-align:left;">
                                <span style="font-size:12px;font-weight:700;color:#e2e8f0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(h.title || code)}</span>
                                <span style="display:flex;align-items:center;gap:7px;flex-shrink:0;">
                                  <span style="font-size:10px;font-weight:900;color:${outcomeColor};">${outcomeLabel}</span>
                                  <i class="fa-solid fa-chevron-down" style="font-size:9px;color:#64748b;transform:${isOpen ? "rotate(180deg)" : "none"};transition:transform 0.16s;"></i>
                                </span>
                              </button>
                              ${
                                isOpen
                                  ? `
                                <div style="padding:7px 11px 9px;border-top:1px solid rgba(255,255,255,0.05);font-size:11px;color:#94a3b8;display:flex;align-items:center;justify-content:space-between;gap:8px;">
                                  <span>vs <strong style="color:#e2e8f0;">${esc(opp?.name || "Rival")}</strong> · ${Number(h.goalMinutes || 0)}m</span>
                                  <span style="font-family:ui-monospace,monospace;">${esc(code)}</span>
                                </div>
                              `
                                  : ""
                              }
                            </div>
                          `;
                        })
                        .join("")
                    : `<div style="font-size:11px;color:#64748b;text-align:center;padding:12px 0;">No completed matches yet.</div>`
                }
              </div>

              ${
                history.length > 4
                  ? `<button type="button" onclick="taskoraToggleFullHistory()" class="tka-btn tka-btn-ghost" style="width:100%;margin-top:10px;min-height:36px;padding:8px 10px;font-size:11px;">
                      <i class="fa-solid fa-clock-rotate-left"></i> ${window.taskoraFullHistory ? "HIDE FULL HISTORY" : "SHOW FULL HISTORY (" + history.length + ")"}
                    </button>`
                  : ""
              }
            </div>
          </div>
        </div>
      </div>
    `;
  }

  /** SCREEN 1: CREATE BATTLE (All fields customizable + up to 3 quick-access presets each) */
  function renderCreateView() {
    const goalPresets = [15, 30, 60];
    const stakePresets = [50, 100, 200];
    const deadlinePresets = [2, 6, 12];
    const sliderVal = Math.min(180, Math.max(1, createForm.goalMinutes));

    return `
      <div class="tka-card" style="max-width:480px;margin:0 auto;">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;">
          <button type="button" class="tka-back-btn" onclick="taskoraSetArenaView('lobby')">
            <i class="fa-solid fa-chevron-left"></i> LOBBY
          </button>
          <span style="font-size:10px;font-weight:900;letter-spacing:0.18em;color:#facc15;background:rgba(250,204,21,0.12);border:1px solid rgba(250,204,21,0.28);padding:4px 10px;border-radius:999px;">1V1 DUEL</span>
        </div>

        <h2 class="tka-title" style="text-align:center;margin-bottom:20px;">CREATE BATTLE</h2>

        <!-- Battle Title (Custom) -->
        <div style="margin-bottom:18px;">
          <label class="tka-label" for="tkaCreateTitle">BATTLE TITLE</label>
          <input
            id="tkaCreateTitle"
            type="text"
            maxlength="40"
            value="${esc(createForm.title)}"
            oninput="taskoraUpdateCreateField('title', this.value, false)"
            placeholder="Focus Battle"
            class="tka-input"
          />
        </div>

        <!-- Focus Goal (Minutes) — 3 Quick Presets + Slider + Custom Input -->
        <div style="margin-bottom:18px;">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;">
            <label class="tka-label" for="tkaCreateGoalInput" style="margin:0;">FOCUS GOAL (MINUTES)</label>
            <span id="tkaGoalBadge" class="tka-tabular" style="font-size:12px;font-weight:900;color:#22f59e;">${createForm.goalMinutes} min</span>
          </div>
          <div class="tka-stake-grid">
            ${goalPresets
              .map(
                (mins) => `
              <button
                type="button"
                data-goal-preset="${mins}"
                class="tka-stake-pill ${createForm.goalMinutes === mins ? "active" : ""}"
                onclick="taskoraUpdateCreateField('goalMinutes', ${mins}, true)"
              >${mins} min</button>
            `
              )
              .join("")}
          </div>
          <div style="margin-top:11px;">
            <input
              id="tkaCreateGoalRange"
              type="range"
              min="1"
              max="180"
              step="1"
              value="${sliderVal}"
              oninput="taskoraUpdateCreateField('goalMinutes', this.value, false)"
              class="tka-slider"
            />
          </div>
          <div class="tka-custom-row">
            <button type="button" class="tka-step-btn" onclick="taskoraStepCreateField('goalMinutes', -5)">−</button>
            <div class="tka-custom-num-wrap">
              <input
                id="tkaCreateGoalInput"
                type="number"
                min="1"
                max="360"
                step="1"
                value="${createForm.goalMinutes}"
                oninput="taskoraUpdateCreateField('goalMinutes', this.value, false)"
                onblur="this.value = ${createForm.goalMinutes}; taskoraUpdateCreateField('goalMinutes', this.value, true)"
                class="tka-custom-num"
                aria-label="Custom focus goal minutes"
              />
              <span class="tka-custom-unit">min</span>
            </div>
            <button type="button" class="tka-step-btn" onclick="taskoraStepCreateField('goalMinutes', 5)">+</button>
          </div>
        </div>

        <!-- Stake Points — 3 Quick Presets + Custom Input -->
        <div style="margin-bottom:18px;">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;">
            <label class="tka-label" for="tkaCreateStakeInput" style="margin:0;">STAKE POINTS</label>
            <span style="font-size:11px;color:#94a3b8;">Prize: <strong id="tkaPrizeBadge" class="tka-tabular" style="color:#facc15;">${createForm.stake * 2} pts</strong></span>
          </div>
          <div class="tka-stake-grid">
            ${stakePresets
              .map(
                (pts) => `
              <button
                type="button"
                data-stake-preset="${pts}"
                class="tka-stake-pill ${createForm.stake === pts ? "active" : ""}"
                onclick="taskoraUpdateCreateField('stake', ${pts}, true)"
              >${pts} pts</button>
            `
              )
              .join("")}
          </div>
          <div class="tka-custom-row">
            <button type="button" class="tka-step-btn" onclick="taskoraStepCreateField('stake', -10)">−</button>
            <div class="tka-custom-num-wrap">
              <input
                id="tkaCreateStakeInput"
                type="number"
                min="1"
                step="1"
                value="${createForm.stake}"
                oninput="taskoraUpdateCreateField('stake', this.value, false)"
                onblur="this.value = ${createForm.stake}; taskoraUpdateCreateField('stake', this.value, true)"
                class="tka-custom-num"
                aria-label="Custom stake points"
              />
              <span class="tka-custom-unit">pts</span>
            </div>
            <button type="button" class="tka-step-btn" onclick="taskoraStepCreateField('stake', 10)">+</button>
          </div>
        </div>

        <!-- Deadline (Hours) — 3 Quick Presets + Custom Input -->
        <div style="margin-bottom:22px;">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;">
            <label class="tka-label" for="tkaCreateDeadlineInput" style="margin:0;">DEADLINE (HOURS)</label>
            <span id="tkaDeadlineBadge" class="tka-tabular" style="font-size:12px;font-weight:900;color:#cbd5e1;">${createForm.deadlineHours} ${createForm.deadlineHours === 1 ? "hr" : "hrs"}</span>
          </div>
          <div class="tka-stake-grid">
            ${deadlinePresets
              .map(
                (hr) => `
              <button
                type="button"
                data-deadline-preset="${hr}"
                class="tka-stake-pill ${createForm.deadlineHours === hr ? "active" : ""}"
                onclick="taskoraUpdateCreateField('deadlineHours', ${hr}, true)"
              >${hr} hrs</button>
            `
              )
              .join("")}
          </div>
          <div class="tka-custom-row">
            <button type="button" class="tka-step-btn" onclick="taskoraStepCreateField('deadlineHours', -1)">−</button>
            <div class="tka-custom-num-wrap">
              <input
                id="tkaCreateDeadlineInput"
                type="number"
                min="1"
                max="168"
                step="1"
                value="${createForm.deadlineHours}"
                oninput="taskoraUpdateCreateField('deadlineHours', this.value, false)"
                onblur="this.value = ${createForm.deadlineHours}; taskoraUpdateCreateField('deadlineHours', this.value, true)"
                class="tka-custom-num"
                aria-label="Custom deadline hours"
              />
              <span class="tka-custom-unit">hrs</span>
            </div>
            <button type="button" class="tka-step-btn" onclick="taskoraStepCreateField('deadlineHours', 1)">+</button>
          </div>
        </div>

        <!-- Primary Gold CTA -->
        <button id="tkaGenerateBattleBtn" type="button" class="tka-btn tka-btn-gold" style="width:100%;font-size:13px;" onclick="createTaskoraChallenge()">
          <i class="fa-solid fa-fire"></i> GENERATE BATTLE
        </button>

        <div style="margin-top:12px;text-align:center;font-size:12px;color:#94a3b8;display:flex;align-items:center;justify-content:center;gap:6px;">
          <i class="fa-solid fa-coins" style="color:#facc15;font-size:11px;"></i>
          <span>Available user points: <strong class="tka-tabular" style="color:#fde047;">${points().toLocaleString()} pts</strong></span>
        </div>
      </div>
    `;
  }

  /** SCREENS 6 & 7: AVAILABLE BATTLES / FIND A BATTLE (REAL FIREBASE /publicChallenges) */
  function renderFindView() {
    const rows = Object.entries(publicChallenges)
      .filter(([, ch]) => ch && ch.status === "open" && ch.createdBy !== uid)
      .sort((a, b) => (b[1].createdAt || 0) - (a[1].createdAt || 0));
    const isGrid = findLayout === "grid";

    return `
      <div class="tka-card">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:12px;">
          <button type="button" class="tka-back-btn" onclick="taskoraSetArenaView('lobby')">
            <i class="fa-solid fa-chevron-left"></i> LOBBY
          </button>
          <div style="display:flex;align-items:center;gap:6px;">
            <div style="display:inline-flex;background:#0b111e;border:1px solid rgba(255,255,255,0.1);border-radius:10px;padding:3px;">
              <button type="button" onclick="taskoraSetFindLayout('grid')" style="border:none;border-radius:7px;padding:5px 9px;font-size:11px;font-weight:800;cursor:pointer;background:${isGrid ? "rgba(34,245,158,0.18)" : "transparent"};color:${isGrid ? "#6ee7b7" : "#94a3b8"};">
                <i class="fa-solid fa-grip"></i> Grid
              </button>
              <button type="button" onclick="taskoraSetFindLayout('list')" style="border:none;border-radius:7px;padding:5px 9px;font-size:11px;font-weight:800;cursor:pointer;background:${!isGrid ? "rgba(34,245,158,0.18)" : "transparent"};color:${!isGrid ? "#6ee7b7" : "#94a3b8"};">
                <i class="fa-solid fa-list"></i> List
              </button>
            </div>
            <button type="button" onclick="document.getElementById('tkaDiagModal').classList.add('active')" title="Firebase Diagnostics" style="width:32px;height:32px;border-radius:10px;background:#0b111e;border:1px solid rgba(255,255,255,0.1);color:#94a3b8;cursor:pointer;">
              <i class="fa-solid fa-gear"></i>
            </button>
          </div>
        </div>

        <div style="text-align:center;margin-bottom:16px;">
          <h2 class="tka-title">${isGrid ? "AVAILABLE BATTLES" : "FIND A BATTLE"}</h2>
          <p class="tka-subtitle">Public matchmaking · Live Firebase Arena</p>
        </div>

        <!-- Quick Invite Code Input + Refresh Arena -->
        <div style="display:flex;flex-wrap:wrap;gap:10px;margin-bottom:18px;">
          <div style="flex:1;min-width:210px;display:flex;align-items:center;gap:8px;background:#0b111e;border:1px solid rgba(255,255,255,0.1);border-radius:13px;padding:4px 6px 4px 12px;">
            <i class="fa-solid fa-key" style="color:#64748b;font-size:12px;"></i>
            <input
              id="tkaQuickCodeInput"
              type="text"
              maxlength="6"
              value="${esc(joinInputCode)}"
              oninput="taskoraSetJoinCode(this.value)"
              placeholder="ENTER INVITE CODE"
              class="tka-input-mono"
              style="flex:1;background:transparent;border:none;color:#fff;font-size:12px;outline:none;padding:8px 0;"
            />
            <button type="button" onclick="taskoraOpenJoinWithCode(document.getElementById('tkaQuickCodeInput').value)" class="tka-btn tka-btn-emerald" style="min-height:34px;padding:6px 12px;font-size:11px;border-radius:9px;">
              FIND
            </button>
          </div>
          <button type="button" class="tka-btn tka-btn-emerald-outline" style="min-height:42px;" onclick="taskoraRefreshPublicChallenges()">
            <i class="fa-solid fa-rotate"></i> Refresh Arena
          </button>
        </div>

        <!-- Live Public Battles -->
        ${
          rows.length
            ? isGrid
              ? `
            <div class="tka-grid-2">
              ${rows
                .map(([code, ch], idx) => {
                  const warm = idx % 2 === 1;
                  return `
                    <div class="tka-subcard" style="padding:16px;display:flex;flex-direction:column;justify-content:space-between;">
                      <div>
                        <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px;">
                          <div style="min-width:0;">
                            <div style="font-size:14px;font-weight:900;color:#fff;text-transform:uppercase;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(ch.title || "FOCUS BATTLE")}</div>
                            <div style="font-size:11px;color:#94a3b8;margin-top:2px;">Host ${esc(ch.creatorName || "Taskora player")}</div>
                          </div>
                          <span style="font-size:10px;font-family:ui-monospace,monospace;font-weight:800;color:#64748b;background:rgba(255,255,255,0.05);padding:3px 7px;border-radius:6px;">${esc(code)}</span>
                        </div>
                        <div style="margin-top:14px;display:flex;flex-direction:column;gap:6px;font-size:12px;">
                          <div style="display:flex;justify-content:space-between;">
                            <span style="color:#94a3b8;">Duration</span>
                            <strong class="tka-tabular" style="color:#fff;">${Number(ch.goalMinutes || 0)} min</strong>
                          </div>
                          <div style="display:flex;justify-content:space-between;">
                            <span style="color:#94a3b8;">Stake</span>
                            <strong class="tka-tabular" style="color:#facc15;">${Number(ch.stake || 0)} pts</strong>
                          </div>
                        </div>
                      </div>
                      <button type="button" onclick="taskoraOpenJoinWithCode('${esc(code)}')" class="tka-btn ${warm ? "tka-btn-coral" : "tka-btn-emerald"}" style="width:100%;margin-top:14px;min-height:38px;padding:9px 12px;">
                        JOIN BATTLE
                      </button>
                    </div>
                  `;
                })
                .join("")}
            </div>
          `
              : `
            <div style="display:flex;flex-direction:column;gap:10px;">
              ${rows
                .map(
                  ([code, ch], idx) => `
                <div class="tka-subcard" style="padding:12px 14px;display:flex;align-items:center;justify-content:space-between;gap:12px;">
                  <div style="display:flex;align-items:center;gap:12px;min-width:0;">
                    ${avatarHTML(ch.creatorName || "Host", idx % 2 === 1 ? "rival" : "", "")}
                    <div style="min-width:0;">
                      <div style="font-size:14px;font-weight:800;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(ch.creatorName || "Taskora player")}</div>
                      <div style="font-size:11px;color:#94a3b8;margin-top:2px;display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                        <strong style="color:#facc15;">${Number(ch.stake || 0)} pts</strong>
                        <span>${Number(ch.goalMinutes || 0)} min</span>
                        <span style="color:#64748b;">${esc(ch.title || "Focus Battle")}</span>
                      </div>
                    </div>
                  </div>
                  <button type="button" onclick="taskoraOpenJoinWithCode('${esc(code)}')" class="tka-btn tka-btn-emerald" style="min-height:36px;padding:8px 18px;flex-shrink:0;">
                    JOIN
                  </button>
                </div>
              `
                )
                .join("")}
            </div>
          `
            : `
          <div class="tka-subcard" style="padding:28px 16px;text-align:center;">
            <div style="font-size:13px;font-weight:800;color:#cbd5e1;">No open public battles right now.</div>
            <p style="font-size:11px;color:#64748b;margin:6px 0 14px;">Enter a friend's 6-character code above, or create a new battle to host one.</p>
            <button type="button" class="tka-btn tka-btn-gold" onclick="taskoraSetArenaView('create')">CREATE BATTLE</button>
          </div>
        `
        }
      </div>
    `;
  }

  /** SCREEN 3: BATTLE JOINING (ACCEPT BATTLE WITH LIVE FIREBASE PREVIEW) */
  function renderJoinView() {
    const p = joinPreview;
    const displayName = getMyDisplayName();
    return `
      <div class="tka-card" style="max-width:460px;margin:0 auto;">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;">
          <button type="button" class="tka-back-btn" onclick="taskoraSetArenaView('find')">
            <i class="fa-solid fa-chevron-left"></i> AVAILABLE BATTLES
          </button>
          <span style="font-size:11px;font-family:ui-monospace,monospace;font-weight:800;color:#34d399;">${esc(joinInputCode || "------")}</span>
        </div>

        <div style="text-align:center;margin-bottom:18px;">
          <h2 class="tka-title">BATTLE JOINING</h2>
          <p class="tka-subtitle">Accept Battle &amp; Lock Stake</p>
        </div>

        <!-- Invite Code Input + Live Lookup -->
        <div style="margin-bottom:16px;">
          <label class="tka-label" for="tkaJoinCodeInput">INVITE CODE</label>
          <div style="display:flex;gap:8px;">
            <input
              id="tkaJoinCodeInput"
              type="text"
              maxlength="6"
              value="${esc(joinInputCode)}"
              oninput="taskoraSetJoinCode(this.value)"
              placeholder="Enter 6-char code"
              class="tka-input tka-input-mono"
              style="flex:1;"
            />
            <button type="button" class="tka-btn tka-btn-ghost" onclick="taskoraLookupJoinCode(document.getElementById('tkaJoinCodeInput').value)" ${joinLookupPending ? "disabled" : ""}>
              ${joinLookupPending ? "..." : "CHECK"}
            </button>
          </div>
          ${joinLookupError ? `<div style="font-size:11px;color:#fb7185;margin-top:6px;">${esc(joinLookupError)}</div>` : ""}
        </div>

        <!-- Stake / Goal / Deadline Summary Bar -->
        <div class="tka-subcard" style="display:grid;grid-template-columns:repeat(3,1fr);text-align:center;padding:14px 8px;margin-bottom:20px;">
          <div>
            <div style="font-size:10px;font-weight:800;letter-spacing:0.12em;color:#64748b;">STAKE</div>
            <div class="tka-tabular" style="font-size:15px;font-weight:900;color:#fff;margin-top:4px;">${p ? p.stake + " pts" : "--"}</div>
          </div>
          <div style="border-left:1px solid rgba(255,255,255,0.07);border-right:1px solid rgba(255,255,255,0.07);">
            <div style="font-size:10px;font-weight:800;letter-spacing:0.12em;color:#64748b;">GOAL</div>
            <div class="tka-tabular" style="font-size:15px;font-weight:900;color:#fff;margin-top:4px;">${p ? p.goalMinutes + " min" : "--"}</div>
          </div>
          <div>
            <div style="font-size:10px;font-weight:800;letter-spacing:0.12em;color:#64748b;">DEADLINE</div>
            <div class="tka-tabular" style="font-size:15px;font-weight:900;color:#fff;margin-top:4px;">${p ? p.deadlineHours + " hrs" : "--"}</div>
          </div>
        </div>

        <!-- YOU VS RIVAL Preview -->
        <div style="text-align:center;margin-bottom:20px;">
          <div style="font-size:12px;font-weight:900;letter-spacing:0.16em;margin-bottom:14px;">
            <span style="color:#22f59e;">YOU</span>
            <span style="color:#64748b;margin:0 6px;">VS</span>
            <span style="color:#ff6b6b;">RIVAL</span>
          </div>
          <div style="display:flex;align-items:center;justify-content:center;gap:20px;">
            <div style="display:flex;flex-direction:column;align-items:center;gap:6px;">
              ${avatarHTML(displayName, "", "lg")}
              <span style="font-size:11px;font-weight:700;color:#cbd5e1;max-width:100px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(displayName)}</span>
            </div>
            <span style="font-size:18px;font-weight:900;font-style:italic;color:#64748b;">VS</span>
            <div style="display:flex;flex-direction:column;align-items:center;gap:6px;">
              ${avatarHTML(p?.rivalName || "?", "rival", "lg")}
              <span style="font-size:11px;font-weight:700;color:#cbd5e1;max-width:100px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(p?.rivalName || "Enter code")}</span>
            </div>
          </div>
        </div>

        <!-- Accept & Pay Stake CTA -->
        <button id="tkaAcceptJoinBtn" type="button" class="tka-btn tka-btn-emerald" style="width:100%;font-size:13px;" onclick="joinTaskoraChallenge(document.getElementById('tkaJoinCodeInput').value)">
          ACCEPT BATTLE &amp; PAY STAKE
        </button>
        <div style="text-align:center;font-size:11px;color:#64748b;margin-top:10px;">
          ${p ? `Prize pool: <strong style="color:#facc15;">${p.stake * 2} PTS</strong> · Winner takes all` : "Your balance: " + points().toLocaleString() + " pts"}
        </div>
      </div>
    `;
  }

  /** SCREEN 2 (OPEN RADAR), READY, ACTIVE HUB, OR ENDED MATCH DETAIL */
  function renderMatchView(ch) {
    const members = Object.values(ch.members || {});
    const me = ch.members?.[uid];
    const opp = members.find((m) => m.uid !== uid);
    const mineMs = elapsed(me);
    const oppMs = elapsed(opp);
    const goal = Number(ch.goalMinutes ?? ch.goal ?? 60) * 60000;
    const stakeValue = Number(ch.stake ?? ch.stakePoints ?? ch.points ?? ch.betPoints ?? 0);
    const deadline = Number(ch.endsAt || 0);
    const pct = Math.min(100, Math.round((mineMs / Math.max(1, goal)) * 100));
    const oppPct = Math.min(100, Math.round((oppMs / Math.max(1, goal)) * 100));

    // SCREEN 2: WAITING FOR OPPONENT (RADAR)
    if (ch.status === "open") {
      return `
        <div class="tka-card" style="max-width:460px;margin:0 auto;text-align:center;">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:14px;">
            <button type="button" class="tka-back-btn" onclick="taskoraBackToChallengeList()">
              <i class="fa-solid fa-chevron-left"></i> LOBBY
            </button>
            <span style="font-size:10px;font-weight:900;letter-spacing:0.16em;color:#facc15;background:rgba(250,204,21,0.12);padding:4px 10px;border-radius:999px;">OPEN ARENA</span>
          </div>

          <!-- Player Header -->
          <div style="display:flex;align-items:center;justify-content:center;gap:12px;margin-bottom:18px;">
            ${avatarHTML(me?.name || getMyDisplayName(), "", "")}
            <div style="text-align:left;">
              <div style="font-size:15px;font-weight:900;color:#fff;">${esc(me?.name || getMyDisplayName())}</div>
              <div style="font-size:12px;color:#94a3b8;">Waiting for opponent...</div>
            </div>
          </div>

          <!-- Character Code + Copy Invite -->
          <div style="margin-bottom:10px;">
            <div style="font-size:10px;font-weight:800;letter-spacing:0.2em;color:#94a3b8;margin-bottom:8px;">CHARACTER CODE</div>
            <div style="display:flex;align-items:center;justify-content:center;gap:10px;flex-wrap:wrap;">
              <div class="tka-input-mono" style="padding:11px 20px;border-radius:13px;background:#0b111e;border:1px solid rgba(255,255,255,0.12);font-size:20px;color:#fff;">
                ${esc(activeCode)}
              </div>
              <button type="button" class="tka-btn tka-btn-gold" onclick="copyChallengeCode()">
                COPY INVITE
              </button>
            </div>
          </div>

          <!-- Animated Emerald Radar Scanner -->
          <div class="tka-radar-wrap">
            <div class="tka-radar-dish">
              <div class="tka-radar-ring" style="inset:20px;"></div>
              <div class="tka-radar-ring" style="inset:46px;"></div>
              <div class="tka-radar-ring" style="inset:72px;"></div>
              <div style="position:absolute;left:0;right:0;top:50%;height:1px;background:rgba(34,245,158,0.16);"></div>
              <div style="position:absolute;top:0;bottom:0;left:50%;width:1px;background:rgba(34,245,158,0.16);"></div>
              <div class="tka-radar-sweep"></div>
              <span class="tka-radar-blip" style="top:44px;left:48px;background:#facc15;box-shadow:0 0 12px #facc15;"></span>
              <span class="tka-radar-blip" style="bottom:38px;left:64px;background:#22f59e;box-shadow:0 0 10px #22f59e;animation-delay:0.65s;"></span>
              <span class="tka-radar-blip" style="top:76px;right:40px;background:#fde047;box-shadow:0 0 10px #fde047;animation-delay:1.25s;"></span>
              <span style="position:absolute;top:50%;left:50%;width:10px;height:10px;border-radius:50%;background:#22f59e;transform:translate(-50%,-50%);box-shadow:0 0 12px #22f59e;"></span>
            </div>
          </div>

          <div style="font-size:16px;font-weight:900;letter-spacing:0.14em;color:#fff;">SEARCHING FOR A RIVAL</div>
          <p style="font-size:12px;color:#94a3b8;margin:6px 0 18px;">
            ${esc(ch.title || "Focus Battle")} · ${Number(ch.goalMinutes || 60)} min · <strong style="color:#facc15;">${stakeValue * 2} PTS prize</strong>
          </p>

          <div style="display:flex;flex-direction:column;gap:10px;">
            <button type="button" class="tka-btn tka-btn-ghost" style="width:100%;" onclick="shareTaskoraChallenge()">
              <i class="fa-solid fa-share-nodes"></i> SHARE INVITE
            </button>
            ${
              ch.createdBy === uid
                ? `<button type="button" class="tka-btn tka-btn-outline-coral" style="width:100%;" onclick="taskoraLeaveChallenge('${esc(activeCode)}')">CANCEL CHALLENGE</button>`
                : `<button type="button" class="tka-btn tka-btn-emerald" style="width:100%;" onclick="taskoraAcceptBet('${esc(activeCode)}')">ACCEPT BATTLE · ${stakeValue} PTS</button>`
            }
          </div>
        </div>
      `;
    }

    // READY / ACTIVE / COMPLETED / FAILED / CANCELLED HUB
    const statusLabel =
      ch.status === "ready"
        ? "FIGHTERS READY"
        : ch.status === "active"
        ? "BATTLE IN PROGRESS"
        : ch.status === "completed"
        ? "BATTLE COMPLETE"
        : ch.status === "cancelled"
        ? "CANCELLED"
        : "TIME EXPIRED";
    const pomo = window.taskoraGetPomoDefaults?.() || { work: 25, short: 5, long: 15 };
    const effectiveWorkMin = getEffectiveWorkMinutes(ch, null, pomo);
    const isWinner = ch.status === "completed" && ch.winnerUid === uid;
    const claimed = !!me?.payoutApplied;

    return `
      <div class="tka-card" style="max-width:540px;margin:0 auto;">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:14px;">
          <button type="button" class="tka-back-btn" onclick="taskoraBackToChallengeList()">
            <i class="fa-solid fa-chevron-left"></i> BATTLE LOBBY
          </button>
          <span style="font-size:10px;font-weight:900;letter-spacing:0.14em;padding:5px 10px;border-radius:999px;background:rgba(34,245,158,0.14);color:#6ee7b7;">${statusLabel}</span>
        </div>

        <div style="text-align:center;margin-bottom:18px;">
          <div class="tka-eyebrow">MATCH ${esc(activeCode)}</div>
          <h2 class="tka-title">${esc(ch.title || "FOCUS BATTLE")}</h2>
          <p class="tka-subtitle">First fighter to reach ${Number(ch.goalMinutes || 60)} min wins ${stakeValue * 2} PTS</p>
        </div>

        <!-- Fighters Progress Comparison -->
        <div class="tka-subcard" style="padding:16px;display:grid;grid-template-columns:1fr auto 1fr;align-items:center;gap:12px;margin-bottom:14px;">
          <div style="min-width:0;">
            <div style="display:flex;align-items:center;gap:8px;margin-bottom:8px;">
              ${avatarHTML(me?.name || "You", "", "sm")}
              <div style="min-width:0;">
                <div style="font-size:12px;font-weight:900;color:#22f59e;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(me?.name || "You")}</div>
                <div class="tka-tabular" style="font-size:11px;color:#94a3b8;">${fmt(mineMs)}</div>
              </div>
            </div>
            <div class="tka-prog-track"><div class="tka-prog-fill" style="width:${pct}%"></div></div>
            <div class="tka-tabular" style="font-size:16px;font-weight:900;color:#22f59e;margin-top:5px;">${pct}%</div>
          </div>

          <div style="font-size:16px;font-weight:900;font-style:italic;color:#64748b;">VS</div>

          <div style="min-width:0;text-align:right;">
            <div style="display:flex;align-items:center;justify-content:flex-end;gap:8px;margin-bottom:8px;">
              <div style="min-width:0;">
                <div style="font-size:12px;font-weight:900;color:#ff6b6b;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(opp?.name || "Rival")}</div>
                <div class="tka-tabular" style="font-size:11px;color:#94a3b8;">${fmt(oppMs)}</div>
              </div>
              ${avatarHTML(opp?.name || "?", "rival", "sm")}
            </div>
            <div class="tka-prog-track" style="display:flex;justify-content:flex-end;"><div class="tka-prog-fill rival" style="width:${oppPct}%"></div></div>
            <div class="tka-tabular" style="font-size:16px;font-weight:900;color:#ff6b6b;margin-top:5px;">${oppPct}%</div>
          </div>
        </div>

        <!-- 3-Column Stats Bar -->
        <div class="tka-subcard" style="display:grid;grid-template-columns:repeat(3,1fr);text-align:center;padding:12px 8px;margin-bottom:16px;">
          <div>
            <div style="font-size:10px;font-weight:800;color:#64748b;">FOCUS GOAL</div>
            <div class="tka-tabular" style="font-size:14px;font-weight:900;color:#fff;margin-top:3px;">${fmt(goal)}</div>
          </div>
          <div style="border-left:1px solid rgba(255,255,255,0.07);border-right:1px solid rgba(255,255,255,0.07);">
            <div style="font-size:10px;font-weight:800;color:#64748b;">PRIZE POOL</div>
            <div class="tka-tabular" style="font-size:14px;font-weight:900;color:#facc15;margin-top:3px;">${stakeValue * 2} PTS</div>
          </div>
          <div>
            <div style="font-size:10px;font-weight:800;color:#64748b;">DEADLINE</div>
            <div class="tka-tabular" style="font-size:14px;font-weight:900;color:#fff;margin-top:3px;">${deadline ? fmt(Math.max(0, deadline - Date.now())) : "--"}</div>
          </div>
        </div>

        ${
          ch.status === "ready"
            ? `
          <div class="tka-subcard" style="padding:18px;text-align:center;margin-bottom:12px;">
            <div style="font-size:26px;margin-bottom:6px;">⚔️</div>
            <div style="font-size:14px;font-weight:900;color:#fff;">BOTH FIGHTERS LOCKED IN</div>
            <p style="font-size:11px;color:#94a3b8;margin:6px 0 0;">
              ${
                members.length === 2 && members.every((m) => m.stakePaid)
                  ? "Stakes confirmed. Launching live battle automatically…"
                  : "Confirming both fighters' stakes in Firebase…"
              }
            </p>
          </div>
        `
            : ""
        }

        ${
          ch.status === "active" && me && !ch.winnerUid
            ? `
          <div class="tka-subcard" style="padding:16px;margin-bottom:12px;border-color:rgba(34,245,158,0.28);">
            <div style="font-size:11px;color:#94a3b8;margin-bottom:12px;">
              Pomodoro cycle: <strong style="color:#fff;">${effectiveWorkMin}m</strong> focus · <strong style="color:#fff;">${pomo.short}m</strong> short break · <strong style="color:#fff;">${pomo.long}m</strong> long break
            </div>
            <button type="button" class="tka-btn tka-btn-emerald" style="width:100%;font-size:13px;" onclick="taskoraOpenBattleTimer()">
              <i class="fa-solid fa-gamepad"></i> ENTER LIVE BATTLE ARENA
            </button>
          </div>
        `
            : ""
        }

        ${
          ["ready", "active"].includes(ch.status) && me
            ? `<button type="button" class="tka-btn tka-btn-outline-coral" style="width:100%;" onclick="taskoraLeaveChallenge('${esc(activeCode)}')">
                <i class="fa-solid fa-right-from-bracket"></i> LEAVE CHALLENGE
              </button>`
            : ""
        }

        ${
          ch.status === "completed" || ch.status === "failed"
            ? `
          <div class="tka-subcard" style="padding:20px;text-align:center;margin-bottom:12px;">
            ${ch.status === "failed" ? hourglassSVG(72) : isWinner ? trophySVG(72) : crossedSwordsSVG(72)}
            <div style="font-size:20px;font-weight:900;margin-top:10px;color:${ch.status === "failed" ? "#facc15" : isWinner ? "#22f59e" : "#ff6b6b"};">
              ${ch.status === "failed" ? "TIME EXPIRED" : isWinner ? "VICTORY!" : "DEFEAT"}
            </div>
            <p style="font-size:12px;color:#94a3b8;margin:6px 0 14px;">
              ${
                ch.status === "completed"
                  ? "Winner: " + esc(ch.winnerName || "Player")
                  : "Neither fighter completed the goal before the deadline."
              }
            </p>
            ${
              isWinner && !claimed
                ? `<button type="button" class="tka-btn tka-btn-emerald" style="width:100%;margin-bottom:8px;" onclick="taskoraClaimPrize()">CLAIM ${stakeValue * 2} POINTS</button>`
                : ""
            }
            <button type="button" class="tka-btn tka-btn-ghost" style="width:100%;" onclick="taskoraDeleteEnded('${esc(activeCode)}')">REMOVE FROM LOBBY</button>
          </div>
        `
            : ""
        }

        ${
          ch.status === "cancelled"
            ? `
          <div class="tka-subcard" style="padding:20px;text-align:center;">
            <div style="font-size:28px;margin-bottom:6px;">🚪</div>
            <div style="font-size:16px;font-weight:900;color:#fff;">CHALLENGE CANCELLED</div>
            <p style="font-size:12px;color:#94a3b8;margin:6px 0 14px;">A fighter withdrew before the battle started. Any paid stake is refunded automatically.</p>
            <button type="button" class="tka-btn tka-btn-ghost" style="width:100%;" onclick="taskoraDeleteEnded('${esc(activeCode)}')">REMOVE FROM LOBBY</button>
          </div>
        `
            : ""
        }
      </div>
    `;
  }

  /* ==========================================================================
     7. MASTER RENDER FUNCTION
     ========================================================================== */
  function render() {
    ensureArenaOverlays();
    const box = $("challengeLiveContent");
    if (!box) return;

    // Hide the legacy entry panel & legacy top hero card so our unified Arena handles all views cleanly
    const entry = $("challengeEntryPanel");
    if (entry) entry.classList.add("hidden");
    hideLegacyHeroCard();

    const mine = Object.entries(allChallenges)
      .filter(
        ([, v]) =>
          v &&
          !v.archived &&
          (v.createdBy === uid || (v.members && v.members[uid])) &&
          !["completed", "failed", "cancelled"].includes(v.status)
      )
      .sort((a, b) => (b[1].createdAt || 0) - (a[1].createdAt || 0));

    const history = Object.entries(allChallenges)
      .filter(
        ([, v]) =>
          v &&
          (v.createdBy === uid || (v.members && v.members[uid])) &&
          (["completed", "failed", "cancelled"].includes(v.status) || v.archived)
      )
      .sort((a, b) => (b[1].endedAt || b[1].createdAt || 0) - (a[1].endedAt || a[1].createdAt || 0));

    const matchOverlay = $("tkaMatchOverlay");
    const matchInner = $("tkaMatchOverlayInner");
    const isMatchFullscreen = !!(uid && playerProfile?.name && activeCode && allChallenges[activeCode]);

    // Render post-creation / active match inside the responsive full-screen overlay
    if (matchOverlay && matchInner) {
      if (isMatchFullscreen) {
        matchInner.innerHTML = `
          <div class="tka-status-bar ${statusBannerMsg ? "" : "tka-hidden"}">
            <span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;">${esc(statusBannerMsg)}</span>
            <button type="button" class="tka-status-close" onclick="taskoraClearStatus()"><i class="fa-solid fa-xmark"></i></button>
          </div>
          ${renderMatchView(allChallenges[activeCode])}
        `;
        matchOverlay.classList.add("active");
      } else {
        matchOverlay.classList.remove("active");
        matchInner.innerHTML = "";
      }
    }

    let bodyHtml = "";
    if (!uid) {
      bodyHtml = `
        <div class="tka-card" style="text-align:center;padding:36px 20px;">
          <div class="tka-eyebrow">CONNECTING</div>
          <div style="font-size:16px;font-weight:900;color:#fff;margin-top:6px;">Signing in to Taskora Arena…</div>
          <p class="tka-subtitle">Waiting for Firebase Authentication.</p>
        </div>
      `;
    } else if (!playerProfile || !playerProfile.name) {
      bodyHtml = renderRegistrationView();
    } else if (currentView === "create") {
      bodyHtml = renderCreateView();
    } else if (currentView === "find") {
      bodyHtml = renderFindView();
    } else if (currentView === "join") {
      bodyHtml = renderJoinView();
    } else {
      bodyHtml = renderLobbyView(mine, history);
    }

    box.innerHTML = `
      <div class="tka-shell">
        <div id="tkaStatusBar" class="tka-status-bar ${statusBannerMsg ? "" : "tka-hidden"}">
          <span id="tkaStatusText" style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;">${esc(statusBannerMsg)}</span>
          <button type="button" class="tka-status-close" onclick="taskoraClearStatus()"><i class="fa-solid fa-xmark"></i></button>
        </div>
        ${bodyHtml}
      </div>
    `;

    renderPublicChallenges();
    updateBattleTimerUI();

    const appNow = state();
    if (activeCode && appNow?.focusTimer?.taskId === "__taskora_battle__" + activeCode) {
      $("battleTimerScreen")?.classList.add("active");
    }
    syncBodyScrollLock();

    if (
      activeCode &&
      allChallenges[activeCode] &&
      ["completed", "failed"].includes(allChallenges[activeCode].status) &&
      resultShownCode !== activeCode
    ) {
      resultShownCode = activeCode;
      window.taskoraShowResult();
    }
  }

  /* ==========================================================================
     8. UI NAVIGATION & FORM HANDLERS
     ========================================================================== */
  window.taskoraSetArenaView = (view) => {
    currentView = view || "lobby";
    if (view !== "match") activeCode = "";
    render();
  };

  window.taskoraSetFindLayout = (layout) => {
    findLayout = layout === "list" ? "list" : "grid";
    render();
  };

  window.taskoraToggleHistoryRow = (code) => {
    expandedHistoryCode = expandedHistoryCode === code ? null : code;
    render();
  };

  window.taskoraClearStatus = () => {
    setStatusMessage("");
  };

  window.taskoraStepCreateField = (field, delta) => {
    const current = Number(createForm[field] || 1);
    window.taskoraUpdateCreateField(field, current + delta, true);
  };

  window.taskoraUpdateCreateField = (field, value, shouldRender = true) => {
    if (field === "title") {
      createForm.title = String(value || "").slice(0, 40);
      return;
    }
    const parsed = Math.round(Number(value));
    if (field === "goalMinutes") {
      if (!Number.isFinite(parsed) || parsed < 1) return;
      createForm.goalMinutes = Math.max(1, Math.min(360, parsed));
      if (!shouldRender) {
        if ($("tkaGoalBadge")) $("tkaGoalBadge").textContent = createForm.goalMinutes + " min";
        if ($("tkaCreateGoalRange") && document.activeElement !== $("tkaCreateGoalRange")) {
          $("tkaCreateGoalRange").value = String(Math.min(180, createForm.goalMinutes));
        }
        if ($("tkaCreateGoalInput") && document.activeElement !== $("tkaCreateGoalInput")) {
          $("tkaCreateGoalInput").value = String(createForm.goalMinutes);
        }
        document.querySelectorAll("[data-goal-preset]").forEach((btn) => {
          btn.classList.toggle("active", Number(btn.dataset.goalPreset) === createForm.goalMinutes);
        });
        return;
      }
    } else if (field === "stake") {
      if (!Number.isFinite(parsed) || parsed < 1) return;
      createForm.stake = Math.max(1, parsed);
      if (!shouldRender) {
        if ($("tkaPrizeBadge")) $("tkaPrizeBadge").textContent = createForm.stake * 2 + " pts";
        if ($("tkaCreateStakeInput") && document.activeElement !== $("tkaCreateStakeInput")) {
          $("tkaCreateStakeInput").value = String(createForm.stake);
        }
        document.querySelectorAll("[data-stake-preset]").forEach((btn) => {
          btn.classList.toggle("active", Number(btn.dataset.stakePreset) === createForm.stake);
        });
        return;
      }
    } else if (field === "deadlineHours") {
      if (!Number.isFinite(parsed) || parsed < 1) return;
      createForm.deadlineHours = Math.max(1, Math.min(168, parsed));
      if (!shouldRender) {
        if ($("tkaDeadlineBadge")) {
          $("tkaDeadlineBadge").textContent =
            createForm.deadlineHours + (createForm.deadlineHours === 1 ? " hr" : " hrs");
        }
        if ($("tkaCreateDeadlineInput") && document.activeElement !== $("tkaCreateDeadlineInput")) {
          $("tkaCreateDeadlineInput").value = String(createForm.deadlineHours);
        }
        document.querySelectorAll("[data-deadline-preset]").forEach((btn) => {
          btn.classList.toggle("active", Number(btn.dataset.deadlinePreset) === createForm.deadlineHours);
        });
        return;
      }
    }
    render();
  };

  window.taskoraSetJoinCode = (val) => {
    joinInputCode = String(val || "")
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, "")
      .slice(0, 6);
    if (joinInputCode.length === 6 && currentView === "join") {
      window.taskoraLookupJoinCode(joinInputCode);
    }
  };

  window.taskoraOpenJoinWithCode = (code) => {
    joinInputCode = String(code || "")
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, "")
      .slice(0, 6);
    activeCode = "";
    currentView = "join";
    joinPreview = null;
    joinLookupError = "";
    render();
    if (joinInputCode.length === 6) {
      window.taskoraLookupJoinCode(joinInputCode);
    }
  };

  /** Fetches real challenge details from Firebase so Screen 3 displays live Stake/Goal/Deadline/Rival */
  window.taskoraLookupJoinCode = async (rawCode) => {
    const code = String(rawCode || "")
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, "")
      .slice(0, 6);
    joinInputCode = code;
    joinLookupError = "";
    if (code.length !== 6) {
      joinPreview = null;
      joinLookupError = "Enter a 6-character invite code.";
      render();
      return;
    }

    // Fast path: check publicChallenges cache first
    if (publicChallenges[code]) {
      const pub = publicChallenges[code];
      joinPreview = {
        code,
        title: pub.title || "Focus Battle",
        rivalName: pub.creatorName || "Taskora Player",
        stake: Number(pub.stake || 0),
        goalMinutes: Number(pub.goalMinutes || 60),
        deadlineHours: Number(pub.deadlineHours || 12),
      };
      render();
      return;
    }

    joinLookupPending = true;
    render();
    try {
      const snap = await get(ref(db, "challenges/" + code));
      if (!snap.exists()) {
        joinPreview = null;
        joinLookupError = "Challenge not found. Double-check the 6-character code.";
      } else {
        const ch = snap.val();
        const hostMember = ch.members?.[ch.createdBy] || Object.values(ch.members || {})[0];
        joinPreview = {
          code,
          title: ch.title || "Focus Battle",
          rivalName: hostMember?.name || "Taskora Player",
          stake: Number(ch.stake || 0),
          goalMinutes: Number(ch.goalMinutes || 60),
          deadlineHours: Number(ch.deadlineHours || 12),
        };
        if (ch.createdBy === uid) {
          joinLookupError = "This is your own battle invite.";
        } else if (ch.status !== "open") {
          joinLookupError = "This challenge has already been accepted or ended.";
        }
      }
    } catch (e) {
      joinPreview = null;
      joinLookupError = "Could not look up code: " + permHint(e);
    } finally {
      joinLookupPending = false;
      render();
    }
  };

  /* ==========================================================================
     9. POMODORO BATTLE ENGINE & LIVE TIMER UI
     ========================================================================== */

  /** Uses the user's created goal time whenever it is shorter than the default 25m Pomodoro work block */
  function getEffectiveWorkMinutes(ch, task, defaults) {
    const goalMin = Math.max(1, Number(ch?.goalMinutes ?? ch?.goal ?? 60));
    const defaultWork = Math.max(
      1,
      Number(defaults?.work || window.taskoraGetPomoDefaults?.()?.work || 25)
    );
    return Math.min(defaultWork, goalMin);
  }

  function ensureBattlePomodoro(ch, me) {
    const task =
      typeof window.taskoraEnsureBattlePomodoro === "function"
        ? window.taskoraEnsureBattlePomodoro(ch, me)
        : null;
    if (task && task.focus && ch) {
      const goalMin = Math.max(1, Number(ch.goalMinutes ?? ch.goal ?? 60));
      const effectiveWork = getEffectiveWorkMinutes(ch, task, null);
      task.focus.totalMin = goalMin;
      if (Number(task.focus.workMin || 25) > effectiveWork) {
        task.focus.workMin = effectiveWork;
      }
    }
    return task;
  }

  window.taskoraOpenBattleTimer = () => {
    const code = activeCode;
    const ch = allChallenges[code];
    const me = ch?.members?.[uid];
    if (!ch || ch.status !== "active" || !me) {
      showError("The battle is not active yet.");
      return;
    }
    const task = ensureBattlePomodoro(ch, me);
    if (!task) {
      showError("Pomodoro engine is not ready.");
      return;
    }
    // Clamp any existing work timer to the created battle goal if shorter than 25m
    const appState = state();
    const ft = appState?.focusTimer;
    const effectiveWork = getEffectiveWorkMinutes(ch, task, null);
    if (ft && ft.taskId === task.id && ft.phase === "work" && Number(ft.phaseMin) > effectiveWork) {
      ft.phaseMin = effectiveWork;
      if (!ft.endsAt && Number(ft.pausedLeft) > effectiveWork * 60000) {
        ft.pausedLeft = effectiveWork * 60000;
      }
      save();
    }
    ensureArenaOverlays();
    const screen = $("battleTimerScreen");
    if (screen) screen.dataset.challengeCode = code;
    screen?.classList.add("active");
    syncBodyScrollLock();
    updateBattleTimerUI();
  };

  window.taskoraLeaveBattleFromTimer = () => {
    const screen = $("battleTimerScreen");
    const code = screen?.dataset?.challengeCode || activeCode;
    window.taskoraLeaveChallenge(code);
  };

  window.taskoraCloseBattleTimer = () => {
    $("battleTimerScreen")?.classList.remove("active");
    syncBodyScrollLock();
  };

  window.taskoraBattlePomodoroSync = async () => {
    const ch = allChallenges[activeCode];
    const me = ch?.members?.[uid];
    const snap = window.taskoraGetBattlePomodoroSnapshot?.();
    const task = snap?.task;
    const ft = snap?.timer;
    if (!ch || !me || !task || task.id !== "__taskora_battle__" + activeCode) return;
    const running = !!(ft && ft.phase === "work" && ft.endsAt);
    const patch = {
      elapsedMs: elapsed(me),
      runningSince: running ? Date.now() : null,
      updatedAt: Date.now(),
    };
    await update(ref(db, "challenges/" + activeCode + "/members/" + uid), patch);
  };

  window.taskoraBattlePomodoroGoalComplete = async () => {
    const code = activeCode;
    const ch = allChallenges[code];
    const me = ch?.members?.[uid];
    if (!ch || !me) return;
    const total = Number(ch.goalMinutes || 60) * 60000;
    try {
      const tx = await runTransaction(ref(db, "challenges/" + code), (cur) => {
        if (!cur || cur.status !== "active" || cur.winnerUid) return;
        cur.status = "completed";
        cur.winnerUid = uid;
        cur.winnerName = me.name || "Player";
        cur.endedAt = Date.now();
        cur.members[uid].elapsedMs = total;
        cur.members[uid].runningSince = null;
        return cur;
      });
      if (tx.committed) {
        notifyToast("VICTORY! You completed the battle Pomodoro goal.", "success");
        render();
      }
    } catch (e) {
      showError("Could not finish battle: " + e.message);
    }
  };

  window.taskoraToggleBattleTimer = async () => {
    if (!activeCode) return;
    const ch = allChallenges[activeCode];
    const me = ch?.members?.[uid];
    if (!ch || ch.status !== "active" || !me) return;
    const task = ensureBattlePomodoro(ch, me);
    if (!task) return;
    const appState = state();
    const ft = appState?.focusTimer;
    if (ft && ft.taskId !== task.id) {
      notifyToast("Another Pomodoro is already running. Stop it before battling.", "penalty");
      return;
    }
    if (!appState.focusTimer) {
      const goalMin = Math.max(1, Number(ch.goalMinutes || 60));
      const effectiveWork = getEffectiveWorkMinutes(ch, task, null);
      task.focus.workMin = effectiveWork;
      const min = Math.min(effectiveWork, Math.max(1, goalMin - Number(task.focus.doneMin || 0)));
      appState.focusTimer = {
        taskId: task.id,
        phase: "work",
        phaseMin: min,
        endsAt: null,
        pausedLeft: min * 60000,
      };
    } else if (appState.focusTimer.taskId === task.id && appState.focusTimer.phase === "work") {
      const effectiveWork = getEffectiveWorkMinutes(ch, task, null);
      if (Number(appState.focusTimer.phaseMin) > effectiveWork) {
        appState.focusTimer.phaseMin = effectiveWork;
        if (!appState.focusTimer.endsAt && Number(appState.focusTimer.pausedLeft) > effectiveWork * 60000) {
          appState.focusTimer.pausedLeft = effectiveWork * 60000;
        }
      }
    }
    if (!window.taskoraBattlePomodoroLocalToggle) {
      showError("Pomodoro engine is not ready.");
      return;
    }
    window.taskoraBattlePomodoroLocalToggle(task.id);
    await window.taskoraBattlePomodoroSync();
    updateBattleTimerUI();
  };

  window.taskoraBattleRestart = async () => {
    const ch = allChallenges[activeCode];
    const me = ch?.members?.[uid];
    if (!ch || ch.status !== "active" || !me) return;
    const task = ensureBattlePomodoro(ch, me);
    if (!task) return;
    const appState = state();
    const ft = appState?.focusTimer;
    if (!ft || ft.taskId !== task.id) {
      notifyToast("Start a Pomodoro section first.", "info");
      return;
    }
    if (ft.phase === "work") {
      if (window.taskoraBattlePomodoroAccrue) window.taskoraBattlePomodoroAccrue(task, ft);
      else if (typeof window.accrueFocus === "function") window.accrueFocus(task, ft, false);
      if (typeof window.flushFocusLog === "function") window.flushFocusLog(task, ft, false);
    }
    const effectiveWork = getEffectiveWorkMinutes(ch, task, null);
    const rawWorkMins =
      typeof window.pomoPhaseMinutes === "function"
        ? window.pomoPhaseMinutes(task, "work")
        : effectiveWork;
    const workMins = Math.min(rawWorkMins, effectiveWork);
    ft.phaseMin =
      ft.phase === "work" ? workMins : ft.phase === "long" ? task.focus.longMin : task.focus.shortMin;
    ft.pausedLeft = ft.phaseMin * 60000;
    ft.endsAt = null;
    if (typeof window.holdAwake === "function") window.holdAwake(false);
    save();
    await window.taskoraBattlePomodoroSync?.();
    updateBattleTimerUI();
    notifyToast("Current section restarted. Press Start to begin.", "info");
  };

  window.taskoraBattleSkip = async () => {
    const ch = allChallenges[activeCode];
    const me = ch?.members?.[uid];
    if (!ch || ch.status !== "active" || !me) return;
    const task = ensureBattlePomodoro(ch, me);
    if (!task) return;
    const appState = state();
    const ft = appState?.focusTimer;
    if (!ft || ft.taskId !== task.id) {
      notifyToast("Start a Pomodoro section first.", "info");
      return;
    }
    if (ft.phase === "work") {
      if (typeof window.accrueFocus === "function") window.accrueFocus(task, ft, false);
      if (typeof window.flushFocusLog === "function") window.flushFocusLog(task, ft, false);
      const long = ((task.focus.sessions || 0) + 1) % task.focus.every === 0;
      const phase = long ? "long" : "short";
      const mins = long ? task.focus.longMin : task.focus.shortMin;
      appState.focusTimer = {
        taskId: task.id,
        phase,
        phaseMin: mins,
        endsAt: null,
        pausedLeft: mins * 60000,
      };
      notifyToast("Break is ready. Press Start break when you are ready.", "info");
    } else {
      const effectiveWork = getEffectiveWorkMinutes(ch, task, null);
      const rawMins =
        typeof window.pomoPhaseMinutes === "function"
          ? window.pomoPhaseMinutes(task, "work")
          : effectiveWork;
      const mins = Math.min(rawMins, effectiveWork);
      appState.focusTimer = {
        taskId: task.id,
        phase: "work",
        phaseMin: mins,
        endsAt: null,
        pausedLeft: mins * 60000,
      };
      notifyToast("Next focus section is ready. Press Start focus when ready.", "info");
    }
    if (typeof window.holdAwake === "function") window.holdAwake(false);
    save();
    await window.taskoraBattlePomodoroSync?.();
    updateBattleTimerUI();
  };

  function renderBattlePomodoroUI() {
    if (!$("battleTimerScreen")?.classList.contains("active")) return;
    updateBattleTimerUI();
  }
  window.taskoraRenderBattlePomodoroUI = renderBattlePomodoroUI;

  function updateBattleTimerUI() {
    const ch = allChallenges[activeCode];
    if (!ch) return;
    const me = ch.members?.[uid];
    const opp = Object.values(ch.members || {}).find((m) => m.uid !== uid);
    const goal = Number(ch.goalMinutes || 60) * 60000;
    const mine = elapsed(me);
    const oppMs = elapsed(opp);
    const left = Math.max(0, Number(ch.endsAt || 0) - Date.now());
    const snap = window.taskoraGetBattlePomodoroSnapshot?.() || {};
    const task = snap.task;
    const ft = snap.timer;
    const defaults = snap.defaults || { work: 25 };
    const effectiveWorkMin = getEffectiveWorkMinutes(ch, task, defaults);
    const maxWorkMs = effectiveWorkMin * 60000;
    const remainingGoalMs = Math.max(0, goal - mine);
    const phase = ft?.phase || "work";
    const running = !!ft?.endsAt;

    let phaseLeft;
    let phaseDuration;
    if (phase === "work") {
      // Ensure battles shorter than 25m always display and count down the created goal duration
      if (ft && ft.taskId === "__taskora_battle__" + activeCode) {
        if (Number(ft.phaseMin) > effectiveWorkMin) {
          ft.phaseMin = effectiveWorkMin;
          if (!ft.endsAt && Number(ft.pausedLeft) > maxWorkMs) {
            ft.pausedLeft = maxWorkMs;
          }
        }
        const rawLeft = Number.isFinite(Number(snap.phaseLeft))
          ? Math.max(0, Number(snap.phaseLeft))
          : Math.max(0, Number(ft.pausedLeft ?? maxWorkMs));
        phaseLeft = Math.min(rawLeft, maxWorkMs);
        phaseDuration = Math.max(1, Math.min((Number(ft.phaseMin) || effectiveWorkMin) * 60000, maxWorkMs));
      } else {
        phaseDuration = Math.max(1, maxWorkMs);
        phaseLeft = remainingGoalMs > 0 ? Math.min(maxWorkMs, remainingGoalMs) : maxWorkMs;
      }
    } else {
      const breakMin =
        Number(ft?.phaseMin) ||
        Number(phase === "long" ? task?.focus?.longMin || 15 : task?.focus?.shortMin || 5);
      phaseDuration = Math.max(1, breakMin * 60000);
      phaseLeft = Number.isFinite(Number(snap.phaseLeft))
        ? Math.max(0, Number(snap.phaseLeft))
        : phaseDuration;
    }

    const put = (id, v) => {
      if ($(id)) $(id).textContent = v;
    };

    const ringProgress = $("battleTimerRingProgress");
    if (ringProgress) {
      const circumference = 2 * Math.PI * 45;
      const remaining = Math.max(0, Math.min(1, phaseLeft / phaseDuration));
      ringProgress.style.strokeDasharray = String(circumference);
      ringProgress.style.strokeDashoffset = String(circumference * (1 - remaining));
      ringProgress.setAttribute("stroke", phase === "work" ? "url(#tkaRingWork)" : "url(#tkaRingBreak)");
      ringProgress.setAttribute("aria-label", Math.round((1 - remaining) * 100) + " percent complete");
    }

    put("battleTimerTitle", ch.title || "Focus Battle");
    put("battleMyName", me?.name || "YOU");
    put("battleMyAvatar", (me?.name || "YO").slice(0, 2).toUpperCase());
    put("battleMyElapsedSub", fmt(mine));
    put("battleOppName", opp?.name || "RIVAL");
    put("battleOppAvatar", opp ? (opp.name || "R").slice(0, 2).toUpperCase() : "?");
    put("battleOppElapsedSub", fmt(oppMs));
    put("battleTimerClock", fmt(phaseLeft));
    put("battleTimerGoal", (phase === "work" ? "LIVE ARENA · GOAL " : "BREAK · GOAL ") + fmt(goal));
    put("battleTimerStake", Number(ch.stake || 0) * 2);
    put("battleTimerDeadline", fmt(left));
    put(
      "battlePomodoroPhase",
      phase === "work" ? "POMODORO FOCUS" : phase === "short" ? "SHORT BREAK" : "LONG BREAK"
    );
    if ($("battlePomodoroPhase")) {
      $("battlePomodoroPhase").style.color = phase === "work" ? "#34d399" : "#38bdf8";
    }
    put("battlePomodoroSession", "Session " + ((task?.focus?.sessions || 0) + 1) + " · " + effectiveWorkMin + "m work");
    put(
      "battlePomodoroHint",
      phase === "work"
        ? "Work time counts toward your battle score. Break time does not."
        : "Take your break. Your battle focus score is paused."
    );

    const myPct = Math.min(100, Math.round((mine / Math.max(1, goal)) * 100));
    const oppPct = Math.min(100, Math.round((oppMs / Math.max(1, goal)) * 100));
    if ($("battleMyProgress")) $("battleMyProgress").style.width = myPct + "%";
    if ($("battleOppProgress")) $("battleOppProgress").style.width = oppPct + "%";
    put("battleMyProgressText", myPct + "%");
    put("battleOppProgressText", oppPct + "%");

    const btn = $("battleTimerToggle");
    if (btn) {
      btn.innerHTML = `<i class="fa-solid ${running ? "fa-pause" : "fa-play"}"></i><small style="font-size:12px;">${
        running
          ? "PAUSE"
          : phase === "short"
          ? "START BREAK"
          : phase === "long"
          ? "START LONG BREAK"
          : "START FOCUS"
      }</small>`;
      btn.disabled = ch.status !== "active" || !task;
      btn.className = running ? "tka-btn tka-btn-emerald-outline" : "tka-btn tka-btn-emerald";
    }
    const restart = $("battleRestartBtn");
    const skip = $("battleSkipBtn");
    if (restart) restart.disabled = ch.status !== "active" || !ft;
    if (skip) {
      skip.disabled = ch.status !== "active" || !ft;
      const work = phase === "work";
      skip.innerHTML = `<i class="fa-solid fa-forward-step"></i><small style="font-size:11px;">${
        work ? "GO TO BREAK" : "SKIP BREAK"
      }</small>`;
    }
  }

  /* ==========================================================================
     10. RESULT MODAL, PRIZE CLAIM, CONFIRM & POINTS MODALS
     ========================================================================== */
  window.taskoraShowResult = () => {
    const ch = allChallenges[activeCode];
    if (!ch || !["completed", "failed"].includes(ch.status)) return;
    ensureArenaOverlays();
    const battleId = "__taskora_battle__" + activeCode;
    window.taskoraStopBattlePomodoroForResult?.(battleId);
    $("battleTimerScreen")?.classList.remove("active");

    const me = ch.members?.[uid];
    const winner = ch.winnerUid === uid;
    const claimed = !!me?.payoutApplied;
    const amount = Number(ch.stake || 0) * 2;
    const put = (id, v) => {
      if ($(id)) $(id).textContent = v;
    };

    put("battleResultEyebrow", ch.status === "failed" ? "BATTLE OVER" : "BATTLE END");
    put("battleResultTitle", ch.status === "failed" ? "TIME EXPIRED" : winner ? "VICTORY!" : "DEFEAT");
    if ($("battleResultTitle")) {
      $("battleResultTitle").style.color =
        ch.status === "failed" ? "#facc15" : winner ? "#22f59e" : "#ff6b6b";
    }
    put(
      "battleResultText",
      ch.status === "failed"
        ? "The deadline passed before either fighter completed the goal."
        : winner
        ? ch.resultReason === "forfeit"
          ? "Your opponent left the battle. You win by forfeit!"
          : "You reached the focus goal first. Your prize is ready to claim!"
        : ch.resultReason === "forfeit"
        ? "You left the battle early. Your opponent wins by forfeit."
        : (ch.winnerName || "Your rival") + " completed the focus goal first."
    );
    put("battlePrizeAmount", winner ? "+" + amount + " PTS" : "−" + Number(ch.stake || 0) + " PTS");
    if ($("battlePrizeAmount")) {
      $("battlePrizeAmount").style.color = winner ? "#22f59e" : "#ff6b6b";
    }
    put(
      "battlePrizeStatus",
      winner
        ? claimed
          ? "Reward already added to your Taskora score."
          : "Tap below to claim your prize pool."
        : "Your stake was deducted when the battle started."
    );
    if ($("battleResultIcon")) {
      $("battleResultIcon").innerHTML =
        ch.status === "failed" ? hourglassSVG(90) : winner ? trophySVG(96) : crossedSwordsSVG(96);
    }
    if ($("battleClaimButton")) {
      $("battleClaimButton").classList.toggle("tka-hidden", !winner || claimed);
      $("battleClaimButton").disabled = false;
      $("battleClaimButton").textContent = "CLAIM " + amount + " POINTS";
    }
    $("battleResultModal")?.classList.add("active");
  };

  window.taskoraCloseResult = () => {
    $("battleResultModal")?.classList.remove("active");
    resultShownCode = activeCode;
    activeCode = "";
    currentView = "lobby";
    render();
  };

  window.taskoraClaimPrize = async () => {
    const ch = allChallenges[activeCode];
    const me = ch?.members?.[uid];
    if (!ch || ch.status !== "completed" || ch.winnerUid !== uid || !me) return;
    const btn = $("battleClaimButton");
    if (btn) {
      btn.disabled = true;
      btn.textContent = "CLAIMING…";
    }
    try {
      const tx = await runTransaction(ref(db, "challenges/" + activeCode + "/members/" + uid), (cur) => {
        if (!cur || cur.payoutApplied) return;
        cur.payoutApplied = true;
        cur.payoutAppliedAt = Date.now();
        return cur;
      });
      if (tx.committed) {
        me.payoutApplied = true;
        changePoints(Number(ch.stake || 0) * 2);
        notifyToast("Victory! +" + Number(ch.stake || 0) * 2 + " points added!", "success");
      } else if (!me.payoutApplied) {
        throw Error("Reward could not be confirmed. Try again.");
      }
      $("battleResultModal")?.classList.remove("active");
      render();
    } catch (e) {
      showError("Prize claim failed: " + e.message);
      if (btn) {
        btn.disabled = false;
        btn.textContent = "TRY CLAIM AGAIN";
      }
    }
  };

  window.taskoraConfirmCancel = (title, body) =>
    new Promise((resolve) => {
      ensureArenaOverlays();
      const modal = $("tkaConfirmModal");
      const yes = $("tkaConfirmYes");
      const no = $("tkaConfirmNo");
      if (!modal || !yes || !no) {
        resolve(false);
        return;
      }
      if ($("tkaConfirmTitle")) $("tkaConfirmTitle").textContent = title || "Cancel Challenge?";
      if ($("tkaConfirmBody")) {
        $("tkaConfirmBody").textContent =
          body ||
          "Are you sure you want to leave this challenge? If the battle is active, your rival wins by forfeit.";
      }
      modal.classList.add("active");
      const cleanup = (value) => {
        modal.classList.remove("active");
        yes.onclick = null;
        no.onclick = null;
        resolve(value);
      };
      yes.onclick = () => cleanup(true);
      no.onclick = () => cleanup(false);
    });

  window.taskoraShowPointsModal = (needed, reason) => {
    ensureArenaOverlays();
    const current = Number(state()?.profile?.totalPoints || 0);
    const need = Math.max(0, Number(needed) || 0);
    if ($("tkaPointsCurrent")) $("tkaPointsCurrent").textContent = current.toLocaleString();
    if ($("tkaPointsNeeded")) $("tkaPointsNeeded").textContent = need.toLocaleString();
    if ($("tkaPointsMessage")) {
      $("tkaPointsMessage").textContent =
        (reason || "You need more Taskora points to enter this battle.") +
        " You are short by " +
        Math.max(0, need - current).toLocaleString() +
        " points.";
    }
    $("tkaPointsModal")?.classList.add("active");
  };

  window.taskoraClosePointsModal = () => {
    $("tkaPointsModal")?.classList.remove("active");
    $("chPointsModal")?.classList.add("hidden");
    $("chPointsModal")?.classList.remove("flex");
  };

  /* ==========================================================================
     11. CORE FIREBASE ACTIONS (CREATE, JOIN, LEAVE, DELETE, DIAGNOSTICS)
     ========================================================================== */
  window.taskoraBackToChallengeList = () => {
    activeCode = "";
    currentView = "lobby";
    render();
  };

  window.taskoraToggleFullHistory = () => {
    window.taskoraFullHistory = !window.taskoraFullHistory;
    render();
  };

  window.taskoraOpenBet = (code) => {
    activeCode = code;
    currentView = "match";
    resultShownCode = "";
    render();
  };

  window.taskoraDeleteEnded = async (code) => {
    const ch = allChallenges[code];
    if (!ch || !["completed", "failed", "cancelled"].includes(ch.status)) {
      notifyToast("Only ended challenges can be removed.", "info");
      return;
    }
    await update(ref(db, "challenges/" + code), { archived: true, archivedAt: Date.now() });
    activeCode = "";
    currentView = "lobby";
    render();
  };

  window.taskoraCancelChallenge = async (code) => {
    const ch = allChallenges[code];
    if (!ch || ch.createdBy !== uid || ch.status !== "open") {
      notifyToast("Only your waiting challenge can be cancelled.", "info");
      return;
    }
    if (!(await window.taskoraConfirmCancel("Cancel Waiting Battle?", "Your invite code will be removed from the public arena.")))
      return;
    try {
      await remove(ref(db, "challenges/" + code));
      try {
        await remove(ref(db, "publicChallenges/" + code));
      } catch (_) {}
      unwatchCode(code);
      myCodes.delete(code);
      try {
        localStorage.setItem("taskora_challenge_codes", JSON.stringify([...myCodes]));
      } catch (_) {}
      try {
        await remove(ref(db, "users/" + uid + "/challengeCodes/" + code));
      } catch (e) {
        console.warn("Challenge index cleanup:", e.message);
      }
      activeCode = "";
      currentView = "lobby";
      notifyToast("Challenge cancelled.", "success");
      render();
    } catch (e) {
      showError("Could not cancel challenge: " + permHint(e));
    }
  };

  window.taskoraLeaveChallenge = async (code) => {
    code = String(code || activeCode || "");
    const chPre = allChallenges[code];
    const isOpen = chPre?.status === "open";
    if (
      !(await window.taskoraConfirmCancel(
        isOpen ? "Cancel Waiting Battle?" : "Leave Active Battle?",
        isOpen
          ? "Your open battle invite will be removed from the arena."
          : "Leaving an active battle counts as a forfeit and awards the prize pool to your rival."
      ))
    ) {
      return;
    }

    const ch = allChallenges[code];
    const me = ch?.members?.[uid];
    if (!ch || !me) {
      showError("Challenge details are unavailable. Reload Taskora and try again.");
      return;
    }
    if (!["open", "ready", "active"].includes(ch.status)) {
      notifyToast("This challenge has already ended.", "info");
      return;
    }
    try {
      if (ch.status === "open" && ch.createdBy === uid) {
        await remove(ref(db, "challenges/" + code));
        try {
          await remove(ref(db, "publicChallenges/" + code));
        } catch (_) {}
        unwatchCode(code);
        myCodes.delete(code);
        try {
          localStorage.setItem("taskora_challenge_codes", JSON.stringify([...myCodes]));
        } catch (_) {}
        try {
          await remove(ref(db, "users/" + uid + "/challengeCodes/" + code));
        } catch (_) {}
        delete allChallenges[code];
        activeCode = "";
        currentView = "lobby";
        $("battleTimerScreen")?.classList.remove("active");
        notifyToast("Challenge cancelled and removed.", "success");
        render();
        return;
      }

      const tx = await runTransaction(ref(db, "challenges/" + code), (cur) => {
        if (!cur || !cur.members?.[uid] || !["ready", "active"].includes(cur.status)) return;
        if (cur.status === "ready") {
          cur.status = "cancelled";
          cur.cancelledBy = uid;
          cur.cancelReason = "player_withdrew";
          cur.endedAt = Date.now();
        } else {
          const other = Object.values(cur.members || {}).find((m) => m && m.uid !== uid);
          if (!other) return;
          cur.status = "completed";
          cur.winnerUid = other.uid;
          cur.winnerName = other.name || "Opponent";
          cur.forfeitBy = uid;
          cur.resultReason = "forfeit";
          cur.endedAt = Date.now();
          if (cur.members[uid]) {
            cur.members[uid].runningSince = null;
            cur.members[uid].elapsedMs = elapsed(cur.members[uid]);
          }
        }
        return cur;
      });
      if (!tx.committed) {
        throw Error("Transaction was not committed. Challenge status or permissions may have changed.");
      }
      const updated = tx.snapshot?.val?.();
      if (updated) {
        updated.code = code;
        allChallenges[code] = updated;
      }
      try {
        await remove(ref(db, "publicChallenges/" + code));
      } catch (_) {}
      const battleId = "__taskora_battle__" + code;
      window.taskoraStopBattlePomodoroForResult?.(battleId);
      if (state()?.focusTimer?.taskId === battleId) {
        state().focusTimer = null;
        save();
      }
      $("battleTimerScreen")?.classList.remove("active");
      activeCode = code;
      currentView = "match";
      notifyToast(
        ch.status === "active"
          ? "You left the battle. Your opponent wins by forfeit."
          : "Challenge cancelled.",
        "success"
      );
      render();
      if (ch.status === "active") window.taskoraShowResult?.();
    } catch (e) {
      showError("Could not cancel/leave challenge: " + permHint(e));
    }
  };

  window.taskoraCreateChallenge = async () => {
    const title = ($("tkaCreateTitle")?.value ?? createForm.title ?? "").trim() || "Focus Battle";
    const goal = Math.round(Number($("tkaCreateGoalInput")?.value || createForm.goalMinutes));
    const stake = Math.round(Number($("tkaCreateStakeInput")?.value || createForm.stake));
    const hours = Math.round(Number($("tkaCreateDeadlineInput")?.value || createForm.deadlineHours));

    if (!Number.isInteger(goal) || goal < 1 || !Number.isInteger(stake) || stake < 1 || !Number.isInteger(hours) || hours < 1) {
      throw Error("Enter valid focus, stake, and deadline values.");
    }
    createForm.title = title;
    createForm.goalMinutes = goal;
    createForm.stake = stake;
    createForm.deadlineHours = hours;
    if (points() < stake) {
      throw Error("You do not have enough Taskora points.");
    }

    const code = Array.from(
      crypto.getRandomValues(new Uint8Array(6)),
      (b) => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[b % 32]
    ).join("");
    const myName = getMyDisplayName();
    const payload = {
      code,
      title,
      createdBy: uid,
      createdAt: Date.now(),
      goalMinutes: goal,
      stake,
      deadlineHours: hours,
      status: "open",
      members: {
        [uid]: { uid, name: myName, elapsedMs: 0, runningSince: null, stakePaid: false },
      },
    };

    try {
      await set(ref(db, "challenges/" + code), payload);
    } catch (e) {
      throw Error("Could not create challenge: " + permHint(e));
    }

    allChallenges[code] = payload;
    activeCode = code;
    currentView = "match";
    await indexCode(code);

    try {
      await set(ref(db, "publicChallenges/" + code), {
        code,
        title,
        createdBy: uid,
        creatorName: myName,
        createdAt: payload.createdAt,
        goalMinutes: goal,
        stake,
        deadlineHours: hours,
        status: "open",
      });
    } catch (e) {
      throw Error(
        "Challenge created, but it could not be published to Available Battles. Check Firebase rules for /publicChallenges: " +
          permHint(e)
      );
    }

    watchCode(code);
    setStatusMessage("Challenge published! Invite code: " + code);
    notifyToast("Battle live! Share code " + code, "success");
    render();
    return code;
  };

  window.taskoraJoinChallenge = async (code) => {
    if (typeof window.taskoraRequestNotificationPermission === "function") {
      window.taskoraRequestNotificationPermission();
    }
    code = String(code || "")
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, "")
      .slice(0, 6);
    if (code.length !== 6) throw Error("Enter the 6-character invite code.");

    const found = await watchCode(code);
    const ch = allChallenges[code];
    if (!found || !ch) {
      unwatchCode(code);
      throw Error("Challenge not found. Check the code or confirm it was created.");
    }
    if (ch.members && ch.members[uid]) {
      await indexCode(code);
      activeCode = code;
      currentView = "match";
      render();
      return code;
    }
    if (uid === ch.createdBy) throw Error("You cannot accept your own challenge.");
    if (ch.status !== "open") throw Error("This challenge was already accepted or has ended.");
    if (points() < Number(ch.stake)) {
      throw Error("Not enough Taskora points to accept (stake: " + ch.stake + ").");
    }

    let result;
    try {
      result = await runTransaction(ref(db, "challenges/" + code), (cur) => {
        if (!cur || cur.status !== "open" || Object.keys(cur.members || {}).length !== 1) return;
        cur.members = cur.members || {};
        cur.members[uid] = {
          uid,
          name: getMyDisplayName(),
          elapsedMs: 0,
          runningSince: null,
          stakePaid: false,
        };
        cur.status = "ready";
        cur.acceptedAt = Date.now();
        if (cur.members[cur.createdBy]) cur.members[cur.createdBy].stakePaid = false;
        return cur;
      });
    } catch (e) {
      throw Error("Could not join: " + permHint(e));
    }

    if (!result.committed) throw Error("This challenge has already been accepted.");
    await indexCode(code);
    try {
      await remove(ref(db, "publicChallenges/" + code));
    } catch (_) {}

    activeCode = code;
    currentView = "match";
    render();

    if (typeof window.taskoraBrowserNotify === "function") {
      window.taskoraBrowserNotify(
        "Focus Battle joined!",
        `You joined "${ch.title || "Focus Battle"}". Stakes are being confirmed now.`,
        "taskora-challenge-joined-" + code
      );
    }
    return code;
  };

  window.taskoraJoinPublicChallenge = async (code) => {
    try {
      const c = String(code || "").toUpperCase();
      await window.taskoraJoinChallenge(c);
      setStatusMessage("You joined the battle. Confirming stakes and starting automatically…");
      render();
    } catch (e) {
      if (/not enough/i.test(e.message)) {
        window.taskoraShowPointsModal(
          Number(publicChallenges[code]?.stake || 0),
          "You need enough points to accept this challenge."
        );
      } else {
        showError(e.message || String(e));
      }
    }
  };

  function renderPublicChallenges() {
    // Keep legacy #chPublicList populated if present in host DOM
    const list = $("chPublicList");
    if (!list) return;
    const rows = Object.entries(publicChallenges)
      .filter(([, ch]) => ch && ch.status === "open" && ch.createdBy !== uid)
      .sort((a, b) => (b[1].createdAt || 0) - (a[1].createdAt || 0));
    list.innerHTML = rows.length
      ? rows
          .map(
            ([code, ch]) =>
              `<div class="tka-subcard" style="padding:12px;margin-bottom:8px;">
                <div style="font-weight:900;color:#fff;font-size:12px;">${esc(ch.title || "Focus Battle")}</div>
                <div style="font-size:11px;color:#94a3b8;margin-top:3px;">${Number(ch.goalMinutes || 0)} min · ${Number(ch.stake || 0)} pts</div>
                <button type="button" class="tka-btn tka-btn-emerald" style="width:100%;margin-top:8px;min-height:36px;" onclick="taskoraJoinPublicChallenge('${esc(code)}')">JOIN BATTLE</button>
              </div>`
          )
          .join("")
      : "";
  }

  window.taskoraRefreshPublicChallenges = async () => {
    try {
      const snap = await get(ref(db, "publicChallenges"));
      publicChallenges = snap.val() || {};
      renderPublicChallenges();
      render();
      notifyToast("Public arena refreshed.", "success");
    } catch (e) {
      showError("Cannot load open challenges: " + permHint(e));
    }
  };

  window.copyChallengeCode = async () => {
    if (!activeCode) return;
    copyTextSafe(activeCode, "Invite code");
  };

  window.taskoraFirebaseCheck = async () => {
    ensureArenaOverlays();
    const out = $("tkaDiagOut") || $("chDiagOut");
    if (!out) return;
    out.classList.remove("hidden");
    const lines = [];
    const put = (ok, label, note) => {
      lines.push((ok === null ? "INFO " : ok ? "PASS " : "FAIL ") + label + (note ? " - " + note : ""));
      out.textContent = lines.join("\n");
    };
    const step = async (label, fn, expectDenied) => {
      try {
        const r = await fn();
        put(expectDenied ? false : true, label, r && r.note ? r.note : "");
      } catch (e) {
        const denied = /permission[_ ]denied/i.test(String(e.message));
        put(expectDenied && denied ? null : false, label, denied ? "permission denied (rules)" : String(e.message));
      }
    };
    out.textContent = "Running Firebase checks…";
    put(!!uid, "Signed in to Firebase", uid ? "uid " + uid.slice(0, 8) + "..." : "no user yet");
    if (!uid) return;
    await step("Read player profile", async () => {
      const s = await get(ref(db, "users/" + uid + "/playerProfile"));
      return { note: s.exists() ? "found: " + (s.val().name || "") : "not created yet" };
    });
    await step("Write private diagnostics", () =>
      set(ref(db, "users/" + uid + "/diagnostics/lastCheck"), Date.now())
    );
    await step("Read challenge by code (challenges/ZZZZZZ)", async () => {
      const s = await get(ref(db, "challenges/ZZZZZZ"));
      return { note: s.exists() ? "exists" : "empty (expected)" };
    });
    const probe = "CHK" + uid.replace(/[^A-Za-z0-9]/g, "").slice(0, 3).toUpperCase().padEnd(3, "X");
    await step("Create test challenge (" + probe + ")", () =>
      set(ref(db, "challenges/" + probe), {
        code: probe,
        title: "Firebase check",
        createdBy: uid,
        createdAt: Date.now(),
        goalMinutes: 1,
        stake: 1,
        deadlineHours: 1,
        status: "open",
        members: { [uid]: { uid, name: "Check", elapsedMs: 0, runningSince: null, stakePaid: false } },
      })
    );
    await step("Update member data", () =>
      update(ref(db, "challenges/" + probe + "/members/" + uid), { elapsedMs: 1000, updatedAt: Date.now() })
    );
    await step("Read back test challenge", async () => {
      const s = await get(ref(db, "challenges/" + probe));
      if (!s.exists()) throw Error("not found after create");
      return { note: "status " + s.val().status };
    });
    await step("Delete test challenge", () => remove(ref(db, "challenges/" + probe)));
    await step(
      "List ALL challenges (should be denied by safe rules)",
      async () => {
        await get(ref(db, "challenges"));
        return { note: "allowed — your rules are too open" };
      },
      true
    );
    put(null, "Done", "Any FAIL above names the Firebase rule or path to fix.");
  };

  window.taskoraAcceptBet = async (code) => {
    try {
      await window.taskoraJoinChallenge(code);
      setStatusMessage("Accepted! Confirming both players' stakes…");
    } catch (e) {
      if (/not enough/i.test(e.message)) {
        window.taskoraShowPointsModal(
          Number(allChallenges[code]?.stake || 0),
          "You need enough points to accept this battle."
        );
      } else {
        showError(e.message);
      }
    }
  };

  window.createTaskoraChallenge = async () => {
    const btn = $("tkaGenerateBattleBtn");
    if (btn) btn.disabled = true;
    try {
      const stake = Math.round(Number($("tkaCreateStakeInput")?.value || createForm.stake || 0));
      if (points() < stake) {
        window.taskoraShowPointsModal(
          stake,
          "You need enough points to create this challenge and pay your stake."
        );
        return;
      }
      const code = await window.taskoraCreateChallenge();
      setStatusMessage("Battle created! Invite code: " + code);
    } catch (e) {
      if (/not enough/i.test(e.message)) {
        window.taskoraShowPointsModal(
          Math.round(Number($("tkaCreateStakeInput")?.value || createForm.stake || 0)),
          "You need enough points to create this challenge."
        );
      } else {
        showError(e.message);
      }
    } finally {
      if (btn) btn.disabled = false;
    }
  };

  window.joinTaskoraChallenge = async (providedCode) => {
    const btn = $("tkaAcceptJoinBtn");
    if (btn) btn.disabled = true;
    try {
      const code = String(providedCode || joinInputCode || $("challengeJoinCode")?.value || "")
        .toUpperCase()
        .trim();
      const found = allChallenges[code] || publicChallenges[code] || joinPreview;
      const required = Number(found?.stake || 0);
      if (found && points() < required) {
        window.taskoraShowPointsModal(
          required,
          "You need enough points to accept this challenge and pay the stake."
        );
        return;
      }
      const joined = await window.taskoraJoinChallenge(code);
      setStatusMessage("Joined challenge " + joined + "! Confirming stakes…");
      notifyToast("Joined battle " + joined + "!", "success");
    } catch (e) {
      if (/not enough/i.test(e.message)) {
        const code = String(providedCode || joinInputCode || "").toUpperCase().trim();
        window.taskoraShowPointsModal(
          Number(allChallenges[code]?.stake || publicChallenges[code]?.stake || joinPreview?.stake || 0),
          "You need enough points to accept this challenge."
        );
      } else {
        showError(e.message);
      }
    } finally {
      if (btn) btn.disabled = false;
    }
  };

  window.taskoraStartBetChallenge = async (code) => {
    const tx = await runTransaction(ref(db, "challenges/" + code), (cur) => {
      if (
        !cur ||
        cur.status !== "ready" ||
        !cur.members?.[uid] ||
        Object.keys(cur.members || {}).length !== 2 ||
        !Object.values(cur.members || {}).every((m) => m.stakePaid === true)
      ) {
        return;
      }
      cur.status = "active";
      cur.startedAt = Date.now();
      cur.endsAt = cur.startedAt + Number(cur.deadlineHours || 1) * 3600000;
      return cur;
    });
    if (!tx.committed) {
      notifyToast("Challenge is not ready to start yet. Waiting on both stakes.", "info");
    }
  };

  window.taskoraChallengeTimer = async (code) => {
    const ch = allChallenges[code];
    const m = ch?.members?.[uid];
    if (!ch || !m || ch.status !== "active") return;
    const path = ref(db, "challenges/" + code + "/members/" + uid);
    if (m.runningSince) {
      await update(path, { elapsedMs: elapsed(m), runningSince: null });
    } else {
      await update(path, { runningSince: Date.now() });
    }
  };

  window.shareTaskoraChallenge = async () => {
    const code = activeCode;
    if (!code) return;
    const msg = "Join my Taskora Focus Battle! Challenge code: " + code;
    try {
      if (navigator.share) {
        await navigator.share({ title: "Taskora Focus Battle", text: msg });
      } else {
        copyTextSafe(code, "Invite code");
      }
    } catch (e) {
      if (e.name !== "AbortError") copyTextSafe(code, "Invite code");
    }
  };

  /* ==========================================================================
     12. LIVE 1-SECOND SYNC TICKER
     ========================================================================== */
  async function tick() {
    for (const [code, ch] of Object.entries(allChallenges)) {
      if (ch?.status === "active") finishIfDeadline(ch);
      if (ch?.status !== "active") continue;
      const m = ch.members?.[uid];
      const local = state();
      const battleTask = local?.battlePomodoroTask;
      const localTimer = local?.focusTimer;
      const isThisBattle = battleTask?.id === "__taskora_battle__" + code;
      const battleWorkRunning =
        isThisBattle && localTimer?.taskId === battleTask.id && localTimer.phase === "work" && !!localTimer.endsAt;

      if (isThisBattle && !battleWorkRunning) {
        if (m?.runningSince) {
          update(ref(db, "challenges/" + code + "/members/" + uid), {
            elapsedMs: elapsed(m),
            runningSince: null,
            updatedAt: Date.now(),
          });
        }
        continue;
      }
      if (!m?.runningSince) continue;
      const ms = elapsed(m);
      if (ms >= Number(ch.goalMinutes) * 60000) {
        const tx = await runTransaction(ref(db, "challenges/" + code), (cur) => {
          if (!cur || cur.status !== "active" || cur.winnerUid) return;
          cur.status = "completed";
          cur.winnerUid = uid;
          cur.winnerName = m.name || "Player";
          cur.endedAt = Date.now();
          cur.members[uid].elapsedMs = ms;
          cur.members[uid].runningSince = null;
          return cur;
        });
        if (tx.committed) {
          await update(ref(db, "challenges/" + code + "/members/" + uid), {
            elapsedMs: ms,
            runningSince: null,
          });
        }
      } else {
        update(ref(db, "challenges/" + code + "/members/" + uid), {
          elapsedMs: ms,
          runningSince: Date.now(),
          updatedAt: Date.now(),
        });
      }
    }
    updateBattleTimerUI();
    window.taskoraRenderBattlePomodoroUI?.();
  }

  /* ==========================================================================
     13. PLAYER PROFILE REGISTRATION & NAME EDITING (FIREBASE)
     ========================================================================== */
  function syncLegacyHeroFields(profile) {
    if (!profile) return;
    if ($("challengePlayerName")) $("challengePlayerName").value = safe(profile.name);
    if ($("chHeroPlayerName")) $("chHeroPlayerName").textContent = profile.name;
    if ($("chHeroPlayerId")) $("chHeroPlayerId").textContent = profile.playerId || "TAS-" + uid.toUpperCase();
    if ($("chHeroPlayerAvatar")) $("chHeroPlayerAvatar").textContent = (profile.name || "P").slice(0, 1).toUpperCase();
    if (typeof window.chUpdateAvatar === "function") window.chUpdateAvatar();
  }

  async function loadPlayerProfile() {
    const snap = await get(ref(db, "users/" + uid + "/playerProfile"));
    playerProfile = snap.exists() ? snap.val() : null;
    if (playerProfile && playerProfile.name) {
      syncLegacyHeroFields(playerProfile);
    }
    // Ensure legacy hero container doesn't clash with our integrated Lobby profile header
    const live = $("challengeLiveContent");
    if (live) live.classList.remove("hidden");
    render();
  }

  async function registerPlayer() {
    const raw = $("tkaRegNameInput")?.value ?? $("challengePlayerName")?.value ?? "";
    const name = safe(raw);
    const msg = $("tkaRegMsg");
    if (!String(raw).trim()) {
      if (msg) msg.textContent = "Please enter a fighter name first.";
      return;
    }
    const btn = $("tkaRegSaveBtn");
    if (btn) btn.disabled = true;
    if (msg) msg.textContent = "Saving your player profile to Firebase…";
    try {
      const profile = {
        uid,
        playerId: "TAS-" + uid.toUpperCase(),
        name,
        createdAt: playerProfile?.createdAt || Date.now(),
        updatedAt: Date.now(),
      };
      await set(ref(db, "users/" + uid + "/playerProfile"), profile);
      playerProfile = profile;
      syncLegacyHeroFields(profile);
      notifyToast("Welcome to Taskora Arena, " + name + "!", "success");
      render();
    } catch (e) {
      if (msg) msg.textContent = "Could not save profile: " + permHint(e);
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  window.taskoraRegisterPlayer = registerPlayer;

  window.taskoraEditPlayerName = () => {
    if (!playerProfile || !uid) return;
    ensureArenaOverlays();
    const modal = $("tkaNameModal");
    const input = $("tkaNameInput");
    const error = $("tkaNameError");
    if (!modal || !input) return;
    input.value = playerProfile.name || "";
    if (error) error.textContent = "";
    modal.classList.add("active");
    setTimeout(() => {
      input.focus();
      input.select();
    }, 60);
  };

  window.taskoraCloseNameEdit = () => {
    $("tkaNameModal")?.classList.remove("active");
    const legacy = $("taskoraNameEditModal");
    if (legacy) {
      legacy.classList.add("hidden");
      legacy.classList.remove("flex");
    }
  };

  window.taskoraSavePlayerName = async () => {
    if (!playerProfile || !uid) return;
    const input = $("tkaNameInput") || $("taskoraNameEditInput");
    const error = $("tkaNameError") || $("taskoraNameEditError");
    const raw = String(input?.value || "").trim();
    const name = safe(raw);
    if (!raw) {
      if (error) error.textContent = "Please enter a valid fighter name.";
      return;
    }
    const btn = $("tkaNameSaveBtn");
    if (btn) {
      btn.disabled = true;
      btn.textContent = "SAVING…";
    }
    try {
      const updated = { ...playerProfile, name, updatedAt: Date.now() };
      await set(ref(db, "users/" + uid + "/playerProfile"), updated);
      playerProfile = updated;
      syncLegacyHeroFields(updated);
      window.taskoraCloseNameEdit();
      notifyToast("Fighter name updated!", "success");
      render();
    } catch (e) {
      if (error) error.textContent = "Could not save: " + permHint(e);
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = "SAVE NAME";
      }
    }
  };

  /* ==========================================================================
     14. HOST APP HOOK & AUTH BOOTSTRAP
     ========================================================================== */
  const oldOpen = window.openChallenges;
  window.openChallenges = () => {
    if (oldOpen) oldOpen();
    setTimeout(() => {
      render();
    }, 250);
  };

  const bootForUser = async (user) => {
    if (!user) return;
    uid = user.uid;
    ensureArenaOverlays();
    try {
      await loadPlayerProfile();
    } catch (e) {
      console.warn("Player profile load failed:", e);
      showError("Could not load player profile: " + permHint(e));
    }
    watchAll();
    if (ticker) clearInterval(ticker);
    ticker = setInterval(tick, 1000);
  };

  if (typeof auth.onAuthStateChanged === "function") {
    auth.onAuthStateChanged((u) => {
      if (u) bootForUser(u);
    });
  } else {
    setTimeout(() => {
      if (auth.currentUser) bootForUser(auth.currentUser);
    }, 1000);
  }
})();