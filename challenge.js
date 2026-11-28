/**
 * Taskora Focus Battle Arena — Full Live Firebase Module (challenge.js)
 * ---------------------------------------------------------------------
 * Drop-in replacement wired directly to Firebase Realtime Database & Auth.
 * Features:
 *  - Unified "FOCUS BATTLE" Lobby (replaces legacy top hero card)
 *  - Simplified Create Battle (Name, Goal [min/hr], Points, Deadline [min/hr] + 3 quick-add pills)
 *  - Full-screen responsive overlays for Waiting Radar, Live Pomodoro Timer & Battle Result
 *  - Direct entry into Focus Timer when a battle becomes active
 *  - Exact focus countdown when created goal < 25 minutes
 *  - Crisp inline SVG Victory / Defeat / Expired icons across Lobby & Result screens
 *  - Zero alert()/confirm()/prompt() calls — themed in-app modals & toasts
 */

import { getApp, getApps } from "https://www.gstatic.com/firebasejs/13.3.0/firebase-app.js";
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
  let app = null;
  let auth = null;
  let db = null;

  // Core Firebase & Arena state
  let uid = null;
  let allChallenges = {};
  let publicChallenges = {};
  let activeCode = "";
  let ticker = null;
  let resultShownCode = "";
  let playerProfile = null;
  window.taskoraFullHistory = false;

  // UI view & interaction state
  let currentView = "lobby"; // 'lobby' | 'create' | 'find' | 'join' | 'match'
  let findLayout = "grid"; // 'grid' | 'list'
  let expandedHistoryCode = null;
  let diagOpen = false;
  let statusBannerMsg = "";
  let joinPreview = null;
  let joinLookupPending = false;
  let joinLookupError = "";
  let autoOpenTimerCode = "";

  // Simplified Create Battle form state
  const createForm = {
    title: "Focus Battle",
    goalValue: 30,
    goalUnit: "min", // 'min' | 'hr'
    stake: 100,
    deadlineValue: 6,
    deadlineUnit: "hr", // 'min' | 'hr'
  };
  let joinInputCode = "";

  const stakePending = new Set();
  const myCodes = new Set();
  const listeners = {};

  try {
    JSON.parse(localStorage.getItem("taskora_challenge_codes") || "[]").forEach((c) => myCodes.add(c));
  } catch (_) {}

  /* ==========================================================================
     UTILITIES & TASKORA HOST BRIDGES
     ========================================================================== */

  const $ = (id) => document.getElementById(id);

  function safe(v) {
    return String(v || "Player").trim().slice(0, 24) || "Player";
  }

  function esc(v) {
    return String(v ?? "").replace(/[&<>"']/g, (c) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    }[c]));
  }

  const state = () => (typeof window.taskoraGetAppState === "function" ? window.taskoraGetAppState() : null);

  const save = () => {
    if (typeof window.saveStateToStorage === "function") window.saveStateToStorage();
  };

  const points = () => Number(state()?.profile?.totalPoints || 0);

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

  function getPomoDefaults() {
    if (typeof window.taskoraGetPomoDefaults === "function") {
      return window.taskoraGetPomoDefaults() || { work: 25, short: 5, long: 15 };
    }
    return { work: 25, short: 5, long: 15 };
  }

  /**
   * Returns exact focus work duration in minutes.
   * If the battle's created goal is shorter than the default Pomodoro cycle (e.g. < 25m),
   * clamp the focus cycle to the created battle goal so the timer shows exact created time.
   */
  function getEffectiveWorkMinutes(ch, task) {
    const defaults = getPomoDefaults();
    const defaultWork = Math.max(1, Number(task?.focus?.workMin) || Number(defaults.work) || 25);
    const goalMin = Math.max(1, Number(ch?.goalMinutes ?? ch?.goal ?? defaultWork));
    return Math.min(defaultWork, goalMin);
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

  function getCreateGoalMinutes() {
    const val = Math.max(1, Number(createForm.goalValue) || 1);
    return createForm.goalUnit === "hr" ? Math.round(val * 60) : Math.round(val);
  }

  function getCreateDeadlineMinutes() {
    const val = Math.max(1, Number(createForm.deadlineValue) || 1);
    return createForm.deadlineUnit === "hr" ? Math.round(val * 60) : Math.round(val);
  }

  function fmtMinutesLabel(totalMin) {
    const m = Math.max(1, Math.round(Number(totalMin) || 1));
    if (m < 60) return m + " min";
    const hrs = Math.floor(m / 60);
    const rem = m % 60;
    if (rem === 0) return hrs + (hrs === 1 ? " hr" : " hrs");
    return hrs + "h " + rem + "m";
  }

  function getChallengeDeadlineMs(ch) {
    if (Number(ch?.deadlineMinutes) > 0) return Number(ch.deadlineMinutes) * 60000;
    const hrs = Number(ch?.deadlineHours);
    if (Number.isFinite(hrs) && hrs > 0) return Math.round(hrs * 3600000);
    return 3600000;
  }

  function fmtChallengeDeadline(ch) {
    const mins =
      Number(ch?.deadlineMinutes) > 0
        ? Math.round(Number(ch.deadlineMinutes))
        : Math.max(1, Math.round(Number(ch?.deadlineHours || 1) * 60));
    return fmtMinutesLabel(mins);
  }

  function getMyDisplayName() {
    return safe(playerProfile?.name || $("challengePlayerName")?.value || "Player");
  }

  function permHint(e) {
    const m = String((e && e.message) || e);
    return /permission[_ ]denied/i.test(m)
      ? m + " - your Firebase Realtime Database rules block this action. Publish the Taskora rules."
      : m;
  }

  function setStatusMessage(msg) {
    statusBannerMsg = String(msg || "");
    const legacy = $("challengeStatus");
    if (legacy) legacy.textContent = statusBannerMsg;
    document.querySelectorAll(".tka-status-bar").forEach((bar) => {
      const txt = bar.querySelector("span");
      if (txt) txt.textContent = statusBannerMsg;
      bar.classList.toggle("tka-hidden", !statusBannerMsg);
    });
  }

  function notifyToast(msg, type = "info") {
    if (typeof window.showToast === "function") {
      window.showToast(msg, type);
      return;
    }
    let stack = $("tkaToastStack");
    if (!stack) {
      stack = document.createElement("div");
      stack.id = "tkaToastStack";
      stack.className = "tka-toast-stack";
      document.body.appendChild(stack);
    }
    const item = document.createElement("div");
    item.className = "tka-toast " + (type === "success" ? "ok" : type === "error" || type === "penalty" ? "err" : "info");
    item.textContent = msg;
    stack.appendChild(item);
    setTimeout(() => {
      item.style.opacity = "0";
      setTimeout(() => item.remove(), 250);
    }, 3200);
  }

  function showError(msg) {
    console.warn("[Taskora challenge]", msg);
    setStatusMessage(msg);
    notifyToast(msg, "error");
  }

  function remember(code) {
    myCodes.add(code);
    try {
      localStorage.setItem("taskora_challenge_codes", JSON.stringify([...myCodes]));
    } catch (_) {}
  }

  async function indexCode(code) {
    remember(code);
    try {
      await set(ref(db, "users/" + uid + "/challengeCodes/" + code), true);
    } catch (e) {
      console.warn("Challenge index not saved:", permHint(e));
    }
  }

  async function copyTextSafe(text, successMsg) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        notifyToast(successMsg || "Copied: " + text, "success");
        return true;
      }
    } catch (_) {}
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      document.execCommand("copy");
      ta.remove();
      notifyToast(successMsg || "Copied: " + text, "success");
      return true;
    } catch (_) {
      notifyToast("Code: " + text, "info");
      return false;
    }
  }

  /* ==========================================================================
     INJECTED SCOPED ARENA STYLES & OVERLAY CONTAINERS
     ========================================================================== */

  function injectArenaStyles() {
    if ($("tkaArenaStyles")) return;
    const style = document.createElement("style");
    style.id = "tkaArenaStyles";
    style.textContent = `
      /* Hide legacy top Focus Battle hero card & old entry panel — unified into Lobby */
      .ch-hero.tka-legacy-hidden,
      #challengeEntryPanel.tka-legacy-hidden {
        display: none !important;
      }

      /* Scoped Dark Tactical Arena Root */
      .tka-root {
        font-family: 'Inter', system-ui, -apple-system, sans-serif;
        color: #f8fafc;
        width: 100%;
        box-sizing: border-box;
      }
      .tka-root *, .tka-root *::before, .tka-root *::after,
      #tkaMatchOverlay *, #battleTimerScreen *, #battleResultModal *, #battleCancelModal * {
        box-sizing: border-box;
      }
      .tka-hidden { display: none !important; }
      .tka-tabular { font-variant-numeric: tabular-nums; }

      /* Tactical Card Surface */
      .tka-card {
        background: linear-gradient(180deg, rgba(21, 29, 46, 0.96) 0%, rgba(12, 18, 30, 0.99) 100%);
        border: 1px solid rgba(255, 255, 255, 0.08);
        border-radius: 22px;
        padding: 20px;
        box-shadow: 0 22px 48px -18px rgba(0, 0, 0, 0.78), inset 0 1px 0 rgba(255, 255, 255, 0.06);
        animation: tkaFadeIn 0.22s ease-out;
      }
      .tka-subcard {
        background: rgba(13, 19, 32, 0.88);
        border: 1px solid rgba(255, 255, 255, 0.075);
        border-radius: 15px;
      }
      @keyframes tkaFadeIn {
        from { opacity: 0; transform: translateY(6px); }
        to { opacity: 1; transform: translateY(0); }
      }

      /* Typography */
      .tka-eyebrow {
        font-size: 10px;
        font-weight: 900;
        letter-spacing: 0.24em;
        color: #34d399;
        text-transform: uppercase;
      }
      .tka-title {
        font-size: 23px;
        font-weight: 900;
        letter-spacing: -0.02em;
        color: #ffffff;
        margin: 4px 0 0;
        line-height: 1.15;
      }
      .tka-subtitle {
        font-size: 12px;
        color: #94a3b8;
        margin-top: 4px;
      }
      .tka-label {
        display: block;
        font-size: 11px;
        font-weight: 800;
        letter-spacing: 0.14em;
        color: #cbd5e1;
        text-transform: uppercase;
        margin-bottom: 8px;
      }

      /* Status Banner */
      .tka-status-bar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        padding: 10px 14px;
        margin-bottom: 12px;
        border-radius: 12px;
        background: rgba(34, 245, 158, 0.1);
        border: 1px solid rgba(34, 245, 158, 0.28);
        color: #a7f3d0;
        font-size: 12px;
        font-weight: 600;
      }
      .tka-status-close {
        background: transparent;
        border: none;
        color: #94a3b8;
        cursor: pointer;
        padding: 2px 6px;
        font-size: 13px;
      }

      /* Neon Tactical Buttons */
      .tka-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 8px;
        min-height: 44px;
        padding: 11px 16px;
        border-radius: 12px;
        border: none;
        font-size: 12px;
        font-weight: 900;
        letter-spacing: 0.08em;
        text-transform: uppercase;
        cursor: pointer;
        transition: transform 0.15s ease, box-shadow 0.18s ease, filter 0.18s ease;
      }
      .tka-btn:disabled {
        opacity: 0.45;
        cursor: not-allowed;
        transform: none !important;
      }
      .tka-btn:hover:not(:disabled) {
        transform: translateY(-1px);
        filter: brightness(1.05);
      }
      .tka-btn:active:not(:disabled) {
        transform: scale(0.985);
      }
      .tka-btn-emerald {
        background: linear-gradient(135deg, #27f7a1 0%, #10d884 100%);
        color: #051811;
        box-shadow: 0 0 22px rgba(34, 245, 158, 0.34), inset 0 1px 0 rgba(255, 255, 255, 0.4);
      }
      .tka-btn-gold {
        background: linear-gradient(135deg, #fde047 0%, #f59e0b 100%);
        color: #1c1303;
        box-shadow: 0 0 22px rgba(250, 204, 21, 0.3), inset 0 1px 0 rgba(255, 255, 255, 0.45);
      }
      .tka-btn-warm {
        background: linear-gradient(135deg, #facc15 0%, #fb923c 55%, #ff6b6b 100%);
        color: #1d0c04;
        box-shadow: 0 0 22px rgba(251, 146, 60, 0.3), inset 0 1px 0 rgba(255, 255, 255, 0.38);
      }
      .tka-btn-coral {
        background: linear-gradient(135deg, #fb923c 0%, #ff6363 100%);
        color: #1e0808;
        box-shadow: 0 0 20px rgba(255, 107, 107, 0.3);
      }
      .tka-btn-outline-coral {
        background: rgba(255, 107, 107, 0.06);
        border: 1px solid rgba(251, 146, 60, 0.58);
        color: #fb923c;
      }
      .tka-btn-outline-coral:hover:not(:disabled) {
        background: rgba(251, 146, 60, 0.14);
        border-color: #fb923c;
      }
      .tka-btn-ghost {
        background: rgba(255, 255, 255, 0.05);
        border: 1px solid rgba(255, 255, 255, 0.12);
        color: #e2e8f0;
      }
      .tka-btn-ghost:hover:not(:disabled) {
        background: rgba(255, 255, 255, 0.1);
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

      /* Inputs */
      .tka-input {
        width: 100%;
        padding: 12px 14px;
        border-radius: 12px;
        background: #0b111e;
        border: 1px solid rgba(255, 255, 255, 0.11);
        color: #ffffff;
        font-size: 14px;
        font-weight: 600;
        outline: none;
        transition: border-color 0.16s ease, box-shadow 0.16s ease;
      }
      .tka-input:focus {
        border-color: rgba(34, 245, 158, 0.72);
        box-shadow: 0 0 0 3px rgba(34, 245, 158, 0.12);
      }
      .tka-input::placeholder { color: #64748b; }

      /* Responsive Grids */
      .tka-grid-2 {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 12px;
      }
      @media (max-width: 600px) {
        .tka-grid-2 { grid-template-columns: 1fr; }
      }

      /* Quick-Access Preset Pills (3 per field) */
      .tka-stake-grid {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 8px;
      }
      .tka-stake-pill {
        padding: 9px 8px;
        border-radius: 11px;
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
        box-shadow: 0 0 14px rgba(34, 245, 158, 0.22);
      }

      /* Field Row + MIN/HRS Unit Toggle */
      .tka-field-row {
        display: flex;
        align-items: stretch;
        gap: 8px;
      }
      .tka-unit-toggle {
        display: inline-flex;
        padding: 3px;
        border-radius: 12px;
        background: #0b111e;
        border: 1px solid rgba(255, 255, 255, 0.11);
        flex-shrink: 0;
      }
      .tka-unit-btn {
        border: none;
        border-radius: 9px;
        padding: 0 12px;
        min-height: 36px;
        background: transparent;
        color: #94a3b8;
        font-size: 11px;
        font-weight: 900;
        letter-spacing: 0.06em;
        text-transform: uppercase;
        cursor: pointer;
        transition: all 0.15s ease;
      }
      .tka-unit-btn.active {
        background: rgba(34, 245, 158, 0.18);
        color: #6ee7b7;
      }

      /* Fighter Avatars */
      .tka-avatar {
        width: 44px;
        height: 44px;
        border-radius: 50%;
        border: 2px solid #22f59e;
        background: radial-gradient(circle at 30% 25%, rgba(34, 245, 158, 0.35), #0c1724 72%);
        box-shadow: 0 0 16px rgba(34, 245, 158, 0.32);
        display: inline-flex;
        align-items: center;
        justify-content: center;
        font-size: 13px;
        font-weight: 900;
        color: #ffffff;
        flex-shrink: 0;
        user-select: none;
      }
      .tka-avatar.rival {
        border-color: #ff6b6b;
        background: radial-gradient(circle at 30% 25%, rgba(255, 107, 107, 0.35), #1c0f18 72%);
        box-shadow: 0 0 16px rgba(255, 107, 107, 0.32);
      }
      .tka-avatar.amber {
        border-color: #facc15;
        background: radial-gradient(circle at 30% 25%, rgba(250, 204, 21, 0.32), #1c160b 72%);
        box-shadow: 0 0 14px rgba(250, 204, 21, 0.28);
      }
      .tka-avatar.sm { width: 38px; height: 38px; font-size: 11px; }
      .tka-avatar.lg { width: 56px; height: 56px; font-size: 16px; }

      /* Lobby Outcome Icon Badges */
      .tka-outcome-badge {
        width: 28px;
        height: 28px;
        border-radius: 8px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
      }
      .tka-outcome-win {
        background: rgba(250, 204, 21, 0.14);
        border: 1px solid rgba(250, 204, 21, 0.32);
      }
      .tka-outcome-loss {
        background: rgba(255, 107, 107, 0.12);
        border: 1px solid rgba(255, 107, 107, 0.28);
      }
      .tka-outcome-exp {
        background: rgba(148, 163, 184, 0.12);
        border: 1px solid rgba(148, 163, 184, 0.25);
      }

      /* Tactical Radar Scanner (Waiting Screen) */
      .tka-radar-wrap {
        position: relative;
        width: 196px;
        height: 196px;
        margin: 20px auto;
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
        background: radial-gradient(circle, rgba(16, 46, 38, 0.65) 0%, #091318 72%);
        box-shadow: inset 0 0 30px rgba(34, 245, 158, 0.18), 0 0 32px rgba(34, 245, 158, 0.12);
        overflow: hidden;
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
        background: conic-gradient(from 0deg, rgba(34, 245, 158, 0.46) 0deg, rgba(34, 245, 158, 0.12) 45deg, transparent 82deg, transparent 360deg);
        animation: tkaSweep 3.2s linear infinite;
      }
      .tka-radar-blip {
        position: absolute;
        width: 9px;
        height: 9px;
        border-radius: 50%;
        animation: tkaBlip 2.1s ease-in-out infinite;
      }
      @keyframes tkaSweep {
        from { transform: rotate(0deg); }
        to { transform: rotate(360deg); }
      }
      @keyframes tkaBlip {
        0%, 100% { transform: scale(1); opacity: 0.95; }
        50% { transform: scale(1.45); opacity: 0.4; }
      }

      /* Progress Bars */
      .tka-prog-track {
        height: 8px;
        border-radius: 999px;
        background: rgba(148, 163, 184, 0.16);
        overflow: hidden;
      }
      .tka-prog-fill {
        height: 100%;
        border-radius: 999px;
        background: linear-gradient(90deg, #10b981, #22f59e);
        box-shadow: 0 0 12px rgba(34, 245, 158, 0.6);
        transition: width 0.45s ease;
      }
      .tka-prog-fill.rival {
        background: linear-gradient(270deg, #fb923c, #ff6363);
        box-shadow: 0 0 12px rgba(255, 107, 107, 0.6);
      }

      /* Full-screen Responsive Match Overlay */
      #tkaMatchOverlay {
        position: fixed !important;
        inset: 0 !important;
        width: 100%;
        height: 100%;
        z-index: 9985 !important;
        background: radial-gradient(circle at 18% 12%, rgba(34, 245, 158, 0.11), transparent 42%),
                    radial-gradient(circle at 82% 14%, rgba(250, 204, 21, 0.08), transparent 40%),
                    radial-gradient(circle at 50% 90%, rgba(255, 107, 107, 0.08), transparent 44%),
                    #070b14 !important;
        display: none;
        flex-direction: column;
        align-items: center;
        justify-content: flex-start;
        overflow-y: auto;
        overflow-x: hidden;
        -webkit-overflow-scrolling: touch;
        overscroll-behavior: contain;
        padding: max(14px, env(safe-area-inset-top)) max(12px, env(safe-area-inset-right)) calc(34px + env(safe-area-inset-bottom, 0px)) max(12px, env(safe-area-inset-left));
      }
      #tkaMatchOverlay.active {
        display: flex !important;
      }
      .tka-fullscreen-inner {
        width: 100%;
        max-width: 560px;
        margin: 0 auto;
        flex-shrink: 0;
      }
      @media (min-height: 760px) {
        #tkaMatchOverlay { justify-content: center; }
      }
      .tka-no-scroll {
        overflow: hidden !important;
      }

      /* Full-screen Live Arena Overlay (#battleTimerScreen) — Zero Clipping on Any Device */
      #battleTimerScreen.tka-upgraded {
        position: fixed !important;
        inset: 0 !important;
        width: 100%;
        height: 100%;
        z-index: 9990 !important;
        background: radial-gradient(circle at 20% 10%, rgba(34, 245, 158, 0.1), transparent 40%),
                    radial-gradient(circle at 80% 15%, rgba(255, 107, 107, 0.1), transparent 40%),
                    rgba(7, 10, 18, 0.98) !important;
        backdrop-filter: blur(14px);
        display: none;
        flex-direction: column;
        align-items: center;
        justify-content: flex-start;
        padding: max(10px, env(safe-area-inset-top)) max(10px, env(safe-area-inset-right)) calc(34px + env(safe-area-inset-bottom, 0px)) max(10px, env(safe-area-inset-left));
        overflow-y: auto;
        overflow-x: hidden;
        -webkit-overflow-scrolling: touch;
        overscroll-behavior: contain;
      }
      #battleTimerScreen.tka-upgraded.active {
        display: flex !important;
      }
      #battleTimerScreen.tka-upgraded > .tka-card {
        width: 100%;
        max-width: 500px;
        margin: 0 auto;
        padding: clamp(14px, 3.2vw, 22px);
        flex-shrink: 0;
      }
      @media (min-height: 760px) {
        #battleTimerScreen.tka-upgraded { justify-content: center; }
      }

      .tka-ring-box {
        position: relative;
        width: clamp(150px, 40vw, 196px);
        height: clamp(150px, 40vw, 196px);
        display: flex;
        align-items: center;
        justify-content: center;
      }
      .tka-timer-controls {
        display: grid;
        grid-template-columns: 1fr auto auto;
        gap: 8px;
        align-items: stretch;
        margin-bottom: 10px;
      }
      .tka-timer-hud {
        padding: 10px 12px;
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 6px;
        align-items: center;
      }

      /* Compact & Short Screen Breakpoints */
      @media (max-width: 440px) {
        .tka-title { font-size: 20px; }
        .tka-radar-wrap { width: 164px; height: 164px; margin: 14px auto; }
        .tka-btn { padding: 10px 11px; font-size: 11px; min-height: 40px; }
        #battleTimerClock { font-size: 28px !important; }
      }
      @media (max-height: 720px) {
        .tka-ring-box { width: 148px; height: 148px; }
        #battleTimerClock { font-size: 28px !important; }
      }

      /* Result & Confirmation Modals */
      .tka-modal-backdrop,
      #battleResultModal.tka-upgraded,
      #battleCancelModal.tka-upgraded {
        position: fixed !important;
        inset: 0 !important;
        z-index: 9995 !important;
        background: rgba(4, 7, 14, 0.84) !important;
        backdrop-filter: blur(8px);
        display: none;
        align-items: center;
        justify-content: center;
        padding: max(14px, env(safe-area-inset-top)) 14px calc(28px + env(safe-area-inset-bottom, 0px));
        overflow-y: auto;
        -webkit-overflow-scrolling: touch;
      }
      #battleCancelModal.tka-upgraded {
        z-index: 10010 !important;
      }
      #chPointsModal.active,
      #taskoraNameEditModal.active {
        z-index: 10015 !important;
      }
      @media (max-height: 640px) {
        .tka-modal-backdrop,
        #battleResultModal.tka-upgraded,
        #battleCancelModal.tka-upgraded { align-items: flex-start; }
      }
      .tka-modal-backdrop.active,
      #battleResultModal.tka-upgraded.active,
      #battleCancelModal.tka-upgraded.active {
        display: flex !important;
      }

      /* Fallback Toasts */
      .tka-toast-stack {
        position: fixed;
        bottom: 18px;
        right: 16px;
        left: 16px;
        max-width: 340px;
        margin-left: auto;
        z-index: 10025;
        display: flex;
        flex-direction: column;
        gap: 8px;
        pointer-events: none;
      }
      .tka-toast {
        padding: 11px 14px;
        border-radius: 12px;
        font-size: 12px;
        font-weight: 700;
        color: #f8fafc;
        background: rgba(15, 23, 42, 0.96);
        border: 1px solid rgba(255, 255, 255, 0.14);
        box-shadow: 0 12px 28px rgba(0, 0, 0, 0.55);
        transition: opacity 0.25s ease;
      }
      .tka-toast.ok { border-color: rgba(34, 245, 158, 0.45); color: #a7f3d0; }
      .tka-toast.err { border-color: rgba(255, 107, 107, 0.45); color: #fecaca; }
    `;
    document.head.appendChild(style);
  }

  function syncBodyScrollLock() {
    const overlayOpen =
      $("tkaMatchOverlay")?.classList.contains("active") ||
      $("battleTimerScreen")?.classList.contains("active") ||
      $("battleResultModal")?.classList.contains("active") ||
      $("battleCancelModal")?.classList.contains("active");
    document.body.classList.toggle("tka-no-scroll", !!overlayOpen);
  }

  /* ==========================================================================
     INLINE SVG ASSETS (Reliable on Every Device)
     ========================================================================== */

  function avatarHTML(name, variant = "", size = "") {
    const initials = (String(name || "P").trim().slice(0, 2) || "P").toUpperCase();
    return `<div class="tka-avatar ${variant} ${size}">${esc(initials)}</div>`;
  }

  function trophySVG(size = 96) {
    return `
      <svg viewBox="0 0 120 120" width="${size}" height="${size}" style="display:block;margin:0 auto;filter:drop-shadow(0 0 24px rgba(250,204,21,0.48))" aria-hidden="true">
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
      <svg viewBox="0 0 120 120" width="${size}" height="${size}" style="display:block;margin:0 auto;filter:drop-shadow(0 0 22px rgba(255,107,107,0.4))" aria-hidden="true">
        <defs>
          <linearGradient id="tkaBlade" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stop-color="#f8fafc" />
            <stop offset="65%" stop-color="#94a3b8" />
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

  function miniTrophySVG(size = 15) {
    return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" style="display:inline-block;vertical-align:middle;flex-shrink:0;" aria-hidden="true"><path fill="#facc15" d="M6 3h12v5a6 6 0 0 1-5 5.91V17h3a1 1 0 0 1 1 1v2H7v-2a1 1 0 0 1 1-1h3v-3.09A6 6 0 0 1 6 8V3zm-3 2h2v3a3 3 0 0 1-2-2.83V5zm16 0h2v.17A3 3 0 0 1 19 8V5z"/></svg>`;
  }

  function miniSwordsSVG(size = 15) {
    return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" style="display:inline-block;vertical-align:middle;flex-shrink:0;" aria-hidden="true"><path fill="#ff6b6b" d="M19.5 3L14 8.5l1.5 1.5L21 4.5V3h-1.5zM4.5 3H3v1.5L13.5 15l-1.8 1.8 1.4 1.4L15 16.3l2.2 2.2 1.4-1.4-2.2-2.2 1.9-1.9-1.4-1.4-1.8 1.8L4.5 3zm4.8 11.7L6.8 17.2l-1.4-1.4 2.5-2.5 1.4 1.4z"/></svg>`;
  }

  function miniClockSVG(size = 15) {
    return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" style="display:inline-block;vertical-align:middle;flex-shrink:0;" aria-hidden="true"><path fill="#fbbf24" d="M6 2h12v2h-1v2.5c0 1.8-1 3.4-2.5 4.3L13.3 12l1.2 1.2c1.5.9 2.5 2.5 2.5 4.3V20h1v2H6v-2h1v-2.5c0-1.8 1-3.4 2.5-4.3L10.7 12l-1.2-1.2C8 9.9 7 8.3 7 6.5V4H6V2zm3 2v2.5c0 1.1.6 2.1 1.6 2.6L12 10l1.4-.9c1-.5 1.6-1.5 1.6-2.6V4H9zm0 16h6v-2.5c0-1.1-.6-2.1-1.6-2.6L12 14l-1.4.9c-1 .5-1.6 1.5-1.6 2.6V20z"/></svg>`;
  }

  /* ==========================================================================
     OVERLAY & MODAL DOM BOOTSTRAP
     ========================================================================== */

  function ensureArenaOverlays() {
    injectArenaStyles();

    // 1. Full-screen Match Overlay (Waiting Radar / Fighters Ready / Ended Summary)
    if (!$("tkaMatchOverlay")) {
      const ov = document.createElement("div");
      ov.id = "tkaMatchOverlay";
      ov.innerHTML = `<div id="tkaMatchOverlayInner" class="tka-fullscreen-inner"></div>`;
      document.body.appendChild(ov);
    }

    // 2. Full-screen Live Pomodoro Timer Screen (#battleTimerScreen)
    let timerScreen = $("battleTimerScreen");
    if (!timerScreen) {
      timerScreen = document.createElement("div");
      timerScreen.id = "battleTimerScreen";
      document.body.appendChild(timerScreen);
    } else if (timerScreen.parentNode !== document.body) {
      document.body.appendChild(timerScreen);
    }
    if (!timerScreen.classList.contains("tka-upgraded")) {
      timerScreen.classList.add("tka-upgraded");
      timerScreen.innerHTML = `
        <div class="tka-card">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;">
            <button type="button" class="tka-back-btn" onclick="taskoraCloseBattleTimer()">
              <i class="fa-solid fa-chevron-left"></i> LOBBY
            </button>
            <div style="display:flex;align-items:center;gap:6px;min-width:0;">
              <span style="width:8px;height:8px;border-radius:50%;background:#22f59e;box-shadow:0 0 10px #22f59e;flex-shrink:0;"></span>
              <span id="battleTimerTitle" style="font-size:11px;font-weight:900;letter-spacing:0.14em;text-transform:uppercase;color:#cbd5e1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">FOCUS BATTLE</span>
            </div>
            <button type="button" onclick="taskoraLeaveBattleFromTimer()" style="background:transparent;border:none;color:#fb7185;font-size:11px;font-weight:800;letter-spacing:0.08em;cursor:pointer;padding:6px 4px;flex-shrink:0;">
              FORFEIT
            </button>
          </div>

          <div style="text-align:center;margin-bottom:12px;">
            <div style="font-size:clamp(17px,4.8vw,22px);font-weight:900;letter-spacing:-0.01em;color:#fff;line-height:1.15;">BATTLE IN PROGRESS</div>
            <div id="battleTimerGoal" style="font-size:11px;color:#94a3b8;margin-top:2px;">Live Arena</div>
          </div>

          <!-- Dual Fighter Progress Split (YOU vs RIVAL) -->
          <div style="display:grid;grid-template-columns:1fr auto 1fr;align-items:center;gap:10px;margin-bottom:12px;">
            <div style="min-width:0;">
              <div style="display:flex;align-items:center;gap:8px;margin-bottom:6px;">
                <div class="tka-avatar sm"><span id="battleMyAvatar">YO</span></div>
                <div style="min-width:0;">
                  <div id="battleMyName" style="font-size:12px;font-weight:900;color:#34d399;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">YOU</div>
                  <div id="battleMyElapsedSub" class="tka-tabular" style="font-size:10px;color:#94a3b8;">00:00</div>
                </div>
              </div>
              <div class="tka-prog-track">
                <div id="battleMyProgress" class="tka-prog-fill" style="width:0%"></div>
              </div>
              <div id="battleMyProgressText" class="tka-tabular" style="font-size:18px;font-weight:900;color:#22f59e;margin-top:4px;">0%</div>
            </div>

            <div style="font-size:20px;font-weight:300;color:#475569;user-select:none;">/</div>

            <div style="min-width:0;text-align:right;">
              <div style="display:flex;align-items:center;justify-content:flex-end;gap:8px;margin-bottom:6px;">
                <div style="min-width:0;">
                  <div id="battleOppName" style="font-size:12px;font-weight:900;color:#fb7185;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">RIVAL</div>
                  <div id="battleOppElapsedSub" class="tka-tabular" style="font-size:10px;color:#94a3b8;">00:00</div>
                </div>
                <div class="tka-avatar rival sm"><span id="battleOppAvatar">?</span></div>
              </div>
              <div class="tka-prog-track" style="display:flex;justify-content:flex-end;">
                <div id="battleOppProgress" class="tka-prog-fill rival" style="width:0%"></div>
              </div>
              <div id="battleOppProgressText" class="tka-tabular" style="font-size:18px;font-weight:900;color:#ff6b6b;margin-top:4px;">0%</div>
            </div>
          </div>

          <!-- Centerpiece Dual-Gradient Circular Pomodoro Ring -->
          <div style="position:relative;display:flex;align-items:center;justify-content:center;margin:6px 0 12px;">
            <div class="tka-ring-box">
              <svg viewBox="0 0 110 110" style="width:100%;height:100%;transform:rotate(-90deg);filter:drop-shadow(0 0 18px rgba(34,245,158,0.22));">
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
              <div style="position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:8px;">
                <div id="battleTimerClock" class="tka-tabular" style="font-size:34px;font-weight:900;color:#fff;letter-spacing:-0.02em;line-height:1;">25:00</div>
                <div id="battlePomodoroPhase" style="font-size:9px;font-weight:800;letter-spacing:0.12em;color:#34d399;margin-top:5px;">POMODORO FOCUS</div>
                <div id="battlePomodoroSession" style="font-size:10px;color:#94a3b8;margin-top:2px;">Session 1</div>
              </div>
            </div>
          </div>

          <!-- Single-Row Controls -->
          <div class="tka-timer-controls">
            <button id="battleTimerToggle" type="button" class="tka-btn tka-btn-emerald" onclick="taskoraToggleBattleTimer()" style="width:100%;">
              <i class="fa-solid fa-play"></i><small style="font-size:11px;">START FOCUS</small>
            </button>
            <button id="battleSkipBtn" type="button" class="tka-btn tka-btn-ghost" onclick="taskoraBattleSkip()" style="white-space:nowrap;">
              <i class="fa-solid fa-forward-step"></i><small style="font-size:11px;">BREAK</small>
            </button>
            <button id="battleRestartBtn" type="button" class="tka-btn tka-btn-ghost" onclick="taskoraBattleRestart()" title="Restart section" style="padding:10px 12px;">
              <i class="fa-solid fa-rotate-left"></i>
            </button>
          </div>

          <div id="battlePomodoroHint" style="text-align:center;font-size:11px;color:#94a3b8;margin-bottom:10px;line-height:1.35;">
            Work time counts toward your battle score. Break time does not.
          </div>

          <!-- Bottom Tactical HUD Bar -->
          <div class="tka-subcard tka-timer-hud">
            <div style="min-width:0;">
              <div style="font-size:9px;font-weight:800;letter-spacing:0.12em;color:#64748b;">DEADLINE</div>
              <div id="battleTimerDeadline" class="tka-tabular" style="font-size:12px;font-weight:900;color:#e2e8f0;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">--:--</div>
            </div>
            <div style="text-align:center;min-width:0;">
              <div style="font-size:9px;font-weight:800;letter-spacing:0.12em;color:#64748b;">ENGINE</div>
              <div style="font-size:11px;font-weight:800;color:#34d399;margin-top:2px;white-space:nowrap;">Pomodoro</div>
            </div>
            <div style="text-align:right;min-width:0;">
              <div style="font-size:9px;font-weight:800;letter-spacing:0.12em;color:#64748b;">PRIZE POOL</div>
              <div class="tka-tabular" style="font-size:12px;font-weight:900;color:#facc15;margin-top:2px;white-space:nowrap;"><span id="battleTimerStake">0</span> PTS</div>
            </div>
          </div>
        </div>
      `;
    }

    // 3. Battle End Modal (#battleResultModal)
    let resultModal = $("battleResultModal");
    if (!resultModal) {
      resultModal = document.createElement("div");
      resultModal.id = "battleResultModal";
      document.body.appendChild(resultModal);
    } else if (resultModal.parentNode !== document.body) {
      document.body.appendChild(resultModal);
    }
    if (!resultModal.classList.contains("tka-upgraded")) {
      resultModal.classList.add("tka-upgraded");
      resultModal.innerHTML = `
        <div class="tka-card" style="width:100%;max-width:410px;text-align:center;">
          <div id="battleResultEyebrow" class="tka-eyebrow">BATTLE END</div>
          <div id="battleResultTitle" style="font-size:30px;font-weight:900;margin-top:6px;letter-spacing:-0.01em;color:#22f59e;">VICTORY!</div>
          <div id="battleResultIcon" style="margin:18px 0;"></div>
          <div id="battlePrizeAmount" class="tka-tabular" style="font-size:36px;font-weight:900;color:#22f59e;">+0 PTS</div>
          <p id="battleResultText" style="font-size:12px;color:#cbd5e1;margin:8px 0 4px;line-height:1.5;"></p>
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

    // 4. Cancel / Forfeit Confirmation Modal (#battleCancelModal)
    // Always reparent to document.body and upgrade so it renders above #tkaMatchOverlay & #battleTimerScreen
    let cancelModal = $("battleCancelModal");
    if (!cancelModal) {
      cancelModal = document.createElement("div");
      cancelModal.id = "battleCancelModal";
      document.body.appendChild(cancelModal);
    } else if (cancelModal.parentNode !== document.body) {
      document.body.appendChild(cancelModal);
    }
    if (!cancelModal.classList.contains("tka-upgraded")) {
      cancelModal.classList.remove("hidden");
      cancelModal.classList.add("tka-modal-backdrop", "tka-upgraded");
      cancelModal.innerHTML = `
        <div class="tka-card" style="width:100%;max-width:360px;text-align:center;">
          <div style="width:48px;height:48px;border-radius:14px;background:rgba(255,107,107,0.14);border:1px solid rgba(255,107,107,0.34);color:#fb7185;display:inline-flex;align-items:center;justify-content:center;font-size:20px;margin-bottom:12px;">
            <i class="fa-solid fa-triangle-exclamation"></i>
          </div>
          <div id="tkaCancelModalTitle" style="font-size:18px;font-weight:900;color:#fff;">Cancel Challenge?</div>
          <p id="tkaCancelModalDesc" style="font-size:12px;color:#94a3b8;margin:8px 0 20px;line-height:1.5;">
            Are you sure you want to leave or cancel this challenge?
          </p>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
            <button id="battleCancelNo" type="button" class="tka-btn tka-btn-ghost">STAY IN</button>
            <button id="battleCancelYes" type="button" class="tka-btn tka-btn-coral">CONFIRM</button>
          </div>
        </div>
      `;
    }

    // 5. Fallback Points Modal (#chPointsModal) if host HTML doesn't include it
    if (!$("chPointsModal")) {
      const pm = document.createElement("div");
      pm.id = "chPointsModal";
      pm.className = "tka-modal-backdrop hidden";
      pm.innerHTML = `
        <div class="tka-card" style="width:100%;max-width:370px;text-align:center;">
          <div style="width:48px;height:48px;border-radius:14px;background:rgba(250,204,21,0.14);border:1px solid rgba(250,204,21,0.34);color:#facc15;display:inline-flex;align-items:center;justify-content:center;font-size:20px;margin-bottom:12px;">
            <i class="fa-solid fa-coins"></i>
          </div>
          <div id="chPointsTitle" style="font-size:18px;font-weight:900;color:#fff;">Not Enough Points</div>
          <p id="chPointsMessage" style="font-size:12px;color:#94a3b8;margin:8px 0 16px;line-height:1.5;"></p>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:18px;">
            <div class="tka-subcard" style="padding:10px;">
              <div style="font-size:10px;font-weight:800;color:#94a3b8;">YOUR POINTS</div>
              <div id="chPointsCurrent" class="tka-tabular" style="font-size:18px;font-weight:900;color:#fff;margin-top:2px;">0</div>
            </div>
            <div class="tka-subcard" style="padding:10px;">
              <div style="font-size:10px;font-weight:800;color:#facc15;">REQUIRED</div>
              <div id="chPointsNeeded" class="tka-tabular" style="font-size:18px;font-weight:900;color:#fde047;margin-top:2px;">0</div>
            </div>
          </div>
          <button type="button" class="tka-btn tka-btn-ghost" style="width:100%;" onclick="taskoraClosePointsModal()">CLOSE</button>
        </div>
      `;
      document.body.appendChild(pm);
    }

    // 6. Fallback Edit Player Name Modal (#taskoraNameEditModal)
    if (!$("taskoraNameEditModal")) {
      const nm = document.createElement("div");
      nm.id = "taskoraNameEditModal";
      nm.className = "tka-modal-backdrop hidden";
      nm.innerHTML = `
        <div class="tka-card" style="width:100%;max-width:360px;">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:14px;">
            <div style="font-size:16px;font-weight:900;color:#fff;">EDIT FIGHTER NAME</div>
            <button type="button" onclick="taskoraCloseNameEdit()" style="background:transparent;border:none;color:#94a3b8;font-size:16px;cursor:pointer;">
              <i class="fa-solid fa-xmark"></i>
            </button>
          </div>
          <label class="tka-label" for="taskoraNameEditInput">FIGHTER NAME</label>
          <input id="taskoraNameEditInput" type="text" maxlength="24" class="tka-input" placeholder="Enter your name" />
          <div id="taskoraNameEditError" style="font-size:11px;color:#fb7185;min-height:18px;margin-top:6px;"></div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:10px;">
            <button type="button" class="tka-btn tka-btn-ghost" onclick="taskoraCloseNameEdit()">CANCEL</button>
            <button type="button" class="tka-btn tka-btn-emerald" onclick="taskoraSavePlayerName()">SAVE NAME</button>
          </div>
        </div>
      `;
      document.body.appendChild(nm);
    }
  }

  /* ==========================================================================
     FIREBASE REALTIME DATABASE LISTENERS & TRANSACTIONS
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
          if (
            ch.status === "active" &&
            (previousStatus === "ready" || previousStatus === "open" || autoOpenTimerCode === code)
          ) {
            activeCode = code;
            currentView = "match";
            autoOpenTimerCode = "";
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
          if (ch.status === "cancelled") refundCancelledStake(code, ch);
        } else {
          delete allChallenges[code];
          if (activeCode === code) {
            activeCode = "";
            if (currentView === "match") currentView = "lobby";
          }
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
      } catch (_) {}
      delete listeners[code];
    }
    delete allChallenges[code];
  }

  async function finishIfDeadline(ch) {
    if (ch.status !== "active" || !ch.endsAt || Date.now() < Number(ch.endsAt)) return;
    await runTransaction(ref(db, "challenges/" + ch.code), (cur) => {
      if (!cur || cur.status !== "active" || !cur.endsAt || Date.now() < Number(cur.endsAt)) return;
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
      setStatusMessage(e.message);
    } finally {
      stakePending.delete(code);
    }
  }

  async function refundCancelledStake(code, ch) {
    const me = ch?.members?.[uid];
    if (ch?.status !== "cancelled" || !me?.stakePaid || me.refundApplied || stakePending.has("refund:" + code)) return;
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
        cur.endsAt = cur.startedAt + getChallengeDeadlineMs(cur);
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
        if (currentView === "find") render();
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
     SCREEN RENDERERS
     ========================================================================== */

  /** Registration Gate Card (shown only before a player saves their fighter name) */
  function renderRegistrationView() {
    const initialVal = esc($("challengePlayerName")?.value || "");
    return `
      <div class="tka-card" style="max-width:440px;margin:0 auto;text-align:center;">
        <div class="tka-eyebrow">TASKORA ARENA</div>
        <h2 class="tka-title">FOCUS BATTLE</h2>
        <p class="tka-subtitle" style="margin-bottom:18px;">Create your Fighter Profile to enter 1v1 Focus Battles</p>
        <div style="text-align:left;margin-bottom:14px;">
          <label class="tka-label" for="tkaRegNameInput">FIGHTER NAME</label>
          <input
            id="tkaRegNameInput"
            type="text"
            maxlength="24"
            value="${initialVal}"
            placeholder="Enter your fighter name"
            class="tka-input"
          />
        </div>
        <button id="tkaRegSaveBtn" type="button" class="tka-btn tka-btn-emerald" style="width:100%;" onclick="taskoraRegisterPlayer()">
          <i class="fa-solid fa-shield-halved"></i> SAVE NAME &amp; CREATE PLAYER ID
        </button>
        <div id="chRegistrationMessage" style="font-size:11px;color:#fde047;margin-top:10px;min-height:16px;" role="status" aria-live="polite"></div>
      </div>
    `;
  }

  /** SCREEN 8: BATTLE LOBBY (Unified with Focus Battle title & inline SVG Victory icons) */
  function renderLobbyView(mine, history) {
    const wins = history.filter(([, h]) => h.status === "completed" && h.winnerUid === uid).length;
    const losses = history.filter(([, h]) => h.status === "completed" && h.winnerUid !== uid).length;
    const expired = history.filter(([, h]) => h.status === "failed" || h.status === "cancelled").length;
    const unclaimedWins = history.filter(
      ([, h]) => h.status === "completed" && h.winnerUid === uid && !h.members?.[uid]?.payoutApplied
    );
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

        ${
          unclaimedWins.length
            ? `
          <div class="tka-subcard" style="padding:12px 14px;margin-bottom:16px;border-color:rgba(250,204,21,0.42);background:linear-gradient(135deg,rgba(250,204,21,0.12),rgba(34,245,158,0.08));display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
            <div style="display:flex;align-items:center;gap:10px;min-width:0;">
              <span class="tka-outcome-badge tka-outcome-win" style="width:36px;height:36px;">${miniTrophySVG(20)}</span>
              <div style="min-width:0;">
                <div style="font-size:12px;font-weight:900;color:#fde047;">VICTORY REWARD READY!</div>
                <div style="font-size:11px;color:#cbd5e1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(unclaimedWins[0][1].title || "Focus Battle")} · +${Number(unclaimedWins[0][1].stake || 0) * 2} PTS</div>
              </div>
            </div>
            <button type="button" class="tka-btn tka-btn-emerald" style="min-height:36px;padding:8px 14px;font-size:11px;" onclick="taskoraOpenBet('${esc(unclaimedWins[0][0])}')">
              CLAIM PRIZE
            </button>
          </div>
        `
            : ""
        }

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
                                  <span>· ${fmtMinutesLabel(ch.goalMinutes || 0)}</span>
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
                  <div style="font-size:11px;color:#94a3b8;font-weight:700;display:inline-flex;align-items:center;gap:4px;">${miniTrophySVG(14)}<span>Won</span></div>
                  <div class="tka-tabular" style="font-size:22px;font-weight:900;color:#22f59e;margin-top:2px;">${wins}</div>
                </div>
                <div style="border-left:1px solid rgba(255,255,255,0.07);border-right:1px solid rgba(255,255,255,0.07);">
                  <div style="font-size:11px;color:#94a3b8;font-weight:700;display:inline-flex;align-items:center;gap:4px;">${miniSwordsSVG(14)}<span>Lost</span></div>
                  <div class="tka-tabular" style="font-size:22px;font-weight:900;color:#ff6b6b;margin-top:2px;">${losses}</div>
                </div>
                <div>
                  <div style="font-size:11px;color:#94a3b8;font-weight:700;display:inline-flex;align-items:center;gap:4px;">${miniClockSVG(14)}<span>Expired</span></div>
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
                          const badgeCls = isWin ? "tka-outcome-win" : isLoss ? "tka-outcome-loss" : "tka-outcome-exp";
                          const badgeIcon = isWin ? miniTrophySVG(15) : isLoss ? miniSwordsSVG(15) : miniClockSVG(15);
                          const isOpen = expandedHistoryCode === code;
                          const opp = Object.values(h.members || {}).find((m) => m.uid !== uid);
                          return `
                            <div style="border-radius:11px;background:#0b111e;border:1px solid rgba(255,255,255,0.06);overflow:hidden;">
                              <button type="button" onclick="taskoraToggleHistoryRow('${esc(code)}')" style="width:100%;padding:8px 10px;background:transparent;border:none;display:flex;align-items:center;justify-content:space-between;gap:8px;cursor:pointer;text-align:left;">
                                <span style="display:flex;align-items:center;gap:8px;min-width:0;">
                                  <span class="tka-outcome-badge ${badgeCls}">${badgeIcon}</span>
                                  <span style="font-size:12px;font-weight:700;color:#e2e8f0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(h.title || code)}</span>
                                </span>
                                <span style="display:flex;align-items:center;gap:7px;flex-shrink:0;">
                                  <span style="font-size:10px;font-weight:900;color:${outcomeColor};">${outcomeLabel}</span>
                                  <i class="fa-solid fa-chevron-down" style="font-size:9px;color:#64748b;transform:${isOpen ? "rotate(180deg)" : "none"};transition:transform 0.16s;"></i>
                                </span>
                              </button>
                              ${
                                isOpen
                                  ? `
                                <div style="padding:7px 11px 9px;border-top:1px solid rgba(255,255,255,0.05);font-size:11px;color:#94a3b8;display:flex;align-items:center;justify-content:space-between;gap:8px;">
                                  <span>${isWin ? "Victory" : isLoss ? "Defeat" : "Ended"} vs <strong style="color:#e2e8f0;">${esc(opp?.name || "Rival")}</strong> · ${fmtMinutesLabel(h.goalMinutes || 0)}</span>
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

  /** SCREEN 1: SIMPLE CREATE BATTLE (Name, Goal min/hr, Points, Deadline min/hr + 3 Quick-Add pills each) */
  function renderCreateView() {
    const goalQuick = [
      { label: "15 min", val: 15, unit: "min" },
      { label: "30 min", val: 30, unit: "min" },
      { label: "1 hr", val: 1, unit: "hr" },
    ];
    const stakeQuick = [50, 100, 200];
    const deadlineQuick = [
      { label: "30 min", val: 30, unit: "min" },
      { label: "2 hrs", val: 2, unit: "hr" },
      { label: "12 hrs", val: 12, unit: "hr" },
    ];
    const goalTotalMin = getCreateGoalMinutes();
    const deadlineTotalMin = getCreateDeadlineMinutes();

    return `
      <div class="tka-card" style="max-width:460px;margin:0 auto;">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;">
          <button type="button" class="tka-back-btn" onclick="taskoraSetArenaView('lobby')">
            <i class="fa-solid fa-chevron-left"></i> LOBBY
          </button>
          <span style="font-size:10px;font-weight:900;letter-spacing:0.18em;color:#facc15;background:rgba(250,204,21,0.12);border:1px solid rgba(250,204,21,0.28);padding:4px 10px;border-radius:999px;">1V1 DUEL</span>
        </div>

        <h2 class="tka-title" style="text-align:center;margin-bottom:18px;">CREATE BATTLE</h2>

        <!-- 1. Name -->
        <div style="margin-bottom:16px;">
          <label class="tka-label" for="tkaCreateTitle">NAME</label>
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

        <!-- 2. Goal (Minutes / Hours selection + 3 Quick-Add pills) -->
        <div style="margin-bottom:16px;">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;">
            <label class="tka-label" for="tkaCreateGoalInput" style="margin:0;">GOAL</label>
            <span id="tkaGoalBadge" class="tka-tabular" style="font-size:12px;font-weight:900;color:#22f59e;">${fmtMinutesLabel(goalTotalMin)}</span>
          </div>
          <div class="tka-field-row">
            <input
              id="tkaCreateGoalInput"
              type="number"
              min="1"
              max="${createForm.goalUnit === "hr" ? 24 : 360}"
              step="1"
              value="${createForm.goalValue}"
              oninput="taskoraUpdateCreateField('goalValue', this.value, false)"
              class="tka-input tka-tabular"
              style="flex:1;"
              placeholder="Enter goal"
            />
            <div class="tka-unit-toggle" role="group" aria-label="Goal time unit">
              <button type="button" class="tka-unit-btn ${createForm.goalUnit === "min" ? "active" : ""}" onclick="taskoraSetCreateUnit('goalUnit', 'min')">MIN</button>
              <button type="button" class="tka-unit-btn ${createForm.goalUnit === "hr" ? "active" : ""}" onclick="taskoraSetCreateUnit('goalUnit', 'hr')">HRS</button>
            </div>
          </div>
          <div class="tka-stake-grid" style="margin-top:8px;">
            ${goalQuick
              .map((q) => {
                const isAct = createForm.goalUnit === q.unit && Number(createForm.goalValue) === q.val;
                return `<button type="button" data-goal-quick="${q.val}-${q.unit}" class="tka-stake-pill ${isAct ? "active" : ""}" onclick="taskoraQuickSetGoal(${q.val}, '${q.unit}')">${q.label}</button>`;
              })
              .join("")}
          </div>
        </div>

        <!-- 3. Points (Custom input + 3 Quick-Add pills) -->
        <div style="margin-bottom:16px;">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;">
            <label class="tka-label" for="tkaCreateStakeInput" style="margin:0;">POINTS</label>
            <span style="font-size:11px;color:#94a3b8;">Prize: <strong id="tkaPrizeBadge" class="tka-tabular" style="color:#facc15;">${createForm.stake * 2} pts</strong></span>
          </div>
          <input
            id="tkaCreateStakeInput"
            type="number"
            min="1"
            step="1"
            value="${createForm.stake}"
            oninput="taskoraUpdateCreateField('stake', this.value, false)"
            class="tka-input tka-tabular"
            placeholder="Enter stake points"
          />
          <div class="tka-stake-grid" style="margin-top:8px;">
            ${stakeQuick
              .map(
                (pts) => `
              <button
                type="button"
                data-stake-preset="${pts}"
                class="tka-stake-pill ${Number(createForm.stake) === pts ? "active" : ""}"
                onclick="taskoraUpdateCreateField('stake', ${pts}, true)"
              >${pts} pts</button>
            `
              )
              .join("")}
          </div>
        </div>

        <!-- 4. Deadline (Minutes / Hours selection + 3 Quick-Add pills) -->
        <div style="margin-bottom:20px;">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;">
            <label class="tka-label" for="tkaCreateDeadlineInput" style="margin:0;">DEADLINE</label>
            <span id="tkaDeadlineBadge" class="tka-tabular" style="font-size:12px;font-weight:900;color:#cbd5e1;">${fmtMinutesLabel(deadlineTotalMin)}</span>
          </div>
          <div class="tka-field-row">
            <input
              id="tkaCreateDeadlineInput"
              type="number"
              min="1"
              max="${createForm.deadlineUnit === "hr" ? 168 : 1440}"
              step="1"
              value="${createForm.deadlineValue}"
              oninput="taskoraUpdateCreateField('deadlineValue', this.value, false)"
              class="tka-input tka-tabular"
              style="flex:1;"
              placeholder="Enter deadline"
            />
            <div class="tka-unit-toggle" role="group" aria-label="Deadline time unit">
              <button type="button" class="tka-unit-btn ${createForm.deadlineUnit === "min" ? "active" : ""}" onclick="taskoraSetCreateUnit('deadlineUnit', 'min')">MIN</button>
              <button type="button" class="tka-unit-btn ${createForm.deadlineUnit === "hr" ? "active" : ""}" onclick="taskoraSetCreateUnit('deadlineUnit', 'hr')">HRS</button>
            </div>
          </div>
          <div class="tka-stake-grid" style="margin-top:8px;">
            ${deadlineQuick
              .map((q) => {
                const isAct = createForm.deadlineUnit === q.unit && Number(createForm.deadlineValue) === q.val;
                return `<button type="button" data-deadline-quick="${q.val}-${q.unit}" class="tka-stake-pill ${isAct ? "active" : ""}" onclick="taskoraQuickSetDeadline(${q.val}, '${q.unit}')">${q.label}</button>`;
              })
              .join("")}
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

  /** SCREENS 6 & 7: AVAILABLE BATTLES / FIND A BATTLE */
  function renderFindView() {
    const rows = Object.entries(publicChallenges)
      .filter(([, ch]) => ch && ch.status === "open" && ch.createdBy !== uid)
      .sort((a, b) => (b[1].createdAt || 0) - (a[1].createdAt || 0));
    const isGrid = findLayout === "grid";

    return `
      <div class="tka-card">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px;">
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
            <button type="button" onclick="taskoraToggleDiagnostics()" title="Firebase Diagnostics" style="width:32px;height:32px;border-radius:10px;background:#0b111e;border:1px solid rgba(255,255,255,0.1);color:#94a3b8;cursor:pointer;">
              <i class="fa-solid fa-gear"></i>
            </button>
          </div>
        </div>

        <div style="text-align:center;margin-bottom:16px;">
          <h2 class="tka-title">${isGrid ? "AVAILABLE BATTLES" : "FIND A BATTLE"}</h2>
          <p class="tka-subtitle">Public matchmaking · Join live open challenges</p>
        </div>

        <!-- Invite Code Search + Refresh Arena -->
        <div style="display:flex;flex-wrap:wrap;gap:8px;margin-bottom:16px;">
          <div style="flex:1;min-width:200px;display:flex;align-items:center;gap:6px;background:#0b111e;border:1px solid rgba(255,255,255,0.11);border-radius:12px;padding:4px 6px 4px 12px;">
            <i class="fa-solid fa-key" style="color:#64748b;font-size:12px;"></i>
            <input
              id="tkaQuickCodeInput"
              type="text"
              maxlength="6"
              value="${esc(joinInputCode)}"
              oninput="this.value=this.value.toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,6)"
              placeholder="ENTER INVITE CODE"
              style="flex:1;background:transparent;border:none;color:#fff;font-family:ui-monospace,monospace;font-size:13px;font-weight:800;letter-spacing:0.16em;outline:none;padding:8px 0;"
            />
            <button type="button" onclick="taskoraOpenJoinCode(document.getElementById('tkaQuickCodeInput').value)" class="tka-btn tka-btn-emerald" style="min-height:34px;padding:6px 12px;font-size:11px;">
              GO
            </button>
          </div>
          <button type="button" onclick="taskoraRefreshPublicChallenges()" class="tka-btn" style="background:rgba(34,245,158,0.1);border:1px solid rgba(34,245,158,0.42);color:#6ee7b7;">
            <i class="fa-solid fa-rotate"></i> Refresh Arena
          </button>
        </div>

        ${
          diagOpen
            ? `
          <div class="tka-subcard" style="padding:12px;margin-bottom:16px;">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;">
              <span style="font-size:11px;font-weight:900;color:#cbd5e1;letter-spacing:0.1em;">FIREBASE DIAGNOSTICS</span>
              <button type="button" onclick="taskoraFirebaseCheck()" class="tka-btn tka-btn-ghost" style="min-height:30px;padding:4px 10px;font-size:10px;">RUN CHECK</button>
            </div>
            <pre id="chDiagOut" class="hidden" style="margin:0;white-space:pre-wrap;font-size:11px;color:#a7f3d0;font-family:ui-monospace,monospace;background:#080d17;padding:10px;border-radius:10px;border:1px solid rgba(255,255,255,0.06);"></pre>
          </div>
        `
            : ""
        }

        ${
          rows.length
            ? isGrid
              ? `
            <div class="tka-grid-2">
              ${rows
                .map(([code, ch], idx) => {
                  const btnClass = idx % 2 === 1 ? "tka-btn-coral" : "tka-btn-emerald";
                  return `
                    <div class="tka-subcard" style="padding:15px;display:flex;flex-direction:column;justify-content:space-between;">
                      <div>
                        <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px;">
                          <div style="min-width:0;">
                            <div style="font-size:14px;font-weight:900;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(ch.title || "Focus Battle")}</div>
                            <div style="font-size:11px;color:#94a3b8;margin-top:2px;">Host ${esc(ch.creatorName || "Taskora Player")}</div>
                          </div>
                          <span style="font-size:10px;font-family:ui-monospace,monospace;font-weight:800;color:#64748b;background:rgba(255,255,255,0.05);padding:3px 7px;border-radius:6px;">${esc(code)}</span>
                        </div>
                        <div style="margin-top:14px;display:flex;flex-direction:column;gap:6px;font-size:12px;">
                          <div style="display:flex;justify-content:space-between;">
                            <span style="color:#94a3b8;">Goal</span>
                            <span class="tka-tabular" style="font-weight:800;color:#fff;">${fmtMinutesLabel(ch.goalMinutes || 0)}</span>
                          </div>
                          <div style="display:flex;justify-content:space-between;">
                            <span style="color:#94a3b8;">Stake</span>
                            <span class="tka-tabular" style="font-weight:800;color:#facc15;">${Number(ch.stake || 0)} pts</span>
                          </div>
                        </div>
                      </div>
                      <button type="button" class="tka-btn ${btnClass}" style="width:100%;margin-top:14px;min-height:38px;" onclick="taskoraOpenJoinCode('${esc(code)}')">
                        JOIN BATTLE
                      </button>
                    </div>
                  `;
                })
                .join("")}
            </div>
          `
              : `
            <div style="display:flex;flex-direction:column;gap:9px;">
              ${rows
                .map(([code, ch]) => `
                  <div class="tka-subcard" style="padding:12px 14px;display:flex;align-items:center;justify-content:space-between;gap:12px;">
                    <div style="display:flex;align-items:center;gap:11px;min-width:0;">
                      ${avatarHTML(ch.creatorName || "Host", "rival", "sm")}
                      <div style="min-width:0;">
                        <div style="font-size:14px;font-weight:800;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(ch.creatorName || "Taskora Player")}</div>
                        <div style="font-size:11px;color:#94a3b8;margin-top:2px;display:flex;gap:8px;flex-wrap:wrap;">
                          <span style="color:#facc15;font-weight:800;">${Number(ch.stake || 0)} pts</span>
                          <span>${fmtMinutesLabel(ch.goalMinutes || 0)}</span>
                          <span style="color:#64748b;">${esc(ch.title || "Focus Battle")}</span>
                        </div>
                      </div>
                    </div>
                    <button type="button" class="tka-btn tka-btn-emerald" style="min-height:36px;padding:8px 16px;" onclick="taskoraOpenJoinCode('${esc(code)}')">
                      JOIN
                    </button>
                  </div>
                `)
                .join("")}
            </div>
          `
            : `
          <div class="tka-subcard" style="padding:28px 16px;text-align:center;">
            <div style="font-size:13px;font-weight:800;color:#cbd5e1;">No open public battles right now.</div>
            <p style="font-size:11px;color:#64748b;margin:6px 0 14px;">Enter a friend's 6-character code above or create your own duel.</p>
            <button type="button" class="tka-btn tka-btn-gold" onclick="taskoraSetArenaView('create')">
              CREATE BATTLE
            </button>
          </div>
        `
        }
      </div>
    `;
  }

  /** SCREEN 3: BATTLE JOINING (ACCEPT BATTLE & PAY STAKE) */
  function renderJoinView() {
    const p = joinPreview;
    const codeVal = joinInputCode || p?.code || "";
    const myName = getMyDisplayName();
    const rivalName = p?.rivalName || "Waiting for code";

    return `
      <div class="tka-card" style="max-width:450px;margin:0 auto;">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;">
          <button type="button" class="tka-back-btn" onclick="taskoraSetArenaView('find')">
            <i class="fa-solid fa-chevron-left"></i> AVAILABLE BATTLES
          </button>
          <span style="font-size:11px;font-family:ui-monospace,monospace;font-weight:800;color:#34d399;">${esc(codeVal || "------")}</span>
        </div>

        <div style="text-align:center;margin-bottom:18px;">
          <h2 class="tka-title">BATTLE JOINING</h2>
          <p class="tka-subtitle">${p ? esc(p.title) : "Enter a 6-character invite code to preview"}</p>
        </div>

        <div style="margin-bottom:16px;">
          <label class="tka-label" for="challengeJoinCode">INVITE CODE</label>
          <div style="display:flex;gap:8px;">
            <input
              id="challengeJoinCode"
              type="text"
              maxlength="6"
              value="${esc(codeVal)}"
              oninput="taskoraHandleJoinCodeInput(this.value)"
              placeholder="ENTER INVITE CODE"
              class="tka-input"
              style="font-family:ui-monospace,monospace;letter-spacing:0.2em;text-transform:uppercase;"
            />
            <button type="button" class="tka-btn tka-btn-ghost" onclick="taskoraLookupJoinCode(document.getElementById('challengeJoinCode').value)" style="flex-shrink:0;">
              <i class="fa-solid fa-magnifying-glass"></i>
            </button>
          </div>
          ${joinLookupPending ? `<div style="font-size:11px;color:#34d399;margin-top:6px;">Searching Firebase arena…</div>` : ""}
          ${joinLookupError ? `<div style="font-size:11px;color:#fb7185;margin-top:6px;">${esc(joinLookupError)}</div>` : ""}
        </div>

        <!-- Stake / Goal / Deadline 3-Col Summary Bar -->
        <div class="tka-subcard" style="display:grid;grid-template-columns:repeat(3,1fr);text-align:center;padding:14px 8px;margin-bottom:20px;">
          <div>
            <div style="font-size:10px;font-weight:800;letter-spacing:0.12em;color:#64748b;">STAKE</div>
            <div class="tka-tabular" style="font-size:15px;font-weight:900;color:#facc15;margin-top:4px;">${p ? p.stake + " pts" : "--"}</div>
          </div>
          <div style="border-left:1px solid rgba(255,255,255,0.07);border-right:1px solid rgba(255,255,255,0.07);">
            <div style="font-size:10px;font-weight:800;letter-spacing:0.12em;color:#64748b;">GOAL</div>
            <div class="tka-tabular" style="font-size:15px;font-weight:900;color:#fff;margin-top:4px;">${p ? fmtMinutesLabel(p.goalMinutes) : "--"}</div>
          </div>
          <div>
            <div style="font-size:10px;font-weight:800;letter-spacing:0.12em;color:#64748b;">DEADLINE</div>
            <div class="tka-tabular" style="font-size:15px;font-weight:900;color:#fff;margin-top:4px;">${p ? fmtChallengeDeadline(p) : "--"}</div>
          </div>
        </div>

        <!-- YOU VS RIVAL Matchup -->
        <div style="text-align:center;margin-bottom:20px;">
          <div style="font-size:12px;font-weight:900;letter-spacing:0.16em;margin-bottom:14px;">
            <span style="color:#22f59e;">YOU</span>
            <span style="color:#64748b;margin:0 8px;">VS</span>
            <span style="color:#ff6b6b;">RIVAL</span>
          </div>
          <div style="display:flex;align-items:center;justify-content:center;gap:22px;">
            <div style="display:flex;flex-direction:column;align-items:center;gap:6px;max-width:110px;">
              ${avatarHTML(myName, "", "lg")}
              <span style="font-size:11px;font-weight:800;color:#e2e8f0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%;">${esc(myName)}</span>
            </div>
            <span style="font-size:18px;font-weight:900;font-style:italic;color:#64748b;">VS</span>
            <div style="display:flex;flex-direction:column;align-items:center;gap:6px;max-width:110px;">
              ${avatarHTML(p ? rivalName : "?", "rival", "lg")}
              <span style="font-size:11px;font-weight:800;color:#e2e8f0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%;">${esc(rivalName)}</span>
            </div>
          </div>
        </div>

        <button
          type="button"
          class="tka-btn tka-btn-emerald"
          style="width:100%;font-size:13px;"
          onclick="joinTaskoraChallenge(document.getElementById('challengeJoinCode').value)"
        >
          <i class="fa-solid fa-swords"></i> ACCEPT BATTLE &amp; PAY STAKE
        </button>

        <div style="margin-top:11px;text-align:center;font-size:11px;color:#64748b;">
          ${p ? `Prize pool: <strong style="color:#facc15;">${p.stake * 2} PTS</strong> · ` : ""}Your points: <strong style="color:#cbd5e1;">${points().toLocaleString()} pts</strong>
        </div>
      </div>
    `;
  }

  /** SCREEN 2 & MATCH STATES (Waiting Radar / Fighters Ready / Ended Summary inside Full-Screen Overlay) */
  function renderMatchView(ch) {
    const code = ch.code || activeCode;
    const members = Object.values(ch.members || {});
    const me = ch.members?.[uid];
    const opp = members.find((m) => m.uid !== uid);
    const goalMs = Number(ch.goalMinutes ?? ch.goal ?? 60) * 60000;
    const stakeValue = Number(ch.stake ?? ch.stakePoints ?? ch.points ?? ch.betPoints ?? 0);

    // Waiting for opponent — Tactical Radar Screen
    if (ch.status === "open") {
      return `
        <div class="tka-card" style="max-width:460px;margin:0 auto;text-align:center;">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:14px;">
            <button type="button" class="tka-back-btn" onclick="taskoraBackToChallengeList()">
              <i class="fa-solid fa-chevron-left"></i> LOBBY
            </button>
            <span style="font-size:10px;font-weight:900;letter-spacing:0.16em;color:#facc15;background:rgba(250,204,21,0.12);border:1px solid rgba(250,204,21,0.28);padding:4px 10px;border-radius:999px;">LIVE IN ARENA</span>
          </div>

          <div style="display:flex;align-items:center;justify-content:center;gap:12px;margin-bottom:18px;">
            ${avatarHTML(me?.name || getMyDisplayName(), "", "")}
            <div style="text-align:left;">
              <div style="font-size:15px;font-weight:900;color:#fff;">${esc(me?.name || getMyDisplayName())}</div>
              <div style="font-size:12px;color:#94a3b8;">Waiting for opponent…</div>
            </div>
          </div>

          <div style="font-size:10px;font-weight:800;letter-spacing:0.2em;color:#64748b;margin-bottom:8px;">CHARACTER CODE</div>
          <div style="display:flex;align-items:center;justify-content:center;gap:10px;flex-wrap:wrap;">
            <div style="padding:11px 18px;border-radius:12px;background:#0b111e;border:1px solid rgba(255,255,255,0.12);font-family:ui-monospace,monospace;font-size:20px;font-weight:900;letter-spacing:0.22em;color:#fff;">
              ${esc(code)}
            </div>
            <button type="button" class="tka-btn tka-btn-gold" onclick="copyChallengeCode()">
              COPY INVITE
            </button>
          </div>

          <!-- Emerald Radar Scanner -->
          <div class="tka-radar-wrap">
            <div class="tka-radar-dish">
              <div class="tka-radar-ring" style="inset:18px;"></div>
              <div class="tka-radar-ring" style="inset:42px;"></div>
              <div class="tka-radar-ring" style="inset:66px;"></div>
              <div style="position:absolute;inset-inline:0;top:50%;height:1px;background:rgba(34,245,158,0.16);"></div>
              <div style="position:absolute;inset-block:0;left:50%;width:1px;background:rgba(34,245,158,0.16);"></div>
              <div class="tka-radar-sweep"></div>
              <span class="tka-radar-blip" style="top:38px;left:44px;background:#facc15;box-shadow:0 0 12px #facc15;"></span>
              <span class="tka-radar-blip" style="bottom:36px;left:58px;background:#22f59e;box-shadow:0 0 10px #22f59e;animation-delay:0.65s;"></span>
              <span class="tka-radar-blip" style="top:74px;right:38px;background:#fde047;box-shadow:0 0 10px #fde047;animation-delay:1.25s;"></span>
              <div style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;">
                <span style="width:10px;height:10px;border-radius:50%;background:#22f59e;box-shadow:0 0 14px #22f59e;"></span>
              </div>
            </div>
          </div>

          <div style="font-size:15px;font-weight:900;letter-spacing:0.14em;color:#fff;">SEARCHING FOR A RIVAL</div>
          <p style="font-size:12px;color:#94a3b8;margin:6px 0 18px;">
            ${esc(ch.title || "Focus Battle")} · ${fmtMinutesLabel(ch.goalMinutes || 60)} · <strong style="color:#facc15;">${stakeValue * 2} PTS prize</strong>
          </p>

          ${
            ch.createdBy === uid
              ? `<button type="button" class="tka-btn tka-btn-outline-coral" style="width:100%;" onclick="taskoraLeaveChallenge('${esc(code)}')">
                  CANCEL CHALLENGE
                </button>`
              : `<button type="button" class="tka-btn tka-btn-emerald" style="width:100%;" onclick="taskoraAcceptBet('${esc(code)}')">
                  ACCEPT BATTLE &amp; PAY STAKE (${stakeValue} PTS)
                </button>`
          }
        </div>
      `;
    }

    // Fighters Ready — Confirming stakes before auto-entering Focus Timer
    if (ch.status === "ready") {
      return `
        <div class="tka-card" style="max-width:460px;margin:0 auto;text-align:center;">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:14px;">
            <button type="button" class="tka-back-btn" onclick="taskoraBackToChallengeList()">
              <i class="fa-solid fa-chevron-left"></i> LOBBY
            </button>
            <span style="font-size:10px;font-weight:900;letter-spacing:0.16em;color:#6ee7b7;background:rgba(34,245,158,0.14);border:1px solid rgba(34,245,158,0.3);padding:4px 10px;border-radius:999px;">FIGHTERS READY</span>
          </div>

          <div style="font-size:20px;font-weight:900;color:#fff;">${esc(ch.title || "Focus Battle")}</div>
          <div style="font-size:11px;color:#94a3b8;margin-top:4px;">Match ${esc(code)} · Goal ${fmt(goalMs)} · Prize ${stakeValue * 2} PTS</div>

          <div style="display:flex;align-items:center;justify-content:center;gap:22px;margin:22px 0;">
            <div style="display:flex;flex-direction:column;align-items:center;gap:6px;">
              ${avatarHTML(me?.name || "You", "", "lg")}
              <span style="font-size:12px;font-weight:800;color:#34d399;">${esc(me?.name || "You")}</span>
            </div>
            <span style="font-size:18px;font-weight:900;font-style:italic;color:#64748b;">VS</span>
            <div style="display:flex;flex-direction:column;align-items:center;gap:6px;">
              ${avatarHTML(opp?.name || "Rival", "rival", "lg")}
              <span style="font-size:12px;font-weight:800;color:#fb7185;">${esc(opp?.name || "Rival")}</span>
            </div>
          </div>

          <div class="tka-subcard" style="padding:16px;margin-bottom:14px;">
            <div style="font-size:13px;font-weight:900;color:#fde047;">BOTH FIGHTERS ARE IN!</div>
            <p style="font-size:11px;color:#94a3b8;margin:6px 0 0;line-height:1.45;">
              ${
                members.length === 2 && members.every((m) => m.stakePaid)
                  ? "Stakes locked. Launching your Focus Timer automatically…"
                  : "Confirming both players’ stakes in Firebase…"
              }
            </p>
          </div>

          ${
            me
              ? `<button type="button" class="tka-btn tka-btn-outline-coral" style="width:100%;" onclick="taskoraLeaveChallenge('${esc(code)}')">
                  LEAVE CHALLENGE
                </button>`
              : ""
          }
        </div>
      `;
    }

    // Completed / Failed / Cancelled Full-Screen Summary
    const isWin = ch.status === "completed" && ch.winnerUid === uid;
    const isFailed = ch.status === "failed";
    const isCancelled = ch.status === "cancelled";
    const claimed = !!me?.payoutApplied;
    const amount = stakeValue * 2;

    return `
      <div class="tka-card" style="max-width:440px;margin:0 auto;text-align:center;">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;">
          <button type="button" class="tka-back-btn" onclick="taskoraBackToChallengeList()">
            <i class="fa-solid fa-chevron-left"></i> LOBBY
          </button>
          <span style="font-size:10px;font-family:ui-monospace,monospace;color:#64748b;">${esc(code)}</span>
        </div>

        <div class="tka-eyebrow">${esc(ch.title || "FOCUS BATTLE")}</div>
        <div style="font-size:28px;font-weight:900;margin-top:6px;color:${isWin ? "#22f59e" : isCancelled || isFailed ? "#fbbf24" : "#ff6b6b"};">
          ${isWin ? "VICTORY!" : isCancelled ? "CANCELLED" : isFailed ? "TIME EXPIRED" : "DEFEAT"}
        </div>

        <div style="margin:18px 0;">
          ${isWin ? trophySVG(92) : isCancelled || isFailed ? hourglassSVG(84) : crossedSwordsSVG(92)}
        </div>

        ${
          !isCancelled && !isFailed
            ? `<div class="tka-tabular" style="font-size:32px;font-weight:900;color:${isWin ? "#22f59e" : "#ff6b6b"};">
                ${isWin ? "+" + amount + " PTS" : "−" + stakeValue + " PTS"}
              </div>`
            : ""
        }

        <p style="font-size:12px;color:#94a3b8;margin:8px 0 18px;line-height:1.5;">
          ${
            isCancelled
              ? "A player left before the battle started. Paid stakes are refunded."
              : isFailed
              ? "The deadline passed before either fighter reached the goal."
              : isWin
              ? claimed
                ? "Reward already added to your Taskora balance."
                : "You completed the Focus Battle first! Claim your reward below."
              : "Winner: " + esc(ch.winnerName || "Rival")
          }
        </p>

        <div style="display:flex;flex-direction:column;gap:10px;">
          ${
            isWin && !claimed
              ? `<button type="button" class="tka-btn tka-btn-emerald" style="width:100%;" onclick="taskoraClaimPrize()">
                  CLAIM ${amount} POINTS
                </button>`
              : ""
          }
          <button type="button" class="tka-btn tka-btn-ghost" style="width:100%;" onclick="taskoraDeleteEnded('${esc(code)}')">
            REMOVE FROM LOBBY
          </button>
        </div>
      </div>
    `;
  }

  /* ==========================================================================
     MASTER RENDER PIPELINE
     ========================================================================== */

  function render() {
    ensureArenaOverlays();

    // Hide legacy first Focus Battle card (.ch-hero) & old entry panel so our unified Lobby takes over
    document.querySelectorAll(".ch-hero").forEach((el) => el.classList.add("tka-legacy-hidden"));
    const legacyEntry = $("challengeEntryPanel");
    if (legacyEntry) legacyEntry.classList.add("tka-legacy-hidden");

    const box = $("challengeLiveContent");
    if (!box) return;
    box.classList.remove("hidden");

    // Gate: If user hasn't registered a fighter name yet, render the inline Registration Card
    if (uid && !playerProfile?.name) {
      box.innerHTML = `<div class="tka-root">${renderRegistrationView()}</div>`;
      $("tkaMatchOverlay")?.classList.remove("active");
      syncBodyScrollLock();
      return;
    }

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
    const activeCh = activeCode ? allChallenges[activeCode] : null;
    const shouldDirectTimer = !!(
      uid &&
      playerProfile?.name &&
      activeCh &&
      activeCh.status === "active" &&
      activeCh.members?.[uid] &&
      !activeCh.winnerUid
    );
    const isMatchFullscreen = !!(uid && playerProfile?.name && activeCh && !shouldDirectTimer);

    // Waiting Radar / Fighters Ready / Ended Summary render in Full-Screen Overlay
    if (matchOverlay && matchInner) {
      if (isMatchFullscreen) {
        matchInner.innerHTML = `
          <div class="tka-status-bar ${statusBannerMsg ? "" : "tka-hidden"}">
            <span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;">${esc(statusBannerMsg)}</span>
            <button type="button" class="tka-status-close" onclick="taskoraClearStatus()"><i class="fa-solid fa-xmark"></i></button>
          </div>
          ${renderMatchView(activeCh)}
        `;
        matchOverlay.classList.add("active");
      } else {
        matchOverlay.classList.remove("active");
        matchInner.innerHTML = "";
      }
    }

    // Main Card View (Lobby, Create, Find, Join)
    let viewHtml = "";
    if (currentView === "create") viewHtml = renderCreateView();
    else if (currentView === "find") viewHtml = renderFindView();
    else if (currentView === "join") viewHtml = renderJoinView();
    else viewHtml = renderLobbyView(mine, history);

    box.innerHTML = `
      <div class="tka-root">
        <div class="tka-status-bar ${statusBannerMsg && !isMatchFullscreen ? "" : "tka-hidden"}">
          <span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;">${esc(statusBannerMsg)}</span>
          <button type="button" class="tka-status-close" onclick="taskoraClearStatus()"><i class="fa-solid fa-xmark"></i></button>
        </div>
        ${viewHtml}
      </div>
    `;

    renderPublicChallenges();

    // Direct entry into Focus Timer when active (no intermediate screen!)
    if (shouldDirectTimer) {
      window.taskoraOpenBattleTimer();
    } else {
      updateBattleTimerUI();
      const appNow = state();
      if (activeCode && appNow?.focusTimer?.taskId === "__taskora_battle__" + activeCode) {
        $("battleTimerScreen")?.classList.add("active");
      }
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

  function renderPublicChallenges() {
    const list = $("chPublicList");
    if (!list) return;
    const rows = Object.entries(publicChallenges)
      .filter(([, ch]) => ch && ch.status === "open" && ch.createdBy !== uid)
      .sort((a, b) => (b[1].createdAt || 0) - (a[1].createdAt || 0));
    list.innerHTML = rows.length
      ? rows
          .map(
            ([code, ch]) => `
        <div class="tka-subcard" style="padding:12px;margin-bottom:8px;">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <div>
              <div style="font-size:13px;font-weight:800;color:#fff;">${esc(ch.title || "Focus Battle")}</div>
              <div style="font-size:11px;color:#94a3b8;">Hosted by ${esc(ch.creatorName || "Taskora Player")}</div>
            </div>
            <span style="font-size:10px;font-weight:900;color:#6ee7b7;">OPEN</span>
          </div>
          <button type="button" class="tka-btn tka-btn-emerald" style="width:100%;margin-top:10px;min-height:36px;" onclick="taskoraJoinPublicChallenge('${esc(code)}')">
            JOIN BATTLE
          </button>
        </div>`
          )
          .join("")
      : '<div style="text-align:center;font-size:12px;color:#94a3b8;padding:12px;">No open challenges right now.</div>';
  }

  /* ==========================================================================
     UI NAVIGATION & FORM HANDLERS
     ========================================================================== */

  window.taskoraSetArenaView = (view) => {
    currentView = view || "lobby";
    if (view !== "match") activeCode = "";
    if (view === "find") window.taskoraRefreshPublicChallenges?.();
    render();
  };

  window.taskoraSetFindLayout = (layout) => {
    findLayout = layout === "list" ? "list" : "grid";
    render();
  };

  window.taskoraToggleDiagnostics = () => {
    diagOpen = !diagOpen;
    render();
  };

  window.taskoraToggleHistoryRow = (code) => {
    expandedHistoryCode = expandedHistoryCode === code ? null : code;
    render();
  };

  window.taskoraClearStatus = () => {
    setStatusMessage("");
  };

  window.taskoraSetCreateUnit = (unitField, unit) => {
    const clean = unit === "hr" ? "hr" : "min";
    if (unitField === "goalUnit") {
      createForm.goalUnit = clean;
      if (clean === "hr" && createForm.goalValue > 24) createForm.goalValue = 1;
    } else if (unitField === "deadlineUnit") {
      createForm.deadlineUnit = clean;
      if (clean === "hr" && createForm.deadlineValue > 168) createForm.deadlineValue = 2;
    }
    render();
  };

  window.taskoraQuickSetGoal = (val, unit) => {
    createForm.goalValue = Math.max(1, Number(val) || 1);
    createForm.goalUnit = unit === "hr" ? "hr" : "min";
    render();
  };

  window.taskoraQuickSetDeadline = (val, unit) => {
    createForm.deadlineValue = Math.max(1, Number(val) || 1);
    createForm.deadlineUnit = unit === "hr" ? "hr" : "min";
    render();
  };

  window.taskoraUpdateCreateField = (field, value, shouldRender = true) => {
    if (field === "title") {
      createForm.title = String(value || "").slice(0, 40);
      return;
    }
    const parsed = Math.round(Number(value));
    if (field === "goalValue") {
      if (!Number.isFinite(parsed) || parsed < 1) return;
      const maxVal = createForm.goalUnit === "hr" ? 24 : 360;
      createForm.goalValue = Math.max(1, Math.min(maxVal, parsed));
      if (!shouldRender) {
        if ($("tkaGoalBadge")) $("tkaGoalBadge").textContent = fmtMinutesLabel(getCreateGoalMinutes());
        document.querySelectorAll("[data-goal-quick]").forEach((btn) => {
          btn.classList.toggle("active", btn.dataset.goalQuick === `${createForm.goalValue}-${createForm.goalUnit}`);
        });
        return;
      }
    } else if (field === "stake") {
      if (!Number.isFinite(parsed) || parsed < 1) return;
      createForm.stake = Math.max(1, parsed);
      if (!shouldRender) {
        if ($("tkaPrizeBadge")) $("tkaPrizeBadge").textContent = createForm.stake * 2 + " pts";
        document.querySelectorAll("[data-stake-preset]").forEach((btn) => {
          btn.classList.toggle("active", Number(btn.dataset.stakePreset) === createForm.stake);
        });
        return;
      }
    } else if (field === "deadlineValue") {
      if (!Number.isFinite(parsed) || parsed < 1) return;
      const maxVal = createForm.deadlineUnit === "hr" ? 168 : 1440;
      createForm.deadlineValue = Math.max(1, Math.min(maxVal, parsed));
      if (!shouldRender) {
        if ($("tkaDeadlineBadge")) $("tkaDeadlineBadge").textContent = fmtMinutesLabel(getCreateDeadlineMinutes());
        document.querySelectorAll("[data-deadline-quick]").forEach((btn) => {
          btn.classList.toggle(
            "active",
            btn.dataset.deadlineQuick === `${createForm.deadlineValue}-${createForm.deadlineUnit}`
          );
        });
        return;
      }
    }
    render();
  };

  window.taskoraHandleJoinCodeInput = (val) => {
    const clean = String(val || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
    joinInputCode = clean;
    const inp = $("challengeJoinCode");
    if (inp && inp.value !== clean) inp.value = clean;
    if (clean.length === 6) {
      window.taskoraLookupJoinCode(clean);
    } else {
      joinPreview = null;
      joinLookupError = "";
    }
  };

  window.taskoraOpenJoinCode = (code) => {
    const clean = String(code || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
    joinInputCode = clean;
    currentView = "join";
    if (clean.length === 6) {
      window.taskoraLookupJoinCode(clean);
    } else {
      joinPreview = null;
      joinLookupError = clean ? "Invite code must be 6 characters." : "";
      render();
    }
  };

  window.taskoraLookupJoinCode = async (rawCode) => {
    const code = String(rawCode || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
    joinInputCode = code;
    joinLookupError = "";
    if (code.length !== 6) {
      joinPreview = null;
      joinLookupError = "Enter a valid 6-character invite code.";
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
        deadlineMinutes: Number(pub.deadlineMinutes || 0) || undefined,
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
          deadlineMinutes: Number(ch.deadlineMinutes || 0) || undefined,
        };
      }
    } catch (e) {
      joinPreview = null;
      joinLookupError = "Could not inspect challenge: " + permHint(e);
    } finally {
      joinLookupPending = false;
      render();
    }
  };

  /* ==========================================================================
     POMODORO BATTLE ENGINE & LIVE TIMER UI
     ========================================================================== */

  function ensureBattlePomodoro(ch, me) {
    if (typeof window.taskoraEnsureBattlePomodoro !== "function") return null;
    const task = window.taskoraEnsureBattlePomodoro(ch, me);
    if (task && task.focus) {
      const effWork = getEffectiveWorkMinutes(ch, task);
      const goalMin = Math.max(1, Number(ch?.goalMinutes ?? ch?.goal ?? effWork));
      task.focus.totalMin = goalMin;
      if (goalMin < Number(task.focus.workMin || 25)) {
        task.focus.workMin = goalMin;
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
    if (!task) return;
    ensureArenaOverlays();
    const screen = $("battleTimerScreen");
    if (screen) {
      screen.dataset.challengeCode = code;
      screen.classList.add("active");
    }
    $("tkaMatchOverlay")?.classList.remove("active");
    updateBattleTimerUI();
    syncBodyScrollLock();
  };

  window.taskoraLeaveBattleFromTimer = () => {
    const screen = $("battleTimerScreen");
    const code = screen?.dataset?.challengeCode || activeCode;
    window.taskoraLeaveChallenge(code);
  };

  window.taskoraCloseBattleTimer = () => {
    $("battleTimerScreen")?.classList.remove("active");
    autoOpenTimerCode = "";
    activeCode = "";
    currentView = "lobby";
    render();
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
      const effWork = getEffectiveWorkMinutes(ch, task);
      const min = Math.min(effWork, Math.max(1, Number(task.focus.totalMin || effWork) - Number(task.focus.doneMin || 0)));
      task.focus.workMin = effWork;
      appState.focusTimer = {
        taskId: task.id,
        phase: "work",
        phaseMin: min,
        endsAt: null,
        pausedLeft: min * 60000,
      };
    }
    if (typeof window.taskoraBattlePomodoroLocalToggle !== "function") {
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
      if (typeof window.taskoraBattlePomodoroAccrue === "function") {
        window.taskoraBattlePomodoroAccrue(task, ft);
      } else if (typeof window.accrueFocus === "function") {
        window.accrueFocus(task, ft, false);
      }
      if (typeof window.flushFocusLog === "function") window.flushFocusLog(task, ft, false);
    }
    const effWork = getEffectiveWorkMinutes(ch, task);
    const workMins =
      typeof window.pomoPhaseMinutes === "function"
        ? Math.min(effWork, Number(window.pomoPhaseMinutes(task, "work")) || effWork)
        : effWork;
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
      const long = ((task.focus.sessions || 0) + 1) % (task.focus.every || 4) === 0;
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
      const effWork = getEffectiveWorkMinutes(ch, task);
      const mins =
        typeof window.pomoPhaseMinutes === "function"
          ? Math.min(effWork, Number(window.pomoPhaseMinutes(task, "work")) || effWork)
          : effWork;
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
    const effWorkMin = getEffectiveWorkMinutes(ch, task);
    const phase = ft?.phase || "work";
    const running = !!ft?.endsAt;

    // Show exact created focus time when battle goal < 25m
    const rawPhaseMin =
      phase === "work"
        ? Math.min(effWorkMin, Number(ft?.phaseMin) || effWorkMin)
        : Number(ft?.phaseMin) || Number(phase === "long" ? task?.focus?.longMin : task?.focus?.shortMin) || 5;
    const phaseDuration = Math.max(1, rawPhaseMin * 60000);
    const phaseLeft = Number.isFinite(Number(snap.phaseLeft))
      ? Math.max(0, Math.min(phase === "work" ? phaseDuration : Number(snap.phaseLeft), Number(snap.phaseLeft)))
      : phaseDuration;

    const ringProgress = $("battleTimerRingProgress");
    const put = (id, v) => {
      if ($(id)) $(id).textContent = v;
    };

    if (ringProgress) {
      const circumference = 2 * Math.PI * 45;
      const remaining = Math.max(0, Math.min(1, phaseLeft / phaseDuration));
      ringProgress.style.strokeDasharray = String(circumference);
      ringProgress.style.strokeDashoffset = String(circumference * (1 - remaining));
      ringProgress.setAttribute("stroke", phase === "work" ? "url(#tkaRingWork)" : "url(#tkaRingBreak)");
      ringProgress.classList.toggle("break", phase !== "work");
      ringProgress.setAttribute("aria-label", Math.round((1 - remaining) * 100) + " percent complete");
    }

    put("battleTimerTitle", ch.title || "Focus Battle");
    put("battleMyName", me?.name || "You");
    put("battleMyAvatar", (me?.name || "YOU").slice(0, 2).toUpperCase());
    put("battleMyElapsedSub", fmt(mine));
    put("battleOppName", opp?.name || "Waiting for rival");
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
    put("battlePomodoroSession", "Session " + ((task?.focus?.sessions || 0) + 1) + " · " + effWorkMin + "m work");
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
      btn.className = "tka-btn " + (running ? "tka-btn-ghost" : "tka-btn-emerald");
      if (running) {
        btn.style.borderColor = "rgba(34,245,158,0.5)";
        btn.style.color = "#6ee7b7";
      } else {
        btn.style.borderColor = "";
        btn.style.color = "";
      }
      btn.innerHTML = `<i class="fa-solid ${running ? "fa-pause" : "fa-play"}"></i><small style="font-size:11px;">${
        running
          ? "PAUSE"
          : phase === "short"
          ? "START BREAK"
          : phase === "long"
          ? "START BREAK"
          : "START FOCUS"
      }</small>`;
      btn.disabled = ch.status !== "active" || !task;
    }

    const restart = $("battleRestartBtn");
    const skip = $("battleSkipBtn");
    if (restart) restart.disabled = ch.status !== "active" || !ft;
    if (skip) {
      skip.disabled = ch.status !== "active" || !ft;
      const work = phase === "work";
      skip.innerHTML = `<i class="fa-solid fa-forward-step"></i><small style="font-size:11px;">${
        work ? "BREAK" : "SKIP"
      }</small>`;
    }
  }

  /* ==========================================================================
     RESULT MODAL, PRIZE CLAIM & CONFIRMATIONS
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
    const isFailed = ch.status === "failed";
    const claimed = !!me?.payoutApplied;
    const amount = Number(ch.stake || 0) * 2;
    const put = (id, v) => {
      if ($(id)) $(id).textContent = v;
    };

    put("battleResultEyebrow", isFailed ? "BATTLE OVER" : "BATTLE END");
    put("battleResultTitle", isFailed ? "TIME EXPIRED" : winner ? "VICTORY!" : "DEFEAT");
    if ($("battleResultTitle")) {
      $("battleResultTitle").style.color = isFailed ? "#fbbf24" : winner ? "#22f59e" : "#ff6b6b";
    }
    put(
      "battleResultText",
      isFailed
        ? "The deadline passed before either fighter completed the goal."
        : winner
        ? ch.resultReason === "forfeit"
          ? "Your opponent left the battle. You win by forfeit!"
          : "You reached the focus goal first!"
        : ch.resultReason === "forfeit"
        ? "You left the battle. Your opponent wins by forfeit."
        : (ch.winnerName || "Your rival") + " completed the focus goal first."
    );
    put("battlePrizeAmount", isFailed ? "0 PTS" : winner ? "+" + amount + " PTS" : "−" + Number(ch.stake || 0) + " PTS");
    if ($("battlePrizeAmount")) {
      $("battlePrizeAmount").style.color = isFailed ? "#fbbf24" : winner ? "#22f59e" : "#ff6b6b";
    }
    put(
      "battlePrizeStatus",
      isFailed
        ? "No points awarded."
        : winner
        ? claimed
          ? "Reward already added to your Taskora balance."
          : "Tap below to claim your prize pool."
        : "Your stake was deducted when the battle started."
    );
    if ($("battleResultIcon")) {
      $("battleResultIcon").innerHTML = isFailed ? hourglassSVG(88) : winner ? trophySVG(96) : crossedSwordsSVG(96);
    }
    if ($("battleClaimButton")) {
      $("battleClaimButton").classList.toggle("tka-hidden", !winner || claimed);
      $("battleClaimButton").disabled = false;
      $("battleClaimButton").textContent = "CLAIM " + amount + " POINTS";
    }
    $("battleResultModal")?.classList.add("active");
    syncBodyScrollLock();
  };

  window.taskoraCloseResult = () => {
    $("battleResultModal")?.classList.remove("active");
    resultShownCode = activeCode;
    activeCode = "";
    currentView = "lobby";
    render();
    syncBodyScrollLock();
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
        const reward = Number(ch.stake || 0) * 2;
        changePoints(reward);
        notifyToast("Victory! " + reward + " points added.", "success");
      } else if (!me.payoutApplied) {
        throw Error("Reward could not be confirmed. Try again.");
      }
      $("battleResultModal")?.classList.remove("active");
      syncBodyScrollLock();
      render();
    } catch (e) {
      showError("Prize claim failed: " + e.message);
      if (btn) {
        btn.disabled = false;
        btn.textContent = "TRY CLAIM AGAIN";
      }
    }
  };

  window.taskoraConfirmCancel = (title, desc, confirmLabel) =>
    new Promise((resolve) => {
      ensureArenaOverlays();
      const modal = $("battleCancelModal");
      const yes = $("battleCancelYes");
      const no = $("battleCancelNo");
      if (!modal || !yes || !no) return resolve(true);
      if ($("tkaCancelModalTitle")) {
        $("tkaCancelModalTitle").textContent = title || "Cancel Challenge?";
      }
      if ($("tkaCancelModalDesc")) {
        $("tkaCancelModalDesc").textContent =
          desc ||
          "If the battle is active, leaving counts as a forfeit and your rival wins the prize pool.";
      }
      yes.textContent = confirmLabel || "CONFIRM";
      modal.classList.remove("hidden");
      modal.classList.add("active");
      syncBodyScrollLock();

      const onKey = (ev) => {
        if (ev.key === "Escape") cleanup(false);
      };
      const onBackdrop = (ev) => {
        if (ev.target === modal) cleanup(false);
      };
      const cleanup = (value) => {
        modal.classList.remove("active");
        yes.onclick = null;
        no.onclick = null;
        modal.removeEventListener("click", onBackdrop);
        document.removeEventListener("keydown", onKey);
        syncBodyScrollLock();
        resolve(value);
      };
      yes.onclick = () => cleanup(true);
      no.onclick = () => cleanup(false);
      modal.addEventListener("click", onBackdrop);
      document.addEventListener("keydown", onKey);
    });

  /* ==========================================================================
     CHALLENGE ACTIONS (Create, Join, Leave, Archive, Share, Diagnostics)
     ========================================================================== */

  window.taskoraBackToChallengeList = () => {
    activeCode = "";
    autoOpenTimerCode = "";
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
    if (allChallenges[code]?.status === "active") {
      autoOpenTimerCode = code;
    }
    render();
  };

  window.taskoraDeleteEnded = async (code) => {
    const ch = allChallenges[code];
    if (!ch || !["completed", "failed", "cancelled"].includes(ch.status)) {
      notifyToast("Only ended challenges can be removed.", "info");
      return;
    }
    try {
      await update(ref(db, "challenges/" + code), { archived: true, archivedAt: Date.now() });
      activeCode = "";
      currentView = "lobby";
      render();
    } catch (e) {
      showError("Could not archive challenge: " + permHint(e));
    }
  };

  window.taskoraCancelChallenge = async (code) => {
    const ch = allChallenges[code];
    if (!ch || ch.createdBy !== uid || ch.status !== "open") {
      notifyToast("Only your waiting challenge can be cancelled.", "info");
      return;
    }
    if (!(await window.taskoraConfirmCancel())) return;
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
      } catch (_) {}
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
    const preCh = allChallenges[code];
    const isWaitingOpen = preCh && preCh.status === "open" && preCh.createdBy === uid;
    const isActiveBattle = preCh && preCh.status === "active";
    const confirmed = await window.taskoraConfirmCancel(
      isWaitingOpen
        ? "Cancel Challenge?"
        : isActiveBattle
        ? "Forfeit Active Battle?"
        : "Leave Challenge?",
      isWaitingOpen
        ? "Your open challenge will be removed from the public arena immediately."
        : isActiveBattle
        ? "Leaving an active battle counts as a forfeit. Your opponent will win the prize pool."
        : "Leaving before the battle starts will cancel the match and refund paid stakes.",
      isWaitingOpen ? "YES, CANCEL" : isActiveBattle ? "FORFEIT" : "LEAVE"
    );
    if (!confirmed) return;

    const ch = allChallenges[code];
    const me = ch?.members?.[uid];
    if (!ch || (!me && ch.createdBy !== uid)) {
      showError("Challenge details are unavailable. Reload Taskora and try again.");
      return;
    }
    if (!["open", "ready", "active"].includes(ch.status)) {
      notifyToast("This challenge has already ended.", "info");
      return;
    }
    try {
      if (ch.status === "open" && ch.createdBy === uid) {
        try {
          await remove(ref(db, "challenges/" + code));
        } catch (remErr) {
          if (/permission[_ ]denied/i.test(String(remErr?.message || remErr))) {
            await update(ref(db, "challenges/" + code), {
              status: "cancelled",
              cancelledBy: uid,
              cancelReason: "creator_cancelled",
              endedAt: Date.now(),
              archived: true,
            });
          } else {
            throw remErr;
          }
        }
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
        autoOpenTimerCode = "";
        currentView = "lobby";
        $("battleTimerScreen")?.classList.remove("active");
        $("tkaMatchOverlay")?.classList.remove("active");
        syncBodyScrollLock();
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
      autoOpenTimerCode = "";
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
    const rawGoal = Math.round(Number($("tkaCreateGoalInput")?.value || createForm.goalValue));
    const rawStake = Math.round(Number($("tkaCreateStakeInput")?.value || createForm.stake));
    const rawDeadline = Math.round(Number($("tkaCreateDeadlineInput")?.value || createForm.deadlineValue));

    if (
      !Number.isInteger(rawGoal) ||
      rawGoal < 1 ||
      !Number.isInteger(rawStake) ||
      rawStake < 1 ||
      !Number.isInteger(rawDeadline) ||
      rawDeadline < 1
    ) {
      throw Error("Enter valid goal, points, and deadline values.");
    }

    createForm.title = title;
    createForm.goalValue = rawGoal;
    createForm.stake = rawStake;
    createForm.deadlineValue = rawDeadline;

    const goal = getCreateGoalMinutes();
    const stake = rawStake;
    const deadlineMinutes = getCreateDeadlineMinutes();
    const exactDeadlineHours = Number((deadlineMinutes / 60).toFixed(4));

    if (points() < stake) {
      throw Error("You do not have enough Taskora points.");
    }

    const code = Array.from(
      crypto.getRandomValues(new Uint8Array(6)),
      (b) => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[b % 32]
    ).join("");
    const myName = getMyDisplayName();
    const basePayload = {
      code,
      title,
      createdBy: uid,
      createdAt: Date.now(),
      goalMinutes: goal,
      stake,
      deadlineHours: exactDeadlineHours,
      deadlineMinutes,
      status: "open",
      members: {
        [uid]: { uid, name: myName, elapsedMs: 0, runningSince: null, stakePaid: false },
      },
    };

    try {
      await set(ref(db, "challenges/" + code), basePayload);
    } catch (e) {
      if (/permission[_ ]denied/i.test(String(e?.message || e))) {
        delete basePayload.deadlineMinutes;
        basePayload.deadlineHours = Math.max(1, Math.ceil(deadlineMinutes / 60));
        try {
          await set(ref(db, "challenges/" + code), basePayload);
        } catch (e2) {
          throw Error("Could not create challenge: " + permHint(e2));
        }
      } else {
        throw Error("Could not create challenge: " + permHint(e));
      }
    }

    allChallenges[code] = basePayload;
    activeCode = code;
    autoOpenTimerCode = code;
    currentView = "match";
    await indexCode(code);

    const pubPayload = {
      code,
      title,
      createdBy: uid,
      creatorName: myName,
      createdAt: basePayload.createdAt,
      goalMinutes: goal,
      stake,
      deadlineHours: basePayload.deadlineHours,
      status: "open",
    };
    try {
      await set(ref(db, "publicChallenges/" + code), pubPayload);
    } catch (e) {
      if (/permission[_ ]denied/i.test(String(e?.message || e))) {
        pubPayload.deadlineHours = Math.max(1, Math.ceil(deadlineMinutes / 60));
        try {
          await set(ref(db, "publicChallenges/" + code), pubPayload);
        } catch (e2) {
          throw Error(
            "Challenge created, but it could not be published to Available Battles. Check Firebase rules for /publicChallenges: " +
              permHint(e2)
          );
        }
      } else {
        throw Error(
          "Challenge created, but it could not be published to Available Battles. Check Firebase rules for /publicChallenges: " +
            permHint(e)
        );
      }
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
    code = String(code || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
    if (code.length !== 6) throw Error("Enter the 6-character invite code.");

    const found = await watchCode(code);
    const ch = allChallenges[code];
    if (!found || !ch) {
      unwatchCode(code);
      throw Error("Challenge not found. Check the code, or ask your friend to confirm it was created.");
    }
    if (ch.members && ch.members[uid]) {
      await indexCode(code);
      activeCode = code;
      autoOpenTimerCode = code;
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
    autoOpenTimerCode = code;
    currentView = "match";
    render();
    if (typeof window.taskoraBrowserNotify === "function") {
      window.taskoraBrowserNotify(
        "Focus Battle joined!",
        `You joined "${ch.title || "Focus Battle"}". Starting automatically once stakes confirm.`,
        "taskora-challenge-joined-" + code
      );
    }
    return code;
  };

  window.taskoraJoinPublicChallenge = async (code) => {
    try {
      const c = String(code || "").toUpperCase();
      await window.taskoraJoinChallenge(c);
      setStatusMessage("You joined the battle. Confirming stakes and launching Focus Timer…");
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

  window.taskoraRefreshPublicChallenges = async () => {
    try {
      const snap = await get(ref(db, "publicChallenges"));
      publicChallenges = snap.val() || {};
      renderPublicChallenges();
      if (currentView === "find") render();
      notifyToast("Arena refreshed.", "success");
    } catch (e) {
      showError("Cannot load open challenges: " + permHint(e));
    }
  };

  window.copyChallengeCode = async () => {
    const code = activeCode;
    if (!code) return;
    await copyTextSafe(code, "Invite code " + code + " copied!");
  };

  window.taskoraFirebaseCheck = async () => {
    const out = $("chDiagOut");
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
    out.textContent = "Running checks...";
    put(!!uid, "Signed in to Firebase", uid ? "uid " + uid.slice(0, 8) + "..." : "no user yet - retry shortly");
    if (!uid) return;
    await step("Read your player profile", async () => {
      const s = await get(ref(db, "users/" + uid + "/playerProfile"));
      return { note: s.exists() ? "found: " + (s.val().name || "") : "not created yet" };
    });
    await step("Write private diagnostics", () => set(ref(db, "users/" + uid + "/diagnostics/lastCheck"), Date.now()));
    await step("Read challenge by code (ZZZZZZ)", async () => {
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
    await step("Read test challenge back", async () => {
      const s = await get(ref(db, "challenges/" + probe));
      if (!s.exists()) throw Error("not found after create");
      return { note: "status " + s.val().status };
    });
    await step("Delete test challenge", () => remove(ref(db, "challenges/" + probe)));
    await step(
      "List ALL challenges (should be denied by safe rules)",
      async () => {
        await get(ref(db, "challenges"));
        return { note: "allowed - your rules are too open" };
      },
      true
    );
    put(null, "Done", "Any FAIL above names the Firebase rule or path to fix.");
  };

  window.taskoraAcceptBet = async (code) => {
    try {
      await window.taskoraJoinChallenge(code);
      setStatusMessage("Accepted! Confirming stakes and starting Focus Timer…");
    } catch (e) {
      showError(e.message || String(e));
    }
  };

  window.taskoraShowPointsModal = (needed, reason) => {
    ensureArenaOverlays();
    const current = Number(state()?.profile?.totalPoints || 0);
    const need = Math.max(0, Number(needed) || 0);
    if ($("chPointsCurrent")) $("chPointsCurrent").textContent = current.toLocaleString();
    if ($("chPointsNeeded")) $("chPointsNeeded").textContent = need.toLocaleString();
    if ($("chPointsTitle")) $("chPointsTitle").textContent = "Not Enough Points";
    if ($("chPointsMessage")) {
      $("chPointsMessage").textContent =
        (reason || "You need more Taskora points to enter this battle.") +
        " You are short by " +
        Math.max(0, need - current).toLocaleString() +
        " points.";
    }
    const pm = $("chPointsModal");
    if (pm) {
      pm.classList.remove("hidden");
      pm.classList.add("flex", "active");
    }
  };

  window.taskoraClosePointsModal = () => {
    const pm = $("chPointsModal");
    if (pm) {
      pm.classList.add("hidden");
      pm.classList.remove("flex", "active");
    }
  };

  window.createTaskoraChallenge = async () => {
    const btn = $("tkaGenerateBattleBtn");
    try {
      const stake = Math.round(Number($("tkaCreateStakeInput")?.value || createForm.stake || 0));
      const current = Number(state()?.profile?.totalPoints || 0);
      if (current < stake) {
        window.taskoraShowPointsModal(stake, "You need enough points to create this challenge and pay your stake.");
        return;
      }
      if (btn) btn.disabled = true;
      const code = await window.taskoraCreateChallenge();
      setStatusMessage("Created! Invite code: " + code);
    } catch (e) {
      if (/not enough/i.test(e.message)) {
        window.taskoraShowPointsModal(
          Math.round(Number($("tkaCreateStakeInput")?.value || createForm.stake || 0)),
          "You need enough points to create this challenge."
        );
      } else {
        showError(e.message || String(e));
      }
    } finally {
      if (btn) btn.disabled = false;
    }
  };

  window.joinTaskoraChallenge = async (providedCode) => {
    try {
      const code = String(providedCode || $("challengeJoinCode")?.value || joinInputCode || "")
        .toUpperCase()
        .trim();
      const found = allChallenges[code] || publicChallenges[code] || (joinPreview?.code === code ? joinPreview : null);
      const required = Number(found?.stake || 0);
      const current = Number(state()?.profile?.totalPoints || 0);
      if (found && current < required) {
        window.taskoraShowPointsModal(
          required,
          "You need enough points to accept this challenge and pay the stake."
        );
        return;
      }
      const joined = await window.taskoraJoinChallenge(code);
      setStatusMessage("Joined challenge " + joined + "! Launching Focus Timer…");
    } catch (e) {
      if (/not enough/i.test(e.message)) {
        const code = String(providedCode || $("challengeJoinCode")?.value || "").toUpperCase().trim();
        window.taskoraShowPointsModal(
          Number(allChallenges[code]?.stake || publicChallenges[code]?.stake || joinPreview?.stake || 0),
          "You need enough points to accept this challenge."
        );
      } else {
        showError(e.message || String(e));
      }
    }
  };

  window.taskoraStartBetChallenge = async (code) => {
    const tx = await runTransaction(ref(db, "challenges/" + code), (cur) => {
      if (
        !cur ||
        cur.status !== "ready" ||
        !cur.members?.[uid] ||
        Object.keys(cur.members || {}).length !== 2 ||
        !Object.values(cur.members).every((m) => m.stakePaid === true)
      ) {
        return;
      }
      cur.status = "active";
      cur.startedAt = Date.now();
      cur.endsAt = cur.startedAt + getChallengeDeadlineMs(cur);
      return cur;
    });
    if (!tx.committed) {
      notifyToast("Challenge is not ready to start yet. Make sure both stakes are confirmed.", "info");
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

  /* ==========================================================================
     1-SECOND FIREBASE SYNC & GOAL COMPLETION TICKER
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
     HOST HOOKS (Open Challenges & Share)
     ========================================================================== */

  const oldOpen = window.openChallenges;
  window.openChallenges = () => {
    if (oldOpen) oldOpen();
    setTimeout(() => {
      render();
    }, 250);
  };

  window.shareTaskoraChallenge = async () => {
    const code = activeCode;
    if (!code) return;
    const msg = "Join my Taskora Focus Battle! Challenge code: " + code;
    try {
      if (navigator.share) {
        await navigator.share({ title: "Taskora Focus Battle", text: msg });
      } else {
        await copyTextSafe(msg, "Invite copied: " + code);
      }
    } catch (e) {
      if (e.name !== "AbortError") {
        await copyTextSafe(msg, "Invite copied: " + code);
      }
    }
  };

  /* ==========================================================================
     PLAYER REGISTRATION & PROFILE MANAGEMENT (Firebase-backed)
     ========================================================================== */

  async function loadPlayerProfile() {
    ensureArenaOverlays();
    const snap = await get(ref(db, "users/" + uid + "/playerProfile"));
    playerProfile = snap.exists() ? snap.val() : null;
    if (playerProfile && playerProfile.name) {
      const legacyInput = $("challengePlayerName");
      if (legacyInput) legacyInput.value = safe(playerProfile.name);
      if ($("chHeroPlayerName")) $("chHeroPlayerName").textContent = playerProfile.name;
      if ($("chHeroPlayerId")) $("chHeroPlayerId").textContent = playerProfile.playerId || "TAS-" + uid.toUpperCase();
      if ($("chHeroPlayerAvatar")) {
        $("chHeroPlayerAvatar").textContent = (playerProfile.name || "P").slice(0, 1).toUpperCase();
      }
      if (typeof window.chUpdateAvatar === "function") window.chUpdateAvatar();
    }
    render();
  }

  async function registerPlayer() {
    const rawVal = $("tkaRegNameInput")?.value ?? $("challengePlayerName")?.value ?? "";
    const name = safe(rawVal);
    if (!name || (name === "Player" && !String(rawVal).trim())) {
      if ($("chRegistrationMessage")) {
        $("chRegistrationMessage").textContent = "Please enter a player name first.";
      }
      return;
    }
    const btn = $("tkaRegSaveBtn") || $("chRegisterPlayerBtn");
    const msg = $("chRegistrationMessage");
    if (btn) btn.disabled = true;
    if (msg) msg.textContent = "Saving your player profile…";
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
      if ($("challengePlayerName")) $("challengePlayerName").value = profile.name;
      if ($("chHeroPlayerName")) $("chHeroPlayerName").textContent = profile.name;
      if ($("chHeroPlayerId")) $("chHeroPlayerId").textContent = profile.playerId;
      if ($("chHeroPlayerAvatar")) $("chHeroPlayerAvatar").textContent = profile.name.slice(0, 1).toUpperCase();
      if (typeof window.chUpdateAvatar === "function") window.chUpdateAvatar();
      notifyToast("Fighter profile saved!", "success");
      render();
    } catch (e) {
      if (msg) msg.textContent = "Could not save profile: " + e.message;
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  window.taskoraEditPlayerName = () => {
    if (!playerProfile || !uid) return;
    ensureArenaOverlays();
    const modal = $("taskoraNameEditModal");
    const input = $("taskoraNameEditInput");
    const error = $("taskoraNameEditError");
    if (!modal || !input) return;
    input.value = playerProfile.name || "";
    if (error) error.textContent = "";
    modal.classList.remove("hidden");
    modal.classList.add("flex", "active");
    setTimeout(() => {
      input.focus();
      input.select();
    }, 60);
  };

  window.taskoraCloseNameEdit = () => {
    const m = $("taskoraNameEditModal");
    if (m) {
      m.classList.add("hidden");
      m.classList.remove("flex", "active");
    }
  };

  window.taskoraSavePlayerName = async () => {
    if (!playerProfile || !uid) return;
    const input = $("taskoraNameEditInput");
    const error = $("taskoraNameEditError");
    const name = safe(input?.value || "").trim();
    if (!name || name === "Player") {
      if (error) error.textContent = "Please enter a valid player name.";
      return;
    }
    const btn = document.querySelector('#taskoraNameEditModal button[onclick="taskoraSavePlayerName()"]');
    if (btn) {
      btn.disabled = true;
      btn.textContent = "SAVING…";
    }
    try {
      const updated = { ...playerProfile, name, updatedAt: Date.now() };
      await set(ref(db, "users/" + uid + "/playerProfile"), updated);
      playerProfile = updated;
      if ($("challengePlayerName")) $("challengePlayerName").value = name;
      if ($("chHeroPlayerName")) $("chHeroPlayerName").textContent = name;
      if ($("chHeroPlayerAvatar")) $("chHeroPlayerAvatar").textContent = name.slice(0, 1).toUpperCase();
      window.taskoraCloseNameEdit();
      notifyToast("Fighter name updated to " + name, "success");
      render();
    } catch (e) {
      if (error) error.textContent = "Could not save: " + (e.message || e);
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = "SAVE NAME";
      }
    }
  };

  window.taskoraRegisterPlayer = registerPlayer;

  /* ==========================================================================
     AUTH BOOTSTRAP
     ========================================================================== */

  async function bootForUser(userUid) {
    if (!userUid || (uid === userUid && ticker)) return;
    uid = userUid;
    try {
      await loadPlayerProfile();
    } catch (e) {
      console.warn("Player profile load failed:", e);
      showError("Could not load player profile: " + e.message);
    }
    watchAll();
    if (ticker) clearInterval(ticker);
    ticker = setInterval(tick, 1000);
  }

  function connectFirebase(attempt = 0) {
    try {
      if (!getApps().length) {
        if (attempt < 40) {
          setTimeout(() => connectFirebase(attempt + 1), 150);
          return;
        }
        showError("Cannot connect to Firebase: default Firebase app is not initialized yet.");
        return;
      }
      app = getApp();
      auth = getAuth(app);
      db = getDatabase(app);

      if (typeof auth.onAuthStateChanged === "function") {
        auth.onAuthStateChanged(async (u) => {
          if (u) await bootForUser(u.uid);
        });
      } else {
        setTimeout(async () => {
          if (auth.currentUser?.uid) await bootForUser(auth.currentUser.uid);
        }, 1000);
      }
    } catch (e) {
      console.error("[Taskora challenge] Firebase init failed:", e);
      showError("Cannot connect to Firebase: " + permHint(e));
    }
  }

  connectFirebase();
})();