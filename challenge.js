/**
 * Taskora Focus Battles 3.1 — Arcade Esports UI Edition (challenge.js)
 * --------------------------------------------------------------------------
 * Complete, self-contained Focus Battles module for Taskora:
 * - Royal Indigo-Violet Atmospheric Arena with ambient rays & trophy emblems
 * - Strict Pomodoro Section Workflow:
 *     Focus (e.g., 25m) -> auto-ends & starts Break (e.g., 5m) ->
 *     Break auto-ends & STOPS timer -> user manually taps Play for next section
 *   * Protects against background/sleep overshoot with capped `workEndAt` & persisted `breakEndAt`
 *   * Supports custom battle goals (e.g., 30m = 25m Focus -> 5m Break -> Stop -> 5m Focus)
 * - Group-by-Group Task Selection (Available/Incomplete Tasks & Mini-Tasks ONLY):
 *     Filters out all completed main tasks & mini-tasks automatically
 *     Lets players browse Group -> Main Task -> Mini-Tasks and select across multiple groups
 * - Clean Settings Gear Icon in the Focus Timer header + Built-in Normal Pomodoro Settings Modal:
 *     Focus Duration, Short Break, Long Break, Long Break Every, Auto-Start Break (ON),
 *     Auto-Start Next Focus (OFF), Sound & Vibration toggles + Quick Presets (25/5, 50/10, 15/3)
 * - Automatically loads & syncs your Main Taskora Profile Picture
 * - Cyan vs. Crimson Circular Player Duel Frames with Lightning VS Crest
 * - Dashed Cyan Room Code Card with Neon Spinner & Break-Only Battle Chat
 * - Emerald-Glowing Focus Timer Ring, Live Duel Header & Golden Ribbon Result Modal
 * - 100% Compatible with Firebase RTDB, Pomodoro & Mini-Task Sync
 */

(function () {
  if (window.__taskoraChallengeModuleLoaded) return;
  window.__taskoraChallengeModuleLoaded = true;

  const origOpenChallenges = typeof window.openChallenges === "function" ? window.openChallenges : null;
  const origCloseChallenges = typeof window.closeChallenges === "function" ? window.closeChallenges : null;

  let app = null;
  let auth = null;
  let db = null;
  let fbDbMod = null;

  const ref = (...args) => fbDbMod.ref(...args);
  const get = (...args) => fbDbMod.get(...args);
  const set = (...args) => fbDbMod.set(...args);
  const update = (...args) => fbDbMod.update(...args);
  const onValue = (...args) => fbDbMod.onValue(...args);
  const runTransaction = (...args) => fbDbMod.runTransaction(...args);
  const remove = (...args) => fbDbMod.remove(...args);

  const POINTS_PER_FOCUS_MIN = 2;
  const POINTS_PER_MINI_TASK = 10;
  const FIRST_FINISH_BONUS_PTS = 15;
  const POMO_STORAGE_KEY = "taskora_battle_pomo_settings";

  const BATTLE_LAYOUTS = [
    {
      id: "royal_indigo",
      title: "Royal Indigo Arena",
      subtitle: "Classic Violet & Gold Stage",
      badge: "Classic",
    },
    {
      id: "cyber_neon",
      title: "Cyber Neon Grid",
      subtitle: "Electric Cyan & Magenta HUD",
      badge: "Neon",
    },
    {
      id: "crimson_colosseum",
      title: "Crimson Colosseum",
      subtitle: "Scarlet & Ember Duel Stage",
      badge: "Arena",
    },
    {
      id: "emerald_dojo",
      title: "Emerald Zen Dojo",
      subtitle: "Jade & Forest Focus Sanctuary",
      badge: "Zen",
    },
  ];

  function getBattleLayoutMeta(layoutId) {
    return BATTLE_LAYOUTS.find((l) => l.id === layoutId) || BATTLE_LAYOUTS[0];
  }

  let uid = null;
  let isBootstrapping = true;
  let bootStatusText = "Connecting to Arena…";
  let serverTimeOffsetMs = 0;
  let allChallenges = {};
  let publicChallenges = {};
  let myPrivateSelections = {};
  let battleChats = {};
  let lastChatCountByCode = {};
  let activeCode = "";
  let ticker = null;
  let resultShownCode = "";
  let playerProfile = null;
  let prevChallengeStates = {};
  window.taskoraFullHistory = false;

  // Navigation & UI state ('lobby' | 'create' | 'find' | 'join' | 'match' | 'history')
  let isChallengeOpen = false;
  let hostContainerWasVisible = false;
  let currentView = "lobby";
  let historyFilter = "all"; // 'all' | 'wins' | 'losses'
  let expandedHistoryCode = null;
  let diagOpen = false;
  let statusBannerMsg = "";
  let joinPreview = null;
  let joinLookupPending = false;
  let joinLookupError = "";
  let autoOpenTimerCode = "";
  let openCustomDropdown = null;
  let lastRenderSignature = "";
  let isEditingProfile = false;
  let createFormGoalTouched = false;
  let battleSoundEnabled = localStorage.getItem("taskora_battle_sfx") !== "off";
  let lastLeadState = null;

  // Draft state for the Pomodoro Settings Modal while open
  let pomoSettingsDraft = null;

  const createForm = {
    mode: "timer", // 'timer' | 'minitasks'
    title: "Focus Battle",
    layout: "royal_indigo",
    goalValue: 30,
    goalUnit: "min",
    stake: 100,
    deadlineValue: 6,
    deadlineUnit: "hr",
    activeGroupId: "",
    projectId: "",
    mainTaskId: "",
    selectedMiniTaskIds: [],
    selectedMiniTasks: [], // Array of { key, id, title, mainTaskId, mainTaskTitle, groupId, groupName, projectId, projectName }
  };

  const joinTaskForm = {
    layout: "royal_indigo",
    activeGroupId: "",
    projectId: "",
    mainTaskId: "",
    selectedMiniTaskIds: [],
    selectedMiniTasks: [],
  };

  let joinInputCode = "";

  const stakePending = new Set();
  const finalizePending = new Set();
  const myCodes = new Set();
  const listeners = {};
  const privateListeners = {};
  const chatListeners = {};

  try {
    JSON.parse(localStorage.getItem("taskora_challenge_codes") || "[]").forEach((c) => myCodes.add(c));
  } catch (_) {}

  /* ==========================================================================
     ARCADE ESPORTS CSS STYLESHEET & SVG EMBLEMS
     ========================================================================== */

  function injectArenaStyles() {
    if (document.getElementById("tkaArcadeStyles")) return;
    const style = document.createElement("style");
    style.id = "tkaArcadeStyles";
    style.textContent = `
      .tka-hidden { display: none !important; }
      .tka-legacy-hidden { display: none !important; }
      body.tka-no-scroll { overflow: hidden !important; touch-action: none; }
      .tka-mono { font-variant-numeric: tabular-nums; font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; }

      #tkaFullArena {
        position: fixed;
        inset: 0;
        z-index: 9990;
        display: none;
        flex-direction: column;
        background:
          radial-gradient(circle at 50% 12%, rgba(139, 92, 246, 0.34) 0%, rgba(49, 27, 114, 0.25) 38%, transparent 72%),
          linear-gradient(180deg, #1b1145 0%, #120b33 52%, #0c0724 100%);
        color: #ffffff;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif;
        overflow: hidden;
      }
      #tkaFullArena.active { display: flex; }

      .tka-topbar {
        flex-shrink: 0;
        padding: calc(env(safe-area-inset-top, 0px) + 12px) 16px 10px;
        background: rgba(16, 11, 44, 0.78);
        backdrop-filter: blur(14px);
        -webkit-backdrop-filter: blur(14px);
        border-bottom: 1px solid rgba(167, 139, 250, 0.16);
        z-index: 10;
      }
      .tka-topbar-inner {
        max-width: 480px;
        margin: 0 auto;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
      }
      .tka-topbar-left {
        display: flex;
        align-items: center;
        gap: 10px;
        min-width: 0;
      }
      .tka-topbar-right {
        display: flex;
        align-items: center;
        gap: 9px;
        flex-shrink: 0;
      }

      .tka-arena-body {
        flex: 1;
        overflow-y: auto;
        -webkit-overflow-scrolling: touch;
        padding: 14px 16px calc(env(safe-area-inset-bottom, 0px) + 86px);
      }
      .tka-root {
        max-width: 480px;
        margin: 0 auto;
        width: 100%;
        display: flex;
        flex-direction: column;
        gap: 12px;
      }

      .tka-bottom-dock {
        flex-shrink: 0;
        background: rgba(14, 9, 39, 0.94);
        backdrop-filter: blur(16px);
        -webkit-backdrop-filter: blur(16px);
        border-top: 1px solid rgba(167, 139, 250, 0.2);
        padding: 8px 16px calc(env(safe-area-inset-bottom, 0px) + 8px);
        z-index: 10;
      }
      .tka-bottom-dock-inner {
        max-width: 480px;
        margin: 0 auto;
        display: grid;
        grid-template-columns: repeat(3, 1fr);
        gap: 8px;
      }
      .tka-dock-item {
        background: transparent;
        border: none;
        border-radius: 14px;
        padding: 7px 6px;
        color: #94a3b8;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 4px;
        font-size: 11px;
        font-weight: 700;
        cursor: pointer;
        transition: all 0.18s ease;
      }
      .tka-dock-item i { font-size: 15px; }
      .tka-dock-item.active {
        color: #fbbf24;
        background: rgba(251, 191, 36, 0.12);
      }

      .tka-panel {
        background: linear-gradient(180deg, rgba(35, 25, 82, 0.86) 0%, rgba(22, 16, 56, 0.92) 100%);
        border: 1px solid rgba(167, 139, 250, 0.22);
        border-radius: 20px;
        box-shadow: 0 12px 30px rgba(6, 4, 20, 0.42);
      }
      .tka-subcard {
        background: rgba(13, 10, 38, 0.72);
        border: 1px solid rgba(167, 139, 250, 0.18);
        border-radius: 15px;
      }

      .tka-hero-stage {
        position: relative;
        overflow: hidden;
        padding: 24px 18px 20px;
        border-radius: 24px;
        background: linear-gradient(180deg, rgba(59, 36, 138, 0.75) 0%, rgba(24, 16, 62, 0.94) 100%);
        border: 1px solid rgba(251, 191, 36, 0.28);
        box-shadow: 0 16px 38px rgba(7, 4, 24, 0.55);
        text-align: center;
      }
      .tka-hero-rays {
        position: absolute;
        inset: -40%;
        background: repeating-conic-gradient(
          from 0deg,
          rgba(251, 191, 36, 0.06) 0deg 12deg,
          transparent 12deg 24deg
        );
        pointer-events: none;
        animation: tkaSpinSlow 42s linear infinite;
      }
      @keyframes tkaSpinSlow {
        from { transform: rotate(0deg); }
        to { transform: rotate(360deg); }
      }
      .tka-hero-title {
        position: relative;
        z-index: 1;
        font-size: 26px;
        font-weight: 900;
        letter-spacing: -0.02em;
        margin: 8px 0 4px;
        background: linear-gradient(180deg, #ffffff 10%, #fde68a 95%);
        -webkit-background-clip: text;
        -webkit-text-fill-color: transparent;
      }

      .tka-btn {
        min-height: 48px;
        padding: 11px 18px;
        border-radius: 999px;
        border: none;
        font-size: 14px;
        font-weight: 800;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 9px;
        cursor: pointer;
        transition: transform 0.14s ease, filter 0.14s ease, opacity 0.14s ease;
      }
      .tka-btn:active { transform: scale(0.97); }
      .tka-btn:disabled { opacity: 0.5; cursor: not-allowed; }

      .tka-btn-gold {
        background: linear-gradient(180deg, #fde047 0%, #f59e0b 100%);
        color: #1c1305;
        box-shadow: 0 6px 20px rgba(245, 158, 11, 0.36), inset 0 1px 0 rgba(255, 255, 255, 0.6);
      }
      .tka-btn-purple {
        background: linear-gradient(180deg, #7c3aed 0%, #5b21b6 100%);
        color: #ffffff;
        box-shadow: 0 6px 18px rgba(109, 40, 217, 0.38);
      }
      .tka-btn-purple-outline {
        background: rgba(34, 24, 82, 0.85);
        color: #ffffff;
        border: 1.5px solid rgba(167, 139, 250, 0.45);
      }
      .tka-btn-coral {
        background: linear-gradient(180deg, #fb7185 0%, #e11d48 100%);
        color: #ffffff;
      }
      .tka-btn-ghost {
        background: rgba(255, 255, 255, 0.08);
        color: #e2e8f0;
        border: 1px solid rgba(255, 255, 255, 0.14);
      }
      .tka-icon-btn {
        width: 36px;
        height: 36px;
        border-radius: 12px;
        background: rgba(255, 255, 255, 0.08);
        border: 1px solid rgba(255, 255, 255, 0.14);
        color: #ffffff;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        flex-shrink: 0;
        transition: transform 0.12s ease, background 0.15s ease;
      }
      .tka-icon-btn:active { transform: scale(0.94); }

      .tka-duel-ring {
        position: relative;
        border-radius: 50%;
        padding: 3px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
      }
      .tka-duel-ring.cyan {
        background: linear-gradient(135deg, #38bdf8, #0284c7);
        box-shadow: 0 0 18px rgba(56, 189, 248, 0.45);
      }
      .tka-duel-ring.crimson {
        background: linear-gradient(135deg, #fb7185, #e11d48);
        box-shadow: 0 0 18px rgba(244, 63, 94, 0.45);
      }
      .tka-duel-inner {
        width: 100%;
        height: 100%;
        border-radius: 50%;
        background: #17113b;
        color: #ffffff;
        font-weight: 900;
        display: flex;
        align-items: center;
        justify-content: center;
        overflow: hidden;
      }
      .tka-duel-inner img {
        width: 100%;
        height: 100%;
        object-fit: cover;
        display: block;
      }
      .tka-winner-crown {
        position: absolute;
        top: -16px;
        left: 50%;
        transform: translateX(-50%);
        z-index: 2;
        filter: drop-shadow(0 3px 6px rgba(0, 0, 0, 0.55));
      }
      .tka-vs-bolt {
        font-weight: 900;
        font-style: italic;
        background: linear-gradient(180deg, #fde047 0%, #f97316 100%);
        -webkit-background-clip: text;
        -webkit-text-fill-color: transparent;
        filter: drop-shadow(0 2px 8px rgba(249, 115, 22, 0.45));
        user-select: none;
      }

      .tka-active-match-card {
        width: 100%;
        padding: 14px 16px;
        border-radius: 20px;
        background: linear-gradient(135deg, rgba(44, 30, 102, 0.92), rgba(22, 16, 58, 0.96));
        border: 1px solid rgba(56, 189, 248, 0.35);
        box-shadow: 0 10px 26px rgba(6, 4, 20, 0.4);
        cursor: pointer;
        text-align: left;
      }

      .tka-mode-grid {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 10px;
        margin-bottom: 16px;
      }
      .tka-mode-card {
        padding: 16px 12px;
        border-radius: 20px;
        background: rgba(24, 17, 62, 0.85);
        border: 1.5px solid rgba(167, 139, 250, 0.22);
        text-align: center;
        cursor: pointer;
        transition: all 0.16s ease;
      }
      .tka-mode-card.active {
        background: linear-gradient(180deg, rgba(88, 52, 196, 0.55), rgba(32, 22, 82, 0.95));
        border-color: #fbbf24;
        box-shadow: 0 0 22px rgba(251, 191, 36, 0.22);
      }

      .tka-setting-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        padding: 11px 0;
        border-bottom: 1px solid rgba(255, 255, 255, 0.08);
      }
      .tka-setting-row:last-child {
        border-bottom: none;
      }
      .tka-stepper {
        display: inline-flex;
        align-items: center;
        background: rgba(13, 10, 38, 0.88);
        border: 1px solid rgba(167, 139, 250, 0.3);
        border-radius: 999px;
        padding: 3px 6px;
      }
      .tka-stepper-btn {
        width: 28px;
        height: 28px;
        border-radius: 50%;
        border: none;
        background: rgba(255, 255, 255, 0.1);
        color: #ffffff;
        font-size: 16px;
        font-weight: 800;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        justify-content: center;
      }
      .tka-stepper-btn:active { transform: scale(0.92); }
      .tka-pill-select {
        background: rgba(13, 10, 38, 0.88);
        border: 1px solid rgba(167, 139, 250, 0.3);
        color: #ffffff;
        font-size: 12.5px;
        font-weight: 800;
        cursor: pointer;
      }

      /* Toggle Switch for Pomodoro Settings */
      .tka-switch {
        position: relative;
        width: 44px;
        height: 24px;
        border-radius: 999px;
        border: 1px solid rgba(167, 139, 250, 0.35);
        background: rgba(13, 10, 38, 0.9);
        padding: 0;
        cursor: pointer;
        transition: background 0.18s ease, border-color 0.18s ease;
        flex-shrink: 0;
      }
      .tka-switch.on {
        background: linear-gradient(90deg, #10b981, #34d399);
        border-color: rgba(52, 211, 153, 0.7);
      }
      .tka-switch-knob {
        position: absolute;
        top: 2px;
        left: 2px;
        width: 18px;
        height: 18px;
        border-radius: 50%;
        background: #ffffff;
        box-shadow: 0 2px 6px rgba(0, 0, 0, 0.35);
        transition: transform 0.18s ease;
      }
      .tka-switch.on .tka-switch-knob {
        transform: translateX(20px);
      }

      .tka-preset-row {
        display: grid;
        grid-template-columns: repeat(3, 1fr);
        gap: 8px;
        margin-bottom: 12px;
      }
      .tka-preset-btn {
        padding: 8px 6px;
        border-radius: 12px;
        background: rgba(13, 10, 38, 0.78);
        border: 1px solid rgba(167, 139, 250, 0.25);
        color: #e2e8f0;
        font-size: 11px;
        font-weight: 800;
        cursor: pointer;
        text-align: center;
        transition: all 0.15s ease;
      }
      .tka-preset-btn.active {
        background: rgba(251, 191, 36, 0.18);
        border-color: #fbbf24;
        color: #fde68a;
      }

      /* Group-by-Group Task Selector Styles */
      .tka-group-strip {
        display: flex;
        align-items: center;
        gap: 7px;
        overflow-x: auto;
        padding: 2px 1px 8px;
        scrollbar-width: none;
        -webkit-overflow-scrolling: touch;
      }
      .tka-group-strip::-webkit-scrollbar { display: none; }
      .tka-group-chip {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 7px 12px;
        border-radius: 999px;
        background: rgba(13, 10, 38, 0.85);
        border: 1px solid rgba(167, 139, 250, 0.26);
        color: #cbd5e1;
        font-size: 11.5px;
        font-weight: 800;
        white-space: nowrap;
        cursor: pointer;
        flex-shrink: 0;
        transition: all 0.15s ease;
      }
      .tka-group-chip.active {
        background: linear-gradient(180deg, #7c3aed 0%, #5b21b6 100%);
        border-color: #fbbf24;
        color: #ffffff;
        box-shadow: 0 0 14px rgba(124, 58, 237, 0.4);
      }
      .tka-group-chip-count {
        font-size: 10px;
        padding: 1px 6px;
        border-radius: 999px;
        background: rgba(255, 255, 255, 0.12);
        color: #e2e8f0;
      }
      .tka-group-chip-sel {
        font-size: 10px;
        padding: 1px 6px;
        border-radius: 999px;
        background: rgba(16, 185, 129, 0.28);
        color: #6ee7b7;
      }
      .tka-task-group-card {
        border-radius: 14px;
        background: rgba(13, 10, 38, 0.68);
        border: 1px solid rgba(167, 139, 250, 0.2);
        padding: 9px 10px;
        margin-bottom: 8px;
      }
      .tka-task-group-card:last-child { margin-bottom: 0; }
      .tka-selected-chip {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        padding: 3px 8px;
        border-radius: 999px;
        background: rgba(16, 185, 129, 0.18);
        border: 1px solid rgba(52, 211, 153, 0.35);
        color: #a7f3d0;
        font-size: 10.5px;
        font-weight: 700;
        max-width: 100%;
      }
      .tka-selected-chip button {
        background: transparent;
        border: none;
        color: #a7f3d0;
        padding: 0 1px;
        cursor: pointer;
        font-size: 10px;
        display: inline-flex;
        align-items: center;
      }

      .tka-label {
        display: block;
        font-size: 11.5px;
        font-weight: 800;
        color: #c4b5fd;
        margin-bottom: 6px;
      }
      .tka-input {
        width: 100%;
        padding: 11px 14px;
        border-radius: 14px;
        background: rgba(13, 10, 38, 0.88);
        border: 1.5px solid rgba(167, 139, 250, 0.3);
        color: #ffffff;
        font-size: 14px;
        font-weight: 700;
        outline: none;
        box-sizing: border-box;
      }
      .tka-input:focus {
        border-color: #fbbf24;
      }

      .tka-room-stage {
        padding: 28px 18px 24px;
        border-radius: 24px;
        background: linear-gradient(180deg, rgba(38, 26, 92, 0.92), rgba(18, 12, 48, 0.96));
        border: 1px solid rgba(56, 189, 248, 0.3);
        text-align: center;
      }
      .tka-code-dashed-box {
        width: 100%;
        margin: 18px 0 22px;
        padding: 16px 20px;
        border-radius: 18px;
        background: rgba(11, 8, 34, 0.85);
        border: 2px dashed rgba(56, 189, 248, 0.65);
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 14px;
        cursor: pointer;
      }
      .tka-neon-spinner {
        width: 44px;
        height: 44px;
        margin: 10px auto 16px;
        border-radius: 50%;
        border: 3.5px solid rgba(56, 189, 248, 0.18);
        border-top-color: #38bdf8;
        border-right-color: #a855f7;
        animation: tkaSpin 0.9s linear infinite;
      }
      @keyframes tkaSpin {
        to { transform: rotate(360deg); }
      }

      /* ACTIVE BATTLE TIMER OVERLAY */
      #battleTimerScreen {
        position: fixed;
        inset: 0;
        z-index: 9995;
        display: none;
        flex-direction: column;
        background:
          radial-gradient(circle at 50% 34%, rgba(16, 185, 129, 0.18) 0%, rgba(49, 27, 114, 0.32) 45%, transparent 78%),
          linear-gradient(180deg, #191042 0%, #10092e 55%, #0a061f 100%);
        color: #ffffff;
        overflow-y: auto;
        -webkit-overflow-scrolling: touch;
      }
      #battleTimerScreen.active { display: flex; }
      #battleTimerScreen.tka-layout-cyber_neon {
        background:
          radial-gradient(circle at 50% 30%, rgba(56, 189, 248, 0.22), transparent 65%),
          linear-gradient(180deg, #091936 0%, #070d24 100%);
      }
      #battleTimerScreen.tka-layout-crimson_colosseum {
        background:
          radial-gradient(circle at 50% 30%, rgba(244, 63, 94, 0.22), transparent 65%),
          linear-gradient(180deg, #2b0d24 0%, #140717 100%);
      }
      #battleTimerScreen.tka-layout-emerald_dojo {
        background:
          radial-gradient(circle at 50% 30%, rgba(16, 185, 129, 0.24), transparent 65%),
          linear-gradient(180deg, #092622 0%, #061414 100%);
      }

      .tka-timer-shell {
        max-width: 460px;
        width: 100%;
        margin: 0 auto;
        padding: calc(env(safe-area-inset-top, 0px) + 12px) 16px calc(env(safe-area-inset-bottom, 0px) + 20px);
        display: flex;
        flex-direction: column;
        justify-content: space-between;
        min-height: 100%;
      }

      .tka-emerald-ring-wrap {
        position: relative;
        width: 224px;
        height: 224px;
        margin: 6px auto 12px;
        border-radius: 50%;
        filter: drop-shadow(0 0 22px rgba(16, 185, 129, 0.26));
        transition: filter 0.3s ease;
      }
      .tka-emerald-ring-wrap.engaged {
        filter: drop-shadow(0 0 32px rgba(52, 211, 153, 0.48));
      }
      .tka-emerald-ring-wrap.break-active {
        filter: drop-shadow(0 0 30px rgba(251, 191, 36, 0.42));
      }
      .tka-ring-center-btn {
        margin-top: 10px;
        width: 46px;
        height: 46px;
        border-radius: 50%;
        border: none;
        background: linear-gradient(180deg, #34d399 0%, #059669 100%);
        color: #042f2e;
        font-size: 16px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        box-shadow: 0 6px 18px rgba(16, 185, 129, 0.45);
      }
      .tka-ring-center-btn.paused {
        background: linear-gradient(180deg, #fde047 0%, #f59e0b 100%);
        color: #1c1305;
        box-shadow: 0 6px 18px rgba(245, 158, 11, 0.45);
      }
      .tka-ring-center-btn.pulse {
        animation: tkaReadyPulse 1.5s ease-in-out infinite;
      }
      @keyframes tkaReadyPulse {
        0%, 100% { box-shadow: 0 0 0 0 rgba(52, 211, 153, 0.72), 0 6px 18px rgba(16, 185, 129, 0.45); transform: scale(1); }
        50% { box-shadow: 0 0 0 11px rgba(52, 211, 153, 0), 0 8px 22px rgba(16, 185, 129, 0.6); transform: scale(1.06); }
      }

      .tka-stay-focused-pill {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 8px;
        padding: 10px 14px;
        border-radius: 999px;
        background: rgba(255, 255, 255, 0.08);
        border: 1px solid rgba(167, 139, 250, 0.24);
        font-size: 12.5px;
        font-weight: 800;
        color: #ffffff;
        text-align: center;
      }
      .tka-stay-focused-pill.ready-next {
        background: rgba(16, 185, 129, 0.18);
        border-color: rgba(52, 211, 153, 0.52);
        color: #a7f3d0;
      }

      /* 3-column Pool / Goal Left / Deadline strip on Focus Timer screen */
      .tka-timer-meta-grid {
        display: grid;
        grid-template-columns: repeat(3, 1fr);
        gap: 6px;
        margin-top: 2px;
      }
      .tka-timer-meta-item {
        padding: 7px 6px;
        border-radius: 12px;
        background: rgba(13, 10, 38, 0.72);
        border: 1px solid rgba(167, 139, 250, 0.2);
        text-align: center;
      }
      .tka-timer-meta-label {
        display: block;
        font-size: 9.5px;
        font-weight: 700;
        color: #a5b4fc;
        text-transform: uppercase;
        letter-spacing: 0.04em;
        margin-bottom: 2px;
      }
      .tka-timer-meta-val {
        display: block;
        font-size: 12px;
        font-weight: 800;
        color: #ffffff;
      }
      .tka-deadline-urgent {
        color: #fb7185 !important;
      }

      /* Post-finish Waiting for Rival screen */
      .tka-waiting-rival-panel {
        padding: 18px 16px;
        border-radius: 22px;
        background: linear-gradient(180deg, rgba(44, 30, 102, 0.88) 0%, rgba(18, 13, 52, 0.94) 100%);
        border: 1px solid rgba(52, 211, 153, 0.42);
        box-shadow: 0 12px 30px rgba(6, 4, 20, 0.45);
        text-align: center;
        margin: 8px 0 12px;
      }
      .tka-progress-track {
        width: 100%;
        height: 9px;
        border-radius: 999px;
        background: rgba(255, 255, 255, 0.1);
        overflow: hidden;
        margin-top: 7px;
      }
      .tka-progress-fill {
        height: 100%;
        width: 0%;
        border-radius: 999px;
        background: linear-gradient(90deg, #fb7185 0%, #f59e0b 100%);
        transition: width 0.35s ease;
      }
      .tka-rule-note {
        display: flex;
        align-items: center;
        gap: 7px;
        padding: 8px 11px;
        border-radius: 12px;
        background: rgba(251, 191, 36, 0.1);
        border: 1px solid rgba(251, 191, 36, 0.28);
        color: #fde68a;
        font-size: 10.5px;
        font-weight: 700;
        line-height: 1.35;
        margin-bottom: 12px;
      }

      .tka-chat-card {
        padding: 10px 12px;
        border-radius: 16px;
        background: rgba(15, 11, 42, 0.8);
        border: 1px solid rgba(167, 139, 250, 0.2);
        margin-bottom: 10px;
      }
      .tka-chat-card.unlocked {
        border-color: rgba(52, 211, 153, 0.45);
        background: rgba(12, 34, 38, 0.85);
      }
      .tka-chat-feed {
        max-height: 96px;
        overflow-y: auto;
        display: flex;
        flex-direction: column;
        gap: 6px;
        margin-top: 8px;
        padding-right: 4px;
      }
      .tka-chat-msg {
        padding: 6px 10px;
        border-radius: 12px;
        font-size: 11.5px;
        max-width: 84%;
        word-break: break-word;
      }
      .tka-chat-msg.mine {
        align-self: flex-end;
        background: rgba(56, 189, 248, 0.22);
        border: 1px solid rgba(56, 189, 248, 0.35);
        color: #ffffff;
      }
      .tka-chat-msg.theirs {
        align-self: flex-start;
        background: rgba(244, 63, 94, 0.2);
        border: 1px solid rgba(244, 63, 94, 0.35);
        color: #ffffff;
      }

      /* FILTER PILLS */
      .tka-filter-row {
        display: grid;
        grid-template-columns: repeat(3, 1fr);
        gap: 8px;
        margin-bottom: 12px;
      }
      .tka-filter-pill {
        padding: 8px 10px;
        border-radius: 999px;
        background: rgba(255, 255, 255, 0.07);
        border: 1px solid rgba(167, 139, 250, 0.2);
        color: #cbd5e1;
        font-size: 12.5px;
        font-weight: 800;
        cursor: pointer;
      }
      .tka-filter-pill.active {
        background: linear-gradient(180deg, #fde047 0%, #f59e0b 100%);
        color: #1c1305;
        border-color: transparent;
      }

      /* CUSTOM DROPDOWNS & MINI-TASK OPTIONS */
      .tka-dropdown {
        position: relative;
      }
      .tka-dropdown-trigger {
        width: 100%;
        padding: 10px 12px;
        border-radius: 14px;
        background: rgba(13, 10, 38, 0.88);
        border: 1px solid rgba(167, 139, 250, 0.3);
        color: #ffffff;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        cursor: pointer;
        text-align: left;
      }
      .tka-dropdown-menu {
        position: absolute;
        left: 0;
        right: 0;
        top: calc(100% + 6px);
        z-index: 50;
        background: #17113b;
        border: 1px solid rgba(251, 191, 36, 0.45);
        border-radius: 14px;
        box-shadow: 0 14px 30px rgba(0, 0, 0, 0.65);
        max-height: 210px;
        overflow-y: auto;
        padding: 4px;
      }
      .tka-dropdown-item {
        width: 100%;
        padding: 9px 11px;
        border-radius: 10px;
        background: transparent;
        border: none;
        color: #e2e8f0;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        cursor: pointer;
        text-align: left;
      }
      .tka-dropdown-item:hover,
      .tka-dropdown-item.selected {
        background: rgba(124, 58, 237, 0.35);
        color: #ffffff;
      }

      .tka-mini-opt {
        display: flex;
        align-items: center;
        gap: 9px;
        padding: 8px 10px;
        border-radius: 11px;
        background: rgba(19, 14, 52, 0.85);
        border: 1px solid rgba(167, 139, 250, 0.18);
        cursor: pointer;
      }
      .tka-mini-opt.checked {
        border-color: rgba(52, 211, 153, 0.5);
        background: rgba(16, 185, 129, 0.14);
      }
      .tka-mini-opt input[type="checkbox"] {
        accent-color: #34d399;
        width: 16px;
        height: 16px;
        flex-shrink: 0;
      }

      /* MODALS */
      #battleResultModal,
      #battlePomoSettingsModal,
      #tkaConfirmCancelModal,
      #tkaErrorPopupModal,
      #chPointsModal {
        position: fixed;
        inset: 0;
        z-index: 9998;
        display: none;
        align-items: center;
        justify-content: center;
        padding: 18px;
        background: rgba(8, 5, 24, 0.88);
        backdrop-filter: blur(12px);
        -webkit-backdrop-filter: blur(12px);
        overflow-y: auto;
      }
      #battleResultModal.active,
      #battlePomoSettingsModal.active,
      #tkaConfirmCancelModal.active,
      #tkaErrorPopupModal.active,
      #chPointsModal.active {
        display: flex !important;
      }

      .tka-status-bar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 9px 12px;
        border-radius: 12px;
        background: rgba(244, 63, 94, 0.2);
        border: 1px solid rgba(244, 63, 94, 0.45);
        color: #fecdd3;
        font-size: 12px;
        font-weight: 700;
      }
      .tka-status-close {
        background: transparent;
        border: none;
        color: #fecdd3;
        cursor: pointer;
        padding: 2px 6px;
      }

      .tka-toast-stack {
        position: fixed;
        top: calc(env(safe-area-inset-top, 0px) + 14px);
        left: 50%;
        transform: translateX(-50%);
        z-index: 10000;
        display: flex;
        flex-direction: column;
        gap: 8px;
        width: calc(100% - 32px);
        max-width: 380px;
        pointer-events: none;
      }
      .tka-toast {
        padding: 10px 14px;
        border-radius: 14px;
        font-size: 12.5px;
        font-weight: 800;
        color: #ffffff;
        background: rgba(24, 17, 62, 0.96);
        border: 1px solid rgba(167, 139, 250, 0.4);
        box-shadow: 0 10px 26px rgba(0, 0, 0, 0.5);
        transition: opacity 0.25s ease;
      }
      .tka-toast.ok { border-color: rgba(52, 211, 153, 0.65); color: #a7f3d0; }
      .tka-toast.err { border-color: rgba(244, 63, 94, 0.65); color: #fecdd3; }
    `;
    document.head.appendChild(style);
  }

  function syncTaskoraThemeTokens() {
    try {
      const root = document.documentElement;
      const arena = document.getElementById("tkaFullArena");
      if (!root || !arena) return;
      const cs = getComputedStyle(root);
      const accent = cs.getPropertyValue("--accent")?.trim();
      if (accent) arena.style.setProperty("--tka-host-accent", accent);
    } catch (_) {}
  }

  function syncBodyScrollLock() {
    const anyModalOpen =
      isChallengeOpen ||
      document.getElementById("tkaFullArena")?.classList.contains("active") ||
      document.getElementById("battleTimerScreen")?.classList.contains("active") ||
      document.getElementById("battlePomoSettingsModal")?.classList.contains("active") ||
      document.getElementById("battleResultModal")?.classList.contains("active") ||
      document.getElementById("tkaConfirmCancelModal")?.classList.contains("active") ||
      document.getElementById("tkaErrorPopupModal")?.classList.contains("active") ||
      document.getElementById("chPointsModal")?.classList.contains("active");
    document.body.classList.toggle("tka-no-scroll", !!anyModalOpen);
  }

  function syncNotificationBadge() {
    try {
      const s = state();
      const unread = Array.isArray(s?.notifications)
        ? s.notifications.filter((n) => !n.read).length
        : 0;
      const badge = document.getElementById("notifBadge") || document.querySelector(".notif-badge");
      if (badge) {
        badge.textContent = unread > 0 ? String(unread) : "";
        badge.classList.toggle("hidden", unread === 0);
      }
    } catch (_) {}
  }

  function miniCrownBadgeSVG() {
    return `
      <svg width="26" height="20" viewBox="0 0 28 22" fill="none" xmlns="http://www.w3.org/2000/svg">
        <path d="M3 18L1 5L8.5 11L14 2L19.5 11L27 5L25 18H3Z" fill="url(#tkaMiniCrownGrad)" stroke="#FEF08A" stroke-width="1.4" stroke-linejoin="round"/>
        <rect x="3" y="18.5" width="22" height="2.8" rx="1.4" fill="#F59E0B"/>
        <defs>
          <linearGradient id="tkaMiniCrownGrad" x1="14" y1="2" x2="14" y2="19" gradientUnits="userSpaceOnUse">
            <stop stop-color="#FDE047"/>
            <stop offset="1" stop-color="#F59E0B"/>
          </linearGradient>
        </defs>
      </svg>
    `;
  }

  function heroCrownSwordsSVG() {
    return `
      <div style="position:relative;z-index:1;display:inline-flex;align-items:center;justify-content:center;width:74px;height:66px;margin:0 auto;">
        <svg width="72" height="64" viewBox="0 0 72 64" fill="none" xmlns="http://www.w3.org/2000/svg">
          <path d="M14 54L56 14M56 14H47M56 14V23" stroke="#CBD5E1" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>
          <path d="M58 54L16 14M16 14H25M16 14V23" stroke="#CBD5E1" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>
          <path d="M17 42L12 21L26 30L36 14L46 30L60 21L55 42H17Z" fill="url(#tkaHeroCrown)" stroke="#FEF08A" stroke-width="2" stroke-linejoin="round"/>
          <rect x="17" y="43" width="38" height="5" rx="2.5" fill="#D97706"/>
          <circle cx="36" cy="12" r="3" fill="#FEF08A"/>
          <defs>
            <linearGradient id="tkaHeroCrown" x1="36" y1="14" x2="36" y2="44" gradientUnits="userSpaceOnUse">
              <stop stop-color="#FEF08A"/>
              <stop offset="0.55" stop-color="#FBBF24"/>
              <stop offset="1" stop-color="#D97706"/>
            </linearGradient>
          </defs>
        </svg>
      </div>
    `;
  }

  function crossedSwordsBadgeSVG(size = 20) {
    return `
      <svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
        <path d="M14.5 17.5L3 6V3H6L17.5 14.5" stroke="#FBBF24" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M13 19L19 13" stroke="#FBBF24" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M16 16L20 20" stroke="#FBBF24" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M9.5 17.5L21 6V3H18L6.5 14.5" stroke="#38BDF8" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M11 19L5 13" stroke="#38BDF8" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M8 16L4 20" stroke="#38BDF8" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
      </svg>
    `;
  }

  function victoryTrophyRibbonSVG(headline = "You Won!", isPositive = true) {
    const gradStart = isPositive ? "#FDE047" : "#94A3B8";
    const gradEnd = isPositive ? "#D97706" : "#475569";
    const textFill = isPositive ? "#1C1305" : "#FFFFFF";
    return `
      <div style="display:flex;flex-direction:column;align-items:center;margin-bottom:6px;">
        <svg width="260" height="106" viewBox="0 0 260 106" fill="none" xmlns="http://www.w3.org/2000/svg">
          <path d="M108 16H152V36C152 48.1503 142.15 58 130 58C117.85 58 108 48.1503 108 36V16Z" fill="url(#tkaTrophyCup)" stroke="#FEF08A" stroke-width="2"/>
          <path d="M108 22H97C97 32 102 39 109 41" stroke="#FBBF24" stroke-width="3" stroke-linecap="round"/>
          <path d="M152 22H163C163 32 158 39 151 41" stroke="#FBBF24" stroke-width="3" stroke-linecap="round"/>
          <rect x="125" y="57" width="10" height="11" fill="#F59E0B"/>
          <path d="M14 66L32 79L14 92H48V66H14Z" fill="${gradEnd}"/>
          <path d="M246 66L228 79L246 92H212V66H246Z" fill="${gradEnd}"/>
          <rect x="36" y="61" width="188" height="34" rx="10" fill="url(#tkaRibbonGrad)" stroke="#FEF08A" stroke-width="1.8"/>
          <text x="130" y="83" text-anchor="middle" fill="${textFill}" font-size="17" font-weight="900" font-family="-apple-system, BlinkMacSystemFont, sans-serif">${esc(headline)}</text>
          <defs>
            <linearGradient id="tkaTrophyCup" x1="130" y1="16" x2="130" y2="58" gradientUnits="userSpaceOnUse">
              <stop stop-color="${gradStart}"/>
              <stop offset="1" stop-color="${gradEnd}"/>
            </linearGradient>
            <linearGradient id="tkaRibbonGrad" x1="130" y1="61" x2="130" y2="95" gradientUnits="userSpaceOnUse">
              <stop stop-color="${gradStart}"/>
              <stop offset="1" stop-color="${gradEnd}"/>
            </linearGradient>
          </defs>
        </svg>
      </div>
    `;
  }

  /* ==========================================================================
     MAIN FOCUS TIMER SOUND & VIBRATION ENGINE
     ========================================================================== */

  function readLocalPomoSettings() {
    try {
      const raw = localStorage.getItem(POMO_STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" ? parsed : null;
    } catch (_) {
      return null;
    }
  }

  function writeLocalPomoSettings(settingsObj) {
    try {
      localStorage.setItem(POMO_STORAGE_KEY, JSON.stringify(settingsObj));
    } catch (_) {}
  }

  function isMainTimerSoundEnabled() {
    if (!battleSoundEnabled) return false;
    const localPomo = readLocalPomoSettings();
    if (localPomo && typeof localPomo.sound === "boolean") return localPomo.sound;
    const s = state()?.settings || {};
    if (
      s.mute === true ||
      s.sound === false ||
      s.soundEnabled === false ||
      s.timerSound === false ||
      s.pomoSound === false
    ) {
      return false;
    }
    return true;
  }

  function isMainTimerVibrationEnabled() {
    const localPomo = readLocalPomoSettings();
    if (localPomo && typeof localPomo.vibration === "boolean") return localPomo.vibration;
    const s = state()?.settings || {};
    if (
      s.vibration === false ||
      s.vibrate === false ||
      s.vibrationEnabled === false ||
      s.haptics === false ||
      s.haptic === false
    ) {
      return false;
    }
    return true;
  }

  function triggerMainTimerVibration(kind = "click") {
    if (!isMainTimerVibrationEnabled()) return;
    try {
      if (typeof navigator === "undefined" || typeof navigator.vibrate !== "function") return;
      const patterns = {
        start: [45, 45, 85],
        resume: [40, 35, 70],
        pause: [60],
        break_start: [85, 55, 85, 55, 130],
        break_end: [100, 60, 100, 60, 140],
        victory: [100, 50, 100, 50, 180],
        defeat: [140, 60, 140],
        task: [35, 30, 55],
        lead: [35, 30, 55],
        click: [20],
      };
      navigator.vibrate(patterns[kind] || patterns.click);
    } catch (_) {}
  }

  function triggerMainTimerFeedback(kind = "click") {
    triggerMainTimerVibration(kind);

    if (!isMainTimerSoundEnabled()) return;

    // Invoke host Taskora main focus timer sound hook if exposed
    try {
      if (typeof window.taskoraPlayTimerSound === "function") {
        window.taskoraPlayTimerSound(kind);
        return;
      }
      if ((kind === "start" || kind === "resume") && typeof window.playFocusSound === "function") {
        window.playFocusSound();
        return;
      }
      if (kind === "break_start" && typeof window.playBreakSound === "function") {
        window.playBreakSound();
        return;
      }
    } catch (_) {}

    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      if (ctx.state === "suspended") {
        ctx.resume().catch(() => {});
      }
      const now = ctx.currentTime;

      const chime = (freq, type, startOffset, duration, vol = 0.09, endFreq = null) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freq, now + startOffset);
        if (endFreq) {
          osc.frequency.exponentialRampToValueAtTime(endFreq, now + startOffset + duration);
        }
        gain.gain.setValueAtTime(0.0001, now + startOffset);
        gain.gain.linearRampToValueAtTime(vol, now + startOffset + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + duration);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + startOffset);
        osc.stop(now + startOffset + duration + 0.02);
      };

      if (kind === "start" || kind === "engage") {
        chime(523.25, "sine", 0, 0.16, 0.11);
        chime(523.25, "triangle", 0, 0.14, 0.05);
        chime(783.99, "sine", 0.11, 0.24, 0.11);
      } else if (kind === "resume") {
        chime(587.33, "sine", 0, 0.13, 0.1);
        chime(880.0, "sine", 0.09, 0.2, 0.1);
      } else if (kind === "pause") {
        chime(659.25, "sine", 0, 0.12, 0.08);
        chime(440.0, "triangle", 0.08, 0.18, 0.08);
      } else if (kind === "break_start") {
        chime(523.25, "sine", 0, 0.14, 0.1);
        chime(659.25, "sine", 0.1, 0.14, 0.1);
        chime(783.99, "sine", 0.2, 0.16, 0.1);
        chime(1046.5, "sine", 0.3, 0.32, 0.11);
      } else if (kind === "break_end") {
        // Distinct double-bell chime notifying break ended & manual start required
        chime(880.0, "sine", 0, 0.18, 0.11);
        chime(659.25, "triangle", 0.14, 0.18, 0.09);
        chime(880.0, "sine", 0.3, 0.3, 0.12);
      } else if (kind === "task") {
        chime(587.33, "sine", 0, 0.1, 0.09);
        chime(880, "triangle", 0.07, 0.16, 0.1);
      } else if (kind === "victory") {
        chime(523.25, "triangle", 0, 0.14, 0.1);
        chime(659.25, "triangle", 0.11, 0.14, 0.1);
        chime(783.99, "triangle", 0.22, 0.16, 0.1);
        chime(1046.5, "sine", 0.34, 0.36, 0.12);
      } else if (kind === "defeat") {
        chime(392, "sawtooth", 0, 0.18, 0.05, 311.13);
        chime(293.66, "sawtooth", 0.16, 0.28, 0.05, 220);
      } else if (kind === "lead") {
        chime(740, "sine", 0, 0.09, 0.07, 987.77);
      } else {
        chime(620, "sine", 0, 0.06, 0.05);
      }

      setTimeout(() => {
        ctx.close().catch(() => {});
      }, 950);
    } catch (_) {}
  }

  function playTacticalSfx(kind = "click") {
    triggerMainTimerFeedback(kind);
  }

  window.taskoraToggleBattleSound = () => {
    battleSoundEnabled = !battleSoundEnabled;
    localStorage.setItem("taskora_battle_sfx", battleSoundEnabled ? "on" : "off");
    const existing = readLocalPomoSettings();
    if (existing) {
      existing.sound = battleSoundEnabled;
      writeLocalPomoSettings(existing);
    }
    if (battleSoundEnabled) triggerMainTimerFeedback("start");
    updateBattleTimerUI();
    notifyToast(battleSoundEnabled ? "Focus Timer Sound Enabled" : "Focus Timer Sound Muted", "info");
  };

  /* ==========================================================================
     CUSTOM DROPDOWNS & GROUP-BY-GROUP AVAILABLE TASK / MINI-TASK SELECTOR
     ========================================================================== */

  function renderCustomDropdown({ id, icon, selectedTitle, badgeText, items, onSelectFn }) {
    const isOpen = openCustomDropdown === id;
    return `
      <div class="tka-dropdown">
        <button
          type="button"
          class="tka-dropdown-trigger"
          onclick="taskoraToggleCustomDropdown('${escJsAttr(id)}', event)"
          aria-expanded="${isOpen ? "true" : "false"}"
        >
          <span style="display:flex;align-items:center;gap:8px;min-width:0;flex:1;">
            <i class="fa-solid ${esc(icon || "fa-layer-group")}" style="color:#fbbf24;font-size:12px;flex-shrink:0;"></i>
            <span style="font-size:12.5px;font-weight:800;color:#ffffff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(
              selectedTitle || "Select"
            )}</span>
          </span>
          <span style="display:inline-flex;align-items:center;gap:6px;flex-shrink:0;">
            ${
              badgeText
                ? `<span style="font-size:10px;font-weight:800;padding:2px 7px;border-radius:999px;background:rgba(251,191,36,0.18);color:#fbbf24;">${esc(
                    badgeText
                  )}</span>`
                : ""
            }
            <i class="fa-solid ${isOpen ? "fa-chevron-up" : "fa-chevron-down"}" style="font-size:11px;color:#c4b5fd;"></i>
          </span>
        </button>

        ${
          isOpen
            ? `<div class="tka-dropdown-menu" onclick="event.stopPropagation()">
                ${
                  items && items.length
                    ? items
                        .map(
                          (it) => `
                        <button
                          type="button"
                          class="tka-dropdown-item ${it.selected ? "selected" : ""}"
                          onclick="${onSelectFn}('${escJsAttr(it.value)}')"
                        >
                          <span style="min-width:0;flex:1;">
                            <span style="display:block;font-size:12.5px;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(
                              it.title
                            )}</span>
                            ${
                              it.subtitle
                                ? `<span style="display:block;font-size:10.5px;color:#a5b4fc;margin-top:1px;">${esc(
                                    it.subtitle
                                  )}</span>`
                                : ""
                            }
                          </span>
                          ${
                            it.selected
                              ? `<i class="fa-solid fa-check" style="color:#34d399;font-size:11px;flex-shrink:0;"></i>`
                              : ""
                          }
                        </button>
                      `
                        )
                        .join("")
                    : `<div style="padding:10px;text-align:center;font-size:11.5px;color:#a5b4fc;">No options available</div>`
                }
              </div>`
            : ""
        }
      </div>
    `;
  }

  /**
   * Returns true if a Taskora main task is completed, done, archived, or deleted.
   */
  function isTaskCompleted(task) {
    if (!task || typeof task !== "object") return true;
    if (
      task.completed === true ||
      task.done === true ||
      task.checked === true ||
      task.isCompleted === true ||
      task.isDone === true ||
      task.archived === true ||
      task.deleted === true ||
      Boolean(task.completedAt)
    ) {
      return true;
    }
    const st = String(task.status || "").trim().toLowerCase();
    return ["completed", "complete", "done", "archived", "deleted", "cancelled", "canceled"].includes(st);
  }

  /**
   * Returns true if a mini-task/subtask/checklist entry is completed or deleted.
   */
  function isMiniTaskCompleted(item) {
    if (!item) return true;
    if (typeof item === "string") return false;
    if (
      item.completed === true ||
      item.done === true ||
      item.checked === true ||
      item.isCompleted === true ||
      item.isDone === true ||
      item.archived === true ||
      item.deleted === true ||
      Boolean(item.completedAt)
    ) {
      return true;
    }
    const st = String(item.status || "").trim().toLowerCase();
    return ["completed", "complete", "done", "archived", "deleted", "cancelled", "canceled"].includes(st);
  }

  /**
   * Extracts ONLY available (incomplete) mini-tasks from a task while keeping
   * original array index IDs stable for syncing back to main Taskora.
   */
  function extractAvailableMiniTasksFromTask(task) {
    if (!task || typeof task !== "object" || isTaskCompleted(task)) return [];
    const list =
      (Array.isArray(task.miniTasks) && task.miniTasks) ||
      (Array.isArray(task.subtasks) && task.subtasks) ||
      (Array.isArray(task.checklist) && task.checklist) ||
      [];
    return list
      .map((item, idx) => {
        if (!item) return null;
        if (typeof item === "string") {
          const title = item.trim();
          if (!title) return null;
          return { id: `${task.id}_mt_${idx}`, title, completed: false };
        }
        if (isMiniTaskCompleted(item)) return null;
        const title = String(item.title || item.name || item.text || "").trim();
        if (!title) return null;
        return {
          id: String(item.id ?? `${task.id}_mt_${idx}`),
          title,
          completed: false,
        };
      })
      .filter(Boolean);
  }

  /**
   * Resolves a task's group using explicit Taskora groups, categories, folders,
   * or project mapping. Falls back to "General" when unassigned.
   */
  function resolveTaskGroup(task, projectMap, explicitGroupMap) {
    const rawGroupId = String(
      task.groupId || task.taskGroupId || task.categoryId || task.folderId || task.listId || ""
    ).trim();
    if (rawGroupId && explicitGroupMap.has(rawGroupId)) {
      const g = explicitGroupMap.get(rawGroupId);
      return { id: `grp:${g.id}`, name: g.name };
    }

    const directGroupLabel = String(
      task.groupName || task.group || task.category || task.folder || task.section || ""
    ).trim();
    if (directGroupLabel) {
      return { id: `grpname:${directGroupLabel.toLowerCase()}`, name: directGroupLabel };
    }

    const projId = String(task.projectId || "").trim();
    if (projId && projectMap.has(projId)) {
      const proj = projectMap.get(projId);
      const projGroupId = String(proj.groupId || proj.categoryId || proj.folderId || "").trim();
      if (projGroupId && explicitGroupMap.has(projGroupId)) {
        const g = explicitGroupMap.get(projGroupId);
        return { id: `grp:${g.id}`, name: g.name };
      }
      const projGroupLabel = String(proj.groupName || proj.group || proj.category || proj.folder || "").trim();
      if (projGroupLabel) {
        return { id: `grpname:${projGroupLabel.toLowerCase()}`, name: projGroupLabel };
      }
      return { id: `proj:${proj.id}`, name: proj.name };
    }

    return { id: "__ungrouped__", name: "General" };
  }

  /**
   * Builds a strictly filtered hierarchy containing ONLY available (incomplete)
   * main tasks with available (incomplete) mini-tasks, organized group by group.
   */
  function getTaskoraHierarchy() {
    const s = state() || {};
    const rawProjects = Array.isArray(s.projects) ? s.projects : [];
    const rawGroupsSource =
      (Array.isArray(s.groups) && s.groups) ||
      (Array.isArray(s.taskGroups) && s.taskGroups) ||
      (Array.isArray(s.categories) && s.categories) ||
      (Array.isArray(s.folders) && s.folders) ||
      (Array.isArray(s.lists) && s.lists) ||
      [];

    const projectMap = new Map();
    rawProjects.forEach((p) => {
      if (!p || p.id == null) return;
      projectMap.set(String(p.id), {
        ...p,
        id: String(p.id),
        name: String(p.name || p.title || "Project").trim() || "Project",
      });
    });

    const explicitGroupMap = new Map();
    rawGroupsSource.forEach((g) => {
      if (!g || g.id == null) return;
      explicitGroupMap.set(String(g.id), {
        id: String(g.id),
        name: String(g.name || g.title || "Group").trim() || "Group",
      });
    });

    const rawTasks = Array.isArray(s.tasks)
      ? s.tasks.filter(
          (t) =>
            t &&
            !String(t.id || "").startsWith("__taskora_battle__") &&
            !isTaskCompleted(t)
        )
      : [];

    const groupMap = new Map();
    const availableMiniKeyMap = new Map();

    rawTasks.forEach((t) => {
      const availableMiniTasks = extractAvailableMiniTasksFromTask(t);
      // Exclude tasks that have no available (incomplete) mini-tasks left
      if (!availableMiniTasks.length) return;

      const grp = resolveTaskGroup(t, projectMap, explicitGroupMap);
      const proj = t.projectId ? projectMap.get(String(t.projectId)) : null;

      if (!groupMap.has(grp.id)) {
        groupMap.set(grp.id, {
          id: grp.id,
          name: grp.name,
          tasks: [],
          totalMiniTasks: 0,
        });
      }

      const taskEntry = {
        id: String(t.id),
        title: String(t.title || t.name || "Untitled Task").trim() || "Untitled Task",
        projectId: proj ? proj.id : String(t.projectId || ""),
        projectName: proj ? proj.name : grp.name,
        groupId: grp.id,
        groupName: grp.name,
        miniTasks: availableMiniTasks,
      };

      const gBucket = groupMap.get(grp.id);
      gBucket.tasks.push(taskEntry);
      gBucket.totalMiniTasks += availableMiniTasks.length;

      availableMiniTasks.forEach((mt) => {
        const key = `${taskEntry.id}::${mt.id}`;
        availableMiniKeyMap.set(key, {
          key,
          id: mt.id,
          title: mt.title,
          mainTaskId: taskEntry.id,
          mainTaskTitle: taskEntry.title,
          groupId: grp.id,
          groupName: grp.name,
          projectId: taskEntry.projectId,
          projectName: taskEntry.projectName,
        });
      });
    });

    const groups = Array.from(groupMap.values());
    return { groups, availableMiniKeyMap };
  }

  function syncTaskSelectionForm(formObj) {
    const { groups, availableMiniKeyMap } = getTaskoraHierarchy();

    if (!Array.isArray(formObj.selectedMiniTasks)) {
      formObj.selectedMiniTasks = [];
    }

    // Prune any mini-tasks that were completed or deleted in main Taskora
    const dedup = new Set();
    formObj.selectedMiniTasks = formObj.selectedMiniTasks
      .map((sel) => {
        const key = sel?.key || `${sel?.mainTaskId || ""}::${sel?.id || ""}`;
        return availableMiniKeyMap.get(key) || null;
      })
      .filter((item) => {
        if (!item || dedup.has(item.key)) return false;
        dedup.add(item.key);
        return true;
      });

    formObj.selectedMiniTaskIds = formObj.selectedMiniTasks.map((m) => m.id);

    if (!groups.some((g) => g.id === formObj.activeGroupId)) {
      formObj.activeGroupId = groups[0]?.id || "";
    }

    const activeGroup = groups.find((g) => g.id === formObj.activeGroupId) || null;
    if (activeGroup) {
      if (!activeGroup.tasks.some((t) => t.id === formObj.mainTaskId)) {
        formObj.mainTaskId = activeGroup.tasks[0]?.id || "";
      }
      formObj.projectId = activeGroup.tasks[0]?.projectId || "";
    } else {
      formObj.mainTaskId = "";
      formObj.projectId = "";
    }

    return { groups, activeGroup, availableMiniKeyMap };
  }

  function renderTaskSelectorUI(formObj, prefix) {
    const { groups, activeGroup } = syncTaskSelectionForm(formObj);
    const selectedList = formObj.selectedMiniTasks || [];
    const selectedKeySet = new Set(selectedList.map((m) => m.key));
    const selectedGroupCount = new Set(selectedList.map((m) => m.groupId)).size;

    // Count selected items per group for live pill badges
    const selCountByGroup = new Map();
    selectedList.forEach((m) => {
      selCountByGroup.set(m.groupId, (selCountByGroup.get(m.groupId) || 0) + 1);
    });

    const activeGroupIndex = groups.findIndex((g) => g.id === formObj.activeGroupId);

    return `
      <div class="tka-panel" style="padding:14px 14px 12px;margin-bottom:16px;">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px;">
          <div>
            <div style="font-size:13px;font-weight:800;color:#ffffff;">Select Available Mini-Tasks</div>
            <div style="font-size:10.5px;color:#a5b4fc;">Group by group · Completed tasks hidden</div>
          </div>
          <span style="font-size:10.5px;font-weight:800;color:#34d399;white-space:nowrap;">
            ${selectedList.length ? `${selectedList.length} selected` : "Hidden from rival"}
          </span>
        </div>

        ${
          !groups.length
            ? `<div class="tka-subcard" style="padding:16px 12px;text-align:center;">
                <i class="fa-regular fa-circle-check" style="color:#34d399;font-size:20px;margin-bottom:6px;"></i>
                <div style="font-size:12.5px;font-weight:800;color:#e2e8f0;">No available mini-tasks found</div>
                <div style="font-size:11px;color:#a5b4fc;margin-top:3px;line-height:1.4;">
                  Completed tasks are hidden. Add incomplete mini-tasks in Taskora first, or switch to Focus Timer mode.
                </div>
              </div>`
            : `
          <!-- GROUP-BY-GROUP HEADER & STEPPER -->
          <div style="display:flex;align-items:center;gap:6px;margin-bottom:8px;">
            <button
              type="button"
              class="tka-icon-btn"
              style="width:32px;height:36px;border-radius:11px;"
              onclick="taskoraStepBattleGroup('${escJsAttr(prefix)}', -1)"
              ${groups.length <= 1 ? "disabled" : ""}
              aria-label="Previous Group"
              title="Previous Group"
            >
              <i class="fa-solid fa-chevron-left" style="font-size:11px;"></i>
            </button>

            <div style="flex:1;min-width:0;">
              ${renderCustomDropdown({
                id: `${prefix}-group`,
                icon: "fa-layer-group",
                selectedTitle: activeGroup?.name || "Select Group",
                badgeText: activeGroup ? `${activeGroup.tasks.length} tasks` : "",
                items: groups.map((g) => {
                  const gSel = selCountByGroup.get(g.id) || 0;
                  return {
                    value: g.id,
                    title: g.name,
                    subtitle: `${g.tasks.length} available task${g.tasks.length === 1 ? "" : "s"} · ${g.totalMiniTasks} mini-task${g.totalMiniTasks === 1 ? "" : "s"}${gSel ? ` · ${gSel} selected` : ""}`,
                    selected: g.id === formObj.activeGroupId,
                  };
                }),
                onSelectFn: `taskoraSelectBattleGroup_${prefix}`,
              })}
            </div>

            <button
              type="button"
              class="tka-icon-btn"
              style="width:32px;height:36px;border-radius:11px;"
              onclick="taskoraStepBattleGroup('${escJsAttr(prefix)}', 1)"
              ${groups.length <= 1 ? "disabled" : ""}
              aria-label="Next Group"
              title="Next Group"
            >
              <i class="fa-solid fa-chevron-right" style="font-size:11px;"></i>
            </button>
          </div>

          <!-- QUICK GROUP PILLS STRIP -->
          <div class="tka-group-strip">
            ${groups
              .map((g) => {
                const isAct = g.id === formObj.activeGroupId;
                const gSel = selCountByGroup.get(g.id) || 0;
                return `
                  <button
                    type="button"
                    class="tka-group-chip ${isAct ? "active" : ""}"
                    onclick="taskoraSelectBattleGroup('${escJsAttr(prefix)}', '${escJsAttr(g.id)}')"
                  >
                    <span>${esc(g.name)}</span>
                    <span class="tka-group-chip-count tka-mono">${g.totalMiniTasks}</span>
                    ${gSel > 0 ? `<span class="tka-group-chip-sel tka-mono">✓${gSel}</span>` : ""}
                  </button>
                `;
              })
              .join("")}
          </div>

          <!-- AVAILABLE TASKS INSIDE THE ACTIVE GROUP -->
          <div style="display:flex;align-items:center;justify-content:space-between;margin:6px 0;">
            <span class="tka-label" style="margin:0;">
              Group ${activeGroupIndex + 1} / ${groups.length}: ${esc(activeGroup?.name || "")} (+${POINTS_PER_MINI_TASK} pts each)
            </span>
            ${
              activeGroup && activeGroup.totalMiniTasks > 0
                ? `<button type="button" onclick="taskoraToggleAllInGroup('${escJsAttr(prefix)}')" style="background:transparent;border:none;color:#fbbf24;font-size:11px;font-weight:800;cursor:pointer;">
                    ${
                      activeGroup.tasks.every((t) =>
                        t.miniTasks.every((m) => selectedKeySet.has(`${t.id}::${m.id}`))
                      )
                        ? "Clear Group"
                        : "Select Group"
                    }
                  </button>`
                : ""
            }
          </div>

          <div style="max-height:210px;overflow-y:auto;padding-right:2px;">
            ${activeGroup.tasks
              .map((t) => {
                const allTaskSelected = t.miniTasks.every((m) => selectedKeySet.has(`${t.id}::${m.id}`));
                return `
                  <div class="tka-task-group-card">
                    <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:7px;">
                      <div style="display:flex;align-items:center;gap:7px;min-width:0;">
                        <i class="fa-solid fa-list-check" style="color:#fbbf24;font-size:11px;flex-shrink:0;"></i>
                        <span style="font-size:12.5px;font-weight:800;color:#ffffff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(t.title)}</span>
                      </div>
                      <button
                        type="button"
                        onclick="taskoraToggleAllInTask('${escJsAttr(prefix)}', '${escJsAttr(t.id)}')"
                        style="background:rgba(251,191,36,0.12);border:1px solid rgba(251,191,36,0.3);border-radius:999px;color:#fde68a;font-size:10px;font-weight:800;padding:2px 8px;cursor:pointer;white-space:nowrap;flex-shrink:0;"
                      >
                        ${allTaskSelected ? "Clear" : `All (${t.miniTasks.length})`}
                      </button>
                    </div>

                    <div style="display:flex;flex-direction:column;gap:5px;">
                      ${t.miniTasks
                        .map((mt) => {
                          const key = `${t.id}::${mt.id}`;
                          const checked = selectedKeySet.has(key);
                          return `
                            <label class="tka-mini-opt ${checked ? "checked" : ""}">
                              <input
                                type="checkbox"
                                ${checked ? "checked" : ""}
                                onchange="taskoraToggleBattleMiniTaskKey('${escJsAttr(prefix)}', '${escJsAttr(key)}')"
                              />
                              <span style="flex:1;min-width:0;font-size:12px;font-weight:700;color:#ffffff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(
                                mt.title
                              )}</span>
                            </label>
                          `;
                        })
                        .join("")}
                    </div>
                  </div>
                `;
              })
              .join("")}
          </div>

          ${
            selectedList.length
              ? `<div class="tka-subcard" style="padding:8px 10px;margin-top:10px;">
                  <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;">
                    <span class="tka-mono" style="font-size:10.5px;font-weight:800;color:#6ee7b7;">
                      ${selectedList.length} Selected · ${selectedGroupCount} Group${selectedGroupCount === 1 ? "" : "s"}
                    </span>
                    <button type="button" onclick="taskoraClearAllSelectedMiniTasks('${escJsAttr(prefix)}')" style="background:transparent;border:none;color:#fda4af;font-size:10.5px;font-weight:800;cursor:pointer;">
                      Clear All
                    </button>
                  </div>
                  <div style="display:flex;flex-wrap:wrap;gap:5px;max-height:66px;overflow-y:auto;">
                    ${selectedList
                      .map(
                        (s) => `
                        <span class="tka-selected-chip">
                          <span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:165px;">${esc(s.title)}</span>
                          <button type="button" onclick="taskoraToggleBattleMiniTaskKey('${escJsAttr(prefix)}', '${escJsAttr(s.key)}')" aria-label="Remove">
                            <i class="fa-solid fa-xmark"></i>
                          </button>
                        </span>
                      `
                      )
                      .join("")}
                  </div>
                </div>`
              : ""
          }
        `
        }
      </div>
    `;
  }

  function buildPrivateSelectionPayload(formObj) {
    syncTaskSelectionForm(formObj);
    const chosen = formObj.selectedMiniTasks || [];
    if (!chosen.length) {
      throw Error("Select at least 1 available mini-task for Focus Timer + Mini Tasks mode.");
    }
    const primary = chosen[0];
    return {
      projectId: primary.projectId || "",
      projectName: primary.projectName || primary.groupName || "Tasks",
      groupId: primary.groupId || "",
      groupName: primary.groupName || "",
      mainTaskId: primary.mainTaskId || "",
      mainTaskTitle:
        new Set(chosen.map((c) => c.mainTaskId)).size === 1
          ? primary.mainTaskTitle
          : `${chosen.length} mini-tasks across groups`,
      selectedCount: chosen.length,
      completedCount: 0,
      miniTaskScore: 0,
      miniTasks: chosen.map((m) => ({
        id: m.id,
        key: m.key,
        title: m.title,
        mainTaskId: m.mainTaskId,
        mainTaskTitle: m.mainTaskTitle,
        groupId: m.groupId,
        groupName: m.groupName,
        completed: false,
        completedAt: null,
      })),
      updatedAt: nowMs(),
    };
  }

  function syncMiniTaskCompletionToMainTaskora(mainTaskId, miniTaskId, completed) {
    try {
      const s = state();
      if (!s || !Array.isArray(s.tasks) || !mainTaskId) return;
      const task = s.tasks.find((t) => String(t.id) === String(mainTaskId));
      if (!task) return;
      const list =
        (Array.isArray(task.miniTasks) && task.miniTasks) ||
        (Array.isArray(task.subtasks) && task.subtasks) ||
        (Array.isArray(task.checklist) && task.checklist) ||
        null;
      if (!list) return;
      let changed = false;
      list.forEach((item, idx) => {
        if (!item || typeof item !== "object") return;
        const itemId = String(item.id ?? `${task.id}_mt_${idx}`);
        if (itemId === String(miniTaskId)) {
          if ("completed" in item) item.completed = completed;
          if ("done" in item) item.done = completed;
          if ("checked" in item) item.checked = completed;
          changed = true;
        }
      });
      if (changed) {
        save();
        if (typeof window.renderTasks === "function") window.renderTasks();
      }
    } catch (_) {}
  }

  /* ==========================================================================
     DYNAMIC FIREBASE SDK AUTO-DETECTION BRIDGE
     ========================================================================== */

  function detectHostFirebaseVersion() {
    try {
      const candidates = [];
      document.querySelectorAll('script[src*="firebase"]').forEach((s) => {
        if (s.src) candidates.push(s.src);
      });
      if (typeof performance !== "undefined" && performance.getEntriesByType) {
        performance.getEntriesByType("resource").forEach((r) => {
          if (r && r.name && r.name.includes("firebase")) candidates.push(r.name);
        });
      }
      for (const src of candidates) {
        const m = src.match(/firebasejs\/(\d+\.\d+\.\d+)\//);
        if (m && m[1]) return m[1];
      }
    } catch (_) {}
    return null;
  }

  async function resolveFirebaseModules() {
    const detected = detectHostFirebaseVersion();
    const versionsToTry = Array.from(
      new Set([detected, "13.3.0", "12.1.0", "11.10.0", "11.6.0", "11.0.2", "10.14.1"].filter(Boolean))
    );

    let lastErr = null;
    for (const ver of versionsToTry) {
      try {
        const base = `https://www.gstatic.com/firebasejs/${ver}`;
        const [appMod, authMod, dbMod] = await Promise.all([
          import(`${base}/firebase-app.js`),
          import(`${base}/firebase-auth.js`),
          import(`${base}/firebase-database.js`),
        ]);
        const apps = typeof appMod.getApps === "function" ? appMod.getApps() : [];
        if (apps.length > 0) {
          const foundApp = appMod.getApp();
          return {
            app: foundApp,
            auth: authMod.getAuth(foundApp),
            db: dbMod.getDatabase(foundApp),
            dbMod,
          };
        }
      } catch (e) {
        lastErr = e;
      }
    }

    const fallbackVer = detected || "13.3.0";
    const base = `https://www.gstatic.com/firebasejs/${fallbackVer}`;
    const [appMod, authMod, dbMod] = await Promise.all([
      import(`${base}/firebase-app.js`),
      import(`${base}/firebase-auth.js`),
      import(`${base}/firebase-database.js`),
    ]);

    if (window.firebaseApp) {
      return {
        app: window.firebaseApp,
        auth: window.firebaseAuth || authMod.getAuth(window.firebaseApp),
        db: window.firebaseDb || dbMod.getDatabase(window.firebaseApp),
        dbMod,
      };
    }

    if (window.firebaseConfig) {
      const created = appMod.initializeApp(window.firebaseConfig);
      return {
        app: created,
        auth: authMod.getAuth(created),
        db: dbMod.getDatabase(created),
        dbMod,
      };
    }

    throw lastErr || new Error("Firebase app not initialized on host page.");
  }

  /* ==========================================================================
     HOST CHALLENGE CONTAINER DETECTION & BOTTOM-NAV HOOKS
     ========================================================================== */

  function isElementActuallyVisible(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el.classList?.contains("hidden") || el.classList?.contains("tka-legacy-hidden")) return false;
    try {
      const style = window.getComputedStyle(el);
      if (style.display === "none" || style.visibility === "hidden" || parseFloat(style.opacity || "1") === 0) {
        return false;
      }
    } catch (_) {}
    return !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length);
  }

  function findHostChallengeContainer() {
    const live = document.getElementById("challengeLiveContent");
    if (live) {
      const screen = live.closest(
        '#challengeScreen, #challengesScreen, #challengeModal, #challengesModal, #challengeView, #challengesView, [data-screen="challenge"], [data-view="challenge"], [data-tab="challenge"], .modal, section, main'
      );
      if (screen && screen !== document.body && screen !== document.documentElement) {
        return screen;
      }
      return live.parentElement || live;
    }
    return (
      document.getElementById("challengeScreen") ||
      document.getElementById("challengesScreen") ||
      document.getElementById("challengeModal") ||
      document.getElementById("challengesModal") ||
      document.querySelector('[data-screen="challenge"], [data-view="challenge"]')
    );
  }

  function isHostChallengeViewVisible() {
    const container = findHostChallengeContainer();
    if (isElementActuallyVisible(container)) return true;
    const live = document.getElementById("challengeLiveContent");
    if (isElementActuallyVisible(live)) return true;
    const hero = document.querySelector(".ch-hero");
    if (isElementActuallyVisible(hero)) return true;
    return false;
  }

  function hideHostChallengeContainerIfOpen() {
    const container = findHostChallengeContainer();
    if (container && container !== document.body && container !== document.documentElement) {
      container.classList.add("hidden");
      container.classList.remove("active", "open", "show", "flex");
    }
  }

  function isBottomNavChallengeSelected() {
    try {
      const activeBtns = document.querySelectorAll(
        'nav button.active, .bottom-nav button.active, .nav-item.active, [aria-selected="true"]'
      );
      for (const btn of activeBtns) {
        const lbl = String(btn.getAttribute("data-tab") || btn.getAttribute("data-view") || btn.textContent || "")
          .trim()
          .toLowerCase();
        if (lbl === "challenge" || lbl === "challenges") return true;
      }
    } catch (_) {}
    return false;
  }

  function installHostChallengeVisibilityWatcher() {
    hostContainerWasVisible = isHostChallengeViewVisible();
    if (hostContainerWasVisible || isBottomNavChallengeSelected()) {
      isChallengeOpen = true;
      currentView = "lobby";
    }

    try {
      const checkVisibilityTransition = () => {
        const nowVisible = isHostChallengeViewVisible();
        if (!hostContainerWasVisible && nowVisible && !isChallengeOpen) {
          hostContainerWasVisible = true;
          isChallengeOpen = true;
          currentView = "lobby";
          render(true);
          syncBodyScrollLock();
          return;
        }
        hostContainerWasVisible = nowVisible;
      };

      const obs = new MutationObserver(checkVisibilityTransition);
      if (document.body) {
        obs.observe(document.body, {
          attributes: true,
          attributeFilter: ["class", "style", "hidden"],
          childList: true,
          subtree: true,
        });
      }

      document.addEventListener(
        "click",
        (ev) => {
          const target = ev.target;
          if (!target || target.closest?.("#tkaFullArena, #battleTimerScreen, #battleResultModal, #battlePomoSettingsModal")) return;
          const navTrigger = target.closest?.(
            '[data-tab="challenge"], [data-tab="challenges"], [data-view="challenge"], [data-screen="challenge"], #navChallengeBtn, #challengeTabBtn, nav button, .bottom-nav button, .nav-item, a'
          );
          if (!navTrigger) return;
          const label = String(
            navTrigger.getAttribute("data-tab") ||
              navTrigger.getAttribute("data-view") ||
              navTrigger.textContent ||
              ""
          )
            .trim()
            .toLowerCase();
          if (label === "challenge" || label === "challenges") {
            isChallengeOpen = true;
            currentView = "lobby";
            render(true);
            syncBodyScrollLock();
          }
        },
        true
      );
    } catch (_) {}
  }

  /* ==========================================================================
     SERVER TIME, SCORING, POMODORO SETTINGS & PROFILE SYNC UTILITIES
     ========================================================================== */

  function nowMs() {
    return Date.now() + serverTimeOffsetMs;
  }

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

  function escJsAttr(v) {
    return esc(String(v ?? "").replace(/\\/g, "\\\\").replace(/'/g, "\\'"));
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
        actual > 0 ? "Challenge reward / refund" : "Challenge stake paid"
      );
    }
  }

  function computeBattleScore(validFocusMs, completedTasksCount, isMiniMode, isFirstFinisher = false) {
    const focusMins = Math.max(0, Number(validFocusMs) || 0) / 60000;
    const focusPoints = Math.round(focusMins * POINTS_PER_FOCUS_MIN * 10) / 10;
    const taskPoints = isMiniMode ? Math.max(0, Number(completedTasksCount) || 0) * POINTS_PER_MINI_TASK : 0;
    const speedBonus = isFirstFinisher ? FIRST_FINISH_BONUS_PTS : 0;
    const totalPoints = Math.round((focusPoints + taskPoints + speedBonus) * 10) / 10;
    return {
      focusMins: Math.round(focusMins * 10) / 10,
      focusPoints,
      taskPoints,
      speedBonus,
      totalPoints,
    };
  }

  function getHostProfileInfo() {
    const s = state();
    const u = auth?.currentUser;
    const domName =
      document.querySelector(".pf-name")?.value ||
      document.getElementById("headerProfileName")?.textContent ||
      document.getElementById("profileNameDisplay")?.textContent ||
      document.getElementById("settingsNameInput")?.value ||
      "";
    const domImg =
      document.querySelector("#tdAvatarBtn .av-clip img, .pf-avatar img, #headerAvatarImg, #profileAvatarImg, .profile-avatar img")?.getAttribute("src") || "";

    const rawProfilePic =
      s?.profile?.avatarUrl ||
      s?.profile?.photoURL ||
      s?.profile?.picture ||
      (typeof s?.profile?.avatar === "string" && (/^(https?:|data:|blob:|\/)/i.test(s.profile.avatar) ? s.profile.avatar : "")) ||
      "";

    const hostName = safe(s?.profile?.name || u?.displayName || domName || "Player");
    const hostPhoto = rawProfilePic || domImg || u?.photoURL || "";
    return { name: hostName, photoUrl: String(hostPhoto || "") };
  }

  function getPomoDefaults() {
    const clamp = (v, min, max, fb) => {
      const n = Number(v);
      return Number.isFinite(n) && n >= min && n <= max ? Math.round(n) : fb;
    };

    const localPomo = readLocalPomoSettings();

    let hostDefaults = null;
    if (typeof window.taskoraGetPomoDefaults === "function") {
      try {
        hostDefaults = window.taskoraGetPomoDefaults();
      } catch (_) {}
    }

    const s = state()?.settings || {};
    const domWork = $("cfgPomoWork")?.value;
    const domShort = $("cfgPomoShort")?.value;
    const domLong = $("cfgPomoLong")?.value;
    const domEvery = $("cfgPomoEvery")?.value;
    const domRate = $("cfgPomoRate")?.value;

    const work = clamp(
      localPomo?.work ?? hostDefaults?.work ?? s.pomoWork ?? s.workMin ?? s.focusWorkMin ?? s.pomodoroWork ?? domWork,
      1,
      180,
      25
    );
    const short = clamp(
      localPomo?.short ?? hostDefaults?.short ?? s.pomoShort ?? s.shortMin ?? s.focusShortMin ?? s.pomodoroShort ?? domShort,
      1,
      60,
      5
    );
    const long = clamp(
      localPomo?.long ?? hostDefaults?.long ?? s.pomoLong ?? s.longMin ?? s.focusLongMin ?? s.pomodoroLong ?? domLong,
      1,
      120,
      15
    );
    const every = clamp(
      localPomo?.every ?? hostDefaults?.every ?? s.pomoEvery ?? s.longEvery ?? s.focusLongEvery ?? s.pomodoroEvery ?? domEvery,
      2,
      10,
      4
    );
    const autoBreak =
      typeof localPomo?.autoBreak === "boolean"
        ? localPomo.autoBreak
        : typeof s.autoStartBreak === "boolean"
        ? s.autoStartBreak
        : true; // Default ON: 25m focus -> 5m break automatically
    // Auto-start next section is permanently disabled (winning theory requires manual start)
    const autoNextFocus = false;

    const rateRaw = Number(hostDefaults?.rate ?? s.pomoRate ?? s.focusRate ?? s.pointsPerSecond ?? domRate);

    return {
      work,
      short,
      long,
      every,
      autoBreak,
      autoNextFocus,
      sound: isMainTimerSoundEnabled(),
      vibration: isMainTimerVibrationEnabled(),
      rate: Number.isFinite(rateRaw) && rateRaw > 0 ? rateRaw : 0.02,
    };
  }

  function syncCreateFormWithMainTimerDefaults(force = false) {
    if (createFormGoalTouched && !force) return;
    const defaults = getPomoDefaults();
    createForm.goalUnit = "min";
    createForm.goalValue = defaults.work;
  }

  function syncMainProfilePhotoSilently() {
    const host = getHostProfileInfo();
    if (!playerProfile || !uid || !db) return;
    const nextPhoto = host.photoUrl || "";
    if ((playerProfile.photoUrl || "") !== nextPhoto) {
      playerProfile.photoUrl = nextPhoto;
      playerProfile.avatarId = "";
      playerProfile.avatarUrl = "";
      update(ref(db, "users/" + uid + "/playerProfile"), {
        photoUrl: nextPhoto,
        avatarId: "",
        avatarUrl: "",
        updatedAt: nowMs(),
      }).catch(() => {});
      Object.entries(allChallenges).forEach(([code, ch]) => {
        if (ch && ch.members?.[uid] && !["completed", "draw", "failed", "cancelled"].includes(ch.status)) {
          update(ref(db, "challenges/" + code + "/members/" + uid), {
            photoUrl: nextPhoto,
            avatarId: "",
            avatarUrl: "",
          }).catch(() => {});
        }
      });
    }
  }

  function getEffectiveWorkMinutes(ch, task) {
    const defaults = getPomoDefaults();
    const defaultWork = Math.max(1, Number(task?.focus?.workMin) || Number(defaults.work) || 25);
    const goalMin = Math.max(1, Number(ch?.goalMinutes ?? ch?.goal ?? defaultWork));
    return Math.min(defaultWork, goalMin);
  }

  /**
   * Computes a member's valid elapsed focus milliseconds.
   * CRITICAL: Caps any active work segment by `workEndAt` (or `workMin * 60000`)
   * so background sleep / tab throttling NEVER jumps past a 25m focus section
   * and falsely auto-ends a 30m battle without triggering the 5m break!
   */
  function getValidElapsedMs(member, goalMs) {
    if (!member) return 0;
    let base = Math.max(0, Number(member.elapsedMs || 0));
    const isWorkPhase = !member.phase || member.phase === "work";
    if (member.runningSince && !member.finishedAt && isWorkPhase) {
      const defaults = getPomoDefaults();
      const maxSectionMs = Math.max(1, Number(defaults.work || 25)) * 60000;
      const startTs = Number(member.runningSince);
      const capTs = member.workEndAt
        ? Math.max(startTs, Number(member.workEndAt))
        : startTs + maxSectionMs;
      const effectiveNow = Math.min(nowMs(), capTs);
      base += Math.max(0, effectiveNow - startTs);
    }
    if (goalMs && goalMs > 0) {
      return Math.min(goalMs, base);
    }
    return base;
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

  function fmtHistoryDate(ts) {
    if (!ts) return "Recent Match";
    try {
      const d = new Date(Number(ts));
      const dateStr = d.toLocaleDateString("en-US", { month: "short", day: "2-digit", year: "numeric" });
      const timeStr = d.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: true });
      return `${dateStr} • ${timeStr}`;
    } catch (_) {
      return "Completed";
    }
  }

  function fmtScoreNum(val) {
    const n = Math.round((Number(val) || 0) * 10) / 10;
    return n % 1 === 0 ? String(n) : n.toFixed(1);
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
    if (rem === 0) return hrs + " hr";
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

  function getBattleMode(ch) {
    return ch?.mode === "minitasks" ? "minitasks" : "timer";
  }

  function getMyDisplayName() {
    return safe(playerProfile?.name || $("challengePlayerName")?.value || state()?.profile?.name || "Player");
  }

  function permHint(e) {
    const m = String((e && e.message) || e);
    return /permission[_ ]denied/i.test(m)
      ? m + " — check Firebase Realtime Database rules."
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

  function pushBattleNotification(title, body, type = "info") {
    try {
      const s = state();
      if (s) {
        s.notifications = Array.isArray(s.notifications) ? s.notifications : [];
        s.notifications.unshift({
          id: "battle_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6),
          title: String(title || "Focus Battle"),
          message: String(body || ""),
          text: String(body || ""),
          type,
          read: false,
          createdAt: Date.now(),
          time: "Just now",
        });
        if (s.notifications.length > 50) s.notifications.length = 50;
        save();
        if (typeof window.renderNotifications === "function") window.renderNotifications();
        syncNotificationBadge();
      }
    } catch (_) {}
    notifyToast(`${title}: ${body}`, type === "error" ? "error" : "success");
  }

  function notifyToast(msg, type = "info") {
    if (typeof window.showToast === "function") {
      window.showToast(msg, type);
    }
    let stack = $("tkaToastStack");
    if (!stack) {
      stack = document.createElement("div");
      stack.id = "tkaToastStack";
      stack.className = "tka-toast-stack";
      document.body.appendChild(stack);
    }
    const item = document.createElement("div");
    item.className =
      "tka-toast " + (type === "success" ? "ok" : type === "error" || type === "penalty" ? "err" : "info");
    item.innerHTML = `<i class="fa-solid ${
      type === "success" ? "fa-circle-check" : type === "error" || type === "penalty" ? "fa-circle-exclamation" : "fa-bolt"
    }" style="margin-right:6px;"></i><span>${esc(msg)}</span>`;
    stack.appendChild(item);
    setTimeout(() => {
      item.style.opacity = "0";
      setTimeout(() => item.remove(), 250);
    }, 3200);
  }

  window.taskoraShowErrorPopup = (msg, title = "Action Required") => {
    ensureArenaOverlays();
    const modal = $("tkaErrorPopupModal");
    if ($("tkaErrorPopupTitle")) $("tkaErrorPopupTitle").textContent = title;
    if ($("tkaErrorPopupMsg")) $("tkaErrorPopupMsg").textContent = String(msg || "Something went wrong.");
    if (modal) {
      modal.classList.remove("hidden");
      modal.classList.add("active");
      syncBodyScrollLock();
    }
  };

  window.taskoraCloseErrorPopup = () => {
    const modal = $("tkaErrorPopupModal");
    if (modal) {
      modal.classList.add("hidden");
      modal.classList.remove("active");
      syncBodyScrollLock();
    }
  };

  function showError(msg, title = "Notice") {
    console.warn("[Taskora challenge]", msg);
    setStatusMessage(msg);
    window.taskoraShowErrorPopup(msg, title);
  }

  function remember(code) {
    myCodes.add(code);
    try {
      localStorage.setItem("taskora_challenge_codes", JSON.stringify([...myCodes]));
    } catch (_) {}
  }

  async function indexCode(code) {
    remember(code);
    if (!db || !uid) return;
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
     AVATAR HELPERS (MAIN PROFILE PICTURE + CYAN VS CRIMSON DUEL FRAMES)
     ========================================================================== */

  function duelAvatarHTML(name, ringColor = "cyan", sizePx = 56, avatarOpt = null, showCrown = false) {
    const initials = (String(name || "P").trim().slice(0, 2) || "P").toUpperCase();
    const isMe = avatarOpt === playerProfile || (avatarOpt?.uid && avatarOpt.uid === uid);
    const liveHostPhoto = isMe ? getHostProfileInfo().photoUrl : "";
    const imgSrc = liveHostPhoto || avatarOpt?.photoUrl || avatarOpt?.avatarUrl || "";

    return `
      <div class="tka-duel-ring ${ringColor}" style="width:${sizePx}px;height:${sizePx}px;">
        ${showCrown ? `<div class="tka-winner-crown">${miniCrownBadgeSVG()}</div>` : ""}
        <div class="tka-duel-inner" style="font-size:${Math.round(sizePx * 0.3)}px;">
          ${
            imgSrc
              ? `<img src="${esc(imgSrc)}" alt="${esc(name || "Player")}" loading="lazy" onerror="this.style.display='none';this.parentNode.textContent='${escJsAttr(initials)}'" />`
              : esc(initials)
          }
        </div>
      </div>
    `;
  }

  function applyDuelAvatarToElement(el, name, avatarOpt = null) {
    if (!el) return;
    const initials = (String(name || "P").trim().slice(0, 2) || "P").toUpperCase();
    const isMe = avatarOpt === playerProfile || (avatarOpt?.uid && avatarOpt.uid === uid);
    const liveHostPhoto = isMe ? getHostProfileInfo().photoUrl : "";
    const imgSrc = liveHostPhoto || avatarOpt?.photoUrl || avatarOpt?.avatarUrl || "";
    el.innerHTML = imgSrc
      ? `<img src="${esc(imgSrc)}" alt="${esc(name || "Player")}" onerror="this.style.display='none';this.parentNode.textContent='${escJsAttr(initials)}'" />`
      : esc(initials);
  }

  /* ==========================================================================
     ARENA SHELL, FOCUS BATTLE DOM & NORMAL POMODORO SETTINGS MODAL
     ========================================================================== */

  function ensureArenaOverlays() {
    injectArenaStyles();

    if (!$("tkaFullArena")) {
      const full = document.createElement("div");
      full.id = "tkaFullArena";
      full.innerHTML = `
        <header class="tka-topbar">
          <div class="tka-topbar-inner">
            <div class="tka-topbar-left" id="tkaTopbarLeft">
              <button type="button" class="tka-icon-btn" onclick="taskoraHandleHeaderBack()" aria-label="Back">
                <i class="fa-solid fa-chevron-left" style="font-size:13px;"></i>
              </button>
              <h1 id="tkaHeaderTitle" style="font-size:17px;font-weight:800;color:#ffffff;margin:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">Focus Battles</h1>
            </div>
            <div class="tka-topbar-right">
              <div style="display:inline-flex;align-items:center;gap:5px;padding:5px 10px;border-radius:999px;background:rgba(251,191,36,0.15);border:1px solid rgba(251,191,36,0.35);color:#fbbf24;font-size:11.5px;font-weight:800;">
                <i class="fa-solid fa-coins" style="font-size:11px;"></i>
                <span id="tkaHeaderBalance" class="tka-mono">0</span>
              </div>
              <button type="button" id="tkaTopProfileBtn" onclick="taskoraEditPlayerName()" style="background:transparent;border:none;padding:0;cursor:pointer;display:inline-flex;" title="Edit Fighter Name &amp; Profile Picture">
                <div id="tkaTopProfileAvatar"></div>
              </button>
            </div>
          </div>
        </header>

        <main id="tkaFullArenaBody" class="tka-arena-body"></main>

        <nav class="tka-bottom-dock" aria-label="Arena Navigation">
          <div class="tka-bottom-dock-inner">
            <button type="button" data-dock="lobby" class="tka-dock-item active" onclick="taskoraSetArenaView('lobby')">
              <i class="fa-solid fa-house"></i>
              <span>Home</span>
            </button>
            <button type="button" data-dock="history" class="tka-dock-item" onclick="taskoraSetArenaView('history')">
              <i class="fa-solid fa-chart-simple"></i>
              <span>History</span>
            </button>
            <button type="button" data-dock="find" class="tka-dock-item" onclick="taskoraSetArenaView('find')">
              <i class="fa-solid fa-trophy"></i>
              <span>Battles</span>
            </button>
          </div>
        </nav>
      `;
      document.body.appendChild(full);
    }

    let timerScreen = $("battleTimerScreen");
    if (!timerScreen) {
      timerScreen = document.createElement("div");
      timerScreen.id = "battleTimerScreen";
      document.body.appendChild(timerScreen);
    }
    if (!timerScreen.classList.contains("tka-upgraded-v31")) {
      timerScreen.classList.add("tka-upgraded", "tka-upgraded-v31");
          <!-- ACTIVE FOCUS / BREAK VIEW -->
          <div id="battleActiveFocusView">
            <!-- EMERALD-GLOWING CIRCULAR TIMER RING -->
            <div id="battleRingBox" class="tka-emerald-ring-wrap">
              <svg viewBox="0 0 120 120" style="width:100%;height:100%;transform:rotate(-90deg);">
                <defs>
                  <linearGradient id="tkaRingEmerald" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stop-color="#34d399" />
                    <stop offset="55%" stop-color="#10b981" />
                    <stop offset="100%" stop-color="#38bdf8" />
                  </linearGradient>
                  <linearGradient id="tkaRingBreak" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stop-color="#fbbf24" />
                    <stop offset="100%" stop-color="#f59e0b" />
                  </linearGradient>
                </defs>
                <circle cx="60" cy="60" r="51" fill="rgba(13, 10, 38, 0.72)" stroke="rgba(255,255,255,0.12)" stroke-width="7.5" />
                <circle
                  id="battleTimerRingProgress"
                  cx="60"
                  cy="60"
                  r="51"
                  fill="none"
                  stroke="url(#tkaRingEmerald)"
                  stroke-width="7.5"
                  stroke-linecap="round"
                  style="transition:stroke-dashoffset 0.35s linear;"
                />
              </svg>
              <div style="position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:12px;">
                <div id="battleTimerClock" class="tka-mono" style="font-size:38px;font-weight:900;color:#ffffff;letter-spacing:-0.02em;line-height:1;">25:00</div>
                <div id="battlePomodoroPhase" style="font-size:12px;font-weight:700;color:#cbd5e1;margin-top:6px;">Focus Time</div>
                <button id="battleTimerToggle" type="button" class="tka-ring-center-btn" onclick="taskoraToggleBattleTimer()" aria-label="Start or Pause Focus">
                  <i class="fa-solid fa-play"></i>
                </button>
              </div>
            </div>

            <!-- POMODORO CONTROLS -->
            <div style="display:flex;align-items:center;justify-content:center;gap:10px;margin-bottom:10px;">
              <button id="battleSkipBtn" type="button" class="tka-btn tka-btn-ghost" style="min-height:36px;padding:6px 14px;font-size:11.5px;" onclick="taskoraBattleSkip()">
                <i class="fa-solid fa-mug-hot"></i><span>Break</span>
              </button>
              <span id="battlePomodoroSession" class="tka-mono" style="font-size:11.5px;font-weight:800;color:#c4b5fd;padding:6px 12px;border-radius:999px;background:rgba(255,255,255,0.06);">1 / 4</span>
              <button id="battleRestartBtn" type="button" class="tka-btn tka-btn-ghost" style="min-height:36px;padding:6px 14px;font-size:11.5px;" onclick="taskoraBattleRestart()" title="Reset Section">
                <i class="fa-solid fa-rotate-left"></i><span>Reset</span>
              </button>
            </div>

            <!-- STAY FOCUSED / SECTION STATUS PILL -->
            <div id="battleTelemetryPill" class="tka-stay-focused-pill" style="margin-bottom:10px;">
              <span id="battleTelemetryIcon" style="font-size:15px;">💡</span>
              <span id="battleTelemetryText">Stay focused! 💪</span>
            </div>
          </div>

          <!-- WAITING FOR RIVAL SCREEN (SHOWN AFTER YOU FINISH YOUR GOAL) -->
          <div id="battleWaitingRivalView" class="tka-waiting-rival-panel tka-hidden">
            <div style="display:inline-flex;align-items:center;gap:6px;padding:4px 12px;border-radius:999px;background:rgba(52,211,153,0.18);border:1px solid rgba(52,211,153,0.45);color:#6ee7b7;font-size:11px;font-weight:800;margin-bottom:10px;">
              <i class="fa-solid fa-circle-check"></i>
              <span>Goal Completed!</span>
            </div>

            <div class="tka-neon-spinner" style="margin:6px auto 12px;"></div>

            <h2 id="battleWaitTitle" style="font-size:18px;font-weight:900;color:#ffffff;margin:0 0 4px;">Waiting for Rival…</h2>
            <p id="battleWaitSub" style="font-size:12px;color:#c4b5fd;margin:0 0 14px;line-height:1.4;">
              Results will calculate automatically once your rival finishes or the deadline ends.
            </p>

            <div class="tka-subcard" style="padding:10px 12px;text-align:left;margin-bottom:12px;">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
                <span id="battleWaitRivalName" style="font-size:12px;font-weight:800;color:#ffffff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">Rival Progress</span>
                <span id="battleWaitRivalLabel" class="tka-mono" style="font-size:11px;font-weight:800;color:#fde68a;white-space:nowrap;">00:00 / 25:00</span>
              </div>
              <div class="tka-progress-track">
                <div id="battleWaitRivalBar" class="tka-progress-fill"></div>
              </div>
            </div>

            <div style="display:flex;align-items:center;justify-content:center;gap:6px;font-size:11.5px;font-weight:800;color:#cbd5e1;margin-bottom:12px;">
              <i class="fa-solid fa-hourglass-half" style="color:#fbbf24;"></i>
              <span>Deadline Remaining:</span>
              <strong id="battleWaitDeadline" class="tka-mono" style="color:#fbbf24;">--:--</strong>
            </div>

            <button type="button" class="tka-btn tka-btn-purple-outline" style="width:100%;min-height:40px;font-size:12.5px;" onclick="taskoraCloseBattleTimer()">
              <i class="fa-solid fa-house"></i>
              <span>Back to Home While Waiting</span>
            </button>
          </div>

          <!-- SHARED CHECKLIST, BREAK CHAT & META STRIP (POOL / GOAL LEFT / DEADLINE) -->
          <div>
            <div id="battlePrivateChecklistBox" class="tka-hidden" style="margin-bottom:10px;"></div>

            <!-- BREAK-ONLY BATTLE CHAT -->
            <div id="battleChatBox" class="tka-chat-card">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
                <span style="font-size:11px;font-weight:800;color:#e2e8f0;display:inline-flex;align-items:center;gap:6px;">
                  <i class="fa-solid fa-comments" style="color:#fbbf24;"></i> Break Chat
                </span>
                <span id="battleChatLockBadge" class="tka-mono" style="font-size:10px;font-weight:800;padding:2px 8px;border-radius:999px;background:rgba(244,63,94,0.18);border:1px solid rgba(244,63,94,0.35);color:#fda4af;">
                  <i class="fa-solid fa-lock" style="margin-right:4px;"></i>LOCKED (FOCUS)
                </span>
              </div>

              <div id="battleChatMessages" class="tka-chat-feed tka-hidden"></div>

              <form onsubmit="event.preventDefault();taskoraSendBattleChat();" style="display:flex;align-items:center;gap:6px;margin-top:8px;">
                <input
                  id="battleChatInput"
                  type="text"
                  maxlength="160"
                  disabled
                  placeholder="Chat unlocks during Break…"
                  class="tka-input"
                  style="padding:7px 11px;font-size:12px;border-radius:12px;"
                />
                <button
                  id="battleChatSendBtn"
                  type="submit"
                  disabled
                  class="tka-btn tka-btn-gold"
                  style="min-height:34px;padding:6px 13px;font-size:11.5px;border-radius:12px;flex-shrink:0;"
                >
                  Send
                </button>
              </form>
            </div>

            <div class="tka-timer-meta-grid">
              <div class="tka-timer-meta-item">
                <span class="tka-timer-meta-label">Pool</span>
                <span class="tka-timer-meta-val tka-mono" style="color:#fbbf24;"><span id="battleTimerStake">0</span> PTS</span>
              </div>
              <div class="tka-timer-meta-item">
                <span class="tka-timer-meta-label">Goal Left</span>
                <span id="battleTimerGoalLeft" class="tka-timer-meta-val tka-mono">--:--</span>
              </div>
              <div class="tka-timer-meta-item">
                <span class="tka-timer-meta-label">Deadline</span>
                <span id="battleTimerDeadline" class="tka-timer-meta-val tka-mono">--:--</span>
              </div>
            </div>
          </div>
        </div>
      `;
    }

    if (!$("battlePomoSettingsModal")) {
      const psModal = document.createElement("div");
      psModal.id = "battlePomoSettingsModal";
      psModal.innerHTML = `<div id="battlePomoSettingsContent" class="tka-panel" style="width:100%;max-width:370px;padding:18px 18px 16px;"></div>`;
      psModal.addEventListener("click", (ev) => {
        if (ev.target === psModal) window.taskoraClosePomoSettingsModal();
      });
      document.body.appendChild(psModal);
    }

    let resultModal = $("battleResultModal");
    if (!resultModal) {
      resultModal = document.createElement("div");
      resultModal.id = "battleResultModal";
      document.body.appendChild(resultModal);
    }
    if (!resultModal.classList.contains("tka-upgraded")) {
      resultModal.classList.add("tka-upgraded");
      resultModal.innerHTML = `
        <div style="width:100%;max-width:390px;text-align:center;">
          <div id="battleResultBanner"></div>
          <div id="battleResultComparison" style="margin:8px 0 14px;"></div>
          <p id="battleResultText" style="font-size:12px;color:#cbd5e1;margin:0 0 14px;"></p>
          <div style="display:flex;flex-direction:column;gap:10px;">
            <button id="battleClaimButton" type="button" class="tka-btn tka-btn-gold" style="width:100%;" onclick="taskoraClaimPrize()">
              <i class="fa-solid fa-coins"></i> Claim Prize
            </button>
            <button type="button" class="tka-btn tka-btn-gold" style="width:100%;" onclick="taskoraOpenHistoryFromResult()">
              <i class="fa-solid fa-chart-simple"></i> View History
            </button>
            <button type="button" class="tka-btn tka-btn-purple-outline" style="width:100%;" onclick="taskoraCloseResult()">
              <i class="fa-solid fa-house"></i> Back to Home
            </button>
          </div>
        </div>
      `;
    }

    if (!$("tkaConfirmCancelModal")) {
      const cancelModal = document.createElement("div");
      cancelModal.id = "tkaConfirmCancelModal";
      cancelModal.innerHTML = `
        <div class="tka-panel" style="width:100%;max-width:340px;padding:20px;text-align:center;">
          <div style="width:46px;height:46px;border-radius:50%;background:rgba(244,63,94,0.18);border:1px solid rgba(244,63,94,0.4);color:#fb7185;display:inline-flex;align-items:center;justify-content:center;font-size:18px;margin-bottom:12px;">
            <i class="fa-solid fa-triangle-exclamation"></i>
          </div>
          <div id="tkaConfirmTitle" style="font-size:17px;font-weight:800;color:#ffffff;">Cancel Battle?</div>
          <p id="tkaConfirmDesc" style="font-size:12.5px;color:#cbd5e1;margin:8px 0 18px;line-height:1.45;"></p>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
            <button id="tkaConfirmNo" type="button" class="tka-btn tka-btn-ghost" style="min-height:42px;">Keep</button>
            <button id="tkaConfirmYes" type="button" class="tka-btn tka-btn-coral" style="min-height:42px;">Confirm</button>
          </div>
        </div>
      `;
      document.body.appendChild(cancelModal);
    }

    if (!$("tkaErrorPopupModal")) {
      const errModal = document.createElement("div");
      errModal.id = "tkaErrorPopupModal";
      errModal.innerHTML = `
        <div class="tka-panel" style="width:100%;max-width:340px;padding:20px;text-align:center;">
          <div style="width:46px;height:46px;border-radius:50%;background:rgba(251,191,36,0.18);border:1px solid rgba(251,191,36,0.4);color:#fbbf24;display:inline-flex;align-items:center;justify-content:center;font-size:19px;margin-bottom:12px;">
            <i class="fa-solid fa-circle-exclamation"></i>
          </div>
          <div id="tkaErrorPopupTitle" style="font-size:17px;font-weight:800;color:#ffffff;">Notice</div>
          <p id="tkaErrorPopupMsg" style="font-size:12.5px;color:#e2e8f0;margin:8px 0 18px;line-height:1.45;"></p>
          <button type="button" class="tka-btn tka-btn-gold" style="width:100%;min-height:44px;" onclick="taskoraCloseErrorPopup()">Got It</button>
        </div>
      `;
      errModal.addEventListener("click", (ev) => {
        if (ev.target === errModal) window.taskoraCloseErrorPopup();
      });
      document.body.appendChild(errModal);
    }

    if (!$("chPointsModal")) {
      const pm = document.createElement("div");
      pm.id = "chPointsModal";
      pm.className = "tka-modal-backdrop hidden";
      pm.innerHTML = `
        <div class="tka-panel" style="width:100%;max-width:340px;padding:20px;text-align:center;">
          <div style="width:46px;height:46px;border-radius:50%;background:rgba(251,191,36,0.18);border:1px solid rgba(251,191,36,0.4);color:#fbbf24;display:inline-flex;align-items:center;justify-content:center;font-size:19px;margin-bottom:12px;">
            <i class="fa-solid fa-coins"></i>
          </div>
          <div id="chPointsTitle" style="font-size:17px;font-weight:800;color:#ffffff;">Not Enough Points</div>
          <p id="chPointsMessage" style="font-size:12.5px;color:#cbd5e1;margin:6px 0 14px;"></p>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:16px;">
            <div class="tka-subcard" style="padding:10px;">
              <div style="font-size:10px;font-weight:700;color:#a5b4fc;">Balance</div>
              <div id="chPointsCurrent" class="tka-mono" style="font-size:16px;font-weight:800;color:#ffffff;margin-top:2px;">0</div>
            </div>
            <div class="tka-subcard" style="padding:10px;">
              <div style="font-size:10px;font-weight:700;color:#fbbf24;">Required</div>
              <div id="chPointsNeeded" class="tka-mono" style="font-size:16px;font-weight:800;color:#fbbf24;margin-top:2px;">0</div>
            </div>
          </div>
          <button type="button" class="tka-btn tka-btn-gold" style="width:100%;min-height:44px;" onclick="taskoraClosePointsModal()">Close</button>
        </div>
      `;
      document.body.appendChild(pm);
    }
  }

  /* ==========================================================================
     NORMAL POMODORO FOCUS TIMER SETTINGS MODAL CONTROLLER
     ========================================================================== */

  function renderPomoSettingsModalContent() {
    const host = $("battlePomoSettingsContent");
    if (!host || !pomoSettingsDraft) return;
    const d = pomoSettingsDraft;
    const isClassic = d.work === 25 && d.short === 5 && d.long === 15 && d.every === 4;
    const isDeep = d.work === 50 && d.short === 10 && d.long === 20 && d.every === 4;
    const isSprint = d.work === 15 && d.short === 3 && d.long === 10 && d.every === 4;

    host.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:12px;">
        <div style="display:flex;align-items:center;gap:9px;">
          <span style="width:34px;height:34px;border-radius:11px;background:rgba(56,189,248,0.16);border:1px solid rgba(56,189,248,0.35);color:#38bdf8;display:inline-flex;align-items:center;justify-content:center;font-size:15px;">
            <i class="fa-solid fa-stopwatch"></i>
          </span>
          <div>
            <h2 style="font-size:16px;font-weight:800;color:#ffffff;margin:0;">Pomodoro Settings</h2>
            <div style="font-size:10.5px;color:#a5b4fc;">Focus sessions &amp; automatic breaks</div>
          </div>
        </div>
        <button type="button" class="tka-icon-btn" style="width:32px;height:32px;" onclick="taskoraClosePomoSettingsModal()" aria-label="Close">
          <i class="fa-solid fa-xmark" style="font-size:12px;"></i>
        </button>
      </div>

      <!-- QUICK PRESETS -->
      <div class="tka-preset-row">
        <button type="button" class="tka-preset-btn ${isClassic ? "active" : ""}" onclick="taskoraApplyPomoPreset(25,5,15,4)">
          Classic<br/><span class="tka-mono" style="opacity:0.85;">25 / 5</span>
        </button>
        <button type="button" class="tka-preset-btn ${isDeep ? "active" : ""}" onclick="taskoraApplyPomoPreset(50,10,20,4)">
          Deep<br/><span class="tka-mono" style="opacity:0.85;">50 / 10</span>
        </button>
        <button type="button" class="tka-preset-btn ${isSprint ? "active" : ""}" onclick="taskoraApplyPomoPreset(15,3,10,4)">
          Sprint<br/><span class="tka-mono" style="opacity:0.85;">15 / 3</span>
        </button>
      </div>

      <!-- DURATION STEPPERS -->
      <div class="tka-subcard" style="padding:2px 12px;margin-bottom:10px;">
        <div class="tka-setting-row">
          <span style="font-size:12.5px;font-weight:700;color:#ffffff;">Focus (min)</span>
          <div class="tka-stepper" style="gap:5px;">
            <button type="button" class="tka-stepper-btn" onclick="taskoraStepPomoDraft('work', -5)">−</button>
            <input type="number" min="1" max="180" value="${d.work}" onchange="taskoraSetPomoDraft('work', this.value)" class="tka-mono" style="width:44px;background:transparent;border:none;color:#fff;font-size:13.5px;font-weight:800;text-align:center;outline:none;" />
            <button type="button" class="tka-stepper-btn" onclick="taskoraStepPomoDraft('work', 5)">+</button>
          </div>
        </div>

        <div class="tka-setting-row">
          <span style="font-size:12.5px;font-weight:700;color:#ffffff;">Short Break (min)</span>
          <div class="tka-stepper" style="gap:5px;">
            <button type="button" class="tka-stepper-btn" onclick="taskoraStepPomoDraft('short', -1)">−</button>
            <input type="number" min="1" max="60" value="${d.short}" onchange="taskoraSetPomoDraft('short', this.value)" class="tka-mono" style="width:44px;background:transparent;border:none;color:#fff;font-size:13.5px;font-weight:800;text-align:center;outline:none;" />
            <button type="button" class="tka-stepper-btn" onclick="taskoraStepPomoDraft('short', 1)">+</button>
          </div>
        </div>

        <div class="tka-setting-row">
          <span style="font-size:12.5px;font-weight:700;color:#ffffff;">Long Break (min)</span>
          <div class="tka-stepper" style="gap:5px;">
            <button type="button" class="tka-stepper-btn" onclick="taskoraStepPomoDraft('long', -5)">−</button>
            <input type="number" min="1" max="120" value="${d.long}" onchange="taskoraSetPomoDraft('long', this.value)" class="tka-mono" style="width:44px;background:transparent;border:none;color:#fff;font-size:13.5px;font-weight:800;text-align:center;outline:none;" />
            <button type="button" class="tka-stepper-btn" onclick="taskoraStepPomoDraft('long', 5)">+</button>
          </div>
        </div>

        <div class="tka-setting-row">
          <span style="font-size:12.5px;font-weight:700;color:#ffffff;">Long Break Every</span>
          <div class="tka-stepper" style="gap:5px;">
            <button type="button" class="tka-stepper-btn" onclick="taskoraStepPomoDraft('every', -1)">−</button>
            <input type="number" min="2" max="10" value="${d.every}" onchange="taskoraSetPomoDraft('every', this.value)" class="tka-mono" style="width:44px;background:transparent;border:none;color:#fff;font-size:13.5px;font-weight:800;text-align:center;outline:none;" />
            <button type="button" class="tka-stepper-btn" onclick="taskoraStepPomoDraft('every', 1)">+</button>
          </div>
        </div>
      </div>

      <!-- AUTOMATION & FEEDBACK TOGGLES -->
      <div class="tka-subcard" style="padding:2px 12px;margin-bottom:10px;">
        <div class="tka-setting-row">
          <div>
            <div style="font-size:12.5px;font-weight:700;color:#ffffff;">Auto-start Break</div>
            <div style="font-size:10px;color:#a5b4fc;">Start break automatically after focus ends</div>
          </div>
          <button type="button" class="tka-switch ${d.autoBreak ? "on" : ""}" onclick="taskoraTogglePomoDraft('autoBreak')" aria-label="Auto-start Break">
            <span class="tka-switch-knob"></span>
          </button>
        </div>

        <div class="tka-setting-row">
          <span style="font-size:12.5px;font-weight:700;color:#ffffff;">Sound Alerts</span>
          <button type="button" class="tka-switch ${d.sound ? "on" : ""}" onclick="taskoraTogglePomoDraft('sound')" aria-label="Sound Alerts">
            <span class="tka-switch-knob"></span>
          </button>
        </div>

        <div class="tka-setting-row">
          <span style="font-size:12.5px;font-weight:700;color:#ffffff;">Vibration</span>
          <button type="button" class="tka-switch ${d.vibration ? "on" : ""}" onclick="taskoraTogglePomoDraft('vibration')" aria-label="Vibration">
            <span class="tka-switch-knob"></span>
          </button>
        </div>
      </div>

      <div class="tka-rule-note">
        <i class="fa-solid fa-trophy" style="color:#fbbf24;font-size:13px;flex-shrink:0;"></i>
        <span>Next focus section always stops after break — manual start required to win.</span>
      </div>

      <div style="display:grid;grid-template-columns:1fr 1.4fr;gap:8px;">
        <button type="button" class="tka-btn tka-btn-ghost" style="min-height:42px;font-size:13px;" onclick="taskoraClosePomoSettingsModal()">Cancel</button>
        <button type="button" class="tka-btn tka-btn-gold" style="min-height:42px;font-size:13px;" onclick="taskoraSavePomoSettingsModal()">Save Settings</button>
      </div>

      <div style="text-align:center;margin-top:9px;">
        <button type="button" onclick="taskoraOpenMainTimerSettingsFromArena()" style="background:transparent;border:none;color:#93c5fd;font-size:11px;font-weight:700;cursor:pointer;text-decoration:underline;">
          Open Main Taskora Settings
        </button>
      </div>
    `;
  }

  window.taskoraOpenPomoSettingsModal = () => {
    ensureArenaOverlays();
    const cur = getPomoDefaults();
    pomoSettingsDraft = {
      work: cur.work,
      short: cur.short,
      long: cur.long,
      every: cur.every,
      autoBreak: cur.autoBreak,
      sound: cur.sound,
      vibration: cur.vibration,
    };
    renderPomoSettingsModalContent();
    $("battlePomoSettingsModal")?.classList.add("active");
    playTacticalSfx("click");
    syncBodyScrollLock();
  };

  window.taskoraClosePomoSettingsModal = () => {
    $("battlePomoSettingsModal")?.classList.remove("active");
    pomoSettingsDraft = null;
    syncBodyScrollLock();
  };

  window.taskoraApplyPomoPreset = (work, short, long, every) => {
    if (!pomoSettingsDraft) return;
    pomoSettingsDraft.work = work;
    pomoSettingsDraft.short = short;
    pomoSettingsDraft.long = long;
    pomoSettingsDraft.every = every;
    playTacticalSfx("click");
    renderPomoSettingsModalContent();
  };

  window.taskoraStepPomoDraft = (key, delta) => {
    if (!pomoSettingsDraft) return;
    const ranges = {
      work: [1, 180],
      short: [1, 60],
      long: [1, 120],
      every: [2, 10],
    };
    const [min, max] = ranges[key] || [1, 180];
    pomoSettingsDraft[key] = Math.max(min, Math.min(max, Math.round(Number(pomoSettingsDraft[key] || min) + delta)));
    playTacticalSfx("click");
    renderPomoSettingsModalContent();
  };

  window.taskoraSetPomoDraft = (key, val) => {
    if (!pomoSettingsDraft) return;
    const ranges = {
      work: [1, 180],
      short: [1, 60],
      long: [1, 120],
      every: [2, 10],
    };
    const [min, max] = ranges[key] || [1, 180];
    const n = Math.round(Number(val));
    pomoSettingsDraft[key] = Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : min;
    renderPomoSettingsModalContent();
  };

  window.taskoraTogglePomoDraft = (key) => {
    if (!pomoSettingsDraft || key === "autoNextFocus") return;
    pomoSettingsDraft[key] = !pomoSettingsDraft[key];
    playTacticalSfx("click");
    renderPomoSettingsModalContent();
  };

  window.taskoraSavePomoSettingsModal = () => {
    if (!pomoSettingsDraft) return;
    const saved = {
      work: Math.max(1, Math.min(180, Math.round(Number(pomoSettingsDraft.work) || 25))),
      short: Math.max(1, Math.min(60, Math.round(Number(pomoSettingsDraft.short) || 5))),
      long: Math.max(1, Math.min(120, Math.round(Number(pomoSettingsDraft.long) || 15))),
      every: Math.max(2, Math.min(10, Math.round(Number(pomoSettingsDraft.every) || 4))),
      autoBreak: Boolean(pomoSettingsDraft.autoBreak),
      autoNextFocus: false,
      sound: Boolean(pomoSettingsDraft.sound),
      vibration: Boolean(pomoSettingsDraft.vibration),
    };

    writeLocalPomoSettings(saved);
    battleSoundEnabled = saved.sound;
    localStorage.setItem("taskora_battle_sfx", battleSoundEnabled ? "on" : "off");

    // Mirror into host Taskora state.settings & DOM inputs when present
    try {
      const s = state();
      if (s && s.settings && typeof s.settings === "object") {
        s.settings.pomoWork = saved.work;
        s.settings.workMin = saved.work;
        s.settings.pomoShort = saved.short;
        s.settings.shortMin = saved.short;
        s.settings.pomoLong = saved.long;
        s.settings.longMin = saved.long;
        s.settings.pomoEvery = saved.every;
        s.settings.longEvery = saved.every;
        s.settings.autoStartBreak = saved.autoBreak;
        s.settings.autoStartWork = false;
        s.settings.sound = saved.sound;
        s.settings.vibration = saved.vibration;
        save();
      }
      if ($("cfgPomoWork")) $("cfgPomoWork").value = saved.work;
      if ($("cfgPomoShort")) $("cfgPomoShort").value = saved.short;
      if ($("cfgPomoLong")) $("cfgPomoLong").value = saved.long;
      if ($("cfgPomoEvery")) $("cfgPomoEvery").value = saved.every;
    } catch (_) {}

    let isCurrentlyRunning = false;
    if (activeCode && allChallenges[activeCode]) {
      const ch = allChallenges[activeCode];
      const me = ch.members?.[uid];
      const ctx = ensureBattlePomodoro(activeCode, ch);
      if (ctx) {
        const { task, timer } = ctx;
        const f = task.focus;
        const goalMs = Number(ch.goalMinutes ?? ch.goal ?? saved.work) * 60000;
        const myElapsed = getValidElapsedMs(me, goalMs);
        const remGoalSec = Math.max(1, Math.ceil(Math.max(1000, goalMs - myElapsed) / 1000));
        isCurrentlyRunning = Boolean(me?.runningSince || timer.running);

        f.shortMin = saved.short;
        f.longMin = saved.long;
        f.longEvery = saved.every;

        if (!isCurrentlyRunning) {
          f.workMin = Math.min(saved.work, Math.max(1, Number(ch.goalMinutes ?? saved.work)));
          if (f.phase === "work" && !f.savedWorkRemainingSec) {
            f.remainingSec = Math.min(f.workMin * 60, remGoalSec);
          } else if (f.phase === "short") {
            f.remainingSec = saved.short * 60;
          } else if (f.phase === "long") {
            f.remainingSec = saved.long * 60;
          }
        }
      }
    }

    syncCreateFormWithMainTimerDefaults(false);
    window.taskoraClosePomoSettingsModal();
    render(true);
    updateBattleTimerUI();
    notifyToast(
      isCurrentlyRunning
        ? `Saved (${saved.work}m / ${saved.short}m) — applies next section`
        : `Pomodoro saved: ${saved.work}m focus · ${saved.short}m break`,
      "success"
    );
  };

  /* ==========================================================================
     FIREBASE TRANSACTION HELPER & LISTENERS
     ========================================================================== */

  async function runSafeTransaction(dbRef, updateFn) {
    let sawInitialNull = false;
    return runTransaction(dbRef, (cur) => {
      if (cur === null) {
        if (sawInitialNull) return;
        sawInitialNull = true;
        return null;
      }
      return updateFn(cur);
    });
  }

  function watchPrivateSelection(code) {
    if (!db || !uid || privateListeners[code]) return;
    const unsub = onValue(
      ref(db, "challenges/" + code + "/privateSelections/" + uid),
      (snap) => {
        if (snap.exists()) {
          myPrivateSelections[code] = snap.val();
        } else {
          delete myPrivateSelections[code];
        }
        if (activeCode === code) {
          updateBattleTimerUI();
        }
      },
      (err) => {
        console.warn("[Taskora privateSelections]", permHint(err));
      }
    );
    privateListeners[code] = unsub;
  }

  function watchBattleChat(code) {
    if (!db || !uid || chatListeners[code]) return;
    const unsub = onValue(
      ref(db, "challenges/" + code + "/chat"),
      (snap) => {
        const raw = snap.val() || {};
        const msgs = Object.values(raw)
          .filter((m) => m && m.text)
          .sort((a, b) => Number(a.createdAt || 0) - Number(b.createdAt || 0));
        const prevCount = lastChatCountByCode[code] || 0;
        battleChats[code] = msgs;
        lastChatCountByCode[code] = msgs.length;

        if (msgs.length > prevCount && prevCount > 0) {
          const newest = msgs[msgs.length - 1];
          if (newest && newest.uid !== uid) {
            playTacticalSfx("click");
          }
        }
        if (activeCode === code) {
          updateBattleTimerUI();
        }
      },
      (err) => {
        console.warn("[Taskora battleChat]", permHint(err));
      }
    );
    chatListeners[code] = unsub;
  }

  function watchCode(code) {
    if (!db) return Promise.resolve(false);
    if (listeners[code]) return listeners[code].ready;
    watchPrivateSelection(code);
    watchBattleChat(code);
    let done;
    const ready = new Promise((r) => {
      done = r;
    });
    const unsub = onValue(
      ref(db, "challenges/" + code),
      (snap) => {
        const ch = snap.val();
        if (ch) {
          const prev = prevChallengeStates[code];
          const previousStatus = prev?.status || allChallenges[code]?.status;
          ch.code = code;
          allChallenges[code] = ch;

          if (prev && prev.status === "open" && (ch.status === "ready" || ch.status === "active")) {
            const opp = Object.values(ch.members || {}).find((m) => m.uid !== uid);
            playTacticalSfx("engage");
            pushBattleNotification(
              "Rival Joined!",
              `${opp?.name || "Opponent"} joined "${ch.title || "Focus Battle"}".`,
              "success"
            );
          }

          if (
            prev &&
            prev.status === "active" &&
            ["completed", "draw", "failed"].includes(ch.status)
          ) {
            const myRes = ch.results?.[uid];
            const oppRes = Object.values(ch.results || {}).find((r) => r && r.uid !== uid);
            const scoreSummary =
              myRes && oppRes
                ? ` (${fmtScoreNum(myRes.totalBattleScore)} vs ${fmtScoreNum(oppRes.totalBattleScore)} PTS)`
                : "";
            const outcomeHeadline =
              ch.status === "draw"
                ? "Battle Draw!"
                : ch.winnerUid === uid
                ? "Battle Victory!"
                : "Battle Ended";
            playTacticalSfx(ch.winnerUid === uid ? "victory" : "defeat");
            pushBattleNotification(
              outcomeHeadline,
              `"${ch.title || "Focus Battle"}" finished${scoreSummary}.`,
              ch.winnerUid === uid ? "success" : "info"
            );
          }

          prevChallengeStates[code] = {
            status: ch.status,
            memberCount: Object.keys(ch.members || {}).length,
          };

          if (
            ch.status === "active" &&
            (previousStatus === "ready" || previousStatus === "open" || autoOpenTimerCode === code)
          ) {
            isChallengeOpen = true;
            activeCode = code;
            currentView = "match";
            autoOpenTimerCode = "";
            lastLeadState = null;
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
          if (ch.status === "active") {
            checkBattleCompletionOrDeadline(code, ch);
          }
          if (ch.status === "cancelled") {
            refundCancelledStake(code, ch);
          }
          if (ch.status === "draw") {
            refundDrawStake(code, ch);
          }
        } else {
          delete allChallenges[code];
          delete prevChallengeStates[code];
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
    if (privateListeners[code]) {
      try {
        privateListeners[code]();
      } catch (_) {}
      delete privateListeners[code];
    }
    if (chatListeners[code]) {
      try {
        chatListeners[code]();
      } catch (_) {}
      delete chatListeners[code];
    }
    delete allChallenges[code];
    delete myPrivateSelections[code];
    delete battleChats[code];
    delete lastChatCountByCode[code];
    delete prevChallengeStates[code];
  }

  async function checkBattleCompletionOrDeadline(code, ch) {
    if (!db || !ch || ch.status !== "active" || finalizePending.has(code)) return;
    const members = Object.values(ch.members || {});
    if (members.length < 2) return;

    const mode = getBattleMode(ch);
    const goalMs = Number(ch.goalMinutes || 30) * 60000;
    const deadlinePassed = !!(ch.endsAt && nowMs() >= Number(ch.endsAt));

    const me = ch.members?.[uid];
    if (me && !me.finishedAt) {
      const myValidMs = getValidElapsedMs(me, goalMs);
      if (myValidMs >= goalMs) {
        const myScoreObj = computeBattleScore(
          goalMs,
          Number(me.completedMiniTasksCount || 0),
          mode === "minitasks",
          false
        );
        await runSafeTransaction(ref(db, "challenges/" + code + "/members/" + uid), (cur) => {
          if (!cur || cur.finishedAt) return;
          cur.elapsedMs = goalMs;
          cur.runningSince = null;
          cur.workEndAt = null;
          cur.breakEndAt = null;
          cur.savedWorkRemainingSec = null;
          cur.savedBreakRemainingSec = null;
          cur.finishedAt = nowMs();
          cur.stage = "completed";
          cur.battleScore = myScoreObj.totalPoints;
          return cur;
        }).catch(() => {});
      }
    }

    const latestCh = allChallenges[code] || ch;
    const latestMembers = Object.values(latestCh.members || {});
    const anyFinished = latestMembers.some(
      (m) => !!m.finishedAt || getValidElapsedMs(m, goalMs) >= goalMs
    );
    const bothFinished = latestMembers.every(
      (m) => !!m.finishedAt || getValidElapsedMs(m, goalMs) >= goalMs
    );

    if (mode === "timer") {
      if (!anyFinished && !deadlinePassed) return;
    } else {
      if (!bothFinished && !deadlinePassed) return;
    }

    finalizePending.add(code);
    try {
      let revealedSelections = {};
      if (mode === "minitasks") {
        try {
          const privSnap = await get(ref(db, "challenges/" + code + "/privateSelections"));
          if (privSnap.exists()) {
            revealedSelections = privSnap.val() || {};
          }
        } catch (_) {
          if (myPrivateSelections[code]) {
            revealedSelections[uid] = myPrivateSelections[code];
          }
        }
      }

      await runSafeTransaction(ref(db, "challenges/" + code), (cur) => {
        if (!cur || cur.status !== "active") return;
        const curMembers = Object.values(cur.members || {});
        if (curMembers.length < 2) return;

        const curMode = getBattleMode(cur);
        const gMs = Number(cur.goalMinutes || 30) * 60000;
        const now = nowMs();
        const isDeadline = !!(cur.endsAt && now >= Number(cur.endsAt));
        const someoneFinished = curMembers.some(
          (m) => !!m.finishedAt || getValidElapsedMs(m, gMs) >= gMs
        );
        const everyoneFinished = curMembers.every(
          (m) => !!m.finishedAt || getValidElapsedMs(m, gMs) >= gMs
        );

        if (curMode === "timer" && !someoneFinished && !isDeadline) return;
        if (curMode === "minitasks" && !everyoneFinished && !isDeadline) return;

        const finishers = curMembers
          .filter((m) => !!m.finishedAt || getValidElapsedMs(m, gMs) >= gMs)
          .sort((a, b) => Number(a.finishedAt || now) - Number(b.finishedAt || now));
        const firstFinisherUid = finishers.length ? finishers[0].uid : null;

        const resultsSummary = {};
        curMembers.forEach((m) => {
          const validMs = getValidElapsedMs(m, gMs);
          cur.members[m.uid].elapsedMs = validMs;
          cur.members[m.uid].runningSince = null;
          cur.members[m.uid].workEndAt = null;
          cur.members[m.uid].breakEndAt = null;
          if (!cur.members[m.uid].finishedAt && validMs >= gMs) {
            cur.members[m.uid].finishedAt = now;
          }
          cur.members[m.uid].stage = validMs >= gMs ? "completed" : "ended";

          const priv = revealedSelections[m.uid] || {};
          const miniTasksList = Array.isArray(priv.miniTasks) ? priv.miniTasks : [];
          const uniqueCompletedIds = new Set(
            miniTasksList.filter((mt) => mt && mt.completed).map((mt) => String(mt.key || mt.id))
          );
          const completedCount =
            curMode === "minitasks"
              ? uniqueCompletedIds.size > 0
                ? uniqueCompletedIds.size
                : Number(m.completedMiniTasksCount || 0)
              : 0;
          const selectedCount =
            curMode === "minitasks"
              ? miniTasksList.length > 0
                ? miniTasksList.length
                : Number(m.selectedMiniTasksCount || completedCount)
              : 0;

          const gotFirstFinishBonus = curMode === "minitasks" && firstFinisherUid === m.uid;
          const scoreBreakdown = computeBattleScore(
            validMs,
            completedCount,
            curMode === "minitasks",
            gotFirstFinishBonus
          );
          cur.members[m.uid].battleScore = scoreBreakdown.totalPoints;

          resultsSummary[m.uid] = {
            uid: m.uid,
            name: m.name || "Player",
            avatarId: m.avatarId || "",
            avatarUrl: m.avatarUrl || "",
            photoUrl: m.photoUrl || "",
            validFocusMs: validMs,
            focusedMinutes: scoreBreakdown.focusMins,
            focusPoints: scoreBreakdown.focusPoints,
            selectedMiniTasksCount: selectedCount,
            completedMiniTasksCount: completedCount,
            miniTaskScore: scoreBreakdown.taskPoints,
            speedBonus: scoreBreakdown.speedBonus,
            finishedFirst: firstFinisherUid === m.uid,
            totalBattleScore: scoreBreakdown.totalPoints,
            finalScore: scoreBreakdown.totalPoints,
            projectName: priv.projectName || "",
            mainTaskTitle: priv.mainTaskTitle || "",
            miniTasks: miniTasksList,
          };
        });

        const [p1, p2] = curMembers;
        const r1 = resultsSummary[p1.uid];
        const r2 = resultsSummary[p2.uid];

        let isDraw = false;
        let winner = null;

        if (curMode === "timer") {
          if (firstFinisherUid) {
            winner = curMembers.find((m) => m.uid === firstFinisherUid) || p1;
          } else if (Math.abs(r1.totalBattleScore - r2.totalBattleScore) < 0.05) {
            isDraw = true;
          } else {
            winner = r1.totalBattleScore > r2.totalBattleScore ? p1 : p2;
          }
        } else {
          if (Math.abs(r1.totalBattleScore - r2.totalBattleScore) < 0.05) {
            isDraw = true;
          } else {
            winner = r1.totalBattleScore > r2.totalBattleScore ? p1 : p2;
          }
        }

        cur.results = resultsSummary;
        cur.endedAt = now;
        cur.resultReason =
          curMode === "timer" && firstFinisherUid
            ? "first_finish"
            : isDeadline && !everyoneFinished
            ? "deadline"
            : "completed";

        if (isDraw) {
          cur.status = "draw";
          cur.winnerUid = null;
          cur.winnerName = "Draw";
        } else {
          cur.status = "completed";
          cur.winnerUid = winner.uid;
          cur.winnerName = winner.name || "Player";
        }

        return cur;
      });
    } catch (e) {
      console.warn("[Taskora settle]", e);
    } finally {
      finalizePending.delete(code);
    }
  }

  async function payMyStake(code, ch) {
    if (!db || !uid) return;
    const me = ch?.members?.[uid];
    if (!me || me.stakePaid || stakePending.has(code)) return;
    stakePending.add(code);
    try {
      if (points() < Number(ch.stake)) {
        throw Error("Not enough points to pay your stake.");
      }
      const tx = await runSafeTransaction(ref(db, "challenges/" + code + "/members/" + uid), (cur) => {
        if (!cur || cur.stakePaid) return;
        cur.stakePaid = true;
        cur.stakePaidAt = nowMs();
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

  function installGitHubChallengeErrorInterceptor() {
    const isGitHubChallengeErrorText = (text) => {
      const s = String(text || "");
      return (
        /challenge code error/i.test(s) ||
        (/could not load the challenge code from github/i.test(s) && /unexpected token/i.test(s))
      );
    };

    const dismissHostModalIfAny = () => {
      const candidates = document.querySelectorAll(
        '[role="dialog"], .modal, .popup, .dialog, .alert-modal, .toast-modal, [id*="modal" i], [id*="popup" i], [id*="dialog" i]'
      );
      candidates.forEach((el) => {
        if (!el || el.id === "tkaFullArena" || el.closest?.("#tkaFullArena")) return;
        if (isGitHubChallengeErrorText(el.textContent || "")) {
          el.classList.add("hidden");
          el.classList.remove("active", "open", "show", "flex");
          if (el.style) el.style.display = "none";
        }
      });
    };

    const handleInterceptedError = () => {
      dismissHostModalIfAny();
      setStatusMessage("");
      isChallengeOpen = true;
      currentView = "lobby";
      render(true);
      syncBodyScrollLock();
    };

    const wrapErrorAlertFn = (fnName) => {
      const orig = window[fnName];
      if (typeof orig !== "function" || orig.__tkaWrapped) return;
      const wrapped = function (...args) {
        const combined = args.map((a) => (typeof a === "string" ? a : a?.message || a?.title || "")).join(" ");
        if (isGitHubChallengeErrorText(combined)) {
          handleInterceptedError();
          return;
        }
        return orig.apply(this, args);
      };
      wrapped.__tkaWrapped = true;
      window[fnName] = wrapped;
    };

    [
      "showErrorModal",
      "openErrorModal",
      "showChallengeCodeError",
      "handleChallengeError",
      "showPopup",
      "openPopup",
    ].forEach(wrapErrorAlertFn);

    try {
      const obs = new MutationObserver((mutations) => {
        for (const m of mutations) {
          for (const node of m.addedNodes || []) {
            if (node && node.nodeType === 1 && !node.closest?.("#tkaFullArena")) {
              if (isGitHubChallengeErrorText(node.textContent || "")) {
                handleInterceptedError();
                return;
              }
            }
          }
        }
      });
      if (document.body) {
        obs.observe(document.body, { childList: true, subtree: true });
      }
    } catch (_) {}
  }

  async function refundCancelledStake(code, ch) {
    if (!db || !uid) return;
    const me = ch?.members?.[uid];
    if (
      ch?.status !== "cancelled" ||
      !me?.stakePaid ||
      me.refundApplied ||
      stakePending.has("refund:" + code)
    )
      return;
    stakePending.add("refund:" + code);
    try {
      const tx = await runSafeTransaction(ref(db, "challenges/" + code + "/members/" + uid), (cur) => {
        if (!cur || !cur.stakePaid || cur.refundApplied) return;
        cur.refundApplied = true;
        cur.refundedAt = nowMs();
        return cur;
      });
      if (tx.committed) {
        changePoints(Number(ch.stake || 0));
        pushBattleNotification("Battle Cancelled", "Your stake has been refunded.", "info");
      }
    } catch (e) {
      console.warn("Challenge stake refund:", e.message);
    } finally {
      stakePending.delete("refund:" + code);
    }
  }

  async function refundDrawStake(code, ch) {
    if (!db || !uid) return;
    const me = ch?.members?.[uid];
    if (
      ch?.status !== "draw" ||
      !me?.stakePaid ||
      me.refundApplied ||
      stakePending.has("draw:" + code)
    )
      return;
    stakePending.add("draw:" + code);
    try {
      const tx = await runSafeTransaction(ref(db, "challenges/" + code + "/members/" + uid), (cur) => {
        if (!cur || !cur.stakePaid || cur.refundApplied) return;
        cur.refundApplied = true;
        cur.refundedAt = nowMs();
        return cur;
      });
      if (tx.committed) {
        me.refundApplied = true;
        changePoints(Number(ch.stake || 0));
        pushBattleNotification("Battle Draw!", "Equal points! Stake refunded.", "info");
      }
    } catch (e) {
      console.warn("Draw stake refund:", e.message);
    } finally {
      stakePending.delete("draw:" + code);
    }
  }

  async function autoStartReadyChallenge(code) {
    if (!db) return;
    try {
      await runSafeTransaction(ref(db, "challenges/" + code), (cur) => {
        if (
          !cur ||
          cur.status !== "ready" ||
          Object.keys(cur.members || {}).length !== 2 ||
          !Object.values(cur.members || {}).every((m) => m.stakePaid === true)
        ) {
          return;
        }
        cur.status = "active";
        cur.startedAt = nowMs();
        cur.endsAt = cur.startedAt + getChallengeDeadlineMs(cur);
        Object.keys(cur.members).forEach((memberUid) => {
          cur.members[memberUid].stage = "waiting";
          cur.members[memberUid].selectionsLocked = true;
        });
        return cur;
      });
    } catch (e) {
      showError("Could not start battle: " + permHint(e));
    }
  }

  function watchAll() {
    if (!db || !uid) return;
    myCodes.forEach(watchCode);
    onValue(
      ref(db, "users/" + uid + "/challengeCodes"),
      (snap) => {
        Object.keys(snap.val() || {}).forEach((c) => {
          remember(c);
          watchCode(c);
        });
      },
      (err) => showError("Cannot read challenge list: " + permHint(err))
    );
    onValue(
      ref(db, "publicChallenges"),
      (snap) => {
        publicChallenges = snap.val() || {};
        renderPublicChallenges();
        if (currentView === "find") render();
      },
      (err) => showError("Cannot load open battles: " + permHint(err))
    );
  }

  /* ==========================================================================
     ARCADE ESPORTS VIEWS
     ========================================================================== */

  function renderLoadingView() {
    return `
      <div class="tka-panel" style="padding:36px 20px;text-align:center;max-width:360px;width:100%;margin:auto;">
        <div class="tka-neon-spinner" style="margin-top:0;"></div>
        <h2 style="font-size:17px;font-weight:800;color:#ffffff;margin:0;">${esc(bootStatusText)}</h2>
      </div>
    `;
  }

  function renderRegistrationView(isEditMode = false) {
    const host = getHostProfileInfo();
    const initialVal = esc(
      isEditMode
        ? getMyDisplayName()
        : $("challengePlayerName")?.value || host.name || ""
    );
    const displayPhoto = host.photoUrl || playerProfile?.photoUrl || "";
    const canUseMainName = !!(host.name && host.name !== "Player");

    return `
      <div class="tka-panel" style="padding:22px 20px;max-width:400px;width:100%;margin:auto;">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:14px;">
          <div>
            <h2 style="font-size:18px;font-weight:800;color:#ffffff;margin:0;">${isEditMode ? "Edit Fighter Profile" : "Fighter Profile"}</h2>
            <div style="font-size:12px;color:#c4b5fd;margin-top:2px;">Uses your main Taskora profile picture</div>
          </div>
          ${
            isEditMode
              ? `<button type="button" onclick="taskoraCloseProfileEditor()" class="tka-icon-btn" style="width:34px;height:34px;" aria-label="Close">
                  <i class="fa-solid fa-xmark" style="font-size:12px;"></i>
                </button>`
              : ""
          }
        </div>

        <!-- MAIN PROFILE PICTURE PREVIEW + EDIT IN MAIN PROFILE BUTTON -->
        <div class="tka-subcard" style="padding:14px;margin-bottom:14px;display:flex;align-items:center;gap:14px;">
          <div style="position:relative;flex-shrink:0;">
            ${duelAvatarHTML(initialVal || host.name || "Player", "cyan", 64, { photoUrl: displayPhoto })}
          </div>
          <div style="flex:1;min-width:0;">
            <div style="font-size:12.5px;font-weight:800;color:#ffffff;">Main Profile Picture</div>
            <div style="font-size:11px;color:#a5b4fc;margin-top:2px;line-height:1.35;">
              ${displayPhoto ? "Synced from your Taskora profile" : "Using your profile initials"}
            </div>
            <button type="button" onclick="taskoraOpenMainProfileFromArena()" class="tka-btn tka-btn-ghost" style="min-height:34px;padding:6px 12px;font-size:11.5px;margin-top:8px;">
              <i class="fa-solid fa-camera" style="color:#38bdf8;"></i>
              <span>Edit Profile Picture</span>
            </button>
          </div>
        </div>

        <!-- FIGHTER NAME INPUT + CHOOSE NAME AS PROFILE BUTTON -->
        <div style="margin-bottom:14px;">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;flex-wrap:wrap;">
            <label class="tka-label" for="tkaRegNameInput" style="margin:0;">Fighter Name</label>
            ${
              canUseMainName
                ? `<button type="button" onclick="taskoraUseHostProfileForReg()" style="background:rgba(251,191,36,0.14);border:1px solid rgba(251,191,36,0.35);border-radius:999px;color:#fbbf24;font-size:10.5px;font-weight:800;padding:3px 10px;cursor:pointer;display:inline-flex;align-items:center;gap:5px;">
                    <i class="fa-solid fa-user-check"></i> Choose Name as Profile (${esc(host.name)})
                  </button>`
                : ""
            }
          </div>
          <input
            id="tkaRegNameInput"
            type="text"
            maxlength="24"
            value="${initialVal}"
            placeholder="Enter your battle name"
            class="tka-input"
          />
        </div>

        <button id="tkaRegSaveBtn" type="button" class="tka-btn tka-btn-gold" style="width:100%;" onclick="taskoraRegisterPlayer()">
          ${isEditMode ? "Save Changes" : "Enter Focus Battles"}
        </button>
        <div id="chRegistrationMessage" style="font-size:11px;color:#fbbf24;margin-top:8px;min-height:16px;" role="status" aria-live="polite"></div>
      </div>
    `;
  }

  /* SCREEN 1: HOME / LOBBY */
  function renderLobbyView(mine, history) {
    const unclaimedWins = history.filter(
      ([, h]) => h.status === "completed" && h.winnerUid === uid && !h.members?.[uid]?.payoutApplied
    );

    return `
      <div style="display:flex;flex-direction:column;gap:14px;">
        <!-- HERO STAGE -->
        <div class="tka-hero-stage">
          <div class="tka-hero-rays"></div>
          ${heroCrownSwordsSVG()}
          <h2 class="tka-hero-title">Focus Battles</h2>
          <p style="position:relative;z-index:1;font-size:13.5px;font-weight:600;color:#e2e8f0;margin:0 0 18px;">
            Challenge your friends, win together!
          </p>

          <div style="position:relative;z-index:1;display:flex;flex-direction:column;gap:11px;">
            <button type="button" class="tka-btn tka-btn-gold" style="width:100%;font-size:15.5px;" onclick="taskoraSetArenaView('create')">
              <span style="width:22px;height:22px;border-radius:50%;background:#1c1305;color:#fbbf24;display:inline-flex;align-items:center;justify-content:center;font-size:12px;">
                <i class="fa-solid fa-plus"></i>
              </span>
              <span>Create Battle</span>
            </button>

            <button type="button" class="tka-btn tka-btn-purple-outline" style="width:100%;font-size:15px;" onclick="taskoraSetArenaView('find')">
              <i class="fa-solid fa-magnifying-glass" style="font-size:14px;"></i>
              <span>Find Battle</span>
            </button>
          </div>
        </div>

        ${
          unclaimedWins.length
            ? `
          <div class="tka-panel" style="padding:12px 14px;border-color:rgba(251,191,36,0.55);background:linear-gradient(135deg, rgba(251,191,36,0.22), rgba(29,23,68,0.9));display:flex;align-items:center;justify-content:space-between;gap:10px;">
            <div style="display:flex;align-items:center;gap:10px;min-width:0;">
              <i class="fa-solid fa-trophy" style="font-size:20px;color:#fbbf24;"></i>
              <div style="min-width:0;">
                <div style="font-size:13px;font-weight:800;color:#fef08a;">Prize Ready · +${Number(unclaimedWins[0][1].stake || 0) * 2} pts</div>
                <div style="font-size:11px;color:#e2e8f0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(unclaimedWins[0][1].title || "Focus Battle")}</div>
              </div>
            </div>
            <button type="button" class="tka-btn tka-btn-gold" style="min-height:36px;padding:6px 15px;font-size:12px;" onclick="taskoraOpenBet('${escJsAttr(unclaimedWins[0][0])}')">
              Claim
            </button>
          </div>
        `
            : ""
        }

        <!-- YOUR BATTLES SECTION -->
        <div>
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;">
            <span style="font-size:15px;font-weight:800;color:#ffffff;">Your Battles</span>
            <span class="tka-mono" style="font-size:11px;font-weight:700;color:#c4b5fd;">${mine.length} active</span>
          </div>

          ${
            mine.length
              ? `<div style="display:flex;flex-direction:column;gap:10px;">
                  ${mine
                    .map(([code, ch]) => {
                      const me = ch.members?.[uid];
                      const opp = Object.values(ch.members || {}).find((m) => m.uid !== uid);
                      const isLive = ch.status === "active";
                      const goalMs = Number(ch.goalMinutes || 25) * 60000;
                      const remMs = ch.endsAt ? Math.max(0, Number(ch.endsAt) - nowMs()) : goalMs;
                      return `
                        <button type="button" class="tka-active-match-card" onclick="taskoraOpenBet('${escJsAttr(code)}')">
                          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px;">
                            <span style="font-size:13px;font-weight:800;color:#ffffff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(
                              ch.title || "Focus Battle"
                            )}</span>
                            <span class="tka-mono" style="font-size:10.5px;font-weight:800;padding:3px 9px;border-radius:999px;background:${
                              isLive ? "rgba(52,211,153,0.22)" : "rgba(251,191,36,0.22)"
                            };color:${isLive ? "#6ee7b7" : "#fde047"};flex-shrink:0;">
                              ${isLive ? fmt(remMs) : ch.status === "open" ? "WAITING" : "READY"}
                            </span>
                          </div>

                          <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;">
                            <div style="display:flex;align-items:center;gap:8px;min-width:0;flex:1;">
                              ${duelAvatarHTML(me?.name || getMyDisplayName(), "cyan", 42, me || playerProfile)}
                              <span style="font-size:12.5px;font-weight:800;color:#ffffff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(
                                me?.name || getMyDisplayName()
                              )}</span>
                            </div>

                            <div class="tka-vs-bolt" style="font-size:18px;">VS</div>

                            <div style="display:flex;align-items:center;justify-content:flex-end;gap:8px;min-width:0;flex:1;">
                              <span style="font-size:12.5px;font-weight:800;color:#ffffff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(
                                opp?.name || "Waiting…"
                              )}</span>
                              ${duelAvatarHTML(opp?.name || "?", "crimson", 42, opp)}
                            </div>
                          </div>
                        </button>
                      `;
                    })
                    .join("")}
                </div>`
              : `
                <div class="tka-panel" style="padding:20px 16px;text-align:center;">
                  <div style="font-size:13px;font-weight:700;color:#e2e8f0;">No active focus battles yet</div>
                  <div style="font-size:11.5px;color:#a5b4fc;margin-top:4px;">Tap Create Battle or Find Battle above to start!</div>
                </div>
              `
          }
        </div>
      </div>
    `;
  }

  /* SCREEN 2: CREATE BATTLE */
  function renderCreateView() {
    const isMini = createForm.mode === "minitasks";
    const goalMax = createForm.goalUnit === "hr" ? 24 : 1440;
    const deadlineMax = createForm.deadlineUnit === "hr" ? 24 : 1440;
    const pomoDef = getPomoDefaults();
    const totalGoalMin = getCreateGoalMinutes();
    const goalSubLabel =
      totalGoalMin > pomoDef.work
        ? `${pomoDef.work}m focus + ${pomoDef.short}m break sections`
        : `${pomoDef.work}m focus · ${pomoDef.short}m break`;

    return `
      <div>
        <!-- TWO MODE SELECTOR CARDS -->
        <div class="tka-mode-grid">
          <button
            type="button"
            class="tka-mode-card ${!isMini ? "active" : ""}"
            onclick="taskoraSetCreateMode('timer')"
          >
            <div style="width:46px;height:46px;margin:0 auto 10px;border-radius:50%;background:rgba(56,189,248,0.18);border:1.5px solid rgba(56,189,248,0.45);color:#38bdf8;display:flex;align-items:center;justify-content:center;font-size:20px;">
              <i class="fa-solid fa-stopwatch"></i>
            </div>
            <div style="font-size:14px;font-weight:800;color:#ffffff;">Focus Timer</div>
            <div style="font-size:11px;color:#c4b5fd;margin-top:3px;">Pure focus battle</div>
          </button>

          <button
            type="button"
            class="tka-mode-card ${isMini ? "active" : ""}"
            onclick="taskoraSetCreateMode('minitasks')"
          >
            <div style="width:46px;height:46px;margin:0 auto 10px;border-radius:50%;background:rgba(167,139,250,0.2);border:1.5px solid rgba(167,139,250,0.45);color:#e9d5ff;display:flex;align-items:center;justify-content:center;font-size:20px;">
              <i class="fa-solid fa-list-check"></i>
            </div>
            <div style="font-size:14px;font-weight:800;color:#ffffff;">Focus Timer +<br/>Mini Tasks</div>
            <div style="font-size:11px;color:#c4b5fd;margin-top:3px;">Focus with tasks too</div>
          </button>
        </div>

        ${isMini ? renderTaskSelectorUI(createForm, "create") : ""}

        <!-- BATTLE SETTINGS CARD -->
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;">
          <span style="font-size:14.5px;font-weight:800;color:#ffffff;">Battle Settings</span>
          <button type="button" class="tka-icon-btn" style="width:32px;height:32px;border-radius:10px;" onclick="taskoraOpenPomoSettingsModal()" aria-label="Pomodoro Settings" title="Pomodoro Timer Settings">
            <i class="fa-solid fa-gear" style="font-size:12px;color:#cbd5e1;"></i>
          </button>
        </div>

        <div class="tka-panel" style="padding:12px 16px;margin-bottom:18px;">
          <!-- Battle Title Input -->
          <div style="padding-bottom:12px;border-bottom:1px solid rgba(255,255,255,0.08);">
            <label class="tka-label" for="tkaCreateTitle">Battle Title</label>
            <input
              id="tkaCreateTitle"
              type="text"
              maxlength="40"
              value="${esc(createForm.title)}"
              oninput="taskoraUpdateCreateTitle(this.value)"
              placeholder="e.g. Deep Focus Duel"
              class="tka-input"
              style="padding:9px 12px;font-size:13px;"
            />
          </div>

          <!-- Row 1: Stake Points -->
          <div class="tka-setting-row">
            <div style="display:flex;align-items:center;gap:10px;">
              <span style="width:30px;height:30px;border-radius:10px;background:rgba(251,191,36,0.16);color:#fbbf24;display:inline-flex;align-items:center;justify-content:center;font-size:14px;">
                <i class="fa-solid fa-coins"></i>
              </span>
              <span style="font-size:13.5px;font-weight:700;color:#ffffff;">Stake Points</span>
            </div>

            <div class="tka-stepper" style="gap:6px;">
              <button type="button" class="tka-stepper-btn" onclick="taskoraStepCreateStake(-25)" aria-label="Decrease stake">−</button>
              <input
                type="number"
                min="1"
                max="100000"
                value="${createForm.stake}"
                onchange="taskoraSetCreateStake(this.value)"
                class="tka-mono"
                style="width:54px;background:transparent;border:none;color:#ffffff;font-size:14px;font-weight:800;text-align:center;outline:none;"
                aria-label="Stake Points"
              />
              <button type="button" class="tka-stepper-btn" onclick="taskoraStepCreateStake(25)" aria-label="Increase stake">+</button>
            </div>
          </div>

          <!-- Row 2: Focus Goal -->
          <div class="tka-setting-row">
            <div style="display:flex;align-items:center;gap:10px;">
              <span style="width:30px;height:30px;border-radius:10px;background:rgba(244,63,94,0.16);color:#fb7185;display:inline-flex;align-items:center;justify-content:center;font-size:14px;">
                <i class="fa-solid fa-bullseye"></i>
              </span>
              <div>
                <div style="font-size:13.5px;font-weight:700;color:#ffffff;">Focus Goal</div>
                <div style="font-size:10px;color:#a5b4fc;">${esc(goalSubLabel)}</div>
              </div>
            </div>

            <div style="display:inline-flex;align-items:center;gap:6px;">
              <input
                type="number"
                min="1"
                max="${goalMax}"
                value="${createForm.goalValue}"
                onchange="taskoraSetCreateGoalValue(this.value)"
                class="tka-mono"
                style="width:58px;padding:7px 8px;border-radius:12px;background:rgba(13,10,38,0.88);border:1px solid rgba(167,139,250,0.3);color:#ffffff;font-size:13px;font-weight:800;text-align:center;outline:none;"
                aria-label="Focus Goal Duration"
              />
              <select
                onchange="taskoraSetCreateGoalUnit(this.value)"
                class="tka-pill-select"
                style="padding:7px 10px;border-radius:12px;outline:none;"
                aria-label="Focus Goal Unit"
              >
                <option value="min" ${createForm.goalUnit === "min" ? "selected" : ""} style="background:#141038;color:#fff;">min</option>
                <option value="hr" ${createForm.goalUnit === "hr" ? "selected" : ""} style="background:#141038;color:#fff;">hr</option>
              </select>
            </div>
          </div>

          <!-- Row 3: Deadline -->
          <div class="tka-setting-row">
            <div style="display:flex;align-items:center;gap:10px;">
              <span style="width:30px;height:30px;border-radius:10px;background:rgba(167,139,250,0.18);color:#c4b5fd;display:inline-flex;align-items:center;justify-content:center;font-size:14px;">
                <i class="fa-solid fa-calendar-day"></i>
              </span>
              <div>
                <div style="font-size:13.5px;font-weight:700;color:#ffffff;">Deadline</div>
                <div style="font-size:10px;color:#a5b4fc;">1 min – 24 hr</div>
              </div>
            </div>

            <div style="display:inline-flex;align-items:center;gap:6px;">
              <input
                type="number"
                min="1"
                max="${deadlineMax}"
                value="${createForm.deadlineValue}"
                onchange="taskoraSetCreateDeadlineValue(this.value)"
                class="tka-mono"
                style="width:58px;padding:7px 8px;border-radius:12px;background:rgba(13,10,38,0.88);border:1px solid rgba(167,139,250,0.3);color:#ffffff;font-size:13px;font-weight:800;text-align:center;outline:none;"
                aria-label="Deadline Duration"
              />
              <select
                onchange="taskoraSetCreateDeadlineUnit(this.value)"
                class="tka-pill-select"
                style="padding:7px 10px;border-radius:12px;outline:none;"
                aria-label="Deadline Unit"
              >
                <option value="min" ${createForm.deadlineUnit === "min" ? "selected" : ""} style="background:#141038;color:#fff;">min</option>
                <option value="hr" ${createForm.deadlineUnit === "hr" ? "selected" : ""} style="background:#141038;color:#fff;">hr</option>
              </select>
            </div>
          </div>

          <!-- Row 4: Arena Layout Dropdown -->
          <div style="padding-top:12px;">
            <label class="tka-label">Arena Layout</label>
            ${renderCustomDropdown({
              id: "create-layout",
              icon: "fa-layer-group",
              selectedTitle: getBattleLayoutMeta(createForm.layout).title,
              badgeText: getBattleLayoutMeta(createForm.layout).badge,
              items: BATTLE_LAYOUTS.map((l) => ({
                value: l.id,
                title: l.title,
                subtitle: l.subtitle,
                selected: l.id === createForm.layout,
              })),
              onSelectFn: "taskoraSelectBattleLayout_create",
            })}
          </div>
        </div>

        <button id="tkaGenerateBattleBtn" type="button" class="tka-btn tka-btn-gold" style="width:100%;font-size:15px;" onclick="createTaskoraChallenge()">
          <i class="fa-solid fa-share-nodes"></i>
          <span>Create &amp; Share</span>
        </button>
      </div>
    `;
  }

  /* SCREEN 3: BATTLE ROOM / WAITING & ACTIVE MATCH VIEW */
  function renderMatchView(ch) {
    const code = ch.code || activeCode;
    const members = Object.values(ch.members || {});
    const me = ch.members?.[uid];
    const opp = members.find((m) => m.uid !== uid);
    const goalMs = Number(ch.goalMinutes ?? ch.goal ?? 25) * 60000;
    const stakeValue = Number(ch.stake ?? 0);
    const layoutClass = `tka-layout-${getBattleLayoutMeta(ch.layout || createForm.layout).id}`;

    if (ch.status === "open") {
      return `
        <div class="tka-room-stage ${layoutClass}">
          <div style="font-size:18px;font-weight:800;color:#ffffff;">Waiting for Rival…</div>
          <div style="font-size:12.5px;color:#c4b5fd;margin-top:4px;">Share this code with your friend</div>

          <button type="button" class="tka-code-dashed-box" onclick="copyChallengeCode()" title="Tap to copy code">
            <span class="tka-mono" style="font-size:28px;font-weight:900;letter-spacing:0.14em;color:#ffffff;">${esc(code)}</span>
            <i class="fa-regular fa-copy" style="font-size:18px;color:#93c5fd;"></i>
          </button>

          <div class="tka-neon-spinner"></div>

          <div style="font-size:13.5px;font-weight:700;color:#f8fafc;line-height:1.45;max-width:220px;margin:0 auto 22px;">
            Waiting for your rival<br/>to join the battle…
          </div>

          ${
            ch.createdBy === uid
              ? `<button type="button" class="tka-btn tka-btn-purple" style="width:100%;" onclick="taskoraLeaveChallenge('${escJsAttr(code)}')">
                  <i class="fa-solid fa-xmark"></i>
                  <span>Cancel Battle</span>
                </button>`
              : `<button type="button" class="tka-btn tka-btn-gold" style="width:100%;" onclick="taskoraOpenJoinCode('${escJsAttr(code)}')">
                  Join Battle (${stakeValue} pts)
                </button>`
          }
        </div>
      `;
    }

    if (ch.status === "ready") {
      return `
        <div class="tka-panel" style="padding:22px 16px;text-align:center;">
          <div style="font-size:18px;font-weight:800;color:#ffffff;">${esc(ch.title || "Focus Battle")}</div>
          <div class="tka-mono" style="font-size:12px;color:#fbbf24;margin-top:4px;">${fmt(goalMs)} · ${stakeValue * 2} pts</div>

          <div style="display:flex;align-items:center;justify-content:center;gap:18px;margin:22px 0;">
            <div style="display:flex;flex-direction:column;align-items:center;gap:6px;">
              ${duelAvatarHTML(me?.name || "You", "cyan", 64, me || playerProfile)}
              <span style="font-size:12.5px;font-weight:800;color:#ffffff;">${esc(me?.name || "You")}</span>
            </div>
            <div class="tka-vs-bolt" style="font-size:26px;">VS</div>
            <div style="display:flex;flex-direction:column;align-items:center;gap:6px;">
              ${duelAvatarHTML(opp?.name || "Rival", "crimson", 64, opp)}
              <span style="font-size:12.5px;font-weight:800;color:#ffffff;">${esc(opp?.name || "Rival")}</span>
            </div>
          </div>

          <div style="font-size:13.5px;font-weight:800;color:#34d399;margin-bottom:14px;">Starting Focus Battle…</div>

          ${
            me
              ? `<button type="button" class="tka-btn tka-btn-ghost" style="width:100%;" onclick="taskoraLeaveChallenge('${escJsAttr(code)}')">
                  Leave
                </button>`
              : ""
          }
        </div>
      `;
    }

    const isWin = ch.status === "completed" && ch.winnerUid === uid;
    const isDraw = ch.status === "draw";
    const claimed = !!me?.payoutApplied;
    const amount = stakeValue * 2;

    return `
      <div style="text-align:center;">
        ${victoryTrophyRibbonSVG(isWin ? "You Won!" : isDraw ? "Draw!" : "Battle Ended", isWin || isDraw)}
        ${buildResultComparisonHTML(ch)}
        <div style="display:flex;flex-direction:column;gap:10px;margin-top:14px;">
          ${
            isWin && !claimed
              ? `<button type="button" class="tka-btn tka-btn-gold" style="width:100%;" onclick="taskoraClaimPrize()">
                  <i class="fa-solid fa-coins"></i> Claim +${amount} PTS
                </button>`
              : ""
          }
          <button type="button" class="tka-btn tka-btn-gold" style="width:100%;" onclick="taskoraSetArenaView('history')">
            <i class="fa-solid fa-chart-simple"></i> View History
          </button>
          <button type="button" class="tka-btn tka-btn-purple-outline" style="width:100%;" onclick="taskoraBackToChallengeList()">
            <i class="fa-solid fa-house"></i> Back to Home
          </button>
        </div>
      </div>
    `;
  }

  /* FIND BATTLE VIEW */
  function renderFindView() {
    const rows = Object.entries(publicChallenges)
      .filter(([, ch]) => ch && ch.status === "open" && ch.createdBy !== uid)
      .sort((a, b) => (b[1].createdAt || 0) - (a[1].createdAt || 0));

    return `
      <div style="display:flex;flex-direction:column;gap:14px;">
        <div class="tka-panel" style="padding:16px;">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;">
            <span style="font-size:13.5px;font-weight:800;color:#ffffff;">Enter Friend's Battle Code</span>
            <button type="button" onclick="taskoraRefreshPublicChallenges()" class="tka-icon-btn" style="width:32px;height:32px;" aria-label="Refresh">
              <i class="fa-solid fa-rotate" style="font-size:11px;"></i>
            </button>
          </div>

          <div style="display:flex;align-items:center;gap:8px;">
            <input
              id="tkaQuickCodeInput"
              type="text"
              maxlength="6"
              value="${esc(joinInputCode)}"
              oninput="this.value=this.value.toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,6)"
              placeholder="e.g. 7F3K9"
              class="tka-input tka-mono"
              style="letter-spacing:0.16em;text-transform:uppercase;"
            />
            <button type="button" onclick="taskoraOpenJoinCode(document.getElementById('tkaQuickCodeInput').value)" class="tka-btn tka-btn-gold" style="min-height:44px;padding:10px 20px;flex-shrink:0;">
              Join
            </button>
          </div>
        </div>

        <div style="display:flex;align-items:center;justify-content:space-between;">
          <span style="font-size:14.5px;font-weight:800;color:#ffffff;">Open Battles</span>
          <span class="tka-mono" style="font-size:11px;font-weight:700;color:#c4b5fd;">${rows.length} live</span>
        </div>

        ${
          rows.length
            ? rows
                .map(([code, ch]) => {
                  const isMini = getBattleMode(ch) === "minitasks";
                  return `
                    <div class="tka-panel" style="padding:14px 16px;display:flex;align-items:center;justify-content:space-between;gap:12px;">
                      <div style="display:flex;align-items:center;gap:12px;min-width:0;">
                        ${duelAvatarHTML(ch.creatorName || "Host", "crimson", 48, { photoUrl: ch.creatorPhotoUrl || ch.creatorAvatarUrl })}
                        <div style="min-width:0;">
                          <div style="font-size:14px;font-weight:800;color:#ffffff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(ch.title || "Focus Battle")}</div>
                          <div style="font-size:11.5px;color:#c4b5fd;margin-top:2px;">
                            ${esc(ch.creatorName || "Player")} · ${isMini ? "Timer + Tasks" : "Focus Timer"}
                          </div>
                          <div class="tka-mono" style="font-size:11.5px;font-weight:800;color:#fbbf24;margin-top:3px;">
                            ${Number(ch.stake || 0)} pts · ${fmtMinutesLabel(ch.goalMinutes || 25)}
                          </div>
                        </div>
                      </div>
                      <button type="button" class="tka-btn tka-btn-gold" style="min-height:38px;padding:8px 16px;font-size:12.5px;flex-shrink:0;" onclick="taskoraOpenJoinCode('${escJsAttr(code)}')">
                        Join
                      </button>
                    </div>
                  `;
                })
                .join("")
            : `
              <div class="tka-panel" style="padding:26px 16px;text-align:center;">
                <div style="font-size:13.5px;font-weight:800;color:#e2e8f0;">No public battles waiting</div>
                <p style="font-size:12px;color:#a5b4fc;margin:6px 0 14px;">Create a room and share your 6-character code!</p>
                <button type="button" class="tka-btn tka-btn-gold" style="min-height:44px;" onclick="taskoraSetArenaView('create')">
                  <i class="fa-solid fa-plus"></i> Create Battle
                </button>
              </div>
            `
        }
      </div>
    `;
  }

  /* JOIN PREVIEW VIEW */
  function renderJoinView() {
    const p = joinPreview;
    const codeVal = joinInputCode || p?.code || "";
    const myName = getMyDisplayName();
    const rivalName = p?.rivalName || "—";
    const isMini = p?.mode === "minitasks";

    return `
      <div class="tka-panel" style="padding:18px;">
        <div style="margin-bottom:14px;">
          <label class="tka-label" for="challengeJoinCode">Room Code</label>
          <div style="display:flex;gap:8px;">
            <input
              id="challengeJoinCode"
              type="text"
              maxlength="6"
              value="${esc(codeVal)}"
              oninput="taskoraHandleJoinCodeInput(this.value)"
              placeholder="6-letter code"
              class="tka-input tka-mono"
              style="letter-spacing:0.18em;text-transform:uppercase;"
            />
            <button type="button" class="tka-btn tka-btn-ghost" style="min-height:44px;padding:0 14px;" onclick="taskoraLookupJoinCode(document.getElementById('challengeJoinCode').value)">
              <i class="fa-solid fa-magnifying-glass"></i>
            </button>
          </div>
          ${joinLookupPending ? `<div style="font-size:11px;color:#fbbf24;margin-top:6px;">Searching room…</div>` : ""}
          ${joinLookupError ? `<div style="font-size:11px;color:#fb7185;margin-top:6px;">${esc(joinLookupError)}</div>` : ""}
        </div>

        <div class="tka-subcard" style="display:grid;grid-template-columns:repeat(3,1fr);text-align:center;padding:12px 8px;margin-bottom:16px;">
          <div>
            <div style="font-size:10px;font-weight:700;color:#c4b5fd;">Stake</div>
            <div class="tka-mono" style="font-size:14px;font-weight:800;color:#fbbf24;margin-top:3px;">${p ? p.stake + " pts" : "--"}</div>
          </div>
          <div style="border-left:1px solid rgba(255,255,255,0.1);border-right:1px solid rgba(255,255,255,0.1);">
            <div style="font-size:10px;font-weight:700;color:#c4b5fd;">Focus Goal</div>
            <div class="tka-mono" style="font-size:14px;font-weight:800;color:#ffffff;margin-top:3px;">${p ? fmtMinutesLabel(p.goalMinutes) : "--"}</div>
          </div>
          <div>
            <div style="font-size:10px;font-weight:700;color:#c4b5fd;">Deadline</div>
            <div class="tka-mono" style="font-size:14px;font-weight:800;color:#ffffff;margin-top:3px;">${p ? fmtChallengeDeadline(p) : "--"}</div>
          </div>
        </div>

        ${isMini ? renderTaskSelectorUI(joinTaskForm, "join") : ""}

        <div style="margin-bottom:14px;">
          <label class="tka-label">Arena Layout</label>
          ${renderCustomDropdown({
            id: "join-layout",
            icon: "fa-layer-group",
            selectedTitle: getBattleLayoutMeta(joinTaskForm.layout).title,
            badgeText: getBattleLayoutMeta(joinTaskForm.layout).badge,
            items: BATTLE_LAYOUTS.map((l) => ({
              value: l.id,
              title: l.title,
              subtitle: l.subtitle,
              selected: l.id === joinTaskForm.layout,
            })),
            onSelectFn: "taskoraSelectBattleLayout_join",
          })}
        </div>

        <div style="display:flex;align-items:center;justify-content:center;gap:20px;margin:16px 0 18px;">
          <div style="display:flex;flex-direction:column;align-items:center;gap:6px;max-width:110px;">
            ${duelAvatarHTML(myName, "cyan", 64, playerProfile)}
            <span style="font-size:12.5px;font-weight:800;color:#ffffff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%;">${esc(myName)}</span>
          </div>
          <div class="tka-vs-bolt" style="font-size:26px;">VS</div>
          <div style="display:flex;flex-direction:column;align-items:center;gap:6px;max-width:110px;">
            ${duelAvatarHTML(p ? rivalName : "?", "crimson", 64, { photoUrl: p?.rivalPhotoUrl || p?.rivalAvatarUrl })}
            <span style="font-size:12.5px;font-weight:800;color:#ffffff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%;">${esc(rivalName)}</span>
          </div>
        </div>

        <button
          id="tkaAcceptBattleBtn"
          type="button"
          class="tka-btn tka-btn-gold"
          style="width:100%;"
          onclick="joinTaskoraChallenge(document.getElementById('challengeJoinCode').value)"
        >
          Accept Battle${p ? ` (${p.stake} pts)` : ""}
        </button>
      </div>
    `;
  }

  /* SCREEN 6: BATTLE HISTORY */
  function renderHistoryView(history) {
    const filtered = history.filter(([, h]) => {
      const isWin = h.status === "completed" && h.winnerUid === uid;
      const isLoss = h.status === "completed" && h.winnerUid && h.winnerUid !== uid;
      if (historyFilter === "wins") return isWin;
      if (historyFilter === "losses") return isLoss;
      return true;
    });

    const visibleList = window.taskoraFullHistory ? filtered : filtered.slice(0, 6);

    return `
      <div>
        <div class="tka-filter-row">
          <button type="button" class="tka-filter-pill ${historyFilter === "all" ? "active" : ""}" onclick="taskoraSetHistoryFilter('all')">All</button>
          <button type="button" class="tka-filter-pill ${historyFilter === "wins" ? "active" : ""}" onclick="taskoraSetHistoryFilter('wins')">Wins</button>
          <button type="button" class="tka-filter-pill ${historyFilter === "losses" ? "active" : ""}" onclick="taskoraSetHistoryFilter('losses')">Losses</button>
        </div>

        <div style="display:flex;flex-direction:column;gap:10px;">
          ${
            visibleList.length
              ? visibleList
                  .map(([code, h]) => {
                    const isWin = h.status === "completed" && h.winnerUid === uid;
                    const isLoss = h.status === "completed" && h.winnerUid && h.winnerUid !== uid;
                    const isMini = getBattleMode(h) === "minitasks";
                    const pillLabel = isWin ? "Won" : isLoss ? "Lost" : h.status === "draw" ? "Draw" : "Ended";
                    const pillBg = isWin ? "#22c55e" : isLoss ? "#ef4444" : "#64748b";
                    const pillColor = isWin ? "#052e16" : "#ffffff";
                    const isOpen = expandedHistoryCode === code;
                    const opp = Object.values(h.members || {}).find((m) => m.uid !== uid);
                    const myRes = h.results?.[uid];
                    const oppRes = opp ? h.results?.[opp.uid] : null;

                    return `
                      <div class="tka-panel" style="overflow:hidden;">
                        <button type="button" onclick="taskoraToggleHistoryRow('${escJsAttr(code)}')" style="width:100%;padding:14px 16px;background:transparent;border:none;display:flex;align-items:center;justify-content:space-between;gap:12px;cursor:pointer;text-align:left;">
                          <div style="display:flex;align-items:center;gap:12px;min-width:0;">
                            <div style="width:40px;height:40px;border-radius:12px;background:rgba(139,92,246,0.22);border:1px solid rgba(167,139,250,0.3);display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;">
                              ${crossedSwordsBadgeSVG(20)}
                            </div>
                            <div style="min-width:0;">
                              <div style="font-size:14px;font-weight:800;color:#ffffff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
                                ${isMini ? "Focus Timer + Tasks" : esc(h.title || "Focus Timer")}
                              </div>
                              <div style="font-size:11px;color:#a5b4fc;margin-top:2px;">
                                ${fmtHistoryDate(h.endedAt || h.createdAt)}
                              </div>
                            </div>
                          </div>

                          <span style="padding:4px 12px;border-radius:999px;font-size:11.5px;font-weight:800;background:${pillBg};color:${pillColor};flex-shrink:0;">
                            ${pillLabel}
                          </span>
                        </button>

                        ${
                          isOpen
                            ? `
                          <div style="padding:10px 16px 14px;border-top:1px solid rgba(255,255,255,0.08);font-size:11.5px;color:#cbd5e1;display:flex;align-items:center;justify-content:space-between;gap:8px;">
                            <span>vs <strong style="color:#ffffff;">${esc(opp?.name || "Rival")}</strong> · ${
                                myRes && oppRes
                                  ? `${fmtScoreNum(myRes.totalBattleScore)} vs ${fmtScoreNum(oppRes.totalBattleScore)} pts`
                                  : fmtMinutesLabel(h.goalMinutes || 25)
                              }</span>
                            <span class="tka-mono" style="color:#fbbf24;">Stake: ${Number(h.stake || 0)} pts</span>
                          </div>
                        `
                            : ""
                        }
                      </div>
                    `;
                  })
                  .join("")
              : `
                <div class="tka-panel" style="padding:26px 16px;text-align:center;">
                  <div style="font-size:13px;font-weight:700;color:#cbd5e1;">No battles in this category</div>
                </div>
              `
          }
        </div>

        ${
          filtered.length > 6
            ? `<button type="button" onclick="taskoraToggleFullHistory()" class="tka-btn tka-btn-purple" style="width:100%;margin-top:14px;">
                <i class="fa-solid ${window.taskoraFullHistory ? "fa-chevron-up" : "fa-chevron-down"}"></i>
                <span>${window.taskoraFullHistory ? "Show Less" : "Show Full History"}</span>
              </button>`
            : ""
        }
      </div>
    `;
  }

  /* SCREEN 5: VICTORY / RESULT COMPARISON */
  function buildResultComparisonHTML(ch) {
    if (!ch) return "";
    const me = ch.members?.[uid];
    const opp = Object.values(ch.members || {}).find((m) => m.uid !== uid);
    const meRes = ch.results?.[uid];
    const oppRes = opp ? ch.results?.[opp.uid] : null;
    const isMini = getBattleMode(ch) === "minitasks";
    const stake = Number(ch.stake || 0);
    const isWin = ch.status === "completed" && ch.winnerUid === uid;
    const oppWon = ch.status === "completed" && opp && ch.winnerUid === opp.uid;

    const myName = meRes?.name || me?.name || getMyDisplayName();
    const oppName = oppRes?.name || opp?.name || "Rival";

    const myScoreObj = computeBattleScore(
      meRes?.validFocusMs ?? 0,
      meRes?.completedMiniTasksCount ?? 0,
      isMini,
      !!meRes?.finishedFirst
    );
    const oppScoreObj = computeBattleScore(
      oppRes?.validFocusMs ?? 0,
      oppRes?.completedMiniTasksCount ?? 0,
      isMini,
      !!oppRes?.finishedFirst
    );

    const myTotalPts = meRes?.totalBattleScore ?? myScoreObj.totalPoints;
    const oppTotalPts = oppRes?.totalBattleScore ?? oppScoreObj.totalPoints;
    const myNetDelta = isWin ? `+${stake}` : ch.status === "draw" ? "0" : `-${stake}`;
    const oppNetDelta = oppWon ? `+${stake}` : ch.status === "draw" ? "0" : `-${stake}`;

    return `
      <div style="display:flex;align-items:flex-start;justify-content:space-around;gap:14px;padding:14px 8px 6px;">
        <div style="display:flex;flex-direction:column;align-items:center;gap:6px;flex:1;min-width:0;">
          ${duelAvatarHTML(myName, "cyan", 82, meRes || me || playerProfile, isWin)}
          <div style="font-size:14.5px;font-weight:800;color:#ffffff;margin-top:4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%;">
            ${esc(myName)}
          </div>
          <div class="tka-mono" style="font-size:24px;font-weight:900;color:#ffffff;line-height:1;">
            ${fmtScoreNum(myTotalPts)}
          </div>
          <div class="tka-mono" style="font-size:13px;font-weight:800;color:${isWin ? "#34d399" : "#fb7185"};">
            (${myNetDelta})
          </div>
        </div>

        <div style="display:flex;flex-direction:column;align-items:center;gap:6px;flex:1;min-width:0;">
          ${duelAvatarHTML(oppName, "crimson", 82, oppRes || opp, oppWon)}
          <div style="font-size:14.5px;font-weight:800;color:#ffffff;margin-top:4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%;">
            ${esc(oppName)}
          </div>
          <div class="tka-mono" style="font-size:24px;font-weight:900;color:#ffffff;line-height:1;">
            ${fmtScoreNum(oppTotalPts)}
          </div>
          <div class="tka-mono" style="font-size:13px;font-weight:800;color:${oppWon ? "#34d399" : "#fb7185"};">
            (${oppNetDelta})
          </div>
        </div>
      </div>
    `;
  }

  /* ==========================================================================
     MASTER RENDER PIPELINE
     ========================================================================== */

  function computeRenderSignature() {
    const hostInfo = getHostProfileInfo();
    const pomoDef = getPomoDefaults();
    const hier = getTaskoraHierarchy();
    const taskHierSig = hier.groups.map((g) => `${g.id}:${g.tasks.length}:${g.totalMiniTasks}`).join(",");
    const mineKeys = Object.entries(allChallenges)
      .filter(([, v]) => v && !v.archived && (v.createdBy === uid || v.members?.[uid]))
      .map(([k, v]) => `${k}:${v.status}:${Object.keys(v.members || {}).length}:${v.winnerUid || ""}:${!!v.members?.[uid]?.payoutApplied}`)
      .join("|");
    const pubKeys = Object.entries(publicChallenges)
      .filter(([, v]) => v && v.status === "open" && v.createdBy !== uid)
      .map(([k, v]) => `${k}:${v.status}`)
      .join("|");
    return JSON.stringify({
      isChallengeOpen,
      isBootstrapping,
      bootStatusText,
      uid,
      isEditingProfile,
      playerName: playerProfile?.name || "",
      playerPhotoUrl: hostInfo.photoUrl || playerProfile?.photoUrl || "",
      hostName: hostInfo.name || "",
      pomoWork: pomoDef.work,
      pomoShort: pomoDef.short,
      pomoLong: pomoDef.long,
      pomoEvery: pomoDef.every,
      pomoAutoBreak: pomoDef.autoBreak,
      pomoAutoNext: pomoDef.autoNextFocus,
      points: points(),
      currentView,
      historyFilter,
      activeCode,
      expandedHistoryCode,
      diagOpen,
      statusBannerMsg,
      joinInputCode,
      joinPreviewCode: joinPreview?.code || "",
      joinLookupPending,
      joinLookupError,
      openCustomDropdown,
      taskHierSig,
      createMode: createForm.mode,
      createLayout: createForm.layout,
      createStake: createForm.stake,
      createGoalVal: createForm.goalValue,
      createGoalUnit: createForm.goalUnit,
      createDeadVal: createForm.deadlineValue,
      createDeadUnit: createForm.deadlineUnit,
      createGrp: createForm.activeGroupId,
      createMiniKeys: (createForm.selectedMiniTasks || []).map((m) => m.key).join(","),
      joinLayout: joinTaskForm.layout,
      joinGrp: joinTaskForm.activeGroupId,
      joinMiniKeys: (joinTaskForm.selectedMiniTasks || []).map((m) => m.key).join(","),
      fullHist: !!window.taskoraFullHistory,
      mineKeys,
      pubKeys,
    });
  }

  function updateArenaHeaderTitle(activeCh) {
    const leftBox = $("tkaTopbarLeft");
    const balEl = $("tkaHeaderBalance");
    const topAv = $("tkaTopProfileAvatar");

    if (balEl) balEl.textContent = points().toLocaleString();
    if (topAv) {
      topAv.innerHTML = duelAvatarHTML(getMyDisplayName(), "crimson", 34, playerProfile);
    }

    if (leftBox) {
      const isHomeLobby = !activeCh && currentView === "lobby" && !isEditingProfile;
      if (isHomeLobby) {
        leftBox.innerHTML = `
          <button type="button" class="tka-icon-btn" style="width:32px;height:32px;border-radius:10px;" onclick="taskoraExitChallengeToMain()" aria-label="Exit to Home">
            <i class="fa-solid fa-arrow-left" style="font-size:12px;"></i>
          </button>
          <div style="display:inline-flex;align-items:center;gap:7px;">
            <i class="fa-solid fa-crown" style="color:#fbbf24;font-size:17px;"></i>
            <span style="font-size:18px;font-weight:900;color:#ffffff;letter-spacing:-0.02em;">Challenge</span>
          </div>
        `;
      } else {
        const pageTitle = isEditingProfile
          ? "Fighter Profile"
          : activeCh
          ? activeCh.status === "open"
            ? "Battle Room"
            : activeCh.title || "Focus Battle"
          : currentView === "create"
          ? "Create Battle"
          : currentView === "find"
          ? "Find Battle"
          : currentView === "join"
          ? "Join Battle"
          : currentView === "history"
          ? "Battle History"
          : "Challenge";
        leftBox.innerHTML = `
          <button type="button" class="tka-icon-btn" onclick="taskoraHandleHeaderBack()" aria-label="Back">
            <i class="fa-solid fa-chevron-left" style="font-size:13px;"></i>
          </button>
          <h1 style="font-size:17px;font-weight:800;color:#ffffff;margin:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(pageTitle)}</h1>
        `;
      }
    }

    document.querySelectorAll(".tka-dock-item").forEach((btn) => {
      const tab = btn.getAttribute("data-dock");
      const isActive =
        (tab === "lobby" && (currentView === "lobby" || currentView === "create") && !activeCh) ||
        (tab === "history" && currentView === "history") ||
        (tab === "find" && (currentView === "find" || currentView === "join" || !!activeCh));
      btn.classList.toggle("active", isActive);
    });
  }

  function render(force = false) {
    ensureArenaOverlays();
    syncTaskoraThemeTokens();
    syncMainProfilePhotoSilently();

    document.querySelectorAll(".ch-hero").forEach((el) => el.classList.add("tka-legacy-hidden"));
    const legacyEntry = $("challengeEntryPanel");
    if (legacyEntry) {
      legacyEntry.classList.remove("hidden", "tka-legacy-hidden");
      legacyEntry.innerHTML = `
        <button
          type="button"
          onclick="taskoraOpenChallengeArena('lobby')"
          style="width:100%;padding:12px 15px;border-radius:18px;background:linear-gradient(135deg, rgba(124,58,237,0.34), rgba(29,23,68,0.92));border:1px solid rgba(251,191,36,0.4);color:#ffffff;display:flex;align-items:center;justify-content:space-between;gap:10px;cursor:pointer;text-align:left;"
        >
          <span style="display:flex;align-items:center;gap:10px;min-width:0;">
            <span style="width:32px;height:32px;border-radius:10px;background:rgba(251,191,36,0.2);border:1px solid rgba(251,191,36,0.45);color:#fbbf24;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;">
              <i class="fa-solid fa-crown" style="font-size:14px;"></i>
            </span>
            <span style="min-width:0;">
              <span style="display:block;font-size:13.5px;font-weight:800;color:#ffffff;">Focus Battles · 1v1 Arena</span>
              <span style="display:block;font-size:11px;color:#c4b5fd;">Challenge your friends, win together!</span>
            </span>
          </span>
          <span style="padding:5px 12px;border-radius:999px;background:#fbbf24;color:#1c1305;font-size:11.5px;font-weight:800;white-space:nowrap;">Play</span>
        </button>
      `;
    }

    const fullArena = $("tkaFullArena");
    const fullArenaBody = $("tkaFullArenaBody");
    const box = $("challengeLiveContent");
    if (box) box.classList.remove("hidden");

    if (!isChallengeOpen) {
      fullArena?.classList.remove("active");
      syncBodyScrollLock();
      return;
    }

    const sig = computeRenderSignature();
    if (!force && sig === lastRenderSignature && fullArenaBody && fullArenaBody.innerHTML.trim() !== "") {
      updateBattleTimerUI();
      return;
    }
    lastRenderSignature = sig;

    fullArena?.classList.add("active");

    if (isBootstrapping) {
      updateArenaHeaderTitle(null);
      const html = `<div class="tka-root" style="flex:1;display:flex;align-items:center;justify-content:center;">${renderLoadingView()}</div>`;
      if (fullArenaBody) fullArenaBody.innerHTML = html;
      if (box) box.innerHTML = "";
      syncBodyScrollLock();
      return;
    }

    if (uid && (!playerProfile?.name || isEditingProfile)) {
      const editMode = !!(uid && playerProfile?.name && isEditingProfile);
      updateArenaHeaderTitle(null);
      const html = `<div class="tka-root" style="flex:1;display:flex;align-items:center;justify-content:center;">${renderRegistrationView(editMode)}</div>`;
      if (fullArenaBody) fullArenaBody.innerHTML = html;
      if (box) box.innerHTML = "";
      syncBodyScrollLock();
      return;
    }

    const mine = Object.entries(allChallenges)
      .filter(
        ([, v]) =>
          v &&
          !v.archived &&
          (v.createdBy === uid || (v.members && v.members[uid])) &&
          !["completed", "draw", "failed", "cancelled"].includes(v.status)
      )
      .sort((a, b) => (b[1].createdAt || 0) - (a[1].createdAt || 0));

    const history = Object.entries(allChallenges)
      .filter(
        ([, v]) =>
          v &&
          (v.createdBy === uid || (v.members && v.members[uid])) &&
          (["completed", "draw", "failed", "cancelled"].includes(v.status) || v.archived)
      )
      .sort((a, b) => (b[1].endedAt || b[1].createdAt || 0) - (a[1].endedAt || a[1].createdAt || 0));

    const activeCh = activeCode ? allChallenges[activeCode] : null;
    const shouldDirectTimer = !!(
      uid &&
      playerProfile?.name &&
      activeCh &&
      activeCh.status === "active" &&
      activeCh.members?.[uid]
    );
    const isMatchView = !!(uid && playerProfile?.name && activeCh && !shouldDirectTimer);

    updateArenaHeaderTitle(isMatchView ? activeCh : null);

    let viewHtml = "";
    if (isMatchView) viewHtml = renderMatchView(activeCh);
    else if (currentView === "create") viewHtml = renderCreateView();
    else if (currentView === "find") viewHtml = renderFindView();
    else if (currentView === "join") viewHtml = renderJoinView();
    else if (currentView === "history") viewHtml = renderHistoryView(history);
    else viewHtml = renderLobbyView(mine, history);

    const renderedShell = `
      <div class="tka-root">
        <div class="tka-status-bar ${statusBannerMsg ? "" : "tka-hidden"}">
          <span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;">${esc(statusBannerMsg)}</span>
          <button type="button" class="tka-status-close" onclick="taskoraClearStatus()"><i class="fa-solid fa-xmark"></i></button>
        </div>
        ${viewHtml}
      </div>
    `;

    if (fullArenaBody) fullArenaBody.innerHTML = renderedShell;
    if (box) box.innerHTML = "";

    renderPublicChallenges();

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
      ["completed", "draw", "failed"].includes(allChallenges[activeCode].status) &&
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
              <div style="font-size:13px;font-weight:700;color:#ffffff;">${esc(ch.title || "Focus Battle")}</div>
              <div style="font-size:11px;color:#c4b5fd;">${esc(ch.creatorName || "Player")}</div>
            </div>
            <span class="tka-mono" style="font-size:11px;font-weight:800;color:#fbbf24;">${Number(ch.stake || 0)} pts</span>
          </div>
          <button type="button" class="tka-btn tka-btn-gold" style="width:100%;margin-top:10px;min-height:38px;" onclick="taskoraOpenJoinCode('${escJsAttr(code)}')">
            Join
          </button>
        </div>`
          )
          .join("")
      : '<div style="text-align:center;font-size:12px;color:#a5b4fc;padding:12px;">No open battles</div>';
  }

  /* ==========================================================================
     CREATE BATTLE STEPPERS & INPUT HANDLERS
     ========================================================================== */

  function clampBattleDuration(val, unit) {
    const n = Math.max(1, Math.round(Number(val) || 1));
    if (unit === "hr") return Math.min(24, n);
    return Math.min(1440, n);
  }

  window.taskoraUpdateCreateTitle = (val) => {
    createForm.title = String(val || "").slice(0, 40);
  };

  window.taskoraSetCreateStake = (val) => {
    const n = Math.max(1, Math.min(100000, Math.round(Number(val) || 100)));
    createForm.stake = n;
    render(true);
  };

  window.taskoraStepCreateStake = (delta) => {
    const next = Math.max(1, Math.min(100000, (Number(createForm.stake) || 100) + delta));
    createForm.stake = next;
    playTacticalSfx("click");
    render(true);
  };

  window.taskoraSetCreateGoalValue = (val) => {
    createFormGoalTouched = true;
    createForm.goalValue = clampBattleDuration(val, createForm.goalUnit);
    render(true);
  };

  window.taskoraSetCreateGoalUnit = (unit) => {
    createFormGoalTouched = true;
    const nextUnit = unit === "hr" ? "hr" : "min";
    createForm.goalUnit = nextUnit;
    createForm.goalValue = clampBattleDuration(createForm.goalValue, nextUnit);
    playTacticalSfx("click");
    render(true);
  };

  window.taskoraSetCreateDeadlineValue = (val) => {
    createForm.deadlineValue = clampBattleDuration(val, createForm.deadlineUnit);
    render(true);
  };

  window.taskoraSetCreateDeadlineUnit = (unit) => {
    const nextUnit = unit === "hr" ? "hr" : "min";
    createForm.deadlineUnit = nextUnit;
    createForm.deadlineValue = clampBattleDuration(createForm.deadlineValue, nextUnit);
    playTacticalSfx("click");
    render(true);
  };

  window.taskoraSetHistoryFilter = (filter) => {
    historyFilter = ["all", "wins", "losses"].includes(filter) ? filter : "all";
    playTacticalSfx("click");
    render(true);
  };

  window.taskoraOpenHistoryFromResult = () => {
    $("battleResultModal")?.classList.remove("active");
    $("battleTimerScreen")?.classList.remove("active");
    activeCode = "";
    currentView = "history";
    render(true);
    syncBodyScrollLock();
  };

  /* ==========================================================================
     NAVIGATION & GROUP-BY-GROUP TASK SELECTION HOOKS
     ========================================================================== */

  window.taskoraOpenNotifications = () => {
    if (typeof window.openNotifModal === "function") {
      window.openNotifModal();
      setTimeout(syncNotificationBadge, 150);
    }
  };

  window.taskoraHandleHeaderBack = () => {
    if (isEditingProfile) {
      isEditingProfile = false;
      render(true);
      return;
    }
    const activeCh = activeCode ? allChallenges[activeCode] : null;
    if (activeCh) {
      window.taskoraBackToChallengeList();
      return;
    }
    if (currentView === "join") {
      window.taskoraSetArenaView("find");
      return;
    }
    if (currentView === "create" || currentView === "find" || currentView === "history") {
      window.taskoraSetArenaView("lobby");
      return;
    }
    window.taskoraExitChallengeToMain();
  };

  window.taskoraExitChallengeToMain = () => {
    isChallengeOpen = false;
    isEditingProfile = false;
    openCustomDropdown = null;
    $("tkaFullArena")?.classList.remove("active");
    $("battleTimerScreen")?.classList.remove("active");
    $("battlePomoSettingsModal")?.classList.remove("active");
    $("battleResultModal")?.classList.remove("active");
    $("tkaConfirmCancelModal")?.classList.remove("active");
    $("tkaErrorPopupModal")?.classList.remove("active");
    $("chPointsModal")?.classList.remove("active", "flex");
    hideHostChallengeContainerIfOpen();
    hostContainerWasVisible = false;
    syncBodyScrollLock();

    if (origCloseChallenges) {
      try {
        origCloseChallenges();
      } catch (_) {}
    } else if (typeof window.taskoraCloseChallenges === "function") {
      try {
        window.taskoraCloseChallenges();
      } catch (_) {}
    } else if (typeof window.switchTab === "function") {
      try {
        window.switchTab("home");
      } catch (_) {
        try {
          window.switchTab("tasks");
        } catch (__) {}
      }
    } else if (typeof window.showView === "function") {
      try {
        window.showView("main");
      } catch (_) {}
    }

    try {
      const navBtns = document.querySelectorAll(
        '[data-tab="home"], [data-tab="tasks"], [data-view="home"], [data-view="tasks"], #navHomeBtn, #navTasksBtn, nav button, .bottom-nav button, .nav-item'
      );
      for (const btn of navBtns) {
        const lbl = String(btn.getAttribute("data-tab") || btn.getAttribute("data-view") || btn.textContent || "")
          .trim()
          .toLowerCase();
        if (lbl === "home" || lbl === "tasks") {
          btn.click();
          break;
        }
      }
    } catch (_) {}
  };

  window.taskoraToggleCustomDropdown = (id, ev) => {
    if (ev && typeof ev.stopPropagation === "function") ev.stopPropagation();
    openCustomDropdown = openCustomDropdown === id ? null : id;
    render(true);
  };

  window.taskoraSetArenaView = (view) => {
    isChallengeOpen = true;
    isEditingProfile = false;
    currentView = view || "lobby";
    openCustomDropdown = null;
    if (view === "create") {
      syncCreateFormWithMainTimerDefaults(false);
    }
    if (view !== "match") activeCode = "";
    if (view === "find") window.taskoraRefreshPublicChallenges?.();
    render(true);
  };

  window.taskoraSetCreateMode = (mode) => {
    createForm.mode = mode === "minitasks" ? "minitasks" : "timer";
    openCustomDropdown = null;
    if (createForm.mode === "minitasks") {
      syncTaskSelectionForm(createForm);
    }
    playTacticalSfx("click");
    render(true);
  };

  window.taskoraSelectBattleGroup = (prefix, groupId) => {
    const formObj = prefix === "join" ? joinTaskForm : createForm;
    formObj.activeGroupId = String(groupId || "");
    openCustomDropdown = null;
    syncTaskSelectionForm(formObj);
    playTacticalSfx("click");
    render(true);
  };
  window.taskoraSelectBattleGroup_create = (groupId) => window.taskoraSelectBattleGroup("create", groupId);
  window.taskoraSelectBattleGroup_join = (groupId) => window.taskoraSelectBattleGroup("join", groupId);

  window.taskoraStepBattleGroup = (prefix, delta) => {
    const formObj = prefix === "join" ? joinTaskForm : createForm;
    const { groups } = syncTaskSelectionForm(formObj);
    if (!groups.length) return;
    const idx = groups.findIndex((g) => g.id === formObj.activeGroupId);
    const nextIdx = ((idx === -1 ? 0 : idx) + delta + groups.length) % groups.length;
    formObj.activeGroupId = groups[nextIdx].id;
    openCustomDropdown = null;
    playTacticalSfx("click");
    render(true);
  };

  window.taskoraToggleBattleMiniTaskKey = (prefix, key) => {
    const formObj = prefix === "join" ? joinTaskForm : createForm;
    const { availableMiniKeyMap } = syncTaskSelectionForm(formObj);
    const current = Array.isArray(formObj.selectedMiniTasks) ? formObj.selectedMiniTasks : [];
    const existsIdx = current.findIndex((m) => m.key === key);
    if (existsIdx >= 0) {
      current.splice(existsIdx, 1);
    } else {
      const entry = availableMiniKeyMap.get(key);
      if (entry) current.push(entry);
    }
    formObj.selectedMiniTasks = current;
    formObj.selectedMiniTaskIds = current.map((m) => m.id);
    playTacticalSfx("click");
    render(true);
  };

  window.taskoraToggleAllInTask = (prefix, taskId) => {
    const formObj = prefix === "join" ? joinTaskForm : createForm;
    const { activeGroup, availableMiniKeyMap } = syncTaskSelectionForm(formObj);
    if (!activeGroup) return;
    const task = activeGroup.tasks.find((t) => t.id === taskId);
    if (!task) return;
    const taskKeys = task.miniTasks.map((m) => `${task.id}::${m.id}`);
    const currentMap = new Map((formObj.selectedMiniTasks || []).map((m) => [m.key, m]));
    const allSelected = taskKeys.every((k) => currentMap.has(k));
    if (allSelected) {
      taskKeys.forEach((k) => currentMap.delete(k));
    } else {
      taskKeys.forEach((k) => {
        const entry = availableMiniKeyMap.get(k);
        if (entry) currentMap.set(k, entry);
      });
    }
    formObj.selectedMiniTasks = Array.from(currentMap.values());
    formObj.selectedMiniTaskIds = formObj.selectedMiniTasks.map((m) => m.id);
    playTacticalSfx("click");
    render(true);
  };

  window.taskoraToggleAllInGroup = (prefix) => {
    const formObj = prefix === "join" ? joinTaskForm : createForm;
    const { activeGroup, availableMiniKeyMap } = syncTaskSelectionForm(formObj);
    if (!activeGroup) return;
    const groupKeys = [];
    activeGroup.tasks.forEach((t) => {
      t.miniTasks.forEach((m) => groupKeys.push(`${t.id}::${m.id}`));
    });
    const currentMap = new Map((formObj.selectedMiniTasks || []).map((m) => [m.key, m]));
    const allSelected = groupKeys.every((k) => currentMap.has(k));
    if (allSelected) {
      groupKeys.forEach((k) => currentMap.delete(k));
    } else {
      groupKeys.forEach((k) => {
        const entry = availableMiniKeyMap.get(k);
        if (entry) currentMap.set(k, entry);
      });
    }
    formObj.selectedMiniTasks = Array.from(currentMap.values());
    formObj.selectedMiniTaskIds = formObj.selectedMiniTasks.map((m) => m.id);
    playTacticalSfx("click");
    render(true);
  };

  window.taskoraClearAllSelectedMiniTasks = (prefix) => {
    const formObj = prefix === "join" ? joinTaskForm : createForm;
    formObj.selectedMiniTasks = [];
    formObj.selectedMiniTaskIds = [];
    playTacticalSfx("click");
    render(true);
  };

  // Backwards-compatible aliases for legacy callers
  window.taskoraSelectBattleProject = (prefix, projectId) =>
    window.taskoraSelectBattleGroup(prefix, `proj:${projectId}`);
  window.taskoraSelectBattleProject_create = (projectId) =>
    window.taskoraSelectBattleProject("create", projectId);
  window.taskoraSelectBattleProject_join = (projectId) =>
    window.taskoraSelectBattleProject("join", projectId);
  window.taskoraSelectAllMiniTasks = (prefix) => window.taskoraToggleAllInGroup(prefix);

  window.taskoraSelectBattleLayout = (prefix, layoutId) => {
    const valid = getBattleLayoutMeta(layoutId).id;
    if (prefix === "join") {
      joinTaskForm.layout = valid;
    } else {
      createForm.layout = valid;
    }
    openCustomDropdown = null;
    playTacticalSfx("click");
    render(true);
  };
  window.taskoraSelectBattleLayout_create = (layoutId) => window.taskoraSelectBattleLayout("create", layoutId);
  window.taskoraSelectBattleLayout_join = (layoutId) => window.taskoraSelectBattleLayout("join", layoutId);

  window.taskoraToggleHistoryRow = (code) => {
    expandedHistoryCode = expandedHistoryCode === code ? null : code;
    render(true);
  };

  window.taskoraClearStatus = () => {
    setStatusMessage("");
  };

  /* ==========================================================================
     JOIN CODE LOOKUP & PREVIEW
     ========================================================================== */

  let lookupTimer = null;

  window.taskoraHandleJoinCodeInput = (val) => {
    const cleaned = String(val || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
    joinInputCode = cleaned;
    const inp = $("challengeJoinCode");
    if (inp && inp.value !== cleaned) inp.value = cleaned;

    joinLookupError = "";
    if (cleaned.length < 5) {
      joinPreview = null;
      clearTimeout(lookupTimer);
      return;
    }
    clearTimeout(lookupTimer);
    lookupTimer = setTimeout(() => {
      window.taskoraLookupJoinCode(cleaned);
    }, 220);
  };

  window.taskoraLookupJoinCode = async (rawCode) => {
    const code = String(rawCode || "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
    joinInputCode = code;
    if (code.length < 5) {
      joinLookupError = "Enter a valid battle code.";
      joinPreview = null;
      render(true);
      return;
    }
    if (!db) {
      joinLookupError = "Connecting to database…";
      render(true);
      return;
    }
    joinLookupPending = true;
    joinLookupError = "";
    render(true);
    try {
      const snap = await get(ref(db, "challenges/" + code));
      if (!snap.exists()) {
        joinPreview = null;
        joinLookupError = "Battle not found.";
      } else {
        const ch = snap.val();
        const creator = ch.members?.[ch.createdBy] || Object.values(ch.members || {})[0];
        joinPreview = {
          code,
          mode: getBattleMode(ch),
          layout: getBattleLayoutMeta(ch.layout).id,
          title: ch.title || "Focus Battle",
          stake: Number(ch.stake || 0),
          goalMinutes: Number(ch.goalMinutes || 25),
          deadlineHours: Number(ch.deadlineHours || 1),
          deadlineMinutes: Number(ch.deadlineMinutes || 0),
          status: ch.status || "open",
          rivalName: ch.creatorName || creator?.name || "Rival",
          rivalAvatarId: ch.creatorAvatarId || creator?.avatarId || "",
          rivalAvatarUrl: ch.creatorAvatarUrl || creator?.avatarUrl || "",
          rivalPhotoUrl: ch.creatorPhotoUrl || creator?.photoUrl || "",
        };
        joinTaskForm.layout = joinPreview.layout;
        if (joinPreview.mode === "minitasks") {
          syncTaskSelectionForm(joinTaskForm);
        }
        if (ch.status !== "open") {
          joinLookupError = "This battle is already " + ch.status + ".";
        }
      }
    } catch (e) {
      joinPreview = null;
      joinLookupError = permHint(e);
    } finally {
      joinLookupPending = false;
      render(true);
    }
  };

  window.taskoraOpenJoinCode = async (code) => {
    const cleaned = String(code || "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
    isChallengeOpen = true;
    joinInputCode = cleaned;
    joinPreview = null;
    joinLookupError = "";
    currentView = "join";
    render(true);
    if (cleaned.length >= 5) {
      await window.taskoraLookupJoinCode(cleaned);
    }
  };

  /* ==========================================================================
     MODALS, PROFILE SYNC & UNIFIED PROFILE SETUP / EDIT
     ========================================================================== */

  function openPointsModal(needed, title = "Not Enough Points", message = "") {
    ensureArenaOverlays();
    const m = $("chPointsModal");
    if (!m) {
      showError(message || `Need ${needed} PTS (Balance: ${points()} PTS).`, title);
      return;
    }
    if ($("chPointsTitle")) $("chPointsTitle").textContent = title;
    if ($("chPointsMessage")) {
      $("chPointsMessage").textContent = message || `You need ${needed} PTS to join this battle.`;
    }
    if ($("chPointsCurrent")) $("chPointsCurrent").textContent = points().toLocaleString() + " PTS";
    if ($("chPointsNeeded")) $("chPointsNeeded").textContent = Number(needed || 0).toLocaleString() + " PTS";
    m.classList.remove("hidden");
    m.classList.add("active");
    syncBodyScrollLock();
  }

  window.taskoraClosePointsModal = () => {
    const m = $("chPointsModal");
    if (m) {
      m.classList.add("hidden");
      m.classList.remove("active");
    }
    syncBodyScrollLock();
  };

  function showConfirmModal(title, desc, confirmLabel = "Confirm") {
    ensureArenaOverlays();
    return new Promise((resolve) => {
      const modal = $("tkaConfirmCancelModal");
      if (!modal) {
        resolve(false);
        return;
      }
      if ($("tkaConfirmTitle")) $("tkaConfirmTitle").textContent = title;
      if ($("tkaConfirmDesc")) $("tkaConfirmDesc").textContent = desc;
      const yesBtn = $("tkaConfirmYes");
      const noBtn = $("tkaConfirmNo");
      if (yesBtn) yesBtn.textContent = confirmLabel;

      const finish = (val) => {
        modal.classList.remove("active");
        syncBodyScrollLock();
        resolve(val);
      };

      if (yesBtn) yesBtn.onclick = () => finish(true);
      if (noBtn) noBtn.onclick = () => finish(false);
      modal.onclick = (ev) => {
        if (ev.target === modal) finish(false);
      };

      modal.classList.add("active");
      syncBodyScrollLock();
    });
  }

  window.taskoraUseHostProfileForReg = () => {
    const host = getHostProfileInfo();
    const inp = $("tkaRegNameInput");
    if (inp) inp.value = host.name;
    if ($("challengePlayerName")) $("challengePlayerName").value = host.name;
    playTacticalSfx("click");
    notifyToast(`Selected profile name: ${host.name}`, "success");
  };

  window.taskoraEditPlayerName = () => {
    isChallengeOpen = true;
    isEditingProfile = true;
    render(true);
    syncBodyScrollLock();
    setTimeout(() => $("tkaRegNameInput")?.focus(), 40);
  };

  window.taskoraCloseProfileEditor = () => {
    isEditingProfile = false;
    render(true);
    syncBodyScrollLock();
  };

  window.taskoraOpenMainProfileFromArena = () => {
    const fullArena = $("tkaFullArena");
    const timerScreen = $("battleTimerScreen");
    const wasTimerOpen = timerScreen?.classList.contains("active");

    if (fullArena) fullArena.style.display = "none";
    if (timerScreen && wasTimerOpen) timerScreen.style.display = "none";
    document.body.classList.remove("tka-no-scroll");

    if (typeof window.openProfile === "function") {
      window.openProfile();
    } else {
      const btn = $("tdAvatarBtn");
      if (btn) btn.click();
    }

    const restoreArena = () => {
      if (fullArena) fullArena.style.display = "";
      if (timerScreen && wasTimerOpen) timerScreen.style.display = "";
      syncMainProfilePhotoSilently();
      render(true);
      updateBattleTimerUI();
      syncBodyScrollLock();
    };

    const fpPage = $("fpPage");
    if (fpPage) {
      const obs = new MutationObserver(() => {
        if (!fpPage.classList.contains("open")) {
          obs.disconnect();
          restoreArena();
        }
      });
      obs.observe(fpPage, { attributes: true, attributeFilter: ["class", "style"] });
    } else {
      setTimeout(restoreArena, 400);
    }
  };

  window.taskoraOpenMainTimerSettingsFromArena = () => {
    window.taskoraClosePomoSettingsModal();
    const fullArena = $("tkaFullArena");
    const timerScreen = $("battleTimerScreen");
    const wasTimerOpen = timerScreen?.classList.contains("active");

    if (typeof window.openSettingsModal !== "function") {
      notifyToast("Main settings modal is unavailable on this screen.", "info");
      return;
    }

    if (fullArena) fullArena.style.display = "none";
    if (timerScreen && wasTimerOpen) timerScreen.style.display = "none";
    document.body.classList.remove("tka-no-scroll");

    window.openSettingsModal("rules");

    const restoreArena = () => {
      if (fullArena) fullArena.style.display = "";
      if (timerScreen && wasTimerOpen) timerScreen.style.display = "";
      // Clear local override so Main Taskora settings take effect immediately
      try {
        localStorage.removeItem(POMO_STORAGE_KEY);
      } catch (_) {}
      syncCreateFormWithMainTimerDefaults(false);
      if (activeCode && allChallenges[activeCode]) {
        ensureBattlePomodoro(activeCode, allChallenges[activeCode]);
      }
      render(true);
      updateBattleTimerUI();
      syncBodyScrollLock();
      notifyToast("Synced with Main Focus Timer settings", "success");
    };

    const settingsModal = $("settingsModal");
    if (settingsModal) {
      const obs = new MutationObserver(() => {
        if (settingsModal.classList.contains("hidden")) {
          obs.disconnect();
          restoreArena();
        }
      });
      obs.observe(settingsModal, { attributes: true, attributeFilter: ["class", "style"] });
    } else {
      setTimeout(restoreArena, 400);
    }
  };

  /* ==========================================================================
     ACTIVE POMODORO FOCUS TIMER ENGINE
     Strict workflow: 25m Focus -> auto 5m Break -> auto end & STOP -> manual Start
     ========================================================================== */

  const battleEphemeralTasks = {};
  const breakCommitPending = new Set();
  const breakEndCommitPending = new Set();

  function getLocalTimerMeta(code) {
    try {
      const raw = localStorage.getItem("taskora_battle_tmeta_" + code);
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch (_) {
      return {};
    }
  }

  function setLocalTimerMeta(code, patch) {
    try {
      if (!code) return;
      if (patch === null) {
        localStorage.removeItem("taskora_battle_tmeta_" + code);
        localStorage.removeItem("taskora_battle_saved_sec_" + code);
        return;
      }
      const next = { ...getLocalTimerMeta(code), ...patch };
      localStorage.setItem("taskora_battle_tmeta_" + code, JSON.stringify(next));
      if ("savedWorkRemainingSec" in patch) {
        if (patch.savedWorkRemainingSec && Number(patch.savedWorkRemainingSec) > 0) {
          localStorage.setItem(
            "taskora_battle_saved_sec_" + code,
            String(Math.round(Number(patch.savedWorkRemainingSec)))
          );
        } else {
          localStorage.removeItem("taskora_battle_saved_sec_" + code);
        }
      }
    } catch (_) {}
  }

  function getLocalSavedWorkSec(code) {
    const meta = getLocalTimerMeta(code);
    if (Number(meta.savedWorkRemainingSec) > 0) return Math.round(Number(meta.savedWorkRemainingSec));
    try {
      const v = Number(localStorage.getItem("taskora_battle_saved_sec_" + code) || 0);
      return Number.isFinite(v) && v > 0 ? Math.round(v) : 0;
    } catch (_) {
      return 0;
    }
  }

  function setLocalSavedWorkSec(code, sec) {
    setLocalTimerMeta(code, {
      savedWorkRemainingSec: sec && Number(sec) > 0 ? Math.round(Number(sec)) : null,
    });
  }

  function cleanupEphemeralBattleTask(code) {
    if (code) {
      delete battleEphemeralTasks[code];
      setLocalTimerMeta(code, null);
    }
    const appState = state();
    if (!appState) return;
    if (Array.isArray(appState.tasks)) {
      const cleaned = appState.tasks.filter((t) => !String(t?.id || "").startsWith("__taskora_battle__"));
      if (cleaned.length !== appState.tasks.length) {
        appState.tasks = cleaned;
        save();
      }
    }
    if (appState.focusTimer && String(appState.focusTimer.taskId || "").startsWith("__taskora_battle__")) {
      appState.focusTimer = {
        taskId: null,
        running: false,
        endAt: null,
        phaseEndAt: null,
        lastTickAt: null,
      };
      save();
    }
  }

  function ensureBattlePomodoro(code, ch) {
    const appState = state();
    if (!appState) return null;
    const taskId = "__taskora_battle__" + code;

    if (Array.isArray(appState.tasks) && appState.tasks.some((t) => String(t?.id || "").startsWith("__taskora_battle__"))) {
      appState.tasks = appState.tasks.filter((t) => !String(t?.id || "").startsWith("__taskora_battle__"));
      save();
    }

    const defaults = getPomoDefaults();
    const goalMin = Math.max(1, Number(ch.goalMinutes ?? ch.goal ?? defaults.work));
    const goalMs = goalMin * 60000;
    const me = ch.members?.[uid];
    const meta = getLocalTimerMeta(code);

    let task = battleEphemeralTasks[code];
    if (!task) {
      const effectiveWork = Math.min(defaults.work, goalMin);
      const savedSec = Number(me?.savedWorkRemainingSec || getLocalSavedWorkSec(code) || 0);
      const initialPhase = me?.phase === "short" || me?.phase === "long" ? me.phase : "work";
      const myElapsed = getValidElapsedMs(me, goalMs);
      const remGoalSec = Math.max(1, Math.ceil(Math.max(1000, goalMs - myElapsed) / 1000));
      const persistedBreakEndAt = Number(me?.breakEndAt || meta.breakEndAt || 0);
      const persistedBreakRem = Number(me?.savedBreakRemainingSec || meta.savedBreakRemainingSec || 0);

      let initialRem = Math.min(effectiveWork * 60, remGoalSec);
      if (initialPhase === "short" || initialPhase === "long") {
        const defaultBreakSec = (initialPhase === "long" ? defaults.long : defaults.short) * 60;
        if (persistedBreakEndAt > nowMs()) {
          initialRem = Math.max(1, Math.ceil((persistedBreakEndAt - nowMs()) / 1000));
        } else if (persistedBreakRem > 0) {
          initialRem = persistedBreakRem;
        } else {
          initialRem = defaultBreakSec;
        }
      } else if (savedSec > 0) {
        initialRem = Math.min(savedSec, remGoalSec);
      }

      task = {
        id: taskId,
        title: ch.title || "Focus Battle",
        focus: {
          workMin: effectiveWork,
          shortMin: defaults.short,
          longMin: defaults.long,
          longEvery: defaults.every,
          phase: initialPhase,
          sessionCount: Number(me?.sessionCount || meta.sessionCount || 0),
          remainingSec: initialRem,
          savedWorkRemainingSec: savedSec > 0 ? savedSec : null,
          totalFocusSec: 0,
          completedPomodoros: Number(me?.completedPomodoros || meta.completedPomodoros || 0),
          awaitingManualStart: me?.stage === "awaiting_next" || meta.stage === "awaiting_next",
        },
      };
      battleEphemeralTasks[code] = task;
    }

    if (!task.focus.savedWorkRemainingSec) {
      const fallbackSaved = Number(me?.savedWorkRemainingSec || getLocalSavedWorkSec(code) || 0);
      if (fallbackSaved > 0) task.focus.savedWorkRemainingSec = fallbackSaved;
    }

    // Keep sessionCount & completedPomodoros synced from DB
    if (Number(me?.sessionCount || 0) > Number(task.focus.sessionCount || 0)) {
      task.focus.sessionCount = Number(me.sessionCount);
    }
    if (Number(me?.completedPomodoros || 0) > Number(task.focus.completedPomodoros || 0)) {
      task.focus.completedPomodoros = Number(me.completedPomodoros);
    }

    const effectiveWork = Math.min(defaults.work, goalMin);
    if (!me?.runningSince && !appState.focusTimer?.running) {
      task.focus.workMin = effectiveWork;
      task.focus.shortMin = defaults.short;
      task.focus.longMin = defaults.long;
      task.focus.longEvery = defaults.every;
    }

    if (!appState.focusTimer || appState.focusTimer.taskId !== taskId) {
      const isBreak = task.focus.phase === "short" || task.focus.phase === "long";
      const persistedBreakEndAt = Number(me?.breakEndAt || meta.breakEndAt || 0);
      const persistedWorkEndAt = Number(me?.workEndAt || meta.workEndAt || 0);
      const isRunningBreak = isBreak && persistedBreakEndAt > 0;
      const isRunningWork = !isBreak && Boolean(me?.runningSince);
      appState.focusTimer = {
        taskId,
        running: isRunningBreak || isRunningWork,
        endAt: isRunningBreak ? persistedBreakEndAt : isRunningWork && persistedWorkEndAt ? persistedWorkEndAt : null,
        phaseEndAt: isRunningBreak ? persistedBreakEndAt : isRunningWork && persistedWorkEndAt ? persistedWorkEndAt : null,
        lastTickAt: null,
      };
    }

    return { app: appState, task, timer: appState.focusTimer };
  }

  /**
   * Commits completion of a focus work section (e.g., 25m) to Firebase.
   * - If the battle's total goal is now reached (e.g., final 5m of a 30m goal), marks finished.
   * - Otherwise transitions to break (`short` or `long`) with persisted `breakEndAt` (when autoBreak is ON),
   *   OR if the break already expired while the user was away/asleep, transitions straight to
   *   `awaiting_next` with timer STOPPED so the user manually presses Play!
   */
  async function commitWorkSectionCompleteInDb(code, ch, workExpiredAt, nextPhase, breakSec, autoBreak) {
    if (!db || !uid || !code || !ch || breakCommitPending.has(code)) return;
    const me = ch.members?.[uid];
    if (!me || !me.runningSince) return;
    breakCommitPending.add(code);
    try {
      const defaults = getPomoDefaults();
      const goalMs = Number(ch.goalMinutes ?? ch.goal ?? defaults.work) * 60000;
      const isMini = getBattleMode(ch) === "minitasks";
      const stopTs = Math.max(Number(me.runningSince), Number(workExpiredAt) || nowMs());
      const now = nowMs();
      const breakEndAt = autoBreak ? stopTs + breakSec * 1000 : null;
      const breakAlreadyPassed = autoBreak && now >= breakEndAt;

      let committedOutcome = "break_started";

      await runSafeTransaction(ref(db, "challenges/" + code + "/members/" + uid), (cur) => {
        if (!cur || !cur.runningSince) return;
        const delta = Math.max(0, Math.min(stopTs, now) - Number(cur.runningSince));
        const nextMs = Math.min(goalMs, Number(cur.elapsedMs || 0) + delta);
        const done = nextMs >= goalMs;
        const nextSessionCount = (Number(cur.sessionCount) || 0) + 1;
        const nextCompletedPomos = (Number(cur.completedPomodoros) || 0) + 1;
        const scoreObj = computeBattleScore(nextMs, Number(cur.completedMiniTasksCount || 0), isMini, done);

        cur.elapsedMs = nextMs;
        cur.runningSince = null;
        cur.workEndAt = null;
        cur.savedBreakRemainingSec = null;
        cur.sessionCount = nextSessionCount;
        cur.completedPomodoros = nextCompletedPomos;
        cur.battleScore = scoreObj.totalPoints;

        if (done) {
          cur.phase = "work";
          cur.stage = "completed";
          cur.breakEndAt = null;
          cur.savedWorkRemainingSec = null;
          cur.finishedAt = Math.min(stopTs, now);
          committedOutcome = "goal_done";
        } else if (breakAlreadyPassed) {
          const remGoalSec = Math.max(1, Math.ceil(Math.max(1000, goalMs - nextMs) / 1000));
          const nextFocusSec = Math.min(defaults.work * 60, remGoalSec);
          cur.phase = "work";
          cur.stage = "awaiting_next";
          cur.breakEndAt = null;
          cur.savedWorkRemainingSec = nextFocusSec;
          committedOutcome = "break_already_ended";
        } else {
          cur.phase = nextPhase || "short";
          cur.stage = autoBreak ? "break" : "break_paused";
          cur.breakEndAt = breakEndAt;
          cur.savedWorkRemainingSec = null;
          committedOutcome = autoBreak ? "break_started" : "break_paused";
        }
        return cur;
      });

      const localTask = battleEphemeralTasks[code];
      if (committedOutcome === "goal_done") {
        setLocalTimerMeta(code, null);
        await checkBattleCompletionOrDeadline(code, allChallenges[code] || ch);
      } else if (committedOutcome === "break_already_ended") {
        const myElapsed = Number(allChallenges[code]?.members?.[uid]?.elapsedMs || 0);
        const remGoalSec = Math.max(1, Math.ceil(Math.max(1000, goalMs - myElapsed) / 1000));
        const nextSec = Math.min(defaults.work * 60, remGoalSec);
        if (localTask) {
          localTask.focus.phase = "work";
          localTask.focus.remainingSec = nextSec;
          localTask.focus.savedWorkRemainingSec = nextSec;
          localTask.focus.awaitingManualStart = true;
        }
        const appState = state();
        if (appState?.focusTimer?.taskId === "__taskora_battle__" + code) {
          appState.focusTimer.running = false;
          appState.focusTimer.phaseEndAt = null;
          appState.focusTimer.endAt = null;
        }
        setLocalTimerMeta(code, {
          workEndAt: null,
          breakEndAt: null,
          savedBreakRemainingSec: null,
          savedWorkRemainingSec: nextSec,
          stage: "awaiting_next",
        });
        triggerMainTimerFeedback("break_end");
        notifyToast(`Break ended! Tap Play to start next section (${fmt(nextSec * 1000)}).`, "info");
      } else if (committedOutcome === "break_started") {
        setLocalTimerMeta(code, {
          workEndAt: null,
          breakEndAt,
          savedBreakRemainingSec: null,
          savedWorkRemainingSec: null,
          stage: "break",
        });
      } else {
        setLocalTimerMeta(code, {
          workEndAt: null,
          breakEndAt: null,
          savedBreakRemainingSec: breakSec,
          savedWorkRemainingSec: null,
          stage: "break_paused",
        });
      }
      save();
      updateBattleTimerUI();
    } catch (e) {
      console.warn("[Taskora break commit]", e);
    } finally {
      breakCommitPending.delete(code);
    }
  }

  /**
   * Commits end of a break phase (`short` or `long`) to Firebase and ALWAYS STOPS
   * the timer so the player must manually start the next focus section.
   */
  async function commitBreakEndInDb(code, ch, nextWorkSec) {
    if (!db || !uid || !code || !ch || breakEndCommitPending.has(code)) return;
    breakEndCommitPending.add(code);
    try {
      await runSafeTransaction(ref(db, "challenges/" + code + "/members/" + uid), (cur) => {
        if (!cur || cur.finishedAt) return;
        cur.phase = "work";
        cur.breakEndAt = null;
        cur.savedBreakRemainingSec = null;
        cur.runningSince = null;
        cur.workEndAt = null;
        cur.savedWorkRemainingSec = nextWorkSec;
        cur.stage = "awaiting_next";
        return cur;
      });

      setLocalTimerMeta(code, {
        workEndAt: null,
        breakEndAt: null,
        savedBreakRemainingSec: null,
        savedWorkRemainingSec: nextWorkSec,
        stage: "awaiting_next",
      });
      save();
      updateBattleTimerUI();
    } catch (e) {
      console.warn("[Taskora break end commit]", e);
    } finally {
      breakEndCommitPending.delete(code);
    }
  }

  function tickBattlePomodoro(code, ch, me) {
    const ctx = ensureBattlePomodoro(code, ch);
    if (!ctx) return null;
    const { task, timer } = ctx;
    const f = task.focus;
    const defaults = getPomoDefaults();
    const goalMs = Number(ch.goalMinutes ?? ch.goal ?? defaults.work) * 60000;
    const now = nowMs();
    const meta = getLocalTimerMeta(code);

    const isBreakPhase = f.phase === "short" || f.phase === "long";

    if (!isBreakPhase) {
      if (me?.runningSince) {
        timer.running = true;
        f.awaitingManualStart = false;
        const dbWorkEnd = Number(me.workEndAt || meta.workEndAt || 0);
        if (dbWorkEnd > 0) {
          timer.phaseEndAt = dbWorkEnd;
          timer.endAt = dbWorkEnd;
        } else if (!timer.phaseEndAt) {
          const fallbackEnd = Number(me.runningSince) + Math.max(1, Number(f.remainingSec || f.workMin * 60)) * 1000;
          timer.phaseEndAt = fallbackEnd;
          timer.endAt = fallbackEnd;
        }
      } else {
        timer.running = false;
        timer.phaseEndAt = null;
        timer.endAt = null;
        if (me?.stage === "awaiting_next" || meta.stage === "awaiting_next") {
          f.awaitingManualStart = true;
        }
      }
    } else {
      const dbBreakEnd = Number(me?.breakEndAt || meta.breakEndAt || 0);
      if (dbBreakEnd > 0) {
        timer.running = true;
        timer.phaseEndAt = dbBreakEnd;
        timer.endAt = dbBreakEnd;
      } else if (timer.running && !timer.phaseEndAt) {
        timer.phaseEndAt = now + Math.max(1, Number(f.remainingSec || 1)) * 1000;
        timer.endAt = timer.phaseEndAt;
      }
    }

    if (timer.running && timer.phaseEndAt) {
      if (timer.phaseEndAt > now) {
        f.remainingSec = Math.max(0, Math.ceil((timer.phaseEndAt - now) / 1000));
        return ctx;
      }

      // Current phase expired!
      if (!isBreakPhase) {
        // Focus section ended!
        const expiredAt = timer.phaseEndAt;
        const deltaMs = me?.runningSince ? Math.max(0, Math.min(expiredAt, now) - Number(me.runningSince)) : 0;
        const projectedElapsedMs = Math.min(goalMs, Number(me?.elapsedMs || 0) + deltaMs);

        if (projectedElapsedMs >= goalMs) {
          // Total battle goal achieved
          f.remainingSec = 0;
          timer.running = false;
          timer.phaseEndAt = null;
          timer.endAt = null;
          commitWorkSectionCompleteInDb(code, ch, expiredAt, "work", 0, false);
          return ctx;
        }

        // Transition to Short or Long Break
        const nextSessionCount = (Number(f.sessionCount) || 0) + 1;
        const isLongBreak = nextSessionCount % Math.max(1, Number(f.longEvery || defaults.every)) === 0;
        const nextPhase = isLongBreak ? "long" : "short";
        const breakSec = (isLongBreak ? defaults.long : defaults.short) * 60;
        const autoBreak = Boolean(defaults.autoBreak);

        f.totalFocusSec = (Number(f.totalFocusSec) || 0) + Math.max(1, Math.round(deltaMs / 1000));
        f.sessionCount = nextSessionCount;
        f.completedPomodoros = (Number(f.completedPomodoros) || 0) + 1;
        f.savedWorkRemainingSec = null;
        f.awaitingManualStart = false;

        if (autoBreak) {
          const breakEndAt = expiredAt + breakSec * 1000;
          if (now >= breakEndAt) {
            // Break already finished while tab/phone slept -> stop & await manual start!
            const remGoalSec = Math.max(1, Math.ceil(Math.max(1000, goalMs - projectedElapsedMs) / 1000));
            const nextSec = Math.min(defaults.work * 60, remGoalSec);
            f.phase = "work";
            f.remainingSec = nextSec;
            f.savedWorkRemainingSec = nextSec;
            f.awaitingManualStart = true;
            timer.running = false;
            timer.phaseEndAt = null;
            timer.endAt = null;
          } else {
            f.phase = nextPhase;
            f.remainingSec = Math.max(0, Math.ceil((breakEndAt - now) / 1000));
            timer.running = true;
            timer.phaseEndAt = breakEndAt;
            timer.endAt = breakEndAt;
            triggerMainTimerFeedback("break_start");
            notifyToast(
              `Focus complete! ${isLongBreak ? defaults.long : defaults.short} min ${isLongBreak ? "long" : "short"} break started.`,
              "success"
            );
          }
        } else {
          // Auto-start break is OFF -> switch to break phase and pause for manual start
          f.phase = nextPhase;
          f.remainingSec = breakSec;
          timer.running = false;
          timer.phaseEndAt = null;
          timer.endAt = null;
          triggerMainTimerFeedback("break_end");
          notifyToast(`Focus complete! Tap Play to start your ${isLongBreak ? defaults.long : defaults.short}m break.`, "info");
        }

        commitWorkSectionCompleteInDb(code, ch, expiredAt, nextPhase, breakSec, autoBreak);
      } else {
        // Break phase ended automatically!
        const remGoalSec = Math.max(1, Math.ceil(Math.max(1000, goalMs - getValidElapsedMs(me, goalMs)) / 1000));
        const savedWork = Number(f.savedWorkRemainingSec || me?.savedWorkRemainingSec || getLocalSavedWorkSec(code) || 0);
        const nextWorkSec = savedWork > 0 ? Math.min(savedWork, remGoalSec) : Math.min(defaults.work * 60, remGoalSec);
        const autoStartNext = Boolean(defaults.autoNextFocus);

        f.phase = "work";
        f.remainingSec = nextWorkSec;
        f.savedWorkRemainingSec = autoStartNext ? null : nextWorkSec;
        f.awaitingManualStart = !autoStartNext;

        if (autoStartNext) {
          timer.running = true;
          timer.phaseEndAt = now + nextWorkSec * 1000;
          timer.endAt = timer.phaseEndAt;
          triggerMainTimerFeedback("start");
          notifyToast("Break finished! Next focus section started.", "success");
        } else {
        // Break phase ended automatically -> ALWAYS stop timer for manual next start!
        const remGoalSec = Math.max(1, Math.ceil(Math.max(1000, goalMs - getValidElapsedMs(me, goalMs)) / 1000));
        const savedWork = Number(f.savedWorkRemainingSec || me?.savedWorkRemainingSec || getLocalSavedWorkSec(code) || 0);
        const nextWorkSec = savedWork > 0 ? Math.min(savedWork, remGoalSec) : Math.min(defaults.work * 60, remGoalSec);

        f.phase = "work";
        f.remainingSec = nextWorkSec;
        f.savedWorkRemainingSec = nextWorkSec;
        f.awaitingManualStart = true;

        timer.running = false;
        timer.phaseEndAt = null;
        timer.endAt = null;
        triggerMainTimerFeedback("break_end");
        notifyToast(`Break ended! Tap Play to start next section (${fmt(nextWorkSec * 1000)}).`, "info");

        commitBreakEndInDb(code, ch, nextWorkSec);
      }
    }

    return ctx;
  }

  window.taskoraToggleBattleChecklistItem = async (miniTaskKeyOrId) => {
    const ch = activeCode ? allChallenges[activeCode] : null;
    if (!ch || ch.status !== "active" || getBattleMode(ch) !== "minitasks") return;
    const code = activeCode;
    const idStr = String(miniTaskKeyOrId || "");
    if (!idStr) return;

    const priv = myPrivateSelections[code];
    if (!priv || !Array.isArray(priv.miniTasks)) {
      showError("Your private tasks are still loading.");
      return;
    }

    const idx = priv.miniTasks.findIndex(
      (m) => String(m.key || "") === idStr || String(m.id || "") === idStr
    );
    if (idx === -1) return;

    const targetItem = priv.miniTasks[idx];
    const nowCompleted = !targetItem.completed;
    const nextTasks = priv.miniTasks.map((m, i) =>
      i === idx
        ? {
            ...m,
            completed: nowCompleted,
            completedAt: nowCompleted ? nowMs() : null,
          }
        : m
    );

    const uniqueDone = new Set(nextTasks.filter((m) => m.completed).map((m) => String(m.key || m.id)));
    const completedCount = uniqueDone.size;
    const miniTaskScore = completedCount * POINTS_PER_MINI_TASK;

    try {
      await update(ref(db, "challenges/" + code + "/privateSelections/" + uid), {
        miniTasks: nextTasks,
        completedCount,
        miniTaskScore,
        updatedAt: nowMs(),
      });

      const goalMs = Number(ch.goalMinutes || 25) * 60000;
      await runSafeTransaction(ref(db, "challenges/" + code + "/members/" + uid), (cur) => {
        if (!cur) return;
        const validMs = getValidElapsedMs(cur, goalMs);
        const scoreObj = computeBattleScore(validMs, completedCount, true, !!cur.finishedAt);
        cur.completedMiniTasksCount = completedCount;
        cur.battleScore = scoreObj.totalPoints;
        return cur;
      });

      syncMiniTaskCompletionToMainTaskora(targetItem.mainTaskId || priv.mainTaskId, targetItem.id, nowCompleted);

      triggerMainTimerFeedback(nowCompleted ? "task" : "click");
      notifyToast(
        nowCompleted
          ? `Task Complete (+${POINTS_PER_MINI_TASK} pts)`
          : "Mini-task unchecked",
        nowCompleted ? "success" : "info"
      );
      updateBattleTimerUI();
    } catch (e) {
      showError(permHint(e));
    }
  };

  window.taskoraOpenBattleTimer = () => {
    const ch = activeCode ? allChallenges[activeCode] : null;
    if (!ch || ch.status !== "active") {
      showError("Battle is not active yet.");
      return;
    }
    ensureArenaOverlays();
    isChallengeOpen = true;
    ensureBattlePomodoro(activeCode, ch);
    const s = state();
    if (s && s.focusTimer && s.focusTimer.taskId !== "__taskora_battle__" + activeCode) {
      s.focusTimer.running = false;
      s.focusTimer.endAt = null;
      s.focusTimer.phaseEndAt = null;
    }
    $("battleTimerScreen")?.classList.add("active");
    syncBodyScrollLock();
    updateBattleTimerUI();
  };

  window.taskoraCloseBattleTimer = () => {
    $("battleTimerScreen")?.classList.remove("active");
    activeCode = "";
    currentView = "lobby";
    render(true);
    syncBodyScrollLock();
  };

  window.taskoraLeaveBattleFromTimer = async () => {
    if (!activeCode) return;
    await window.taskoraLeaveChallenge(activeCode);
  };

  window.taskoraToggleBattleTimer = async () => {
    const ch = activeCode ? allChallenges[activeCode] : null;
    if (!ch || ch.status !== "active") return;
    const code = activeCode;
    const me = ch.members?.[uid];
    if (!me || me.finishedAt) return;
    const defaults = getPomoDefaults();
    const goalMs = Number(ch.goalMinutes ?? ch.goal ?? defaults.work) * 60000;
    const isMini = getBattleMode(ch) === "minitasks";
    const ctx = ensureBattlePomodoro(code, ch);
    if (!ctx) return;
    const { task, timer } = ctx;
    const f = task.focus;
    const isBreakPhase = f.phase === "short" || f.phase === "long";

    if (isBreakPhase) {
      const now = nowMs();
      if (timer.running) {
        // Pause break
        const remSec = timer.phaseEndAt ? Math.max(1, Math.ceil((timer.phaseEndAt - now) / 1000)) : Math.max(1, Number(f.remainingSec || 1));
        f.remainingSec = remSec;
        timer.running = false;
        timer.phaseEndAt = null;
        timer.endAt = null;
        setLocalTimerMeta(code, { breakEndAt: null, savedBreakRemainingSec: remSec, stage: "break_paused" });
        await update(ref(db, "challenges/" + code + "/members/" + uid), {
          breakEndAt: null,
          savedBreakRemainingSec: remSec,
          stage: "break_paused",
        }).catch(() => {});
        triggerMainTimerFeedback("pause");
      } else {
        // Resume / start break
        const remSec = Math.max(1, Number(f.remainingSec || (f.phase === "long" ? defaults.long : defaults.short) * 60));
        const breakEndAt = now + remSec * 1000;
        timer.running = true;
        timer.phaseEndAt = breakEndAt;
        timer.endAt = breakEndAt;
        setLocalTimerMeta(code, { breakEndAt, savedBreakRemainingSec: null, stage: "break" });
        await update(ref(db, "challenges/" + code + "/members/" + uid), {
          breakEndAt,
          savedBreakRemainingSec: null,
          stage: "break",
        }).catch(() => {});
        triggerMainTimerFeedback("start");
      }
      save();
      updateBattleTimerUI();
      return;
    }

    try {
      const now = nowMs();
      if (me.runningSince) {
        // PAUSE focus section & save exact remaining seconds
        const pausedRemSec = timer.phaseEndAt
          ? Math.max(1, Math.ceil((timer.phaseEndAt - now) / 1000))
          : Math.max(1, Number(f.remainingSec || 1));
        await runSafeTransaction(ref(db, "challenges/" + code + "/members/" + uid), (cur) => {
          if (!cur || !cur.runningSince) return;
          const capTs = cur.workEndAt ? Math.min(now, Number(cur.workEndAt)) : now;
          const delta = Math.max(0, capTs - Number(cur.runningSince));
          const nextMs = Math.min(goalMs, Number(cur.elapsedMs || 0) + delta);
          const done = nextMs >= goalMs;
          const scoreObj = computeBattleScore(nextMs, Number(cur.completedMiniTasksCount || 0), isMini, done);
          cur.elapsedMs = nextMs;
          cur.runningSince = null;
          cur.workEndAt = null;
          cur.savedWorkRemainingSec = done ? null : pausedRemSec;
          cur.phase = "work";
          cur.stage = done ? "completed" : "paused";
          if (done) cur.finishedAt = now;
          cur.battleScore = scoreObj.totalPoints;
          return cur;
        });
        f.remainingSec = pausedRemSec;
        f.savedWorkRemainingSec = pausedRemSec;
        f.awaitingManualStart = false;
        timer.running = false;
        timer.phaseEndAt = null;
        timer.endAt = null;
        setLocalTimerMeta(code, {
          workEndAt: null,
          breakEndAt: null,
          savedWorkRemainingSec: pausedRemSec,
          stage: "paused",
        });
        triggerMainTimerFeedback("pause");
      } else {
        // START / RESUME focus section — strictly capped by Pomodoro workMin (e.g., 25m) AND remaining goal!
        const myElapsed = getValidElapsedMs(me, goalMs);
        if (myElapsed >= goalMs) {
          await checkBattleCompletionOrDeadline(code, ch);
          return;
        }
        const remGoalSec = Math.max(1, Math.ceil(Math.max(1000, goalMs - myElapsed) / 1000));
        const savedSec = Number(f.savedWorkRemainingSec || me?.savedWorkRemainingSec || getLocalSavedWorkSec(code) || 0);
        const isResuming = savedSec > 0 && me?.stage === "paused";
        const baseSectionSec = savedSec > 0 ? savedSec : Math.min(defaults.work * 60, remGoalSec);
        const remSec = Math.min(Math.max(1, baseSectionSec), remGoalSec);
        const workEndAt = now + remSec * 1000;

        await runSafeTransaction(ref(db, "challenges/" + code + "/members/" + uid), (cur) => {
          if (!cur || cur.runningSince || cur.finishedAt) return;
          cur.runningSince = now;
          cur.workEndAt = workEndAt;
          cur.breakEndAt = null;
          cur.savedBreakRemainingSec = null;
          cur.phase = "work";
          cur.stage = "in_progress";
          cur.savedWorkRemainingSec = null;
          return cur;
        });
        f.workMin = Math.min(defaults.work, Math.max(1, Number(ch.goalMinutes ?? defaults.work)));
        f.remainingSec = remSec;
        f.savedWorkRemainingSec = null;
        f.awaitingManualStart = false;
        timer.running = true;
        timer.phaseEndAt = workEndAt;
        timer.endAt = workEndAt;
        setLocalTimerMeta(code, {
          workEndAt,
          breakEndAt: null,
          savedWorkRemainingSec: null,
          savedBreakRemainingSec: null,
          stage: "in_progress",
        });
        triggerMainTimerFeedback(isResuming ? "resume" : "start");
      }
      save();
      updateBattleTimerUI();
      checkBattleCompletionOrDeadline(code, allChallenges[code] || ch);
    } catch (e) {
      showError(permHint(e));
    }
  };

  window.taskoraBattleSkip = async () => {
    const ch = activeCode ? allChallenges[activeCode] : null;
    if (!ch || ch.status !== "active") return;
    const code = activeCode;
    const me = ch.members?.[uid];
    if (!me || me.finishedAt) return;
    const defaults = getPomoDefaults();
    const goalMs = Number(ch.goalMinutes ?? ch.goal ?? defaults.work) * 60000;
    const isMini = getBattleMode(ch) === "minitasks";
    const ctx = ensureBattlePomodoro(code, ch);
    if (!ctx) return;
    const { task, timer } = ctx;
    const f = task.focus;
    const now = nowMs();

    if (f.phase === "work") {
      // Save exact stopped focus remaining time & start Break automatically
      const stoppedRemSec = me.runningSince && timer.phaseEndAt
        ? Math.max(1, Math.ceil((timer.phaseEndAt - now) / 1000))
        : Math.max(1, Number(f.remainingSec || Math.min(defaults.work * 60, Math.ceil(Math.max(1000, goalMs - getValidElapsedMs(me, goalMs)) / 1000))));
      f.savedWorkRemainingSec = stoppedRemSec;
      f.awaitingManualStart = false;

      if (me.runningSince) {
        await runSafeTransaction(ref(db, "challenges/" + code + "/members/" + uid), (cur) => {
          if (!cur || !cur.runningSince) return;
          const capTs = cur.workEndAt ? Math.min(now, Number(cur.workEndAt)) : now;
          const delta = Math.max(0, capTs - Number(cur.runningSince));
          const nextMs = Math.min(goalMs, Number(cur.elapsedMs || 0) + delta);
          const scoreObj = computeBattleScore(nextMs, Number(cur.completedMiniTasksCount || 0), isMini, nextMs >= goalMs);
          cur.elapsedMs = nextMs;
          cur.runningSince = null;
          cur.workEndAt = null;
          cur.savedWorkRemainingSec = stoppedRemSec;
          cur.battleScore = scoreObj.totalPoints;
          return cur;
        }).catch(() => {});
      }

      const breakSec = defaults.short * 60;
      const breakEndAt = now + breakSec * 1000;
      f.phase = "short";
      f.remainingSec = breakSec;
      timer.running = true;
      timer.phaseEndAt = breakEndAt;
      timer.endAt = breakEndAt;

      setLocalTimerMeta(code, {
        workEndAt: null,
        breakEndAt,
        savedWorkRemainingSec: stoppedRemSec,
        savedBreakRemainingSec: null,
        stage: "break",
      });
      await update(ref(db, "challenges/" + code + "/members/" + uid), {
        runningSince: null,
        workEndAt: null,
        breakEndAt,
        savedBreakRemainingSec: null,
        phase: "short",
        stage: "break",
        savedWorkRemainingSec: stoppedRemSec,
      }).catch(() => {});
      triggerMainTimerFeedback("break_start");
      notifyToast(`Short break (${defaults.short}m) started · ${fmt(stoppedRemSec * 1000)} focus saved`, "info");
    } else {
      // Returning from Break back to Focus -> STOP timer so user starts manually!
      const remGoalSec = Math.max(1, Math.ceil(Math.max(1000, goalMs - getValidElapsedMs(me, goalMs)) / 1000));
      const savedSec = Number(f.savedWorkRemainingSec || me?.savedWorkRemainingSec || getLocalSavedWorkSec(code) || 0);
      const restoreSec = savedSec > 0 ? Math.min(savedSec, remGoalSec) : Math.min(defaults.work * 60, remGoalSec);
      f.phase = "work";
      f.remainingSec = restoreSec;
      f.savedWorkRemainingSec = restoreSec;
      f.awaitingManualStart = true;
      timer.running = false;
      timer.phaseEndAt = null;
      timer.endAt = null;

      setLocalTimerMeta(code, {
        workEndAt: null,
        breakEndAt: null,
        savedBreakRemainingSec: null,
        savedWorkRemainingSec: restoreSec,
        stage: "awaiting_next",
      });
      await update(ref(db, "challenges/" + code + "/members/" + uid), {
        runningSince: null,
        workEndAt: null,
        breakEndAt: null,
        savedBreakRemainingSec: null,
        phase: "work",
        stage: "awaiting_next",
        savedWorkRemainingSec: restoreSec,
      }).catch(() => {});
      triggerMainTimerFeedback("pause");
      notifyToast(`Back to Focus (${fmt(restoreSec * 1000)}). Tap Play when ready!`, "info");
    }
    save();
    updateBattleTimerUI();
  };

  window.taskoraBattleRestart = async () => {
    const ch = activeCode ? allChallenges[activeCode] : null;
    if (!ch || ch.status !== "active") return;
    const code = activeCode;
    const me = ch.members?.[uid];
    if (!me || me.finishedAt) return;
    const defaults = getPomoDefaults();
    const goalMs = Number(ch.goalMinutes ?? ch.goal ?? defaults.work) * 60000;
    const ctx = ensureBattlePomodoro(code, ch);
    if (!ctx) return;
    const { task, timer } = ctx;
    const f = task.focus;
    const now = nowMs();

    if (f.phase === "work") {
      const remGoalSec = Math.max(1, Math.ceil(Math.max(1000, goalMs - getValidElapsedMs(me, goalMs)) / 1000));
      f.remainingSec = Math.min(defaults.work * 60, remGoalSec);
      f.savedWorkRemainingSec = null;
      f.awaitingManualStart = false;
      if (me?.runningSince) {
        const workEndAt = now + f.remainingSec * 1000;
        timer.phaseEndAt = workEndAt;
        timer.endAt = workEndAt;
        setLocalTimerMeta(code, { workEndAt, savedWorkRemainingSec: null, stage: "in_progress" });
        await update(ref(db, "challenges/" + code + "/members/" + uid), {
          workEndAt,
          savedWorkRemainingSec: null,
          stage: "in_progress",
        }).catch(() => {});
      } else {
        timer.running = false;
        timer.phaseEndAt = null;
        timer.endAt = null;
        setLocalTimerMeta(code, { workEndAt: null, savedWorkRemainingSec: null, stage: "waiting" });
        await update(ref(db, "challenges/" + code + "/members/" + uid), {
          workEndAt: null,
          savedWorkRemainingSec: null,
          stage: "waiting",
        }).catch(() => {});
      }
    } else {
      const breakSec = (f.phase === "long" ? defaults.long : defaults.short) * 60;
      f.remainingSec = breakSec;
      if (timer.running) {
        const breakEndAt = now + breakSec * 1000;
        timer.phaseEndAt = breakEndAt;
        timer.endAt = breakEndAt;
        setLocalTimerMeta(code, { breakEndAt, savedBreakRemainingSec: null });
        await update(ref(db, "challenges/" + code + "/members/" + uid), {
          breakEndAt,
          savedBreakRemainingSec: null,
        }).catch(() => {});
      }
    }
    triggerMainTimerFeedback("click");
    save();
    updateBattleTimerUI();
  };

  /* ==========================================================================
     BREAK-ONLY BATTLE CHAT
     ========================================================================== */

  window.taskoraSendBattleChat = async () => {
    const ch = activeCode ? allChallenges[activeCode] : null;
    if (!ch || ch.status !== "active") return;
    const code = activeCode;
    const ctx = ensureBattlePomodoro(code, ch);
    const phase = ctx?.task?.focus?.phase || "work";
    if (phase === "work") {
      showError("Battle Chat unlocks only during your Break!", "Chat Locked");
      return;
    }

    const inp = $("battleChatInput");
    const text = String(inp?.value || "").trim().slice(0, 160);
    if (!text) return;
    inp.value = "";

    const msgId = `m_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    try {
      await set(ref(db, `challenges/${code}/chat/${msgId}`), {
        id: msgId,
        uid,
        name: getMyDisplayName(),
        text,
        createdAt: nowMs(),
  function updateBattleChatUI(code, isBreakPhase, isWaitingForRival = false) {
    const box = $("battleChatBox");
    const badge = $("battleChatLockBadge");
    const inp = $("battleChatInput");
    const btn = $("battleChatSendBtn");
    const feed = $("battleChatMessages");
    if (!box || !badge || !inp || !btn || !feed) return;

    const chatUnlocked = isBreakPhase || isWaitingForRival;
    box.classList.toggle("unlocked", chatUnlocked);
    inp.disabled = !chatUnlocked;
    btn.disabled = !chatUnlocked;

    if (isBreakPhase) {
      badge.innerHTML = `<i class="fa-solid fa-lock-open" style="margin-right:4px;"></i>BREAK CHAT OPEN`;
      badge.style.background = "rgba(52,211,153,0.22)";
      badge.style.borderColor = "rgba(52,211,153,0.45)";
      badge.style.color = "#6ee7b7";
      inp.placeholder = "Chat with your rival during break…";
    } else if (isWaitingForRival) {
      badge.innerHTML = `<i class="fa-solid fa-lock-open" style="margin-right:4px;"></i>WAITING CHAT OPEN`;
      badge.style.background = "rgba(56,189,248,0.22)";
      badge.style.borderColor = "rgba(56,189,248,0.45)";
      badge.style.color = "#7dd3fc";
      inp.placeholder = "Send a message while waiting…";
    } else {
      badge.innerHTML = `<i class="fa-solid fa-lock" style="margin-right:4px;"></i>LOCKED (FOCUS)`;
      badge.style.background = "rgba(244,63,94,0.18)";
      badge.style.borderColor = "rgba(244,63,94,0.35)";
      badge.style.color = "#fda4af";
      inp.placeholder = "Chat unlocks during Break…";
    }

    const msgs = battleChats[code] || [];
    if (msgs.length > 0 && chatUnlocked) {
      feed.classList.remove("tka-hidden");
      const feedSig = msgs.map((m) => m.id).join(",");
      if (feed.dataset.sig !== feedSig) {
        feed.dataset.sig = feedSig;
        feed.innerHTML = msgs
          .slice(-20)
          .map(
            (m) => `
            <div class="tka-chat-msg ${m.uid === uid ? "mine" : "theirs"}">
              <strong style="font-size:10px;opacity:0.85;display:block;margin-bottom:1px;">${esc(m.uid === uid ? "You" : m.name || "Rival")}</strong>
              <span>${esc(m.text)}</span>
            </div>
          `
          )
          .join("");
        feed.scrollTop = feed.scrollHeight;
      }
    } else {
      feed.classList.add("tka-hidden");
    }
  }

  /* ==========================================================================
     LIVE BATTLE TIMER UI UPDATE
     ========================================================================== */

  function updateBattleTimerUI() {
    const ch = activeCode ? allChallenges[activeCode] : null;
    if (!ch) return;
    const screen = $("battleTimerScreen");
    if (!screen) return;

    const layoutMeta = getBattleLayoutMeta(ch.layout || createForm.layout);
    BATTLE_LAYOUTS.forEach((l) => screen.classList.remove(`tka-layout-${l.id}`));
    screen.classList.add(`tka-layout-${layoutMeta.id}`);

    const me = ch.members?.[uid];
    const opp = Object.values(ch.members || {}).find((m) => m.uid !== uid);
    const mode = getBattleMode(ch);
    const isMini = mode === "minitasks";
    const defaults = getPomoDefaults();
    const goalMs = Number(ch.goalMinutes ?? ch.goal ?? defaults.work) * 60000;
    const deadlineRemMs = ch.endsAt ? Math.max(0, Number(ch.endsAt) - nowMs()) : getChallengeDeadlineMs(ch);

    if ($("battleTimerTitle")) $("battleTimerTitle").textContent = ch.title || "Focus Battle";
    if ($("battleTimerStake")) $("battleTimerStake").textContent = String(Number(ch.stake ?? 0) * 2);

    const sfxBtn = $("battleSfxToggleBtn");
    if (sfxBtn) {
      sfxBtn.innerHTML = `<i class="fa-solid ${isMainTimerSoundEnabled() ? "fa-volume-high" : "fa-volume-xmark"}" style="font-size:12px;"></i>`;
    }

    const myName = me?.name || getMyDisplayName();
    const oppName = opp?.name || "Rival";
    if ($("battleMyName")) $("battleMyName").textContent = myName;
    if ($("battleOppName")) $("battleOppName").textContent = oppName;

    applyDuelAvatarToElement($("battleMyAvatarBox"), myName, me || playerProfile);
    applyDuelAvatarToElement($("battleOppAvatarBox"), oppName, opp);

    const myElapsed = getValidElapsedMs(me, goalMs);
    const oppElapsed = getValidElapsedMs(opp, goalMs);
    const myDoneTasks = Number(me?.completedMiniTasksCount || 0);
    const oppDoneTasks = Number(opp?.completedMiniTasksCount || 0);

    const myScoreObj = computeBattleScore(myElapsed, myDoneTasks, isMini, !!me?.finishedAt);
    const oppScoreObj = computeBattleScore(oppElapsed, oppDoneTasks, isMini, !!opp?.finishedAt);

    if ($("battleMyScorePill")) $("battleMyScorePill").textContent = `${fmtScoreNum(myScoreObj.totalPoints)} pts`;
    if ($("battleOppScorePill")) $("battleOppScorePill").textContent = `${fmtScoreNum(oppScoreObj.totalPoints)} pts`;

    const leadNow =
      myScoreObj.totalPoints > oppScoreObj.totalPoints + 0.05
        ? "me"
        : oppScoreObj.totalPoints > myScoreObj.totalPoints + 0.05
        ? "opp"
        : "tie";
    if (lastLeadState === "opp" && leadNow === "me") {
      playTacticalSfx("lead");
    }
    lastLeadState = leadNow;

    const oppPill = $("battleOppStatusPill");
    if (oppPill) {
      if (opp?.finishedAt) {
        oppPill.textContent = "DONE";
        oppPill.style.color = "#6ee7b7";
      } else if (opp?.runningSince) {
        oppPill.textContent = "LIVE";
        oppPill.style.color = "#7dd3fc";
      } else if (opp?.phase === "short" || opp?.phase === "long") {
        oppPill.textContent = "BREAK";
        oppPill.style.color = "#fde047";
      } else {
        oppPill.textContent = "READY";
        oppPill.style.color = "#fde047";
      }
    }

    const ctx = tickBattlePomodoro(activeCode, ch, me);
    if (!ctx) return;
    const { task, timer } = ctx;
    const f = task.focus;
    const isBreak = f.phase === "short" || f.phase === "long";
    const isWorkRunning = !isBreak && Boolean(me?.runningSince);
    const isEngaged = isWorkRunning || (isBreak && timer.running);
    const isAwaitingNext = !isBreak && !isWorkRunning && Boolean(f.awaitingManualStart);
    const isWaitingForRival = ch.status === "active" && Boolean(me?.finishedAt || myElapsed >= goalMs);
    const isDeadlineUrgent = deadlineRemMs < 10 * 60 * 1000;

    const remGoalMs = Math.max(0, goalMs - myElapsed);
    if ($("battleTimerGoalLeft")) {
      $("battleTimerGoalLeft").textContent = isWaitingForRival ? "DONE" : fmt(remGoalMs);
      $("battleTimerGoalLeft").style.color = isWaitingForRival ? "#34d399" : "#ffffff";
    }
    if ($("battleTimerDeadline")) {
      $("battleTimerDeadline").textContent = fmt(deadlineRemMs);
      $("battleTimerDeadline").classList.toggle("tka-deadline-urgent", isDeadlineUrgent);
    }

    // Switch between live timer controls and dedicated Waiting for Rival screen
    const activeViewEl = $("battleActiveFocusView");
    const waitingViewEl = $("battleWaitingRivalView");
    if (activeViewEl) activeViewEl.classList.toggle("tka-hidden", isWaitingForRival);
    if (waitingViewEl) waitingViewEl.classList.toggle("tka-hidden", !isWaitingForRival);

    if (isWaitingForRival) {
      const oppPct = Math.max(0, Math.min(100, Math.round((oppElapsed / Math.max(1, goalMs)) * 100)));
      const oppDone = Boolean(opp?.finishedAt || oppElapsed >= goalMs);
      const oppStatusLabel = oppDone
        ? "Finished"
        : opp?.runningSince
        ? "Focusing"
        : opp?.phase === "short" || opp?.phase === "long"
        ? "On Break"
        : "Paused / Ready";
      if ($("battleWaitTitle")) {
        $("battleWaitTitle").textContent = oppDone ? "Finalizing Results…" : `Waiting for ${oppName}…`;
      }
      if ($("battleWaitSub")) {
        $("battleWaitSub").textContent = oppDone
          ? "Both players finished! Calculating final scores and winner."
          : isMini
          ? `Your rival is still ${oppStatusLabel.toLowerCase()}. You can still finish checking off your mini-tasks below.`
          : `Your rival is currently ${oppStatusLabel.toLowerCase()}. Results will appear automatically.`;
      }
      if ($("battleWaitRivalName")) {
        $("battleWaitRivalName").textContent = `${oppName} (${oppStatusLabel})`;
      }
      if ($("battleWaitRivalLabel")) {
        $("battleWaitRivalLabel").textContent = `${fmt(oppElapsed)} / ${fmt(goalMs)}`;
      }
      if ($("battleWaitRivalBar")) {
        $("battleWaitRivalBar").style.width = `${oppPct}%`;
      }
      if ($("battleWaitDeadline")) {
        $("battleWaitDeadline").textContent = fmt(deadlineRemMs);
        $("battleWaitDeadline").classList.toggle("tka-deadline-urgent", isDeadlineUrgent);
      }
    }

    const ringBox = $("battleRingBox");
    if (ringBox) {
      ringBox.classList.toggle("engaged", isWorkRunning);
      ringBox.classList.toggle("break-active", isBreak && timer.running);
    }

    // Ring & clock display
    const remainingSec = Math.max(0, Number(f.remainingSec || 0));
    const phaseTotalSec =
      f.phase === "work"
        ? Math.max(1, Number(f.workMin || defaults.work) * 60)
        : Math.max(1, Number(f.phase === "long" ? f.longMin || defaults.long : f.shortMin || defaults.short) * 60);
    const frac = Math.max(0, Math.min(1, remainingSec / phaseTotalSec));
    const ring = $("battleTimerRingProgress");
    if (ring) {
      const r = 51;
      const circ = 2 * Math.PI * r;
      ring.setAttribute("stroke-dasharray", String(circ));
      ring.setAttribute("stroke-dashoffset", String(circ * (1 - frac)));
      ring.setAttribute("stroke", isBreak ? "url(#tkaRingBreak)" : "url(#tkaRingEmerald)");
    }

    if ($("battleTimerClock")) $("battleTimerClock").textContent = fmt(remainingSec * 1000);
    if ($("battlePomodoroPhase")) {
      $("battlePomodoroPhase").textContent =
        f.phase === "long"
          ? "Long Break"
          : f.phase === "short"
          ? "Short Break"
          : isAwaitingNext
          ? "Next Section Ready"
          : "Focus Time";
    }
    if ($("battlePomodoroSession")) {
      const currentSessionNum = (Number(f.sessionCount) || 0) + (isBreak ? 0 : 1);
      $("battlePomodoroSession").textContent = `${Math.max(1, currentSessionNum)} / ${Math.max(1, Number(f.longEvery || defaults.every))}`;
    }

    const toggleBtn = $("battleTimerToggle");
    if (toggleBtn) {
      toggleBtn.classList.toggle("paused", isEngaged);
      toggleBtn.classList.toggle("pulse", isAwaitingNext);
      toggleBtn.innerHTML = `<i class="fa-solid ${isEngaged ? "fa-pause" : "fa-play"}"></i>`;
      toggleBtn.setAttribute(
        "aria-label",
        isEngaged ? "Pause Timer" : isAwaitingNext ? "Start Next Section" : "Start Focus"
      );
    }

    const skipBtn = $("battleSkipBtn");
    if (skipBtn) {
      skipBtn.innerHTML =
        f.phase === "work"
          ? `<i class="fa-solid fa-mug-hot"></i><span>Break</span>`
          : `<i class="fa-solid fa-forward-step"></i><span>Focus</span>`;
    }

    const telPill = $("battleTelemetryPill");
    const telIcon = $("battleTelemetryIcon");
    const telEl = $("battleTelemetryText");
    if (telEl && telPill && telIcon) {
      telPill.classList.toggle("ready-next", isAwaitingNext);
      if (isAwaitingNext) {
        telIcon.textContent = "▶️";
        telEl.textContent = `Break ended! Tap Play for next section (${fmt(remainingSec * 1000)})`;
      } else if (isBreak) {
        telIcon.textContent = "☕";
        telEl.textContent = "Break time! Timer will stop when break ends.";
      } else if (isWorkRunning) {
        const remGoalSec = Math.ceil(remGoalMs / 1000);
        if (remGoalSec > remainingSec + 10) {
          telIcon.textContent = "🔥";
          telEl.textContent = `${f.workMin}m section · ${defaults.short}m break next`;
        } else {
          telIcon.textContent = "🔥";
          telEl.textContent = "Stay focused! Final section to victory 💪";
        }
      } else if (me?.finishedAt) {
        telIcon.textContent = "🏆";
        telEl.textContent = "Goal completed! Waiting for final result…";
      } else {
        telIcon.textContent = "💡";
        telEl.textContent =
          Math.ceil(remGoalMs / 1000) > defaults.work * 60
            ? `${defaults.work}m Focus → ${defaults.short}m Break → Tap Play for next`
            : `Goal Left: ${fmt(remGoalMs)} · Deadline: ${fmt(deadlineRemMs)}`;
      }
    }

    updateBattleChatUI(activeCode, isBreak, isWaitingForRival);

    // Private mini-task checklist (only for minitasks mode)
    const checklistBox = $("battlePrivateChecklistBox");
    if (checklistBox) {
      if (!isMini) {
        checklistBox.classList.add("tka-hidden");
      } else {
        checklistBox.classList.remove("tka-hidden");
        const priv = myPrivateSelections[activeCode];
        const items = Array.isArray(priv?.miniTasks) ? priv.miniTasks : [];
        const sig = items.map((m) => `${m.key || m.id}:${m.completed ? 1 : 0}`).join("|");
        if (checklistBox.dataset.sig !== sig) {
          checklistBox.dataset.sig = sig;
          const doneCount = items.filter((m) => m.completed).length;
          checklistBox.innerHTML = `
            <div class="tka-subcard" style="padding:10px 12px;">
              <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;">
                <span style="font-size:11px;font-weight:800;color:#e2e8f0;">Your Mini-Tasks (${doneCount}/${items.length})</span>
                <span class="tka-mono" style="font-size:10.5px;font-weight:800;color:#34d399;">+${doneCount * POINTS_PER_MINI_TASK} pts</span>
              </div>
              <div style="display:flex;flex-direction:column;gap:5px;max-height:110px;overflow-y:auto;">
                ${items
                  .map(
                    (mt) => `
                  <label class="tka-mini-opt ${mt.completed ? "checked" : ""}" style="padding:6px 9px;">
                    <input type="checkbox" ${mt.completed ? "checked" : ""} onchange="taskoraToggleBattleChecklistItem('${escJsAttr(mt.key || mt.id)}')" />
                    <span style="flex:1;min-width:0;display:flex;flex-direction:column;">
                      <span style="font-size:11.5px;font-weight:700;color:${mt.completed ? "#6ee7b7" : "#ffffff"};text-decoration:${mt.completed ? "line-through" : "none"};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(mt.title)}</span>
                      ${
                        mt.groupName
                          ? `<span style="font-size:9.5px;color:#a5b4fc;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(mt.groupName)}</span>`
                          : ""
                      }
                    </span>
                  </label>
                `
                  )
                  .join("")}
              </div>
            </div>
          `;
        }
      }
    }
  }

  /* ==========================================================================
     RESULT MODAL & PRIZE CLAIM
     ========================================================================== */

  window.taskoraShowResult = () => {
    const ch = activeCode ? allChallenges[activeCode] : null;
    if (!ch) return;
    ensureArenaOverlays();
    const isWin = ch.status === "completed" && ch.winnerUid === uid;
    const isDraw = ch.status === "draw";
    const me = ch.members?.[uid];
    const stake = Number(ch.stake || 0);
    const amount = stake * 2;
    const claimed = !!me?.payoutApplied;

    if ($("battleResultBanner")) {
      $("battleResultBanner").innerHTML = victoryTrophyRibbonSVG(
        isWin ? "You Won!" : isDraw ? "Draw!" : "Battle Ended",
        isWin || isDraw
      );
    }
    if ($("battleResultComparison")) {
      $("battleResultComparison").innerHTML = buildResultComparisonHTML(ch);
    }
    if ($("battleResultText")) {
      $("battleResultText").textContent = isWin
        ? claimed
          ? `Prize of +${amount} PTS already added to your balance.`
          : `Congratulations! Claim your ${amount} PTS prize pool.`
        : isDraw
        ? `It's a tie! Your ${stake} PTS stake is refunded automatically.`
        : `Good match! You can review details in History.`;
    }

    const claimBtn = $("battleClaimButton");
    if (claimBtn) {
      if (isWin && !claimed) {
        claimBtn.classList.remove("tka-hidden");
        claimBtn.innerHTML = `<i class="fa-solid fa-coins"></i> Claim +${amount} PTS`;
      } else {
        claimBtn.classList.add("tka-hidden");
      }
    }

    $("battleTimerScreen")?.classList.remove("active");
    $("battlePomoSettingsModal")?.classList.remove("active");
    $("battleResultModal")?.classList.add("active");
    syncBodyScrollLock();
  };

  window.taskoraCloseResult = () => {
    $("battleResultModal")?.classList.remove("active");
    $("battleTimerScreen")?.classList.remove("active");
    activeCode = "";
    currentView = "lobby";
    render(true);
    syncBodyScrollLock();
  };

  window.taskoraClaimPrize = async () => {
    const ch = activeCode ? allChallenges[activeCode] : null;
    if (!db || !ch || ch.status !== "completed" || ch.winnerUid !== uid) return;
    const code = activeCode;
    const amount = Number(ch.stake || 0) * 2;
    try {
      const tx = await runSafeTransaction(ref(db, "challenges/" + code + "/members/" + uid), (cur) => {
        if (!cur || cur.payoutApplied) return;
        cur.payoutApplied = true;
        cur.payoutAppliedAt = nowMs();
        return cur;
      });
      if (tx.committed) {
        changePoints(amount);
        playTacticalSfx("victory");
        notifyToast(`+${amount} PTS Claimed!`, "success");
        window.taskoraShowResult();
      }
    } catch (e) {
      showError(permHint(e));
    }
  };

  /* ==========================================================================
     PLAYER REGISTRATION, CREATE, JOIN, LEAVE & PUBLIC ROOM ACTIONS
     ========================================================================== */

  window.taskoraRegisterPlayer = async () => {
    const rawName = $("tkaRegNameInput")?.value ?? $("challengePlayerName")?.value ?? "";
    const name = safe(rawName);
    if (!name || name.length < 2) {
      showError("Enter a fighter name (at least 2 characters).", "Invalid Name");
      return;
    }
    if (!db || !uid) {
      showError("Still connecting to Arena. Please wait a second.");
      return;
    }
    const host = getHostProfileInfo();
    const profileObj = {
      uid,
      name,
      photoUrl: host.photoUrl || "",
      avatarId: "",
      avatarUrl: "",
      updatedAt: nowMs(),
    };
    const saveBtn = $("tkaRegSaveBtn");
    if (saveBtn) saveBtn.disabled = true;
    try {
      await set(ref(db, "users/" + uid + "/playerProfile"), profileObj);
      playerProfile = profileObj;
      if ($("challengePlayerName")) $("challengePlayerName").value = name;
      Object.entries(allChallenges).forEach(([code, ch]) => {
        if (ch && ch.members?.[uid] && !["completed", "draw", "failed", "cancelled"].includes(ch.status)) {
          update(ref(db, "challenges/" + code + "/members/" + uid), {
            name,
            photoUrl: profileObj.photoUrl,
          }).catch(() => {});
        }
      });
      isEditingProfile = false;
      playTacticalSfx("start");
      notifyToast(`Welcome, ${name}!`, "success");
      render(true);
    } catch (e) {
      showError("Could not save profile: " + permHint(e));
    } finally {
      if (saveBtn) saveBtn.disabled = false;
    }
  };

  function generateRoomCode() {
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let out = "";
    for (let i = 0; i < 6; i++) {
      out += chars[Math.floor(Math.random() * chars.length)];
    }
    return out;
  }

  window.createTaskoraChallenge = async () => {
    if (!db || !uid) {
      showError("Still connecting to Arena…");
      return;
    }
    const stake = Math.max(1, Math.round(Number(createForm.stake) || 100));
    if (points() < stake) {
      openPointsModal(stake, "Not Enough Points", `You need ${stake} PTS to stake this battle.`);
      return;
    }
    const goalMinutes = getCreateGoalMinutes();
    const deadlineMinutes = getCreateDeadlineMinutes();
    const isMini = createForm.mode === "minitasks";
    let privPayload = null;
    if (isMini) {
      try {
        privPayload = buildPrivateSelectionPayload(createForm);
      } catch (e) {
        showError(e.message, "Select Mini-Tasks");
        return;
      }
    }

    const btn = $("tkaGenerateBattleBtn");
    if (btn) btn.disabled = true;

    try {
      let code = generateRoomCode();
      for (let i = 0; i < 4; i++) {
        const snap = await get(ref(db, "challenges/" + code));
        if (!snap.exists()) break;
        code = generateRoomCode();
      }

      const host = getHostProfileInfo();
      const myName = getMyDisplayName();
      const myPhoto = host.photoUrl || playerProfile?.photoUrl || "";
      const title = String(createForm.title || "Focus Battle").trim().slice(0, 40) || "Focus Battle";
      const layout = getBattleLayoutMeta(createForm.layout).id;
      const now = nowMs();

      const chObj = {
        code,
        title,
        mode: isMini ? "minitasks" : "timer",
        layout,
        stake,
        goalMinutes,
        deadlineMinutes,
        deadlineHours: Math.max(1, Math.ceil(deadlineMinutes / 60)),
        status: "open",
        createdBy: uid,
        creatorName: myName,
        creatorPhotoUrl: myPhoto,
        creatorAvatarId: "",
        creatorAvatarUrl: "",
        createdAt: now,
        members: {
          [uid]: {
            uid,
            name: myName,
            photoUrl: myPhoto,
            avatarId: "",
            avatarUrl: "",
            joinedAt: now,
            elapsedMs: 0,
            runningSince: null,
            workEndAt: null,
            breakEndAt: null,
            savedWorkRemainingSec: null,
            savedBreakRemainingSec: null,
            phase: "work",
            stage: "waiting",
            sessionCount: 0,
            completedPomodoros: 0,
            stakePaid: false,
            completedMiniTasksCount: 0,
            selectedMiniTasksCount: privPayload ? privPayload.selectedCount : 0,
            battleScore: 0,
          },
        },
      };

      await set(ref(db, "challenges/" + code), chObj);
      if (privPayload) {
        await set(ref(db, `challenges/${code}/privateSelections/${uid}`), privPayload);
        myPrivateSelections[code] = privPayload;
      }
      await set(ref(db, "publicChallenges/" + code), {
        code,
        title,
        mode: chObj.mode,
        layout,
        stake,
        goalMinutes,
        deadlineMinutes,
        status: "open",
        createdBy: uid,
        creatorName: myName,
        creatorPhotoUrl: myPhoto,
        createdAt: now,
      });

      await indexCode(code);
      watchCode(code);
      activeCode = code;
      currentView = "match";
      playTacticalSfx("start");
      copyTextSafe(code, `Room created! Code copied: ${code}`);
      render(true);
    } catch (e) {
      showError("Could not create battle: " + permHint(e));
    } finally {
      if (btn) btn.disabled = false;
    }
  };

  window.joinTaskoraChallenge = async (rawCode) => {
    const code = String(rawCode || joinInputCode || "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
    if (!code || code.length < 5) {
      showError("Enter a valid 6-character battle code.");
      return;
    }
    if (!db || !uid) {
      showError("Still connecting to Arena…");
      return;
    }
    const btn = $("tkaAcceptBattleBtn");
    if (btn) btn.disabled = true;

    try {
      const snap = await get(ref(db, "challenges/" + code));
      if (!snap.exists()) {
        showError("Battle room not found.");
        return;
      }
      const ch = snap.val();
      if (ch.status !== "open" && !ch.members?.[uid]) {
        showError("This battle is already " + ch.status + ".");
        return;
      }
      const stake = Number(ch.stake || 0);
      if (!ch.members?.[uid] && points() < stake) {
        openPointsModal(stake, "Not Enough Points", `You need ${stake} PTS to join this battle.`);
        return;
      }

      const isMini = getBattleMode(ch) === "minitasks";
      let privPayload = null;
      if (isMini && !ch.members?.[uid]) {
        try {
          privPayload = buildPrivateSelectionPayload(joinTaskForm);
        } catch (e) {
          showError(e.message, "Select Mini-Tasks");
          return;
        }
      }

      const host = getHostProfileInfo();
      const myName = getMyDisplayName();
      const myPhoto = host.photoUrl || playerProfile?.photoUrl || "";
      const now = nowMs();

      if (!ch.members?.[uid]) {
        const tx = await runSafeTransaction(ref(db, "challenges/" + code), (cur) => {
          if (!cur || cur.status !== "open") return;
          cur.members = cur.members || {};
          if (Object.keys(cur.members).length >= 2 && !cur.members[uid]) return;
          cur.members[uid] = {
            uid,
            name: myName,
            photoUrl: myPhoto,
            avatarId: "",
            avatarUrl: "",
            joinedAt: now,
            elapsedMs: 0,
            runningSince: null,
            workEndAt: null,
            breakEndAt: null,
            savedWorkRemainingSec: null,
            savedBreakRemainingSec: null,
            phase: "work",
            stage: "waiting",
            sessionCount: 0,
            completedPomodoros: 0,
            stakePaid: false,
            completedMiniTasksCount: 0,
            selectedMiniTasksCount: privPayload ? privPayload.selectedCount : 0,
            battleScore: 0,
          };
          if (Object.keys(cur.members).length === 2) {
            cur.status = "ready";
          }
          return cur;
        });

        if (!tx.committed) {
          showError("Could not join battle — room may already be full.");
          return;
        }
        if (privPayload) {
          await set(ref(db, `challenges/${code}/privateSelections/${uid}`), privPayload);
          myPrivateSelections[code] = privPayload;
        }
        remove(ref(db, "publicChallenges/" + code)).catch(() => {});
      }

      await indexCode(code);
      autoOpenTimerCode = code;
      watchCode(code);
      activeCode = code;
      currentView = "match";
      playTacticalSfx("engage");
      render(true);
    } catch (e) {
      showError("Could not join battle: " + permHint(e));
    } finally {
      if (btn) btn.disabled = false;
    }
  };

  window.taskoraLeaveChallenge = async (code) => {
    const ch = allChallenges[code];
    if (!ch || !db || !uid) return;
    const isActive = ch.status === "active";
    const confirmed = await showConfirmModal(
      isActive ? "Forfeit Battle?" : "Cancel Battle?",
      isActive
        ? "Leaving an active battle forfeits the match to your rival."
        : "Are you sure you want to cancel this battle room?",
      isActive ? "Forfeit" : "Cancel Room"
    );
    if (!confirmed) return;

    try {
      if (ch.status === "open" || ch.status === "ready") {
        await update(ref(db, "challenges/" + code), {
          status: "cancelled",
          endedAt: nowMs(),
        });
        remove(ref(db, "publicChallenges/" + code)).catch(() => {});
      } else if (isActive) {
        const opp = Object.values(ch.members || {}).find((m) => m.uid !== uid);
        await update(ref(db, "challenges/" + code), {
          status: "completed",
          winnerUid: opp?.uid || null,
          winnerName: opp?.name || "Rival",
          endedAt: nowMs(),
          resultReason: "forfeit",
        });
      }
      cleanupEphemeralBattleTask(code);
      $("battleTimerScreen")?.classList.remove("active");
      $("battlePomoSettingsModal")?.classList.remove("active");
      activeCode = "";
      currentView = "lobby";
      render(true);
      syncBodyScrollLock();
    } catch (e) {
      showError(permHint(e));
    }
  };

  window.taskoraOpenBet = (code) => {
    if (!code) return;
    activeCode = code;
    currentView = "match";
    isChallengeOpen = true;
    const ch = allChallenges[code];
    if (ch && ch.status === "active") {
      window.taskoraOpenBattleTimer();
    } else {
      render(true);
    }
  };

  window.taskoraBackToChallengeList = () => {
    $("battleTimerScreen")?.classList.remove("active");
    $("battlePomoSettingsModal")?.classList.remove("active");
    activeCode = "";
    currentView = "lobby";
    render(true);
    syncBodyScrollLock();
  };

  window.copyChallengeCode = () => {
    if (activeCode) {
      copyTextSafe(activeCode, `Battle code copied: ${activeCode}`);
    }
  };

  window.taskoraRefreshPublicChallenges = async () => {
    if (!db) return;
    try {
      const snap = await get(ref(db, "publicChallenges"));
      publicChallenges = snap.val() || {};
      render(true);
      notifyToast("Open battles refreshed", "info");
    } catch (e) {
      showError(permHint(e));
    }
  };

  window.taskoraToggleFullHistory = () => {
    window.taskoraFullHistory = !window.taskoraFullHistory;
    render(true);
  };

  window.taskoraOpenChallengeArena = (view = "lobby") => {
    isChallengeOpen = true;
    currentView = view || "lobby";
    render(true);
    syncBodyScrollLock();
  };

  window.openChallenges = function (...args) {
    isChallengeOpen = true;
    currentView = "lobby";
    if (origOpenChallenges) {
      try {
        origOpenChallenges.apply(this, args);
      } catch (_) {}
    }
    render(true);
    syncBodyScrollLock();
  };

  window.closeChallenges = function (...args) {
    window.taskoraExitChallengeToMain();
    if (origCloseChallenges) {
      try {
        origCloseChallenges.apply(this, args);
      } catch (_) {}
    }
  };

  // Close open dropdowns when clicking outside
  document.addEventListener("click", () => {
    if (openCustomDropdown) {
      openCustomDropdown = null;
      render(true);
    }
  });

  /* ==========================================================================
     BOOTSTRAP & LIVE HEARTBEAT TICKER
     ========================================================================== */

  async function bootstrap() {
    ensureArenaOverlays();
    installGitHubChallengeErrorInterceptor();
    installHostChallengeVisibilityWatcher();
    syncCreateFormWithMainTimerDefaults(true);
    render(true);

    try {
      const mod = await resolveFirebaseModules();
      app = mod.app;
      auth = mod.auth;
      db = mod.db;
      fbDbMod = mod.dbMod;

      onValue(ref(db, ".info/serverTimeOffset"), (snap) => {
        serverTimeOffsetMs = Number(snap.val() || 0);
      });

      const handleAuthUser = async (user) => {
        if (!user) {
          isBootstrapping = false;
          bootStatusText = "Sign in to play Focus Battles";
          render(true);
          return;
        }
        uid = user.uid;
        try {
          const pSnap = await get(ref(db, "users/" + uid + "/playerProfile"));
          if (pSnap.exists()) {
            playerProfile = pSnap.val();
          }
        } catch (_) {}

        isBootstrapping = false;
        watchAll();
        render(true);
      };

      if (typeof auth.onAuthStateChanged === "function") {
        auth.onAuthStateChanged(handleAuthUser);
      } else if (auth.currentUser) {
        await handleAuthUser(auth.currentUser);
      }
    } catch (e) {
      isBootstrapping = false;
      bootStatusText = "Unable to connect to Arena";
      console.warn("[Taskora challenge bootstrap]", e);
      render(true);
    }

    if (ticker) clearInterval(ticker);
    ticker = setInterval(() => {
      if (!activeCode || !allChallenges[activeCode]) return;
      const ch = allChallenges[activeCode];
      if (ch.status === "active") {
        updateBattleTimerUI();
        checkBattleCompletionOrDeadline(activeCode, ch);
      }
    }, 1000);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bootstrap);
  } else {
    bootstrap();
  }
})();