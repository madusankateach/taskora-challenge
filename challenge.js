/**
 * Taskora Focus Battles 3.1 — Arcade Esports UI Edition (challenge25.js)
 * --------------------------------------------------------------------------
 * Redesigned Arcade Esports Layout inspired by the Focus Battles mockup:
 * - Header: Left shows Crown + "Challenge" (never Taskora); Right shows Points pill + Profile icon
 * - Bottom Navigation: Preserves existing 3-tab bottom dock (Home, History, Battles) & all functions
 * - Home Lobby: Cosmic lightning hero banner, golden "Create Battle" & electric-blue "Join Battle" CTAs,
 *   and "Active Battles" duel cards with overlapping VS avatars
 * - Create Battle: Glowing mode cards, Battle Settings steppers, and 4 visual Arena Layout cards
 * - Join Battle: VS duel header graphic, Enter Battle Code card, Battle Rules card, and Open Battles
 * - Battle Room: Spotlight arena duel stage with Cyan vs Crimson circular frames, Ready badges & Room Code
 * - Active Timer: Multi-ring cyan-emerald countdown ring + "Your Progress" vs "Opponent" stat cards
 * - Result Modals & History: Custom Victory/Defeat/Draw banners & Trophy/X match history cards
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

  const BATTLE_LAYOUTS = [
    {
      id: "royal_indigo",
      title: "Royal Indigo",
      subtitle: "Cosmic Blue & Gold Stage",
      badge: "Classic",
    },
    {
      id: "cyber_neon",
      title: "Royal Crown",
      subtitle: "Violet & Gold Throne Stage",
      badge: "Royal",
    },
    {
      id: "crimson_colosseum",
      title: "Crimson Arena",
      subtitle: "Scarlet & Ember Colosseum",
      badge: "Arena",
    },
    {
      id: "emerald_dojo",
      title: "Emerald Dojo",
      subtitle: "Jade & Forest Sanctuary",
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

  const createForm = {
    mode: "timer", // 'timer' | 'minitasks'
    title: "Focus Battle",
    layout: "royal_indigo",
    goalValue: 25,
    goalUnit: "min",
    stake: 100,
    deadlineValue: 6,
    deadlineUnit: "hr",
    projectId: "",
    mainTaskId: "",
    selectedMiniTaskIds: [],
  };

  const joinTaskForm = {
    layout: "royal_indigo",
    projectId: "",
    mainTaskId: "",
    selectedMiniTaskIds: [],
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
          radial-gradient(circle at 50% 8%, rgba(56, 189, 248, 0.22) 0%, rgba(99, 102, 241, 0.24) 36%, transparent 72%),
          linear-gradient(180deg, #13113c 0%, #0d0a2b 52%, #08061c 100%);
        color: #ffffff;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif;
        overflow: hidden;
      }
      #tkaFullArena.active { display: flex; }

      /* Arena Theme Variations */
      #tkaFullArena.tka-theme-cyber_neon {
        background:
          radial-gradient(circle at 50% 10%, rgba(168, 85, 247, 0.32) 0%, rgba(59, 7, 100, 0.28) 40%, transparent 74%),
          linear-gradient(180deg, #1d1047 0%, #11082e 55%, #09041a 100%);
      }
      #tkaFullArena.tka-theme-crimson_colosseum {
        background:
          radial-gradient(circle at 50% 10%, rgba(244, 63, 94, 0.28) 0%, rgba(127, 29, 29, 0.24) 40%, transparent 74%),
          linear-gradient(180deg, #270e29 0%, #14071b 55%, #0a0410 100%);
      }
      #tkaFullArena.tka-theme-emerald_dojo {
        background:
          radial-gradient(circle at 50% 10%, rgba(16, 185, 129, 0.26) 0%, rgba(6, 78, 59, 0.24) 40%, transparent 74%),
          linear-gradient(180deg, #0b2429 0%, #07161d 55%, #040d12 100%);
      }

      .tka-topbar {
        flex-shrink: 0;
        padding: calc(env(safe-area-inset-top, 0px) + 12px) 16px 10px;
        background: rgba(12, 10, 38, 0.84);
        backdrop-filter: blur(16px);
        -webkit-backdrop-filter: blur(16px);
        border-bottom: 1px solid rgba(139, 92, 246, 0.22);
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
        padding: 14px 16px calc(env(safe-area-inset-bottom, 0px) + 88px);
      }
      .tka-root {
        max-width: 480px;
        margin: 0 auto;
        width: 100%;
        display: flex;
        flex-direction: column;
        gap: 14px;
      }

      /* Preserved 3-tab bottom navigation */
      .tka-bottom-dock {
        flex-shrink: 0;
        background: rgba(11, 9, 34, 0.96);
        backdrop-filter: blur(16px);
        -webkit-backdrop-filter: blur(16px);
        border-top: 1px solid rgba(139, 92, 246, 0.24);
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
        background: rgba(251, 191, 36, 0.14);
        box-shadow: inset 0 0 0 1px rgba(251, 191, 36, 0.28);
      }

      .tka-panel {
        background: linear-gradient(180deg, rgba(28, 22, 72, 0.88) 0%, rgba(17, 13, 48, 0.94) 100%);
        border: 1px solid rgba(139, 92, 246, 0.26);
        border-radius: 20px;
        box-shadow: 0 12px 32px rgba(4, 3, 18, 0.48);
      }
      .tka-subcard {
        background: rgba(10, 8, 32, 0.78);
        border: 1px solid rgba(139, 92, 246, 0.2);
        border-radius: 15px;
      }

      /* SCREEN 1: HERO BANNER INSPIRED BY UPLOADED MOCKUP */
      .tka-hero-stage {
        position: relative;
        overflow: hidden;
        padding: 20px 18px 20px;
        border-radius: 24px;
        background:
          radial-gradient(circle at 82% 24%, rgba(56, 189, 248, 0.36) 0%, transparent 50%),
          radial-gradient(circle at 18% 18%, rgba(139, 92, 246, 0.38) 0%, transparent 54%),
          linear-gradient(160deg, #1d1b5e 0%, #141145 55%, #0d0a30 100%);
        border: 1.5px solid rgba(96, 165, 250, 0.36);
        box-shadow: 0 18px 42px rgba(5, 4, 22, 0.62), inset 0 1px 0 rgba(255, 255, 255, 0.14);
      }
      .tka-hero-rays {
        position: absolute;
        inset: -45%;
        background: repeating-conic-gradient(
          from 0deg,
          rgba(56, 189, 248, 0.06) 0deg 10deg,
          transparent 10deg 20deg
        );
        pointer-events: none;
        animation: tkaSpinSlow 46s linear infinite;
      }
      @keyframes tkaSpinSlow {
        from { transform: rotate(0deg); }
        to { transform: rotate(360deg); }
      }
      .tka-arcade-logo-wrap {
        position: relative;
        z-index: 1;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        margin-bottom: 16px;
      }
      .tka-arcade-wordmark {
        font-size: 30px;
        font-weight: 900;
        line-height: 0.96;
        letter-spacing: -0.02em;
        text-transform: uppercase;
        font-style: italic;
        background: linear-gradient(180deg, #fef9c3 0%, #fde047 45%, #f59e0b 100%);
        -webkit-background-clip: text;
        -webkit-text-fill-color: transparent;
        filter: drop-shadow(0 3px 0 #78350f) drop-shadow(0 6px 14px rgba(245, 158, 11, 0.35));
      }

      /* GLOSSY ARCADE BUTTONS */
      .tka-btn {
        min-height: 48px;
        padding: 11px 18px;
        border-radius: 999px;
        border: none;
        font-size: 14.5px;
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
        background: linear-gradient(180deg, #fde047 0%, #f59e0b 65%, #d97706 100%);
        color: #1c1305;
        border: 1px solid rgba(254, 240, 138, 0.75);
        box-shadow: 0 7px 22px rgba(245, 158, 11, 0.42), inset 0 1.5px 0 rgba(255, 255, 255, 0.72);
      }
      .tka-btn-blue {
        background: linear-gradient(180deg, #38bdf8 0%, #2563eb 68%, #1d4ed8 100%);
        color: #ffffff;
        border: 1px solid rgba(147, 197, 253, 0.65);
        box-shadow: 0 7px 22px rgba(37, 99, 235, 0.45), inset 0 1.5px 0 rgba(255, 255, 255, 0.45);
      }
      .tka-btn-purple {
        background: linear-gradient(180deg, #8b5cf6 0%, #6d28d9 70%, #5b21b6 100%);
        color: #ffffff;
        border: 1px solid rgba(196, 181, 253, 0.45);
        box-shadow: 0 7px 20px rgba(109, 40, 217, 0.44), inset 0 1px 0 rgba(255, 255, 255, 0.35);
      }
      .tka-btn-purple-outline {
        background: rgba(28, 21, 72, 0.88);
        color: #ffffff;
        border: 1.5px solid rgba(139, 92, 246, 0.5);
      }
      .tka-btn-coral {
        background: linear-gradient(180deg, #fb7185 0%, #e11d48 100%);
        color: #ffffff;
        box-shadow: 0 6px 18px rgba(225, 29, 72, 0.38);
      }
      .tka-btn-ghost {
        background: rgba(255, 255, 255, 0.08);
        color: #e2e8f0;
        border: 1px solid rgba(255, 255, 255, 0.16);
      }
      .tka-icon-btn {
        width: 36px;
        height: 36px;
        border-radius: 12px;
        background: rgba(255, 255, 255, 0.09);
        border: 1px solid rgba(255, 255, 255, 0.16);
        color: #ffffff;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        flex-shrink: 0;
      }
      .tka-icon-btn:active { transform: scale(0.95); }

      /* CYAN VS CRIMSON PLAYER AVATAR FRAMES */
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
        background: linear-gradient(135deg, #67e8f9, #0284c7);
        box-shadow: 0 0 20px rgba(56, 189, 248, 0.55);
      }
      .tka-duel-ring.crimson {
        background: linear-gradient(135deg, #fda4af, #e11d48);
        box-shadow: 0 0 20px rgba(244, 63, 94, 0.55);
      }
      .tka-duel-inner {
        width: 100%;
        height: 100%;
        border-radius: 50%;
        background: #141038;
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
        filter: drop-shadow(0 3px 6px rgba(0, 0, 0, 0.6));
      }
      .tka-vs-bolt {
        font-weight: 900;
        font-style: italic;
        background: linear-gradient(180deg, #fef08a 0%, #f59e0b 55%, #ea580c 100%);
        -webkit-background-clip: text;
        -webkit-text-fill-color: transparent;
        filter: drop-shadow(0 2px 10px rgba(245, 158, 11, 0.6));
        user-select: none;
      }

      /* ACTIVE BATTLES COMPACT ROW (MATCHING MOCKUP) */
      .tka-active-match-card {
        width: 100%;
        padding: 12px 14px;
        border-radius: 18px;
        background: linear-gradient(135deg, rgba(35, 29, 86, 0.94), rgba(19, 15, 54, 0.96));
        border: 1px solid rgba(96, 165, 250, 0.34);
        box-shadow: 0 10px 24px rgba(5, 4, 20, 0.45);
        cursor: pointer;
        text-align: left;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
      }

      /* SCREEN 2: CREATE BATTLE MODE CARDS & VISUAL LAYOUT THUMBNAILS */
      .tka-mode-grid {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 10px;
        margin-bottom: 16px;
      }
      .tka-mode-card {
        padding: 16px 12px;
        border-radius: 20px;
        background: rgba(22, 17, 62, 0.9);
        border: 1.5px solid rgba(139, 92, 246, 0.28);
        text-align: center;
        cursor: pointer;
        transition: all 0.16s ease;
      }
      .tka-mode-card.active {
        background: linear-gradient(180deg, rgba(76, 46, 176, 0.56), rgba(26, 19, 72, 0.96));
        border-color: #fbbf24;
        box-shadow: 0 0 24px rgba(251, 191, 36, 0.28);
      }

      .tka-layout-thumb-grid {
        display: grid;
        grid-template-columns: repeat(4, 1fr);
        gap: 8px;
        margin-top: 8px;
      }
      .tka-layout-thumb {
        position: relative;
        border-radius: 14px;
        padding: 4px;
        background: rgba(12, 10, 36, 0.9);
        border: 1.5px solid rgba(139, 92, 246, 0.25);
        cursor: pointer;
        text-align: center;
        transition: all 0.16s ease;
        overflow: hidden;
      }
      .tka-layout-thumb.active {
        border-color: #fbbf24;
        box-shadow: 0 0 16px rgba(251, 191, 36, 0.38);
        transform: translateY(-1px);
      }

      .tka-setting-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        padding: 12px 0;
        border-bottom: 1px solid rgba(255, 255, 255, 0.08);
      }
      .tka-stepper {
        display: inline-flex;
        align-items: center;
        background: rgba(11, 9, 34, 0.92);
        border: 1px solid rgba(139, 92, 246, 0.34);
        border-radius: 999px;
        padding: 3px 6px;
      }
      .tka-stepper-btn {
        width: 28px;
        height: 28px;
        border-radius: 50%;
        border: none;
        background: rgba(139, 92, 246, 0.24);
        color: #ffffff;
        font-size: 16px;
        font-weight: 800;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        justify-content: center;
      }
      .tka-pill-select {
        background: rgba(11, 9, 34, 0.92);
        border: 1px solid rgba(139, 92, 246, 0.34);
        color: #ffffff;
        font-size: 12.5px;
        font-weight: 800;
        cursor: pointer;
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
        background: rgba(11, 9, 34, 0.9);
        border: 1.5px solid rgba(139, 92, 246, 0.34);
        color: #ffffff;
        font-size: 14px;
        font-weight: 700;
        outline: none;
        box-sizing: border-box;
      }
      .tka-input:focus {
        border-color: #fbbf24;
      }

      /* SCREEN 3 & 4: VS DUEL HEADER & STADIUM ROOM */
      .tka-vs-duel-banner {
        position: relative;
        overflow: hidden;
        border-radius: 22px;
        padding: 18px 14px;
        background:
          radial-gradient(circle at 22% 50%, rgba(56, 189, 248, 0.32) 0%, transparent 52%),
          radial-gradient(circle at 78% 50%, rgba(244, 63, 94, 0.32) 0%, transparent 52%),
          linear-gradient(180deg, rgba(28, 22, 74, 0.95) 0%, rgba(15, 11, 44, 0.98) 100%);
        border: 1px solid rgba(139, 92, 246, 0.34);
        box-shadow: 0 14px 32px rgba(4, 3, 18, 0.55);
      }

      .tka-room-stage {
        position: relative;
        overflow: hidden;
        padding: 22px 16px 20px;
        border-radius: 24px;
        background:
          radial-gradient(circle at 24% 28%, rgba(56, 189, 248, 0.28) 0%, transparent 48%),
          radial-gradient(circle at 76% 28%, rgba(244, 63, 94, 0.28) 0%, transparent 48%),
          linear-gradient(180deg, rgba(34, 24, 88, 0.95), rgba(14, 10, 42, 0.98));
        border: 1px solid rgba(56, 189, 248, 0.34);
        text-align: center;
      }
      .tka-code-dashed-box {
        width: 100%;
        margin: 14px 0 14px;
        padding: 12px 16px;
        border-radius: 16px;
        background: rgba(9, 7, 28, 0.88);
        border: 2px dashed rgba(56, 189, 248, 0.65);
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 12px;
        cursor: pointer;
      }
      .tka-neon-spinner {
        width: 34px;
        height: 34px;
        margin: 6px auto 12px;
        border-radius: 50%;
        border: 3px solid rgba(56, 189, 248, 0.18);
        border-top-color: #38bdf8;
        border-right-color: #a855f7;
        animation: tkaSpin 0.9s linear infinite;
      }
      @keyframes tkaSpin {
        to { transform: rotate(360deg); }
      }

      /* SCREEN 5: ACTIVE BATTLE TIMER OVERLAY */
      #battleTimerScreen {
        position: fixed;
        inset: 0;
        z-index: 9995;
        display: none;
        flex-direction: column;
        background:
          radial-gradient(circle at 50% 34%, rgba(56, 189, 248, 0.2) 0%, rgba(99, 102, 241, 0.28) 45%, transparent 78%),
          linear-gradient(180deg, #161042 0%, #0e092c 55%, #08051c 100%);
        color: #ffffff;
        overflow-y: auto;
        -webkit-overflow-scrolling: touch;
      }
      #battleTimerScreen.active { display: flex; }
      #battleTimerScreen.tka-layout-cyber_neon {
        background:
          radial-gradient(circle at 50% 30%, rgba(168, 85, 247, 0.26), transparent 65%),
          linear-gradient(180deg, #1b0e42 0%, #0b0622 100%);
      }
      #battleTimerScreen.tka-layout-crimson_colosseum {
        background:
          radial-gradient(circle at 50% 30%, rgba(244, 63, 94, 0.24), transparent 65%),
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
        padding: calc(env(safe-area-inset-top, 0px) + 12px) 16px calc(env(safe-area-inset-bottom, 0px) + 18px);
        display: flex;
        flex-direction: column;
        justify-content: space-between;
        min-height: 100%;
      }

      .tka-emerald-ring-wrap {
        position: relative;
        width: 224px;
        height: 224px;
        margin: 4px auto 10px;
        border-radius: 50%;
        filter: drop-shadow(0 0 24px rgba(56, 189, 248, 0.3));
        transition: filter 0.3s ease;
      }
      .tka-emerald-ring-wrap.engaged {
        filter: drop-shadow(0 0 34px rgba(52, 211, 153, 0.5));
      }
      .tka-ring-center-btn {
        margin-top: 8px;
        width: 44px;
        height: 44px;
        border-radius: 50%;
        border: none;
        background: linear-gradient(180deg, #38bdf8 0%, #2563eb 100%);
        color: #ffffff;
        font-size: 15px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        box-shadow: 0 6px 18px rgba(37, 99, 235, 0.48);
      }
      .tka-ring-center-btn.paused {
        background: linear-gradient(180deg, #fde047 0%, #f59e0b 100%);
        color: #1c1305;
        box-shadow: 0 6px 18px rgba(245, 158, 11, 0.45);
      }

      .tka-progress-split-grid {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 10px;
        margin-bottom: 10px;
      }
      .tka-progress-stat-card {
        padding: 10px 12px;
        border-radius: 16px;
        background: rgba(16, 13, 48, 0.85);
        border: 1px solid rgba(139, 92, 246, 0.28);
        text-align: center;
      }

      .tka-stay-focused-pill {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 8px;
        padding: 10px 16px;
        border-radius: 999px;
        background: rgba(255, 255, 255, 0.08);
        border: 1px solid rgba(139, 92, 246, 0.28);
        font-size: 13px;
        font-weight: 800;
        color: #ffffff;
      }

      .tka-chat-card {
        padding: 9px 12px;
        border-radius: 16px;
        background: rgba(13, 10, 38, 0.82);
        border: 1px solid rgba(139, 92, 246, 0.22);
        margin-bottom: 9px;
      }
      .tka-chat-card.unlocked {
        border-color: rgba(52, 211, 153, 0.45);
        background: rgba(12, 34, 38, 0.85);
      }
      .tka-chat-feed {
        max-height: 88px;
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
        background: rgba(255, 255, 255, 0.08);
        border: 1px solid rgba(139, 92, 246, 0.24);
        color: #cbd5e1;
        font-size: 12.5px;
        font-weight: 800;
        cursor: pointer;
      }
      .tka-filter-pill.active {
        background: linear-gradient(180deg, #fde047 0%, #f59e0b 100%);
        color: #1c1305;
        border-color: transparent;
        box-shadow: 0 4px 14px rgba(245, 158, 11, 0.35);
      }

      /* CUSTOM DROPDOWNS & MINI-TASK OPTIONS */
      .tka-dropdown {
        position: relative;
      }
      .tka-dropdown-trigger {
        width: 100%;
        padding: 10px 12px;
        border-radius: 14px;
        background: rgba(11, 9, 34, 0.9);
        border: 1px solid rgba(139, 92, 246, 0.32);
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
        background: #151038;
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
        padding: 9px 11px;
        border-radius: 12px;
        background: rgba(11, 9, 34, 0.82);
        border: 1px solid rgba(139, 92, 246, 0.22);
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

      /* RESULT, CONFIRM & ERROR MODALS */
      #battleResultModal,
      #tkaConfirmCancelModal,
      #tkaErrorPopupModal,
      #chPointsModal {
        position: fixed;
        inset: 0;
        z-index: 9998;
        display: none;
        align-items: center;
        justify-content: center;
        padding: 20px;
        background: rgba(7, 5, 22, 0.9);
        backdrop-filter: blur(14px);
        -webkit-backdrop-filter: blur(14px);
      }
      #battleResultModal.active,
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
        background: rgba(22, 17, 60, 0.96);
        border: 1px solid rgba(139, 92, 246, 0.45);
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

  /* ==========================================================================
     CUSTOM ARCADE SVG ILLUSTRATIONS & EMBLEMS (MATCHING UPLOADED MOCKUP)
     ========================================================================== */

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

  function heroChallengerEmblemSVG() {
    return `
      <div style="position:relative;flex-shrink:0;width:96px;height:86px;display:flex;align-items:center;justify-content:center;">
        <svg width="96" height="86" viewBox="0 0 96 86" fill="none" xmlns="http://www.w3.org/2000/svg">
          <circle cx="52" cy="43" r="34" fill="url(#tkaHeroAura)" opacity="0.55"/>
          <path d="M72 10L62 38H74L60 72" stroke="#38BDF8" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>
          <path d="M24 68L72 18M72 18H61M72 18V29" stroke="#E2E8F0" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
          <path d="M76 68L28 18M28 18H39M28 18V29" stroke="#93C5FD" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
          <path d="M31 48L26 27L39 36L50 20L61 36L74 27L69 48H31Z" fill="url(#tkaHeroCrown2)" stroke="#FEF08A" stroke-width="1.8" stroke-linejoin="round"/>
          <rect x="31" y="49" width="38" height="5" rx="2.5" fill="#D97706"/>
          <circle cx="50" cy="17" r="3" fill="#FEF08A"/>
          <defs>
            <radialGradient id="tkaHeroAura" cx="0" cy="0" r="1" gradientUnits="userSpaceOnUse" gradientTransform="translate(52 43) rotate(90) scale(34)">
              <stop stop-color="#38BDF8"/>
              <stop offset="1" stop-color="#38BDF8" stop-opacity="0"/>
            </radialGradient>
            <linearGradient id="tkaHeroCrown2" x1="50" y1="20" x2="50" y2="50" gradientUnits="userSpaceOnUse">
              <stop stop-color="#FEF9C3"/>
              <stop offset="0.55" stop-color="#FBBF24"/>
              <stop offset="1" stop-color="#D97706"/>
            </linearGradient>
          </defs>
        </svg>
      </div>
    `;
  }

  function crossedSwordsBadgeSVG(size = 18, colorA = "#1C1305", colorB = "#1C1305") {
    return `
      <svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
        <path d="M14.5 17.5L3 6V3H6L17.5 14.5" stroke="${colorA}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M13 19L19 13" stroke="${colorA}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M16 16L20 20" stroke="${colorA}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M9.5 17.5L21 6V3H18L6.5 14.5" stroke="${colorB}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M11 19L5 13" stroke="${colorB}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M8 16L4 20" stroke="${colorB}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
      </svg>
    `;
  }

  function layoutThumbnailArtSVG(layoutId) {
    if (layoutId === "cyber_neon") {
      return `
        <svg viewBox="0 0 80 54" width="100%" height="46" style="border-radius:9px;display:block;" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <linearGradient id="ltCyber" x1="0" y1="0" x2="80" y2="54" gradientUnits="userSpaceOnUse">
              <stop stop-color="#3B0764"/>
              <stop offset="1" stop-color="#1E1B4B"/>
            </linearGradient>
          </defs>
          <rect width="80" height="54" fill="url(#ltCyber)"/>
          <ellipse cx="40" cy="44" rx="28" ry="8" fill="#A855F7" opacity="0.35"/>
          <path d="M27 32L24 19L33 25L40 15L47 25L56 19L53 32H27Z" fill="#FBBF24" stroke="#FEF08A" stroke-width="1.2"/>
          <rect x="27" y="33" width="26" height="3.2" rx="1.6" fill="#D97706"/>
        </svg>
      `;
    }
    if (layoutId === "crimson_colosseum") {
      return `
        <svg viewBox="0 0 80 54" width="100%" height="46" style="border-radius:9px;display:block;" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <linearGradient id="ltCrim" x1="0" y1="0" x2="80" y2="54" gradientUnits="userSpaceOnUse">
              <stop stop-color="#7F1D1D"/>
              <stop offset="1" stop-color="#1F0A1D"/>
            </linearGradient>
          </defs>
          <rect width="80" height="54" fill="url(#ltCrim)"/>
          <ellipse cx="40" cy="45" rx="30" ry="8" fill="#F43F5E" opacity="0.35"/>
          <path d="M20 40V22C20 14 60 14 60 22V40" stroke="#FDA4AF" stroke-width="2" fill="none"/>
          <path d="M28 40V24M40 40V20M52 40V24" stroke="#FB7185" stroke-width="2.2" stroke-linecap="round"/>
        </svg>
      `;
    }
    if (layoutId === "emerald_dojo") {
      return `
        <svg viewBox="0 0 80 54" width="100%" height="46" style="border-radius:9px;display:block;" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <linearGradient id="ltEmer" x1="0" y1="0" x2="80" y2="54" gradientUnits="userSpaceOnUse">
              <stop stop-color="#065F46"/>
              <stop offset="1" stop-color="#061E24"/>
            </linearGradient>
          </defs>
          <rect width="80" height="54" fill="url(#ltEmer)"/>
          <ellipse cx="40" cy="45" rx="28" ry="8" fill="#34D399" opacity="0.32"/>
          <path d="M18 23L40 13L62 23H18Z" fill="#34D399" opacity="0.85"/>
          <rect x="25" y="23" width="4" height="17" fill="#A7F3D0"/>
          <rect x="51" y="23" width="4" height="17" fill="#A7F3D0"/>
          <rect x="21" y="40" width="38" height="3.5" rx="1.7" fill="#10B981"/>
        </svg>
      `;
    }
    return `
      <svg viewBox="0 0 80 54" width="100%" height="46" style="border-radius:9px;display:block;" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <linearGradient id="ltRoyal" x1="0" y1="0" x2="80" y2="54" gradientUnits="userSpaceOnUse">
            <stop stop-color="#1D4ED8"/>
            <stop offset="1" stop-color="#0F172A"/>
          </linearGradient>
        </defs>
        <rect width="80" height="54" fill="url(#ltRoyal)"/>
        <ellipse cx="40" cy="44" rx="28" ry="8" fill="#38BDF8" opacity="0.4"/>
        <path d="M22 41C22 25 58 25 58 41" stroke="#38BDF8" stroke-width="2.5" fill="none"/>
        <circle cx="40" cy="24" r="7" fill="#7DD3FC" opacity="0.65"/>
      </svg>
    `;
  }

  function victoryTrophyRibbonSVG(headline = "VICTORY!", outcomeType = "victory") {
    if (outcomeType === "defeat") {
      return `
        <div style="display:flex;flex-direction:column;align-items:center;margin-bottom:4px;">
          <svg width="280" height="112" viewBox="0 0 280 112" fill="none" xmlns="http://www.w3.org/2000/svg">
            <!-- Crimson Wings -->
            <path d="M98 54L34 32L48 52L24 56L54 70L38 78L94 74Z" fill="url(#tkaDefeatWing)"/>
            <path d="M182 54L246 32L232 52L256 56L226 70L242 78L186 74Z" fill="url(#tkaDefeatWing)"/>
            <!-- Silver Crown -->
            <path d="M123 36L119 20L131 27L140 15L149 27L161 20L157 36H123Z" fill="#E2E8F0" stroke="#94A3B8" stroke-width="1.5"/>
            <!-- Bold DEFEAT Banner -->
            <rect x="44" y="44" width="192" height="44" rx="12" fill="url(#tkaDefeatPlate)" stroke="#FDA4AF" stroke-width="2"/>
            <text x="140" y="73" text-anchor="middle" fill="#FFFFFF" font-size="24" font-weight="900" font-style="italic" letter-spacing="1" font-family="-apple-system, BlinkMacSystemFont, sans-serif">${esc(headline)}</text>
            <defs>
              <linearGradient id="tkaDefeatWing" x1="140" y1="32" x2="140" y2="78" gradientUnits="userSpaceOnUse">
                <stop stop-color="#FB7185"/>
                <stop offset="1" stop-color="#9F1239"/>
              </linearGradient>
              <linearGradient id="tkaDefeatPlate" x1="140" y1="44" x2="140" y2="88" gradientUnits="userSpaceOnUse">
                <stop stop-color="#E11D48"/>
                <stop offset="1" stop-color="#881337"/>
              </linearGradient>
            </defs>
          </svg>
        </div>
      `;
    }

    if (outcomeType === "draw") {
      return `
        <div style="display:flex;flex-direction:column;align-items:center;margin-bottom:4px;">
          <svg width="280" height="112" viewBox="0 0 280 112" fill="none" xmlns="http://www.w3.org/2000/svg">
            <!-- Hourglass -->
            <path d="M122 14H158V20L144 35L158 50V56H122V50L136 35L122 20V14Z" fill="url(#tkaHourglassGrad)" stroke="#FEF08A" stroke-width="1.8"/>
            <rect x="42" y="56" width="196" height="40" rx="12" fill="url(#tkaHourglassGrad)" stroke="#FEF08A" stroke-width="1.8"/>
            <text x="140" y="82" text-anchor="middle" fill="#1C1305" font-size="20" font-weight="900" font-style="italic" font-family="-apple-system, BlinkMacSystemFont, sans-serif">${esc(headline)}</text>
            <defs>
              <linearGradient id="tkaHourglassGrad" x1="140" y1="14" x2="140" y2="96" gradientUnits="userSpaceOnUse">
                <stop stop-color="#FDE047"/>
                <stop offset="1" stop-color="#D97706"/>
              </linearGradient>
            </defs>
          </svg>
        </div>
      `;
    }

    return `
      <div style="display:flex;flex-direction:column;align-items:center;margin-bottom:4px;">
        <svg width="280" height="114" viewBox="0 0 280 114" fill="none" xmlns="http://www.w3.org/2000/svg">
          <!-- Confetti Sparkles -->
          <circle cx="64" cy="24" r="3" fill="#38BDF8"/>
          <circle cx="216" cy="24" r="3" fill="#F43F5E"/>
          <circle cx="84" cy="14" r="2.5" fill="#FDE047"/>
          <circle cx="196" cy="14" r="2.5" fill="#34D399"/>
          <!-- Golden Trophy -->
          <path d="M116 16H164V38C164 51.2548 153.255 62 140 62C126.745 62 116 51.2548 116 38V16Z" fill="url(#tkaTrophyCup)" stroke="#FEF08A" stroke-width="2"/>
          <path d="M116 22H104C104 33 109 41 117 43" stroke="#FBBF24" stroke-width="3.2" stroke-linecap="round"/>
          <path d="M164 22H176C176 33 171 41 163 43" stroke="#FBBF24" stroke-width="3.2" stroke-linecap="round"/>
          <polygon points="140,26 143,34 151,34 145,39 147,47 140,42 133,47 135,39 129,34 137,34" fill="#FEF9C3"/>
          <rect x="134" y="61" width="12" height="10" fill="#F59E0B"/>
          <!-- Ribbon Tails -->
          <path d="M16 70L34 84L16 98H52V70H16Z" fill="#B45309"/>
          <path d="M264 70L246 84L264 98H228V70H264Z" fill="#B45309"/>
          <!-- Main Victory Ribbon -->
          <rect x="38" y="64" width="204" height="38" rx="11" fill="url(#tkaRibbonGrad)" stroke="#FEF08A" stroke-width="2"/>
          <text x="140" y="89" text-anchor="middle" fill="#1C1305" font-size="21" font-weight="900" font-style="italic" letter-spacing="0.5" font-family="-apple-system, BlinkMacSystemFont, sans-serif">${esc(headline)}</text>
          <defs>
            <linearGradient id="tkaTrophyCup" x1="140" y1="16" x2="140" y2="62" gradientUnits="userSpaceOnUse">
              <stop stop-color="#FEF08A"/>
              <stop offset="1" stop-color="#D97706"/>
            </linearGradient>
            <linearGradient id="tkaRibbonGrad" x1="140" y1="64" x2="140" y2="102" gradientUnits="userSpaceOnUse">
              <stop stop-color="#FEF08A"/>
              <stop offset="0.55" stop-color="#FBBF24"/>
              <stop offset="1" stop-color="#D97706"/>
            </linearGradient>
          </defs>
        </svg>
      </div>
    `;
  }

  /* ==========================================================================
     MAIN FOCUS TIMER SOUND & VIBRATION ENGINE
     ========================================================================== */

  function isMainTimerSoundEnabled() {
    if (!battleSoundEnabled) return false;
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
    if (battleSoundEnabled) triggerMainTimerFeedback("start");
    updateBattleTimerUI();
    notifyToast(battleSoundEnabled ? "Focus Timer Sound Enabled" : "Focus Timer Sound Muted", "info");
  };

  /* ==========================================================================
     CUSTOM DROPDOWNS & TASKORA PROJECT / MAIN TASK / MINI-TASK BRIDGE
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

  function renderLayoutSelectorGrid(selectedId, prefix) {
    const activeId = getBattleLayoutMeta(selectedId).id;
    return `
      <div>
        <div style="display:flex;align-items:center;justify-content:space-between;">
          <label class="tka-label" style="margin:0;">Select Layout</label>
          <span style="font-size:11px;font-weight:800;color:#fbbf24;">${esc(getBattleLayoutMeta(activeId).title)}</span>
        </div>
        <div class="tka-layout-thumb-grid">
          ${BATTLE_LAYOUTS.map((l) => {
            const isSel = l.id === activeId;
            return `
              <button
                type="button"
                class="tka-layout-thumb ${isSel ? "active" : ""}"
                onclick="taskoraSelectBattleLayout('${escJsAttr(prefix)}', '${escJsAttr(l.id)}')"
                title="${esc(l.title)}"
              >
                ${layoutThumbnailArtSVG(l.id)}
                <div style="font-size:9.5px;font-weight:800;color:${isSel ? "#fde047" : "#cbd5e1"};margin-top:4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
                  ${esc(l.badge)}
                </div>
              </button>
            `;
          }).join("")}
        </div>
      </div>
    `;
  }

  function extractMiniTasksFromTask(task) {
    if (!task || typeof task !== "object") return [];
    const list =
      (Array.isArray(task.miniTasks) && task.miniTasks) ||
      (Array.isArray(task.subtasks) && task.subtasks) ||
      (Array.isArray(task.checklist) && task.checklist) ||
      [];
    return list
      .map((item, idx) => {
        if (!item) return null;
        if (typeof item === "string") {
          return { id: `${task.id}_mt_${idx}`, title: item, completed: false };
        }
        const title = String(item.title || item.name || item.text || "").trim();
        if (!title) return null;
        return {
          id: String(item.id ?? `${task.id}_mt_${idx}`),
          title,
          completed: Boolean(item.completed || item.done || item.checked),
        };
      })
      .filter(Boolean);
  }

  function getTaskoraHierarchy() {
    const s = state() || {};
    const rawProjects = Array.isArray(s.projects) ? s.projects : [];
    const rawTasks = Array.isArray(s.tasks)
      ? s.tasks.filter((t) => t && !String(t.id || "").startsWith("__taskora_battle__"))
      : [];

    const projects = rawProjects.map((p) => ({
      id: String(p.id),
      name: String(p.name || p.title || "Project"),
    }));

    const hasUnassigned = rawTasks.some((t) => !t.projectId);
    if (hasUnassigned || projects.length === 0) {
      projects.unshift({ id: "__all__", name: "All Tasks" });
    }

    return { projects, rawTasks };
  }

  function syncTaskSelectionForm(formObj) {
    const { projects, rawTasks } = getTaskoraHierarchy();
    if (!projects.some((p) => p.id === formObj.projectId)) {
      formObj.projectId = projects[0]?.id || "__all__";
    }

    const availableTasks = rawTasks.filter((t) =>
      formObj.projectId === "__all__" ? true : String(t.projectId || "") === formObj.projectId
    );

    if (!availableTasks.some((t) => String(t.id) === String(formObj.mainTaskId))) {
      formObj.mainTaskId = availableTasks[0] ? String(availableTasks[0].id) : "";
      formObj.selectedMiniTaskIds = [];
    }

    const selectedTask = availableTasks.find((t) => String(t.id) === String(formObj.mainTaskId));
    const availableMiniTasks = extractMiniTasksFromTask(selectedTask);
    const validIds = new Set(availableMiniTasks.map((m) => m.id));
    formObj.selectedMiniTaskIds = (formObj.selectedMiniTaskIds || []).filter((id) => validIds.has(id));

    return { projects, availableTasks, selectedTask, availableMiniTasks };
  }

  function renderTaskSelectorUI(formObj, prefix) {
    const { projects, availableTasks, selectedTask, availableMiniTasks } = syncTaskSelectionForm(formObj);
    const selectedProj = projects.find((p) => p.id === formObj.projectId) || projects[0];
    const selectedIdsSet = new Set(formObj.selectedMiniTaskIds || []);

    return `
      <div class="tka-panel" style="padding:14px 16px;margin-bottom:16px;">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;">
          <span style="font-size:13px;font-weight:800;color:#ffffff;">Select Your Private Mini-Tasks</span>
          <span style="font-size:10.5px;font-weight:700;color:#34d399;">Hidden from rival</span>
        </div>

        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:10px;">
          <div>
            <label class="tka-label">Project</label>
            ${renderCustomDropdown({
              id: `${prefix}-project`,
              icon: "fa-folder",
              selectedTitle: selectedProj?.name || "All Tasks",
              items: projects.map((p) => ({
                value: p.id,
                title: p.name,
                selected: p.id === formObj.projectId,
              })),
              onSelectFn: `taskoraSelectBattleProject_${prefix}`,
            })}
          </div>

          <div>
            <label class="tka-label">Main Task</label>
            ${renderCustomDropdown({
              id: `${prefix}-maintask`,
              icon: "fa-list-check",
              selectedTitle: selectedTask?.title || "No tasks",
              items: availableTasks.map((t) => ({
                value: String(t.id),
                title: String(t.title || "Task"),
                subtitle: `${extractMiniTasksFromTask(t).length} mini-tasks`,
                selected: String(t.id) === String(formObj.mainTaskId),
              })),
              onSelectFn: `taskoraSelectBattleMainTask_${prefix}`,
            })}
          </div>
        </div>

        <div>
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;">
            <span class="tka-label" style="margin:0;">Mini-Tasks (+${POINTS_PER_MINI_TASK} pts each)</span>
            ${
              availableMiniTasks.length
                ? `<button type="button" onclick="taskoraSelectAllMiniTasks('${escJsAttr(
                    prefix
                  )}')" style="background:transparent;border:none;color:#fbbf24;font-size:11px;font-weight:800;cursor:pointer;">
                    ${selectedIdsSet.size === availableMiniTasks.length ? "Clear All" : "Select All"}
                  </button>`
                : ""
            }
          </div>

          ${
            availableMiniTasks.length
              ? `<div style="display:flex;flex-direction:column;gap:6px;max-height:145px;overflow-y:auto;">
                  ${availableMiniTasks
                    .map((mt) => {
                      const checked = selectedIdsSet.has(mt.id);
                      return `
                        <label class="tka-mini-opt ${checked ? "checked" : ""}">
                          <input
                            type="checkbox"
                            ${checked ? "checked" : ""}
                            onchange="taskoraToggleBattleMiniTask('${escJsAttr(prefix)}', '${escJsAttr(mt.id)}')"
                          />
                          <span style="flex:1;min-width:0;font-size:12px;font-weight:700;color:#ffffff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(
                            mt.title
                          )}</span>
                        </label>
                      `;
                    })
                    .join("")}
                </div>`
              : `<div class="tka-subcard" style="padding:12px;text-align:center;font-size:11.5px;color:#a5b4fc;">
                  This task has no mini-tasks yet. Add mini-tasks in Taskora first, or switch to Focus Timer mode.
                </div>`
          }
        </div>
      </div>
    `;
  }

  function buildPrivateSelectionPayload(formObj) {
    const { projects, selectedTask, availableMiniTasks } = syncTaskSelectionForm(formObj);
    const chosenSet = new Set(formObj.selectedMiniTaskIds || []);
    const chosen = availableMiniTasks.filter((m) => chosenSet.has(m.id));
    if (!chosen.length) {
      throw Error("Select at least 1 mini-task for Focus Timer + Mini Tasks mode.");
    }
    const proj = projects.find((p) => p.id === formObj.projectId);
    return {
      projectId: formObj.projectId || "",
      projectName: proj?.name || "All Tasks",
      mainTaskId: selectedTask ? String(selectedTask.id) : "",
      mainTaskTitle: selectedTask?.title || "Task",
      selectedCount: chosen.length,
      completedCount: 0,
      miniTaskScore: 0,
      miniTasks: chosen.map((m) => ({
        id: m.id,
        title: m.title,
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
          if (!target || target.closest?.("#tkaFullArena, #battleTimerScreen, #battleResultModal")) return;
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
     SERVER TIME, SCORING, MAIN TIMER & PROFILE SYNC UTILITIES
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

    if (typeof window.taskoraGetPomoDefaults === "function") {
      const d = window.taskoraGetPomoDefaults();
      if (d) {
        return {
          work: clamp(d.work, 1, 180, 25),
          short: clamp(d.short, 1, 60, 5),
          long: clamp(d.long, 1, 120, 15),
          every: clamp(d.every, 2, 10, 4),
          rate: Number(d.rate) > 0 ? Number(d.rate) : 0.02,
        };
      }
    }

    const s = state()?.settings || {};
    const domWork = $("cfgPomoWork")?.value;
    const domShort = $("cfgPomoShort")?.value;
    const domLong = $("cfgPomoLong")?.value;
    const domEvery = $("cfgPomoEvery")?.value;
    const domRate = $("cfgPomoRate")?.value;

    const work = clamp(
      s.pomoWork ?? s.workMin ?? s.focusWorkMin ?? s.pomodoroWork ?? domWork,
      1,
      180,
      25
    );
    const short = clamp(
      s.pomoShort ?? s.shortMin ?? s.focusShortMin ?? s.pomodoroShort ?? domShort,
      1,
      60,
      5
    );
    const long = clamp(
      s.pomoLong ?? s.longMin ?? s.focusLongMin ?? s.pomodoroLong ?? domLong,
      1,
      120,
      15
    );
    const every = clamp(
      s.pomoEvery ?? s.longEvery ?? s.focusLongEvery ?? s.pomodoroEvery ?? domEvery,
      2,
      10,
      4
    );
    const rateRaw = Number(s.pomoRate ?? s.focusRate ?? s.pointsPerSecond ?? domRate);

    return {
      work,
      short,
      long,
      every,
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
    const defaultWork = Math.max(1, Number(defaults.work) || Number(task?.focus?.workMin) || 25);
    const goalMin = Math.max(1, Number(ch?.goalMinutes ?? ch?.goal ?? defaultWork));
    return Math.min(defaultWork, goalMin);
  }

  function getValidElapsedMs(member, goalMs) {
    if (!member) return 0;
    let base = Math.max(0, Number(member.elapsedMs || 0));
    const isWorkPhase = !member.phase || member.phase === "work";
    if (member.runningSince && !member.finishedAt && isWorkPhase) {
      base += Math.max(0, nowMs() - Number(member.runningSince));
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
      const dateStr = d.toLocaleDateString("en-US", { month: "short", day: "2-digit" });
      const timeStr = d.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: true });
      return `${dateStr}, ${timeStr}`;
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
     ARENA SHELL & FOCUS BATTLE DOM BOOTSTRAP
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
              <h1 id="tkaHeaderTitle" style="font-size:17px;font-weight:800;color:#ffffff;margin:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">Challenge</h1>
            </div>
            <div class="tka-topbar-right">
              <div style="display:inline-flex;align-items:center;gap:5px;padding:5px 11px;border-radius:999px;background:rgba(251,191,36,0.16);border:1px solid rgba(251,191,36,0.4);color:#fbbf24;font-size:12px;font-weight:800;">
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
    if (!timerScreen.classList.contains("tka-upgraded")) {
      timerScreen.classList.add("tka-upgraded");
      timerScreen.innerHTML = `
        <div class="tka-timer-shell">
          <!-- TOP MATCH HEADER BAR -->
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;">
            <button type="button" class="tka-icon-btn" style="width:36px;height:36px;" onclick="taskoraCloseBattleTimer()" aria-label="Back">
              <i class="fa-solid fa-chevron-left" style="font-size:13px;"></i>
            </button>

            <div style="display:inline-flex;align-items:center;gap:7px;padding:5px 14px;border-radius:999px;background:rgba(255,255,255,0.08);border:1px solid rgba(251,191,36,0.35);min-width:0;">
              <i class="fa-solid fa-crown" style="color:#fbbf24;font-size:13px;"></i>
              <span id="battleTimerTitle" style="font-size:14px;font-weight:800;color:#ffffff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">Focus Battle</span>
            </div>

            <div style="display:flex;align-items:center;gap:6px;">
              <button id="battleSfxToggleBtn" type="button" class="tka-icon-btn" style="width:36px;height:36px;" onclick="taskoraToggleBattleSound()" aria-label="Toggle Sound">
                <i class="fa-solid fa-volume-high" style="font-size:12px;"></i>
              </button>
              <button type="button" class="tka-icon-btn" style="width:36px;height:36px;" onclick="taskoraLeaveBattleFromTimer()" aria-label="Forfeit" title="Forfeit Battle">
                <i class="fa-solid fa-flag" style="font-size:12px;color:#fb7185;"></i>
              </button>
            </div>
          </div>

          <!-- PLAYER DUEL HEADER (MATCHING SCREEN 5 MOCKUP) -->
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:4px 4px 6px;">
            <div style="display:flex;align-items:center;gap:9px;flex:1;min-width:0;">
              <div class="tka-duel-ring cyan" style="width:52px;height:52px;">
                <div id="battleMyAvatarBox" class="tka-duel-inner" style="font-size:17px;">YO</div>
              </div>
              <div style="min-width:0;">
                <div id="battleMyName" style="font-size:13px;font-weight:800;color:#ffffff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">You</div>
                <div id="battleMyScorePill" class="tka-mono" style="font-size:13px;font-weight:800;color:#38bdf8;">0 pts</div>
              </div>
            </div>

            <div style="display:flex;flex-direction:column;align-items:center;gap:3px;flex-shrink:0;">
              <span id="battleOppStatusPill" class="tka-mono" style="font-size:9.5px;font-weight:800;padding:2px 8px;border-radius:999px;background:rgba(56,189,248,0.16);border:1px solid rgba(56,189,248,0.35);color:#7dd3fc;">LIVE</span>
            </div>

            <div style="display:flex;align-items:center;justify-content:flex-end;gap:9px;flex:1;min-width:0;">
              <div style="min-width:0;text-align:right;">
                <div id="battleOppName" style="font-size:13px;font-weight:800;color:#ffffff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">Rival</div>
                <div id="battleOppScorePill" class="tka-mono" style="font-size:13px;font-weight:800;color:#fbbf24;">0 pts</div>
              </div>
              <div class="tka-duel-ring crimson" style="width:52px;height:52px;">
                <div id="battleOppAvatarBox" class="tka-duel-inner" style="font-size:17px;">?</div>
              </div>
            </div>
          </div>

          <!-- MULTI-RING NEON CIRCULAR TIMER -->
          <div id="battleRingBox" class="tka-emerald-ring-wrap">
            <svg viewBox="0 0 120 120" style="width:100%;height:100%;transform:rotate(-90deg);">
              <defs>
                <linearGradient id="tkaRingEmerald" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stop-color="#38BDF8" />
                  <stop offset="50%" stop-color="#34D399" />
                  <stop offset="100%" stop-color="#A855F7" />
                </linearGradient>
                <linearGradient id="tkaRingBreak" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stop-color="#FDE047" />
                  <stop offset="100%" stop-color="#F59E0B" />
                </linearGradient>
              </defs>
              <circle cx="60" cy="60" r="55" fill="none" stroke="rgba(56,189,248,0.18)" stroke-width="1.5" />
              <circle cx="60" cy="60" r="50" fill="rgba(12, 10, 36, 0.78)" stroke="rgba(255,255,255,0.12)" stroke-width="7.5" />
              <circle
                id="battleTimerRingProgress"
                cx="60"
                cy="60"
                r="50"
                fill="none"
                stroke="url(#tkaRingEmerald)"
                stroke-width="7.5"
                stroke-linecap="round"
                style="transition:stroke-dashoffset 0.35s linear;"
              />
            </svg>
            <div style="position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:12px;">
              <div id="battleTimerClock" class="tka-mono" style="font-size:38px;font-weight:900;color:#ffffff;letter-spacing:-0.02em;line-height:1;">25:00</div>
              <div id="battlePomodoroPhase" style="font-size:12px;font-weight:700;color:#cbd5e1;margin-top:5px;">Focus Time</div>
              <button id="battleTimerToggle" type="button" class="tka-ring-center-btn" onclick="taskoraToggleBattleTimer()" aria-label="Start or Pause Focus">
                <i class="fa-solid fa-play"></i>
              </button>
            </div>
          </div>

          <!-- YOUR PROGRESS VS OPPONENT STAT CARDS (MATCHING SCREEN 5 MOCKUP) -->
          <div class="tka-progress-split-grid">
            <div class="tka-progress-stat-card">
              <div style="font-size:11px;font-weight:700;color:#a5b4fc;">Your Progress</div>
              <div id="battleMyProgressMin" class="tka-mono" style="font-size:18px;font-weight:900;color:#ffffff;margin-top:2px;">0 min</div>
              <div id="battleMyProgressPts" class="tka-mono" style="font-size:12px;font-weight:800;color:#34d399;margin-top:1px;">+0 pts</div>
            </div>
            <div class="tka-progress-stat-card">
              <div style="font-size:11px;font-weight:700;color:#a5b4fc;">Opponent</div>
              <div id="battleOppProgressMin" class="tka-mono" style="font-size:18px;font-weight:900;color:#ffffff;margin-top:2px;">0 min</div>
              <div id="battleOppProgressPts" class="tka-mono" style="font-size:12px;font-weight:800;color:#fbbf24;margin-top:1px;">+0 pts</div>
            </div>
          </div>

          <!-- POMODORO CONTROLS, MAIN TIMER SETTINGS PILL & BREAK CHAT -->
          <div>
            <div style="display:flex;align-items:center;justify-content:center;gap:10px;margin-bottom:8px;">
              <button id="battleSkipBtn" type="button" class="tka-btn tka-btn-ghost" style="min-height:34px;padding:5px 14px;font-size:11.5px;" onclick="taskoraBattleSkip()">
                <i class="fa-solid fa-forward-step"></i><span>Break</span>
              </button>
              <span id="battlePomodoroSession" class="tka-mono" style="font-size:11.5px;font-weight:800;color:#c4b5fd;padding:5px 12px;border-radius:999px;background:rgba(255,255,255,0.06);">1 / 4</span>
              <button id="battleRestartBtn" type="button" class="tka-btn tka-btn-ghost" style="min-height:34px;padding:5px 14px;font-size:11.5px;" onclick="taskoraBattleRestart()" title="Reset Section">
                <i class="fa-solid fa-rotate-left"></i><span>Reset</span>
              </button>
            </div>

            <!-- MAIN FOCUS TIMER SETTINGS SYNC PILL -->
            <div style="display:flex;align-items:center;justify-content:center;margin-bottom:8px;">
              <button type="button" onclick="taskoraOpenMainTimerSettingsFromArena()" style="display:inline-flex;align-items:center;gap:7px;padding:4px 12px;border-radius:999px;background:rgba(255,255,255,0.06);border:1px solid rgba(139,92,246,0.25);color:#cbd5e1;font-size:10.5px;font-weight:700;cursor:pointer;" title="Loaded from Main Focus Timer Settings">
                <i class="fa-solid fa-sliders" style="color:#38bdf8;font-size:10px;"></i>
                <span id="battleMainPomoBadge" class="tka-mono">25m Focus · 5m Short · 15m Long / 4</span>
              </button>
            </div>

            <div id="battlePrivateChecklistBox" class="tka-hidden" style="margin-bottom:8px;"></div>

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

              <form onsubmit="event.preventDefault();taskoraSendBattleChat();" style="display:flex;align-items:center;gap:6px;margin-top:7px;">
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

            <!-- KEEP YOUR FOCUS MOTIVATIONAL PILL -->
            <div class="tka-stay-focused-pill" style="margin-bottom:7px;">
              <span style="font-size:15px;">🔥</span>
              <span id="battleTelemetryText">Keep your focus!</span>
            </div>

            <div style="display:flex;align-items:center;justify-content:space-between;font-size:11px;font-weight:700;color:#a5b4fc;padding:0 4px;">
              <span>Pool: <strong class="tka-mono" style="color:#fbbf24;"><span id="battleTimerStake">0</span> PTS</strong></span>
              <span>Deadline Left: <strong id="battleTimerDeadline" class="tka-mono" style="color:#ffffff;">--:--</strong></span>
            </div>
          </div>
        </div>
      `;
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
          <div id="battleResultComparison" style="margin:6px 0 12px;"></div>
          <p id="battleResultText" style="font-size:12.5px;color:#cbd5e1;margin:0 0 14px;"></p>
          <div style="display:flex;flex-direction:column;gap:10px;">
            <button id="battleClaimButton" type="button" class="tka-btn tka-btn-gold" style="width:100%;" onclick="taskoraClaimPrize()">
              <i class="fa-solid fa-coins"></i> Claim Prize
            </button>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
              <button type="button" class="tka-btn tka-btn-gold" style="width:100%;font-size:13.5px;" onclick="taskoraOpenHistoryFromResult()">
                <i class="fa-solid fa-chart-simple"></i> History
              </button>
              <button type="button" class="tka-btn tka-btn-purple-outline" style="width:100%;font-size:13.5px;" onclick="taskoraCloseResult()">
                <i class="fa-solid fa-house"></i> Back to Battles
              </button>
            </div>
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
          cur.savedWorkRemainingSec = null;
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
          if (!cur.members[m.uid].finishedAt && validMs >= gMs) {
            cur.members[m.uid].finishedAt = now;
          }
          cur.members[m.uid].stage = validMs >= gMs ? "completed" : "ended";

          const priv = revealedSelections[m.uid] || {};
          const miniTasksList = Array.isArray(priv.miniTasks) ? priv.miniTasks : [];
          const uniqueCompletedIds = new Set(
            miniTasksList.filter((mt) => mt && mt.completed).map((mt) => String(mt.id))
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
     ARCADE ESPORTS VIEWS (INSPIRED BY UPLOADED MOCKUP)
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

        <div class="tka-subcard" style="padding:14px;margin-bottom:14px;display:flex;align-items:center;gap:14px;">
          <div style="position:relative;flex-shrink:0;">
            ${duelAvatarHTML(initialVal || host.name || "Player", "cyan", 64, { photoUrl: displayPhoto })}
          </div>
          <div style="flex:1;min-width:0;">
            <div style="font-size:12.5px;font-weight:800;color:#ffffff;">Main Profile Picture</div>
            <div style="font-size:11px;color:#a5b4fc;margin-top:2px;line-height:1.35;">
              ${displayPhoto ? "Synced from your profile" : "Using your profile initials"}
            </div>
            <button type="button" onclick="taskoraOpenMainProfileFromArena()" class="tka-btn tka-btn-ghost" style="min-height:34px;padding:6px 12px;font-size:11.5px;margin-top:8px;">
              <i class="fa-solid fa-camera" style="color:#38bdf8;"></i>
              <span>Edit Profile Picture</span>
            </button>
          </div>
        </div>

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

  /* SCREEN 1: HOME / LOBBY (MATCHING SCREEN 1 MOCKUP) */
  function renderLobbyView(mine, history) {
    const unclaimedWins = history.filter(
      ([, h]) => h.status === "completed" && h.winnerUid === uid && !h.members?.[uid]?.payoutApplied
    );

    const openPublicPreview = Object.entries(publicChallenges)
      .filter(([, ch]) => ch && ch.status === "open" && ch.createdBy !== uid)
      .slice(0, 2);

    return `
      <div style="display:flex;flex-direction:column;gap:14px;">
        <!-- HERO STAGE WITH FOCUS BATTLES WORDMARK & DUAL ARCADE BUTTONS -->
        <div class="tka-hero-stage">
          <div class="tka-hero-rays"></div>

          <div class="tka-arcade-logo-wrap">
            <div style="text-align:left;min-width:0;">
              <div style="margin-bottom:2px;">${miniCrownBadgeSVG()}</div>
              <div class="tka-arcade-wordmark">Focus<br/>Battles</div>
              <p style="font-size:12.5px;font-weight:700;color:#e0e7ff;margin:6px 0 0;line-height:1.3;">
                Challenge your friends,<br/>win together!
              </p>
            </div>
            ${heroChallengerEmblemSVG()}
          </div>

          <div style="position:relative;z-index:1;display:flex;flex-direction:column;gap:10px;">
            <button type="button" class="tka-btn tka-btn-gold" style="width:100%;font-size:15.5px;" onclick="taskoraSetArenaView('create')">
              ${crossedSwordsBadgeSVG(19, "#1C1305", "#1C1305")}
              <span>Create Battle</span>
            </button>

            <button type="button" class="tka-btn tka-btn-blue" style="width:100%;font-size:15.5px;" onclick="taskoraSetArenaView('find')">
              <i class="fa-solid fa-gamepad" style="font-size:16px;"></i>
              <span>Join Battle</span>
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

        <!-- ACTIVE BATTLES SECTION (MATCHING MOCKUP) -->
        <div>
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;">
            <span style="font-size:15px;font-weight:800;color:#ffffff;">Active Battles</span>
            <button type="button" onclick="taskoraSetArenaView('find')" style="background:transparent;border:none;color:#38bdf8;font-size:12px;font-weight:800;cursor:pointer;display:inline-flex;align-items:center;gap:4px;">
              <span>See All</span>
              <i class="fa-solid fa-chevron-right" style="font-size:10px;"></i>
            </button>
          </div>

          ${
            mine.length
              ? `<div style="display:flex;flex-direction:column;gap:9px;">
                  ${mine
                    .map(([code, ch]) => {
                      const me = ch.members?.[uid];
                      const opp = Object.values(ch.members || {}).find((m) => m.uid !== uid);
                      const isLive = ch.status === "active";
                      const goalMs = Number(ch.goalMinutes || 25) * 60000;
                      const remMs = ch.endsAt ? Math.max(0, Number(ch.endsAt) - nowMs()) : goalMs;
                      const memberCount = Object.keys(ch.members || {}).length;
                      return `
                        <div class="tka-active-match-card" onclick="taskoraOpenBet('${escJsAttr(code)}')">
                          <div style="display:flex;align-items:center;gap:10px;min-width:0;flex:1;">
                            <div style="width:38px;height:38px;border-radius:50%;background:rgba(56,189,248,0.16);border:1.5px solid rgba(56,189,248,0.45);color:#38bdf8;display:inline-flex;align-items:center;justify-content:center;font-size:16px;flex-shrink:0;">
                              <i class="fa-solid fa-stopwatch"></i>
                            </div>
                            <div style="min-width:0;">
                              <div style="font-size:13.5px;font-weight:800;color:#ffffff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(
                                ch.title || "Focus Timer"
                              )}</div>
                              <div style="font-size:11px;color:#a5b4fc;margin-top:2px;">
                                <i class="fa-solid fa-user-group" style="font-size:9.5px;margin-right:3px;"></i>${memberCount} players • ${
                        isLive ? fmt(remMs) : fmtMinutesLabel(ch.goalMinutes || 25)
                      }
                              </div>
                            </div>
                          </div>

                          <div style="display:flex;align-items:center;gap:8px;flex-shrink:0;">
                            <div style="display:inline-flex;align-items:center;">
                              ${duelAvatarHTML(me?.name || getMyDisplayName(), "cyan", 30, me || playerProfile)}
                              <span style="font-size:9px;font-weight:900;font-style:italic;color:#fbbf24;margin:0 -3px;z-index:2;text-shadow:0 1px 4px #000;">VS</span>
                              ${duelAvatarHTML(opp?.name || "?", "crimson", 30, opp)}
                            </div>
                            <span style="padding:6px 13px;border-radius:999px;background:linear-gradient(180deg, #8b5cf6 0%, #6d28d9 100%);color:#ffffff;font-size:11.5px;font-weight:800;box-shadow:0 4px 12px rgba(109,40,217,0.45);">
                              ${isLive ? "Open" : "Room"}
                            </span>
                          </div>
                        </div>
                      `;
                    })
                    .join("")}
                </div>`
              : openPublicPreview.length
              ? `<div style="display:flex;flex-direction:column;gap:9px;">
                  ${openPublicPreview
                    .map(([code, ch]) => `
                      <div class="tka-active-match-card" onclick="taskoraOpenJoinCode('${escJsAttr(code)}')">
                        <div style="display:flex;align-items:center;gap:10px;min-width:0;flex:1;">
                          <div style="width:38px;height:38px;border-radius:50%;background:rgba(56,189,248,0.16);border:1.5px solid rgba(56,189,248,0.45);color:#38bdf8;display:inline-flex;align-items:center;justify-content:center;font-size:16px;flex-shrink:0;">
                            <i class="fa-solid fa-stopwatch"></i>
                          </div>
                          <div style="min-width:0;">
                            <div style="font-size:13.5px;font-weight:800;color:#ffffff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(
                              ch.title || "Focus Timer"
                            )}</div>
                            <div style="font-size:11px;color:#a5b4fc;margin-top:2px;">
                              1 player • ${fmtMinutesLabel(ch.goalMinutes || 25)} • ${Number(ch.stake || 0)} pts
                            </div>
                          </div>
                        </div>
                        <div style="display:flex;align-items:center;gap:8px;flex-shrink:0;">
                          ${duelAvatarHTML(ch.creatorName || "Host", "crimson", 30, { photoUrl: ch.creatorPhotoUrl || ch.creatorAvatarUrl })}
                          <span style="padding:6px 14px;border-radius:999px;background:linear-gradient(180deg, #8b5cf6 0%, #6d28d9 100%);color:#ffffff;font-size:11.5px;font-weight:800;">
                            Join
                          </span>
                        </div>
                      </div>
                    `)
                    .join("")}
                </div>`
              : `
                <div class="tka-panel" style="padding:20px 16px;text-align:center;">
                  <div style="font-size:13px;font-weight:700;color:#e2e8f0;">No active focus battles yet</div>
                  <div style="font-size:11.5px;color:#a5b4fc;margin-top:4px;">Tap Create Battle or Join Battle above to start!</div>
                </div>
              `
          }
        </div>
      </div>
    `;
  }

  /* SCREEN 2: CREATE BATTLE (MATCHING SCREEN 2 MOCKUP) */
  function renderCreateView() {
    const isMini = createForm.mode === "minitasks";
    const goalMax = createForm.goalUnit === "hr" ? 24 : 1440;
    const deadlineMax = createForm.deadlineUnit === "hr" ? 24 : 1440;

    return `
      <div>
        <!-- TWO MODE SELECTOR CARDS -->
        <div class="tka-mode-grid">
          <button
            type="button"
            class="tka-mode-card ${!isMini ? "active" : ""}"
            onclick="taskoraSetCreateMode('timer')"
          >
            <div style="width:48px;height:48px;margin:0 auto 10px;border-radius:50%;background:rgba(56,189,248,0.18);border:1.5px solid rgba(56,189,248,0.55);color:#38bdf8;display:flex;align-items:center;justify-content:center;font-size:21px;box-shadow:0 0 16px rgba(56,189,248,0.28);">
              <i class="fa-solid fa-stopwatch"></i>
            </div>
            <div style="font-size:14px;font-weight:800;color:#ffffff;">Focus Timer</div>
            <div style="font-size:11px;color:#c4b5fd;margin-top:3px;">Complete the timer first!</div>
          </button>

          <button
            type="button"
            class="tka-mode-card ${isMini ? "active" : ""}"
            onclick="taskoraSetCreateMode('minitasks')"
          >
            <div style="width:48px;height:48px;margin:0 auto 10px;border-radius:14px;background:rgba(168,85,247,0.22);border:1.5px solid rgba(192,132,252,0.55);color:#e9d5ff;display:flex;align-items:center;justify-content:center;font-size:20px;box-shadow:0 0 16px rgba(168,85,247,0.28);">
              <i class="fa-solid fa-clipboard-check"></i>
            </div>
            <div style="font-size:14px;font-weight:800;color:#ffffff;">Focus Timer +<br/>Mini Tasks</div>
            <div style="font-size:11px;color:#c4b5fd;margin-top:3px;">Timer + your tasks!</div>
          </button>
        </div>

        ${isMini ? renderTaskSelectorUI(createForm, "create") : ""}

        <!-- BATTLE SETTINGS CARD -->
        <div style="font-size:14.5px;font-weight:800;color:#ffffff;margin-bottom:8px;">Battle Settings</div>
        <div class="tka-panel" style="padding:12px 16px;margin-bottom:16px;">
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
                <i class="fa-solid fa-trophy"></i>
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
                <div style="font-size:10px;color:#a5b4fc;">Main timer default: ${getPomoDefaults().work} min</div>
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
                style="width:58px;padding:7px 8px;border-radius:12px;background:rgba(11,9,34,0.9);border:1px solid rgba(139,92,246,0.34);color:#ffffff;font-size:13px;font-weight:800;text-align:center;outline:none;"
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
                style="width:58px;padding:7px 8px;border-radius:12px;background:rgba(11,9,34,0.9);border:1px solid rgba(139,92,246,0.34);color:#ffffff;font-size:13px;font-weight:800;text-align:center;outline:none;"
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

          <!-- Row 4: Visual Select Layout Thumbnails (Matching Screen 2 Mockup) -->
          <div style="padding-top:12px;">
            ${renderLayoutSelectorGrid(createForm.layout, "create")}
          </div>
        </div>

        <button id="tkaGenerateBattleBtn" type="button" class="tka-btn tka-btn-gold" style="width:100%;font-size:15.5px;" onclick="createTaskoraChallenge()">
          ${crossedSwordsBadgeSVG(19, "#1C1305", "#1C1305")}
          <span>Create Battle</span>
        </button>
      </div>
    `;
  }

  /* SCREEN 4: BATTLE ROOM / WAITING & READY MATCH VIEW (MATCHING SCREEN 4 MOCKUP) */
  function renderMatchView(ch) {
    const code = ch.code || activeCode;
    const members = Object.values(ch.members || {});
    const me = ch.members?.[uid];
    const opp = members.find((m) => m.uid !== uid);
    const goalMs = Number(ch.goalMinutes ?? ch.goal ?? 25) * 60000;
    const stakeValue = Number(ch.stake ?? 0);
    const isMini = getBattleMode(ch) === "minitasks";
    const layoutClass = `tka-layout-${getBattleLayoutMeta(ch.layout || createForm.layout).id}`;

    if (ch.status === "open" || ch.status === "ready") {
      const oppJoined = !!opp;
      return `
        <div class="tka-room-stage ${layoutClass}">
          <!-- Top Crown Badge -->
          <div style="display:flex;justify-content:flex-end;margin-bottom:4px;">
            ${miniCrownBadgeSVG()}
          </div>

          <!-- Cyan vs Crimson Duel Spotlight -->
          <div style="display:flex;align-items:center;justify-content:space-around;gap:10px;margin:6px 0 14px;">
            <div style="display:flex;flex-direction:column;align-items:center;gap:6px;flex:1;min-width:0;">
              ${duelAvatarHTML(me?.name || getMyDisplayName(), "cyan", 76, me || playerProfile)}
              <div style="font-size:14px;font-weight:800;color:#ffffff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%;">
                ${esc(me?.name || getMyDisplayName())}
              </div>
              <span style="display:inline-flex;align-items:center;gap:4px;font-size:11.5px;font-weight:800;color:#34d399;">
                Ready <i class="fa-solid fa-square-check"></i>
              </span>
            </div>

            <div class="tka-vs-bolt" style="font-size:32px;flex-shrink:0;">VS</div>

            <div style="display:flex;flex-direction:column;align-items:center;gap:6px;flex:1;min-width:0;">
              ${duelAvatarHTML(opp?.name || "?", "crimson", 76, opp)}
              <div style="font-size:14px;font-weight:800;color:#ffffff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%;">
                ${esc(opp?.name || "Waiting…")}
              </div>
              <span style="display:inline-flex;align-items:center;gap:4px;font-size:11.5px;font-weight:800;color:${oppJoined ? "#34d399" : "#fbbf24"};">
                ${oppJoined ? 'Ready <i class="fa-solid fa-square-check"></i>' : 'Waiting…'}
              </span>
            </div>
          </div>

          ${
            ch.status === "open"
              ? `
                <button type="button" class="tka-code-dashed-box" onclick="copyChallengeCode()" title="Tap to copy room code">
                  <span style="font-size:11.5px;font-weight:700;color:#93c5fd;">Code:</span>
                  <span class="tka-mono" style="font-size:24px;font-weight:900;letter-spacing:0.14em;color:#ffffff;">${esc(code)}</span>
                  <i class="fa-regular fa-copy" style="font-size:16px;color:#38bdf8;"></i>
                </button>
              `
              : `
                <div class="tka-neon-spinner"></div>
                <div style="font-size:13px;font-weight:800;color:#34d399;margin-bottom:12px;">Starting Focus Battle…</div>
              `
          }

          <!-- Battle Mode & Rules Summary Card (Matching Screen 4 Mockup) -->
          <div class="tka-subcard" style="padding:12px 14px;margin-bottom:16px;display:flex;align-items:center;gap:12px;text-align:left;">
            <div style="width:40px;height:40px;border-radius:12px;background:rgba(139,92,246,0.22);border:1px solid rgba(167,139,250,0.35);color:#c4b5fd;display:inline-flex;align-items:center;justify-content:center;font-size:18px;flex-shrink:0;">
              <i class="fa-solid fa-stopwatch"></i>
            </div>
            <div style="min-width:0;flex:1;">
              <div style="font-size:12.5px;font-weight:800;color:#ffffff;">
                Battle Mode: ${isMini ? "Focus Timer + Tasks" : "Focus Timer"}
              </div>
              <div class="tka-mono" style="font-size:11px;color:#cbd5e1;margin-top:2px;">
                Stake: ${stakeValue} pts &nbsp;|&nbsp; Goal: ${fmtMinutesLabel(ch.goalMinutes || 25)}
              </div>
              <div style="font-size:11px;color:#a5b4fc;margin-top:1px;">
                Deadline: ${fmtChallengeDeadline(ch)}
              </div>
            </div>
          </div>

          ${
            ch.status === "open" && ch.createdBy !== uid
              ? `<button type="button" class="tka-btn tka-btn-gold" style="width:100%;" onclick="taskoraOpenJoinCode('${escJsAttr(code)}')">
                  Join Battle (${stakeValue} pts)
                </button>`
              : me
              ? `<button type="button" class="tka-btn tka-btn-purple" style="width:100%;" onclick="taskoraLeaveChallenge('${escJsAttr(code)}')">
                  <i class="fa-solid fa-xmark"></i>
                  <span>Cancel Battle</span>
                </button>`
              : ""
          }
        </div>
      `;
    }

    const isWin = ch.status === "completed" && ch.winnerUid === uid;
    const isDraw = ch.status === "draw";
    const outcomeType = isWin ? "victory" : isDraw ? "draw" : "defeat";
    const claimed = !!me?.payoutApplied;
    const amount = stakeValue * 2;

    return `
      <div style="text-align:center;">
        ${victoryTrophyRibbonSVG(isWin ? "VICTORY!" : isDraw ? "BATTLE DRAW!" : "DEFEAT", outcomeType)}
        ${buildResultComparisonHTML(ch)}
        <div style="display:flex;flex-direction:column;gap:10px;margin-top:14px;">
          ${
            isWin && !claimed
              ? `<button type="button" class="tka-btn tka-btn-gold" style="width:100%;" onclick="taskoraClaimPrize()">
                  <i class="fa-solid fa-coins"></i> Claim +${amount} PTS
                </button>`
              : ""
          }
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
            <button type="button" class="tka-btn tka-btn-gold" style="width:100%;font-size:13.5px;" onclick="taskoraSetArenaView('history')">
              <i class="fa-solid fa-chart-simple"></i> History
            </button>
            <button type="button" class="tka-btn tka-btn-purple-outline" style="width:100%;font-size:13.5px;" onclick="taskoraBackToChallengeList()">
              <i class="fa-solid fa-house"></i> Back to Battles
            </button>
          </div>
        </div>
      </div>
    `;
  }

  /* SCREEN 3: JOIN BATTLE & OPEN BATTLES (MATCHING SCREEN 3 MOCKUP) */
  function renderFindView() {
    const rows = Object.entries(publicChallenges)
      .filter(([, ch]) => ch && ch.status === "open" && ch.createdBy !== uid)
      .sort((a, b) => (b[1].createdAt || 0) - (a[1].createdAt || 0));

    const myName = getMyDisplayName();

    return `
      <div style="display:flex;flex-direction:column;gap:14px;">
        <!-- VS DUEL HEADER BANNER (MATCHING SCREEN 3 MOCKUP) -->
        <div class="tka-vs-duel-banner">
          <div style="display:flex;align-items:center;justify-content:space-around;gap:12px;">
            <div style="display:flex;flex-direction:column;align-items:center;gap:6px;">
              ${duelAvatarHTML(myName, "cyan", 64, playerProfile)}
              <span style="font-size:11.5px;font-weight:800;color:#7dd3fc;">${esc(myName)}</span>
            </div>

            <div class="tka-vs-bolt" style="font-size:34px;">VS</div>

            <div style="display:flex;flex-direction:column;align-items:center;gap:6px;">
              ${duelAvatarHTML("?", "crimson", 64, null)}
              <span style="font-size:11.5px;font-weight:800;color:#fda4af;">Challenger</span>
            </div>
          </div>
        </div>

        <!-- ENTER BATTLE CODE CARD -->
        <div class="tka-panel" style="padding:16px;text-align:center;">
          <div style="font-size:13px;font-weight:800;color:#e0e7ff;margin-bottom:10px;">Enter Battle Code</div>

          <div style="position:relative;margin-bottom:12px;">
            <input
              id="tkaQuickCodeInput"
              type="text"
              maxlength="6"
              value="${esc(joinInputCode)}"
              oninput="this.value=this.value.toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,6)"
              placeholder="7F3K9"
              class="tka-input tka-mono"
              style="font-size:22px;font-weight:900;letter-spacing:0.2em;text-align:center;text-transform:uppercase;padding:12px 42px;"
            />
            <button
              type="button"
              onclick="taskoraPasteBattleCode()"
              title="Paste Code"
              style="position:absolute;right:10px;top:50%;transform:translateY(-50%);background:transparent;border:none;color:#93c5fd;font-size:16px;cursor:pointer;padding:6px;"
            >
              <i class="fa-regular fa-paste"></i>
            </button>
          </div>

          <button
            type="button"
            onclick="taskoraOpenJoinCode(document.getElementById('tkaQuickCodeInput').value)"
            class="tka-btn tka-btn-purple"
            style="width:100%;font-size:15px;"
          >
            <i class="fa-solid fa-user-group"></i>
            <span>Join Battle</span>
          </button>
        </div>

        <!-- BATTLE RULES CARD (MATCHING SCREEN 3 MOCKUP) -->
        <div class="tka-subcard" style="padding:13px 16px;text-align:center;">
          <div style="font-size:13px;font-weight:800;color:#ffffff;margin-bottom:6px;">Battle Rules</div>
          <div style="font-size:12px;color:#cbd5e1;line-height:1.55;">
            <div>• Complete the focus goal first</div>
            <div>• Higher points win!</div>
          </div>
        </div>

        <!-- OPEN PUBLIC BATTLES -->
        <div style="display:flex;align-items:center;justify-content:space-between;margin-top:2px;">
          <span style="font-size:14.5px;font-weight:800;color:#ffffff;">Open Battles</span>
          <button type="button" onclick="taskoraRefreshPublicChallenges()" class="tka-icon-btn" style="width:30px;height:30px;" aria-label="Refresh">
            <i class="fa-solid fa-rotate" style="font-size:11px;"></i>
          </button>
        </div>

        ${
          rows.length
            ? rows
                .map(([code, ch]) => {
                  const isMini = getBattleMode(ch) === "minitasks";
                  return `
                    <div class="tka-panel" style="padding:13px 15px;display:flex;align-items:center;justify-content:space-between;gap:12px;">
                      <div style="display:flex;align-items:center;gap:11px;min-width:0;">
                        ${duelAvatarHTML(ch.creatorName || "Host", "crimson", 46, { photoUrl: ch.creatorPhotoUrl || ch.creatorAvatarUrl })}
                        <div style="min-width:0;">
                          <div style="font-size:13.5px;font-weight:800;color:#ffffff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(ch.title || "Focus Battle")}</div>
                          <div style="font-size:11px;color:#c4b5fd;margin-top:2px;">
                            ${esc(ch.creatorName || "Player")} · ${isMini ? "Timer + Tasks" : "Focus Timer"}
                          </div>
                          <div class="tka-mono" style="font-size:11px;font-weight:800;color:#fbbf24;margin-top:2px;">
                            ${Number(ch.stake || 0)} pts · ${fmtMinutesLabel(ch.goalMinutes || 25)}
                          </div>
                        </div>
                      </div>
                      <button type="button" class="tka-btn tka-btn-gold" style="min-height:36px;padding:7px 15px;font-size:12px;flex-shrink:0;" onclick="taskoraOpenJoinCode('${escJsAttr(code)}')">
                        Join
                      </button>
                    </div>
                  `;
                })
                .join("")
            : `
              <div class="tka-panel" style="padding:22px 16px;text-align:center;">
                <div style="font-size:13px;font-weight:800;color:#e2e8f0;">No public battles waiting</div>
                <p style="font-size:11.5px;color:#a5b4fc;margin:5px 0 12px;">Create a room and share your 6-character code!</p>
                <button type="button" class="tka-btn tka-btn-gold" style="min-height:42px;" onclick="taskoraSetArenaView('create')">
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
          ${renderLayoutSelectorGrid(joinTaskForm.layout, "join")}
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
          class="tka-btn tka-btn-purple"
          style="width:100%;"
          onclick="joinTaskoraChallenge(document.getElementById('challengeJoinCode').value)"
        >
          <i class="fa-solid fa-user-group"></i>
          <span>Join Battle${p ? ` (${p.stake} pts)` : ""}</span>
        </button>
      </div>
    `;
  }

  /* SCREEN 9: BATTLE HISTORY (MATCHING SCREEN 9 MOCKUP) */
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
                    const stake = Number(h.stake || 0);
                    const deltaLabel = isWin ? `+${stake * 2} pts` : isLoss ? `-${stake} pts` : "0 pts";
                    const deltaColor = isWin ? "#34d399" : isLoss ? "#fb7185" : "#94a3b8";
                    const isOpen = expandedHistoryCode === code;
                    const opp = Object.values(h.members || {}).find((m) => m.uid !== uid);
                    const myRes = h.results?.[uid];
                    const oppRes = opp ? h.results?.[opp.uid] : null;

                    return `
                      <div class="tka-panel" style="overflow:hidden;">
                        <button type="button" onclick="taskoraToggleHistoryRow('${escJsAttr(code)}')" style="width:100%;padding:13px 15px;background:transparent;border:none;display:flex;align-items:center;justify-content:space-between;gap:10px;cursor:pointer;text-align:left;">
                          <div style="display:flex;align-items:center;gap:11px;min-width:0;">
                            <div style="width:40px;height:40px;border-radius:12px;background:${
                              isWin
                                ? "rgba(251,191,36,0.18)"
                                : isLoss
                                ? "rgba(244,63,94,0.18)"
                                : "rgba(139,92,246,0.2)"
                            };border:1px solid ${
                              isWin
                                ? "rgba(251,191,36,0.4)"
                                : isLoss
                                ? "rgba(244,63,94,0.4)"
                                : "rgba(139,92,246,0.35)"
                            };display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;font-size:17px;color:${
                              isWin ? "#fbbf24" : isLoss ? "#fb7185" : "#c4b5fd"
                            };">
                              <i class="fa-solid ${isWin ? "fa-trophy" : isLoss ? "fa-xmark" : "fa-handshake"}"></i>
                            </div>
                            <div style="min-width:0;">
                              <div style="font-size:13.5px;font-weight:800;color:#ffffff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
                                VS &nbsp;${esc(opp?.name || "Rival")}
                              </div>
                              <div style="font-size:11px;color:#a5b4fc;margin-top:2px;">
                                ${isMini ? "Timer + Tasks" : "Focus Timer"} • ${fmtMinutesLabel(h.goalMinutes || 25)}
                              </div>
                            </div>
                          </div>

                          <div style="text-align:right;flex-shrink:0;">
                            <div class="tka-mono" style="font-size:13px;font-weight:800;color:${deltaColor};">
                              ${deltaLabel}
                            </div>
                            <div style="font-size:10.5px;color:#94a3b8;margin-top:2px;">
                              ${fmtHistoryDate(h.endedAt || h.createdAt)}
                            </div>
                          </div>
                        </button>

                        ${
                          isOpen
                            ? `
                          <div style="padding:10px 15px 13px;border-top:1px solid rgba(255,255,255,0.08);font-size:11.5px;color:#cbd5e1;display:flex;align-items:center;justify-content:space-between;gap:8px;">
                            <span>${esc(h.title || "Focus Battle")} · ${
                                myRes && oppRes
                                  ? `${fmtScoreNum(myRes.totalBattleScore)} vs ${fmtScoreNum(oppRes.totalBattleScore)} pts`
                                  : fmtMinutesLabel(h.goalMinutes || 25)
                              }</span>
                            <span class="tka-mono" style="color:#fbbf24;">Stake: ${stake} pts</span>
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

  /* SCREEN 6, 7, 8: VICTORY / DEFEAT / DRAW RESULT COMPARISON */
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

    if (isWin) {
      return `
        <div style="display:flex;flex-direction:column;align-items:center;gap:8px;padding:6px 8px;">
          <div style="display:inline-flex;align-items:center;gap:10px;padding:7px 16px;border-radius:999px;background:rgba(16,13,48,0.88);border:1px solid rgba(56,189,248,0.4);">
            ${duelAvatarHTML(myName, "cyan", 42, meRes || me || playerProfile, true)}
            <span style="font-size:15px;font-weight:800;color:#ffffff;">${esc(myName)}</span>
          </div>

          <div class="tka-mono" style="font-size:28px;font-weight:900;color:#fde047;display:inline-flex;align-items:center;gap:8px;margin-top:4px;">
            <i class="fa-solid fa-coins" style="color:#fbbf24;font-size:22px;"></i>
            <span>+${stake * 2} pts</span>
          </div>

          <div class="tka-subcard" style="width:100%;padding:10px 14px;display:flex;align-items:center;justify-content:space-between;font-size:12px;margin-top:4px;">
            <span style="color:#7dd3fc;font-weight:800;">You: ${fmtScoreNum(myTotalPts)} pts</span>
            <span style="color:#fda4af;font-weight:800;">${esc(oppName)}: ${fmtScoreNum(oppTotalPts)} pts</span>
          </div>
        </div>
      `;
    }

    if (oppWon) {
      return `
        <div style="display:flex;flex-direction:column;align-items:center;gap:8px;padding:6px 8px;">
          <div style="display:flex;align-items:center;justify-content:space-around;width:100%;gap:10px;">
            <div style="display:flex;flex-direction:column;align-items:center;gap:5px;flex:1;min-width:0;">
              ${duelAvatarHTML(myName, "cyan", 64, meRes || me || playerProfile)}
              <span style="font-size:13px;font-weight:800;color:#ffffff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%;">${esc(myName)}</span>
              <span class="tka-mono" style="font-size:24px;font-weight:900;color:#fb7185;">-${stake} pts</span>
              <span class="tka-mono" style="font-size:11px;color:#cbd5e1;">${fmtScoreNum(myTotalPts)} pts</span>
            </div>

            <div style="display:flex;flex-direction:column;align-items:center;gap:5px;flex:1;min-width:0;">
              ${duelAvatarHTML(oppName, "crimson", 64, oppRes || opp, true)}
              <span style="font-size:13px;font-weight:800;color:#ffffff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%;">${esc(oppName)}</span>
              <span style="font-size:12px;font-weight:800;color:#fbbf24;">Victory</span>
              <span class="tka-mono" style="font-size:11px;color:#cbd5e1;">${fmtScoreNum(oppTotalPts)} pts</span>
            </div>
          </div>
        </div>
      `;
    }

    return `
      <div style="display:flex;align-items:center;justify-content:space-around;gap:12px;padding:10px 8px;">
        <div style="display:flex;flex-direction:column;align-items:center;gap:5px;flex:1;min-width:0;">
          ${duelAvatarHTML(myName, "cyan", 64, meRes || me || playerProfile)}
          <div style="font-size:13px;font-weight:800;color:#ffffff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%;">${esc(myName)}</div>
          <div class="tka-mono" style="font-size:18px;font-weight:900;color:#ffffff;">${fmtScoreNum(myTotalPts)} pts</div>
        </div>

        <div class="tka-vs-bolt" style="font-size:24px;">VS</div>

        <div style="display:flex;flex-direction:column;align-items:center;gap:5px;flex:1;min-width:0;">
          ${duelAvatarHTML(oppName, "crimson", 64, oppRes || opp)}
          <div style="font-size:13px;font-weight:800;color:#ffffff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%;">${esc(oppName)}</div>
          <div class="tka-mono" style="font-size:18px;font-weight:900;color:#ffffff;">${fmtScoreNum(oppTotalPts)} pts</div>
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
      createMode: createForm.mode,
      createLayout: createForm.layout,
      createStake: createForm.stake,
      createGoalVal: createForm.goalValue,
      createGoalUnit: createForm.goalUnit,
      createDeadVal: createForm.deadlineValue,
      createDeadUnit: createForm.deadlineUnit,
      createProj: createForm.projectId,
      createTask: createForm.mainTaskId,
      createMinis: createForm.selectedMiniTaskIds.join(","),
      joinLayout: joinTaskForm.layout,
      joinProj: joinTaskForm.projectId,
      joinTask: joinTaskForm.mainTaskId,
      joinMinis: joinTaskForm.selectedMiniTaskIds.join(","),
      fullHist: !!window.taskoraFullHistory,
      mineKeys,
      pubKeys,
    });
  }

  function updateArenaHeaderTitle(activeCh) {
    const leftBox = $("tkaTopbarLeft");
    const balEl = $("tkaHeaderBalance");
    const topAv = $("tkaTopProfileAvatar");
    const fullArena = $("tkaFullArena");

    if (fullArena) {
      BATTLE_LAYOUTS.forEach((l) => fullArena.classList.remove(`tka-theme-${l.id}`));
      const selectedTheme = getBattleLayoutMeta(activeCh?.layout || createForm.layout).id;
      fullArena.classList.add(`tka-theme-${selectedTheme}`);
    }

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
          ? activeCh.status === "open" || activeCh.status === "ready"
            ? "Battle Room"
            : activeCh.title || "Challenge"
          : currentView === "create"
          ? "Create Battle"
          : currentView === "find"
          ? "Join Battle"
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

  window.taskoraPasteBattleCode = async () => {
    try {
      if (navigator.clipboard && navigator.clipboard.readText) {
        const clip = await navigator.clipboard.readText();
        const cleaned = String(clip || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
        if (cleaned) {
          joinInputCode = cleaned;
          const inp = $("tkaQuickCodeInput");
          if (inp) inp.value = cleaned;
          playTacticalSfx("click");
          notifyToast("Code pasted: " + cleaned, "success");
          return;
        }
      }
    } catch (_) {}
    $("tkaQuickCodeInput")?.focus();
  };

  /* ==========================================================================
     NAVIGATION & NOTIFICATION HOOKS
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

  window.taskoraSelectBattleProject = (prefix, projectId) => {
    const formObj = prefix === "join" ? joinTaskForm : createForm;
    formObj.projectId = String(projectId || "");
    formObj.mainTaskId = "";
    formObj.selectedMiniTaskIds = [];
    openCustomDropdown = null;
    syncTaskSelectionForm(formObj);
    render(true);
  };
  window.taskoraSelectBattleProject_create = (projectId) => window.taskoraSelectBattleProject("create", projectId);
  window.taskoraSelectBattleProject_join = (projectId) => window.taskoraSelectBattleProject("join", projectId);

  window.taskoraSelectBattleMainTask = (prefix, mainTaskId) => {
    const formObj = prefix === "join" ? joinTaskForm : createForm;
    formObj.mainTaskId = String(mainTaskId || "");
    formObj.selectedMiniTaskIds = [];
    openCustomDropdown = null;
    syncTaskSelectionForm(formObj);
    render(true);
  };
  window.taskoraSelectBattleMainTask_create = (mainTaskId) => window.taskoraSelectBattleMainTask("create", mainTaskId);
  window.taskoraSelectBattleMainTask_join = (mainTaskId) => window.taskoraSelectBattleMainTask("join", mainTaskId);

  window.taskoraToggleBattleMiniTask = (prefix, miniTaskId) => {
    const formObj = prefix === "join" ? joinTaskForm : createForm;
    const idStr = String(miniTaskId || "");
    const set = new Set(formObj.selectedMiniTaskIds || []);
    if (set.has(idStr)) set.delete(idStr);
    else set.add(idStr);
    formObj.selectedMiniTaskIds = Array.from(set);
    render(true);
  };

  window.taskoraSelectAllMiniTasks = (prefix) => {
    const formObj = prefix === "join" ? joinTaskForm : createForm;
    const { availableMiniTasks } = syncTaskSelectionForm(formObj);
    if ((formObj.selectedMiniTaskIds || []).length === availableMiniTasks.length) {
      formObj.selectedMiniTaskIds = [];
    } else {
      formObj.selectedMiniTaskIds = availableMiniTasks.map((m) => m.id);
    }
    render(true);
  };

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
    const fullArena = $("tkaFullArena");
    const timerScreen = $("battleTimerScreen");
    const wasTimerOpen = timerScreen?.classList.contains("active");

    if (fullArena) fullArena.style.display = "none";
    if (timerScreen && wasTimerOpen) timerScreen.style.display = "none";
    document.body.classList.remove("tka-no-scroll");

    if (typeof window.openSettingsModal === "function") {
      window.openSettingsModal("rules");
    }

    const restoreArena = () => {
      if (fullArena) fullArena.style.display = "";
      if (timerScreen && wasTimerOpen) timerScreen.style.display = "";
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
     ========================================================================== */

  const battleEphemeralTasks = {};
  const breakCommitPending = new Set();

  function getLocalSavedWorkSec(code) {
    try {
      const v = Number(localStorage.getItem("taskora_battle_saved_sec_" + code) || 0);
      return Number.isFinite(v) && v > 0 ? Math.round(v) : 0;
    } catch (_) {
      return 0;
    }
  }

  function setLocalSavedWorkSec(code, sec) {
    try {
      if (!code) return;
      if (sec && Number(sec) > 0) {
        localStorage.setItem("taskora_battle_saved_sec_" + code, String(Math.round(Number(sec))));
      } else {
        localStorage.removeItem("taskora_battle_saved_sec_" + code);
      }
    } catch (_) {}
  }

  function cleanupEphemeralBattleTask(code) {
    if (code) {
      delete battleEphemeralTasks[code];
      setLocalSavedWorkSec(code, null);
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

    let task = battleEphemeralTasks[code];
    const defaults = getPomoDefaults();
    const goalMin = Math.max(1, Number(ch.goalMinutes ?? ch.goal ?? defaults.work));
    const me = ch.members?.[uid];
    if (!task) {
      const effectiveWork = Math.min(defaults.work, goalMin);
      const savedSec = Number(me?.savedWorkRemainingSec || getLocalSavedWorkSec(code) || 0);
      const initialPhase = me?.phase === "short" || me?.phase === "long" ? me.phase : "work";
      const initialRem =
        initialPhase === "short"
          ? defaults.short * 60
          : initialPhase === "long"
          ? defaults.long * 60
          : savedSec > 0
          ? savedSec
          : effectiveWork * 60;
      task = {
        id: taskId,
        title: ch.title || "Focus Battle",
        focus: {
          workMin: effectiveWork,
          shortMin: defaults.short,
          longMin: defaults.long,
          longEvery: defaults.every,
          phase: initialPhase,
          sessionCount: 0,
          remainingSec: initialRem,
          savedWorkRemainingSec: savedSec > 0 ? savedSec : null,
          totalFocusSec: 0,
          completedPomodoros: 0,
        },
      };
      battleEphemeralTasks[code] = task;
    }
    if (!task.focus.savedWorkRemainingSec) {
      const fallbackSaved = Number(me?.savedWorkRemainingSec || getLocalSavedWorkSec(code) || 0);
      if (fallbackSaved > 0) task.focus.savedWorkRemainingSec = fallbackSaved;
    }
    const effectiveWork = getEffectiveWorkMinutes(ch, task);
    if (task.focus.workMin !== effectiveWork) {
      task.focus.workMin = effectiveWork;
      if (task.focus.phase === "work" && task.focus.remainingSec > effectiveWork * 60) {
        task.focus.remainingSec = effectiveWork * 60;
      }
    }
    if (task.focus.shortMin !== defaults.short) {
      task.focus.shortMin = defaults.short;
      if (task.focus.phase === "short" && !appState.focusTimer?.running) {
        task.focus.remainingSec = defaults.short * 60;
      }
    }
    if (task.focus.longMin !== defaults.long) {
      task.focus.longMin = defaults.long;
      if (task.focus.phase === "long" && !appState.focusTimer?.running) {
        task.focus.remainingSec = defaults.long * 60;
      }
    }
    if (task.focus.longEvery !== defaults.every) {
      task.focus.longEvery = defaults.every;
    }
    if (!appState.focusTimer || appState.focusTimer.taskId !== taskId) {
      appState.focusTimer = {
        taskId,
        running: false,
        endAt: null,
        phaseEndAt: null,
        lastTickAt: null,
      };
    }
    return { app: appState, task, timer: appState.focusTimer };
  }

  async function commitWorkToBreakInDb(code, ch, expiredAt, nextPhase) {
    if (!db || !uid || !code || !ch || breakCommitPending.has(code)) return;
    const me = ch.members?.[uid];
    if (!me || !me.runningSince) return;
    breakCommitPending.add(code);
    try {
      const goalMs = Number(ch.goalMinutes ?? ch.goal ?? 25) * 60000;
      const isMini = getBattleMode(ch) === "minitasks";
      const stopTs = Math.min(nowMs(), Math.max(Number(me.runningSince), Number(expiredAt) || nowMs()));
      await runSafeTransaction(ref(db, "challenges/" + code + "/members/" + uid), (cur) => {
        if (!cur || !cur.runningSince) return;
        const delta = Math.max(0, stopTs - Number(cur.runningSince));
        const nextMs = Math.min(goalMs, Number(cur.elapsedMs || 0) + delta);
        const done = nextMs >= goalMs;
        const scoreObj = computeBattleScore(nextMs, Number(cur.completedMiniTasksCount || 0), isMini, done);
        cur.elapsedMs = nextMs;
        cur.runningSince = null;
        cur.savedWorkRemainingSec = null;
        cur.phase = done ? "work" : nextPhase || "short";
        cur.stage = done ? "completed" : "break";
        if (done) cur.finishedAt = stopTs;
        cur.battleScore = scoreObj.totalPoints;
        return cur;
      });
      setLocalSavedWorkSec(code, null);
      await checkBattleCompletionOrDeadline(code, allChallenges[code] || ch);
    } catch (e) {
      console.warn("[Taskora break commit]", e);
    } finally {
      breakCommitPending.delete(code);
    }
  }

  function advanceBattlePomodoroPhase(task, timer, ch, now = nowMs()) {
    const f = task.focus;
    const defaults = getPomoDefaults();
    const workMin = getEffectiveWorkMinutes(ch, task);
    const shortMin = Math.max(1, Number(f.shortMin || defaults.short));
    const longMin = Math.max(1, Number(f.longMin || defaults.long));
    const longEvery = Math.max(1, Number(f.longEvery || defaults.every));

    if (f.phase === "work") {
      f.sessionCount = (Number(f.sessionCount) || 0) + 1;
      f.completedPomodoros = (Number(f.completedPomodoros) || 0) + 1;
      f.savedWorkRemainingSec = null;
      if (f.sessionCount % longEvery === 0) {
        f.phase = "long";
        f.remainingSec = longMin * 60;
      } else {
        f.phase = "short";
        f.remainingSec = shortMin * 60;
      }
    } else {
      f.phase = "work";
      const savedSec = Number(f.savedWorkRemainingSec || 0);
      if (savedSec > 0) {
        f.remainingSec = savedSec;
        f.savedWorkRemainingSec = null;
      } else {
        f.remainingSec = workMin * 60;
      }
    }
    timer.phaseEndAt = timer.running ? now + f.remainingSec * 1000 : null;
    timer.endAt = timer.phaseEndAt;
  }

  function tickBattlePomodoro(code, ch, me) {
    const ctx = ensureBattlePomodoro(code, ch);
    if (!ctx) return null;
    const { task, timer } = ctx;
    const f = task.focus;
    const now = nowMs();
    const isBreakPhase = f.phase === "short" || f.phase === "long";

    if (!isBreakPhase) {
      if (me?.runningSince) {
        timer.running = true;
        if (!timer.phaseEndAt) {
          timer.phaseEndAt = now + Math.max(1, Number(f.remainingSec || 1)) * 1000;
          timer.endAt = timer.phaseEndAt;
        }
      } else {
        timer.running = false;
        timer.phaseEndAt = null;
        timer.endAt = null;
      }
    } else if (timer.running && !timer.phaseEndAt) {
      timer.phaseEndAt = now + Math.max(1, Number(f.remainingSec || 1)) * 1000;
      timer.endAt = timer.phaseEndAt;
    }

    if (timer.running && timer.phaseEndAt) {
      let guard = 0;
      let workExpiredAt = null;
      let endedBreakToWork = false;
      while (timer.phaseEndAt <= now && guard < 12) {
        guard += 1;
        const wasWork = f.phase === "work";
        if (wasWork) {
          f.totalFocusSec = (Number(f.totalFocusSec) || 0) + getEffectiveWorkMinutes(ch, task) * 60;
          if (!workExpiredAt) workExpiredAt = timer.phaseEndAt;
        } else if (!f.savedWorkRemainingSec) {
          const savedFromDb = Number(me?.savedWorkRemainingSec || getLocalSavedWorkSec(code) || 0);
          if (savedFromDb > 0) f.savedWorkRemainingSec = savedFromDb;
        }
        const expiredAt = timer.phaseEndAt;
        advanceBattlePomodoroPhase(task, timer, ch, expiredAt);
        if (!wasWork && f.phase === "work") {
          const goalMs = Number(ch.goalMinutes ?? ch.goal ?? 25) * 60000;
          const remGoalSec = Math.max(1, Math.ceil(Math.max(1000, goalMs - getValidElapsedMs(me, goalMs)) / 1000));
          f.remainingSec = Math.min(Math.max(1, Number(f.remainingSec || 1)), remGoalSec);
          endedBreakToWork = true;
          timer.running = true;
          timer.phaseEndAt = now + f.remainingSec * 1000;
          timer.endAt = timer.phaseEndAt;
          break;
        }
      }
      if (timer.running && timer.phaseEndAt) {
        f.remainingSec = Math.max(0, Math.ceil((timer.phaseEndAt - now) / 1000));
      }
      if (workExpiredAt && me?.runningSince) {
        triggerMainTimerFeedback("break_start");
        commitWorkToBreakInDb(code, ch, workExpiredAt, f.phase);
      } else if (endedBreakToWork && db && uid) {
        setLocalSavedWorkSec(code, null);
        update(ref(db, "challenges/" + code + "/members/" + uid), {
          runningSince: now,
          phase: "work",
          stage: "in_progress",
          savedWorkRemainingSec: null,
        }).catch(() => {});
        triggerMainTimerFeedback("resume");
        notifyToast("Break finished! Resuming your focus timer.", "success");
      }
    }
    return ctx;
  }

  window.taskoraToggleBattleChecklistItem = async (miniTaskId) => {
    const ch = activeCode ? allChallenges[activeCode] : null;
    if (!ch || ch.status !== "active" || getBattleMode(ch) !== "minitasks") return;
    const code = activeCode;
    const idStr = String(miniTaskId || "");
    if (!idStr) return;

    const priv = myPrivateSelections[code];
    if (!priv || !Array.isArray(priv.miniTasks)) {
      showError("Your private tasks are still loading.");
      return;
    }

    const idx = priv.miniTasks.findIndex((m) => String(m.id) === idStr);
    if (idx === -1) return;

    const nowCompleted = !priv.miniTasks[idx].completed;
    const nextTasks = priv.miniTasks.map((m, i) =>
      i === idx
        ? {
            ...m,
            completed: nowCompleted,
            completedAt: nowCompleted ? nowMs() : null,
          }
        : m
    );

    const uniqueDone = new Set(nextTasks.filter((m) => m.completed).map((m) => String(m.id)));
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

      syncMiniTaskCompletionToMainTaskora(priv.mainTaskId, idStr, nowCompleted);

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
    const ch = activeCode ? allChallenges[activeCode] : null;
    if (ch && ch.status === "active") {
      window.taskoraBackToChallengeList();
      return;
    }
    $("battleTimerScreen")?.classList.remove("active");
    syncBodyScrollLock();
  };

  window.taskoraToggleBattleTimer = async () => {
    const ch = activeCode ? allChallenges[activeCode] : null;
    if (!ch || ch.status !== "active") {
      showError("Battle is not active.");
      return;
    }
    const me = ch.members?.[uid];
    if (!me) return;
    if (me.finishedAt) {
      notifyToast("You have already completed your focus goal.", "info");
      return;
    }

    const ctx = ensureBattlePomodoro(activeCode, ch);
    if (!ctx) return;
    const { task, timer } = ctx;
    const f = task.focus;
    const isBreakPhase = f.phase === "short" || f.phase === "long";
    const now = nowMs();

    if (isBreakPhase) {
      if (timer.running) {
        f.remainingSec = Math.max(1, Math.ceil((timer.phaseEndAt - now) / 1000));
        timer.running = false;
        timer.phaseEndAt = null;
        timer.endAt = null;
        triggerMainTimerFeedback("pause");
      } else {
        timer.running = true;
        timer.phaseEndAt = now + Math.max(1, Number(f.remainingSec || 1)) * 1000;
        timer.endAt = timer.phaseEndAt;
        triggerMainTimerFeedback("resume");
      }
      updateBattleTimerUI();
      return;
    }

    const goalMs = Number(ch.goalMinutes ?? ch.goal ?? 25) * 60000;
    const isMini = getBattleMode(ch) === "minitasks";

    try {
      if (me.runningSince) {
        // PAUSE FOCUS
        const curRemSec = timer.phaseEndAt
          ? Math.max(1, Math.ceil((timer.phaseEndAt - now) / 1000))
          : Math.max(1, Number(f.remainingSec || 1));
        f.remainingSec = curRemSec;
        timer.running = false;
        timer.phaseEndAt = null;
        timer.endAt = null;

        await runSafeTransaction(ref(db, "challenges/" + activeCode + "/members/" + uid), (cur) => {
          if (!cur || !cur.runningSince) return;
          const delta = Math.max(0, now - Number(cur.runningSince));
          const nextMs = Math.min(goalMs, Number(cur.elapsedMs || 0) + delta);
          const done = nextMs >= goalMs;
          const scoreObj = computeBattleScore(nextMs, Number(cur.completedMiniTasksCount || 0), isMini, done);
          cur.elapsedMs = nextMs;
          cur.runningSince = null;
          cur.phase = "work";
          cur.stage = done ? "completed" : "paused";
          if (done) cur.finishedAt = now;
          cur.battleScore = scoreObj.totalPoints;
          return cur;
        });
        triggerMainTimerFeedback("pause");
        await checkBattleCompletionOrDeadline(activeCode, allChallenges[activeCode] || ch);
      } else {
        // START OR RESUME FOCUS
        const isFirstStart = Number(me.elapsedMs || 0) === 0 && !me.savedWorkRemainingSec;
        const remGoalSec = Math.max(1, Math.ceil(Math.max(1000, goalMs - getValidElapsedMs(me, goalMs)) / 1000));
        const savedSec = Number(me.savedWorkRemainingSec || f.savedWorkRemainingSec || getLocalSavedWorkSec(activeCode) || 0);
        const startSec = savedSec > 0 ? Math.min(savedSec, remGoalSec) : Math.min(Math.max(1, Number(f.remainingSec || getEffectiveWorkMinutes(ch, task) * 60)), remGoalSec);
        f.remainingSec = startSec;
        f.savedWorkRemainingSec = null;
        setLocalSavedWorkSec(activeCode, null);

        timer.running = true;
        timer.phaseEndAt = now + startSec * 1000;
        timer.endAt = timer.phaseEndAt;

        await runSafeTransaction(ref(db, "challenges/" + activeCode + "/members/" + uid), (cur) => {
          if (!cur || cur.runningSince || cur.finishedAt) return;
          cur.runningSince = now;
          cur.phase = "work";
          cur.stage = "in_progress";
          cur.savedWorkRemainingSec = null;
          return cur;
        });
        triggerMainTimerFeedback(isFirstStart ? "start" : "resume");
      }
      updateBattleTimerUI();
    } catch (e) {
      showError(permHint(e));
    }
  };

  window.taskoraBattleSkip = async () => {
    const ch = activeCode ? allChallenges[activeCode] : null;
    if (!ch || ch.status !== "active") return;
    const me = ch.members?.[uid];
    if (!me || me.finishedAt) return;

    const ctx = ensureBattlePomodoro(activeCode, ch);
    if (!ctx) return;
    const { task, timer } = ctx;
    const f = task.focus;
    const now = nowMs();
    const goalMs = Number(ch.goalMinutes ?? ch.goal ?? 25) * 60000;
    const isMini = getBattleMode(ch) === "minitasks";

    if (f.phase === "work") {
      // Save exact stopped focus remaining seconds before entering Break
      const stoppedSec = timer.phaseEndAt
        ? Math.max(1, Math.ceil((timer.phaseEndAt - now) / 1000))
        : Math.max(1, Number(f.remainingSec || getEffectiveWorkMinutes(ch, task) * 60));

      f.savedWorkRemainingSec = stoppedSec;
      setLocalSavedWorkSec(activeCode, stoppedSec);
      f.sessionCount = (Number(f.sessionCount) || 0) + 1;
      const defaults = getPomoDefaults();
      const isLong = f.sessionCount % Math.max(1, Number(f.longEvery || defaults.every)) === 0;
      f.phase = isLong ? "long" : "short";
      f.remainingSec = (isLong ? defaults.long : defaults.short) * 60;
      timer.running = true;
      timer.phaseEndAt = now + f.remainingSec * 1000;
      timer.endAt = timer.phaseEndAt;

      try {
        await runSafeTransaction(ref(db, "challenges/" + activeCode + "/members/" + uid), (cur) => {
          if (!cur || cur.finishedAt) return;
          const delta = cur.runningSince ? Math.max(0, now - Number(cur.runningSince)) : 0;
          const nextMs = Math.min(goalMs, Number(cur.elapsedMs || 0) + delta);
          const done = nextMs >= goalMs;
          const scoreObj = computeBattleScore(nextMs, Number(cur.completedMiniTasksCount || 0), isMini, done);
          cur.elapsedMs = nextMs;
          cur.runningSince = null;
          cur.savedWorkRemainingSec = done ? null : stoppedSec;
          cur.phase = done ? "work" : f.phase;
          cur.stage = done ? "completed" : "break";
          if (done) cur.finishedAt = now;
          cur.battleScore = scoreObj.totalPoints;
          return cur;
        });
        triggerMainTimerFeedback("break_start");
        notifyToast(`Break started! Focus paused at ${fmt(stoppedSec * 1000)}.`, "info");
        await checkBattleCompletionOrDeadline(activeCode, allChallenges[activeCode] || ch);
      } catch (e) {
        showError(permHint(e));
      }
    } else {
      // End break early & automatically resume focus timer from where user stopped
      const remGoalSec = Math.max(1, Math.ceil(Math.max(1000, goalMs - getValidElapsedMs(me, goalMs)) / 1000));
      const savedSec = Number(f.savedWorkRemainingSec || me.savedWorkRemainingSec || getLocalSavedWorkSec(activeCode) || 0);
      const resumeSec = savedSec > 0 ? Math.min(savedSec, remGoalSec) : Math.min(getEffectiveWorkMinutes(ch, task) * 60, remGoalSec);

      f.phase = "work";
      f.remainingSec = resumeSec;
      f.savedWorkRemainingSec = null;
      setLocalSavedWorkSec(activeCode, null);
      timer.running = true;
      timer.phaseEndAt = now + resumeSec * 1000;
      timer.endAt = timer.phaseEndAt;

      try {
        await runSafeTransaction(ref(db, "challenges/" + activeCode + "/members/" + uid), (cur) => {
          if (!cur || cur.finishedAt) return;
          cur.runningSince = now;
          cur.phase = "work";
          cur.stage = "in_progress";
          cur.savedWorkRemainingSec = null;
          return cur;
        });
        triggerMainTimerFeedback("resume");
        notifyToast(`Resumed focus timer at ${fmt(resumeSec * 1000)}.`, "success");
      } catch (e) {
        showError(permHint(e));
      }
    }
    updateBattleTimerUI();
  };

  window.taskoraBattleRestart = async () => {
    const ch = activeCode ? allChallenges[activeCode] : null;
    if (!ch || ch.status !== "active") return;
    const me = ch.members?.[uid];
    if (!me || me.finishedAt) return;

    const ctx = ensureBattlePomodoro(activeCode, ch);
    if (!ctx) return;
    const { task, timer } = ctx;
    const f = task.focus;
    const defaults = getPomoDefaults();
    const goalMs = Number(ch.goalMinutes ?? ch.goal ?? 25) * 60000;

    if (f.phase === "short" || f.phase === "long") {
      f.remainingSec = (f.phase === "long" ? defaults.long : defaults.short) * 60;
      timer.running = false;
      timer.phaseEndAt = null;
      timer.endAt = null;
      triggerMainTimerFeedback("click");
      updateBattleTimerUI();
      return;
    }

    const remGoalSec = Math.max(1, Math.ceil(Math.max(1000, goalMs - getValidElapsedMs(me, goalMs)) / 1000));
    f.remainingSec = Math.min(getEffectiveWorkMinutes(ch, task) * 60, remGoalSec);
    f.savedWorkRemainingSec = null;
    setLocalSavedWorkSec(activeCode, null);
    timer.running = false;
    timer.phaseEndAt = null;
    timer.endAt = null;

    try {
      const now = nowMs();
      const isMini = getBattleMode(ch) === "minitasks";
      await runSafeTransaction(ref(db, "challenges/" + activeCode + "/members/" + uid), (cur) => {
        if (!cur || cur.finishedAt) return;
        const delta = cur.runningSince ? Math.max(0, now - Number(cur.runningSince)) : 0;
        const nextMs = Math.min(goalMs, Number(cur.elapsedMs || 0) + delta);
        const scoreObj = computeBattleScore(nextMs, Number(cur.completedMiniTasksCount || 0), isMini, false);
        cur.elapsedMs = nextMs;
        cur.runningSince = null;
        cur.phase = "work";
        cur.stage = "paused";
        cur.savedWorkRemainingSec = null;
        cur.battleScore = scoreObj.totalPoints;
        return cur;
      });
      triggerMainTimerFeedback("click");
      updateBattleTimerUI();
    } catch (e) {
      showError(permHint(e));
    }
  };

  window.taskoraSendBattleChat = async () => {
    const ch = activeCode ? allChallenges[activeCode] : null;
    if (!ch || ch.status !== "active" || !db || !uid) return;
    const me = ch.members?.[uid];
    const ctx = ensureBattlePomodoro(activeCode, ch);
    const f = ctx?.task?.focus;
    const isBreak = f?.phase === "short" || f?.phase === "long" || me?.phase === "short" || me?.phase === "long";
    if (!isBreak) {
      notifyToast("Battle Chat is locked during Focus Time! Switch to Break to chat.", "info");
      return;
    }
    const inp = $("battleChatInput");
    const text = String(inp?.value || "").trim().slice(0, 160);
    if (!text) return;
    inp.value = "";
    try {
      const msgId = "m_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6);
      await set(ref(db, "challenges/" + activeCode + "/chat/" + msgId), {
        id: msgId,
        uid,
        name: getMyDisplayName(),
        text,
        createdAt: nowMs(),
      });
      triggerMainTimerFeedback("click");
    } catch (e) {
      showError(permHint(e));
    }
  };

  window.taskoraLeaveBattleFromTimer = () => {
    if (activeCode) window.taskoraLeaveChallenge(activeCode);
  };

  /* ==========================================================================
     LIVE TIMER HUD & PROGRESS SYNCHRONIZATION
     ========================================================================== */

  function updateBattleTimerUI() {
    const timerScreen = $("battleTimerScreen");
    if (!timerScreen) return;
    const ch = activeCode ? allChallenges[activeCode] : null;
    if (!ch || ch.status !== "active") {
      timerScreen.classList.remove("active");
      syncBodyScrollLock();
      return;
    }

    const me = ch.members?.[uid];
    const opp = Object.values(ch.members || {}).find((m) => m.uid !== uid);
    const isMini = getBattleMode(ch) === "minitasks";
    const goalMs = Number(ch.goalMinutes ?? ch.goal ?? 25) * 60000;
    const stake = Number(ch.stake ?? 0);

    BATTLE_LAYOUTS.forEach((l) => timerScreen.classList.remove(`tka-layout-${l.id}`));
    timerScreen.classList.add(`tka-layout-${getBattleLayoutMeta(ch.layout).id}`);

    const ctx = tickBattlePomodoro(activeCode, ch, me);
    const f = ctx?.task?.focus;
    const timer = ctx?.timer;
    const defaults = getPomoDefaults();

    const myElapsed = getValidElapsedMs(me, goalMs);
    const oppElapsed = getValidElapsedMs(opp, goalMs);
    const myDoneCount = Number(me?.completedMiniTasksCount || 0);
    const oppDoneCount = Number(opp?.completedMiniTasksCount || 0);
    const myScoreObj = computeBattleScore(myElapsed, myDoneCount, isMini, !!me?.finishedAt);
    const oppScoreObj = computeBattleScore(oppElapsed, oppDoneCount, isMini, !!opp?.finishedAt);

    if ($("battleTimerTitle")) $("battleTimerTitle").textContent = ch.title || "Focus Battle";
    if ($("battleMyName")) $("battleMyName").textContent = me?.name || getMyDisplayName();
    if ($("battleOppName")) $("battleOppName").textContent = opp?.name || "Rival";
    applyDuelAvatarToElement($("battleMyAvatarBox"), me?.name || getMyDisplayName(), me || playerProfile);
    applyDuelAvatarToElement($("battleOppAvatarBox"), opp?.name || "Rival", opp);

    if ($("battleMyScorePill")) $("battleMyScorePill").textContent = `${fmtScoreNum(myScoreObj.totalPoints)} pts`;
    if ($("battleOppScorePill")) $("battleOppScorePill").textContent = `${fmtScoreNum(oppScoreObj.totalPoints)} pts`;
    if ($("battleTimerStake")) $("battleTimerStake").textContent = String(stake * 2);

    // Update "Your Progress" vs "Opponent" split stat cards
    const myMins = Math.floor(myElapsed / 60000);
    const oppMins = Math.floor(oppElapsed / 60000);
    if ($("battleMyProgressMin")) $("battleMyProgressMin").textContent = `${myMins} min`;
    if ($("battleMyProgressPts")) $("battleMyProgressPts").textContent = `+${fmtScoreNum(myScoreObj.totalPoints)} pts`;
    if ($("battleOppProgressMin")) $("battleOppProgressMin").textContent = `${oppMins} min`;
    if ($("battleOppProgressPts")) $("battleOppProgressPts").textContent = `+${fmtScoreNum(oppScoreObj.totalPoints)} pts`;

    const sfxBtn = $("battleSfxToggleBtn");
    if (sfxBtn) {
      sfxBtn.innerHTML = `<i class="fa-solid ${battleSoundEnabled ? "fa-volume-high" : "fa-volume-xmark"}" style="font-size:12px;"></i>`;
    }

    const oppStatusEl = $("battleOppStatusPill");
    if (oppStatusEl) {
      if (opp?.finishedAt) {
        oppStatusEl.textContent = "FINISHED";
      } else if (opp?.runningSince) {
        oppStatusEl.textContent = "FOCUSING";
      } else if (opp?.phase === "short" || opp?.phase === "long") {
        oppStatusEl.textContent = "BREAK";
      } else {
        oppStatusEl.textContent = "READY";
      }
    }

    const isBreak = f?.phase === "short" || f?.phase === "long";
    const totalPhaseSec = isBreak
      ? (f.phase === "long" ? defaults.long : defaults.short) * 60
      : Math.max(60, getEffectiveWorkMinutes(ch, ctx?.task) * 60);
    const remSec = Math.max(0, Number(f?.remainingSec ?? totalPhaseSec));

    if ($("battleTimerClock")) $("battleTimerClock").textContent = fmt(remSec * 1000);
    if ($("battlePomodoroPhase")) {
      $("battlePomodoroPhase").textContent =
        f?.phase === "long" ? "Long Break" : f?.phase === "short" ? "Short Break" : "Focus Time";
    }
    if ($("battlePomodoroSession")) {
      const sess = (Number(f?.sessionCount) || 0) + 1;
      $("battlePomodoroSession").textContent = `${sess} / ${defaults.every}`;
    }
    if ($("battleMainPomoBadge")) {
      $("battleMainPomoBadge").textContent = `${defaults.work}m Focus · ${defaults.short}m Short · ${defaults.long}m Long / ${defaults.every}`;
    }

    const ringCircle = $("battleTimerRingProgress");
    if (ringCircle) {
      const r = 50;
      const circumference = 2 * Math.PI * r;
      ringCircle.style.strokeDasharray = `${circumference}`;
      const ratio = totalPhaseSec > 0 ? Math.min(1, Math.max(0, remSec / totalPhaseSec)) : 0;
      ringCircle.style.strokeDashoffset = `${circumference * (1 - ratio)}`;
      ringCircle.setAttribute("stroke", isBreak ? "url(#tkaRingBreak)" : "url(#tkaRingEmerald)");
    }

    const ringBox = $("battleRingBox");
    const toggleBtn = $("battleTimerToggle");
    const isRunning = isBreak ? !!timer?.running : !!me?.runningSince;
    if (ringBox) ringBox.classList.toggle("engaged", isRunning && !isBreak);
    if (toggleBtn) {
      toggleBtn.classList.toggle("paused", isRunning);
      toggleBtn.innerHTML = `<i class="fa-solid ${isRunning ? "fa-pause" : "fa-play"}"></i>`;
    }

    const skipBtn = $("battleSkipBtn");
    if (skipBtn) {
      skipBtn.innerHTML = isBreak
        ? `<i class="fa-solid fa-play"></i><span>Resume Focus</span>`
        : `<i class="fa-solid fa-mug-hot"></i><span>Break</span>`;
    }

    // Break-Only Battle Chat UI
    const chatBox = $("battleChatBox");
    const chatBadge = $("battleChatLockBadge");
    const chatInput = $("battleChatInput");
    const chatSend = $("battleChatSendBtn");
    const chatFeed = $("battleChatMessages");

    if (chatBox && chatBadge && chatInput && chatSend) {
      chatBox.classList.toggle("unlocked", isBreak);
      chatInput.disabled = !isBreak;
      chatSend.disabled = !isBreak;
      if (isBreak) {
        chatBadge.style.background = "rgba(52,211,153,0.2)";
        chatBadge.style.borderColor = "rgba(52,211,153,0.45)";
        chatBadge.style.color = "#6ee7b7";
        chatBadge.innerHTML = `<i class="fa-solid fa-lock-open" style="margin-right:4px;"></i>BREAK UNLOCKED`;
        chatInput.placeholder = "Send a quick break message…";
      } else {
        chatBadge.style.background = "rgba(244,63,94,0.18)";
        chatBadge.style.borderColor = "rgba(244,63,94,0.35)";
        chatBadge.style.color = "#fda4af";
        chatBadge.innerHTML = `<i class="fa-solid fa-lock" style="margin-right:4px;"></i>LOCKED (FOCUS)`;
        chatInput.placeholder = "Chat unlocks during Break…";
      }

      const msgs = battleChats[activeCode] || [];
      if (chatFeed) {
        if (msgs.length > 0) {
          chatFeed.classList.remove("tka-hidden");
          const renderedMsgs = msgs
            .slice(-12)
            .map(
              (m) => `
              <div class="tka-chat-msg ${m.uid === uid ? "mine" : "theirs"}">
                <span style="font-weight:800;opacity:0.85;">${esc(m.name || "Player")}:</span> ${esc(m.text)}
              </div>`
            )
            .join("");
          if (chatFeed.innerHTML !== renderedMsgs) {
            chatFeed.innerHTML = renderedMsgs;
            chatFeed.scrollTop = chatFeed.scrollHeight;
          }
        } else {
          chatFeed.classList.add("tka-hidden");
        }
      }
    }

    // Private Mini-Tasks Checklist during active match
    const checklistBox = $("battlePrivateChecklistBox");
    if (checklistBox) {
      if (isMini) {
        const priv = myPrivateSelections[activeCode];
        const tasks = Array.isArray(priv?.miniTasks) ? priv.miniTasks : [];
        checklistBox.classList.remove("tka-hidden");
        const listHtml = tasks.length
          ? `
            <div class="tka-subcard" style="padding:10px 12px;">
              <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;">
                <span style="font-size:11px;font-weight:800;color:#fbbf24;">Your Mini-Tasks (${tasks.filter((t) => t.completed).length}/${tasks.length})</span>
                <span style="font-size:10px;color:#34d399;font-weight:700;">+${POINTS_PER_MINI_TASK} pts each</span>
              </div>
              <div style="display:flex;flex-direction:column;gap:5px;max-height:110px;overflow-y:auto;">
                ${tasks
                  .map(
                    (mt) => `
                    <label class="tka-mini-opt ${mt.completed ? "checked" : ""}" style="padding:6px 9px;">
                      <input type="checkbox" ${mt.completed ? "checked" : ""} onchange="taskoraToggleBattleChecklistItem('${escJsAttr(mt.id)}')" />
                      <span style="flex:1;min-width:0;font-size:11.5px;font-weight:700;color:#ffffff;text-decoration:${mt.completed ? "line-through" : "none"};opacity:${mt.completed ? "0.7" : "1"};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(mt.title)}</span>
                    </label>`
                  )
                  .join("")}
              </div>
            </div>`
          : "";
        if (checklistBox.innerHTML !== listHtml) checklistBox.innerHTML = listHtml;
      } else {
        checklistBox.classList.add("tka-hidden");
      }
    }

    const deadlineRem = ch.endsAt ? Math.max(0, Number(ch.endsAt) - nowMs()) : goalMs;
    if ($("battleTimerDeadline")) $("battleTimerDeadline").textContent = fmt(deadlineRem);

    const tele = $("battleTelemetryText");
    if (tele) {
      if (isBreak) {
        tele.textContent = "Break time! Recharge & chat ☕";
      } else if (!isRunning) {
        tele.textContent = "Tap play to start your focus! ⚡";
      } else if (myScoreObj.totalPoints > oppScoreObj.totalPoints) {
        tele.textContent = "You're in the lead! Keep your focus! 🔥";
      } else {
        tele.textContent = "Keep your focus! 💪";
      }
    }

    const leadNow =
      myScoreObj.totalPoints > oppScoreObj.totalPoints
        ? "ahead"
        : myScoreObj.totalPoints < oppScoreObj.totalPoints
        ? "behind"
        : "tied";
    if (lastLeadState === "behind" && leadNow === "ahead") {
      playTacticalSfx("lead");
    }
    lastLeadState = leadNow;
  }

  /* ==========================================================================
     PLAYER REGISTRATION, CREATE, JOIN, LEAVE & CLAIM ACTIONS
     ========================================================================== */

  window.taskoraRegisterPlayer = async () => {
    if (!db || !uid) {
      showError("Database not connected yet.");
      return;
    }
    const raw = $("tkaRegNameInput")?.value || $("challengePlayerName")?.value || "";
    const name = safe(raw);
    if (!name || name.length < 2) {
      const msgEl = $("chRegistrationMessage");
      if (msgEl) msgEl.textContent = "Enter a fighter name (at least 2 characters).";
      return;
    }
    const host = getHostProfileInfo();
    const btn = $("tkaRegSaveBtn");
    if (btn) btn.disabled = true;
    try {
      const payload = {
        uid,
        name,
        photoUrl: host.photoUrl || "",
        avatarId: "",
        avatarUrl: "",
        updatedAt: nowMs(),
      };
      await set(ref(db, "users/" + uid + "/playerProfile"), payload);
      playerProfile = payload;
      isEditingProfile = false;
      const s = state();
      if (s && s.profile && (!s.profile.name || s.profile.name === "Player")) {
        s.profile.name = name;
        save();
      }
      playTacticalSfx("start");
      notifyToast(`Welcome to the Arena, ${name}!`, "success");
      render(true);
    } catch (e) {
      showError(permHint(e));
    } finally {
      if (btn) btn.disabled = false;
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
      showError("Not connected to Arena yet.");
      return;
    }
    const stake = Math.max(1, Math.round(Number(createForm.stake) || 100));
    if (points() < stake) {
      openPointsModal(stake, "Not Enough Points", `You need ${stake} PTS to stake in this battle.`);
      return;
    }
    const isMini = createForm.mode === "minitasks";
    let privatePayload = null;
    if (isMini) {
      try {
        privatePayload = buildPrivateSelectionPayload(createForm);
      } catch (e) {
        showError(e.message);
        return;
      }
    }

    const goalMinutes = getCreateGoalMinutes();
    const deadlineMinutes = getCreateDeadlineMinutes();
    const title = String(createForm.title || "Focus Battle").trim().slice(0, 40) || "Focus Battle";
    const layout = getBattleLayoutMeta(createForm.layout).id;
    const host = getHostProfileInfo();
    const myName = getMyDisplayName();

    const btn = $("tkaGenerateBattleBtn");
    if (btn) btn.disabled = true;

    try {
      let code = generateRoomCode();
      for (let attempt = 0; attempt < 5; attempt++) {
        const check = await get(ref(db, "challenges/" + code));
        if (!check.exists()) break;
        code = generateRoomCode();
      }

      const now = nowMs();
      const challengeData = {
        code,
        mode: createForm.mode,
        layout,
        title,
        stake,
        goalMinutes,
        deadlineMinutes,
        deadlineHours: Math.max(1, Math.round(deadlineMinutes / 60)),
        status: "open",
        createdBy: uid,
        creatorName: myName,
        creatorPhotoUrl: host.photoUrl || playerProfile?.photoUrl || "",
        createdAt: now,
        members: {
          [uid]: {
            uid,
            name: myName,
            photoUrl: host.photoUrl || playerProfile?.photoUrl || "",
            joinedAt: now,
            stakePaid: false,
            elapsedMs: 0,
            runningSince: null,
            phase: "work",
            stage: "ready",
            selectedMiniTasksCount: privatePayload ? privatePayload.selectedCount : 0,
            completedMiniTasksCount: 0,
            battleScore: 0,
          },
        },
      };

      await set(ref(db, "challenges/" + code), challengeData);
      if (privatePayload) {
        await set(ref(db, "challenges/" + code + "/privateSelections/" + uid), privatePayload);
        myPrivateSelections[code] = privatePayload;
      }
      await set(ref(db, "publicChallenges/" + code), {
        code,
        mode: createForm.mode,
        layout,
        title,
        stake,
        goalMinutes,
        deadlineMinutes,
        status: "open",
        createdBy: uid,
        creatorName: myName,
        creatorPhotoUrl: host.photoUrl || playerProfile?.photoUrl || "",
        createdAt: now,
      });

      await indexCode(code);
      await watchCode(code);
      activeCode = code;
      currentView = "match";
      playTacticalSfx("start");
      notifyToast(`Battle Room ${code} created!`, "success");
      render(true);
    } catch (e) {
      showError(permHint(e));
    } finally {
      if (btn) btn.disabled = false;
    }
  };

  window.joinTaskoraChallenge = async (rawCode) => {
    if (!db || !uid) {
      showError("Not connected to Arena yet.");
      return;
    }
    const code = String(rawCode || joinInputCode || "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
    if (code.length < 5) {
      showError("Enter a valid 6-character battle code.");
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
      const stake = Number(ch.stake || 0);
      if (points() < stake) {
        openPointsModal(stake, "Not Enough Points", `You need ${stake} PTS to join this battle.`);
        return;
      }

      const isMini = getBattleMode(ch) === "minitasks";
      let privatePayload = null;
      if (isMini) {
        try {
          privatePayload = buildPrivateSelectionPayload(joinTaskForm);
        } catch (e) {
          showError(e.message);
          return;
        }
      }

      const host = getHostProfileInfo();
      const myName = getMyDisplayName();
      const now = nowMs();

      const tx = await runSafeTransaction(ref(db, "challenges/" + code), (cur) => {
        if (!cur) return;
        if (cur.members && cur.members[uid]) return cur;
        if (cur.status !== "open" || Object.keys(cur.members || {}).length >= 2) return;

        cur.members = cur.members || {};
        cur.members[uid] = {
          uid,
          name: myName,
          photoUrl: host.photoUrl || playerProfile?.photoUrl || "",
          joinedAt: now,
          stakePaid: false,
          elapsedMs: 0,
          runningSince: null,
          phase: "work",
          stage: "ready",
          selectedMiniTasksCount: privatePayload ? privatePayload.selectedCount : 0,
          completedMiniTasksCount: 0,
          battleScore: 0,
        };
        cur.status = "ready";
        return cur;
      });

      if (!tx.committed) {
        showError("Could not join battle. It may already be full or closed.");
        return;
      }

      if (privatePayload) {
        await set(ref(db, "challenges/" + code + "/privateSelections/" + uid), privatePayload);
        myPrivateSelections[code] = privatePayload;
      }

      remove(ref(db, "publicChallenges/" + code)).catch(() => {});
      await indexCode(code);
      autoOpenTimerCode = code;
      await watchCode(code);
      activeCode = code;
      currentView = "match";
      playTacticalSfx("engage");
      render(true);
    } catch (e) {
      showError(permHint(e));
    } finally {
      if (btn) btn.disabled = false;
    }
  };

  window.taskoraLeaveChallenge = async (code) => {
    const ch = allChallenges[code];
    if (!ch || !db || !uid) return;
    const isOpen = ch.status === "open" && ch.createdBy === uid;
    const ok = await showConfirmModal(
      isOpen ? "Cancel Battle?" : "Forfeit Battle?",
      isOpen
        ? "Close this battle room? Your stake has not been deducted yet."
        : "Leaving an active battle awards victory and the prize pool to your opponent.",
      isOpen ? "Cancel Battle" : "Forfeit"
    );
    if (!ok) return;

    try {
      if (isOpen) {
        await update(ref(db, "challenges/" + code), {
          status: "cancelled",
          endedAt: nowMs(),
        });
        remove(ref(db, "publicChallenges/" + code)).catch(() => {});
        cleanupEphemeralBattleTask(code);
        activeCode = "";
        currentView = "lobby";
        render(true);
        notifyToast("Battle cancelled.", "info");
      } else {
        const opp = Object.values(ch.members || {}).find((m) => m.uid !== uid);
        await runSafeTransaction(ref(db, "challenges/" + code), (cur) => {
          if (!cur || ["completed", "draw", "cancelled"].includes(cur.status)) return;
          cur.status = "completed";
          cur.winnerUid = opp?.uid || null;
          cur.winnerName = opp?.name || "Opponent";
          cur.endedAt = nowMs();
          cur.resultReason = "forfeit";
          return cur;
        });
        cleanupEphemeralBattleTask(code);
        $("battleTimerScreen")?.classList.remove("active");
        activeCode = "";
        currentView = "lobby";
        render(true);
        notifyToast("You forfeited the battle.", "error");
      }
    } catch (e) {
      showError(permHint(e));
    }
  };

  window.taskoraClaimPrize = async () => {
    const ch = activeCode ? allChallenges[activeCode] : null;
    if (!ch || ch.status !== "completed" || ch.winnerUid !== uid || !db || !uid) return;
    const me = ch.members?.[uid];
    if (me?.payoutApplied) {
      notifyToast("Prize already claimed!", "info");
      return;
    }
    const prize = Number(ch.stake || 0) * 2;
    try {
      const tx = await runSafeTransaction(ref(db, "challenges/" + activeCode + "/members/" + uid), (cur) => {
        if (!cur || cur.payoutApplied) return;
        cur.payoutApplied = true;
        cur.payoutAt = nowMs();
        return cur;
      });
      if (tx.committed) {
        changePoints(prize);
        playTacticalSfx("victory");
        notifyToast(`Claimed +${prize} PTS!`, "success");
        const claimBtn = $("battleClaimButton");
        if (claimBtn) {
          claimBtn.disabled = true;
          claimBtn.innerHTML = `<i class="fa-solid fa-check"></i> Claimed +${prize} PTS`;
        }
        render(true);
      }
    } catch (e) {
      showError(permHint(e));
    }
  };

  window.taskoraShowResult = () => {
    const ch = activeCode ? allChallenges[activeCode] : null;
    if (!ch) return;
    ensureArenaOverlays();
    const modal = $("battleResultModal");
    if (!modal) return;

    const isWin = ch.status === "completed" && ch.winnerUid === uid;
    const isDraw = ch.status === "draw";
    const outcomeType = isWin ? "victory" : isDraw ? "draw" : "defeat";
    const stake = Number(ch.stake || 0);
    const amount = stake * 2;
    const me = ch.members?.[uid];
    const claimed = !!me?.payoutApplied;

    if ($("battleResultBanner")) {
      $("battleResultBanner").innerHTML = victoryTrophyRibbonSVG(
        isWin ? "VICTORY!" : isDraw ? "BATTLE DRAW!" : "DEFEAT",
        outcomeType
      );
    }
    if ($("battleResultComparison")) {
      $("battleResultComparison").innerHTML = buildResultComparisonHTML(ch);
    }
    if ($("battleResultText")) {
      $("battleResultText").textContent = isWin
        ? "You won the battle!"
        : isDraw
        ? `Equal points! Your ${stake} pts stake was refunded.`
        : "Better luck next time!";
    }
    const claimBtn = $("battleClaimButton");
    if (claimBtn) {
      if (isWin) {
        claimBtn.classList.remove("tka-hidden");
        claimBtn.disabled = claimed;
        claimBtn.innerHTML = claimed
          ? `<i class="fa-solid fa-check"></i> Claimed +${amount} PTS`
          : `<i class="fa-solid fa-coins"></i> Claim +${amount} PTS`;
      } else {
        claimBtn.classList.add("tka-hidden");
      }
    }

    cleanupEphemeralBattleTask(activeCode);
    $("battleTimerScreen")?.classList.remove("active");
    modal.classList.add("active");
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

  window.taskoraOpenBet = (code) => {
    if (!code) return;
    activeCode = code;
    isChallengeOpen = true;
    const ch = allChallenges[code];
    if (ch && ch.status === "active") {
      window.taskoraOpenBattleTimer();
    } else {
      currentView = "match";
      render(true);
    }
  };

  window.taskoraBackToChallengeList = () => {
    $("battleTimerScreen")?.classList.remove("active");
    $("battleResultModal")?.classList.remove("active");
    activeCode = "";
    currentView = "lobby";
    render(true);
    syncBodyScrollLock();
  };

  window.copyChallengeCode = () => {
    if (activeCode) {
      copyTextSafe(activeCode, `Room code ${activeCode} copied!`);
    }
  };

  window.taskoraRefreshPublicChallenges = async () => {
    if (!db) return;
    try {
      const snap = await get(ref(db, "publicChallenges"));
      publicChallenges = snap.val() || {};
      renderPublicChallenges();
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

  window.openChallenges = (...args) => {
    if (origOpenChallenges) {
      try {
        origOpenChallenges(...args);
      } catch (_) {}
    }
    window.taskoraOpenChallengeArena("lobby");
  };

  window.closeChallenges = (...args) => {
    window.taskoraExitChallengeToMain();
    if (origCloseChallenges) {
      try {
        origCloseChallenges(...args);
      } catch (_) {}
    }
  };

  /* ==========================================================================
     BOOTSTRAP & REALTIME TICKER INITIALIZATION
     ========================================================================== */

  async function initChallengeEngine() {
    ensureArenaOverlays();
    installGitHubChallengeErrorInterceptor();
    installHostChallengeVisibilityWatcher();
    syncCreateFormWithMainTimerDefaults(false);

    document.addEventListener("click", () => {
      if (openCustomDropdown) {
        openCustomDropdown = null;
        render(true);
      }
    });

    try {
      const fb = await resolveFirebaseModules();
      app = fb.app;
      auth = fb.auth;
      db = fb.db;
      fbDbMod = fb.dbMod;

      onValue(ref(db, ".info/serverTimeOffset"), (snap) => {
        serverTimeOffsetMs = Number(snap.val() || 0);
      });

      const handleAuthUser = async (user) => {
        if (!user) {
          bootStatusText = "Sign in to Taskora to enter Focus Battles";
          isBootstrapping = false;
          render(true);
          return;
        }
        uid = user.uid;
        try {
          const profSnap = await get(ref(db, "users/" + uid + "/playerProfile"));
          if (profSnap.exists()) {
            playerProfile = profSnap.val();
          } else {
            const host = getHostProfileInfo();
            if (host.name && host.name !== "Player") {
              playerProfile = {
                uid,
                name: host.name,
                photoUrl: host.photoUrl || "",
                updatedAt: nowMs(),
              };
              await set(ref(db, "users/" + uid + "/playerProfile"), playerProfile).catch(() => {});
            }
          }
        } catch (e) {
          console.warn("[Taskora profile load]", permHint(e));
        }
        isBootstrapping = false;
        watchAll();
        render(true);
      };

      if (auth.currentUser) {
        await handleAuthUser(auth.currentUser);
      } else {
        auth.onAuthStateChanged(handleAuthUser);
      }
    } catch (e) {
      isBootstrapping = false;
      bootStatusText = "Offline Mode";
      showError("Firebase connection error: " + permHint(e));
      render(true);
    }

    if (!ticker) {
      ticker = setInterval(() => {
        if (activeCode && allChallenges[activeCode]?.status === "active") {
          updateBattleTimerUI();
          checkBattleCompletionOrDeadline(activeCode, allChallenges[activeCode]);
        } else if (isChallengeOpen && currentView === "lobby") {
          render(false);
        }
      }, 1000);
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initChallengeEngine);
  } else {
    initChallengeEngine();
  }
})();