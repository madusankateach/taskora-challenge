/**
 * Taskora Focus Battles 3.0 — Arcade Esports UI Edition (challenge.js)
 * --------------------------------------------------------------------------
 * Complete, self-contained Focus Battles module for Taskora:
 * - Royal Indigo-Violet Atmospheric Arena with ambient rays & trophy emblems
 * - Syncs Focus Timer settings (Work, Short Break, Long Break, Long Every) from Main Taskora
 * - Main Focus Timer sound & vibration feedback for Start, Resume/Pause, and Break Start
 * - Saves exact stopped focus time when entering a break and automatically resumes from it on return
 * - Automatically loads & syncs your Main Taskora Profile Picture
 * - Unified Fighter Profile setup & edit window with "Choose Name as Profile" & "Edit Profile Picture"
 * - Cyan vs. Crimson Circular Player Duel Frames with Lightning VS Crest
 * - Interactive Create Battle Stepper, Mode Cards (Focus Timer / Timer + Mini Tasks) & Arena Layouts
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

  const BATTLE_LAYOUTS = [
    {
      id: "cyber_neon",
      title: "Cyber Arena",
      subtitle: "Electric Blue Stadium",
      badge: "Neon",
      accent: "#38bdf8",
    },
    {
      id: "royal_indigo",
      title: "Royal Gold",
      subtitle: "Violet & Gold Stage",
      badge: "Classic",
      accent: "#fbbf24",
    },
    {
      id: "crimson_colosseum",
      title: "Crimson",
      subtitle: "Scarlet Duel Arena",
      badge: "Arena",
      accent: "#fb7185",
    },
    {
      id: "emerald_dojo",
      title: "Zen Dojo",
      subtitle: "Jade Focus Sanctuary",
      badge: "Zen",
      accent: "#34d399",
    },
  ];

  function getBattleLayoutMeta(layoutId) {
    return BATTLE_LAYOUTS.find((l) => l.id === layoutId) || BATTLE_LAYOUTS[1];
  }

  function renderLayoutThumbSVG(layoutId) {
    if (layoutId === "cyber_neon") {
      return `
        <svg viewBox="0 0 80 54" width="100%" height="100%" preserveAspectRatio="xMidYMid slice">
          <defs>
            <linearGradient id="tkaThumbCyber" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="#0ea5e9"/>
              <stop offset="100%" stop-color="#0f172a"/>
            </linearGradient>
          </defs>
          <rect width="80" height="54" fill="url(#tkaThumbCyber)"/>
          <circle cx="40" cy="30" r="18" fill="none" stroke="#38bdf8" stroke-width="2" opacity="0.85"/>
          <path d="M12 46 L26 24 L54 24 L68 46 Z" fill="#1e3a8a" opacity="0.8"/>
          <path d="M22 46 L34 30 L46 30 L58 46 Z" fill="#7dd3fc" opacity="0.45"/>
        </svg>
      `;
    }
    if (layoutId === "crimson_colosseum") {
      return `
        <svg viewBox="0 0 80 54" width="100%" height="100%" preserveAspectRatio="xMidYMid slice">
          <defs>
            <linearGradient id="tkaThumbCrim" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="#e11d48"/>
              <stop offset="100%" stop-color="#1f091d"/>
            </linearGradient>
          </defs>
          <rect width="80" height="54" fill="url(#tkaThumbCrim)"/>
          <path d="M16 44 V22 Q40 10 64 22 V44 Z" fill="#881337" stroke="#fda4af" stroke-width="1.5"/>
          <rect x="26" y="26" width="6" height="16" rx="2" fill="#fecdd3" opacity="0.75"/>
          <rect x="37" y="24" width="6" height="18" rx="2" fill="#fecdd3" opacity="0.85"/>
          <rect x="48" y="26" width="6" height="16" rx="2" fill="#fecdd3" opacity="0.75"/>
        </svg>
      `;
    }
    if (layoutId === "emerald_dojo") {
      return `
        <svg viewBox="0 0 80 54" width="100%" height="100%" preserveAspectRatio="xMidYMid slice">
          <defs>
            <linearGradient id="tkaThumbZen" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="#10b981"/>
              <stop offset="100%" stop-color="#06201e"/>
            </linearGradient>
          </defs>
          <rect width="80" height="54" fill="url(#tkaThumbZen)"/>
          <path d="M18 24 L40 12 L62 24 H18 Z" fill="#065f46" stroke="#6ee7b7" stroke-width="1.5"/>
          <rect x="26" y="24" width="28" height="20" fill="#047857"/>
          <circle cx="40" cy="34" r="5" fill="#fde047" opacity="0.85"/>
        </svg>
      `;
    }
    return `
      <svg viewBox="0 0 80 54" width="100%" height="100%" preserveAspectRatio="xMidYMid slice">
        <defs>
          <linearGradient id="tkaThumbRoyal" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#7c3aed"/>
            <stop offset="100%" stop-color="#1e1042"/>
          </linearGradient>
        </defs>
        <rect width="80" height="54" fill="url(#tkaThumbRoyal)"/>
        <path d="M25 38 L22 22 L32 29 L40 18 L48 29 L58 22 L55 38 Z" fill="#fbbf24" stroke="#fef08a" stroke-width="1.4"/>
        <ellipse cx="40" cy="43" rx="24" ry="5" fill="#f59e0b" opacity="0.45"/>
      </svg>
    `;
  }

  function renderLayoutThumbnailSelector(selectedId, onSelectFn) {
    return `
      <div class="tka-layout-grid">
        ${BATTLE_LAYOUTS.map((l) => {
          const active = l.id === selectedId;
          return `
            <button
              type="button"
              class="tka-layout-thumb ${active ? "active" : ""}"
              onclick="${onSelectFn}('${escJsAttr(l.id)}')"
              title="${esc(l.title)} — ${esc(l.subtitle)}"
            >
              <div class="tka-layout-thumb-art">
                ${renderLayoutThumbSVG(l.id)}
                ${
                  active
                    ? `<span class="tka-layout-thumb-check"><i class="fa-solid fa-check"></i></span>`
                    : ""
                }
              </div>
              <div class="tka-layout-thumb-label">${esc(l.title)}</div>
            </button>
          `;
        }).join("")}
      </div>
    `;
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
      .tka-btn-blue {
        background: linear-gradient(180deg, #38bdf8 0%, #1d4ed8 100%);
        color: #ffffff;
        box-shadow: 0 6px 20px rgba(29, 78, 216, 0.44), inset 0 1px 0 rgba(255, 255, 255, 0.45);
      }
      .tka-btn-purple {
        background: linear-gradient(180deg, #8b5cf6 0%, #5b21b6 100%);
        color: #ffffff;
        box-shadow: 0 6px 20px rgba(109, 40, 217, 0.44), inset 0 1px 0 rgba(255, 255, 255, 0.35);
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

      /* 4-CARD VISUAL LAYOUT SELECTOR (INSPIRED BY CREATE SCREEN) */
      .tka-layout-grid {
        display: grid;
        grid-template-columns: repeat(4, 1fr);
        gap: 8px;
        margin-top: 6px;
      }
      .tka-layout-thumb {
        padding: 3px;
        border-radius: 12px;
        background: rgba(13, 10, 38, 0.9);
        border: 2px solid rgba(167, 139, 250, 0.24);
        cursor: pointer;
        display: flex;
        flex-direction: column;
        gap: 4px;
        transition: all 0.16s ease;
      }
      .tka-layout-thumb.active {
        border-color: #fbbf24;
        box-shadow: 0 0 14px rgba(251, 191, 36, 0.45);
        transform: translateY(-1px);
      }
      .tka-layout-thumb-art {
        position: relative;
        width: 100%;
        height: 44px;
        border-radius: 8px;
        overflow: hidden;
      }
      .tka-layout-thumb-check {
        position: absolute;
        top: 3px;
        right: 3px;
        width: 15px;
        height: 15px;
        border-radius: 50%;
        background: #fbbf24;
        color: #1c1305;
        font-size: 9px;
        display: flex;
        align-items: center;
        justify-content: center;
        font-weight: 900;
      }
      .tka-layout-thumb-label {
        font-size: 9.5px;
        font-weight: 800;
        color: #e2e8f0;
        text-align: center;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        padding-bottom: 2px;
      }
      .tka-layout-thumb.active .tka-layout-thumb-label {
        color: #fde047;
      }

      /* CYAN VS CRIMSON ARENA DUEL BANNER */
      .tka-duel-banner {
        position: relative;
        overflow: hidden;
        border-radius: 22px;
        padding: 18px 14px;
        background:
          radial-gradient(circle at 22% 50%, rgba(56, 189, 248, 0.34) 0%, transparent 55%),
          radial-gradient(circle at 78% 50%, rgba(244, 63, 94, 0.34) 0%, transparent 55%),
          linear-gradient(180deg, rgba(28, 19, 72, 0.94) 0%, rgba(15, 10, 42, 0.98) 100%);
        border: 1px solid rgba(167, 139, 250, 0.32);
        box-shadow: 0 14px 30px rgba(6, 4, 20, 0.5);
      }
      .tka-duel-banner::before {
        content: "";
        position: absolute;
        top: -20%;
        bottom: -20%;
        left: 50%;
        width: 2px;
        background: linear-gradient(180deg, transparent, #fde047, #f97316, transparent);
        transform: rotate(14deg);
        opacity: 0.55;
        pointer-events: none;
      }

      /* 2-COLUMN LIVE PROGRESS SPLIT CARDS (TIMER SCREEN) */
      .tka-progress-split {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 10px;
        margin-bottom: 10px;
      }
      .tka-progress-card {
        padding: 9px 10px;
        border-radius: 15px;
        background: rgba(15, 11, 44, 0.84);
        border: 1px solid rgba(167, 139, 250, 0.24);
        text-align: center;
      }
      .tka-progress-card.mine {
        border-color: rgba(56, 189, 248, 0.38);
      }
      .tka-progress-card.opp {
        border-color: rgba(244, 63, 94, 0.35);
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
      }
      .tka-icon-btn:active { transform: scale(0.95); }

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
        padding: 12px 0;
        border-bottom: 1px solid rgba(255, 255, 255, 0.08);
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
      .tka-pill-select {
        background: rgba(13, 10, 38, 0.88);
        border: 1px solid rgba(167, 139, 250, 0.3);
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

      .tka-stay-focused-pill {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 8px;
        padding: 10px 16px;
        border-radius: 999px;
        background: rgba(255, 255, 255, 0.08);
        border: 1px solid rgba(167, 139, 250, 0.24);
        font-size: 13px;
        font-weight: 800;
        color: #ffffff;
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
        padding: 9px 11px;
        border-radius: 12px;
        background: rgba(13, 10, 38, 0.78);
        border: 1px solid rgba(167, 139, 250, 0.2);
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
        background: rgba(8, 5, 24, 0.88);
        backdrop-filter: blur(12px);
        -webkit-backdrop-filter: blur(12px);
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
      <div style="position:relative;z-index:1;display:flex;flex-direction:column;align-items:center;margin:0 auto;">
        <svg width="78" height="58" viewBox="0 0 78 58" fill="none" xmlns="http://www.w3.org/2000/svg">
          <path d="M16 50L58 10M58 10H49M58 10V19" stroke="#93C5FD" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
          <path d="M62 50L20 10M20 10H29M20 10V19" stroke="#93C5FD" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
          <path d="M19 38L14 18L28 27L39 11L50 27L64 18L59 38H19Z" fill="url(#tkaHeroCrown)" stroke="#FEF08A" stroke-width="2" stroke-linejoin="round"/>
          <rect x="19" y="39" width="40" height="5" rx="2.5" fill="#D97706"/>
          <circle cx="39" cy="9" r="3" fill="#FEF08A"/>
          <defs>
            <linearGradient id="tkaHeroCrown" x1="39" y1="11" x2="39" y2="40" gradientUnits="userSpaceOnUse">
              <stop stop-color="#FEF08A"/>
              <stop offset="0.55" stop-color="#FBBF24"/>
              <stop offset="1" stop-color="#D97706"/>
            </linearGradient>
          </defs>
        </svg>
        <div style="font-size:32px;font-weight:900;font-style:italic;letter-spacing:-0.03em;line-height:0.95;background:linear-gradient(180deg,#FEF08A 0%,#F59E0B 100%);-webkit-background-clip:text;-webkit-text-fill-color:transparent;filter:drop-shadow(0 3px 0 #78350F);">
          Focus
        </div>
        <div style="font-size:30px;font-weight:900;font-style:italic;letter-spacing:-0.03em;line-height:1.02;background:linear-gradient(180deg,#FFFFFF 15%,#BAE6FD 100%);-webkit-background-clip:text;-webkit-text-fill-color:transparent;filter:drop-shadow(0 3px 0 #1E1B4B);">
          Battles
        </div>
      </div>
    `;
  }

  function defeatWingedBannerSVG() {
    return `
      <div style="display:flex;flex-direction:column;align-items:center;margin-bottom:6px;">
        <svg width="268" height="106" viewBox="0 0 268 106" fill="none" xmlns="http://www.w3.org/2000/svg">
          <path d="M116 26L112 14L123 20L134 10L145 20L156 14L152 26H116Z" fill="#CBD5E1" stroke="#F8FAFC" stroke-width="1.5"/>
          <path d="M52 38L16 30L32 48L18 58L48 64Z" fill="#991B1B" stroke="#F87171" stroke-width="1.4"/>
          <path d="M216 38L252 30L236 48L250 58L220 64Z" fill="#991B1B" stroke="#F87171" stroke-width="1.4"/>
          <rect x="44" y="34" width="180" height="42" rx="12" fill="url(#tkaDefeatGrad)" stroke="#FCA5A5" stroke-width="2"/>
          <text x="134" y="61" text-anchor="middle" fill="#FFFFFF" font-size="22" font-weight="900" letter-spacing="1.5" font-family="-apple-system, BlinkMacSystemFont, sans-serif">DEFEAT</text>
          <defs>
            <linearGradient id="tkaDefeatGrad" x1="134" y1="34" x2="134" y2="76" gradientUnits="userSpaceOnUse">
              <stop stop-color="#E11D48"/>
              <stop offset="1" stop-color="#7F1D1D"/>
            </linearGradient>
          </defs>
        </svg>
      </div>
    `;
  }

  function battleFailedHourglassSVG() {
    return `
      <div style="display:flex;flex-direction:column;align-items:center;margin-bottom:6px;">
        <svg width="268" height="106" viewBox="0 0 268 106" fill="none" xmlns="http://www.w3.org/2000/svg">
          <rect x="114" y="10" width="40" height="4" rx="2" fill="#FBBF24"/>
          <rect x="114" y="42" width="40" height="4" rx="2" fill="#FBBF24"/>
          <path d="M118 14L134 28L150 14H118Z" fill="#FDE047" opacity="0.55"/>
          <path d="M118 42L134 28L150 42H118Z" fill="#F59E0B"/>
          <rect x="30" y="52" width="208" height="38" rx="11" fill="url(#tkaFailGrad)" stroke="#FBBF24" stroke-width="1.8"/>
          <text x="134" y="77" text-anchor="middle" fill="#FEF08A" font-size="18" font-weight="900" letter-spacing="1" font-family="-apple-system, BlinkMacSystemFont, sans-serif">BATTLE FAILED</text>
          <defs>
            <linearGradient id="tkaFailGrad" x1="134" y1="52" x2="134" y2="90" gradientUnits="userSpaceOnUse">
              <stop stop-color="#78350F"/>
              <stop offset="1" stop-color="#451A03"/>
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
        // Warm ascending main focus timer start bell (C5 -> G5)
        chime(523.25, "sine", 0, 0.16, 0.11);
        chime(523.25, "triangle", 0, 0.14, 0.05);
        chime(783.99, "sine", 0.11, 0.24, 0.11);
      } else if (kind === "resume") {
        // Crisp focus resume chime (D5 -> A5)
        chime(587.33, "sine", 0, 0.13, 0.1);
        chime(880.0, "sine", 0.09, 0.2, 0.1);
      } else if (kind === "pause") {
        // Gentle descending pause tone (E5 -> A4)
        chime(659.25, "sine", 0, 0.12, 0.08);
        chime(440.0, "triangle", 0.08, 0.18, 0.08);
      } else if (kind === "break_start") {
        // Relaxing Pomodoro break start arpeggio (C5 -> E5 -> G5 -> C6)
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
    if (!timerScreen.classList.contains("tka-upgraded")) {
      timerScreen.classList.add("tka-upgraded");
      timerScreen.innerHTML = `
        <div class="tka-timer-shell">
          <!-- TOP MATCH HEADER BAR -->
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px;">
            <button type="button" class="tka-icon-btn" style="width:36px;height:36px;" onclick="taskoraCloseBattleTimer()" aria-label="Back">
              <i class="fa-solid fa-chevron-left" style="font-size:13px;"></i>
            </button>

            <div style="display:inline-flex;align-items:center;gap:8px;min-width:0;">
              <i class="fa-solid fa-trophy" style="color:#fbbf24;font-size:16px;"></i>
              <span id="battleTimerTitle" style="font-size:16px;font-weight:800;color:#ffffff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">Focus Battle</span>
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

          <!-- PLAYER DUEL HEADER -->
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 10px 8px;">
            <div style="display:flex;flex-direction:column;align-items:center;gap:6px;flex:1;min-width:0;">
              <div id="battleMyName" style="font-size:13.5px;font-weight:800;color:#ffffff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%;">You</div>
              <div class="tka-duel-ring cyan" style="width:68px;height:68px;">
                <div id="battleMyAvatarBox" class="tka-duel-inner" style="font-size:20px;">YO</div>
              </div>
              <div id="battleMyScorePill" class="tka-mono" style="font-size:15px;font-weight:800;color:#ffffff;">0 pts</div>
            </div>

            <div style="display:flex;flex-direction:column;align-items:center;gap:6px;flex-shrink:0;">
              <div class="tka-vs-bolt" style="font-size:28px;">VS</div>
              <span id="battleOppStatusPill" class="tka-mono" style="font-size:10px;font-weight:800;padding:2px 8px;border-radius:999px;background:rgba(56,189,248,0.16);border:1px solid rgba(56,189,248,0.35);color:#7dd3fc;">LIVE</span>
            </div>

            <div style="display:flex;flex-direction:column;align-items:center;gap:6px;flex:1;min-width:0;">
              <div id="battleOppName" style="font-size:13.5px;font-weight:800;color:#ffffff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%;">Rival</div>
              <div class="tka-duel-ring crimson" style="width:68px;height:68px;">
                <div id="battleOppAvatarBox" class="tka-duel-inner" style="font-size:20px;">?</div>
              </div>
              <div id="battleOppScorePill" class="tka-mono" style="font-size:15px;font-weight:800;color:#ffffff;">0 pts</div>
            </div>
          </div>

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

          <!-- 2-COLUMN YOUR PROGRESS VS OPPONENT CARDS (INSPIRED BY SCREEN 5) -->
          <div class="tka-progress-split">
            <div class="tka-progress-card mine">
              <div style="font-size:10.5px;font-weight:700;color:#93c5fd;">Your Progress</div>
              <div id="battleMyProgressMin" class="tka-mono" style="font-size:15px;font-weight:900;color:#ffffff;margin-top:2px;">0 min</div>
              <div id="battleMyProgressPts" class="tka-mono" style="font-size:11.5px;font-weight:800;color:#34d399;margin-top:1px;">+0 pts</div>
            </div>
            <div class="tka-progress-card opp">
              <div style="font-size:10.5px;font-weight:700;color:#fda4af;">Opponent</div>
              <div id="battleOppProgressMin" class="tka-mono" style="font-size:15px;font-weight:900;color:#ffffff;margin-top:2px;">0 min</div>
              <div id="battleOppProgressPts" class="tka-mono" style="font-size:11.5px;font-weight:800;color:#fbbf24;margin-top:1px;">+0 pts</div>
            </div>
          </div>

          <!-- POMODORO CONTROLS, MAIN TIMER SETTINGS PILL & BREAK CHAT -->
          <div>
            <div style="display:flex;align-items:center;justify-content:center;gap:10px;margin-bottom:8px;">
              <button id="battleSkipBtn" type="button" class="tka-btn tka-btn-ghost" style="min-height:36px;padding:6px 14px;font-size:11.5px;" onclick="taskoraBattleSkip()">
                <i class="fa-solid fa-forward-step"></i><span>Break</span>
              </button>
              <span id="battlePomodoroSession" class="tka-mono" style="font-size:11.5px;font-weight:800;color:#c4b5fd;padding:6px 12px;border-radius:999px;background:rgba(255,255,255,0.06);">1 / 4</span>
              <button id="battleRestartBtn" type="button" class="tka-btn tka-btn-ghost" style="min-height:36px;padding:6px 14px;font-size:11.5px;" onclick="taskoraBattleRestart()" title="Reset Section">
                <i class="fa-solid fa-rotate-left"></i><span>Reset</span>
              </button>
            </div>

            <!-- MAIN FOCUS TIMER SETTINGS SYNC PILL -->
            <div style="display:flex;align-items:center;justify-content:center;margin-bottom:10px;">
              <button type="button" onclick="taskoraOpenMainTimerSettingsFromArena()" style="display:inline-flex;align-items:center;gap:7px;padding:5px 12px;border-radius:999px;background:rgba(255,255,255,0.06);border:1px solid rgba(167,139,250,0.25);color:#cbd5e1;font-size:10.5px;font-weight:700;cursor:pointer;" title="Loaded from Main Focus Timer Settings">
                <i class="fa-solid fa-sliders" style="color:#38bdf8;font-size:10px;"></i>
                <span id="battleMainPomoBadge" class="tka-mono">25m Focus · 5m Short · 15m Long / 4</span>
              </button>
            </div>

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

            <!-- STAY FOCUSED MOTIVATIONAL PILL -->
            <div class="tka-stay-focused-pill" style="margin-bottom:8px;">
              <span style="font-size:16px;">💡</span>
              <span id="battleTelemetryText">Stay focused! 💪</span>
            </div>

            <div style="display:flex;align-items:center;justify-content:space-between;font-size:11px;font-weight:700;color:#a5b4fc;padding:0 4px;">
              <span>Pool: <strong class="tka-mono" style="color:#fbbf24;"><span id="battleTimerStake">0</span> PTS</strong></span>
              <span>Goal Left: <strong id="battleTimerDeadline" class="tka-mono" style="color:#ffffff;">--:--</strong></span>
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
          <p style="position:relative;z-index:1;font-size:13.5px;font-weight:700;color:#e2e8f0;margin:8px 0 18px;">
            Challenge your friends, win together!
          </p>

          <div style="position:relative;z-index:1;display:flex;flex-direction:column;gap:11px;">
            <button type="button" class="tka-btn tka-btn-gold" style="width:100%;font-size:15.5px;" onclick="taskoraSetArenaView('create')">
              <span style="width:24px;height:24px;border-radius:50%;background:rgba(28,19,5,0.16);color:#1c1305;display:inline-flex;align-items:center;justify-content:center;font-size:13px;">
                <i class="fa-solid fa-swords fa-khanda"></i>
              </span>
              <span>Create Battle</span>
            </button>

            <button type="button" class="tka-btn tka-btn-blue" style="width:100%;font-size:15.5px;" onclick="taskoraSetArenaView('find')">
              <i class="fa-solid fa-gamepad" style="font-size:16px;"></i>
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

        <!-- ACTIVE BATTLES SECTION -->
        <div>
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;">
            <span style="font-size:15px;font-weight:800;color:#ffffff;">Active Battles</span>
            <button type="button" onclick="taskoraSetArenaView('find')" style="background:transparent;border:none;color:#93c5fd;font-size:12px;font-weight:800;cursor:pointer;display:inline-flex;align-items:center;gap:4px;">
              <span>See All</span>
              <i class="fa-solid fa-chevron-right" style="font-size:10px;"></i>
            </button>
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
                      const memberCount = Object.keys(ch.members || {}).length;
                      return `
                        <div class="tka-active-match-card" onclick="taskoraOpenBet('${escJsAttr(code)}')">
                          <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;">
                            <div style="display:flex;align-items:center;gap:10px;min-width:0;flex:1;">
                              <div style="width:40px;height:40px;border-radius:12px;background:rgba(56,189,248,0.18);border:1px solid rgba(56,189,248,0.4);color:#38bdf8;display:flex;align-items:center;justify-content:center;font-size:17px;flex-shrink:0;">
                                <i class="fa-solid ${getBattleMode(ch) === "minitasks" ? "fa-list-check" : "fa-stopwatch"}"></i>
                              </div>
                              <div style="min-width:0;">
                                <div style="font-size:13.5px;font-weight:800;color:#ffffff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(
                                  ch.title || "Focus Timer"
                                )}</div>
                                <div style="font-size:11px;color:#a5b4fc;margin-top:2px;">
                                  <i class="fa-solid fa-users" style="font-size:9.5px;margin-right:3px;"></i>${memberCount}/2 players · ${
                                    isLive ? fmt(remMs) : fmtMinutesLabel(ch.goalMinutes || 25)
                                  }
                                </div>
                              </div>
                            </div>

                            <div style="display:flex;align-items:center;gap:6px;flex-shrink:0;">
                              ${duelAvatarHTML(me?.name || getMyDisplayName(), "cyan", 30, me || playerProfile)}
                              <span class="tka-vs-bolt" style="font-size:11px;">VS</span>
                              ${duelAvatarHTML(opp?.name || "?", "crimson", 30, opp)}
                              <span style="margin-left:4px;padding:6px 13px;border-radius:999px;background:linear-gradient(180deg,#60a5fa,#2563eb);color:#ffffff;font-size:11.5px;font-weight:800;">
                                ${isLive ? "Enter" : "Room"}
                              </span>
                            </div>
                          </div>
                        </div>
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
        <div style="font-size:14.5px;font-weight:800;color:#ffffff;margin-bottom:8px;">Battle Settings</div>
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
          <!-- Row 4: Visual 4-Card Layout Selector (Inspired by Reference Design) -->
          <div style="padding-top:12px;">
            <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:4px;">
              <label class="tka-label" style="margin:0;">Select Layout</label>
              <span style="font-size:11px;font-weight:800;color:#fbbf24;">${esc(getBattleLayoutMeta(createForm.layout).title)}</span>
            </div>
            ${renderLayoutThumbnailSelector(createForm.layout, "taskoraSelectBattleLayout_create")}
          </div>
        </div>

        <button id="tkaGenerateBattleBtn" type="button" class="tka-btn tka-btn-gold" style="width:100%;font-size:15px;" onclick="createTaskoraChallenge()">
          <i class="fa-solid fa-khanda"></i>
          <span>Create Battle</span>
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
    const isMiniMode = getBattleMode(ch) === "minitasks";

    if (ch.status === "open" || ch.status === "ready") {
      const oppJoined = !!opp;
      return `
        <div class="tka-room-stage ${layoutClass}">
          <!-- CYAN VS CRIMSON PLAYER DUEL STAGE (SCREEN 4) -->
          <div style="display:flex;align-items:center;justify-content:space-around;gap:10px;margin:4px 0 18px;">
            <div style="display:flex;flex-direction:column;align-items:center;gap:7px;flex:1;min-width:0;">
              ${duelAvatarHTML(me?.name || getMyDisplayName(), "cyan", 82, me || playerProfile)}
              <div style="font-size:14px;font-weight:800;color:#ffffff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%;">
                ${esc(me?.name || getMyDisplayName())}
              </div>
              <div style="font-size:12px;font-weight:800;color:#34d399;display:inline-flex;align-items:center;gap:4px;">
                <span>Ready</span>
                <i class="fa-solid fa-circle-check"></i>
              </div>
            </div>

            <div class="tka-vs-bolt" style="font-size:34px;flex-shrink:0;">VS</div>

            <div style="display:flex;flex-direction:column;align-items:center;gap:7px;flex:1;min-width:0;">
              ${duelAvatarHTML(opp?.name || "?", "crimson", 82, opp)}
              <div style="font-size:14px;font-weight:800;color:#ffffff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%;">
                ${esc(opp?.name || "Waiting…")}
              </div>
              <div style="font-size:12px;font-weight:800;color:${oppJoined ? "#34d399" : "#fbbf24"};display:inline-flex;align-items:center;gap:4px;">
                <span>${oppJoined ? "Ready" : "Waiting"}</span>
                <i class="fa-solid ${oppJoined ? "fa-circle-check" : "fa-hourglass-half"}"></i>
              </div>
            </div>
          </div>

          ${
            ch.status === "open"
              ? `
                <div style="font-size:12px;color:#c4b5fd;margin-bottom:6px;">Share room code with your friend</div>
                <button type="button" class="tka-code-dashed-box" style="margin:0 0 14px;padding:12px 16px;" onclick="copyChallengeCode()" title="Tap to copy code">
                  <span class="tka-mono" style="font-size:26px;font-weight:900;letter-spacing:0.16em;color:#ffffff;">${esc(code)}</span>
                  <i class="fa-regular fa-copy" style="font-size:17px;color:#93c5fd;"></i>
                </button>
              `
              : `<div style="font-size:13.5px;font-weight:800;color:#34d399;margin-bottom:14px;">Both fighters ready! Starting battle…</div>`
          }

          <!-- BATTLE DETAILS CARD -->
          <div class="tka-subcard" style="padding:12px 14px;margin-bottom:16px;display:flex;align-items:center;gap:12px;text-align:left;">
            <div style="width:40px;height:40px;border-radius:12px;background:rgba(139,92,246,0.22);border:1px solid rgba(167,139,250,0.35);color:#c4b5fd;display:flex;align-items:center;justify-content:center;font-size:18px;flex-shrink:0;">
              <i class="fa-solid ${isMiniMode ? "fa-list-check" : "fa-stopwatch"}"></i>
            </div>
            <div style="min-width:0;flex:1;font-size:12px;line-height:1.45;">
              <div style="font-weight:800;color:#ffffff;">Battle Mode : ${isMiniMode ? "Focus Timer + Tasks" : "Focus Timer"}</div>
              <div class="tka-mono" style="color:#cbd5e1;">Stake : <strong style="color:#fbbf24;">${stakeValue} pts</strong> &nbsp;|&nbsp; Goal : <strong>${fmtMinutesLabel(ch.goalMinutes || 25)}</strong></div>
              <div style="color:#a5b4fc;">Deadline : ${fmtChallengeDeadline(ch)}</div>
            </div>
          </div>

          ${
            ch.status === "open"
              ? ch.createdBy === uid
                ? `<button type="button" class="tka-btn tka-btn-purple" style="width:100%;" onclick="taskoraLeaveChallenge('${escJsAttr(code)}')">
                    <i class="fa-solid fa-xmark"></i>
                    <span>Cancel Battle</span>
                  </button>`
                : `<button type="button" class="tka-btn tka-btn-gold" style="width:100%;" onclick="taskoraOpenJoinCode('${escJsAttr(code)}')">
                    Join Battle (${stakeValue} pts)
                  </button>`
              : me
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
    const isFailedDeadline = isDraw && ch.resultReason === "deadline";
    const claimed = !!me?.payoutApplied;
    const amount = stakeValue * 2;

    return `
      <div style="text-align:center;">
        ${
          isWin
            ? victoryTrophyRibbonSVG("VICTORY!", true)
            : isFailedDeadline
            ? battleFailedHourglassSVG()
            : isDraw
            ? victoryTrophyRibbonSVG("DRAW!", true)
            : defeatWingedBannerSVG()
        }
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
            <i class="fa-solid fa-house"></i> Back to Battles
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
        <!-- CYAN VS CRIMSON VS DUEL HEADER BANNER (INSPIRED BY SCREEN 3) -->
        <div class="tka-duel-banner">
          <div style="position:relative;z-index:1;display:flex;align-items:center;justify-content:space-around;gap:10px;">
            <div style="display:flex;flex-direction:column;align-items:center;gap:5px;">
              ${duelAvatarHTML(getMyDisplayName(), "cyan", 62, playerProfile)}
              <span style="font-size:11.5px;font-weight:800;color:#bae6fd;">${esc(getMyDisplayName())}</span>
            </div>
            <div class="tka-vs-bolt" style="font-size:36px;">VS</div>
            <div style="display:flex;flex-direction:column;align-items:center;gap:5px;">
              ${duelAvatarHTML("?", "crimson", 62, null)}
              <span style="font-size:11.5px;font-weight:800;color:#fecdd3;">Challenger</span>
            </div>
          </div>
        </div>

        <div class="tka-panel" style="padding:16px;text-align:center;">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;">
            <span style="font-size:13.5px;font-weight:800;color:#ffffff;">Enter Battle Code</span>
            <button type="button" onclick="taskoraRefreshPublicChallenges()" class="tka-icon-btn" style="width:32px;height:32px;" aria-label="Refresh">
              <i class="fa-solid fa-rotate" style="font-size:11px;"></i>
            </button>
          </div>

          <div style="display:flex;align-items:center;gap:8px;margin-bottom:12px;">
            <input
              id="tkaQuickCodeInput"
              type="text"
              maxlength="6"
              value="${esc(joinInputCode)}"
              oninput="this.value=this.value.toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,6)"
              placeholder="e.g. 7F3K9"
              class="tka-input tka-mono"
              style="font-size:20px;font-weight:900;text-align:center;letter-spacing:0.2em;text-transform:uppercase;"
            />
          </div>

          <button type="button" onclick="taskoraOpenJoinCode(document.getElementById('tkaQuickCodeInput').value)" class="tka-btn tka-btn-purple" style="width:100%;font-size:15px;">
            <i class="fa-solid fa-user-group"></i>
            <span>Join Battle</span>
          </button>
        </div>

        <!-- BATTLE RULES CARD (SCREEN 3) -->
        <div class="tka-subcard" style="padding:12px 16px;text-align:center;">
          <div style="font-size:13px;font-weight:800;color:#ffffff;margin-bottom:6px;">Battle Rules</div>
          <div style="font-size:11.5px;color:#cbd5e1;line-height:1.55;">
            <div>✦ Complete the focus goal first</div>
            <div>✦ Higher points win the prize pool!</div>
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
              <div class="tka-panel" style="padding:22px 16px;text-align:center;">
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
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:4px;">
            <label class="tka-label" style="margin:0;">Select Layout</label>
            <span style="font-size:11px;font-weight:800;color:#fbbf24;">${esc(getBattleLayoutMeta(joinTaskForm.layout).title)}</span>
          </div>
          ${renderLayoutThumbnailSelector(joinTaskForm.layout, "taskoraSelectBattleLayout_join")}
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
                    const isOpen = expandedHistoryCode === code;
                    const opp = Object.values(h.members || {}).find((m) => m.uid !== uid);
                    const myRes = h.results?.[uid];
                    const oppRes = opp ? h.results?.[opp.uid] : null;
                    const stakeVal = Number(h.stake || 0);
                    const deltaLabel = isWin
                      ? `+${stakeVal * 2} pts`
                      : isLoss
                      ? `-${stakeVal} pts`
                      : h.status === "draw"
                      ? "0 pts"
                      : "Ended";
                    const deltaColor = isWin ? "#34d399" : isLoss ? "#fb7185" : "#94a3b8";

                    return `
                      <div class="tka-panel" style="overflow:hidden;">
                        <button type="button" onclick="taskoraToggleHistoryRow('${escJsAttr(code)}')" style="width:100%;padding:13px 15px;background:transparent;border:none;display:flex;align-items:center;justify-content:space-between;gap:12px;cursor:pointer;text-align:left;">
                          <div style="display:flex;align-items:center;gap:12px;min-width:0;">
                            <div style="width:40px;height:40px;border-radius:12px;background:${
                              isWin
                                ? "rgba(251,191,36,0.16)"
                                : isLoss
                                ? "rgba(244,63,94,0.16)"
                                : "rgba(139,92,246,0.2)"
                            };border:1px solid ${
                              isWin
                                ? "rgba(251,191,36,0.4)"
                                : isLoss
                                ? "rgba(244,63,94,0.4)"
                                : "rgba(167,139,250,0.3)"
                            };display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;font-size:17px;color:${
                              isWin ? "#fbbf24" : isLoss ? "#fb7185" : "#c4b5fd"
                            };">
                              <i class="fa-solid ${isWin ? "fa-trophy" : isLoss ? "fa-xmark" : "fa-scale-balanced"}"></i>
                            </div>
                            <div style="min-width:0;">
                              <div style="font-size:14px;font-weight:800;color:#ffffff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
                                VS ${esc(opp?.name || "Rival")}
                              </div>
                              <div style="font-size:11px;color:#a5b4fc;margin-top:2px;">
                                ${isMini ? "Timer + Tasks" : "Focus Timer"} • ${fmtMinutesLabel(h.goalMinutes || 25)}
                              </div>
                            </div>
                          </div>

                          <div style="text-align:right;flex-shrink:0;">
                            <div class="tka-mono" style="font-size:13px;font-weight:900;color:${deltaColor};">
                              ${deltaLabel}
                            </div>
                            <div style="font-size:10px;color:#94a3b8;margin-top:2px;">
                              ${fmtHistoryDate(h.endedAt || h.createdAt)}
                            </div>
                          </div>
                        </button>

                        ${
                          isOpen
                            ? `
                          <div style="padding:10px 16px 14px;border-top:1px solid rgba(255,255,255,0.08);font-size:11.5px;color:#cbd5e1;display:flex;align-items:center;justify-content:space-between;gap:8px;">
                            <span>${esc(h.title || "Focus Battle")} · ${
                                myRes && oppRes
                                  ? `${fmtScoreNum(myRes.totalBattleScore)} vs ${fmtScoreNum(oppRes.totalBattleScore)} pts`
                                  : fmtMinutesLabel(h.goalMinutes || 25)
                              }</span>
                            <span class="tka-mono" style="color:#fbbf24;">Stake: ${stakeVal} pts</span>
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
          <div style="display:inline-flex;align-items:center;gap:8px;">
            <span style="width:28px;height:28px;border-radius:9px;background:linear-gradient(180deg,rgba(251,191,36,0.28),rgba(217,119,6,0.2));border:1px solid rgba(251,191,36,0.45);display:inline-flex;align-items:center;justify-content:center;">
              <i class="fa-solid fa-crown" style="color:#fbbf24;font-size:14px;"></i>
            </span>
            <span style="font-size:18px;font-weight:900;color:#ffffff;letter-spacing:-0.02em;">Challenge</span>
          </div>
        `;
      } else {
        const pageTitle = isEditingProfile
          ? "Fighter Profile"
          : activeCh
          ? activeCh.status === "open" || activeCh.status === "ready"
            ? "Battle Room"
            : activeCh.title || "Focus Battle"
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
          // Automatically resume & start the focus timer from where the user stopped when break finishes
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
    const me = ch?.members?.[uid];
    if (me?.runningSince) {
      notifyToast("Focus timer keeps running in background", "info");
    }
    $("battleTimerScreen")?.classList.remove("active");
    activeCode = "";
    currentView = "lobby";
    render(true);
    syncBodyScrollLock();
  };

  window.taskoraToggleBattleTimer = async () => {
    const ch = activeCode ? allChallenges[activeCode] : null;
    if (!ch || ch.status !== "active") {
      showError("Battle is not active yet.");
      return;
    }
    const ctx = ensureBattlePomodoro(activeCode, ch);
    const me = ch.members?.[uid];
    if (!ctx || !me) return;
    if (me.finishedAt) {
      notifyToast("You already completed your focus target!", "success");
      return;
    }

    const goalMs = Number(ch.goalMinutes ?? ch.goal ?? 25) * 60000;
    const mode = getBattleMode(ch);
    const isMini = mode === "minitasks";
    const { task, timer } = ctx;
    const now = nowMs();
    const phase = task.focus.phase || "work";
    const isBreakPhase = phase === "short" || phase === "long";

    if (isBreakPhase) {
      const defaults = getPomoDefaults();
      const defaultBreakSec =
        (phase === "short" ? Number(task.focus.shortMin || defaults.short) : Number(task.focus.longMin || defaults.long)) *
        60;
      if (!timer.running) {
        const remSec = Math.max(1, Number(task.focus.remainingSec || defaultBreakSec));
        timer.running = true;
        timer.phaseEndAt = now + remSec * 1000;
        timer.endAt = timer.phaseEndAt;
        triggerMainTimerFeedback(remSec === defaultBreakSec ? "break_start" : "resume");
      } else {
        if (timer.phaseEndAt) {
          task.focus.remainingSec = Math.max(1, Math.ceil((timer.phaseEndAt - now) / 1000));
        }
        timer.running = false;
        timer.phaseEndAt = null;
        timer.endAt = null;
        triggerMainTimerFeedback("pause");
      }
      save();
      await runSafeTransaction(ref(db, "challenges/" + activeCode + "/members/" + uid), (cur) => {
        if (!cur) return;
        cur.runningSince = null;
        cur.phase = phase;
        cur.stage = "break";
        return cur;
      });
      updateBattleTimerUI();
      return;
    }

    if (!me.runningSince) {
      const isFreshStart =
        Number(me.elapsedMs || 0) === 0 &&
        Number(task.focus.sessionCount || 0) === 0 &&
        !task.focus.savedWorkRemainingSec;
      const remSec = Math.max(1, Number(task.focus.remainingSec || getEffectiveWorkMinutes(ch, task) * 60));
      task.focus.savedWorkRemainingSec = null;
      setLocalSavedWorkSec(activeCode, null);
      timer.running = true;
      timer.phaseEndAt = now + remSec * 1000;
      timer.endAt = timer.phaseEndAt;
      save();
      triggerMainTimerFeedback(isFreshStart ? "start" : "resume");
      await runSafeTransaction(ref(db, "challenges/" + activeCode + "/members/" + uid), (cur) => {
        if (!cur || cur.runningSince || cur.finishedAt) return;
        cur.runningSince = now;
        cur.phase = "work";
        cur.stage = "in_progress";
        cur.savedWorkRemainingSec = null;
        return cur;
      });
    } else {
      const added = Math.max(0, now - Number(me.runningSince));
      const newElapsed = Math.min(goalMs, Number(me.elapsedMs || 0) + added);
      const reachedGoal = newElapsed >= goalMs;
      if (task.focus.phase === "work") {
        task.focus.totalFocusSec = (Number(task.focus.totalFocusSec) || 0) + Math.floor(added / 1000);
      }
      const pausedRemSec = timer.phaseEndAt
        ? Math.max(1, Math.ceil((timer.phaseEndAt - now) / 1000))
        : Math.max(1, Number(task.focus.remainingSec || 1));
      task.focus.remainingSec = pausedRemSec;
      task.focus.savedWorkRemainingSec = reachedGoal ? null : pausedRemSec;
      setLocalSavedWorkSec(activeCode, reachedGoal ? null : pausedRemSec);
      timer.running = false;
      timer.phaseEndAt = null;
      timer.endAt = null;
      save();
      triggerMainTimerFeedback(reachedGoal ? "victory" : "pause");
      await runSafeTransaction(ref(db, "challenges/" + activeCode + "/members/" + uid), (cur) => {
        if (!cur || !cur.runningSince) return;
        const delta = Math.max(0, now - Number(cur.runningSince));
        const nextMs = Math.min(goalMs, Number(cur.elapsedMs || 0) + delta);
        const done = nextMs >= goalMs;
        const scoreObj = computeBattleScore(nextMs, Number(cur.completedMiniTasksCount || 0), isMini, done);
        cur.elapsedMs = nextMs;
        cur.runningSince = null;
        cur.phase = "work";
        cur.savedWorkRemainingSec = done ? null : pausedRemSec;
        if (done) {
          cur.finishedAt = now;
          cur.stage = "completed";
        } else {
          cur.stage = "in_progress";
        }
        cur.battleScore = scoreObj.totalPoints;
        return cur;
      });
      await checkBattleCompletionOrDeadline(activeCode, allChallenges[activeCode]);
    }
    updateBattleTimerUI();
  };

  window.taskoraBattleSkip = async () => {
    const ch = activeCode ? allChallenges[activeCode] : null;
    if (!ch || ch.status !== "active") return;
    const ctx = ensureBattlePomodoro(activeCode, ch);
    if (!ctx) return;
    const { task, timer } = ctx;
    const now = nowMs();
    const me = ch.members?.[uid];
    const defaults = getPomoDefaults();
    const effectiveWork = getEffectiveWorkMinutes(ch, task);
    const shortMin = Math.max(1, Number(task.focus.shortMin || defaults.short));
    const longMin = Math.max(1, Number(task.focus.longMin || defaults.long));
    const longEvery = Math.max(1, Number(task.focus.longEvery || defaults.every));
    const goalMs = Number(ch.goalMinutes ?? ch.goal ?? 25) * 60000;
    const isMini = getBattleMode(ch) === "minitasks";
    const wasWorkPhase = (task.focus.phase || "work") === "work";

    if (wasWorkPhase) {
      // Going to Break: save exact stopped remaining work seconds so returning from break continues here
      let stoppedWorkRemSec = Math.max(1, Number(task.focus.remainingSec || effectiveWork * 60));
      if (me?.runningSince && timer.phaseEndAt) {
        stoppedWorkRemSec = Math.max(1, Math.ceil((timer.phaseEndAt - now) / 1000));
      } else if (me?.runningSince) {
        const addedSec = Math.floor(Math.max(0, now - Number(me.runningSince)) / 1000);
        stoppedWorkRemSec = Math.max(1, stoppedWorkRemSec - addedSec);
      }

      task.focus.savedWorkRemainingSec = stoppedWorkRemSec;
      setLocalSavedWorkSec(activeCode, stoppedWorkRemSec);
      const useLongBreak = task.focus.sessionCount > 0 && task.focus.sessionCount % longEvery === 0;
      const nextPhase = useLongBreak ? "long" : "short";
      const breakSec = (useLongBreak ? longMin : shortMin) * 60;

      task.focus.phase = nextPhase;
      task.focus.remainingSec = breakSec;
      timer.running = true;
      timer.phaseEndAt = now + breakSec * 1000;
      timer.endAt = timer.phaseEndAt;

      triggerMainTimerFeedback("break_start");

      if (db && uid) {
        await runSafeTransaction(ref(db, "challenges/" + activeCode + "/members/" + uid), (cur) => {
          if (!cur) return;
          let nextMs = Number(cur.elapsedMs || 0);
          if (cur.runningSince && (!cur.phase || cur.phase === "work")) {
            const added = Math.max(0, now - Number(cur.runningSince));
            nextMs = Math.min(goalMs, nextMs + added);
          }
          const done = nextMs >= goalMs;
          const scoreObj = computeBattleScore(nextMs, Number(cur.completedMiniTasksCount || 0), isMini, done);
          cur.elapsedMs = nextMs;
          cur.runningSince = null;
          cur.savedWorkRemainingSec = done ? null : stoppedWorkRemSec;
          cur.phase = done ? "work" : nextPhase;
          if (done) {
            cur.finishedAt = now;
            cur.stage = "completed";
          } else {
            cur.stage = "break";
          }
          cur.battleScore = scoreObj.totalPoints;
          return cur;
        });
        await checkBattleCompletionOrDeadline(activeCode, allChallenges[activeCode]);
      }
    } else {
      // Coming back from Break: restore stopped remaining time and immediately start the focus timer
      const myElapsed = getValidElapsedMs(me, goalMs);
      const remGoalSec = Math.max(1, Math.ceil(Math.max(1000, goalMs - myElapsed) / 1000));
      const savedSec = Number(
        task.focus.savedWorkRemainingSec || me?.savedWorkRemainingSec || getLocalSavedWorkSec(activeCode) || 0
      );
      const restoredWorkSec =
        savedSec > 0 ? Math.min(savedSec, remGoalSec) : Math.min(effectiveWork * 60, remGoalSec);

      task.focus.phase = "work";
      task.focus.remainingSec = restoredWorkSec;
      task.focus.savedWorkRemainingSec = null;
      setLocalSavedWorkSec(activeCode, null);
      timer.running = true;
      timer.phaseEndAt = now + restoredWorkSec * 1000;
      timer.endAt = timer.phaseEndAt;

      triggerMainTimerFeedback("resume");

      if (db && uid) {
        await runSafeTransaction(ref(db, "challenges/" + activeCode + "/members/" + uid), (cur) => {
          if (!cur || cur.finishedAt) return;
          cur.runningSince = now;
          cur.phase = "work";
          cur.stage = "in_progress";
          cur.savedWorkRemainingSec = null;
          return cur;
        });
      }
    }

    save();
    updateBattleTimerUI();
  };

  window.taskoraBattleRestart = async () => {
    const ch = activeCode ? allChallenges[activeCode] : null;
    if (!ch || ch.status !== "active") return;
    const ctx = ensureBattlePomodoro(activeCode, ch);
    if (!ctx) return;
    const { task, timer } = ctx;
    const defaults = getPomoDefaults();
    const f = task.focus;
    const sec =
      (f.phase === "work"
        ? getEffectiveWorkMinutes(ch, task)
        : f.phase === "short"
        ? Number(f.shortMin || defaults.short)
        : Number(f.longMin || defaults.long)) * 60;
    f.remainingSec = sec;
    if (f.phase === "work") {
      f.savedWorkRemainingSec = null;
      setLocalSavedWorkSec(activeCode, null);
    }
    if (timer.running) {
      timer.phaseEndAt = nowMs() + sec * 1000;
      timer.endAt = timer.phaseEndAt;
    }
    save();
    triggerMainTimerFeedback("click");
    updateBattleTimerUI();
  };

  window.taskoraSendBattleChat = async () => {
    const ch = activeCode ? allChallenges[activeCode] : null;
    if (!db || !uid || !ch || ch.status !== "active") return;
    const me = ch.members?.[uid];
    const ctx = tickBattlePomodoro(activeCode, ch, me);
    const phase = ctx?.task?.focus?.phase || "work";

    if (phase !== "short" && phase !== "long") {
      notifyToast("Chat is only available during a Break!", "error");
      updateBattleTimerUI();
      return;
    }

    const inp = $("battleChatInput");
    const text = String(inp?.value || "").trim().slice(0, 160);
    if (!text) return;

    try {
      const ts = nowMs();
      const msgId = `${ts}_${uid.slice(0, 6)}_${Math.random().toString(36).slice(2, 5)}`;
      if (inp) inp.value = "";
      await set(ref(db, "challenges/" + activeCode + "/chat/" + msgId), {
        id: msgId,
        uid,
        name: me?.name || getMyDisplayName(),
        text,
        phase,
        createdAt: ts,
      });
      playTacticalSfx("click");
    } catch (e) {
      showError(permHint(e));
    }
  };

  function updateBattleTimerUI() {
    const ch = activeCode ? allChallenges[activeCode] : null;
    if (!ch) return;

    const timerScreen = $("battleTimerScreen");
    if (timerScreen) {
      BATTLE_LAYOUTS.forEach((l) => timerScreen.classList.remove(`tka-layout-${l.id}`));
      const activeLayout = getBattleLayoutMeta(joinTaskForm.layout || ch.layout || createForm.layout).id;
      timerScreen.classList.add(`tka-layout-${activeLayout}`);
    }

    const me = ch.members?.[uid];
    const opp = Object.values(ch.members || {}).find((m) => m.uid !== uid);
    const goalMs = Number(ch.goalMinutes ?? ch.goal ?? 25) * 60000;
    const mode = getBattleMode(ch);
    const isMini = mode === "minitasks";

    const myElapsed = getValidElapsedMs(me, goalMs);
    const oppElapsed = getValidElapsedMs(opp, goalMs);

    const ctx = ch.status === "active" ? tickBattlePomodoro(activeCode, ch, me) : null;
    const f = ctx?.task?.focus;

    const priv = myPrivateSelections[activeCode];
    const privTasks = Array.isArray(priv?.miniTasks) ? priv.miniTasks : [];
    const myDoneMiniCount = privTasks.length
      ? new Set(privTasks.filter((m) => m.completed).map((m) => String(m.id))).size
      : Number(me?.completedMiniTasksCount || 0);
    const oppDoneMiniCount = Number(opp?.completedMiniTasksCount || 0);

    const myScoreObj = computeBattleScore(myElapsed, myDoneMiniCount, isMini, !!me?.finishedAt);
    const oppScoreObj = computeBattleScore(oppElapsed, oppDoneMiniCount, isMini, !!opp?.finishedAt);

    if ($("battleTimerTitle")) $("battleTimerTitle").textContent = ch.title || "Focus Battle";
    if ($("battleTimerStake")) $("battleTimerStake").textContent = Number(ch.stake || 0) * 2;

    const sfxBtn = $("battleSfxToggleBtn");
    if (sfxBtn) {
      sfxBtn.innerHTML = battleSoundEnabled
        ? '<i class="fa-solid fa-volume-high" style="font-size:12px;"></i>'
        : '<i class="fa-solid fa-volume-xmark" style="font-size:12px;color:#94a3b8;"></i>';
    }

    const myNameStr = me?.name || getMyDisplayName();
    if ($("battleMyName")) $("battleMyName").textContent = myNameStr;
    applyDuelAvatarToElement($("battleMyAvatarBox"), myNameStr, me || playerProfile);

    if ($("battleMyScorePill")) {
      $("battleMyScorePill").textContent = `${fmtScoreNum(myScoreObj.totalPoints)} pts`;
    }
    if ($("battleMyProgressMin")) {
      $("battleMyProgressMin").textContent = `${Math.floor(myElapsed / 60000)} min`;
    }
    if ($("battleMyProgressPts")) {
      $("battleMyProgressPts").textContent = `+${fmtScoreNum(myScoreObj.totalPoints)} pts`;
    }

    const oppNameStr = opp?.name || "Rival";
    if ($("battleOppName")) $("battleOppName").textContent = oppNameStr;
    applyDuelAvatarToElement($("battleOppAvatarBox"), oppNameStr, opp);

    if ($("battleOppScorePill")) {
      $("battleOppScorePill").textContent = `${fmtScoreNum(oppScoreObj.totalPoints)} pts`;
    }
    if ($("battleOppProgressMin")) {
      $("battleOppProgressMin").textContent = `${Math.floor(oppElapsed / 60000)} min`;
    }
    if ($("battleOppProgressPts")) {
      $("battleOppProgressPts").textContent = `+${fmtScoreNum(oppScoreObj.totalPoints)} pts`;
    }

    const diffPts = Math.round((myScoreObj.totalPoints - oppScoreObj.totalPoints) * 10) / 10;
    const teleEl = $("battleTelemetryText");
    if (teleEl) {
      if (me?.finishedAt) {
        teleEl.textContent = "Target complete! Waiting for rival… 🎉";
      } else if (diffPts > 0.2) {
        teleEl.textContent = `You're ahead by +${fmtScoreNum(diffPts)} pts! Keep going! 🔥`;
        if (lastLeadState === "behind" && me?.runningSince) playTacticalSfx("lead");
        lastLeadState = "ahead";
      } else if (diffPts < -0.2) {
        teleEl.textContent = `Stay focused! Rival leads by ${fmtScoreNum(Math.abs(diffPts))} pts 💪`;
        lastLeadState = "behind";
      } else {
        teleEl.textContent = "Stay focused! 💪";
      }
    }

    const oppPill = $("battleOppStatusPill");
    if (oppPill) {
      const oppDone = !!opp?.finishedAt || oppElapsed >= goalMs;
      const oppOnBreak = opp?.phase === "short" || opp?.phase === "long" || opp?.stage === "break";
      const oppActive = !!opp?.runningSince || oppElapsed > 0 || opp?.stage === "in_progress";
      if (oppDone) {
        oppPill.textContent = "DONE";
        oppPill.style.color = "#34d399";
      } else if (oppOnBreak && !opp?.runningSince) {
        oppPill.textContent = "ON BREAK";
        oppPill.style.color = "#fbbf24";
      } else if (oppActive) {
        oppPill.textContent = opp?.runningSince ? "FOCUSING" : "PAUSED";
        oppPill.style.color = "#7dd3fc";
      } else {
        oppPill.textContent = "READY";
        oppPill.style.color = "#fbbf24";
      }
    }

    const checklistBox = $("battlePrivateChecklistBox");
    if (checklistBox) {
      if (isMini) {
        checklistBox.classList.remove("tka-hidden");
        checklistBox.innerHTML = `
          <div class="tka-panel" style="padding:10px 12px;">
            <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;">
              <span style="font-size:11px;font-weight:800;color:#e2e8f0;">Private Mini-Tasks</span>
              <span class="tka-mono" style="font-size:10.5px;font-weight:800;color:#fbbf24;">${myDoneMiniCount}/${privTasks.length} Done</span>
            </div>
            <div style="display:flex;flex-direction:column;gap:5px;max-height:105px;overflow-y:auto;">
              ${
                privTasks.length
                  ? privTasks
                      .map(
                        (mt) => `
                    <label class="tka-mini-opt ${mt.completed ? "checked" : ""}" style="padding:7px 10px;">
                      <input
                        type="checkbox"
                        ${mt.completed ? "checked" : ""}
                        onchange="taskoraToggleBattleChecklistItem('${escJsAttr(mt.id)}')"
                      />
                      <span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:11.5px;font-weight:700;${
                        mt.completed ? "text-decoration:line-through;color:#94a3b8;" : "color:#ffffff;"
                      }">${esc(mt.title)}</span>
                      <span class="tka-mono" style="font-size:10px;font-weight:800;color:${
                        mt.completed ? "#34d399" : "#94a3b8"
                      };">${mt.completed ? "+" + POINTS_PER_MINI_TASK : "0"}</span>
                    </label>
                  `
                      )
                      .join("")
                  : `<div style="font-size:11px;color:#a5b4fc;text-align:center;padding:6px;">No mini-tasks selected</div>`
              }
            </div>
          </div>
        `;
      } else {
        checklistBox.classList.add("tka-hidden");
        checklistBox.innerHTML = "";
      }
    }

    const defaults = getPomoDefaults();
    const effectiveWork = getEffectiveWorkMinutes(ch, ctx?.task);
    const totalSec = f
      ? (f.phase === "work"
          ? effectiveWork
          : f.phase === "short"
          ? Number(f.shortMin || defaults.short)
          : Number(f.longMin || defaults.long)) * 60
      : effectiveWork * 60;
    const remSec = f ? Math.max(0, Number(f.remainingSec || 0)) : totalSec;

    if ($("battleTimerClock")) $("battleTimerClock").textContent = fmt(remSec * 1000);

    const phaseEl = $("battlePomodoroPhase");
    if (phaseEl) {
      if (me?.finishedAt) {
        phaseEl.textContent = "Completed";
        phaseEl.style.color = "#34d399";
      } else if (!f || f.phase === "work") {
        phaseEl.textContent = "Focus Time";
        phaseEl.style.color = "#cbd5e1";
      } else if (f.phase === "short") {
        phaseEl.textContent = "Short Break";
        phaseEl.style.color = "#fbbf24";
      } else {
        phaseEl.textContent = "Long Break";
        phaseEl.style.color = "#38bdf8";
      }
    }
    if ($("battlePomodoroSession")) {
      const longEvery = Math.max(1, Number(f?.longEvery || defaults.every));
      const completedInCycle = (Number(f?.sessionCount) || 0) % longEvery;
      $("battlePomodoroSession").textContent = `${completedInCycle + 1} / ${longEvery}`;
    }

    const pomoBadge = $("battleMainPomoBadge");
    if (pomoBadge) {
      pomoBadge.textContent = `${effectiveWork}m Focus · ${defaults.short}m Short · ${defaults.long}m Long / ${defaults.every}`;
    }

    const ring = $("battleTimerRingProgress");
    if (ring) {
      const r = 51;
      const circ = 2 * Math.PI * r;
      ring.setAttribute("stroke-dasharray", circ.toFixed(2));
      const ratio = totalSec > 0 ? Math.min(1, Math.max(0, remSec / totalSec)) : 0;
      ring.setAttribute("stroke-dashoffset", (circ * (1 - ratio)).toFixed(2));
      ring.setAttribute("stroke", !f || f.phase === "work" ? "url(#tkaRingEmerald)" : "url(#tkaRingBreak)");
    }

    const isBreakPhase = !!f && (f.phase === "short" || f.phase === "long");
    const isPhaseRunning = isBreakPhase ? !!ctx?.timer?.running : !!me?.runningSince;

    const ringBox = $("battleRingBox");
    if (ringBox) {
      ringBox.classList.toggle("engaged", !isBreakPhase && !!me?.runningSince && !me?.finishedAt);
    }

    const skipBtn = $("battleSkipBtn");
    if (skipBtn) {
      const skipSpan = skipBtn.querySelector("span");
      if (skipSpan) skipSpan.textContent = !isBreakPhase ? "Break" : "Focus";
    }

    const chatCard = $("battleChatBox");
    const chatBadge = $("battleChatLockBadge");
    const chatFeed = $("battleChatMessages");
    const chatInput = $("battleChatInput");
    const chatSend = $("battleChatSendBtn");
    const msgs = battleChats[activeCode] || [];

    if (chatCard) chatCard.classList.toggle("unlocked", isBreakPhase);
    if (chatBadge) {
      if (isBreakPhase) {
        chatBadge.style.background = "rgba(52,211,153,0.2)";
        chatBadge.style.borderColor = "rgba(52,211,153,0.45)";
        chatBadge.style.color = "#6ee7b7";
        chatBadge.innerHTML = '<i class="fa-solid fa-lock-open" style="margin-right:4px;"></i>BREAK CHAT OPEN';
      } else {
        chatBadge.style.background = "rgba(244,63,94,0.18)";
        chatBadge.style.borderColor = "rgba(244,63,94,0.35)";
        chatBadge.style.color = "#fda4af";
        chatBadge.innerHTML = `<i class="fa-solid fa-lock" style="margin-right:4px;"></i>BREAK ONLY${msgs.length ? ` (${msgs.length})` : ""}`;
      }
    }
    if (chatInput) {
      chatInput.disabled = !isBreakPhase;
      chatInput.placeholder = isBreakPhase
        ? "Message your rival during break…"
        : "Chat unlocks during Break…";
    }
    if (chatSend) {
      chatSend.disabled = !isBreakPhase;
    }
    if (chatFeed) {
      if (isBreakPhase) {
        chatFeed.classList.remove("tka-hidden");
        const nextFeedHtml = msgs.length
          ? msgs
              .map((m) => {
                const isMine = m.uid === uid;
                return `
                  <div class="tka-chat-msg ${isMine ? "mine" : "theirs"}">
                    ${!isMine ? `<div style="font-size:9.5px;font-weight:800;color:#fda4af;margin-bottom:2px;">${esc(m.name || "Rival")}</div>` : ""}
                    <div>${esc(m.text)}</div>
                  </div>
                `;
              })
              .join("")
          : `<div style="font-size:11px;color:#a5b4fc;text-align:center;padding:6px 0;">Break unlocked! Say hi to your rival 👋</div>`;
        if (chatFeed.dataset.renderedSig !== `${msgs.length}:${msgs[msgs.length - 1]?.id || ""}`) {
          chatFeed.dataset.renderedSig = `${msgs.length}:${msgs[msgs.length - 1]?.id || ""}`;
          chatFeed.innerHTML = nextFeedHtml;
          chatFeed.scrollTop = chatFeed.scrollHeight;
        }
      } else {
        chatFeed.classList.add("tka-hidden");
      }
    }

    const toggle = $("battleTimerToggle");
    if (toggle) {
      if (me?.finishedAt) {
        toggle.disabled = true;
        toggle.className = "tka-ring-center-btn";
        toggle.innerHTML = '<i class="fa-solid fa-check"></i>';
      } else {
        toggle.disabled = false;
        if (isPhaseRunning) {
          toggle.className = "tka-ring-center-btn";
          toggle.innerHTML = '<i class="fa-solid fa-pause"></i>';
        } else {
          toggle.className = "tka-ring-center-btn paused";
          toggle.innerHTML = '<i class="fa-solid fa-play" style="margin-left:2px;"></i>';
        }
      }
    }

    if ($("battleTimerDeadline")) {
      $("battleTimerDeadline").textContent = ch.endsAt ? fmt(Math.max(0, ch.endsAt - nowMs())) : "--:--";
    }
  }

  /* ==========================================================================
     CHALLENGE CREATION & MATCHMAKING ACTIONS
     ========================================================================== */

  window.createTaskoraChallenge = async () => {
    const createBtn = $("tkaGenerateBattleBtn");
    if (createBtn && createBtn.disabled) return;
    try {
      if (!db || !uid) throw Error("Not signed in.");
      const me = getMyDisplayName();
      if (!playerProfile?.name) {
        currentView = "lobby";
        render(true);
        throw Error("Create your fighter profile first.");
      }

      const mode = createForm.mode === "minitasks" ? "minitasks" : "timer";
      const layout = getBattleLayoutMeta(createForm.layout).id;
      const titleInput = $("tkaCreateTitle")?.value;
      const title =
        String(titleInput !== undefined ? titleInput : createForm.title || "").trim().slice(0, 40) ||
        (mode === "minitasks" ? "Focus Timer + Tasks" : "Focus Timer");
      const goal = getCreateGoalMinutes();
      const stake = Math.max(1, Number(createForm.stake || 0));
      const deadlineMinutes = getCreateDeadlineMinutes();
      const deadlineHours = Math.round((deadlineMinutes / 60) * 100) / 100;

      if (points() < stake) {
        openPointsModal(stake, "Not Enough Points", "Lower your stake or earn more points first.");
        return;
      }

      let privatePayload = null;
      if (mode === "minitasks") {
        privatePayload = buildPrivateSelectionPayload(createForm);
      }

      if (createBtn) createBtn.disabled = true;

      let code = "";
      for (let i = 0; i < 6; i++) {
        const candidate = Math.random().toString(36).slice(2, 8).toUpperCase();
        const existing = await get(ref(db, "challenges/" + candidate));
        if (!existing.exists()) {
          code = candidate;
          break;
        }
      }
      if (!code) throw Error("Could not generate room code. Please try again.");

      const now = nowMs();
      const myPhotoUrl = getHostProfileInfo().photoUrl || playerProfile?.photoUrl || "";

      const data = {
        code,
        mode,
        layout,
        title,
        goalMinutes: goal,
        stake,
        deadlineHours,
        deadlineMinutes,
        status: "open",
        createdBy: uid,
        creatorName: me,
        creatorAvatarId: "",
        creatorAvatarUrl: "",
        creatorPhotoUrl: myPhotoUrl,
        createdAt: now,
        members: {
          [uid]: {
            uid,
            name: me,
            avatarId: "",
            avatarUrl: "",
            photoUrl: myPhotoUrl,
            joinedAt: now,
            elapsedMs: 0,
            runningSince: null,
            stage: "waiting",
            stakePaid: false,
            payoutApplied: false,
            selectedMiniTasksCount: privatePayload ? privatePayload.selectedCount : 0,
            completedMiniTasksCount: 0,
            battleScore: 0,
          },
        },
      };

      await set(ref(db, "challenges/" + code), data);
      if (privatePayload) {
        await set(ref(db, "challenges/" + code + "/privateSelections/" + uid), privatePayload);
        myPrivateSelections[code] = privatePayload;
      }
      await set(ref(db, "publicChallenges/" + code), {
        code,
        mode,
        layout,
        title,
        goalMinutes: goal,
        stake,
        deadlineHours,
        deadlineMinutes,
        status: "open",
        createdBy: uid,
        creatorName: me,
        creatorAvatarId: "",
        creatorAvatarUrl: "",
        creatorPhotoUrl: myPhotoUrl,
        createdAt: now,
      }).catch(() => {});

      await indexCode(code);
      allChallenges[code] = data;
      prevChallengeStates[code] = { status: "open", memberCount: 1 };
      activeCode = code;
      currentView = "match";
      isChallengeOpen = true;
      watchCode(code);
      playTacticalSfx("engage");
      render(true);
      await copyTextSafe(code, "Battle created! Code copied: " + code);
    } catch (e) {
      showError(permHint(e));
    } finally {
      if (createBtn) createBtn.disabled = false;
    }
  };

  window.joinTaskoraChallenge = async (rawCode) => {
    const acceptBtn = $("tkaAcceptBattleBtn");
    if (acceptBtn && acceptBtn.disabled) return;
    try {
      if (!db || !uid) throw Error("Not signed in.");
      const me = getMyDisplayName();
      if (!playerProfile?.name) {
        currentView = "lobby";
        render(true);
        throw Error("Create your fighter profile first.");
      }
      const code = String(rawCode || $("challengeJoinCode")?.value || "")
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, "")
        .slice(0, 6);
      if (!code || code.length < 5) throw Error("Enter a valid battle code.");

      if (acceptBtn) acceptBtn.disabled = true;

      const snap = await get(ref(db, "challenges/" + code));
      if (!snap.exists()) throw Error("Battle not found.");
      const existing = snap.val();

      if (existing.members?.[uid]) {
        await indexCode(code);
        activeCode = code;
        currentView = "match";
        isChallengeOpen = true;
        watchCode(code);
        render(true);
        return;
      }

      if (existing.status !== "open") throw Error("This battle is no longer open.");
      if (Object.keys(existing.members || {}).length >= 2) throw Error("This battle is already full.");

      const stakeAmt = Number(existing.stake || 0);
      if (points() < stakeAmt) {
        openPointsModal(stakeAmt, "Not Enough Points", "You need " + stakeAmt + " PTS to join this battle.");
        return;
      }

      const mode = getBattleMode(existing);
      let privatePayload = null;
      if (mode === "minitasks") {
        privatePayload = buildPrivateSelectionPayload(joinTaskForm);
      }

      const myPhotoUrl = getHostProfileInfo().photoUrl || playerProfile?.photoUrl || "";

      const res = await runSafeTransaction(ref(db, "challenges/" + code), (ch) => {
        if (!ch || ch.status !== "open") return;
        ch.members = ch.members || {};
        if (ch.members[uid]) return ch;
        if (Object.keys(ch.members).length >= 2) return;
        ch.members[uid] = {
          uid,
          name: me,
          avatarId: "",
          avatarUrl: "",
          photoUrl: myPhotoUrl,
          joinedAt: nowMs(),
          elapsedMs: 0,
          runningSince: null,
          stage: "waiting",
          stakePaid: false,
          payoutApplied: false,
          selectedMiniTasksCount: privatePayload ? privatePayload.selectedCount : 0,
          completedMiniTasksCount: 0,
          battleScore: 0,
        };
        if (Object.keys(ch.members).length === 2) ch.status = "ready";
        return ch;
      });
      if (!res.committed) throw Error("Could not join battle. It may already be full.");

      if (privatePayload) {
        await set(ref(db, "challenges/" + code + "/privateSelections/" + uid), privatePayload);
        myPrivateSelections[code] = privatePayload;
      }

      remove(ref(db, "publicChallenges/" + code)).catch(() => {});
      await indexCode(code);
      autoOpenTimerCode = code;
      activeCode = code;
      currentView = "match";
      isChallengeOpen = true;
      joinPreview = null;
      joinInputCode = "";
      watchCode(code);
      playTacticalSfx("engage");
      render(true);
    } catch (e) {
      showError(permHint(e));
    } finally {
      if (acceptBtn) acceptBtn.disabled = false;
    }
  };

  window.taskoraOpenBet = async (code) => {
    try {
      if (!db || !uid) throw Error("Not signed in.");
      isChallengeOpen = true;
      activeCode = code;
      currentView = "match";
      await watchCode(code);
      const ch = allChallenges[code];
      if (!ch) throw Error("Battle not found.");
      if (ch.status === "ready") {
        await payMyStake(code, ch);
        if (
          Object.keys(ch.members || {}).length === 2 &&
          Object.values(ch.members || {}).every((m) => m.stakePaid === true)
        ) {
          await autoStartReadyChallenge(code);
        }
      }
      render(true);
    } catch (e) {
      showError(permHint(e));
    }
  };

  window.taskoraBackToChallengeList = () => {
    activeCode = "";
    currentView = "lobby";
    $("battleTimerScreen")?.classList.remove("active");
    $("battleResultModal")?.classList.remove("active");
    render(true);
    syncBodyScrollLock();
  };

  window.copyChallengeCode = async () => {
    const ch = activeCode ? allChallenges[activeCode] : null;
    const code = ch?.code || activeCode;
    if (!code) return;
    await copyTextSafe(code, "Battle code copied: " + code);
  };

  window.taskoraLeaveChallenge = async (code) => {
    try {
      const ch = allChallenges[code];
      if (!db || !uid || !ch) return;

      if (ch.status === "open" && ch.createdBy === uid) {
        const ok = await showConfirmModal(
          "Cancel Battle?",
          "Close this room? No points were deducted.",
          "Cancel Room"
        );
        if (!ok) return;
        await update(ref(db, "challenges/" + code), { status: "cancelled", endedAt: nowMs() });
        await remove(ref(db, "publicChallenges/" + code)).catch(() => {});
        activeCode = "";
        currentView = "lobby";
        notifyToast("Battle room cancelled.", "info");
        render(true);
        return;
      }

      if (ch.status === "ready") {
        const ok = await showConfirmModal(
          "Leave Battle?",
          "Any deducted stake will be refunded.",
          "Leave"
        );
        if (!ok) return;
        await update(ref(db, "challenges/" + code), { status: "cancelled", endedAt: nowMs() });
        await refundCancelledStake(code, allChallenges[code] || ch);
        activeCode = "";
        currentView = "lobby";
        render(true);
        return;
      }

      if (ch.status === "active") {
        const opp = Object.values(ch.members || {}).find((m) => m.uid !== uid);
        if (!opp) {
          await update(ref(db, "challenges/" + code), { status: "cancelled", endedAt: nowMs() });
          await refundCancelledStake(code, allChallenges[code] || ch);
          activeCode = "";
          currentView = "lobby";
          $("battleTimerScreen")?.classList.remove("active");
          render(true);
          return;
        }
        const ok = await showConfirmModal(
          "Forfeit Battle?",
          `You will lose ${Number(ch.stake || 0)} PTS and ${opp.name} will win.`,
          "Forfeit"
        );
        if (!ok) return;
        const appState = state();
        if (appState?.focusTimer?.taskId === "__taskora_battle__" + code) {
          appState.focusTimer.running = false;
          appState.focusTimer.endAt = null;
          appState.focusTimer.phaseEndAt = null;
          save();
        }
        const goalMs = Number(ch.goalMinutes || 25) * 60000;
        const isMini = getBattleMode(ch) === "minitasks";
        const results = {};
        Object.values(ch.members || {}).forEach((m) => {
          const validMs = getValidElapsedMs(m, goalMs);
          const sc = computeBattleScore(validMs, Number(m.completedMiniTasksCount || 0), isMini, false);
          results[m.uid] = {
            uid: m.uid,
            name: m.name || "Player",
            avatarId: "",
            avatarUrl: "",
            photoUrl: m.photoUrl || "",
            validFocusMs: validMs,
            focusedMinutes: sc.focusMins,
            focusPoints: sc.focusPoints,
            completedMiniTasksCount: Number(m.completedMiniTasksCount || 0),
            miniTaskScore: sc.taskPoints,
            speedBonus: 0,
            finishedFirst: false,
            totalBattleScore: sc.totalPoints,
            finalScore: sc.totalPoints,
          };
        });
        await update(ref(db, "challenges/" + code), {
          status: "completed",
          winnerUid: opp.uid,
          winnerName: opp.name,
          forfeitedBy: uid,
          results,
          endedAt: nowMs(),
          [`members/${uid}/runningSince`]: null,
        });
        $("battleTimerScreen")?.classList.remove("active");
        playTacticalSfx("defeat");
        render(true);
      }
    } catch (e) {
      showError(permHint(e));
    }
  };

  window.taskoraLeaveBattleFromTimer = () => {
    if (activeCode) window.taskoraLeaveChallenge(activeCode);
  };

  window.taskoraShowResult = () => {
    const ch = activeCode ? allChallenges[activeCode] : null;
    if (!ch) return;
    ensureArenaOverlays();
    $("battleTimerScreen")?.classList.remove("active");

    const isWin = ch.status === "completed" && ch.winnerUid === uid;
    const isDraw = ch.status === "draw";
    const isFailedDeadline = isDraw && ch.resultReason === "deadline";
    const stake = Number(ch.stake || 0);
    const amount = stake * 2;
    const claimed = !!ch.members?.[uid]?.payoutApplied;

    if ($("battleResultBanner")) {
      $("battleResultBanner").innerHTML = isWin
        ? victoryTrophyRibbonSVG("VICTORY!", true)
        : isFailedDeadline
        ? battleFailedHourglassSVG()
        : isDraw
        ? victoryTrophyRibbonSVG("DRAW!", true)
        : defeatWingedBannerSVG();
    }
    if ($("battleResultText")) {
      $("battleResultText").textContent = isFailedDeadline
        ? `Time's up! Neither player completed the goal. Your ${stake} PTS stake was refunded.`
        : isDraw
        ? `Equal battle score! Your ${stake} PTS stake was refunded.`
        : isWin
        ? ch.forfeitedBy && ch.forfeitedBy !== uid
          ? `Opponent forfeited! You won +${amount} PTS.`
          : `You won the battle! Claim your +${amount} PTS prize pool.`
        : ch.forfeitedBy === uid
        ? `You forfeited and lost ${stake} PTS.`
        : `Better luck next time! Outscored by ${ch.winnerName || "your opponent"}.`;
    }
    if ($("battleResultComparison")) {
      $("battleResultComparison").innerHTML = buildResultComparisonHTML(ch);
    }

    const claimBtn = $("battleClaimButton");
    if (claimBtn) {
      claimBtn.classList.toggle("tka-hidden", !isWin);
      claimBtn.disabled = claimed;
      claimBtn.innerHTML = claimed
        ? '<i class="fa-solid fa-check"></i> Prize Claimed'
        : `<i class="fa-solid fa-coins"></i> Claim +${amount} PTS`;
    }
    $("battleResultModal")?.classList.add("active");
    syncBodyScrollLock();
  };

  window.taskoraCloseResult = () => {
    const finishedCode = activeCode;
    $("battleResultModal")?.classList.remove("active");
    $("battleTimerScreen")?.classList.remove("active");
    cleanupEphemeralBattleTask(finishedCode);
    activeCode = "";
    currentView = "lobby";
    isChallengeOpen = true;
    render(true);
    syncBodyScrollLock();
  };

  window.taskoraClaimPrize = async () => {
    const wonCode = activeCode;
    const ch = wonCode ? allChallenges[wonCode] : null;
    if (!db || !uid || !ch || ch.status !== "completed" || ch.winnerUid !== uid) return;
    if (ch.members?.[uid]?.payoutApplied) {
      window.taskoraCloseResult();
      return;
    }
    try {
      const tx = await runSafeTransaction(ref(db, "challenges/" + wonCode + "/members/" + uid), (cur) => {
        if (!cur || cur.payoutApplied) return;
        cur.payoutApplied = true;
        cur.payoutAppliedAt = nowMs();
        return cur;
      });
      if (tx.committed) {
        const wonPts = Number(ch.stake || 0) * 2;
        changePoints(wonPts);
        playTacticalSfx("victory");
        notifyToast(`+${wonPts} PTS added to your balance!`, "success");
      }
      window.taskoraCloseResult();
    } catch (e) {
      showError(permHint(e));
    }
  };

  window.taskoraDeleteEnded = async (code) => {
    try {
      const ch = allChallenges[code];
      if (!db || !uid || !ch) return;
      if (ch.status === "completed" && ch.winnerUid === uid && !ch.members?.[uid]?.payoutApplied) {
        showError("Claim your prize first.");
        return;
      }
      await update(ref(db, "challenges/" + code), { archived: true });
      await remove(ref(db, "publicChallenges/" + code)).catch(() => {});
      myCodes.delete(code);
      try {
        localStorage.setItem("taskora_challenge_codes", JSON.stringify([...myCodes]));
      } catch (_) {}
      await remove(ref(db, "users/" + uid + "/challengeCodes/" + code)).catch(() => {});
      unwatchCode(code);
      if (activeCode === code) activeCode = "";
      currentView = "lobby";
      render(true);
    } catch (e) {
      showError(permHint(e));
    }
  };

  window.taskoraToggleFullHistory = () => {
    window.taskoraFullHistory = !window.taskoraFullHistory;
    render(true);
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

  window.taskoraRegisterPlayer = async () => {
    const saveBtn = $("tkaRegSaveBtn");
    try {
      if (!db || !uid) throw Error("Not signed in.");
      const regInput = $("tkaRegNameInput") || $("challengePlayerName");
      const name = String(regInput?.value || "").trim().slice(0, 24);
      if (!name) {
        if ($("chRegistrationMessage")) {
          $("chRegistrationMessage").textContent = "Enter a fighter name.";
        }
        return;
      }
      if (saveBtn) saveBtn.disabled = true;
      const host = getHostProfileInfo();
      const playerId = playerProfile?.playerId || "TAS-" + uid.slice(0, 8).toUpperCase();
      const photoUrl = host.photoUrl || playerProfile?.photoUrl || "";
      const wasEditing = isEditingProfile;

      const profile = {
        uid,
        playerId,
        name,
        avatarId: "",
        avatarUrl: "",
        photoUrl,
        registeredAt: playerProfile?.registeredAt || nowMs(),
        updatedAt: nowMs(),
      };
      await update(ref(db, "users/" + uid), { playerProfile: profile });
      playerProfile = profile;
      isEditingProfile = false;
      if ($("challengePlayerName")) $("challengePlayerName").value = name;

      Object.entries(allChallenges).forEach(([code, ch]) => {
        if (ch && ch.members?.[uid] && !["completed", "draw", "failed", "cancelled"].includes(ch.status)) {
          update(ref(db, "challenges/" + code + "/members/" + uid), {
            name,
            photoUrl,
            avatarId: "",
            avatarUrl: "",
          }).catch(() => {});
        }
      });

      const s = state();
      if (s && s.profile) {
        s.profile.name = name;
        save();
      }
      playTacticalSfx(wasEditing ? "click" : "victory");
      notifyToast(
        wasEditing ? "Fighter profile updated!" : `Welcome to Focus Battles, ${name}!`,
        "success"
      );
      render(true);
    } catch (e) {
      if ($("chRegistrationMessage")) $("chRegistrationMessage").textContent = permHint(e);
      showError(permHint(e));
    } finally {
      if (saveBtn) saveBtn.disabled = false;
    }
  };

  /* ==========================================================================
     MODAL LAUNCHERS & LEGACY BRIDGE
     ========================================================================== */

  window.taskoraOpenChallengeArena = (initialView = "lobby") => {
    isChallengeOpen = true;
    isEditingProfile = false;
    currentView = initialView || "lobby";
    activeCode = "";
    openCustomDropdown = null;
    syncCreateFormWithMainTimerDefaults(false);
    ensureArenaOverlays();
    render(true);
    syncBodyScrollLock();
  };

  window.openChallenges = function () {
    isChallengeOpen = true;
    isEditingProfile = false;
    currentView = "lobby";
    activeCode = "";
    openCustomDropdown = null;
    syncCreateFormWithMainTimerDefaults(false);
    if (origOpenChallenges) {
      try {
        origOpenChallenges.apply(this, arguments);
      } catch (_) {}
    }
    hideHostChallengeContainerIfOpen();
    ensureArenaOverlays();
    render(true);
    syncBodyScrollLock();
  };

  window.taskoraOpenCreateModal = () => window.taskoraOpenChallengeArena("create");
  window.taskoraCloseCreateModal = () => window.taskoraSetArenaView("lobby");
  window.taskoraOpenJoinModal = () => window.taskoraOpenChallengeArena("find");
  window.taskoraCloseJoinModal = () => window.taskoraSetArenaView("lobby");

  window.taskoraFirebaseCheck = async () => {
    const out = $("chDiagOut");
    if (!out) return;
    out.classList.remove("hidden");
    out.textContent = "Checking Firebase…";
    try {
      const host = String(app?.options?.databaseURL || "").replace(/^https?:\/\//, "");
      const info = await get(ref(db, ".info/connected"));
      await set(ref(db, "users/" + uid + "/lastCheck"), nowMs());
      out.textContent = JSON.stringify(
        {
          host,
          uid,
          connected: info.val(),
          serverOffsetMs: serverTimeOffsetMs,
          points: points(),
          openRooms: Object.keys(publicChallenges || {}).length,
        },
        null,
        2
      );
    } catch (e) {
      out.textContent = "Error: " + permHint(e);
    }
  };

  /* ==========================================================================
     BOOTSTRAP & REALTIME LOOP
     ========================================================================== */

  async function bootstrap() {
    ensureArenaOverlays();
    installGitHubChallengeErrorInterceptor();
    installHostChallengeVisibilityWatcher();
    if (isChallengeOpen) render(true);

    try {
      const resolved = await resolveFirebaseModules();
      app = resolved.app;
      auth = resolved.auth;
      db = resolved.db;
      fbDbMod = resolved.dbMod;
    } catch (e) {
      isBootstrapping = false;
      bootStatusText = "Connection failed";
      showError("Firebase error: " + permHint(e));
      if (isChallengeOpen) render(true);
      return;
    }

    onValue(ref(db, ".info/serverTimeOffset"), (snap) => {
      const val = snap.val();
      if (typeof val === "number" && Number.isFinite(val)) {
        serverTimeOffsetMs = val;
      }
    });

    auth.onAuthStateChanged(async (user) => {
      uid = user ? user.uid : null;
      isBootstrapping = false;

      if (!uid) {
        playerProfile = null;
        allChallenges = {};
        if (isChallengeOpen) render(true);
        return;
      }

      try {
        cleanupEphemeralBattleTask(null);
        syncCreateFormWithMainTimerDefaults(false);
        const snap = await get(ref(db, "users/" + uid + "/playerProfile"));
        if (snap.exists() && snap.val()?.name) {
          playerProfile = snap.val();
          syncMainProfilePhotoSilently();
          if ($("challengePlayerName")) $("challengePlayerName").value = playerProfile.name;
        } else {
          playerProfile = null;
        }
      } catch (e) {
        console.warn("[Taskora profile]", permHint(e));
      }

      watchAll();
      if (isChallengeOpen) render(true);
    });

    if (!ticker) {
      ticker = setInterval(() => {
        if (!isChallengeOpen && !activeCode) return;
        const ch = activeCode ? allChallenges[activeCode] : null;
        if (ch && ch.status === "active") {
          updateBattleTimerUI();
          checkBattleCompletionOrDeadline(activeCode, ch);
        } else if (isChallengeOpen && currentView === "lobby" && !activeCode) {
          const hasLive = Object.values(allChallenges).some(
            (c) => c && !c.archived && c.status === "active" && (c.createdBy === uid || c.members?.[uid])
          );
          if (hasLive) render(true);
        }
      }, 1000);
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bootstrap);
  } else {
    bootstrap();
  }
})();