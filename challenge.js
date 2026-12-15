/**
 * Taskora Focus Battles 3.0 — Arcade Esports UI Edition (challenge.js)
 * --------------------------------------------------------------------------
 * Inspired by the Taskora Focus Battles Mobile Concept:
 * - Royal Indigo-Violet Atmospheric Arena with ambient trophy silhouettes & rays
 * - Golden Crown + Crossed Swords Hero Emblem & Gold Pill CTAs
 * - Cyan vs. Crimson Circular Player Duel Frames with Lightning VS Crest
 * - Interactive Create Battle Stepper (- / 100 / +), Mode Cards & Dropdown Pills
 * - Dashed Cyan Room Code Card with Silhouetted Duel Backdrop & Neon Spinner
 * - Emerald-Glowing Focus Timer Ring, Live Duel Header & Motivational Pill
 * - Golden Ribbon Victory/Defeat Screen with Winner Crown & Net Point Deltas
 * - Dedicated Filterable Battle History View (All / Wins / Losses)
 * - 100% Compatible with existing Firebase RTDB, Pomodoro & Mini-Task Sync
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

  // Curated Anime / Arcade Fighter Avatars matching the mockup's crisp illustrated style
  const BASE_GAMER_AVATARS = [
    {
      id: "azure_hero",
      label: "Azure",
      url: "https://api.dicebear.com/9.x/adventurer/svg?seed=MadusankaHero&backgroundColor=2563eb,38bdf8&backgroundType=gradientLinear",
      grad: "linear-gradient(135deg, #2563eb, #38bdf8)",
    },
    {
      id: "crimson_rival",
      label: "Crimson",
      url: "https://api.dicebear.com/9.x/adventurer/svg?seed=NimeshRival&backgroundColor=dc2626,f43f5e&backgroundType=gradientLinear",
      grad: "linear-gradient(135deg, #dc2626, #f43f5e)",
    },
    {
      id: "cyber_unit",
      label: "Unit-01",
      url: "https://api.dicebear.com/9.x/bottts-neutral/svg?seed=CyberUnit01&backgroundColor=4f46e5,6366f1&backgroundType=gradientLinear",
      grad: "linear-gradient(135deg, #6366f1, #22d3ee)",
    },
    {
      id: "shadow_ronin",
      label: "Ronin",
      url: "https://api.dicebear.com/9.x/adventurer/svg?seed=ShadowRonin&backgroundColor=7c3aed,8b5cf6&backgroundType=gradientLinear",
      grad: "linear-gradient(135deg, #8b5cf6, #ec4899)",
    },
    {
      id: "apex_titan",
      label: "Titan",
      url: "https://api.dicebear.com/9.x/bottts-neutral/svg?seed=ApexTitan99&backgroundColor=d97706,f59e0b&backgroundType=gradientLinear",
      grad: "linear-gradient(135deg, #eab308, #f59e0b)",
    },
    {
      id: "nova_valkyrie",
      label: "Nova",
      url: "https://api.dicebear.com/9.x/adventurer/svg?seed=NovaValkyrie&backgroundColor=db2777,ec4899&backgroundType=gradientLinear",
      grad: "linear-gradient(135deg, #ec4899, #8b5cf6)",
    },
    {
      id: "pixel_striker",
      label: "Striker",
      url: "https://api.dicebear.com/9.x/pixel-art/svg?seed=PixelStriker&backgroundColor=059669,10b981&backgroundType=gradientLinear",
      grad: "linear-gradient(135deg, #10b981, #059669)",
    },
    {
      id: "neon_viper",
      label: "Viper",
      url: "https://api.dicebear.com/9.x/bottts-neutral/svg?seed=NeonViperX&backgroundColor=0891b2,06b6d4&backgroundType=gradientLinear",
      grad: "linear-gradient(135deg, #06b6d4, #10b981)",
    },
  ];

  let gamerAvatarRoster = BASE_GAMER_AVATARS.slice(0, 8);
  let avatarShuffleBatch = 0;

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
  let selectedEditAvatarId = "";
  let selectedEditAvatarUrl = "";
  let selectedEditPhotoUrl = "";
  let selectedRegAvatarId = "azure_hero";
  let selectedRegAvatarUrl = BASE_GAMER_AVATARS[0].url;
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
     TACTICAL ARCADE AUDIO ENGINE
     ========================================================================== */

  function playTacticalSfx(kind = "click") {
    if (!battleSoundEnabled) return;
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const now = ctx.currentTime;

      const tone = (freq, type, startOffset, duration, vol = 0.08, endFreq = null) => {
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

      if (kind === "engage") {
        tone(440, "triangle", 0, 0.12, 0.09, 660);
        tone(660, "sine", 0.09, 0.18, 0.1, 880);
      } else if (kind === "pause") {
        tone(520, "triangle", 0, 0.14, 0.07, 320);
      } else if (kind === "task") {
        tone(587.33, "sine", 0, 0.1, 0.09);
        tone(880, "triangle", 0.07, 0.16, 0.1);
      } else if (kind === "victory") {
        tone(523.25, "triangle", 0, 0.14, 0.1);
        tone(659.25, "triangle", 0.11, 0.14, 0.1);
        tone(783.99, "triangle", 0.22, 0.16, 0.1);
        tone(1046.5, "sine", 0.34, 0.36, 0.12);
      } else if (kind === "defeat") {
        tone(392, "sawtooth", 0, 0.18, 0.05, 311.13);
        tone(293.66, "sawtooth", 0.16, 0.28, 0.05, 220);
      } else if (kind === "lead") {
        tone(740, "sine", 0, 0.09, 0.07, 987.77);
      } else {
        tone(620, "sine", 0, 0.06, 0.05);
      }

      setTimeout(() => {
        ctx.close().catch(() => {});
      }, 900);
    } catch (_) {}
  }

  window.taskoraToggleBattleSound = () => {
    battleSoundEnabled = !battleSoundEnabled;
    localStorage.setItem("taskora_battle_sfx", battleSoundEnabled ? "on" : "off");
    if (battleSoundEnabled) playTacticalSfx("engage");
    updateBattleTimerUI();
    notifyToast(battleSoundEnabled ? "Battle SFX Enabled" : "Battle SFX Muted", "info");
  };

  /* ==========================================================================
     SERVER TIME, SCORING & UTILITIES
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
      document.getElementById("headerProfileName")?.textContent ||
      document.getElementById("profileNameDisplay")?.textContent ||
      document.getElementById("settingsNameInput")?.value ||
      "";
    const domImg =
      document.querySelector("#headerAvatarImg, #profileAvatarImg, .profile-avatar img")?.getAttribute("src") || "";

    const hostName = safe(s?.profile?.name || u?.displayName || domName || "Player");
    const hostPhoto =
      s?.profile?.avatarUrl ||
      s?.profile?.photoURL ||
      s?.profile?.picture ||
      s?.profile?.avatar ||
      u?.photoURL ||
      domImg ||
      "";
    return { name: hostName, photoUrl: String(hostPhoto || "") };
  }

  function getPomoDefaults() {
    if (typeof window.taskoraGetPomoDefaults === "function") {
      const d = window.taskoraGetPomoDefaults();
      if (d) {
        return {
          work: Number(d.work) || 25,
          short: Number(d.short) || 5,
          long: Number(d.long) || 15,
          every: Number(d.every) || 4,
        };
      }
    }
    return { work: 25, short: 5, long: 15, every: 4 };
  }

  function getEffectiveWorkMinutes(ch, task) {
    const defaults = getPomoDefaults();
    const defaultWork = Math.max(1, Number(task?.focus?.workMin) || Number(defaults.work) || 25);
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

  function fmtClockHMS(ms) {
    const sec = Math.max(0, Math.floor(ms / 1000));
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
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

  function fmtFocusedMinutes(ms) {
    const mins = Math.round((Math.max(0, Number(ms) || 0) / 60000) * 10) / 10;
    return mins % 1 === 0 ? `${mins}m` : `${mins.toFixed(1)}m`;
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
     TASKORA DUE TASKS ADAPTER & TWO-WAY MINI-TASK SYNC
     ========================================================================== */

  function isTaskCompletedOrArchived(t) {
    if (!t) return true;
    if (t.completed === true || t.done === true || t.isCompleted === true || t.archived === true) return true;
    const st = String(t.status || "").toLowerCase();
    return st === "completed" || st === "done" || st === "archived" || st === "cancelled";
  }

  function formatDueBadge(t) {
    const rawDue = t?.dueDate || t?.deadline || t?.due || t?.dueAt;
    if (!rawDue) return "Active";
    const parsed = typeof rawDue === "number" ? new Date(rawDue) : new Date(String(rawDue));
    if (Number.isNaN(parsed.getTime())) return String(rawDue);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const dueDay = new Date(parsed);
    dueDay.setHours(0, 0, 0, 0);
    const diffDays = Math.round((dueDay.getTime() - today.getTime()) / 86400000);
    if (diffDays < 0) return `${Math.abs(diffDays)}d late`;
    if (diffDays === 0) return "Today";
    if (diffDays === 1) return "Tomorrow";
    return parsed.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  }

  function getAvailableDueProjectsAndTasks() {
    const s = state() || {};
    const rawProjects = Array.isArray(s.projects) ? s.projects : [];
    const rawTasks = Array.isArray(s.tasks) ? s.tasks : [];
    const rawCats = Array.isArray(s.categories) ? s.categories : [];

    const availableDueTasks = rawTasks.filter(
      (t) => t && !String(t.id || "").startsWith("__taskora_battle__") && !isTaskCompletedOrArchived(t)
    );

    const projectMap = new Map();
    rawProjects.forEach((p) => {
      if (!p || !p.id || p.archived || p.completed) return;
      projectMap.set(String(p.id), {
        id: String(p.id),
        name: String(p.name || p.title || "Project"),
        tasks: [],
      });
    });

    rawCats.forEach((c) => {
      if (!c || !c.id) return;
      const key = "cat_" + String(c.id);
      if (!projectMap.has(key)) {
        projectMap.set(key, {
          id: key,
          name: String(c.name || "Category"),
          tasks: [],
        });
      }
    });

    if (!projectMap.has("__general__")) {
      projectMap.set("__general__", {
        id: "__general__",
        name: "All Tasks",
        tasks: [],
      });
    }

    availableDueTasks.forEach((t) => {
      let pid = "__general__";
      if (t.projectId && projectMap.has(String(t.projectId))) {
        pid = String(t.projectId);
      } else if (t.category && projectMap.has("cat_" + String(t.category))) {
        pid = "cat_" + String(t.category);
      }

      const rawSubs = Array.isArray(t.subtasks)
        ? t.subtasks
        : Array.isArray(t.miniTasks)
        ? t.miniTasks
        : Array.isArray(t.checklist)
        ? t.checklist
        : [];

      const availableMiniTasks = rawSubs
        .filter((st) => st && !st.completed && !st.done && !st.isCompleted)
        .map((st, idx) => ({
          id: String(st.id || `${t.id}_sub_${idx}`),
          title: String(st.title || st.text || st.name || `Mini-task ${idx + 1}`),
        }));

      projectMap.get(pid).tasks.push({
        id: String(t.id),
        title: String(t.title || t.name || "Untitled Task"),
        dueLabel: formatDueBadge(t),
        miniTasks: availableMiniTasks,
      });
    });

    return Array.from(projectMap.values()).filter((p) => p.tasks.length > 0);
  }

  function syncMiniTaskCompletionToMainTaskora(mainTaskId, miniTaskId, isCompleted) {
    try {
      const s = state();
      if (!s || !Array.isArray(s.tasks)) return;
      const task = s.tasks.find((t) => t && String(t.id) === String(mainTaskId));
      if (!task) return;
      const lists = [task.subtasks, task.miniTasks, task.checklist].filter(Array.isArray);
      let updated = false;
      lists.forEach((arr) => {
        arr.forEach((st, idx) => {
          const sid = String(st?.id || `${task.id}_sub_${idx}`);
          if (sid === String(miniTaskId)) {
            if ("completed" in st) st.completed = !!isCompleted;
            if ("done" in st) st.done = !!isCompleted;
            if ("isCompleted" in st) st.isCompleted = !!isCompleted;
            if (!("completed" in st) && !("done" in st)) st.completed = !!isCompleted;
            updated = true;
          }
        });
      });
      if (updated) {
        save();
        if (typeof window.renderTasks === "function") window.renderTasks();
        if (typeof window.renderAll === "function") window.renderAll();
      }
    } catch (_) {}
  }

  function syncTaskSelectionForm(formObj) {
    const projects = getAvailableDueProjectsAndTasks();
    if (projects.length === 0) {
      formObj.projectId = "";
      formObj.mainTaskId = "";
      formObj.selectedMiniTaskIds = [];
      return { projects: [], proj: null, mainTask: null, availableMiniTasks: [] };
    }

    if (!projects.some((p) => p.id === formObj.projectId)) {
      formObj.projectId = projects[0].id;
    }
    const proj = projects.find((p) => p.id === formObj.projectId) || projects[0];

    if (!proj.tasks.some((t) => t.id === formObj.mainTaskId)) {
      const withMinis = proj.tasks.find((t) => t.miniTasks.length > 0);
      formObj.mainTaskId = (withMinis || proj.tasks[0]).id;
    }
    const mainTask = proj.tasks.find((t) => t.id === formObj.mainTaskId) || proj.tasks[0];
    const availableMiniTasks = mainTask.miniTasks || [];
    const validIds = new Set(availableMiniTasks.map((m) => m.id));
    formObj.selectedMiniTaskIds = (formObj.selectedMiniTaskIds || []).filter((id) => validIds.has(id));

    return { projects, proj, mainTask, availableMiniTasks };
  }

  function renderCustomDropdown({ id, icon, selectedTitle, badgeText, items, onSelectFn }) {
    const isOpen = openCustomDropdown === id;
    return `
      <div class="tka-dd" data-dd-id="${esc(id)}">
        <button
          type="button"
          class="tka-dd-trigger ${isOpen ? "open" : ""}"
          aria-expanded="${isOpen ? "true" : "false"}"
          onclick="taskoraToggleCustomDropdown('${escJsAttr(id)}', event)"
        >
          <span class="tka-dd-icon"><i class="fa-solid ${esc(icon)}"></i></span>
          <span class="tka-dd-val">${esc(selectedTitle)}</span>
          ${badgeText ? `<span class="tka-dd-pill">${esc(badgeText)}</span>` : ""}
          <span class="tka-dd-chev"><i class="fa-solid fa-chevron-down"></i></span>
        </button>
        ${
          isOpen
            ? `
          <div class="tka-dd-menu" role="listbox">
            ${items
              .map(
                (it) => `
              <button
                type="button"
                role="option"
                aria-selected="${it.selected ? "true" : "false"}"
                class="tka-dd-item ${it.selected ? "selected" : ""}"
                onclick="${onSelectFn}('${escJsAttr(it.value)}')"
              >
                <div style="min-width:0;flex:1;">
                  <div class="tka-dd-item-title">${esc(it.title)}</div>
                  ${it.subtitle ? `<div class="tka-dd-item-sub">${esc(it.subtitle)}</div>` : ""}
                </div>
                <span class="tka-dd-radio">${it.selected ? '<i class="fa-solid fa-check"></i>' : ""}</span>
              </button>
            `
              )
              .join("")}
          </div>
        `
            : ""
        }
      </div>
    `;
  }

  function buildPrivateSelectionPayload(formObj) {
    const { proj, mainTask, availableMiniTasks } = syncTaskSelectionForm(formObj);
    if (!proj || !mainTask) {
      throw Error("Add an active task with mini-tasks in Taskora first.");
    }
    const chosen = availableMiniTasks
      .filter((m) => formObj.selectedMiniTaskIds.includes(m.id))
      .map((m) => ({
        id: m.id,
        title: m.title,
        completed: false,
        completedAt: null,
      }));
    return {
      uid,
      projectId: proj.id,
      projectName: proj.name,
      mainTaskId: mainTask.id,
      mainTaskTitle: mainTask.title,
      miniTasks: chosen,
      selectedCount: chosen.length,
      completedCount: 0,
      miniTaskScore: 0,
      lockedAt: nowMs(),
    };
  }

  function renderTaskSelectorUI(formObj, prefix) {
    const { projects, proj, mainTask, availableMiniTasks } = syncTaskSelectionForm(formObj);
    const selectedSet = new Set(formObj.selectedMiniTaskIds || []);

    if (projects.length === 0 || !proj || !mainTask) {
      return `
        <div class="tka-panel" style="padding:14px;margin-bottom:14px;border-color:rgba(251,191,36,0.4);">
          <div style="font-size:13px;font-weight:800;color:#fbbf24;">No Active Tasks Found</div>
          <p style="font-size:11.5px;color:#cbd5e1;margin:4px 0 10px;">Add a task with mini-tasks in Taskora first.</p>
          <button type="button" class="tka-btn tka-btn-purple" style="width:100%;min-height:40px;" onclick="taskoraExitChallengeToMain()">
            <i class="fa-solid fa-plus"></i> Add Tasks in Taskora
          </button>
        </div>
      `;
    }

    return `
      <div class="tka-panel" style="padding:14px;margin-bottom:14px;">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px;">
          <span style="font-size:11px;font-weight:800;color:#e2e8f0;display:inline-flex;align-items:center;gap:6px;">
            <i class="fa-solid fa-lock" style="color:#a78bfa;font-size:10px;"></i> Private Task Loadout
          </span>
          <span class="tka-mono" style="font-size:10px;font-weight:800;color:#fbbf24;">+${POINTS_PER_FOCUS_MIN}/min · +${POINTS_PER_MINI_TASK}/task</span>
        </div>

        <div style="margin-bottom:9px;">
          ${renderCustomDropdown({
            id: `${prefix}-project`,
            icon: "fa-folder",
            selectedTitle: proj.name,
            badgeText: `${proj.tasks.length}`,
            items: projects.map((p) => ({
              value: p.id,
              title: p.name,
              subtitle: `${p.tasks.length} task${p.tasks.length === 1 ? "" : "s"}`,
              selected: p.id === proj.id,
            })),
            onSelectFn: `taskoraSelectBattleProject_${prefix}`,
          })}
        </div>

        <div style="margin-bottom:11px;">
          ${renderCustomDropdown({
            id: `${prefix}-task`,
            icon: "fa-bullseye",
            selectedTitle: mainTask.title,
            badgeText: mainTask.dueLabel,
            items: proj.tasks.map((t) => ({
              value: t.id,
              title: t.title,
              subtitle: `${t.dueLabel} · ${t.miniTasks.length} mini-task${t.miniTasks.length === 1 ? "" : "s"}`,
              selected: t.id === mainTask.id,
            })),
            onSelectFn: `taskoraSelectBattleMainTask_${prefix}`,
          })}
        </div>

        <div>
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:7px;">
            <span style="font-size:11px;font-weight:700;color:#cbd5e1;">Mini-Tasks (${selectedSet.size}/${availableMiniTasks.length})</span>
            ${
              availableMiniTasks.length > 1
                ? `<button type="button" onclick="taskoraSelectAllMiniTasks('${escJsAttr(prefix)}')" style="background:transparent;border:none;color:#fbbf24;font-size:11px;font-weight:800;cursor:pointer;padding:0;">
                    ${selectedSet.size === availableMiniTasks.length ? "Clear" : "Select all"}
                  </button>`
                : ""
            }
          </div>

          <div style="display:flex;flex-direction:column;gap:6px;max-height:155px;overflow-y:auto;">
            ${
              availableMiniTasks.length
                ? availableMiniTasks
                    .map((mt) => {
                      const checked = selectedSet.has(mt.id);
                      return `
                        <label class="tka-mini-opt ${checked ? "checked" : ""}">
                          <input
                            type="checkbox"
                            ${checked ? "checked" : ""}
                            onchange="taskoraToggleBattleMiniTask('${escJsAttr(prefix)}', '${escJsAttr(mt.id)}')"
                          />
                          <span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:700;">${esc(
                            mt.title
                          )}</span>
                          <span class="tka-mono" style="font-size:10px;font-weight:800;color:#fbbf24;flex-shrink:0;">+${POINTS_PER_MINI_TASK}</span>
                        </label>
                      `;
                    })
                    .join("")
                : `<div style="font-size:11px;color:#94a3b8;padding:10px;text-align:center;background:rgba(15,12,41,0.5);border:1px dashed rgba(255,255,255,0.14);border-radius:14px;">
                    No incomplete mini-tasks on this task.
                  </div>`
            }
          </div>
        </div>
      </div>
    `;
  }

  /* ==========================================================================
     ARCADE ROYAL INDIGO-VIOLET + GOLD + CYAN/CRIMSON THEME STYLES
     ========================================================================== */

  function getUnreadNotificationCount() {
    const s = state();
    if (s && Array.isArray(s.notifications)) {
      const unread = s.notifications.filter((n) => n && !n.read).length;
      if (unread > 0) return unread;
    }
    const hostBadge = $("bellBadge");
    if (hostBadge && !hostBadge.classList.contains("hidden")) {
      const parsed = parseInt(hostBadge.textContent || "0", 10);
      if (Number.isFinite(parsed) && parsed > 0) return parsed;
    }
    return 0;
  }

  function syncNotificationBadge() {
    const count = getUnreadNotificationCount();
    document.querySelectorAll(".tka-bell-badge").forEach((el) => {
      if (count > 0) {
        el.textContent = count > 99 ? "99+" : String(count);
        el.classList.remove("tka-hidden");
      } else {
        el.classList.add("tka-hidden");
      }
    });
  }

  function syncTaskoraThemeTokens() {
    syncNotificationBadge();
  }

  function injectArenaStyles() {
    if ($("tkaArenaStyles")) return;
    const style = document.createElement("style");
    style.id = "tkaArenaStyles";
    style.textContent = `
      :root {
        --tka-bg-deep: #0b0924;
        --tka-bg-mid: #16113a;
        --tka-panel: rgba(29, 23, 68, 0.84);
        --tka-panel-dark: rgba(16, 13, 44, 0.88);
        --tka-gold: #fbbf24;
        --tka-gold-deep: #f59e0b;
        --tka-cyan: #38bdf8;
        --tka-crimson: #f43f5e;
        --tka-emerald: #34d399;
        --tka-purple: #6d28d9;
        --tka-border: rgba(167, 139, 250, 0.22);
      }
      body.tka-no-scroll {
        overflow: hidden !important;
      }
      .tka-legacy-hidden {
        display: none !important;
      }

      /* FULLSCREEN ATMOSPHERIC ROYAL INDIGO-VIOLET ARENA */
      #tkaFullArena {
        position: fixed !important;
        inset: 0 !important;
        width: 100vw;
        width: 100dvw;
        height: 100vh;
        height: 100dvh;
        z-index: 9980 !important;
        background:
          radial-gradient(75% 42% at 50% 8%, rgba(124, 58, 237, 0.42) 0%, transparent 70%),
          radial-gradient(50% 35% at 12% 28%, rgba(56, 189, 248, 0.16) 0%, transparent 70%),
          radial-gradient(50% 35% at 88% 28%, rgba(244, 63, 94, 0.16) 0%, transparent 70%),
          linear-gradient(180deg, #16113a 0%, #0e0b2b 52%, #09071e 100%) !important;
        color: #ffffff;
        font-family: 'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, sans-serif;
        display: none;
        flex-direction: column;
        overflow-y: auto;
        overflow-x: hidden;
        -webkit-overflow-scrolling: touch;
      }
      #tkaFullArena.active {
        display: flex !important;
      }

      /* TOP HEADER BAR (Matches Screenshot 1, 2, 3, 6) */
      .tka-topbar {
        position: sticky !important;
        top: 0 !important;
        left: 0 !important;
        right: 0 !important;
        z-index: 40 !important;
        width: 100% !important;
        background: rgba(16, 13, 44, 0.78) !important;
        backdrop-filter: blur(20px);
        -webkit-backdrop-filter: blur(20px);
        border-bottom: 1px solid rgba(167, 139, 250, 0.14);
        padding-top: env(safe-area-inset-top, 0px);
        flex-shrink: 0;
      }
      .tka-topbar-inner {
        width: 100% !important;
        max-width: 32rem !important;
        margin: 0 auto !important;
        padding: 0 16px !important;
        height: 3.6rem !important;
        display: flex !important;
        align-items: center !important;
        justify-content: space-between !important;
        gap: 10px !important;
      }
      .tka-topbar-left {
        display: flex !important;
        align-items: center !important;
        gap: 10px !important;
        min-width: 0 !important;
        flex: 1 1 auto !important;
      }
      .tka-topbar-right {
        display: flex !important;
        align-items: center !important;
        gap: 10px !important;
        flex-shrink: 0 !important;
      }
      .tka-icon-btn {
        position: relative;
        width: 36px;
        height: 36px;
        border-radius: 12px;
        background: rgba(255, 255, 255, 0.07);
        border: 1px solid rgba(255, 255, 255, 0.12);
        color: #f8fafc;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        transition: transform 0.14s ease, background-color 0.18s ease;
        flex-shrink: 0;
      }
      .tka-icon-btn:active { transform: scale(0.93); }

      .tka-bell-badge {
        position: absolute;
        top: -4px;
        right: -4px;
        min-width: 17px;
        height: 17px;
        padding: 0 4px;
        border-radius: 9999px;
        background: #f43f5e;
        color: #ffffff;
        font-size: 9.5px;
        font-weight: 800;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        border: 2px solid #120e33;
      }

      .tka-arena-body {
        position: relative;
        z-index: 1;
        width: 100%;
        max-width: 32rem;
        margin: 0 auto;
        padding: 12px 16px calc(86px + env(safe-area-inset-bottom, 0px));
        flex: 1;
        display: flex;
        flex-direction: column;
      }

      /* BOTTOM ARCADE NAVIGATION BAR (Matches Screenshot 1: Home / Stats / Battles / Settings) */
      .tka-bottom-dock {
        position: fixed;
        bottom: 0;
        left: 0;
        right: 0;
        z-index: 45;
        background: rgba(14, 11, 41, 0.92);
        backdrop-filter: blur(22px);
        -webkit-backdrop-filter: blur(22px);
        border-top: 1px solid rgba(167, 139, 250, 0.18);
        padding: 8px 16px calc(10px + env(safe-area-inset-bottom, 0px));
      }
      .tka-bottom-dock-inner {
        max-width: 32rem;
        margin: 0 auto;
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 6px;
      }
      .tka-dock-item {
        background: transparent;
        border: none;
        color: #8b85b1;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 4px;
        font-size: 10.5px;
        font-weight: 700;
        cursor: pointer;
        padding: 4px 2px;
        transition: color 0.16s ease, transform 0.14s ease;
      }
      .tka-dock-item i { font-size: 16px; }
      .tka-dock-item.active {
        color: #fbbf24;
      }
      .tka-dock-item:active { transform: scale(0.94); }

      .tka-root {
        font-family: 'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, sans-serif;
        color: #ffffff;
        width: 100%;
        box-sizing: border-box;
      }
      #tkaFullArena *, #tkaFullArena *::before, #tkaFullArena *::after,
      #battleTimerScreen *, #battleResultModal *, #tkaConfirmCancelModal *,
      #taskoraNameEditModal *, #tkaErrorPopupModal *, #chPointsModal * {
        box-sizing: border-box;
      }
      .tka-hidden { display: none !important; }
      .tka-mono {
        font-family: 'JetBrains Mono', 'Plus Jakarta Sans', monospace;
        font-variant-numeric: tabular-nums;
      }

      /* HERO BANNER & GOLD 3D-STYLED ARCADE TITLE */
      .tka-hero-stage {
        position: relative;
        text-align: center;
        padding: 6px 8px 16px;
        overflow: hidden;
      }
      .tka-hero-rays {
        position: absolute;
        inset: -20px;
        background: radial-gradient(circle at 50% 34%, rgba(251, 191, 36, 0.24) 0%, rgba(139, 92, 246, 0.18) 42%, transparent 72%);
        pointer-events: none;
        z-index: 0;
      }
      .tka-hero-title {
        position: relative;
        z-index: 1;
        font-size: 31px;
        font-weight: 900;
        letter-spacing: -0.02em;
        line-height: 1.08;
        margin: 4px 0 6px;
        background: linear-gradient(180deg, #fef08a 0%, #fbbf24 55%, #d97706 100%);
        -webkit-background-clip: text;
        -webkit-text-fill-color: transparent;
        filter: drop-shadow(0 3px 0 #3b1d06) drop-shadow(0 8px 20px rgba(245, 158, 11, 0.35));
      }

      /* PANELS & CARDS */
      .tka-panel {
        background: var(--tka-panel);
        backdrop-filter: blur(18px);
        -webkit-backdrop-filter: blur(18px);
        border: 1px solid var(--tka-border);
        border-radius: 22px;
        box-shadow: 0 16px 36px -18px rgba(0, 0, 0, 0.72), inset 0 1px 0 rgba(255, 255, 255, 0.1);
        animation: tkaCardIn 0.26s cubic-bezier(0.16, 1, 0.3, 1) both;
      }
      .tka-subcard {
        background: rgba(20, 16, 52, 0.85);
        border: 1px solid rgba(167, 139, 250, 0.2);
        border-radius: 18px;
        box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.06);
      }
      @keyframes tkaCardIn {
        from { opacity: 0; transform: translateY(10px) scale(0.985); }
        to { opacity: 1; transform: none; }
      }

      /* BUTTONS (Pill Gold Primary & Purple Outline Secondary from Screenshot 1 & 2) */
      .tka-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 9px;
        min-height: 50px;
        padding: 12px 18px;
        border-radius: 999px;
        border: none;
        font-size: 14.5px;
        font-weight: 800;
        letter-spacing: 0.01em;
        cursor: pointer;
        transition: transform 0.14s ease, filter 0.18s ease, box-shadow 0.18s ease;
      }
      .tka-btn:disabled { opacity: 0.45; cursor: not-allowed; }
      .tka-btn:hover:not(:disabled) { filter: brightness(1.06); }
      .tka-btn:active:not(:disabled) { transform: scale(0.97); }

      .tka-btn-gold {
        background: linear-gradient(180deg, #fcd34d 0%, #fbbf24 45%, #f59e0b 100%);
        color: #1c1305;
        box-shadow: 0 10px 24px -6px rgba(245, 158, 11, 0.55), inset 0 1.5px 0 rgba(255, 255, 255, 0.65);
      }
      .tka-btn-purple-outline {
        background: rgba(30, 24, 72, 0.85);
        border: 1.5px solid rgba(167, 139, 250, 0.45);
        color: #ffffff;
        box-shadow: 0 8px 20px -8px rgba(109, 40, 217, 0.5);
      }
      .tka-btn-purple {
        background: linear-gradient(180deg, #7c3aed 0%, #5b21b6 100%);
        color: #ffffff;
        box-shadow: 0 10px 24px -8px rgba(124, 58, 237, 0.65), inset 0 1px 0 rgba(255, 255, 255, 0.25);
      }
      .tka-btn-coral {
        background: linear-gradient(180deg, #fb7185 0%, #e11d48 100%);
        color: #ffffff;
        box-shadow: 0 10px 22px -8px rgba(225, 29, 72, 0.55);
      }
      .tka-btn-ghost {
        background: rgba(255, 255, 255, 0.08);
        border: 1px solid rgba(255, 255, 255, 0.14);
        color: #f1f5f9;
      }

      /* PLAYER DUEL RING FRAMES (Cyan Left vs Crimson Right from Screenshot 1, 4, 5) */
      .tka-duel-ring {
        position: relative;
        border-radius: 50%;
        padding: 3px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
        overflow: visible;
      }
      .tka-duel-ring.cyan {
        background: linear-gradient(135deg, #38bdf8, #0284c7);
        box-shadow: 0 0 22px rgba(56, 189, 248, 0.55);
      }
      .tka-duel-ring.crimson {
        background: linear-gradient(135deg, #fb7185, #e11d48);
        box-shadow: 0 0 22px rgba(244, 63, 94, 0.55);
      }
      .tka-duel-ring.gold {
        background: linear-gradient(135deg, #fef08a, #f59e0b);
        box-shadow: 0 0 26px rgba(251, 191, 36, 0.65);
      }
      .tka-duel-inner {
        width: 100%;
        height: 100%;
        border-radius: 50%;
        background: #17133b;
        overflow: hidden;
        display: flex;
        align-items: center;
        justify-content: center;
        font-weight: 900;
        color: #ffffff;
      }
      .tka-duel-inner img {
        width: 100%;
        height: 100%;
        object-fit: cover;
        display: block;
      }
      .tka-winner-crown {
        position: absolute;
        top: -19px;
        left: 50%;
        transform: translateX(-50%);
        filter: drop-shadow(0 4px 8px rgba(0, 0, 0, 0.5));
        z-index: 5;
      }

      /* LIGHTNING VS CREST */
      .tka-vs-bolt {
        position: relative;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        font-size: 22px;
        font-weight: 900;
        font-style: italic;
        letter-spacing: -0.04em;
        background: linear-gradient(180deg, #fef08a 0%, #fbbf24 55%, #ea580c 100%);
        -webkit-background-clip: text;
        -webkit-text-fill-color: transparent;
        filter: drop-shadow(0 2px 10px rgba(251, 191, 36, 0.65));
        user-select: none;
        flex-shrink: 0;
      }

      /* YOUR BATTLES ACTIVE CARD (Matches Screenshot 1 Gradient Card) */
      .tka-active-match-card {
        position: relative;
        width: 100%;
        padding: 14px 16px;
        border-radius: 22px;
        background: linear-gradient(115deg, rgba(30, 58, 138, 0.72) 0%, rgba(88, 28, 135, 0.75) 52%, rgba(159, 18, 57, 0.68) 100%);
        border: 1px solid rgba(196, 181, 253, 0.28);
        box-shadow: 0 14px 30px -12px rgba(0, 0, 0, 0.75), inset 0 1px 0 rgba(255, 255, 255, 0.18);
        cursor: pointer;
        text-align: left;
        transition: transform 0.16s ease;
      }
      .tka-active-match-card:active { transform: scale(0.985); }

      /* CREATE BATTLE MODE CARDS (Matches Screenshot 2) */
      .tka-mode-grid {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 12px;
        margin-bottom: 18px;
      }
      .tka-mode-card {
        text-align: center;
        padding: 16px 12px;
        border-radius: 20px;
        background: rgba(29, 23, 68, 0.78);
        border: 2px solid rgba(139, 92, 246, 0.28);
        color: #ffffff;
        cursor: pointer;
        transition: all 0.18s ease;
      }
      .tka-mode-card.active {
        background: radial-gradient(120% 100% at 50% 0%, rgba(251, 191, 36, 0.18) 0%, rgba(35, 28, 82, 0.92) 75%);
        border-color: #fbbf24;
        box-shadow: 0 0 24px -4px rgba(251, 191, 36, 0.45), inset 0 1px 0 rgba(255, 255, 255, 0.2);
      }

      /* CREATE BATTLE SETTINGS ROWS (Matches Screenshot 2: Stake Points - 100 +, Focus Goal, Deadline) */
      .tka-setting-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        padding: 12px 0;
        border-bottom: 1px solid rgba(255, 255, 255, 0.08);
      }
      .tka-setting-row:last-child { border-bottom: none; }

      .tka-stepper {
        display: inline-flex;
        align-items: center;
        gap: 12px;
        padding: 5px 8px;
        border-radius: 999px;
        background: rgba(13, 10, 38, 0.85);
        border: 1px solid rgba(167, 139, 250, 0.25);
      }
      .tka-stepper-btn {
        width: 28px;
        height: 28px;
        border-radius: 50%;
        border: none;
        background: rgba(124, 58, 237, 0.42);
        color: #ffffff;
        font-size: 14px;
        font-weight: 800;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
      }
      .tka-stepper-btn:active { transform: scale(0.9); }

      .tka-pill-select {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        padding: 7px 14px;
        border-radius: 999px;
        background: rgba(13, 10, 38, 0.85);
        border: 1px solid rgba(167, 139, 250, 0.28);
        color: #ffffff;
        font-size: 13px;
        font-weight: 700;
        cursor: pointer;
      }

      /* WAITING ROOM DASHED CODE BOX & SILHOUETTE DUEL STAGE (Matches Screenshot 3) */
      .tka-room-stage {
        position: relative;
        border-radius: 26px;
        padding: 22px 16px 24px;
        text-align: center;
        overflow: hidden;
        background:
          radial-gradient(60% 45% at 15% 45%, rgba(56, 189, 248, 0.22) 0%, transparent 70%),
          radial-gradient(60% 45% at 85% 45%, rgba(244, 63, 94, 0.22) 0%, transparent 70%),
          linear-gradient(180deg, rgba(24, 19, 62, 0.94) 0%, rgba(13, 10, 38, 0.98) 100%);
        border: 1px solid rgba(167, 139, 250, 0.25);
        box-shadow: 0 22px 44px -18px rgba(0, 0, 0, 0.85);
      }
      .tka-code-dashed-box {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 12px;
        padding: 13px 24px;
        margin: 14px auto;
        border-radius: 18px;
        background: rgba(14, 18, 48, 0.88);
        border: 1.5px dashed rgba(56, 189, 248, 0.65);
        box-shadow: 0 0 28px rgba(56, 189, 248, 0.22);
        cursor: pointer;
      }
      .tka-neon-spinner {
        width: 56px;
        height: 56px;
        margin: 18px auto 14px;
        border-radius: 50%;
        border: 3.5px solid rgba(139, 92, 246, 0.22);
        border-top-color: #38bdf8;
        border-right-color: #a855f7;
        box-shadow: 0 0 22px rgba(56, 189, 248, 0.4);
        animation: tkaSpin 1.1s linear infinite;
      }
      @keyframes tkaSpin {
        from { transform: rotate(0deg); }
        to { transform: rotate(360deg); }
      }

      /* ACTIVE FOCUS BATTLE HUD (Matches Screenshot 4: Emerald Glow Ring + Stay Focused Pill) */
      #battleTimerScreen.tka-upgraded {
        position: fixed !important;
        inset: 0 !important;
        width: 100vw;
        width: 100dvw;
        height: 100dvh;
        z-index: 9990 !important;
        background:
          radial-gradient(60% 42% at 15% 24%, rgba(56, 189, 248, 0.18) 0%, transparent 70%),
          radial-gradient(60% 42% at 85% 24%, rgba(244, 63, 94, 0.18) 0%, transparent 70%),
          radial-gradient(65% 45% at 50% 62%, rgba(52, 211, 153, 0.12) 0%, transparent 72%),
          linear-gradient(180deg, #16113a 0%, #0d0a29 58%, #08061a 100%) !important;
        color: #ffffff;
        font-family: 'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, sans-serif;
        display: none;
        flex-direction: column;
        overflow-y: auto;
        overflow-x: hidden;
        -webkit-overflow-scrolling: touch;
      }
      #battleTimerScreen.tka-upgraded.active {
        display: flex !important;
      }
      #battleTimerScreen.tka-upgraded.tka-layout-cyber_neon {
        background:
          radial-gradient(65% 45% at 20% 20%, rgba(6, 182, 212, 0.28) 0%, transparent 70%),
          radial-gradient(65% 45% at 80% 75%, rgba(217, 70, 239, 0.22) 0%, transparent 70%),
          linear-gradient(180deg, #06182c 0%, #070d24 58%, #040714 100%) !important;
      }
      #battleTimerScreen.tka-upgraded.tka-layout-crimson_colosseum {
        background:
          radial-gradient(65% 45% at 50% 18%, rgba(244, 63, 94, 0.28) 0%, transparent 70%),
          radial-gradient(60% 45% at 80% 80%, rgba(245, 158, 11, 0.18) 0%, transparent 70%),
          linear-gradient(180deg, #2a0a18 0%, #170818 58%, #0b040d 100%) !important;
      }
      #battleTimerScreen.tka-upgraded.tka-layout-emerald_dojo {
        background:
          radial-gradient(65% 45% at 50% 20%, rgba(16, 185, 129, 0.26) 0%, transparent 70%),
          radial-gradient(60% 45% at 20% 80%, rgba(56, 189, 248, 0.15) 0%, transparent 70%),
          linear-gradient(180deg, #06241e 0%, #07171a 58%, #040c0f 100%) !important;
      }
      .tka-room-stage.tka-layout-cyber_neon {
        background:
          radial-gradient(65% 45% at 20% 25%, rgba(6, 182, 212, 0.28) 0%, transparent 70%),
          linear-gradient(180deg, rgba(8, 28, 52, 0.95) 0%, rgba(5, 12, 30, 0.98) 100%);
        border-color: rgba(34, 211, 238, 0.4);
      }
      .tka-room-stage.tka-layout-crimson_colosseum {
        background:
          radial-gradient(65% 45% at 50% 25%, rgba(244, 63, 94, 0.28) 0%, transparent 70%),
          linear-gradient(180deg, rgba(46, 12, 28, 0.95) 0%, rgba(20, 6, 18, 0.98) 100%);
        border-color: rgba(251, 113, 133, 0.4);
      }
      .tka-room-stage.tka-layout-emerald_dojo {
        background:
          radial-gradient(65% 45% at 50% 25%, rgba(16, 185, 129, 0.26) 0%, transparent 70%),
          linear-gradient(180deg, rgba(8, 38, 32, 0.95) 0%, rgba(5, 20, 22, 0.98) 100%);
        border-color: rgba(52, 211, 153, 0.4);
      }

      /* BREAK-ONLY BATTLE CHAT */
      .tka-chat-card {
        background: rgba(16, 13, 44, 0.88);
        border: 1px solid rgba(167, 139, 250, 0.26);
        border-radius: 18px;
        padding: 10px 12px;
        margin-bottom: 8px;
      }
      .tka-chat-card.unlocked {
        border-color: rgba(251, 191, 36, 0.5);
        box-shadow: 0 0 20px -6px rgba(251, 191, 36, 0.35);
      }
      .tka-chat-feed {
        max-height: 96px;
        overflow-y: auto;
        display: flex;
        flex-direction: column;
        gap: 6px;
        margin: 8px 0;
        padding-right: 2px;
      }
      .tka-chat-msg {
        max-width: 82%;
        padding: 6px 10px;
        border-radius: 13px;
        font-size: 11.5px;
        line-height: 1.35;
        word-break: break-word;
      }
      .tka-chat-msg.mine {
        align-self: flex-end;
        background: linear-gradient(135deg, rgba(37, 99, 235, 0.55), rgba(56, 189, 248, 0.35));
        border: 1px solid rgba(56, 189, 248, 0.45);
        color: #ffffff;
      }
      .tka-chat-msg.theirs {
        align-self: flex-start;
        background: rgba(136, 19, 55, 0.45);
        border: 1px solid rgba(251, 113, 133, 0.4);
        color: #ffe4e6;
      }
      .tka-timer-shell {
        width: 100%;
        max-width: 30rem;
        margin: 0 auto;
        padding: max(12px, env(safe-area-inset-top, 12px)) 16px calc(20px + env(safe-area-inset-bottom, 0px));
        flex: 1;
        display: flex;
        flex-direction: column;
        justify-content: space-between;
      }
      .tka-emerald-ring-wrap {
        position: relative;
        width: clamp(228px, 60vw, 266px);
        height: clamp(228px, 60vw, 266px);
        margin: 4px auto;
        display: flex;
        align-items: center;
        justify-content: center;
      }
      .tka-emerald-ring-wrap.engaged {
        filter: drop-shadow(0 0 26px rgba(52, 211, 153, 0.45));
      }
      .tka-ring-center-btn {
        width: 44px;
        height: 44px;
        border-radius: 50%;
        border: none;
        background: linear-gradient(180deg, #3b82f6 0%, #1d4ed8 100%);
        color: #ffffff;
        font-size: 15px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        box-shadow: 0 6px 18px rgba(37, 99, 235, 0.6), inset 0 1px 0 rgba(255, 255, 255, 0.35);
        cursor: pointer;
        margin-top: 10px;
        transition: transform 0.14s ease;
      }
      .tka-ring-center-btn:active { transform: scale(0.92); }
      .tka-ring-center-btn.paused {
        background: linear-gradient(180deg, #fcd34d 0%, #f59e0b 100%);
        color: #1c1305;
        box-shadow: 0 6px 18px rgba(245, 158, 11, 0.55);
      }
      .tka-stay-focused-pill {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 8px;
        padding: 11px 18px;
        border-radius: 16px;
        background: rgba(24, 19, 62, 0.85);
        border: 1px solid rgba(167, 139, 250, 0.24);
        font-size: 13px;
        font-weight: 700;
        color: #f8fafc;
      }

      /* HISTORY FILTER PILLS (Matches Screenshot 6: All / Wins / Losses) */
      .tka-filter-row {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 8px;
        margin-bottom: 14px;
      }
      .tka-filter-pill {
        padding: 9px 12px;
        border-radius: 999px;
        border: 1px solid rgba(167, 139, 250, 0.22);
        background: rgba(29, 23, 68, 0.78);
        color: #cbd5e1;
        font-size: 12.5px;
        font-weight: 800;
        cursor: pointer;
        transition: all 0.16s ease;
      }
      .tka-filter-pill.active {
        background: linear-gradient(180deg, #fcd34d 0%, #f59e0b 100%);
        border-color: #fbbf24;
        color: #1c1305;
        box-shadow: 0 6px 16px -4px rgba(245, 158, 11, 0.5);
      }

      /* INPUTS & DROPDOWNS */
      .tka-input {
        width: 100%;
        padding: 11px 14px;
        border-radius: 14px;
        background: rgba(13, 10, 38, 0.88);
        border: 1px solid rgba(167, 139, 250, 0.25);
        color: #ffffff;
        font-size: 13.5px;
        font-weight: 600;
        outline: none;
      }
      .tka-input:focus {
        border-color: #fbbf24;
        box-shadow: 0 0 0 3px rgba(251, 191, 36, 0.2);
      }
      .tka-label {
        display: block;
        font-size: 11px;
        font-weight: 800;
        letter-spacing: 0.06em;
        text-transform: uppercase;
        color: #c4b5fd;
        margin-bottom: 6px;
      }

      .tka-dd { position: relative; width: 100%; }
      .tka-dd-trigger {
        width: 100%;
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 10px 13px;
        border-radius: 14px;
        background: rgba(13, 10, 38, 0.88);
        border: 1px solid rgba(167, 139, 250, 0.25);
        color: #ffffff;
        font-size: 13px;
        font-weight: 700;
        text-align: left;
        cursor: pointer;
      }
      .tka-dd-icon { color: #fbbf24; font-size: 12px; flex-shrink: 0; }
      .tka-dd-val { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .tka-dd-pill {
        font-size: 10px;
        font-weight: 800;
        color: #e9d5ff;
        background: rgba(124, 58, 237, 0.35);
        padding: 2px 8px;
        border-radius: 999px;
      }
      .tka-dd-menu {
        position: absolute;
        left: 0;
        right: 0;
        top: calc(100% + 6px);
        z-index: 60;
        max-height: 210px;
        overflow-y: auto;
        padding: 6px;
        border-radius: 16px;
        background: #141038;
        border: 1px solid rgba(167, 139, 250, 0.35);
        box-shadow: 0 20px 40px rgba(0, 0, 0, 0.85);
        display: flex;
        flex-direction: column;
        gap: 4px;
      }
      .tka-dd-item {
        width: 100%;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        padding: 8px 10px;
        border-radius: 11px;
        border: none;
        background: transparent;
        color: #ffffff;
        text-align: left;
        cursor: pointer;
      }
      .tka-dd-item.selected { background: rgba(251, 191, 36, 0.16); }
      .tka-dd-item-title { font-size: 12.5px; font-weight: 700; }
      .tka-dd-item-sub { font-size: 10.5px; color: #a5b4fc; }
      .tka-dd-radio {
        width: 18px;
        height: 18px;
        border-radius: 50%;
        border: 1.5px solid rgba(255, 255, 255, 0.25);
        display: inline-flex;
        align-items: center;
        justify-content: center;
        font-size: 9px;
      }
      .tka-dd-item.selected .tka-dd-radio {
        background: #fbbf24;
        border-color: #fbbf24;
        color: #1c1305;
      }

      .tka-mini-opt {
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 9px 11px;
        border-radius: 13px;
        background: rgba(13, 10, 38, 0.85);
        border: 1px solid rgba(167, 139, 250, 0.2);
        cursor: pointer;
        font-size: 12px;
        color: #f8fafc;
      }
      .tka-mini-opt.checked {
        background: rgba(52, 211, 153, 0.14);
        border-color: rgba(52, 211, 153, 0.45);
      }

      .tka-gamer-grid {
        display: grid;
        grid-template-columns: repeat(4, minmax(0, 1fr));
        gap: 8px;
        max-height: 220px;
        overflow-y: auto;
        padding-right: 2px;
      }
      .tka-gamer-opt {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 5px;
        padding: 7px 4px;
        border-radius: 14px;
        background: rgba(13, 10, 38, 0.82);
        border: 1.5px solid rgba(167, 139, 250, 0.22);
        color: #e2e8f0;
        cursor: pointer;
      }
      .tka-gamer-opt.selected {
        border-color: #fbbf24;
        background: rgba(251, 191, 36, 0.16);
        color: #ffffff;
      }
      .tka-gamer-badge {
        width: 40px;
        height: 40px;
        border-radius: 50%;
        overflow: hidden;
      }
      .tka-gamer-badge img { width: 100%; height: 100%; object-fit: cover; display: block; }

      .tka-status-bar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        padding: 10px 14px;
        margin-bottom: 12px;
        border-radius: 14px;
        background: rgba(124, 58, 237, 0.28);
        border: 1px solid rgba(196, 181, 253, 0.4);
        color: #ffffff;
        font-size: 12px;
        font-weight: 600;
      }
      .tka-status-close {
        background: transparent;
        border: none;
        color: #e2e8f0;
        cursor: pointer;
      }

      /* MODALS */
      .tka-modal-backdrop,
      #battleResultModal.tka-upgraded {
        position: fixed !important;
        inset: 0 !important;
        z-index: 10010 !important;
        background:
          radial-gradient(60% 45% at 50% 25%, rgba(124, 58, 237, 0.45) 0%, transparent 72%),
          rgba(9, 7, 30, 0.92) !important;
        backdrop-filter: blur(16px);
        -webkit-backdrop-filter: blur(16px);
        display: none;
        align-items: center;
        justify-content: center;
        padding: 16px;
        overflow-y: auto;
      }
      #taskoraNameEditModal, #chPointsModal { z-index: 10025 !important; }
      #tkaConfirmCancelModal {
        position: fixed !important;
        inset: 0 !important;
        z-index: 10035 !important;
        background: rgba(9, 7, 30, 0.88) !important;
        backdrop-filter: blur(14px);
        display: none !important;
        align-items: center;
        justify-content: center;
        padding: 16px;
      }
      #tkaErrorPopupModal {
        position: fixed !important;
        inset: 0 !important;
        z-index: 10045 !important;
        background: rgba(9, 7, 30, 0.9) !important;
        backdrop-filter: blur(14px);
        display: none !important;
        align-items: center;
        justify-content: center;
        padding: 16px;
      }
      #tkaConfirmCancelModal.active,
      #tkaErrorPopupModal.active,
      .tka-modal-backdrop.active,
      #battleResultModal.tka-upgraded.active {
        display: flex !important;
        opacity: 1 !important;
        visibility: visible !important;
        pointer-events: auto !important;
      }

      .tka-toast-stack {
        position: fixed;
        top: 18px;
        left: 50%;
        transform: translateX(-50%);
        width: 100%;
        max-width: 340px;
        padding: 0 16px;
        z-index: 10060;
        display: flex;
        flex-direction: column;
        gap: 8px;
        pointer-events: none;
      }
      .tka-toast {
        padding: 10px 16px;
        border-radius: 9999px;
        font-size: 12px;
        font-weight: 700;
        text-align: center;
        color: #ffffff;
        background: rgba(22, 17, 58, 0.96);
        border: 1px solid rgba(251, 191, 36, 0.45);
        box-shadow: 0 14px 28px rgba(0, 0, 0, 0.7);
        transition: opacity 0.25s ease;
        display: flex;
        align-items: center;
        justify-content: center;
      }
      .tka-toast.ok { border-color: #34d399; color: #a7f3d0; }
      .tka-toast.err { border-color: #fb7185; color: #fecdd3; }
    `;
    document.head.appendChild(style);

    document.addEventListener("click", (ev) => {
      if (!openCustomDropdown) return;
      if (!ev.target?.closest?.(".tka-dd")) {
        openCustomDropdown = null;
        render(true);
      }
    });
  }

  function syncBodyScrollLock() {
    const overlayOpen =
      $("tkaFullArena")?.classList.contains("active") ||
      $("battleTimerScreen")?.classList.contains("active") ||
      $("battleResultModal")?.classList.contains("active") ||
      $("tkaConfirmCancelModal")?.classList.contains("active") ||
      $("tkaErrorPopupModal")?.classList.contains("active") ||
      $("taskoraNameEditModal")?.classList.contains("active") ||
      $("chPointsModal")?.classList.contains("active");
    document.body.classList.toggle("tka-no-scroll", !!overlayOpen);
  }

  /* ==========================================================================
     CUSTOM ARCADE SVG GRAPHICS (Crown + Crossed Swords, Ribbon Banner, Silhouette)
     ========================================================================== */

  function heroCrownSwordsSVG() {
    return `
      <svg viewBox="0 0 160 118" width="128" height="94" style="display:block;margin:0 auto;position:relative;z-index:1;filter:drop-shadow(0 8px 22px rgba(251,191,36,0.45));" aria-hidden="true">
        <defs>
          <linearGradient id="tkaHeroGold" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stop-color="#fef08a" />
            <stop offset="55%" stop-color="#fbbf24" />
            <stop offset="100%" stop-color="#d97706" />
          </linearGradient>
          <linearGradient id="tkaSteel" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stop-color="#ffffff" />
            <stop offset="55%" stop-color="#cbd5e1" />
            <stop offset="100%" stop-color="#64748b" />
          </linearGradient>
        </defs>
        <!-- Left Sword -->
        <g transform="rotate(-42 80 68)">
          <path d="M74 14 L80 4 L86 14 L86 84 H74 Z" fill="url(#tkaSteel)" />
          <rect x="62" y="82" width="36" height="8" rx="4" fill="url(#tkaHeroGold)" />
          <rect x="75" y="90" width="10" height="18" rx="3" fill="#92400e" />
          <circle cx="80" cy="111" r="6" fill="url(#tkaHeroGold)" />
        </g>
        <!-- Right Sword -->
        <g transform="rotate(42 80 68)">
          <path d="M74 14 L80 4 L86 14 L86 84 H74 Z" fill="url(#tkaSteel)" />
          <rect x="62" y="82" width="36" height="8" rx="4" fill="url(#tkaHeroGold)" />
          <rect x="75" y="90" width="10" height="18" rx="3" fill="#92400e" />
          <circle cx="80" cy="111" r="6" fill="url(#tkaHeroGold)" />
        </g>
        <!-- Golden Crown Centerpiece -->
        <path d="M46 66 L52 34 L68 50 L80 28 L92 50 L108 34 L114 66 Z" fill="url(#tkaHeroGold)" stroke="#78350f" stroke-width="2.5" stroke-linejoin="round" />
        <rect x="46" y="64" width="68" height="10" rx="4" fill="url(#tkaHeroGold)" stroke="#78350f" stroke-width="2" />
        <circle cx="52" cy="31" r="4" fill="#fef08a" />
        <circle cx="80" cy="24" r="4.5" fill="#fef08a" />
        <circle cx="108" cy="31" r="4" fill="#fef08a" />
      </svg>
    `;
  }

  function victoryTrophyRibbonSVG(headline = "You Won!", isWin = true) {
    const ribbonColor = isWin ? "#fbbf24" : "#f43f5e";
    const ribbonDark = isWin ? "#d97706" : "#be123c";
    const textColor = isWin ? "#1c1305" : "#ffffff";
    return `
      <div style="position:relative;margin:0 auto 10px;max-width:290px;">
        <svg viewBox="0 0 280 148" width="260" height="138" style="display:block;margin:0 auto;filter:drop-shadow(0 10px 26px rgba(251,191,36,0.45));" aria-hidden="true">
          <defs>
            <linearGradient id="vicCup" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stop-color="#fef08a" />
              <stop offset="50%" stop-color="#fbbf24" />
              <stop offset="100%" stop-color="#b45309" />
            </linearGradient>
          </defs>
          <!-- Confetti Sparkles -->
          <circle cx="54" cy="32" r="4" fill="#38bdf8" />
          <circle cx="226" cy="28" r="4.5" fill="#f43f5e" />
          <circle cx="38" cy="64" r="3.5" fill="#34d399" />
          <circle cx="242" cy="62" r="3.5" fill="#fbbf24" />
          <polygon points="75,18 81,22 77,28 71,24" fill="#fbbf24" />
          <polygon points="204,16 210,20 206,26 200,22" fill="#a855f7" />
          <!-- Trophy -->
          <path d="M108 30 C88 30, 88 60, 112 60" fill="none" stroke="url(#vicCup)" stroke-width="6.5" stroke-linecap="round" />
          <path d="M172 30 C192 30, 192 60, 168 60" fill="none" stroke="url(#vicCup)" stroke-width="6.5" stroke-linecap="round" />
          <path d="M106 20 H174 V48 C174 68, 158 78, 140 78 C122 78, 106 68, 106 48 Z" fill="url(#vicCup)" />
          <rect x="133" y="77" width="14" height="16" rx="3" fill="url(#vicCup)" />
          <rect x="116" y="91" width="48" height="8" rx="4" fill="url(#vicCup)" />
          <!-- Ribbon Banner -->
          <polygon points="24,104 54,104 54,136 24,136 36,120" fill="${ribbonDark}" />
          <polygon points="256,104 226,104 226,136 256,136 244,120" fill="${ribbonDark}" />
          <rect x="46" y="96" width="188" height="38" rx="12" fill="${ribbonColor}" stroke="#fef08a" stroke-width="1.5" />
          <text x="140" y="121" text-anchor="middle" fill="${textColor}" font-family="Plus Jakarta Sans, sans-serif" font-size="20" font-weight="900">${esc(headline)}</text>
        </svg>
      </div>
    `;
  }

  function miniCrownBadgeSVG() {
    return `
      <svg viewBox="0 0 44 30" width="34" height="24" aria-hidden="true">
        <path d="M4 24 L8 8 L16 16 L22 4 L28 16 L36 8 L40 24 Z" fill="#fbbf24" stroke="#78350f" stroke-width="2" stroke-linejoin="round" />
        <rect x="4" y="23" width="36" height="5" rx="2.5" fill="#f59e0b" />
      </svg>
    `;
  }

  function crossedSwordsBadgeSVG(size = 18) {
    return `
      <svg viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true">
        <path fill="#e2e8f0" d="M20.5 3.5L14 10l1.5 1.5L22 5V3.5h-1.5zM3.5 3.5H2V5l11.5 11.5-2 2 1.5 1.5 2-2 2.5 2.5 1.5-1.5-2.5-2.5 2-2-1.5-1.5-2 2L3.5 3.5zm5 12.5L6 18.5 4.5 17 7 14.5 8.5 16z"/>
      </svg>
    `;
  }

  /* ==========================================================================
     AVATAR HELPERS (CYAN VS CRIMSON CIRCULAR DUEL FRAMES)
     ========================================================================== */

  const CARTOON_AVATAR_STYLES = [
    { style: "adventurer", prefix: "Hero", bg: "2563eb,38bdf8", grad: "linear-gradient(135deg, #2563eb, #38bdf8)" },
    { style: "adventurer-neutral", prefix: "Ace", bg: "dc2626,f43f5e", grad: "linear-gradient(135deg, #dc2626, #f43f5e)" },
    { style: "fun-emoji", prefix: "Toon", bg: "f59e0b,fbbf24", grad: "linear-gradient(135deg, #f59e0b, #fbbf24)" },
    { style: "bottts-neutral", prefix: "Bot", bg: "7c3aed,a855f7", grad: "linear-gradient(135deg, #7c3aed, #a855f7)" },
    { style: "big-smile", prefix: "Joy", bg: "059669,10b981", grad: "linear-gradient(135deg, #059669, #10b981)" },
    { style: "lorelei", prefix: "Star", bg: "db2777,ec4899", grad: "linear-gradient(135deg, #db2777, #ec4899)" },
    { style: "pixel-art", prefix: "Pixel", bg: "0284c7,22d3ee", grad: "linear-gradient(135deg, #0284c7, #22d3ee)" },
    { style: "avataaars", prefix: "Champ", bg: "4f46e5,818cf8", grad: "linear-gradient(135deg, #4f46e5, #818cf8)" },
  ];

  function generateDynamicGamerBatch(batchIdx) {
    return CARTOON_AVATAR_STYLES.map((cfg, i) => {
      const seed = `TaskoraCartoon_${batchIdx}_${i}_${Math.floor(Math.random() * 9000 + 1000)}`;
      const url = `https://api.dicebear.com/9.x/${cfg.style}/svg?seed=${seed}&backgroundColor=${cfg.bg}&backgroundType=gradientLinear`;
      return {
        id: `cartoon_${batchIdx}_${i}`,
        label: `${cfg.prefix}-${batchIdx * 8 + i + 1}`,
        url,
        grad: cfg.grad,
      };
    });
  }

  window.taskoraShuffleGamerAvatars = (context = "edit") => {
    avatarShuffleBatch += 1;
    gamerAvatarRoster = generateDynamicGamerBatch(avatarShuffleBatch);
    playTacticalSfx("click");

    if (context === "reg") {
      const first = gamerAvatarRoster[0];
      if (first) {
        selectedRegAvatarId = first.id;
        selectedRegAvatarUrl = first.url;
      }
      render(true);
    } else {
      const first = gamerAvatarRoster[0];
      if (first) {
        selectedEditAvatarId = first.id;
        selectedEditAvatarUrl = first.url;
        selectedEditPhotoUrl = "";
      }
      renderEditGamerAvatarGrid();
      window.taskoraRefreshEditAvatarPreview();
    }
    notifyToast("Loaded new free cartoon icons!", "success");
  };

  function getGamerAvatarPreset(avatarId, explicitUrl = "") {
    if (!avatarId && !explicitUrl) return null;
    const found =
      gamerAvatarRoster.find((g) => g.id === avatarId) ||
      BASE_GAMER_AVATARS.find((g) => g.id === avatarId);
    if (found) return found;
    if (explicitUrl) {
      return {
        id: avatarId || "custom_gamer",
        label: "Fighter",
        url: explicitUrl,
        grad: "linear-gradient(135deg, #2563eb, #38bdf8)",
      };
    }
    return null;
  }

  function duelAvatarHTML(name, ringColor = "cyan", sizePx = 56, avatarOpt = null, showCrown = false) {
    const initials = (String(name || "P").trim().slice(0, 2) || "P").toUpperCase();
    const photoUrl = avatarOpt?.photoUrl || "";
    const gamerPreset = getGamerAvatarPreset(avatarOpt?.avatarId, avatarOpt?.avatarUrl);
    const imgSrc = photoUrl || gamerPreset?.url || "";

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
    const photoUrl = avatarOpt?.photoUrl || "";
    const gamerPreset = getGamerAvatarPreset(avatarOpt?.avatarId, avatarOpt?.avatarUrl);
    const imgSrc = photoUrl || gamerPreset?.url || "";
    el.innerHTML = imgSrc
      ? `<img src="${esc(imgSrc)}" alt="${esc(name || "Player")}" onerror="this.style.display='none';this.parentNode.textContent='${escJsAttr(initials)}'" />`
      : esc(initials);
  }

  /* ==========================================================================
     ARENA SHELL & HEADERLESS FOCUS BATTLE DOM BOOTSTRAP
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
              <button type="button" id="tkaTopProfileBtn" onclick="taskoraEditPlayerName()" style="background:transparent;border:none;padding:0;cursor:pointer;display:inline-flex;" title="Edit Profile & Cartoon Icon">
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
          <!-- TOP MATCH HEADER BAR (Matches Screenshot 4: Back + Trophy Focus Battle + Expand/SFX) -->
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

          <!-- PLAYER DUEL HEADER (Cyan Left Avatar vs Lightning VS vs Crimson Right Avatar) -->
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

          <!-- EMERALD-GLOWING CIRCULAR TIMER RING WITH INTEGRATED PLAY/PAUSE -->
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

          <!-- SECONDARY POMODORO CONTROLS & PRIVATE MINI-TASKS -->
          <div>
            <div style="display:flex;align-items:center;justify-content:center;gap:10px;margin-bottom:10px;">
              <button id="battleSkipBtn" type="button" class="tka-btn tka-btn-ghost" style="min-height:36px;padding:6px 14px;font-size:11.5px;" onclick="taskoraBattleSkip()">
                <i class="fa-solid fa-forward-step"></i><span>Break</span>
              </button>
              <span id="battlePomodoroSession" class="tka-mono" style="font-size:11.5px;font-weight:800;color:#c4b5fd;padding:6px 12px;border-radius:999px;background:rgba(255,255,255,0.06);">1 / 4</span>
              <button id="battleRestartBtn" type="button" class="tka-btn tka-btn-ghost" style="min-height:36px;padding:6px 14px;font-size:11.5px;" onclick="taskoraBattleRestart()" title="Reset Section">
                <i class="fa-solid fa-rotate-left"></i><span>Reset</span>
              </button>
            </div>

            <div id="battlePrivateChecklistBox" class="tka-hidden" style="margin-bottom:10px;"></div>

            <!-- BREAK-ONLY BATTLE CHAT (Unlocked during Short & Long Breaks) -->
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

            <!-- STAY FOCUSED MOTIVATIONAL PILL (Matches Screenshot 4) -->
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

    if (!$("taskoraNameEditModal")) {
      const nm = document.createElement("div");
      nm.id = "taskoraNameEditModal";
      nm.className = "tka-modal-backdrop hidden";
      nm.innerHTML = `
        <div class="tka-panel" style="width:100%;max-width:380px;padding:20px;">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:14px;">
            <div style="font-size:16px;font-weight:800;color:#ffffff;">Fighter Profile</div>
            <button type="button" onclick="taskoraCloseNameEdit()" class="tka-icon-btn" style="width:32px;height:32px;">
              <i class="fa-solid fa-xmark" style="font-size:12px;"></i>
            </button>
          </div>

          <div style="display:flex;align-items:center;gap:12px;margin-bottom:12px;">
            <div class="tka-duel-ring cyan" style="width:58px;height:58px;">
              <div id="tkaEditAvatarPreview" class="tka-duel-inner" style="font-size:18px;">PL</div>
            </div>
            <div style="flex:1;min-width:0;">
              <label class="tka-label" for="taskoraNameEditInput">Fighter Name</label>
              <input id="taskoraNameEditInput" type="text" maxlength="24" class="tka-input" placeholder="Fighter name" oninput="taskoraRefreshEditAvatarPreview()" />
            </div>
          </div>

          <button type="button" class="tka-btn tka-btn-ghost" style="width:100%;min-height:40px;margin-bottom:12px;font-size:12px;" onclick="taskoraSyncProfileNameAndPic()">
            <i class="fa-solid fa-user-check" style="color:#fbbf24;"></i> Sync with Taskora Profile
          </button>

          <div style="margin-bottom:10px;">
            <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;">
              <span class="tka-label" style="margin:0;">Select Avatar</span>
              <button type="button" onclick="taskoraShuffleGamerAvatars('edit')" style="background:rgba(255,255,255,0.08);border:1px solid rgba(255,255,255,0.14);border-radius:999px;color:#fbbf24;font-size:10.5px;font-weight:800;padding:3px 10px;cursor:pointer;display:inline-flex;align-items:center;gap:5px;">
                <i class="fa-solid fa-dice"></i> Shuffle
              </button>
            </div>
            <div id="tkaEditGamerGrid" class="tka-gamer-grid"></div>
          </div>

          <div id="taskoraNameEditError" style="font-size:11px;color:#fb7185;min-height:18px;margin-top:4px;"></div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:6px;">
            <button type="button" class="tka-btn tka-btn-ghost" style="min-height:42px;" onclick="taskoraCloseNameEdit()">Cancel</button>
            <button type="button" class="tka-btn tka-btn-gold" style="min-height:42px;" onclick="taskoraSavePlayerName()">Save</button>
          </div>
        </div>
      `;
      nm.addEventListener("click", (ev) => {
        if (ev.target === nm) window.taskoraCloseNameEdit();
      });
      document.body.appendChild(nm);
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
     ARCADE ESPORTS VIEWS (MATCHING ALL 6 SCREENS FROM MOCKUP)
     ========================================================================== */

  function renderLoadingView() {
    return `
      <div class="tka-panel" style="padding:36px 20px;text-align:center;max-width:360px;width:100%;margin:auto;">
        <div class="tka-neon-spinner" style="margin-top:0;"></div>
        <h2 style="font-size:17px;font-weight:800;color:#ffffff;margin:0;">${esc(bootStatusText)}</h2>
      </div>
    `;
  }

  function renderRegistrationView() {
    const host = getHostProfileInfo();
    const initialVal = esc($("challengePlayerName")?.value || host.name || "");
    return `
      <div class="tka-panel" style="padding:20px;max-width:400px;width:100%;margin:auto;">
        <div style="display:flex;align-items:center;gap:12px;margin-bottom:14px;">
          ${duelAvatarHTML(initialVal || "Player", "cyan", 58, { avatarId: selectedRegAvatarId, avatarUrl: selectedRegAvatarUrl })}
          <div>
            <h2 style="font-size:18px;font-weight:800;color:#ffffff;margin:0;">Fighter Profile</h2>
            <div style="font-size:12px;color:#c4b5fd;margin-top:2px;">Choose your callsign &amp; avatar</div>
          </div>
        </div>

        <button type="button" class="tka-btn tka-btn-ghost" style="width:100%;min-height:40px;margin-bottom:12px;font-size:12px;" onclick="taskoraUseHostProfileForReg()">
          <i class="fa-solid fa-user-check" style="color:#fbbf24;"></i> Sync with Taskora Profile
        </button>

        <div style="margin-bottom:12px;">
          <label class="tka-label" for="tkaRegNameInput">Fighter Name</label>
          <input
            id="tkaRegNameInput"
            type="text"
            maxlength="24"
            value="${initialVal}"
            placeholder="Your fighter name"
            class="tka-input"
          />
        </div>

        <div style="margin-bottom:16px;">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;">
            <span class="tka-label" style="margin:0;">Choose Avatar</span>
            <button type="button" onclick="taskoraShuffleGamerAvatars('reg')" style="background:rgba(255,255,255,0.08);border:1px solid rgba(255,255,255,0.14);border-radius:999px;color:#fbbf24;font-size:10.5px;font-weight:800;padding:3px 10px;cursor:pointer;display:inline-flex;align-items:center;gap:5px;">
              <i class="fa-solid fa-dice"></i> Shuffle
            </button>
          </div>
          <div class="tka-gamer-grid">
            ${gamerAvatarRoster
              .map(
                (g) => `
              <button
                type="button"
                class="tka-gamer-opt ${selectedRegAvatarId === g.id ? "selected" : ""}"
                onclick="taskoraSelectRegAvatar('${g.id}', '${escJsAttr(g.url)}')"
              >
                <span class="tka-gamer-badge" style="background:${g.grad};"><img src="${esc(g.url)}" alt="${esc(g.label)}" loading="lazy" /></span>
                <span style="font-size:10px;font-weight:700;">${esc(g.label)}</span>
              </button>
            `
              )
              .join("")}
          </div>
        </div>

        <button id="tkaRegSaveBtn" type="button" class="tka-btn tka-btn-gold" style="width:100%;" onclick="taskoraRegisterPlayer()">
          Enter Focus Battles
        </button>
        <div id="chRegistrationMessage" style="font-size:11px;color:#fbbf24;margin-top:8px;min-height:16px;" role="status" aria-live="polite"></div>
      </div>
    `;
  }

  /* SCREEN 1: HOME / LOBBY ("Focus Battles" Hero + Create/Find Pills + Your Battles Duel Card) */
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

  /* SCREEN 2: CREATE BATTLE (Mode Cards + Custom 1min–24hr Settings + Create & Share Gold Pill) */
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

        <!-- BATTLE SETTINGS CARD (Editable Details: Title, Stake, Focus Goal 1m-24h, Deadline 1m-24h) -->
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

          <!-- Row 1: Stake Points (- 100 + & Direct Input) -->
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

          <!-- Row 2: Focus Goal (1 min to 24 hr with min/hr selector) -->
          <div class="tka-setting-row">
            <div style="display:flex;align-items:center;gap:10px;">
              <span style="width:30px;height:30px;border-radius:10px;background:rgba(244,63,94,0.16);color:#fb7185;display:inline-flex;align-items:center;justify-content:center;font-size:14px;">
                <i class="fa-solid fa-bullseye"></i>
              </span>
              <div>
                <div style="font-size:13.5px;font-weight:700;color:#ffffff;">Focus Goal</div>
                <div style="font-size:10px;color:#a5b4fc;">1 min – 24 hr</div>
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

          <!-- Row 3: Deadline (1 min to 24 hr with min/hr selector) -->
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

          <!-- Row 4: Battle Layout Dropdown -->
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

    // Waiting for opponent (Matches Screenshot 3: Dashed Cyan Room Code + Neon Ring Spinner + Cancel Battle)
    if (ch.status === "open") {
      return `
        <div class="tka-room-stage ${layoutClass}">
          <div style="font-size:18px;font-weight:800;color:#ffffff;">Waiting for opponent…</div>
          <div style="font-size:12.5px;color:#c4b5fd;margin-top:4px;">Share this code with your friend</div>

          <button type="button" class="tka-code-dashed-box" onclick="copyChallengeCode()" title="Tap to copy code">
            <span class="tka-mono" style="font-size:28px;font-weight:900;letter-spacing:0.14em;color:#ffffff;">${esc(code)}</span>
            <i class="fa-regular fa-copy" style="font-size:18px;color:#93c5fd;"></i>
          </button>

          <div class="tka-neon-spinner"></div>

          <div style="font-size:13.5px;font-weight:700;color:#f8fafc;line-height:1.45;max-width:220px;margin:0 auto 22px;">
            Waiting for your friend<br/>to join the battle…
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

  /* FIND BATTLE VIEW (Invite Code + Open Public Battles) */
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
                        ${duelAvatarHTML(ch.creatorName || "Host", "crimson", 48, { avatarId: ch.creatorAvatarId, avatarUrl: ch.creatorAvatarUrl, photoUrl: ch.creatorPhotoUrl })}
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
            ${duelAvatarHTML(p ? rivalName : "?", "crimson", 64, { avatarId: p?.rivalAvatarId, avatarUrl: p?.rivalAvatarUrl, photoUrl: p?.rivalPhotoUrl })}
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

  /* SCREEN 6: BATTLE HISTORY (All / Wins / Losses Pills + Crossed Swords Cards + Show Full History) */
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
        <!-- FILTER PILLS (All / Wins / Losses) -->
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

  /* SCREEN 5: VICTORY / RESULT COMPARISON (Cyan vs Crimson Avatars, Crown on Winner, +100 / -100) */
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
        <!-- MY COLUMN -->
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

        <!-- RIVAL COLUMN -->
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
      playerName: playerProfile?.name || "",
      playerAvatarId: playerProfile?.avatarId || "",
      playerAvatarUrl: playerProfile?.avatarUrl || "",
      playerPhotoUrl: playerProfile?.photoUrl || "",
      regAvatarId: selectedRegAvatarId,
      rosterBatch: avatarShuffleBatch,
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
      const isHomeLobby = !activeCh && currentView === "lobby";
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
        const pageTitle = activeCh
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

    // Highlight active bottom dock tab (Home / History / Battles)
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

    if (uid && !playerProfile?.name) {
      updateArenaHeaderTitle(null);
      const html = `<div class="tka-root" style="flex:1;display:flex;align-items:center;justify-content:center;">${renderRegistrationView()}</div>`;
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
     CREATE BATTLE STEPPERS & INPUT HANDLERS (1 min to 24 hr)
     ========================================================================== */

  function clampBattleDuration(val, unit) {
    const n = Math.max(1, Math.round(Number(val) || 1));
    if (unit === "hr") return Math.min(24, n);
    return Math.min(1440, n); // 1440 min = 24 hr max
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
    createForm.goalValue = clampBattleDuration(val, createForm.goalUnit);
    render(true);
  };

  window.taskoraSetCreateGoalUnit = (unit) => {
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
    openCustomDropdown = null;
    $("tkaFullArena")?.classList.remove("active");
    $("battleTimerScreen")?.classList.remove("active");
    $("battleResultModal")?.classList.remove("active");
    $("tkaConfirmCancelModal")?.classList.remove("active");
    $("tkaErrorPopupModal")?.classList.remove("active");
    $("chPointsModal")?.classList.remove("active", "flex");
    $("taskoraNameEditModal")?.classList.remove("active", "flex");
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
    currentView = view || "lobby";
    openCustomDropdown = null;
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
     MODALS, PROFILE SYNC & AVATAR PICKER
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

  window.taskoraSelectRegAvatar = (id, url = "") => {
    selectedRegAvatarId = id;
    const preset = getGamerAvatarPreset(id, url);
    selectedRegAvatarUrl = preset?.url || url || "";
    const inp = $("tkaRegNameInput");
    if (inp && $("challengePlayerName")) {
      $("challengePlayerName").value = inp.value;
    }
    playTacticalSfx("click");
    render(true);
  };

  window.taskoraUseHostProfileForReg = () => {
    const host = getHostProfileInfo();
    const inp = $("tkaRegNameInput");
    if (inp) inp.value = host.name;
    if ($("challengePlayerName")) $("challengePlayerName").value = host.name;
    notifyToast(`Synced profile name: ${host.name}`, "success");
  };

  function renderEditGamerAvatarGrid() {
    const grid = $("tkaEditGamerGrid");
    if (!grid) return;
    grid.innerHTML = gamerAvatarRoster
      .map(
        (g) => `
      <button
        type="button"
        class="tka-gamer-opt ${!selectedEditPhotoUrl && selectedEditAvatarId === g.id ? "selected" : ""}"
        onclick="taskoraPickEditGamerAvatar('${g.id}', '${escJsAttr(g.url)}')"
      >
        <span class="tka-gamer-badge" style="background:${g.grad};"><img src="${esc(g.url)}" alt="${esc(g.label)}" loading="lazy" /></span>
        <span style="font-size:10px;font-weight:700;">${esc(g.label)}</span>
      </button>
    `
      )
      .join("");
  }

  window.taskoraRefreshEditAvatarPreview = () => {
    const prev = $("tkaEditAvatarPreview");
    const nameVal = $("taskoraNameEditInput")?.value || getMyDisplayName();
    if (!prev) return;
    applyDuelAvatarToElement(prev, nameVal, {
      avatarId: selectedEditAvatarId,
      avatarUrl: selectedEditAvatarUrl,
      photoUrl: selectedEditPhotoUrl,
    });
  };

  window.taskoraPickEditGamerAvatar = (id, url = "") => {
    selectedEditAvatarId = id;
    const preset = getGamerAvatarPreset(id, url);
    selectedEditAvatarUrl = preset?.url || url || "";
    selectedEditPhotoUrl = "";
    playTacticalSfx("click");
    renderEditGamerAvatarGrid();
    window.taskoraRefreshEditAvatarPreview();
  };

  window.taskoraSyncProfileNameAndPic = () => {
    const host = getHostProfileInfo();
    const inp = $("taskoraNameEditInput");
    if (inp) inp.value = host.name;
    if (host.photoUrl) {
      selectedEditPhotoUrl = host.photoUrl;
      selectedEditAvatarId = "";
      selectedEditAvatarUrl = "";
    }
    renderEditGamerAvatarGrid();
    window.taskoraRefreshEditAvatarPreview();
    notifyToast("Loaded Taskora profile info", "success");
  };

  window.taskoraEditPlayerName = () => {
    ensureArenaOverlays();
    const modal = $("taskoraNameEditModal");
    const input = $("taskoraNameEditInput");
    const err = $("taskoraNameEditError");
    if (!modal || !input) return;

    // Reset to first-loaded avatar roster window when opening Edit Profile
    avatarShuffleBatch = 0;
    gamerAvatarRoster = BASE_GAMER_AVATARS.slice(0, 8);
    if (
      playerProfile?.avatarId &&
      playerProfile?.avatarUrl &&
      !gamerAvatarRoster.some((g) => g.id === playerProfile.avatarId)
    ) {
      gamerAvatarRoster.unshift({
        id: playerProfile.avatarId,
        label: "Equipped",
        url: playerProfile.avatarUrl,
        grad: "linear-gradient(135deg, #2563eb, #38bdf8)",
      });
    }

    input.value = getMyDisplayName();
    selectedEditAvatarId = playerProfile?.avatarId || "azure_hero";
    selectedEditAvatarUrl = playerProfile?.avatarUrl || getGamerAvatarPreset(selectedEditAvatarId)?.url || "";
    selectedEditPhotoUrl = playerProfile?.photoUrl || "";
    if (err) err.textContent = "";
    renderEditGamerAvatarGrid();
    const grid = $("tkaEditGamerGrid");
    if (grid) grid.scrollTop = 0;
    window.taskoraRefreshEditAvatarPreview();
    modal.classList.remove("hidden");
    modal.classList.add("active");
    syncBodyScrollLock();
    setTimeout(() => input.focus(), 40);
  };

  window.taskoraCloseNameEdit = () => {
    const modal = $("taskoraNameEditModal");
    if (modal) {
      modal.classList.add("hidden");
      modal.classList.remove("active");
    }
    syncBodyScrollLock();
  };

  window.taskoraSavePlayerName = async () => {
    const input = $("taskoraNameEditInput");
    const err = $("taskoraNameEditError");
    const nextName = String(input?.value || "").trim().slice(0, 24);
    if (!nextName) {
      if (err) err.textContent = "Enter a fighter name.";
      return;
    }
    if (!uid || !db) {
      if (err) err.textContent = "Not signed in.";
      return;
    }
    try {
      const playerId = playerProfile?.playerId || "TAS-" + uid.slice(0, 8).toUpperCase();
      const avatarId = selectedEditPhotoUrl ? "" : selectedEditAvatarId || "azure_hero";
      const avatarUrl = selectedEditPhotoUrl
        ? ""
        : selectedEditAvatarUrl || getGamerAvatarPreset(avatarId)?.url || "";
      const photoUrl = selectedEditPhotoUrl || "";

      await update(ref(db, "users/" + uid), {
        playerProfile: {
          uid,
          playerId,
          name: nextName,
          avatarId,
          avatarUrl,
          photoUrl,
          registeredAt: playerProfile?.registeredAt || nowMs(),
          updatedAt: nowMs(),
        },
      });
      playerProfile = {
        ...(playerProfile || {}),
        uid,
        playerId,
        name: nextName,
        avatarId,
        avatarUrl,
        photoUrl,
      };
      const hiddenInput = $("challengePlayerName");
      if (hiddenInput) hiddenInput.value = nextName;
      const s = state();
      if (s && s.profile) {
        s.profile.name = nextName;
        save();
      }
      window.taskoraCloseNameEdit();
      notifyToast("Fighter profile updated", "success");
      render(true);
    } catch (e) {
      if (err) err.textContent = permHint(e);
    }
  };

  /* ==========================================================================
     ACTIVE POMODORO FOCUS TIMER ENGINE (Break Time Excluded from Focus Score)
     ========================================================================== */

  const battleEphemeralTasks = {};
  const breakCommitPending = new Set();

  function cleanupEphemeralBattleTask(code) {
    if (code) delete battleEphemeralTasks[code];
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

    // Purge any legacy battle tasks from appState.tasks so they never appear on the home screen
    if (Array.isArray(appState.tasks) && appState.tasks.some((t) => String(t?.id || "").startsWith("__taskora_battle__"))) {
      appState.tasks = appState.tasks.filter((t) => !String(t?.id || "").startsWith("__taskora_battle__"));
      save();
    }

    let task = battleEphemeralTasks[code];
    const defaults = getPomoDefaults();
    const goalMin = Math.max(1, Number(ch.goalMinutes ?? ch.goal ?? defaults.work));
    if (!task) {
      const effectiveWork = Math.min(defaults.work, goalMin);
      task = {
        id: taskId,
        title: ch.title || "Focus Battle",
        focus: {
          workMin: effectiveWork,
          shortMin: defaults.short,
          longMin: defaults.long,
          longEvery: defaults.every,
          phase: "work",
          sessionCount: 0,
          remainingSec: effectiveWork * 60,
          totalFocusSec: 0,
          completedPomodoros: 0,
        },
      };
      battleEphemeralTasks[code] = task;
    }
    const effectiveWork = getEffectiveWorkMinutes(ch, task);
    if (task.focus.workMin !== effectiveWork) {
      task.focus.workMin = effectiveWork;
      if (task.focus.phase === "work" && task.focus.remainingSec > effectiveWork * 60) {
        task.focus.remainingSec = effectiveWork * 60;
      }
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
        cur.phase = done ? "work" : nextPhase || "short";
        cur.stage = done ? "completed" : "break";
        if (done) cur.finishedAt = stopTs;
        cur.battleScore = scoreObj.totalPoints;
        return cur;
      });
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
      if (f.sessionCount % longEvery === 0) {
        f.phase = "long";
        f.remainingSec = longMin * 60;
      } else {
        f.phase = "short";
        f.remainingSec = shortMin * 60;
      }
    } else {
      f.phase = "work";
      f.remainingSec = workMin * 60;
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
        }
        const expiredAt = timer.phaseEndAt;
        advanceBattlePomodoroPhase(task, timer, ch, expiredAt);
        if (!wasWork && f.phase === "work") {
          // Pause automatically when a break ends so AFK break end never adds unstarted focus time
          endedBreakToWork = true;
          timer.running = false;
          timer.phaseEndAt = null;
          timer.endAt = null;
          break;
        }
      }
      if (timer.running && timer.phaseEndAt) {
        f.remainingSec = Math.max(0, Math.ceil((timer.phaseEndAt - now) / 1000));
      }
      if (workExpiredAt && me?.runningSince) {
        // Freeze focus elapsedMs at the exact moment the break started
        commitWorkToBreakInDb(code, ch, workExpiredAt, f.phase);
      } else if (endedBreakToWork && db && uid) {
        update(ref(db, "challenges/" + code + "/members/" + uid), {
          runningSince: null,
          phase: "work",
          stage: "in_progress",
        }).catch(() => {});
        playTacticalSfx("click");
        notifyToast("Break finished! Tap Play to resume focusing.", "info");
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

      playTacticalSfx(nowCompleted ? "task" : "click");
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

    // Break timer runs locally only — never sets runningSince or adds to focus elapsedMs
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
        playTacticalSfx("engage");
      } else {
        if (timer.phaseEndAt) {
          task.focus.remainingSec = Math.max(1, Math.ceil((timer.phaseEndAt - now) / 1000));
        }
        timer.running = false;
        timer.phaseEndAt = null;
        timer.endAt = null;
        playTacticalSfx("pause");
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
      const remSec = Math.max(1, Number(task.focus.remainingSec || getEffectiveWorkMinutes(ch, task) * 60));
      timer.running = true;
      timer.phaseEndAt = now + remSec * 1000;
      timer.endAt = timer.phaseEndAt;
      save();
      playTacticalSfx("engage");
      await runSafeTransaction(ref(db, "challenges/" + activeCode + "/members/" + uid), (cur) => {
        if (!cur || cur.runningSince || cur.finishedAt) return;
        cur.runningSince = now;
        cur.phase = "work";
        cur.stage = "in_progress";
        return cur;
      });
    } else {
      const added = Math.max(0, now - Number(me.runningSince));
      const newElapsed = Math.min(goalMs, Number(me.elapsedMs || 0) + added);
      const reachedGoal = newElapsed >= goalMs;
      if (task.focus.phase === "work") {
        task.focus.totalFocusSec = (Number(task.focus.totalFocusSec) || 0) + Math.floor(added / 1000);
      }
      if (timer.phaseEndAt) {
        task.focus.remainingSec = Math.max(1, Math.ceil((timer.phaseEndAt - now) / 1000));
      }
      timer.running = false;
      timer.phaseEndAt = null;
      timer.endAt = null;
      save();
      playTacticalSfx(reachedGoal ? "victory" : "pause");
      await runSafeTransaction(ref(db, "challenges/" + activeCode + "/members/" + uid), (cur) => {
        if (!cur || !cur.runningSince) return;
        const delta = Math.max(0, now - Number(cur.runningSince));
        const nextMs = Math.min(goalMs, Number(cur.elapsedMs || 0) + delta);
        const done = nextMs >= goalMs;
        const scoreObj = computeBattleScore(nextMs, Number(cur.completedMiniTasksCount || 0), isMini, done);
        cur.elapsedMs = nextMs;
        cur.runningSince = null;
        cur.phase = "work";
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
    const wasWorkPhase = (task.focus.phase || "work") === "work";

    timer.running = false;
    advanceBattlePomodoroPhase(task, timer, ch, now);
    const nextPhase = task.focus.phase || "work";

    if (me?.runningSince || db) {
      const goalMs = Number(ch.goalMinutes ?? ch.goal ?? 25) * 60000;
      const isMini = getBattleMode(ch) === "minitasks";
      await runSafeTransaction(ref(db, "challenges/" + activeCode + "/members/" + uid), (cur) => {
        if (!cur) return;
        let nextMs = Number(cur.elapsedMs || 0);
        // Only credit elapsed time if we were actually in a Focus ("work") phase
        if (cur.runningSince && wasWorkPhase && (!cur.phase || cur.phase === "work")) {
          const added = Math.max(0, now - Number(cur.runningSince));
          nextMs = Math.min(goalMs, nextMs + added);
        }
        const done = nextMs >= goalMs;
        const scoreObj = computeBattleScore(nextMs, Number(cur.completedMiniTasksCount || 0), isMini, done);
        cur.elapsedMs = nextMs;
        cur.runningSince = null;
        cur.phase = done ? "work" : nextPhase;
        if (done) {
          cur.finishedAt = now;
          cur.stage = "completed";
        } else {
          cur.stage = nextPhase === "work" ? "in_progress" : "break";
        }
        cur.battleScore = scoreObj.totalPoints;
        return cur;
      });
      if (wasWorkPhase) {
        await checkBattleCompletionOrDeadline(activeCode, allChallenges[activeCode]);
      }
    }

    save();
    playTacticalSfx("click");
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
    if (timer.running) {
      timer.phaseEndAt = nowMs() + sec * 1000;
      timer.endAt = timer.phaseEndAt;
    }
    save();
    playTacticalSfx("click");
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

    const oppNameStr = opp?.name || "Rival";
    if ($("battleOppName")) $("battleOppName").textContent = oppNameStr;
    applyDuelAvatarToElement($("battleOppAvatarBox"), oppNameStr, opp);

    if ($("battleOppScorePill")) {
      $("battleOppScorePill").textContent = `${fmtScoreNum(oppScoreObj.totalPoints)} pts`;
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

    // BREAK-ONLY CHAT STATE & MESSAGE FEED SYNC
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
      const myAvatarId = playerProfile?.avatarId || "";
      const myAvatarUrl = playerProfile?.avatarUrl || "";
      const myPhotoUrl = playerProfile?.photoUrl || "";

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
        creatorAvatarId: myAvatarId,
        creatorAvatarUrl: myAvatarUrl,
        creatorPhotoUrl: myPhotoUrl,
        createdAt: now,
        members: {
          [uid]: {
            uid,
            name: me,
            avatarId: myAvatarId,
            avatarUrl: myAvatarUrl,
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
        creatorAvatarId: myAvatarId,
        creatorAvatarUrl: myAvatarUrl,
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

      const myAvatarId = playerProfile?.avatarId || "";
      const myAvatarUrl = playerProfile?.avatarUrl || "";
      const myPhotoUrl = playerProfile?.photoUrl || "";

      const res = await runSafeTransaction(ref(db, "challenges/" + code), (ch) => {
        if (!ch || ch.status !== "open") return;
        ch.members = ch.members || {};
        if (ch.members[uid]) return ch;
        if (Object.keys(ch.members).length >= 2) return;
        ch.members[uid] = {
          uid,
          name: me,
          avatarId: myAvatarId,
          avatarUrl: myAvatarUrl,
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
            avatarId: m.avatarId || "",
            avatarUrl: m.avatarUrl || "",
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
    const stake = Number(ch.stake || 0);
    const amount = stake * 2;
    const claimed = !!ch.members?.[uid]?.payoutApplied;

    if ($("battleResultBanner")) {
      $("battleResultBanner").innerHTML = victoryTrophyRibbonSVG(
        isWin ? "You Won!" : isDraw ? "Draw!" : "You Lost",
        isWin || isDraw
      );
    }
    if ($("battleResultText")) {
      $("battleResultText").textContent = isDraw
        ? `Equal battle score! Your ${stake} PTS stake was refunded.`
        : isWin
        ? ch.forfeitedBy && ch.forfeitedBy !== uid
          ? `Opponent forfeited! You won +${amount} PTS.`
          : `Victory! Claim your +${amount} PTS prize pool.`
        : ch.forfeitedBy === uid
        ? `You forfeited and lost ${stake} PTS.`
        : `Outscored by ${ch.winnerName || "your opponent"}.`;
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
      // Return cleanly to the Focus Battles lobby after claiming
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
      const playerId = "TAS-" + uid.slice(0, 8).toUpperCase();
      const avatarId = selectedRegAvatarId || "azure_hero";
      const avatarUrl = selectedRegAvatarUrl || getGamerAvatarPreset(avatarId)?.url || "";
      const profile = {
        uid,
        playerId,
        name,
        avatarId,
        avatarUrl,
        photoUrl: "",
        registeredAt: nowMs(),
      };
      await update(ref(db, "users/" + uid), { playerProfile: profile });
      playerProfile = profile;
      const s = state();
      if (s && s.profile) {
        s.profile.name = name;
        save();
      }
      playTacticalSfx("victory");
      notifyToast(`Welcome to Focus Battles, ${name}!`, "success");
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
    currentView = initialView || "lobby";
    activeCode = "";
    openCustomDropdown = null;
    ensureArenaOverlays();
    render(true);
    syncBodyScrollLock();
  };

  window.openChallenges = function () {
    isChallengeOpen = true;
    currentView = "lobby";
    activeCode = "";
    openCustomDropdown = null;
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
        // Purge any leftover ephemeral battle tasks on boot so home screen stays clean
        cleanupEphemeralBattleTask(null);
        const snap = await get(ref(db, "users/" + uid + "/playerProfile"));
        if (snap.exists() && snap.val()?.name) {
          playerProfile = snap.val();
          if ($("challengePlayerName")) $("challengePlayerName").value = playerProfile.name;
        } else {
          const host = getHostProfileInfo();
          if (host.name && host.name !== "Player") {
            const autoProfile = {
              uid,
              playerId: "TAS-" + uid.slice(0, 8).toUpperCase(),
              name: host.name,
              avatarId: host.photoUrl ? "" : "azure_hero",
              avatarUrl: host.photoUrl ? "" : BASE_GAMER_AVATARS[0].url,
              photoUrl: host.photoUrl || "",
              registeredAt: nowMs(),
            };
            await update(ref(db, "users/" + uid), { playerProfile: autoProfile }).catch(() => {});
            playerProfile = autoProfile;
            if ($("challengePlayerName")) $("challengePlayerName").value = host.name;
          } else {
            playerProfile = null;
          }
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
          // Keep active battle countdown clocks ticking smoothly on the Home Duel Card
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