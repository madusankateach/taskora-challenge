/**
 * Taskora Focus Battle 2.0 — Unified Tactical Arena Module (challenge.js)
 * --------------------------------------------------------------------------
 * Complete, self-contained module featuring:
 * - Immediate Host Challenge Screen Detection & Auto-Mount (watches class, style,
 *   and hidden attribute mutations so the Arena opens reliably every time)
 * - Resilient Multi-Version Firebase SDK Detector, Compat Bridge & Automatic
 *   Anonymous Auth Fallback (prevents null-UID lobby lockups)
 * - Full-Bleed Edge-to-Edge Mobile Fit for Arena & Focus Battle Screens
 * - Top-Layer Notification Drawer integration (z-index above Arena & Battle HUD)
 * - Atomic Firebase Realtime Database matchmaking with stake-deduction guards
 * - Self-Contained Real-Time Pomodoro Battle Engine (multi-cycle goal tracking,
 *   Countdown, Pause/Resume, Break/Skip, Restart, Live Progress & Telemetry)
 * - Touch-Unlocked Web Audio Tactical SFX + Native Device Haptic Vibration Engine
 * - Mobile-Safe Profile Photo Upload (auto-cropped/compressed) + DiceBear 9.x
 *   Avataaars Preset & On-Demand Generator
 */

(function () {
  // Firebase references populated asynchronously by initFirebaseBridge()
  let app = null;
  let auth = null;
  let db = null;
  let ref = null;
  let get = null;
  let set = null;
  let update = null;
  let onValue = null;
  let runTransaction = null;
  let remove = null;
  let signInAnonymouslyFn = null;
  let fbReady = false;

  // Scoring Constants: Points per focus minute & per completed mini-task
  const POINTS_PER_FOCUS_MIN = 2;
  const POINTS_PER_MINI_TASK = 10;
  const FIRST_FINISH_BONUS_PTS = 15;

  // Curated Free Gamer Avatars from DiceBear 9.x Avataaars
  const BASE_GAMER_AVATARS = [
    {
      id: "avataaars_ace",
      label: "Ace",
      url: "https://api.dicebear.com/9.x/avataaars/svg?seed=TaskoraAce01&backgroundColor=4f46e5,6366f1&backgroundType=gradientLinear",
      grad: "linear-gradient(135deg, #6366f1, #22d3ee)",
    },
    {
      id: "avataaars_nova",
      label: "Nova",
      url: "https://api.dicebear.com/9.x/avataaars/svg?seed=TaskoraNova02&backgroundColor=db2777,ec4899&backgroundType=gradientLinear",
      grad: "linear-gradient(135deg, #ec4899, #8b5cf6)",
    },
    {
      id: "avataaars_kai",
      label: "Kai",
      url: "https://api.dicebear.com/9.x/avataaars/svg?seed=TaskoraKai03&backgroundColor=0891b2,06b6d4&backgroundType=gradientLinear",
      grad: "linear-gradient(135deg, #06b6d4, #10b981)",
    },
    {
      id: "avataaars_luna",
      label: "Luna",
      url: "https://api.dicebear.com/9.x/avataaars/svg?seed=TaskoraLuna04&backgroundColor=7c3aed,8b5cf6&backgroundType=gradientLinear",
      grad: "linear-gradient(135deg, #8b5cf6, #ec4899)",
    },
    {
      id: "avataaars_orion",
      label: "Orion",
      url: "https://api.dicebear.com/9.x/avataaars/svg?seed=TaskoraOrion05&backgroundColor=2563eb,3b82f6&backgroundType=gradientLinear",
      grad: "linear-gradient(135deg, #3b82f6, #1d4ed8)",
    },
    {
      id: "avataaars_blaze",
      label: "Blaze",
      url: "https://api.dicebear.com/9.x/avataaars/svg?seed=TaskoraBlaze06&backgroundColor=e11d48,f43f5e&backgroundType=gradientLinear",
      grad: "linear-gradient(135deg, #f43f5e, #f59e0b)",
    },
    {
      id: "avataaars_zephyr",
      label: "Zephyr",
      url: "https://api.dicebear.com/9.x/avataaars/svg?seed=TaskoraZephyr07&backgroundColor=059669,10b981&backgroundType=gradientLinear",
      grad: "linear-gradient(135deg, #10b981, #059669)",
    },
    {
      id: "avataaars_titan",
      label: "Titan",
      url: "https://api.dicebear.com/9.x/avataaars/svg?seed=TaskoraTitan08&backgroundColor=d97706,f59e0b&backgroundType=gradientLinear",
      grad: "linear-gradient(135deg, #eab308, #f59e0b)",
    },
  ];

  // Active avatar roster (starts with curated 8 DiceBear Avataaars and loads more on demand)
  let gamerAvatarRoster = [...BASE_GAMER_AVATARS];
  let avatarShuffleBatch = 0;

  // Core Firebase & Arena state
  let uid = null;
  let isBootstrapping = true;
  let bootStatusText = "Connecting to Arena…";
  let bootFailedError = "";
  let serverTimeOffsetMs = 0;
  let allChallenges = {};
  let publicChallenges = {};
  let myPrivateSelections = {};
  let activeCode = "";
  let ticker = null;
  let resultShownCode = "";
  let playerProfile = null;
  let prevChallengeStates = {};
  window.taskoraFullHistory = false;

  // Self-contained per-battle Pomodoro state so countdown, pause/resume & rings always run reliably
  const battlePomodoroState = {};

  // Arena navigation & UI state
  let isChallengeOpen = false;
  let exitCooldownUntil = 0;
  let currentView = "lobby"; // 'lobby' | 'create' | 'find' | 'join' | 'match'
  let findLayout = "grid"; // 'grid' | 'list'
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
  let selectedRegAvatarId = "avataaars_ace";
  let selectedRegAvatarUrl = BASE_GAMER_AVATARS[0].url;
  let battleSoundEnabled = localStorage.getItem("taskora_battle_sfx") !== "off";
  let lastLeadState = null;

  // Battle Mode & Task Selection Form State
  const createForm = {
    mode: "timer", // 'timer' | 'minitasks'
    title: "Focus Battle",
    goalValue: 30,
    goalUnit: "min", // 'min' | 'hr'
    stake: 100,
    deadlineValue: 6,
    deadlineUnit: "hr", // 'min' | 'hr'
    projectId: "",
    mainTaskId: "",
    selectedMiniTaskIds: [],
  };

  const joinTaskForm = {
    projectId: "",
    mainTaskId: "",
    selectedMiniTaskIds: [],
  };

  let joinInputCode = "";

  const stakePending = new Set();
  const localStakeApplied = new Set();
  const finalizePending = new Set();
  const myCodes = new Set();
  const listeners = {};
  const privateListeners = {};

  try {
    JSON.parse(localStorage.getItem("taskora_challenge_codes") || "[]").forEach((c) => myCodes.add(c));
  } catch (_) {}

  /* ==========================================================================
     TACTICAL GAMING AUDIO & HAPTIC VIBRATION ENGINE (TOUCH-UNLOCKED)
     ========================================================================== */

  let sharedAudioCtx = null;

  function getUnlockedAudioContext() {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      if (!sharedAudioCtx || sharedAudioCtx.state === "closed") {
        sharedAudioCtx = new AudioCtx();
      }
      if (sharedAudioCtx.state === "suspended") {
        sharedAudioCtx.resume().catch(() => {});
      }
      return sharedAudioCtx;
    } catch (_) {
      return null;
    }
  }

  function triggerTacticalHaptic(kind = "click") {
    if (!battleSoundEnabled) return;
    const patterns = {
      click: [22],
      engage: [40, 35, 65],
      pause: [30, 30, 30],
      task: [35, 35, 75],
      lead: [28, 25, 50],
      victory: [70, 45, 70, 45, 140],
      defeat: [130, 65, 130],
    };
    const pat = patterns[kind] || [25];
    try {
      if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
        navigator.vibrate(pat);
      }
    } catch (_) {}
    try {
      if (window.Android && typeof window.Android.vibrate === "function") {
        window.Android.vibrate(pat[0] || 30);
      } else if (window.Capacitor?.Plugins?.Haptics?.vibrate) {
        window.Capacitor.Plugins.Haptics.vibrate({ duration: pat[0] || 30 });
      }
    } catch (_) {}
  }

  async function playTacticalSfx(kind = "click") {
    if (!battleSoundEnabled) return;
    triggerTacticalHaptic(kind);
    try {
      const ctx = getUnlockedAudioContext();
      if (!ctx) return;
      if (ctx.state === "suspended") {
        await ctx.resume();
      }
      const now = ctx.currentTime + 0.01;

      const tone = (freq, type, startOffset, duration, vol = 0.2, endFreq = null) => {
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
        osc.stop(now + startOffset + duration + 0.03);
      };

      if (kind === "engage") {
        tone(440, "triangle", 0, 0.14, 0.2, 660);
        tone(660, "sine", 0.09, 0.22, 0.22, 880);
      } else if (kind === "pause") {
        tone(520, "triangle", 0, 0.15, 0.18, 310);
      } else if (kind === "task") {
        tone(587.33, "sine", 0, 0.12, 0.2);
        tone(880, "triangle", 0.07, 0.19, 0.22);
      } else if (kind === "victory") {
        tone(523.25, "triangle", 0, 0.14, 0.2);
        tone(659.25, "triangle", 0.11, 0.14, 0.2);
        tone(783.99, "triangle", 0.22, 0.16, 0.22);
        tone(1046.5, "sine", 0.34, 0.4, 0.24);
      } else if (kind === "defeat") {
        tone(392, "sawtooth", 0, 0.18, 0.14, 311.13);
        tone(293.66, "sawtooth", 0.16, 0.28, 0.14, 220);
      } else if (kind === "lead") {
        tone(740, "sine", 0, 0.11, 0.18, 987.77);
      } else {
        tone(640, "sine", 0, 0.08, 0.14);
      }
    } catch (_) {}
  }

  ["pointerdown", "touchstart", "click"].forEach((evtName) => {
    document.addEventListener(
      evtName,
      (ev) => {
        if (!battleSoundEnabled) return;
        getUnlockedAudioContext();
        if (
          ev.target?.closest?.(
            "#battleTimerScreen button, #tkaFullArena button, #taskoraNameEditModal button, #taskoraNameEditModal label"
          )
        ) {
          triggerTacticalHaptic("click");
        }
      },
      { passive: true, capture: true }
    );
  });

  window.taskoraToggleBattleSound = () => {
    battleSoundEnabled = !battleSoundEnabled;
    localStorage.setItem("taskora_battle_sfx", battleSoundEnabled ? "on" : "off");
    if (battleSoundEnabled) playTacticalSfx("engage");
    updateBattleTimerUI();
    notifyToast(battleSoundEnabled ? "Sound & Haptics Enabled" : "Sound & Haptics Muted", "info");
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
    return esc(
      String(v ?? "")
        .replace(/\\/g, "\\\\")
        .replace(/'/g, "\\'")
        .replace(/\r/g, "\\r")
        .replace(/\n/g, "\\n")
    );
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
    if (member.runningSince && !member.finishedAt) {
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
    if (m < 60) return m + "m";
    const hrs = Math.floor(m / 60);
    const rem = m % 60;
    if (rem === 0) return hrs + "h";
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
    if (!fbReady || !uid) return;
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

  function syncTaskSelectionForm(formObj, autoSelectAll = false) {
    const projects = getAvailableDueProjectsAndTasks();
    if (projects.length === 0) {
      formObj.projectId = "";
      formObj.mainTaskId = "";
      formObj.selectedMiniTaskIds = [];
      return { projects: [], proj: null, mainTask: null, availableMiniTasks: [] };
    }

    let changedTask = false;
    if (!projects.some((p) => p.id === formObj.projectId)) {
      formObj.projectId = projects[0].id;
      changedTask = true;
    }
    const proj = projects.find((p) => p.id === formObj.projectId) || projects[0];

    if (!proj.tasks.some((t) => t.id === formObj.mainTaskId)) {
      const withMinis = proj.tasks.find((t) => t.miniTasks.length > 0);
      formObj.mainTaskId = (withMinis || proj.tasks[0]).id;
      changedTask = true;
    }
    const mainTask = proj.tasks.find((t) => t.id === formObj.mainTaskId) || proj.tasks[0];
    const availableMiniTasks = mainTask.miniTasks || [];
    const validIds = new Set(availableMiniTasks.map((m) => m.id));
    formObj.selectedMiniTaskIds = (formObj.selectedMiniTaskIds || []).filter((id) => validIds.has(id));

    if ((autoSelectAll || changedTask) && formObj.selectedMiniTaskIds.length === 0 && availableMiniTasks.length > 0) {
      formObj.selectedMiniTaskIds = availableMiniTasks.map((m) => m.id);
    }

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
    const { proj, mainTask, availableMiniTasks } = syncTaskSelectionForm(formObj, false);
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
    if (availableMiniTasks.length > 0 && chosen.length === 0) {
      throw Error("Select at least 1 mini-task for your battle loadout.");
    }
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
    const { projects, proj, mainTask, availableMiniTasks } = syncTaskSelectionForm(formObj, false);
    const selectedSet = new Set(formObj.selectedMiniTaskIds || []);

    if (projects.length === 0 || !proj || !mainTask) {
      return `
        <div class="tka-subcard" style="padding:14px;margin-bottom:14px;border-color:rgba(245,158,11,0.35);">
          <div style="font-size:13px;font-weight:700;color:#fbbf24;">No Active Tasks Found</div>
          <p style="font-size:11.5px;color:#94a3b8;margin:4px 0 10px;">Add a task with mini-tasks in Taskora first.</p>
          <button type="button" class="tka-btn tka-btn-ghost" style="width:100%;min-height:38px;" onclick="taskoraExitChallengeToMain()">
            <i class="fa-solid fa-plus"></i> Add Tasks in Taskora
          </button>
        </div>
      `;
    }

    return `
      <div class="tka-subcard" style="padding:14px;margin-bottom:14px;">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px;">
          <span style="font-size:11px;font-weight:700;color:#cbd5e1;display:inline-flex;align-items:center;gap:6px;">
            <i class="fa-solid fa-lock" style="color:var(--accent-primary);font-size:10px;"></i> Private Task Loadout
          </span>
          <span class="tka-mono" style="font-size:10px;font-weight:700;color:#fbbf24;">+${POINTS_PER_FOCUS_MIN} PTS/min · +${POINTS_PER_MINI_TASK} PTS/task</span>
        </div>

        <div style="margin-bottom:10px;">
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

        <div style="margin-bottom:12px;">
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
            <span style="font-size:11px;font-weight:600;color:#94a3b8;">Mini-Tasks (${selectedSet.size}/${availableMiniTasks.length})</span>
            ${
              availableMiniTasks.length > 1
                ? `<button type="button" onclick="taskoraSelectAllMiniTasks('${escJsAttr(prefix)}')" style="background:transparent;border:none;color:var(--accent-primary);font-size:11px;font-weight:700;cursor:pointer;padding:0;">
                    ${selectedSet.size === availableMiniTasks.length ? "Clear" : "Select all"}
                  </button>`
                : ""
            }
          </div>

          <div style="display:flex;flex-direction:column;gap:6px;max-height:168px;overflow-y:auto;">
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
                          <span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600;">${esc(
                            mt.title
                          )}</span>
                          <span class="tka-mono" style="font-size:10px;font-weight:700;color:#fbbf24;flex-shrink:0;">+${POINTS_PER_MINI_TASK}</span>
                        </label>
                      `;
                    })
                    .join("")
                : `<div style="font-size:11px;color:#94a3b8;padding:10px;text-align:center;background:rgba(2,6,23,0.5);border:1px dashed rgba(255,255,255,0.12);border-radius:14px;">
                    No incomplete mini-tasks on this task.
                  </div>`
            }
          </div>
        </div>
      </div>
    `;
  }

  /* ==========================================================================
     TASKORA THEME & NOTIFICATION BADGE SYNC + FULL-SCREEN GAMING CSS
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
    try {
      const cs = getComputedStyle(document.documentElement);
      const accent = cs.getPropertyValue("--accent-primary").trim() || "#6366f1";
      const glow = cs.getPropertyValue("--accent-glow").trim() || "rgba(99, 102, 241, 0.36)";
      const base = cs.getPropertyValue("--bg-base").trim() || "#05070d";
      const targets = [$("tkaFullArena"), $("battleTimerScreen"), $("battleResultModal"), $("taskoraNameEditModal")];
      targets.forEach((el) => {
        if (!el) return;
        el.style.setProperty("--tka-accent", accent);
        el.style.setProperty("--tka-glow", glow);
        el.style.setProperty("--tka-base", base);
      });
    } catch (_) {}
    syncNotificationBadge();
  }

  function injectArenaStyles() {
    if ($("tkaArenaStyles")) return;
    const style = document.createElement("style");
    style.id = "tkaArenaStyles";
    style.textContent = `
      :root {
        --tka-accent: var(--accent-primary, #6366f1);
        --tka-glow: var(--accent-glow, rgba(99, 102, 241, 0.36));
        --tka-base: var(--bg-base, #05070d);
        --tka-border: rgba(255, 255, 255, 0.09);
        --tka-border-strong: rgba(255, 255, 255, 0.14);
        --tka-sub-bg: rgba(11, 16, 30, 0.72);
        --tka-input-bg: rgba(4, 7, 16, 0.85);
        --tka-card-grad: linear-gradient(165deg, rgba(16, 23, 42, 0.92) 0%, rgba(8, 11, 22, 0.96) 100%);
      }
      body.tka-no-scroll {
        overflow: hidden !important;
      }
      .tka-legacy-hidden {
        display: none !important;
      }

      /* ENSURE HOST NOTIFICATION MODAL ALWAYS APPEARS ABOVE ARENA & BATTLE SCREENS */
      #notifModal,
      #notificationModal,
      #notificationsModal,
      #notificationsDrawer,
      .notif-modal,
      .notification-modal {
        z-index: 10055 !important;
      }

      /* FULL ARENA OVERLAY (LOBBY / CREATE / FIND / JOIN / MATCH) */
      #tkaFullArena {
        position: fixed !important;
        top: 0 !important;
        left: 0 !important;
        right: 0 !important;
        bottom: 0 !important;
        width: 100% !important;
        height: 100% !important;
        margin: 0 !important;
        z-index: 9980 !important;
        background:
          radial-gradient(65% 42% at 88% -6%, var(--tka-glow) 0%, transparent 70%),
          radial-gradient(48% 36% at -8% 28%, rgba(34, 211, 238, 0.08) 0%, transparent 70%),
          var(--tka-base) !important;
        color: #f1f5f9;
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

      /* ARENA LOBBY TOPBAR */
      .tka-topbar {
        position: sticky !important;
        top: 0 !important;
        left: 0 !important;
        right: 0 !important;
        z-index: 40 !important;
        width: 100% !important;
        background: rgba(5, 7, 13, 0.86) !important;
        backdrop-filter: blur(24px) saturate(160%);
        -webkit-backdrop-filter: blur(24px) saturate(160%);
        border-bottom: 1px solid rgba(255, 255, 255, 0.08);
        padding-top: env(safe-area-inset-top, 0px);
        flex-shrink: 0;
      }
      .tka-topbar-inner {
        width: 100% !important;
        max-width: 100% !important;
        margin: 0 !important;
        padding: 0 16px !important;
        height: 4rem !important;
        display: flex !important;
        flex-direction: row !important;
        align-items: center !important;
        justify-content: space-between !important;
        gap: 12px !important;
      }
      .tka-topbar-left {
        display: flex !important;
        flex-direction: row !important;
        align-items: center !important;
        gap: 11px !important;
        min-width: 0 !important;
        flex: 1 1 auto !important;
      }
      .tka-topbar-titles {
        display: flex !important;
        flex-direction: column !important;
        justify-content: center !important;
        min-width: 0 !important;
        flex: 1 1 auto !important;
        text-align: left !important;
      }
      .tka-topbar-right {
        display: flex !important;
        flex-direction: row !important;
        align-items: center !important;
        gap: 8px !important;
        flex-shrink: 0 !important;
      }
      .tka-icon-btn {
        position: relative;
        width: 38px;
        height: 38px;
        border-radius: 13px;
        background: rgba(255, 255, 255, 0.05);
        border: 1px solid rgba(255, 255, 255, 0.09);
        color: #cbd5e1;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        transition: transform 0.15s ease, background-color 0.18s ease, border-color 0.18s ease, color 0.18s ease;
        flex-shrink: 0;
      }
      .tka-icon-btn:hover {
        background: rgba(255, 255, 255, 0.1);
        border-color: var(--tka-accent);
        color: #ffffff;
      }
      .tka-icon-btn:active {
        transform: scale(0.94);
      }
      .tka-bell-badge {
        position: absolute;
        top: -4px;
        right: -4px;
        min-width: 18px;
        height: 18px;
        padding: 0 4px;
        border-radius: 9999px;
        background: #f43f5e;
        color: #ffffff;
        font-size: 10px;
        font-weight: 700;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        border: 2px solid #05070d;
      }

      /* GAMING RANK BADGE & ESPORTS HUD ACCENTS */
      .tka-rank-pill {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        padding: 2px 8px;
        border-radius: 999px;
        font-size: 10px;
        font-weight: 800;
        letter-spacing: 0.06em;
        text-transform: uppercase;
        background: color-mix(in srgb, var(--tka-accent) 22%, rgba(15, 23, 42, 0.88));
        border: 1px solid color-mix(in srgb, var(--tka-accent) 50%, transparent);
        color: #e0e7ff;
      }
      .tka-vs-crest {
        position: relative;
        width: 36px;
        height: 36px;
        border-radius: 11px;
        background: linear-gradient(135deg, rgba(245, 158, 11, 0.25), rgba(244, 63, 94, 0.25));
        border: 1px solid rgba(251, 191, 36, 0.45);
        box-shadow: 0 0 20px rgba(245, 158, 11, 0.28);
        display: inline-flex;
        align-items: center;
        justify-content: center;
        font-size: 12px;
        font-weight: 900;
        font-style: italic;
        color: #fbbf24;
        flex-shrink: 0;
      }
      .tka-live-dot {
        width: 7px;
        height: 7px;
        border-radius: 50%;
        background: #34d399;
        box-shadow: 0 0 10px #34d399;
        display: inline-block;
        animation: tkaPulseDot 1.6s ease-in-out infinite;
      }
      @keyframes tkaPulseDot {
        0%, 100% { opacity: 1; transform: scale(1); }
        50% { opacity: 0.45; transform: scale(0.8); }
      }

      /* TUG-OF-WAR MOMENTUM BAR */
      .tka-momentum-bar {
        position: relative;
        display: flex;
        height: 7px;
        border-radius: 999px;
        overflow: hidden;
        background: rgba(2, 6, 23, 0.85);
        border: 1px solid rgba(255, 255, 255, 0.1);
        box-shadow: inset 0 1px 3px rgba(0, 0, 0, 0.6);
      }
      .tka-momentum-you {
        height: 100%;
        background: linear-gradient(90deg, var(--tka-accent), #22d3ee);
        box-shadow: 0 0 12px var(--tka-glow);
        transition: width 0.35s cubic-bezier(0.22, 1, 0.36, 1);
      }
      .tka-momentum-opp {
        height: 100%;
        background: linear-gradient(90deg, #f59e0b, #f43f5e);
        transition: width 0.35s cubic-bezier(0.22, 1, 0.36, 1);
      }

      /* TELEMETRY CALLOUT BANNER */
      .tka-telemetry-strip {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 7px 11px;
        border-radius: 12px;
        background: rgba(2, 6, 23, 0.68);
        border: 1px solid rgba(255, 255, 255, 0.08);
        font-size: 10.5px;
        font-weight: 800;
        letter-spacing: 0.05em;
        text-transform: uppercase;
      }

      /* TACTICAL RING AURA WHEN ENGAGED */
      @keyframes tkaOrbitSpin {
        from { transform: rotate(0deg); }
        to { transform: rotate(360deg); }
      }
      @keyframes tkaReactorPulse {
        0%, 100% { box-shadow: 0 0 28px -4px var(--tka-glow), inset 0 0 22px rgba(34, 211, 238, 0.12); }
        50% { box-shadow: 0 0 46px 2px var(--tka-glow), inset 0 0 32px rgba(34, 211, 238, 0.22); }
      }
      .tka-ring-orbit {
        position: absolute;
        inset: -6px;
        border-radius: 50%;
        border: 1.5px dashed rgba(255, 255, 255, 0.14);
        pointer-events: none;
        transition: border-color 0.3s ease;
      }
      .tka-ring-box.engaged .tka-ring-orbit {
        border-color: color-mix(in srgb, var(--tka-accent) 60%, #22d3ee);
        animation: tkaOrbitSpin 22s linear infinite;
      }
      .tka-ring-box.engaged .tka-ring-core {
        border-radius: 50%;
        animation: tkaReactorPulse 2.4s ease-in-out infinite;
      }

      .tka-arena-body {
        width: 100%;
        max-width: 38rem;
        margin: 0 auto;
        padding: 14px 14px calc(28px + env(safe-area-inset-bottom, 0px));
        flex: 1;
        display: flex;
        flex-direction: column;
      }

      .tka-root {
        font-family: 'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, sans-serif;
        color: #f1f5f9;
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

      /* CARDS */
      .tka-card {
        background: var(--tka-card-grad);
        border: 1px solid var(--tka-border-strong);
        border-radius: 24px;
        padding: 16px;
        box-shadow: 0 24px 48px -24px rgba(0, 0, 0, 0.85), inset 0 1px 0 rgba(255, 255, 255, 0.07);
        color: #f1f5f9;
        animation: tkaCardIn 0.24s cubic-bezier(0.16, 1, 0.3, 1) both;
      }
      .tka-subcard {
        background: var(--tka-sub-bg);
        border: 1px solid var(--tka-border);
        border-radius: 18px;
      }
      @keyframes tkaCardIn {
        from { opacity: 0; transform: translateY(8px) scale(0.99); }
        to { opacity: 1; transform: none; }
      }

      /* CUSTOM DROPDOWNS */
      .tka-dd { position: relative; width: 100%; }
      .tka-dd-trigger {
        width: 100%;
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 11px 13px;
        border-radius: 16px;
        background: var(--tka-input-bg);
        border: 1px solid var(--tka-border);
        color: #f1f5f9;
        font-size: 13px;
        font-weight: 600;
        text-align: left;
        cursor: pointer;
        transition: border-color 0.16s ease, box-shadow 0.16s ease;
      }
      .tka-dd-trigger:hover,
      .tka-dd-trigger.open {
        border-color: var(--tka-accent);
        box-shadow: 0 0 0 3px var(--tka-glow);
      }
      .tka-dd-icon { color: var(--tka-accent); font-size: 12px; flex-shrink: 0; }
      .tka-dd-val { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .tka-dd-pill {
        font-size: 10px;
        font-weight: 700;
        color: #cbd5e1;
        background: rgba(255, 255, 255, 0.07);
        padding: 2px 8px;
        border-radius: 999px;
        flex-shrink: 0;
      }
      .tka-dd-chev { color: #64748b; font-size: 11px; transition: transform 0.18s ease; flex-shrink: 0; }
      .tka-dd-trigger.open .tka-dd-chev { transform: rotate(180deg); }
      .tka-dd-menu {
        position: absolute;
        left: 0;
        right: 0;
        top: calc(100% + 6px);
        z-index: 60;
        max-height: 220px;
        overflow-y: auto;
        padding: 6px;
        border-radius: 18px;
        background: #0d1220;
        border: 1px solid var(--tka-border-strong);
        box-shadow: 0 20px 40px rgba(0, 0, 0, 0.7);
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
        padding: 9px 11px;
        border-radius: 12px;
        border: 1px solid transparent;
        background: transparent;
        color: #f1f5f9;
        text-align: left;
        cursor: pointer;
      }
      .tka-dd-item:hover { background: rgba(255, 255, 255, 0.06); }
      .tka-dd-item.selected {
        background: color-mix(in srgb, var(--tka-accent) 18%, transparent);
        border-color: color-mix(in srgb, var(--tka-accent) 45%, transparent);
      }
      .tka-dd-item-title { font-size: 12.5px; font-weight: 700; color: #f1f5f9; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .tka-dd-item-sub { font-size: 10.5px; color: #94a3b8; margin-top: 2px; }
      .tka-dd-radio {
        width: 20px;
        height: 20px;
        border-radius: 50%;
        border: 1.5px solid rgba(255, 255, 255, 0.2);
        display: inline-flex;
        align-items: center;
        justify-content: center;
        font-size: 10px;
        color: #ffffff;
        flex-shrink: 0;
      }
      .tka-dd-item.selected .tka-dd-radio {
        background: var(--tka-accent);
        border-color: var(--tka-accent);
      }

      .tka-mini-opt {
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 10px 12px;
        border-radius: 14px;
        background: var(--tka-input-bg);
        border: 1px solid var(--tka-border);
        cursor: pointer;
        font-size: 12px;
        color: #e2e8f0;
        transition: all 0.15s ease;
      }
      .tka-mini-opt.checked {
        background: color-mix(in srgb, var(--tka-accent) 15%, rgba(2, 6, 23, 0.7));
        border-color: color-mix(in srgb, var(--tka-accent) 48%, transparent);
      }

      /* LOADING */
      .tka-boot-wrap { padding: 36px 20px; text-align: center; }
      .tka-boot-orb {
        position: relative;
        width: 68px;
        height: 68px;
        margin: 0 auto 16px;
        display: flex;
        align-items: center;
        justify-content: center;
      }
      .tka-boot-ring-outer {
        position: absolute;
        inset: 0;
        border-radius: 50%;
        border: 2.5px solid rgba(255, 255, 255, 0.08);
        border-top-color: var(--tka-accent);
        border-right-color: #22d3ee;
        animation: tkaSpin 1s linear infinite;
      }
      @keyframes tkaSpin {
        from { transform: rotate(0deg); }
        to { transform: rotate(360deg); }
      }

      /* TYPOGRAPHY */
      .tka-section-label {
        font-size: 11px;
        font-weight: 700;
        letter-spacing: 0.08em;
        text-transform: uppercase;
        color: #94a3b8;
      }
      .tka-title {
        font-size: 20px;
        font-weight: 800;
        letter-spacing: -0.02em;
        color: #ffffff;
        margin: 0;
        line-height: 1.2;
      }
      .tka-label {
        display: block;
        font-size: 11px;
        font-weight: 700;
        letter-spacing: 0.06em;
        text-transform: uppercase;
        color: #94a3b8;
        margin-bottom: 7px;
      }

      /* MODE SELECTOR CARDS */
      .tka-mode-grid {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 10px;
        margin-bottom: 16px;
      }
      .tka-mode-card {
        text-align: left;
        padding: 13px;
        border-radius: 20px;
        background: var(--tka-sub-bg);
        border: 1px solid var(--tka-border);
        color: #f1f5f9;
        cursor: pointer;
        transition: all 0.16s ease;
      }
      .tka-mode-card:hover { border-color: rgba(255, 255, 255, 0.18); }
      .tka-mode-card.active {
        background:
          radial-gradient(120% 120% at 100% 0%, var(--tka-glow) 0%, transparent 70%),
          rgba(255, 255, 255, 0.06);
        border-color: var(--tka-accent);
        box-shadow: 0 12px 26px -14px var(--tka-glow);
      }

      .tka-status-bar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        padding: 10px 14px;
        margin-bottom: 12px;
        border-radius: 16px;
        background: color-mix(in srgb, var(--tka-accent) 16%, rgba(13, 18, 32, 0.92));
        border: 1px solid color-mix(in srgb, var(--tka-accent) 40%, transparent);
        color: #e2e8f0;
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

      /* BUTTONS */
      .tka-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 8px;
        min-height: 44px;
        padding: 11px 16px;
        border-radius: 16px;
        border: none;
        font-size: 12.5px;
        font-weight: 700;
        cursor: pointer;
        transition: transform 0.15s ease, filter 0.18s ease, opacity 0.18s ease;
        touch-action: manipulation;
      }
      .tka-btn:disabled {
        opacity: 0.45;
        cursor: not-allowed;
        transform: none !important;
      }
      .tka-btn:hover:not(:disabled) { filter: brightness(1.07); }
      .tka-btn:active:not(:disabled) { transform: scale(0.97); }

      .tka-btn-primary {
        background-image: linear-gradient(135deg, var(--tka-accent), color-mix(in srgb, var(--tka-accent) 55%, #22d3ee));
        color: #ffffff;
        box-shadow: 0 12px 26px -10px var(--tka-glow), inset 0 1px 0 rgba(255, 255, 255, 0.25);
      }
      .tka-btn-warm {
        background-image: linear-gradient(135deg, #f59e0b, #ef4444);
        color: #ffffff;
        box-shadow: 0 12px 26px -10px rgba(245, 158, 11, 0.55), inset 0 1px 0 rgba(255, 255, 255, 0.25);
      }
      .tka-btn-emerald {
        background-image: linear-gradient(135deg, #10b981, #06b6d4);
        color: #ffffff;
        box-shadow: 0 12px 26px -10px rgba(16, 185, 129, 0.45), inset 0 1px 0 rgba(255, 255, 255, 0.25);
      }
      .tka-btn-coral {
        background-image: linear-gradient(135deg, #f43f5e, #e11d48);
        color: #ffffff;
        box-shadow: 0 12px 24px -10px rgba(244, 63, 94, 0.45);
      }
      .tka-btn-outline-coral {
        background: rgba(244, 63, 94, 0.1);
        border: 1px solid rgba(244, 63, 94, 0.35);
        color: #fda4af;
      }
      .tka-btn-ghost {
        background: rgba(255, 255, 255, 0.05);
        border: 1px solid var(--tka-border);
        color: #e2e8f0;
      }
      .tka-btn-ghost:hover:not(:disabled) {
        background: rgba(255, 255, 255, 0.09);
      }

      /* INPUTS */
      .tka-input {
        width: 100%;
        padding: 11px 14px;
        border-radius: 16px;
        background: var(--tka-input-bg);
        border: 1px solid var(--tka-border);
        color: #ffffff;
        font-size: 13.5px;
        font-weight: 600;
        outline: none;
        transition: border-color 0.16s ease, box-shadow 0.16s ease;
      }
      .tka-input:focus {
        border-color: var(--tka-accent);
        box-shadow: 0 0 0 3px var(--tka-glow);
      }
      .tka-input::placeholder { color: #64748b; }

      .tka-grid-2 {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 10px;
      }
      @media (max-width: 520px) {
        .tka-grid-2 { grid-template-columns: 1fr; }
      }

      .tka-stake-grid {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 8px;
      }
      .tka-stake-pill {
        padding: 8px;
        border-radius: 12px;
        background: rgba(255, 255, 255, 0.04);
        border: 1px solid var(--tka-border);
        color: #cbd5e1;
        font-size: 12px;
        font-weight: 700;
        cursor: pointer;
        transition: all 0.15s ease;
        white-space: nowrap;
      }
      .tka-stake-pill.active {
        background: color-mix(in srgb, var(--tka-accent) 22%, transparent);
        border-color: var(--tka-accent);
        color: #ffffff;
      }

      .tka-field-row {
        display: flex;
        align-items: stretch;
        gap: 8px;
      }
      .tka-unit-toggle {
        display: inline-flex;
        padding: 3px;
        border-radius: 14px;
        background: var(--tka-input-bg);
        border: 1px solid var(--tka-border);
        flex-shrink: 0;
      }
      .tka-unit-btn {
        border: none;
        border-radius: 11px;
        padding: 0 11px;
        min-height: 36px;
        background: transparent;
        color: #94a3b8;
        font-size: 11px;
        font-weight: 700;
        cursor: pointer;
      }
      .tka-unit-btn.active {
        background: var(--tka-accent);
        color: #ffffff;
      }

      /* AVATARS & GAMER AVATAR GRID */
      .tka-avatar {
        width: 42px;
        height: 42px;
        border-radius: 15px;
        background: linear-gradient(135deg, var(--tka-accent), color-mix(in srgb, var(--tka-accent) 50%, #22d3ee));
        box-shadow: 0 8px 20px -6px var(--tka-accent), inset 0 1px 0 rgba(255, 255, 255, 0.3);
        display: inline-flex;
        align-items: center;
        justify-content: center;
        font-size: 14px;
        font-weight: 800;
        color: #ffffff;
        flex-shrink: 0;
        user-select: none;
        overflow: hidden;
        position: relative;
      }
      .tka-avatar img {
        width: 100%;
        height: 100%;
        object-fit: cover;
        display: block;
      }
      .tka-avatar.rival {
        background: linear-gradient(135deg, #f59e0b, #ef4444);
        box-shadow: 0 8px 20px -6px rgba(239, 68, 68, 0.45), inset 0 1px 0 rgba(255, 255, 255, 0.25);
      }
      .tka-avatar.amber {
        background: linear-gradient(135deg, #f59e0b, #d97706);
        box-shadow: 0 8px 20px -6px rgba(245, 158, 11, 0.4);
      }
      .tka-avatar.sm { width: 38px; height: 38px; border-radius: 13px; font-size: 12px; }
      .tka-avatar.lg { width: 52px; height: 52px; border-radius: 18px; font-size: 16px; }

      .tka-gamer-grid {
        display: grid;
        grid-template-columns: repeat(4, minmax(0, 1fr));
        gap: 8px;
      }
      .tka-gamer-opt {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 5px;
        padding: 7px 4px;
        border-radius: 14px;
        background: rgba(255, 255, 255, 0.04);
        border: 1.5px solid var(--tka-border);
        color: #cbd5e1;
        cursor: pointer;
        transition: all 0.15s ease;
      }
      .tka-gamer-opt:hover {
        border-color: rgba(255, 255, 255, 0.22);
        transform: translateY(-1px);
      }
      .tka-gamer-opt.selected {
        border-color: var(--tka-accent);
        background: color-mix(in srgb, var(--tka-accent) 20%, rgba(2, 6, 23, 0.78));
        color: #ffffff;
        box-shadow: 0 6px 18px -6px var(--tka-glow);
      }
      .tka-gamer-badge {
        width: 40px;
        height: 40px;
        border-radius: 12px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        overflow: hidden;
        box-shadow: 0 4px 12px rgba(0, 0, 0, 0.35), inset 0 1px 0 rgba(255, 255, 255, 0.28);
      }
      .tka-gamer-badge img {
        width: 100%;
        height: 100%;
        object-fit: cover;
        display: block;
      }

      .tka-outcome-badge {
        width: 28px;
        height: 28px;
        border-radius: 9px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
      }
      .tka-outcome-win { background: rgba(251, 191, 36, 0.14); border: 1px solid rgba(251, 191, 36, 0.28); }
      .tka-outcome-loss { background: rgba(244, 63, 94, 0.14); border: 1px solid rgba(244, 63, 94, 0.28); }
      .tka-outcome-exp { background: rgba(148, 163, 184, 0.12); border: 1px solid rgba(148, 163, 184, 0.22); }

      /* RADAR */
      .tka-radar-wrap {
        position: relative;
        width: 170px;
        height: 170px;
        margin: 16px auto;
        display: flex;
        align-items: center;
        justify-content: center;
      }
      .tka-radar-dish {
        position: relative;
        width: 100%;
        height: 100%;
        border-radius: 50%;
        border: 1px solid color-mix(in srgb, var(--tka-accent) 45%, transparent);
        background: radial-gradient(circle, color-mix(in srgb, var(--tka-accent) 22%, #090d17) 0%, #070b14 75%);
        box-shadow: inset 0 0 28px var(--tka-glow), 0 0 30px var(--tka-glow);
        overflow: hidden;
      }
      .tka-radar-ring {
        position: absolute;
        border-radius: 50%;
        border: 1px solid rgba(255, 255, 255, 0.08);
      }
      .tka-radar-sweep {
        position: absolute;
        inset: 0;
        border-radius: 50%;
        background: conic-gradient(from 0deg, var(--tka-accent) 0deg, var(--tka-glow) 45deg, transparent 85deg, transparent 360deg);
        opacity: 0.55;
        animation: tkaSweep 3s linear infinite;
      }
      .tka-radar-blip {
        position: absolute;
        width: 8px;
        height: 8px;
        border-radius: 50%;
        animation: tkaBlip 2s ease-in-out infinite;
      }
      @keyframes tkaSweep {
        from { transform: rotate(0deg); }
        to { transform: rotate(360deg); }
      }
      @keyframes tkaBlip {
        0%, 100% { transform: scale(1); opacity: 0.95; }
        50% { transform: scale(1.45); opacity: 0.35; }
      }

      /* PROGRESS BAR */
      .tka-prog-track {
        height: 8px;
        border-radius: 999px;
        background: rgba(2, 6, 23, 0.75);
        border: 1px solid rgba(255, 255, 255, 0.06);
        padding: 1px;
        overflow: hidden;
      }
      .tka-prog-fill {
        height: 100%;
        border-radius: 999px;
        background-image: linear-gradient(135deg, var(--tka-accent), color-mix(in srgb, var(--tka-accent) 55%, #22d3ee));
        box-shadow: 0 0 12px var(--tka-glow);
        transition: width 0.25s linear;
      }

      /* HEADERLESS ACTIVE FOCUS BATTLE SCREEN — FULL VIEWPORT FIT */
      #battleTimerScreen.tka-upgraded {
        position: fixed !important;
        top: 0 !important;
        left: 0 !important;
        right: 0 !important;
        bottom: 0 !important;
        width: 100% !important;
        height: 100% !important;
        margin: 0 !important;
        z-index: 9990 !important;
        background:
          radial-gradient(65% 45% at 88% -8%, var(--tka-glow) 0%, transparent 72%),
          radial-gradient(55% 40% at -10% 35%, rgba(34, 211, 238, 0.09) 0%, transparent 72%),
          radial-gradient(50% 35% at 50% 105%, rgba(244, 63, 94, 0.07) 0%, transparent 70%),
          var(--tka-base) !important;
        color: #f1f5f9;
        font-family: 'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, sans-serif;
        display: none;
        flex-direction: column;
        overflow-y: auto;
        overflow-x: hidden;
        -webkit-overflow-scrolling: touch;
        overscroll-behavior: contain;
      }
      #battleTimerScreen.tka-upgraded.active {
        display: flex !important;
      }
      .tka-timer-shell {
        width: 100%;
        max-width: 34rem;
        margin: 0 auto;
        padding: max(12px, env(safe-area-inset-top, 12px)) 14px calc(18px + env(safe-area-inset-bottom, 0px));
        flex: 1;
        display: flex;
        flex-direction: column;
      }
      .tka-timer-shell > .tka-card {
        width: 100%;
        flex: 1;
        padding: 16px 15px;
        border-radius: 26px;
        display: flex;
        flex-direction: column;
        justify-content: space-between;
        border-color: color-mix(in srgb, var(--tka-accent) 32%, rgba(255, 255, 255, 0.12));
      }

      /* EDGE-TO-EDGE FULL SCREEN ON PHONES & TABLETS (NO OUTER BORDER OR GAP) */
      @media (max-width: 768px) {
        .tka-timer-shell {
          max-width: 100% !important;
          width: 100% !important;
          padding: 0 !important;
          margin: 0 !important;
          min-height: 100% !important;
        }
        .tka-timer-shell > .tka-card {
          border-radius: 0 !important;
          border: none !important;
          box-shadow: none !important;
          background: transparent !important;
          min-height: 100% !important;
          padding: max(12px, env(safe-area-inset-top, 12px)) 14px max(16px, env(safe-area-inset-bottom, 16px)) !important;
        }
        .tka-arena-body {
          max-width: 100% !important;
          width: 100% !important;
          padding: 10px 10px calc(24px + env(safe-area-inset-bottom, 0px)) !important;
        }
        .tka-arena-body .tka-card {
          border-radius: 20px !important;
          padding: 14px !important;
        }
      }

      /* COMPACT FLOATING HUD CONTROL STRIP */
      .tka-hud-strip {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        margin-bottom: 10px;
      }
      .tka-hud-pill {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 5px 10px;
        border-radius: 999px;
        background: rgba(2, 6, 23, 0.72);
        border: 1px solid rgba(255, 255, 255, 0.1);
        font-size: 10.5px;
        font-weight: 800;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: #e2e8f0;
      }

      .tka-ring-box {
        position: relative;
        width: clamp(202px, 53vw, 244px);
        height: clamp(202px, 53vw, 244px);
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

      .tka-opp-pill {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        padding: 2px 8px;
        border-radius: 999px;
        font-size: 9.5px;
        font-weight: 800;
        letter-spacing: 0.04em;
        text-transform: uppercase;
      }
      .tka-opp-pill.waiting {
        background: rgba(251, 191, 36, 0.14);
        border: 1px solid rgba(251, 191, 36, 0.3);
        color: #fbbf24;
      }
      .tka-opp-pill.in_progress {
        background: color-mix(in srgb, var(--tka-accent) 22%, transparent);
        border: 1px solid color-mix(in srgb, var(--tka-accent) 45%, transparent);
        color: #a5f3fc;
      }
      .tka-opp-pill.completed {
        background: rgba(52, 211, 153, 0.16);
        border: 1px solid rgba(52, 211, 153, 0.35);
        color: #6ee7b7;
      }

      /* MODALS — HIGH Z-INDEX SO THEY ALWAYS APPEAR ABOVE ARENA & TIMER */
      .tka-modal-backdrop,
      #battleResultModal.tka-upgraded {
        position: fixed !important;
        inset: 0 !important;
        z-index: 10010 !important;
        background: rgba(2, 4, 10, 0.84) !important;
        backdrop-filter: blur(12px);
        -webkit-backdrop-filter: blur(12px);
        display: none;
        align-items: center;
        justify-content: center;
        padding: max(14px, env(safe-area-inset-top)) 14px calc(28px + env(safe-area-inset-bottom, 0px));
        overflow-y: auto;
        -webkit-overflow-scrolling: touch;
      }
      #taskoraNameEditModal,
      #chPointsModal {
        z-index: 10025 !important;
      }
      #tkaConfirmCancelModal {
        position: fixed !important;
        inset: 0 !important;
        z-index: 10035 !important;
        background: rgba(2, 4, 10, 0.85) !important;
        backdrop-filter: blur(12px);
        display: none !important;
        align-items: center;
        justify-content: center;
        padding: max(14px, env(safe-area-inset-top)) 14px calc(28px + env(safe-area-inset-bottom, 0px));
        overflow-y: auto;
      }
      #tkaErrorPopupModal {
        position: fixed !important;
        inset: 0 !important;
        z-index: 10045 !important;
        background: rgba(2, 4, 10, 0.86) !important;
        backdrop-filter: blur(12px);
        display: none !important;
        align-items: center;
        justify-content: center;
        padding: max(14px, env(safe-area-inset-top)) 14px calc(28px + env(safe-area-inset-bottom, 0px));
        overflow-y: auto;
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
        font-weight: 600;
        text-align: center;
        color: #e2e8f0;
        background: rgba(15, 23, 42, 0.96);
        border: 1px solid rgba(255, 255, 255, 0.14);
        box-shadow: 0 16px 32px -12px rgba(0, 0, 0, 0.78);
        transition: opacity 0.25s ease;
        display: flex;
        align-items: center;
        justify-content: center;
      }
      .tka-toast.ok { border-color: rgba(52, 211, 153, 0.45); color: #a7f3d0; }
      .tka-toast.err { border-color: rgba(244, 63, 94, 0.45); color: #fecdd3; }
    `;
    document.head.appendChild(style);

    try {
      const themeObs = new MutationObserver(() => syncTaskoraThemeTokens());
      themeObs.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "data-theme", "style"] });
      if (document.body) {
        themeObs.observe(document.body, { attributes: true, attributeFilter: ["class", "data-theme", "style"] });
      }
      const bellEl = $("bellBadge");
      if (bellEl) {
        const bellObs = new MutationObserver(() => syncNotificationBadge());
        bellObs.observe(bellEl, { attributes: true, childList: true, characterData: true });
      }
    } catch (_) {}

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
     DICEBEAR AVATAAARS ENGINE & INLINE SVG TROPHIES
     ========================================================================== */

  function generateDynamicGamerBatch(batchIdx) {
    const themes = [
      { bg: "4f46e5,22d3ee", grad: "linear-gradient(135deg, #4f46e5, #22d3ee)", tag: "Cyber" },
      { bg: "7c3aed,ec4899", grad: "linear-gradient(135deg, #7c3aed, #ec4899)", tag: "Valkyrie" },
      { bg: "059669,10b981", grad: "linear-gradient(135deg, #059669, #10b981)", tag: "Viper" },
      { bg: "2563eb,38bdf8", grad: "linear-gradient(135deg, #2563eb, #38bdf8)", tag: "Shadow" },
      { bg: "e11d48,f59e0b", grad: "linear-gradient(135deg, #e11d48, #f59e0b)", tag: "Blaze" },
      { bg: "312e81,0284c7", grad: "linear-gradient(135deg, #312e81, #0284c7)", tag: "Apex" },
      { bg: "065f46,14b8a6", grad: "linear-gradient(135deg, #065f46, #14b8a6)", tag: "Pulse" },
      { bg: "d97706,f59e0b", grad: "linear-gradient(135deg, #d97706, #f59e0b)", tag: "Legend" },
    ];
    return themes.map((t, i) => {
      const seed = `TaskoraAvataaars_${batchIdx}_${i}_${Math.floor(Math.random() * 9000 + 1000)}`;
      const url = `https://api.dicebear.com/9.x/avataaars/svg?seed=${seed}&backgroundColor=${t.bg}&backgroundType=gradientLinear`;
      return {
        id: `avataaars_dyn_${batchIdx}_${i}`,
        label: `${t.tag}-${i + 1}`,
        url,
        grad: t.grad,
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
    notifyToast("Loaded new DiceBear Avataaars!", "success");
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
        grad: "linear-gradient(135deg, var(--tka-accent), #22d3ee)",
      };
    }
    return null;
  }

  function getFighterRank(winsCount = 0) {
    const w = Number(winsCount) || 0;
    if (w >= 25) return { title: "Grandmaster", icon: "fa-crown" };
    if (w >= 12) return { title: "Diamond", icon: "fa-gem" };
    if (w >= 5) return { title: "Vanguard", icon: "fa-shield-halved" };
    if (w >= 1) return { title: "Striker", icon: "fa-bolt" };
    return { title: "Rookie", icon: "fa-crosshairs" };
  }

  function avatarHTML(name, variant = "", size = "", avatarOpt = null) {
    const initials = (String(name || "P").trim().slice(0, 2) || "P").toUpperCase();
    const photoUrl = avatarOpt?.photoUrl || "";
    const gamerPreset = getGamerAvatarPreset(avatarOpt?.avatarId, avatarOpt?.avatarUrl);

    if (photoUrl) {
      return `<div class="tka-avatar ${variant} ${size}"><img src="${esc(photoUrl)}" alt="${esc(name || "Avatar")}" loading="lazy" onerror="this.style.display='none';this.parentNode.textContent='${escJsAttr(initials)}'" /></div>`;
    }
    if (gamerPreset) {
      return `<div class="tka-avatar ${size}" style="background:${gamerPreset.grad};"><img src="${esc(gamerPreset.url)}" alt="${esc(gamerPreset.label)}" loading="lazy" onerror="this.style.display='none';this.parentNode.textContent='${escJsAttr(initials)}'" /></div>`;
    }
    return `<div class="tka-avatar ${variant} ${size}">${esc(initials)}</div>`;
  }

  function renderAvatarInnerContent(name, avatarOpt = null) {
    const initials = (String(name || "P").trim().slice(0, 2) || "P").toUpperCase();
    const photoUrl = avatarOpt?.photoUrl || "";
    const gamerPreset = getGamerAvatarPreset(avatarOpt?.avatarId, avatarOpt?.avatarUrl);
    if (photoUrl) {
      return `<img src="${esc(photoUrl)}" alt="${esc(name || "Avatar")}" onerror="this.remove()" />`;
    }
    if (gamerPreset) {
      return `<img src="${esc(gamerPreset.url)}" alt="${esc(gamerPreset.label)}" onerror="this.remove()" />`;
    }
    return esc(initials);
  }

  function applyAvatarToElement(el, name, avatarOpt = null, fallbackBg = "") {
    if (!el) return;
    const gamerPreset = getGamerAvatarPreset(avatarOpt?.avatarId, avatarOpt?.avatarUrl);
    if (gamerPreset && !avatarOpt?.photoUrl) {
      el.style.background = gamerPreset.grad;
    } else if (fallbackBg) {
      el.style.background = fallbackBg;
    } else {
      el.style.background = "";
    }
    el.innerHTML = renderAvatarInnerContent(name, avatarOpt);
  }

  function trophySVG(size = 80) {
    return `
      <svg viewBox="0 0 120 120" width="${size}" height="${size}" style="display:block;margin:0 auto;filter:drop-shadow(0 0 22px rgba(251,191,36,0.45))" aria-hidden="true">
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

  function crossedSwordsSVG(size = 80) {
    return `
      <svg viewBox="0 0 120 120" width="${size}" height="${size}" style="display:block;margin:0 auto;filter:drop-shadow(0 0 20px rgba(244,63,94,0.4))" aria-hidden="true">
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

  function scaleDrawSVG(size = 80) {
    return `
      <svg viewBox="0 0 120 120" width="${size}" height="${size}" style="display:block;margin:0 auto;filter:drop-shadow(0 0 20px rgba(34,211,238,0.4))" aria-hidden="true">
        <rect x="56" y="22" width="8" height="76" rx="4" fill="#22d3ee" />
        <rect x="24" y="34" width="72" height="7" rx="3.5" fill="#bae6fd" />
        <rect x="36" y="94" width="48" height="8" rx="4" fill="#0284c7" />
        <circle cx="30" cy="58" r="14" fill="rgba(34,211,238,0.22)" stroke="#22d3ee" stroke-width="4" />
        <circle cx="90" cy="58" r="14" fill="rgba(34,211,238,0.22)" stroke="#22d3ee" stroke-width="4" />
      </svg>
    `;
  }

  function hourglassSVG(size = 76) {
    return `
      <svg viewBox="0 0 100 100" width="${size}" height="${size}" style="display:block;margin:0 auto;filter:drop-shadow(0 0 18px rgba(251,191,36,0.35))" aria-hidden="true">
        <rect x="24" y="12" width="52" height="8" rx="4" fill="#fbbf24" />
        <rect x="24" y="80" width="52" height="8" rx="4" fill="#fbbf24" />
        <path d="M30 20 H70 L54 48 L70 80 H30 L46 48 Z" fill="rgba(255,255,255,0.12)" stroke="#94a3b8" stroke-width="3" />
        <path d="M38 76 H62 L50 56 Z" fill="#f59e0b" />
      </svg>
    `;
  }

  function miniTrophySVG(size = 14) {
    return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" style="display:inline-block;vertical-align:middle;flex-shrink:0;" aria-hidden="true"><path fill="#fbbf24" d="M6 3h12v5a6 6 0 0 1-5 5.91V17h3a1 1 0 0 1 1 1v2H7v-2a1 1 0 0 1 1-1h3v-3.09A6 6 0 0 1 6 8V3zm-3 2h2v3a3 3 0 0 1-2-2.83V5zm16 0h2v.17A3 3 0 0 1 19 8V5z"/></svg>`;
  }

  function miniSwordsSVG(size = 14) {
    return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" style="display:inline-block;vertical-align:middle;flex-shrink:0;" aria-hidden="true"><path fill="#fb7185" d="M19.5 3L14 8.5l1.5 1.5L21 4.5V3h-1.5zM4.5 3H3v1.5L13.5 15l-1.8 1.8 1.4 1.4L15 16.3l2.2 2.2 1.4-1.4-2.2-2.2 1.9-1.9-1.4-1.4-1.8 1.8L4.5 3zm4.8 11.7L6.8 17.2l-1.4-1.4 2.5-2.5 1.4 1.4z"/></svg>`;
  }

  function miniClockSVG(size = 14) {
    return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" style="display:inline-block;vertical-align:middle;flex-shrink:0;" aria-hidden="true"><path fill="#fbbf24" d="M6 2h12v2h-1v2.5c0 1.8-1 3.4-2.5 4.3L13.3 12l1.2 1.2c1.5.9 2.5 2.5 2.5 4.3V20h1v2H6v-2h1v-2.5c0-1.8 1-3.4 2.5-4.3L10.7 12l-1.2-1.2C8 9.9 7 8.3 7 6.5V4H6V2zm3 2v2.5c0 1.1.6 2.1 1.6 2.6L12 10l1.4-.9c1-.5 1.6-1.5 1.6-2.6V4H9zm0 16h6v-2.5c0-1.1-.6-2.1-1.6-2.6L12 14l-1.4.9c-1 .5-1.6 1.5-1.6 2.6V20z"/></svg>`;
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
            <div class="tka-topbar-left">
              <button type="button" class="tka-icon-btn" onclick="taskoraHandleHeaderBack()" aria-label="Back">
                <i class="fa-solid fa-arrow-left" style="font-size:13px;"></i>
              </button>
              <div class="tka-topbar-titles">
                <div style="font-size:10.5px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:#94a3b8;line-height:1.1;margin-bottom:3px;" id="tkaHeaderSub">Taskora</div>
                <h1 style="font-size:16.5px;font-weight:800;color:#ffffff;margin:0;line-height:1.15;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;" id="tkaHeaderTitle">Focus Arena</h1>
              </div>
            </div>
            <div class="tka-topbar-right">
              <button type="button" class="tka-icon-btn" onclick="taskoraOpenNotifications()" aria-label="Notifications">
                <i class="fa-regular fa-bell" style="font-size:13px;"></i>
                <span id="tkaBellBadge" class="tka-bell-badge tka-hidden">0</span>
              </button>
            </div>
          </div>
        </header>
        <main id="tkaFullArenaBody" class="tka-arena-body"></main>
      `;
      document.body.appendChild(full);
    }

    let timerScreen = $("battleTimerScreen");
    if (!timerScreen) {
      timerScreen = document.createElement("div");
      timerScreen.id = "battleTimerScreen";
    }
    if (timerScreen.parentElement !== document.body) {
      document.body.appendChild(timerScreen);
    }
    if (!timerScreen.classList.contains("tka-upgraded")) {
      timerScreen.classList.add("tka-upgraded");
      timerScreen.innerHTML = `
        <div class="tka-timer-shell">
          <div class="tka-card">
            <div>
              <!-- Compact Floating Battle Controls Strip -->
              <div class="tka-hud-strip">
                <button type="button" class="tka-icon-btn" style="width:34px;height:34px;border-radius:11px;" onclick="taskoraCloseBattleTimer()" aria-label="Back to Lobby" title="Back to Lobby">
                  <i class="fa-solid fa-chevron-left" style="font-size:12px;"></i>
                </button>

                <div class="tka-hud-pill" style="max-width:58%;overflow:hidden;">
                  <span class="tka-live-dot"></span>
                  <span id="battleTimerTitle" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:#ffffff;">Focus Battle</span>
                </div>

                <div style="display:flex;align-items:center;gap:6px;">
                  <button id="battleSfxToggleBtn" type="button" class="tka-icon-btn" style="width:34px;height:34px;border-radius:11px;" onclick="taskoraToggleBattleSound()" aria-label="Toggle Battle Sound" title="Battle Sound & Haptics">
                    <i class="fa-solid fa-volume-high" style="font-size:12px;"></i>
                  </button>
                  <button type="button" class="tka-icon-btn" style="width:34px;height:34px;border-radius:11px;" onclick="taskoraOpenNotifications()" aria-label="Notifications">
                    <i class="fa-regular fa-bell" style="font-size:12px;"></i>
                    <span class="tka-bell-badge tka-hidden">0</span>
                  </button>
                </div>
              </div>

              <!-- 1v1 Head-to-Head Combat HUD -->
              <div class="tka-subcard" style="padding:11px 13px;display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:8px;">
                <div style="display:flex;align-items:center;gap:10px;min-width:0;flex:1;">
                  <div id="battleMyAvatarBox" class="tka-avatar sm"><span id="battleMyAvatar">YO</span></div>
                  <div style="min-width:0;">
                    <div id="battleMyName" style="font-size:13.5px;font-weight:800;color:#ffffff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">You</div>
                    <div id="battleMyProgressLabel" class="tka-mono" style="font-size:10.5px;color:#94a3b8;">00:00 / 30:00</div>
                    <div id="battleMyScorePill" class="tka-mono" style="font-size:12.5px;font-weight:800;color:#fbbf24;margin-top:1px;">0 PTS</div>
                  </div>
                </div>

                <div class="tka-vs-crest">VS</div>

                <div style="display:flex;align-items:center;justify-content:flex-end;gap:10px;min-width:0;flex:1;text-align:right;">
                  <div style="min-width:0;">
                    <div id="battleOppName" style="font-size:13.5px;font-weight:800;color:#ffffff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">Rival</div>
                    <div style="margin-top:2px;">
                      <span id="battleOppStatusPill" class="tka-opp-pill waiting">Standby</span>
                    </div>
                    <div id="battleOppScorePill" class="tka-mono" style="font-size:12.5px;font-weight:800;color:#38bdf8;margin-top:2px;">0 PTS</div>
                  </div>
                  <div id="battleOppAvatarBox" class="tka-avatar rival sm"><span id="battleOppAvatar">?</span></div>
                </div>
              </div>

              <!-- Tug-of-War Momentum Bar -->
              <div class="tka-momentum-bar" style="margin-bottom:8px;" title="Live Battle Score Momentum">
                <div id="battleMomentumYou" class="tka-momentum-you" style="width:50%;"></div>
                <div id="battleMomentumOpp" class="tka-momentum-opp" style="width:50%;"></div>
              </div>

              <!-- Live Combat Telemetry Callout -->
              <div id="battleTelemetryStrip" class="tka-telemetry-strip" style="margin-bottom:10px;">
                <span id="battleTelemetryText" style="color:#a5b4fc;display:inline-flex;align-items:center;gap:6px;">
                  <i class="fa-solid fa-crosshairs"></i><span>READY TO ENGAGE</span>
                </span>
                <span id="battleRateChip" class="tka-mono" style="color:#fbbf24;font-size:10px;">+${POINTS_PER_FOCUS_MIN} PTS/MIN</span>
              </div>
            </div>

            <!-- Target Progress Bar -->
            <div style="margin-bottom:8px;">
              <div style="display:flex;justify-content:space-between;font-size:11px;font-weight:700;margin-bottom:5px;">
                <span id="battleModeGoalHint" style="color:#94a3b8;">First to finish wins</span>
                <span id="battleMyProgressText" class="tka-mono" style="color:#e2e8f0;">0%</span>
              </div>
              <div class="tka-prog-track">
                <div id="battleMyProgress" class="tka-prog-fill" style="width:0%"></div>
              </div>
            </div>

            <!-- Tactical Reactor Focus Ring -->
            <div style="position:relative;display:flex;align-items:center;justify-content:center;flex:1;margin:6px 0 10px;">
              <div id="battleRingBox" class="tka-ring-box">
                <div class="tka-ring-orbit"></div>
                <div class="tka-ring-core" style="position:relative;width:100%;height:100%;display:flex;align-items:center;justify-content:center;">
                  <svg viewBox="0 0 110 110" style="width:100%;height:100%;transform:rotate(-90deg);">
                    <defs>
                      <linearGradient id="tkaRingWork" x1="0%" y1="0%" x2="100%" y2="100%">
                        <stop offset="0%" stop-color="var(--accent-primary, #6366f1)" />
                        <stop offset="100%" stop-color="#22d3ee" />
                      </linearGradient>
                      <linearGradient id="tkaRingBreak" x1="0%" y1="0%" x2="100%" y2="100%">
                        <stop offset="0%" stop-color="#34d399" />
                        <stop offset="100%" stop-color="#06b6d4" />
                      </linearGradient>
                    </defs>
                    <circle cx="55" cy="55" r="46" fill="none" stroke="rgba(255,255,255,0.08)" stroke-width="6.5" />
                    <circle
                      id="battleTimerRingProgress"
                      cx="55"
                      cy="55"
                      r="46"
                      fill="none"
                      stroke="url(#tkaRingWork)"
                      stroke-width="6.5"
                      stroke-linecap="round"
                      style="transition:stroke-dashoffset 0.25s linear;"
                    />
                  </svg>
                  <div style="position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:8px;">
                    <div id="battleTimerClock" class="tka-mono" style="font-size:38px;font-weight:800;color:#ffffff;letter-spacing:-0.03em;line-height:1;">25:00</div>
                    <div id="battlePomodoroPhase" style="font-size:11px;font-weight:800;letter-spacing:0.08em;text-transform:uppercase;color:#a5b4fc;margin-top:7px;">Focus</div>
                    <div id="battlePomodoroSession" class="tka-mono" style="font-size:11px;color:#64748b;margin-top:3px;">1 / 4</div>
                  </div>
                </div>
              </div>
            </div>

            <!-- Action Controls, Private Mini-Tasks & Telemetry Footer -->
            <div>
              <div id="battlePomodoroControls" class="tka-timer-controls">
                <button id="battleTimerToggle" type="button" class="tka-btn tka-btn-primary" onclick="taskoraToggleBattleTimer()" style="width:100%;">
                  <i class="fa-solid fa-play"></i><span>Engage Focus</span>
                </button>
                <button id="battleSkipBtn" type="button" class="tka-btn tka-btn-ghost" onclick="taskoraBattleSkip()" style="white-space:nowrap;">
                  <i class="fa-solid fa-forward-step"></i><span>Break</span>
                </button>
                <button id="battleRestartBtn" type="button" class="tka-btn tka-btn-ghost" onclick="taskoraBattleRestart()" title="Restart section" style="padding:10px 13px;">
                  <i class="fa-solid fa-rotate-left"></i>
                </button>
              </div>

              <div id="battlePrivateChecklistBox" class="tka-hidden" style="margin-bottom:10px;"></div>

              <div class="tka-subcard tka-timer-hud" style="margin-bottom:10px;">
                <div style="min-width:0;">
                  <div style="font-size:10px;font-weight:600;color:#64748b;">Goal Period Left</div>
                  <div id="battleTimerDeadline" class="tka-mono" style="font-size:12.5px;font-weight:700;color:#e2e8f0;margin-top:2px;">--:--</div>
                </div>
                <div style="text-align:center;min-width:0;">
                  <div style="font-size:10px;font-weight:600;color:#64748b;">Cycle</div>
                  <div id="battleEngineLabel" class="tka-mono" style="font-size:12.5px;font-weight:700;color:#a5b4fc;margin-top:2px;">25/5/15m</div>
                </div>
                <div style="text-align:right;min-width:0;">
                  <div style="font-size:10px;font-weight:600;color:#64748b;">Prize Pool</div>
                  <div class="tka-mono" style="font-size:12.5px;font-weight:700;color:#fbbf24;margin-top:2px;"><span id="battleTimerStake">0</span> PTS</div>
                </div>
              </div>

              <button type="button" class="tka-btn tka-btn-outline-coral" style="width:100%;min-height:40px;font-size:12px;" onclick="taskoraLeaveBattleFromTimer()">
                <i class="fa-solid fa-flag"></i> Forfeit Battle
              </button>
            </div>
          </div>
        </div>
      `;
    }

    let resultModal = $("battleResultModal");
    if (!resultModal) {
      resultModal = document.createElement("div");
      resultModal.id = "battleResultModal";
    }
    if (resultModal.parentElement !== document.body) {
      document.body.appendChild(resultModal);
    }
    if (!resultModal.classList.contains("tka-upgraded")) {
      resultModal.classList.add("tka-upgraded");
      resultModal.innerHTML = `
        <div class="tka-card" style="width:100%;max-width:420px;text-align:center;">
          <div id="battleResultTitle" style="font-size:26px;font-weight:800;letter-spacing:-0.02em;color:#34d399;">Victory!</div>
          <div id="battleResultIcon" style="margin:12px 0;"></div>
          <div id="battlePrizeAmount" class="tka-mono" style="font-size:28px;font-weight:800;color:#fbbf24;">+0 PTS</div>
          <p id="battleResultText" style="font-size:12px;color:#94a3b8;margin:6px 0 12px;"></p>
          <div id="battleResultComparison" style="text-align:left;margin-bottom:14px;"></div>
          <div style="display:flex;flex-direction:column;gap:8px;">
            <button id="battleClaimButton" type="button" class="tka-btn tka-btn-primary" style="width:100%;" onclick="taskoraClaimPrize()">
              Claim Prize
            </button>
            <button type="button" class="tka-btn tka-btn-ghost" style="width:100%;" onclick="taskoraCloseResult()">
              Back to Lobby
            </button>
          </div>
        </div>
      `;
    }

    if (!$("tkaConfirmCancelModal")) {
      const cancelModal = document.createElement("div");
      cancelModal.id = "tkaConfirmCancelModal";
      cancelModal.innerHTML = `
        <div class="tka-card" style="width:100%;max-width:350px;text-align:center;">
          <div style="width:44px;height:44px;border-radius:14px;background:rgba(244,63,94,0.14);border:1px solid rgba(244,63,94,0.3);color:#fb7185;display:inline-flex;align-items:center;justify-content:center;font-size:18px;margin-bottom:12px;">
            <i class="fa-solid fa-triangle-exclamation"></i>
          </div>
          <div id="tkaConfirmTitle" style="font-size:17px;font-weight:800;color:#ffffff;">Cancel Battle?</div>
          <p id="tkaConfirmDesc" style="font-size:12px;color:#94a3b8;margin:8px 0 18px;line-height:1.45;"></p>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
            <button id="tkaConfirmNo" type="button" class="tka-btn tka-btn-ghost">Keep</button>
            <button id="tkaConfirmYes" type="button" class="tka-btn tka-btn-coral">Confirm</button>
          </div>
        </div>
      `;
      document.body.appendChild(cancelModal);
    }

    if (!$("tkaErrorPopupModal")) {
      const errModal = document.createElement("div");
      errModal.id = "tkaErrorPopupModal";
      errModal.innerHTML = `
        <div class="tka-card" style="width:100%;max-width:350px;text-align:center;">
          <div style="width:46px;height:46px;border-radius:15px;background:rgba(244,63,94,0.16);border:1px solid rgba(244,63,94,0.35);color:#fb7185;display:inline-flex;align-items:center;justify-content:center;font-size:19px;margin-bottom:12px;">
            <i class="fa-solid fa-circle-exclamation"></i>
          </div>
          <div id="tkaErrorPopupTitle" style="font-size:17px;font-weight:800;color:#ffffff;">Notice</div>
          <p id="tkaErrorPopupMsg" style="font-size:12.5px;color:#cbd5e1;margin:8px 0 18px;line-height:1.45;"></p>
          <button type="button" class="tka-btn tka-btn-primary" style="width:100%;" onclick="taskoraCloseErrorPopup()">Got It</button>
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
        <div class="tka-card" style="width:100%;max-width:350px;text-align:center;">
          <div style="width:44px;height:44px;border-radius:14px;background:rgba(251,191,36,0.14);border:1px solid rgba(251,191,36,0.3);color:#fbbf24;display:inline-flex;align-items:center;justify-content:center;font-size:18px;margin-bottom:12px;">
            <i class="fa-solid fa-coins"></i>
          </div>
          <div id="chPointsTitle" style="font-size:17px;font-weight:800;color:#ffffff;">Not Enough Points</div>
          <p id="chPointsMessage" style="font-size:12px;color:#94a3b8;margin:6px 0 14px;"></p>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:16px;">
            <div class="tka-subcard" style="padding:10px;">
              <div style="font-size:10px;font-weight:600;color:#94a3b8;">Balance</div>
              <div id="chPointsCurrent" class="tka-mono" style="font-size:16px;font-weight:800;color:#ffffff;margin-top:2px;">0</div>
            </div>
            <div class="tka-subcard" style="padding:10px;">
              <div style="font-size:10px;font-weight:600;color:#fbbf24;">Required</div>
              <div id="chPointsNeeded" class="tka-mono" style="font-size:16px;font-weight:800;color:#fbbf24;margin-top:2px;">0</div>
            </div>
          </div>
          <button type="button" class="tka-btn tka-btn-ghost" style="width:100%;" onclick="taskoraClosePointsModal()">Close</button>
        </div>
      `;
      document.body.appendChild(pm);
    }

    if (!$("taskoraNameEditModal")) {
      const nm = document.createElement("div");
      nm.id = "taskoraNameEditModal";
      nm.className = "tka-modal-backdrop hidden";
      nm.innerHTML = `
        <div class="tka-card" style="width:100%;max-width:380px;">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:14px;">
            <div style="font-size:16px;font-weight:800;color:#ffffff;">Fighter Identity</div>
            <button type="button" onclick="taskoraCloseNameEdit()" class="tka-icon-btn" style="width:32px;height:32px;">
              <i class="fa-solid fa-xmark" style="font-size:12px;"></i>
            </button>
          </div>

          <input id="tkaAvatarFileInput" type="file" accept="image/*" style="position:fixed;top:-9999px;left:-9999px;width:1px;height:1px;opacity:0;" onchange="taskoraHandleAvatarFileUpload(event)" />

          <div style="display:flex;align-items:center;gap:12px;margin-bottom:12px;">
            <label for="tkaAvatarFileInput" onclick="document.getElementById('tkaAvatarFileInput')?.click()" style="position:relative;flex-shrink:0;cursor:pointer;" title="Tap to Upload Photo">
              <div id="tkaEditAvatarPreview" class="tka-avatar lg">PL</div>
              <span
                aria-hidden="true"
                style="position:absolute;bottom:-4px;right:-4px;width:24px;height:24px;border-radius:50%;background:var(--accent-primary);border:2px solid #0b101e;color:#ffffff;display:flex;align-items:center;justify-content:center;font-size:10px;"
              >
                <i class="fa-solid fa-camera"></i>
              </span>
            </label>
            <div style="flex:1;min-width:0;">
              <label class="tka-label" for="taskoraNameEditInput" style="margin-bottom:4px;">Fighter Name</label>
              <input id="taskoraNameEditInput" type="text" maxlength="24" class="tka-input" placeholder="Fighter name" oninput="taskoraRefreshEditAvatarPreview()" />
            </div>
          </div>

          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:12px;">
            <button type="button" class="tka-btn tka-btn-ghost" style="min-height:36px;padding:6px 10px;font-size:11.5px;margin:0;" onclick="document.getElementById('tkaAvatarFileInput')?.click()">
              <i class="fa-solid fa-image" style="color:#22d3ee;"></i> Upload Photo
            </button>
            <button type="button" class="tka-btn tka-btn-ghost" style="min-height:36px;padding:6px 10px;font-size:11.5px;" onclick="taskoraSyncProfileNameAndPic()">
              <i class="fa-solid fa-user-check" style="color:var(--accent-primary);"></i> Taskora Profile
            </button>
          </div>

          <div style="margin-bottom:10px;">
            <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;">
              <span class="tka-label" style="margin:0;">DiceBear Avataaars</span>
              <button type="button" onclick="taskoraShuffleGamerAvatars('edit')" style="background:rgba(255,255,255,0.06);border:1px solid var(--tka-border);border-radius:8px;color:var(--accent-primary);font-size:10.5px;font-weight:700;padding:4px 9px;cursor:pointer;display:inline-flex;align-items:center;gap:5px;">
                <i class="fa-solid fa-dice"></i> Load More
              </button>
            </div>
            <div id="tkaEditGamerGrid" class="tka-gamer-grid"></div>
          </div>

          <div id="taskoraNameEditError" style="font-size:11px;color:#fb7185;min-height:18px;margin-top:4px;"></div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:6px;">
            <button type="button" class="tka-btn tka-btn-ghost" onclick="taskoraCloseNameEdit()">Cancel</button>
            <button type="button" class="tka-btn tka-btn-primary" onclick="taskoraSavePlayerName()">Save</button>
          </div>
        </div>
      `;
      nm.addEventListener("click", (ev) => {
        if (ev.target === nm) window.taskoraCloseNameEdit();
      });
      document.body.appendChild(nm);
    }

    const fbCheckBtn = $("firebaseCheckBtn");
    if (fbCheckBtn && !fbCheckBtn.onclick) {
      fbCheckBtn.onclick = () => window.taskoraFirebaseCheck();
    }
  }

  /* ==========================================================================
     FIREBASE LISTENERS & POINT-BASED SETTLEMENT
     ========================================================================== */

  function watchPrivateSelection(code) {
    if (!fbReady || !uid || privateListeners[code]) return;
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

  function watchCode(code) {
    if (!fbReady || !uid) return Promise.resolve(false);
    if (listeners[code]) return listeners[code].ready;
    watchPrivateSelection(code);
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
    delete allChallenges[code];
    delete myPrivateSelections[code];
    delete prevChallengeStates[code];
    delete battlePomodoroState[code];
  }

  async function checkBattleCompletionOrDeadline(code, ch) {
    if (!fbReady || !uid || !ch || ch.status !== "active" || finalizePending.has(code)) return;
    const members = Object.values(ch.members || {});
    if (members.length < 2) return;

    const mode = getBattleMode(ch);
    const goalMs = Number(ch.goalMinutes || 30) * 60000;
    const deadlinePassed = !!(ch.endsAt && nowMs() >= Number(ch.endsAt));

    const me = ch.members?.[uid];
    if (me && !me.finishedAt) {
      const pState = battlePomodoroState[code];
      const baseElapsed = Math.max(Number(me.elapsedMs || 0), Number(pState?.optimisticElapsedMs || 0));
      const runStart = pState?.explicitlyPaused ? null : pState?.optimisticRunningSince || me.runningSince;
      const myValidMs = Math.min(goalMs, baseElapsed + (runStart ? Math.max(0, nowMs() - Number(runStart)) : 0));

      if (myValidMs >= goalMs) {
        if (pState) {
          pState.localRunning = false;
          pState.phaseStartedAt = null;
          pState.optimisticRunningSince = null;
          pState.optimisticElapsedMs = goalMs;
        }
        const myScoreObj = computeBattleScore(
          goalMs,
          Number(me.completedMiniTasksCount || 0),
          mode === "minitasks",
          false
        );
        await runTransaction(ref(db, "challenges/" + code + "/members/" + uid), (cur) => {
          if (cur === null && me) cur = JSON.parse(JSON.stringify(me));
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

      await runTransaction(ref(db, "challenges/" + code), (cur) => {
        if (cur === null && latestCh) cur = JSON.parse(JSON.stringify(latestCh));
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
    if (!fbReady || !uid) return;
    const me = ch?.members?.[uid];
    if (!me || me.stakePaid || stakePending.has(code) || localStakeApplied.has(code)) return;
    const appState = state();
    if (!appState || !appState.profile) return;

    stakePending.add(code);
    try {
      const stakeAmt = Number(ch.stake || 0);
      if (points() < stakeAmt) {
        throw Error("Not enough points to pay your stake.");
      }
      const tx = await runTransaction(ref(db, "challenges/" + code + "/members/" + uid), (cur) => {
        if (cur === null && me) cur = JSON.parse(JSON.stringify(me));
        if (!cur || cur.stakePaid) return;
        cur.stakePaid = true;
        cur.stakePaidAt = nowMs();
        return cur;
      });
      if (tx.committed && !localStakeApplied.has(code)) {
        localStakeApplied.add(code);
        changePoints(-stakeAmt);
      }
    } catch (e) {
      console.warn("Challenge stake deduction:", e.message);
      setStatusMessage(e.message);
    } finally {
      stakePending.delete(code);
    }
  }

  // Intercept host Challenge tab/section opens & GitHub loader popups so old XML screen never flashes
  function installHostChallengeBridge() {
    const isGitHubChallengeErrorText = (text) => {
      const s = String(text || "");
      return (
        /challenge code error/i.test(s) ||
        (/could not load the challenge code from github/i.test(s) && /unexpected token/i.test(s))
      );
    };

    const isElementOnScreen = (el) => {
      if (!el || !el.isConnected) return false;
      try {
        if (el.getClientRects && el.getClientRects().length > 0) return true;
        const cs = getComputedStyle(el);
        return cs.display !== "none" && cs.visibility !== "hidden" && el.offsetHeight > 0;
      } catch (_) {
        return false;
      }
    };

    const hideLegacyChallengeDOM = () => {
      document.querySelectorAll(".ch-hero, #challengeEntryPanel").forEach((el) => {
        el.classList.add("tka-legacy-hidden");
      });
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

    const openArenaImmediately = () => {
      if (Date.now() < exitCooldownUntil) return;
      dismissHostModalIfAny();
      hideLegacyChallengeDOM();
      setStatusMessage("");
      isChallengeOpen = true;
      if (!activeCode) currentView = "lobby";
      ensureArenaOverlays();
      render(true);
      syncBodyScrollLock();
    };

    const wrapErrorAlertFn = (fnName) => {
      const orig = window[fnName];
      if (typeof orig !== "function" || orig.__tkaWrapped) return;
      const wrapped = function (...args) {
        const combined = args.map((a) => (typeof a === "string" ? a : a?.message || a?.title || "")).join(" ");
        if (isGitHubChallengeErrorText(combined)) {
          openArenaImmediately();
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

    const isHostChallengeVisible = () => {
      const directAnchors = [
        $("challengeLiveContent"),
        $("chDiagOut"),
        $("firebaseCheckBtn"),
        $("challengeStatus"),
        $("challengeSection"),
        $("challengesSection"),
        $("challengeView"),
        $("challengesView"),
        $("challengePage"),
        $("challengeModal"),
        $("challengesModal"),
        $("challengeTabContent"),
      ].filter(Boolean);

      for (const el of directAnchors) {
        if (el.id === "tkaFullArena" || el.closest?.("#tkaFullArena")) continue;
        if (isElementOnScreen(el)) return true;
      }

      const candidates = document.querySelectorAll(
        '[id*="challenge" i], [data-tab*="challenge" i], [data-view*="challenge" i], [data-page*="challenge" i]'
      );
      for (const el of candidates) {
        if (!el || el.id === "tkaFullArena" || el.closest?.("#tkaFullArena") || el.id === "battleTimerScreen") continue;
        if (el.tagName === "BUTTON" || el.tagName === "A") continue;
        if (isElementOnScreen(el)) return true;
      }
      return false;
    };

    if (isHostChallengeVisible()) {
      openArenaImmediately();
    }
    [60, 220, 550].forEach((delay) => {
      setTimeout(() => {
        if (!isChallengeOpen && isHostChallengeVisible()) {
          openArenaImmediately();
        }
      }, delay);
    });

    try {
      const obs = new MutationObserver((mutations) => {
        for (const m of mutations) {
          for (const node of m.addedNodes || []) {
            if (node && node.nodeType === 1 && !node.closest?.("#tkaFullArena")) {
              if (isGitHubChallengeErrorText(node.textContent || "")) {
                openArenaImmediately();
                return;
              }
            }
          }
          if (m.type === "attributes" && m.target && m.target.nodeType === 1) {
            const el = m.target;
            if (el.id === "tkaFullArena" || el.closest?.("#tkaFullArena")) continue;
            const idAndClass = `${el.id || ""} ${el.className || ""} ${el.getAttribute?.("data-tab") || ""} ${el.getAttribute?.("data-view") || ""}`.toLowerCase();
            if (idAndClass.includes("challenge") && !idAndClass.includes("battle")) {
              if (isElementOnScreen(el)) {
                openArenaImmediately();
                return;
              }
            }
          }
        }
      });
      if (document.body) {
        obs.observe(document.body, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ["class", "style", "hidden"],
        });
      }
    } catch (_) {}

    document.addEventListener(
      "click",
      (ev) => {
        const target = ev.target;
        if (!target || target.closest?.("#tkaFullArena")) return;

        const navTrigger = target.closest?.(
          '[data-tab*="challenge" i], [data-view*="challenge" i], [data-section*="challenge" i], #navChallengeBtn, #challengeTabBtn, #challengesTabBtn, #openChallengesBtn'
        );
        if (navTrigger) {
          openArenaImmediately();
          return;
        }

        const container = target.closest?.(
          '[role="dialog"], .modal, .popup, .dialog, [id*="modal" i], [id*="popup" i], [id*="dialog" i]'
        );
        if (container && isGitHubChallengeErrorText(container.textContent || "")) {
          const btnText = String(target.textContent || "").trim().toLowerCase();
          if (
            btnText.includes("open related section") ||
            btnText.includes("close") ||
            target.closest?.('button[aria-label*="close" i], .close, .btn-close')
          ) {
            ev.preventDefault();
            ev.stopImmediatePropagation();
            openArenaImmediately();
          }
        }
      },
      true
    );
  }

  async function refundCancelledStake(code, ch) {
    if (!fbReady || !uid) return;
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
      const tx = await runTransaction(ref(db, "challenges/" + code + "/members/" + uid), (cur) => {
        if (cur === null && me) cur = JSON.parse(JSON.stringify(me));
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
    if (!fbReady || !uid) return;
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
      const tx = await runTransaction(ref(db, "challenges/" + code + "/members/" + uid), (cur) => {
        if (cur === null && me) cur = JSON.parse(JSON.stringify(me));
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
    if (!fbReady || !uid) return;
    const cachedCh = allChallenges[code];
    try {
      await runTransaction(ref(db, "challenges/" + code), (cur) => {
        if (cur === null && cachedCh) cur = JSON.parse(JSON.stringify(cachedCh));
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
    if (!fbReady || !uid) return;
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
     CLEAN, CONCISE SCREEN RENDERERS
     ========================================================================== */

  function renderLoadingView() {
    return `
      <div class="tka-card tka-boot-wrap" style="max-width:380px;width:100%;margin:auto;">
        <div class="tka-boot-orb">
          <div class="tka-boot-ring-outer"></div>
          <i class="fa-solid fa-trophy" style="font-size:20px;color:#fbbf24;"></i>
        </div>
        <h2 class="tka-title" style="font-size:17px;">${esc(bootStatusText)}</h2>
        ${
          bootFailedError
            ? `<p style="font-size:12px;color:#fda4af;margin:10px 0 14px;">${esc(bootFailedError)}</p>
               <button type="button" class="tka-btn tka-btn-primary" style="width:100%;" onclick="taskoraRetryFirebaseInit()">
                 <i class="fa-solid fa-rotate-right"></i> Retry Connection
               </button>`
            : ""
        }
      </div>
    `;
  }

  function renderAuthRequiredView() {
    return `
      <div class="tka-card tka-boot-wrap" style="max-width:380px;width:100%;margin:auto;">
        <div style="width:52px;height:52px;border-radius:16px;background:rgba(251,191,36,0.14);border:1px solid rgba(251,191,36,0.3);color:#fbbf24;display:inline-flex;align-items:center;justify-content:center;font-size:20px;margin-bottom:14px;">
          <i class="fa-solid fa-shield-halved"></i>
        </div>
        <h2 class="tka-title" style="font-size:18px;">Arena Sign-In Required</h2>
        <p style="font-size:12px;color:#94a3b8;margin:8px 0 16px;line-height:1.45;">
          ${esc(bootFailedError || "Sign in to Taskora or start a guest session to enter 1v1 Focus Battles.")}
        </p>
        <button type="button" class="tka-btn tka-btn-primary" style="width:100%;" onclick="taskoraRetryFirebaseInit()">
          <i class="fa-solid fa-bolt"></i> Connect Session
        </button>
      </div>
    `;
  }

  function renderRegistrationView() {
    const host = getHostProfileInfo();
    const initialVal = esc($("challengePlayerName")?.value || host.name || "");
    return `
      <div class="tka-card" style="max-width:400px;width:100%;margin:auto;">
        <div style="display:flex;align-items:center;gap:12px;margin-bottom:14px;">
          ${avatarHTML(initialVal || "Player", "", "lg", { avatarId: selectedRegAvatarId, avatarUrl: selectedRegAvatarUrl })}
          <div>
            <h2 class="tka-title" style="font-size:18px;">Fighter Profile</h2>
            <div style="font-size:12px;color:#94a3b8;margin-top:2px;">Choose your callsign & DiceBear Avataaar</div>
          </div>
        </div>

        <button type="button" class="tka-btn tka-btn-ghost" style="width:100%;min-height:38px;margin-bottom:12px;font-size:12px;" onclick="taskoraUseHostProfileForReg()">
          <i class="fa-solid fa-user-check" style="color:var(--accent-primary);"></i> Use Same as Taskora Profile
        </button>

        <div style="margin-bottom:12px;">
          <label class="tka-label" for="tkaRegNameInput">Callsign</label>
          <input
            id="tkaRegNameInput"
            type="text"
            maxlength="24"
            value="${initialVal}"
            placeholder="Your fighter name"
            class="tka-input"
          />
        </div>

        <div style="margin-bottom:14px;">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;">
            <span class="tka-label" style="margin:0;">DiceBear Avataaars</span>
            <button type="button" onclick="taskoraShuffleGamerAvatars('reg')" style="background:rgba(255,255,255,0.06);border:1px solid var(--tka-border);border-radius:8px;color:var(--accent-primary);font-size:10.5px;font-weight:700;padding:4px 9px;cursor:pointer;display:inline-flex;align-items:center;gap:5px;">
              <i class="fa-solid fa-dice"></i> Load More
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

        <button id="tkaRegSaveBtn" type="button" class="tka-btn tka-btn-primary" style="width:100%;" onclick="taskoraRegisterPlayer()">
          Enter Arena
        </button>
        <div id="chRegistrationMessage" style="font-size:11px;color:#fbbf24;margin-top:8px;min-height:16px;" role="status" aria-live="polite"></div>
      </div>
    `;
  }

  function renderLobbyView(mine, history) {
    const wins = history.filter(([, h]) => h.status === "completed" && h.winnerUid === uid).length;
    const losses = history.filter(([, h]) => h.status === "completed" && h.winnerUid && h.winnerUid !== uid).length;
    const drawsOrExp = history.filter(
      ([, h]) => h.status === "draw" || h.status === "failed" || h.status === "cancelled"
    ).length;
    const rank = getFighterRank(wins);
    const unclaimedWins = history.filter(
      ([, h]) => h.status === "completed" && h.winnerUid === uid && !h.members?.[uid]?.payoutApplied
    );
    const visibleHistory = window.taskoraFullHistory ? history : history.slice(0, 4);
    const displayName = getMyDisplayName();
    const pid = playerProfile?.playerId || (uid ? "TAS-" + uid.slice(0, 8).toUpperCase() : "TAS-PLAYER");

    return `
      <div style="display:flex;flex-direction:column;gap:12px;">
        <div class="tka-card">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:16px;">
            <div style="display:flex;align-items:center;gap:12px;min-width:0;">
              <div style="cursor:pointer;" onclick="taskoraEditPlayerName()" title="Edit Fighter Profile">
                ${avatarHTML(displayName, "", "lg", playerProfile)}
              </div>
              <div style="min-width:0;">
                <div style="display:flex;align-items:center;gap:6px;">
                  <span style="font-size:16.5px;font-weight:800;color:#ffffff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(displayName)}</span>
                  <button type="button" onclick="taskoraEditPlayerName()" aria-label="Edit fighter profile" style="background:rgba(255,255,255,0.06);border:1px solid var(--tka-border);border-radius:8px;color:#cbd5e1;cursor:pointer;padding:4px 7px;">
                    <i class="fa-solid fa-pen" style="font-size:10px;"></i>
                  </button>
                </div>
                <div style="display:flex;align-items:center;gap:6px;margin-top:4px;flex-wrap:wrap;">
                  <span class="tka-rank-pill"><i class="fa-solid ${rank.icon}" style="font-size:9px;color:#fbbf24;"></i> ${rank.title}</span>
                  <span class="tka-mono" style="font-size:10.5px;color:#64748b;">${esc(pid)}</span>
                </div>
              </div>
            </div>

            <div style="text-align:right;flex-shrink:0;">
              <div style="font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:0.08em;color:#94a3b8;">Balance</div>
              <div class="tka-mono" style="display:flex;align-items:baseline;justify-content:flex-end;gap:4px;margin-top:2px;">
                <span style="font-size:22px;font-weight:800;color:#fbbf24;">${points().toLocaleString()}</span>
                <span style="font-size:10px;font-weight:700;color:rgba(251,191,36,0.75);">PTS</span>
              </div>
            </div>
          </div>

          ${
            unclaimedWins.length
              ? `
            <div class="tka-subcard" style="padding:11px 13px;margin-bottom:14px;border-color:rgba(251,191,36,0.35);background:rgba(251,191,36,0.08);display:flex;align-items:center;justify-content:space-between;gap:10px;">
              <div style="display:flex;align-items:center;gap:9px;min-width:0;">
                <span class="tka-outcome-badge tka-outcome-win">${miniTrophySVG(16)}</span>
                <div style="min-width:0;">
                  <div style="font-size:12.5px;font-weight:700;color:#fbbf24;">Unclaimed Reward · +${Number(unclaimedWins[0][1].stake || 0) * 2} PTS</div>
                  <div style="font-size:11px;color:#cbd5e1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(unclaimedWins[0][1].title || "Focus Battle")}</div>
                </div>
              </div>
              <button type="button" class="tka-btn tka-btn-warm" style="min-height:34px;padding:6px 13px;font-size:11.5px;" onclick="taskoraOpenBet('${escJsAttr(unclaimedWins[0][0])}')">
                Claim
              </button>
            </div>
          `
              : ""
          }

          <div class="tka-grid-2">
            <button type="button" class="tka-btn tka-btn-primary" onclick="taskoraSetArenaView('create')">
              <i class="fa-solid fa-plus"></i> Create Battle
            </button>
            <button type="button" class="tka-btn tka-btn-warm" onclick="taskoraSetArenaView('find')">
              <i class="fa-solid fa-bolt"></i> Join Battle
            </button>
          </div>
        </div>

        <div class="tka-card">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;">
            <span class="tka-section-label">Active Matches</span>
            <span class="tka-mono" style="font-size:11px;font-weight:700;color:#94a3b8;">${mine.length}</span>
          </div>
          <div style="display:flex;flex-direction:column;gap:8px;">
            ${
              mine.length
                ? mine
                    .map(([code, ch]) => {
                      const opp = Object.values(ch.members || {}).find((m) => m.uid !== uid);
                      const isLive = ch.status === "active";
                      const isMini = getBattleMode(ch) === "minitasks";
                      return `
                        <button type="button" onclick="taskoraOpenBet('${escJsAttr(code)}')" class="tka-subcard" style="width:100%;padding:12px;display:flex;align-items:center;justify-content:space-between;gap:10px;text-align:left;cursor:pointer;">
                          <div style="display:flex;align-items:center;gap:10px;min-width:0;">
                            ${avatarHTML(opp ? opp.name : ch.title, isLive ? "" : "amber", "sm", opp)}
                            <div style="min-width:0;">
                              <div style="font-size:13.5px;font-weight:700;color:#ffffff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(ch.title || "Focus Battle")}</div>
                              <div style="font-size:11px;color:#94a3b8;margin-top:3px;display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                                <span style="color:#c7d2fe;font-weight:700;">${isMini ? "Timer + Tasks" : "Focus Timer"}</span>
                                <span>·</span>
                                <span class="tka-mono" style="color:#fbbf24;font-weight:700;">${Number(ch.stake || 0) * 2} pts</span>
                                <span>· ${fmtMinutesLabel(ch.goalMinutes || 0)}</span>
                                <span style="font-size:10px;font-weight:700;padding:1px 7px;border-radius:999px;background:${
                                  isLive ? "rgba(52,211,153,0.16);color:#6ee7b7;" : "rgba(251,191,36,0.14);color:#fbbf24;"
                                }">${esc(ch.status || "open")}</span>
                              </div>
                            </div>
                          </div>
                          <i class="fa-solid fa-chevron-right" style="font-size:11px;color:#64748b;"></i>
                        </button>
                      `;
                    })
                    .join("")
                : `<div style="padding:18px 12px;text-align:center;font-size:12px;color:#64748b;">No active matches</div>`
            }
          </div>
        </div>

        <div class="tka-card">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;">
            <span class="tka-section-label">Record</span>
            <span class="tka-mono" style="font-size:11px;color:#64748b;">${history.length} total</span>
          </div>

          <div class="tka-subcard" style="display:grid;grid-template-columns:repeat(3,1fr);text-align:center;padding:12px 6px;margin-bottom:10px;">
            <div>
              <div style="font-size:11px;color:#94a3b8;font-weight:600;display:inline-flex;align-items:center;gap:4px;">${miniTrophySVG(13)}<span>Won</span></div>
              <div class="tka-mono" style="font-size:20px;font-weight:800;color:#34d399;margin-top:2px;">${wins}</div>
            </div>
            <div style="border-left:1px solid var(--tka-border);border-right:1px solid var(--tka-border);">
              <div style="font-size:11px;color:#94a3b8;font-weight:600;display:inline-flex;align-items:center;gap:4px;">${miniSwordsSVG(13)}<span>Lost</span></div>
              <div class="tka-mono" style="font-size:20px;font-weight:800;color:#fb7185;margin-top:2px;">${losses}</div>
            </div>
            <div>
              <div style="font-size:11px;color:#94a3b8;font-weight:600;display:inline-flex;align-items:center;gap:4px;">${miniClockSVG(13)}<span>Draw/End</span></div>
              <div class="tka-mono" style="font-size:20px;font-weight:800;color:#fbbf24;margin-top:2px;">${drawsOrExp}</div>
            </div>
          </div>

          <div style="display:flex;flex-direction:column;gap:7px;">
            ${
              visibleHistory.length
                ? visibleHistory
                    .map(([code, h]) => {
                      const isWin = h.status === "completed" && h.winnerUid === uid;
                      const isLoss = h.status === "completed" && h.winnerUid && h.winnerUid !== uid;
                      const isDraw = h.status === "draw";
                      const outcomeLabel = isWin
                        ? `+${Number(h.stake || 0) * 2}`
                        : isLoss
                        ? `−${Number(h.stake || 0)}`
                        : isDraw
                        ? "Draw"
                        : h.status === "cancelled"
                        ? "Cancelled"
                        : "Expired";
                      const outcomeColor = isWin ? "#34d399" : isLoss ? "#fb7185" : isDraw ? "#22d3ee" : "#94a3b8";
                      const badgeCls = isWin ? "tka-outcome-win" : isLoss ? "tka-outcome-loss" : "tka-outcome-exp";
                      const badgeIcon = isWin ? miniTrophySVG(14) : isLoss ? miniSwordsSVG(14) : miniClockSVG(14);
                      const isOpen = expandedHistoryCode === code;
                      const opp = Object.values(h.members || {}).find((m) => m.uid !== uid);
                      const myRes = h.results?.[uid];
                      const oppRes = opp ? h.results?.[opp.uid] : null;
                      return `
                        <div class="tka-subcard" style="border-radius:14px;overflow:hidden;">
                          <button type="button" onclick="taskoraToggleHistoryRow('${escJsAttr(code)}')" style="width:100%;padding:9px 11px;background:transparent;border:none;display:flex;align-items:center;justify-content:space-between;gap:8px;cursor:pointer;text-align:left;">
                            <span style="display:flex;align-items:center;gap:8px;min-width:0;">
                              <span class="tka-outcome-badge ${badgeCls}">${badgeIcon}</span>
                              <span style="font-size:12.5px;font-weight:700;color:#f1f5f9;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(h.title || code)}</span>
                            </span>
                            <span style="display:flex;align-items:center;gap:7px;flex-shrink:0;">
                              <span class="tka-mono" style="font-size:11px;font-weight:700;color:${outcomeColor};">${outcomeLabel}</span>
                              <i class="fa-solid fa-chevron-down" style="font-size:9px;color:#64748b;transform:${isOpen ? "rotate(180deg)" : "none"};transition:transform 0.16s;"></i>
                            </span>
                          </button>
                          ${
                            isOpen
                              ? `
                            <div style="padding:8px 11px;border-top:1px solid var(--tka-border);font-size:11px;color:#94a3b8;display:flex;align-items:center;justify-content:space-between;gap:8px;">
                              <span>vs <strong style="color:#e2e8f0;">${esc(opp?.name || "Rival")}</strong> · ${
                                  myRes && oppRes
                                    ? `${fmtScoreNum(myRes.totalBattleScore)} vs ${fmtScoreNum(oppRes.totalBattleScore)} PTS`
                                    : fmtMinutesLabel(h.goalMinutes || 0)
                                }</span>
                              <span class="tka-mono">${esc(code)}</span>
                            </div>
                          `
                              : ""
                          }
                        </div>
                      `;
                    })
                    .join("")
                : `<div style="font-size:12px;color:#64748b;text-align:center;padding:10px 0;">No completed matches</div>`
            }
          </div>

          ${
            history.length > 4
              ? `<button type="button" onclick="taskoraToggleFullHistory()" class="tka-btn tka-btn-ghost" style="width:100%;margin-top:10px;min-height:38px;font-size:12px;">
                  ${window.taskoraFullHistory ? "Show Less" : `Show All (${history.length})`}
                </button>`
              : ""
          }
        </div>
      </div>
    `;
  }

  function renderCreateView() {
    const isMini = createForm.mode === "minitasks";
    const goalQuick = [
      { label: "25m", val: 25, unit: "min" },
      { label: "50m", val: 50, unit: "min" },
      { label: "100m", val: 100, unit: "min" },
    ];
    const stakeQuick = [50, 100, 200];
    const deadlineQuick = [
      { label: "30m", val: 30, unit: "min" },
      { label: "2h", val: 2, unit: "hr" },
      { label: "12h", val: 12, unit: "hr" },
    ];
    const goalTotalMin = getCreateGoalMinutes();
    const deadlineTotalMin = getCreateDeadlineMinutes();

    return `
      <div class="tka-card">
        <div class="tka-mode-grid">
          <button
            type="button"
            class="tka-mode-card ${!isMini ? "active" : ""}"
            onclick="taskoraSetCreateMode('timer')"
          >
            <div style="display:flex;align-items:center;gap:8px;margin-bottom:5px;">
              <i class="fa-solid fa-stopwatch" style="color:var(--accent-primary);font-size:14px;"></i>
              <span style="font-size:13px;font-weight:800;color:#ffffff;">Focus Timer</span>
            </div>
            <div style="font-size:11px;color:#94a3b8;">First to finish timer wins · +${POINTS_PER_FOCUS_MIN} PTS/min</div>
          </button>

          <button
            type="button"
            class="tka-mode-card ${isMini ? "active" : ""}"
            onclick="taskoraSetCreateMode('minitasks')"
          >
            <div style="display:flex;align-items:center;gap:8px;margin-bottom:5px;">
              <i class="fa-solid fa-list-check" style="color:#22d3ee;font-size:14px;"></i>
              <span style="font-size:13px;font-weight:800;color:#ffffff;">Timer + Tasks</span>
            </div>
            <div style="font-size:11px;color:#94a3b8;">+${POINTS_PER_FOCUS_MIN} PTS/min · +${POINTS_PER_MINI_TASK}/task · +${FIRST_FINISH_BONUS_PTS} 1st finish</div>
          </button>
        </div>

        <div style="margin-bottom:14px;">
          <label class="tka-label" for="tkaCreateTitle">Battle Title</label>
          <input
            id="tkaCreateTitle"
            type="text"
            maxlength="40"
            value="${esc(createForm.title)}"
            oninput="taskoraUpdateCreateField('title', this.value, false)"
            placeholder="${isMini ? "Mini-Task Sprint" : "Focus Battle"}"
            class="tka-input"
          />
        </div>

        ${isMini ? renderTaskSelectorUI(createForm, "create") : ""}

        <div style="margin-bottom:14px;">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:7px;">
            <label class="tka-label" for="tkaCreateGoalInput" style="margin:0;">Focus Target</label>
            <span id="tkaGoalBadge" class="tka-mono" style="font-size:11.5px;font-weight:700;color:#c7d2fe;">${fmtMinutesLabel(goalTotalMin)}</span>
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
              class="tka-input tka-mono"
              style="flex:1;"
            />
            <div class="tka-unit-toggle">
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

        <div style="margin-bottom:14px;">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:7px;">
            <label class="tka-label" for="tkaCreateStakeInput" style="margin:0;">Stake</label>
            <span style="font-size:11px;color:#94a3b8;">Pool: <strong id="tkaPrizeBadge" class="tka-mono" style="color:#fbbf24;">${createForm.stake * 2} PTS</strong></span>
          </div>
          <input
            id="tkaCreateStakeInput"
            type="number"
            min="1"
            step="1"
            value="${createForm.stake}"
            oninput="taskoraUpdateCreateField('stake', this.value, false)"
            class="tka-input tka-mono"
          />
          <div class="tka-stake-grid" style="margin-top:8px;">
            ${stakeQuick
              .map(
                (pts) => `
              <button
                type="button"
                data-stake-preset="${pts}"
                class="tka-stake-pill tka-mono ${Number(createForm.stake) === pts ? "active" : ""}"
                onclick="taskoraUpdateCreateField('stake', ${pts}, true)"
              >${pts} pts</button>
            `
              )
              .join("")}
          </div>
        </div>

        <div style="margin-bottom:16px;">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:7px;">
            <label class="tka-label" for="tkaCreateDeadlineInput" style="margin:0;">Goal Period</label>
            <span id="tkaDeadlineBadge" class="tka-mono" style="font-size:11.5px;font-weight:700;color:#cbd5e1;">${fmtMinutesLabel(deadlineTotalMin)}</span>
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
              class="tka-input tka-mono"
              style="flex:1;"
            />
            <div class="tka-unit-toggle">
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

        <button id="tkaGenerateBattleBtn" type="button" class="tka-btn tka-btn-primary" style="width:100%;" onclick="createTaskoraChallenge()">
          <i class="fa-solid fa-fire"></i> Create Battle
        </button>
      </div>
    `;
  }

  function renderFindView() {
    const staleCutoff = nowMs() - 24 * 3600000;
    const rows = Object.entries(publicChallenges)
      .filter(([, ch]) => ch && ch.status === "open" && ch.createdBy !== uid && (!ch.createdAt || Number(ch.createdAt) >= staleCutoff))
      .sort((a, b) => (b[1].createdAt || 0) - (a[1].createdAt || 0));
    const isGrid = findLayout === "grid";

    return `
      <div class="tka-card">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:14px;">
          <div style="display:inline-flex;background:var(--tka-input-bg);border:1px solid var(--tka-border);border-radius:12px;padding:3px;">
            <button type="button" onclick="taskoraSetFindLayout('grid')" style="border:none;border-radius:9px;padding:5px 10px;font-size:11px;font-weight:700;cursor:pointer;background:${isGrid ? "var(--accent-primary)" : "transparent"};color:${isGrid ? "#ffffff" : "#94a3b8"};">
              <i class="fa-solid fa-grip"></i>
            </button>
            <button type="button" onclick="taskoraSetFindLayout('list')" style="border:none;border-radius:9px;padding:5px 10px;font-size:11px;font-weight:700;cursor:pointer;background:${!isGrid ? "var(--accent-primary)" : "transparent"};color:${!isGrid ? "#ffffff" : "#94a3b8"};">
              <i class="fa-solid fa-list"></i>
            </button>
          </div>
          <div style="display:flex;align-items:center;gap:6px;">
            <button type="button" onclick="taskoraRefreshPublicChallenges()" class="tka-icon-btn" style="width:34px;height:34px;" aria-label="Refresh">
              <i class="fa-solid fa-rotate" style="font-size:12px;"></i>
            </button>
            <button type="button" onclick="taskoraToggleDiagnostics()" class="tka-icon-btn" style="width:34px;height:34px;" aria-label="Diagnostics">
              <i class="fa-solid fa-gear" style="font-size:12px;"></i>
            </button>
          </div>
        </div>

        <div style="display:flex;align-items:center;gap:6px;background:var(--tka-input-bg);border:1px solid var(--tka-border);border-radius:16px;padding:4px 6px 4px 12px;margin-bottom:14px;">
          <i class="fa-solid fa-key" style="color:#64748b;font-size:12px;"></i>
          <input
            id="tkaQuickCodeInput"
            type="text"
            maxlength="6"
            value="${esc(joinInputCode)}"
            oninput="this.value=this.value.toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,6)"
            placeholder="Invite code"
            class="tka-mono"
            style="flex:1;background:transparent;border:none;color:#ffffff;font-size:13px;font-weight:700;letter-spacing:0.14em;outline:none;padding:8px 0;"
          />
          <button type="button" onclick="taskoraOpenJoinCode(document.getElementById('tkaQuickCodeInput').value)" class="tka-btn tka-btn-primary" style="min-height:34px;padding:6px 14px;font-size:12px;">
            Join
          </button>
        </div>

        ${
          diagOpen
            ? `
          <div class="tka-subcard" style="padding:12px;margin-bottom:14px;">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;">
              <span style="font-size:11px;font-weight:700;color:#cbd5e1;">Diagnostics</span>
              <button type="button" onclick="taskoraFirebaseCheck()" class="tka-btn tka-btn-ghost" style="min-height:30px;padding:4px 10px;font-size:11px;">Run</button>
            </div>
            <pre id="chDiagOut" class="hidden tka-mono" style="margin:0;white-space:pre-wrap;font-size:11px;color:#34d399;background:var(--tka-input-bg);padding:10px;border-radius:12px;border:1px solid var(--tka-border);"></pre>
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
                .map(([code, ch]) => {
                  const isMini = getBattleMode(ch) === "minitasks";
                  return `
                    <div class="tka-subcard" style="padding:14px;display:flex;flex-direction:column;justify-content:space-between;">
                      <div>
                        <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px;">
                          <div style="min-width:0;">
                            <span style="display:inline-block;font-size:10px;font-weight:700;padding:2px 8px;border-radius:999px;margin-bottom:5px;background:${
                              isMini ? "rgba(34,211,238,0.14);color:#67e8f9;" : "rgba(99,102,241,0.18);color:#c7d2fe;"
                            }">${isMini ? "Tasks + Timer" : "Focus Timer"}</span>
                            <div style="font-size:14px;font-weight:800;color:#ffffff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(ch.title || "Focus Battle")}</div>
                            <div style="font-size:11px;color:#94a3b8;margin-top:2px;">${esc(ch.creatorName || "Player")}</div>
                          </div>
                          <span class="tka-mono" style="font-size:10px;font-weight:700;color:#94a3b8;background:rgba(255,255,255,0.06);padding:3px 7px;border-radius:8px;">${esc(code)}</span>
                        </div>
                        <div style="margin-top:12px;display:flex;justify-content:space-between;font-size:12px;">
                          <span class="tka-mono" style="font-weight:700;color:#e2e8f0;">${fmtMinutesLabel(ch.goalMinutes || 0)}</span>
                          <span class="tka-mono" style="font-weight:700;color:#fbbf24;">${Number(ch.stake || 0)} pts</span>
                        </div>
                      </div>
                      <button type="button" class="tka-btn tka-btn-primary" style="width:100%;margin-top:12px;min-height:38px;" onclick="taskoraOpenJoinCode('${escJsAttr(code)}')">
                        Join
                      </button>
                    </div>
                  `;
                })
                .join("")}
            </div>
          `
              : `
            <div style="display:flex;flex-direction:column;gap:8px;">
              ${rows
                .map(([code, ch]) => {
                  const isMini = getBattleMode(ch) === "minitasks";
                  return `
                  <div class="tka-subcard" style="padding:12px 14px;display:flex;align-items:center;justify-content:space-between;gap:12px;">
                    <div style="display:flex;align-items:center;gap:11px;min-width:0;">
                      ${avatarHTML(ch.creatorName || "Host", "rival", "sm", { avatarId: ch.creatorAvatarId, avatarUrl: ch.creatorAvatarUrl, photoUrl: ch.creatorPhotoUrl })}
                      <div style="min-width:0;">
                        <div style="font-size:13.5px;font-weight:700;color:#ffffff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(ch.title || "Focus Battle")}</div>
                        <div style="font-size:11px;color:#94a3b8;margin-top:2px;display:flex;gap:7px;flex-wrap:wrap;">
                          <span>${esc(ch.creatorName || "Player")}</span>
                          <span>· ${isMini ? "Tasks + Timer" : "Focus Timer"}</span>
                          <span class="tka-mono" style="color:#fbbf24;font-weight:700;">· ${Number(ch.stake || 0)} pts</span>
                          <span>· ${fmtMinutesLabel(ch.goalMinutes || 0)}</span>
                        </div>
                      </div>
                    </div>
                    <button type="button" class="tka-btn tka-btn-primary" style="min-height:36px;padding:7px 15px;" onclick="taskoraOpenJoinCode('${escJsAttr(code)}')">
                      Join
                    </button>
                  </div>
                `;
                })
                .join("")}
            </div>
          `
            : `
          <div style="padding:26px 14px;text-align:center;">
            <div style="font-size:13px;font-weight:700;color:#cbd5e1;">No open battles right now</div>
            <button type="button" class="tka-btn tka-btn-primary" style="margin-top:12px;" onclick="taskoraSetArenaView('create')">
              Create Battle
            </button>
          </div>
        `
        }
      </div>
    `;
  }

  function renderJoinView() {
    const p = joinPreview;
    const codeVal = joinInputCode || p?.code || "";
    const myName = getMyDisplayName();
    const rivalName = p?.rivalName || "—";
    const isMini = p?.mode === "minitasks";

    return `
      <div class="tka-card">
        <div style="margin-bottom:14px;">
          <label class="tka-label" for="challengeJoinCode">Invite Code</label>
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
            <button type="button" class="tka-btn tka-btn-ghost" onclick="taskoraLookupJoinCode(document.getElementById('challengeJoinCode').value)" style="flex-shrink:0;">
              <i class="fa-solid fa-magnifying-glass"></i>
            </button>
          </div>
          ${joinLookupPending ? `<div style="font-size:11px;color:#a5b4fc;margin-top:6px;">Searching…</div>` : ""}
          ${joinLookupError ? `<div style="font-size:11px;color:#fb7185;margin-top:6px;">${esc(joinLookupError)}</div>` : ""}
        </div>

        <div class="tka-subcard" style="display:grid;grid-template-columns:repeat(3,1fr);text-align:center;padding:12px 8px;margin-bottom:16px;">
          <div>
            <div style="font-size:10px;font-weight:600;color:#94a3b8;">Stake</div>
            <div class="tka-mono" style="font-size:14px;font-weight:800;color:#fbbf24;margin-top:3px;">${p ? p.stake + " pts" : "--"}</div>
          </div>
          <div style="border-left:1px solid var(--tka-border);border-right:1px solid var(--tka-border);">
            <div style="font-size:10px;font-weight:600;color:#94a3b8;">Focus Target</div>
            <div class="tka-mono" style="font-size:14px;font-weight:800;color:#ffffff;margin-top:3px;">${p ? fmtMinutesLabel(p.goalMinutes) : "--"}</div>
          </div>
          <div>
            <div style="font-size:10px;font-weight:600;color:#94a3b8;">Goal Period</div>
            <div class="tka-mono" style="font-size:14px;font-weight:800;color:#ffffff;margin-top:3px;">${p ? fmtChallengeDeadline(p) : "--"}</div>
          </div>
        </div>

        ${isMini ? renderTaskSelectorUI(joinTaskForm, "join") : ""}

        <div style="display:flex;align-items:center;justify-content:center;gap:18px;margin:16px 0 18px;">
          <div style="display:flex;flex-direction:column;align-items:center;gap:6px;max-width:110px;">
            ${avatarHTML(myName, "", "lg", playerProfile)}
            <span style="font-size:12px;font-weight:700;color:#e2e8f0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%;">${esc(myName)}</span>
          </div>
          <div class="tka-vs-crest">VS</div>
          <div style="display:flex;flex-direction:column;align-items:center;gap:6px;max-width:110px;">
            ${avatarHTML(p ? rivalName : "?", "rival", "lg", { avatarId: p?.rivalAvatarId, avatarUrl: p?.rivalAvatarUrl, photoUrl: p?.rivalPhotoUrl })}
            <span style="font-size:12px;font-weight:700;color:#e2e8f0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%;">${esc(rivalName)}</span>
          </div>
        </div>

        <button
          id="tkaAcceptBattleBtn"
          type="button"
          class="tka-btn tka-btn-primary"
          style="width:100%;"
          onclick="joinTaskoraChallenge(document.getElementById('challengeJoinCode').value)"
        >
          Accept Battle${p ? ` (${p.stake} pts)` : ""}
        </button>
      </div>
    `;
  }

  function renderMatchView(ch) {
    const code = ch.code || activeCode;
    const members = Object.values(ch.members || {});
    const me = ch.members?.[uid];
    const opp = members.find((m) => m.uid !== uid);
    const goalMs = Number(ch.goalMinutes ?? ch.goal ?? 30) * 60000;
    const stakeValue = Number(ch.stake ?? 0);
    const isMini = getBattleMode(ch) === "minitasks";

    if (ch.status === "open") {
      return `
        <div class="tka-card" style="text-align:center;">
          <div style="display:flex;align-items:center;justify-content:center;gap:12px;margin-bottom:14px;">
            ${avatarHTML(me?.name || getMyDisplayName(), "", "", me || playerProfile)}
            <div style="text-align:left;">
              <div style="font-size:15px;font-weight:800;color:#ffffff;">${esc(ch.title || "Focus Battle")}</div>
              <div style="font-size:11.5px;color:#94a3b8;">${isMini ? "Timer + Tasks" : "Focus Timer"} · ${fmtMinutesLabel(ch.goalMinutes || 30)} · <span class="tka-mono" style="color:#fbbf24;font-weight:700;">${stakeValue * 2} PTS</span></div>
            </div>
          </div>

          <div style="display:flex;align-items:center;justify-content:center;gap:8px;flex-wrap:wrap;">
            <div class="tka-mono" style="padding:10px 16px;border-radius:14px;background:var(--tka-input-bg);border:1px solid var(--tka-border);font-size:20px;font-weight:800;letter-spacing:0.22em;color:#fbbf24;">
              ${esc(code)}
            </div>
            <button type="button" class="tka-btn tka-btn-primary" onclick="copyChallengeCode()">
              <i class="fa-regular fa-copy"></i> Copy Code
            </button>
          </div>

          <div class="tka-radar-wrap">
            <div class="tka-radar-dish">
              <div class="tka-radar-ring" style="inset:18px;"></div>
              <div class="tka-radar-ring" style="inset:42px;"></div>
              <div class="tka-radar-ring" style="inset:64px;"></div>
              <div class="tka-radar-sweep"></div>
              <span class="tka-radar-blip" style="top:34px;left:40px;background:#fbbf24;box-shadow:0 0 10px #fbbf24;"></span>
              <span class="tka-radar-blip" style="bottom:32px;left:54px;background:#22d3ee;box-shadow:0 0 10px #22d3ee;animation-delay:0.65s;"></span>
              <div style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;">
                <span style="width:10px;height:10px;border-radius:50%;background:var(--accent-primary);box-shadow:0 0 14px var(--accent-primary);"></span>
              </div>
            </div>
          </div>

          <div style="font-size:14px;font-weight:700;color:#e2e8f0;margin-bottom:16px;">Waiting for opponent…</div>

          ${
            ch.createdBy === uid
              ? `<button type="button" class="tka-btn tka-btn-outline-coral" style="width:100%;" onclick="taskoraLeaveChallenge('${escJsAttr(code)}')">
                  Cancel Battle
                </button>`
              : `<button type="button" class="tka-btn tka-btn-primary" style="width:100%;" onclick="taskoraOpenJoinCode('${escJsAttr(code)}')">
                  Join Battle (${stakeValue} pts)
                </button>`
          }
        </div>
      `;
    }

    if (ch.status === "ready") {
      return `
        <div class="tka-card" style="text-align:center;">
          <div style="font-size:18px;font-weight:800;color:#ffffff;">${esc(ch.title || "Focus Battle")}</div>
          <div class="tka-mono" style="font-size:11.5px;color:#94a3b8;margin-top:4px;">${fmt(goalMs)} · ${stakeValue * 2} PTS</div>

          <div style="display:flex;align-items:center;justify-content:center;gap:18px;margin:22px 0;">
            <div style="display:flex;flex-direction:column;align-items:center;gap:6px;">
              ${avatarHTML(me?.name || "You", "", "lg", me || playerProfile)}
              <span style="font-size:12px;font-weight:700;color:#ffffff;">${esc(me?.name || "You")}</span>
            </div>
            <div class="tka-vs-crest">VS</div>
            <div style="display:flex;flex-direction:column;align-items:center;gap:6px;">
              ${avatarHTML(opp?.name || "Rival", "rival", "lg", opp)}
              <span style="font-size:12px;font-weight:700;color:#ffffff;">${esc(opp?.name || "Rival")}</span>
            </div>
          </div>

          <div class="tka-subcard" style="padding:14px;margin-bottom:14px;">
            <div style="font-size:13px;font-weight:700;color:#fbbf24;">Starting Battle…</div>
          </div>

          ${
            me
              ? `<button type="button" class="tka-btn tka-btn-outline-coral" style="width:100%;" onclick="taskoraLeaveChallenge('${escJsAttr(code)}')">
                  Leave
                </button>`
              : ""
          }
        </div>
      `;
    }

    const isWin = ch.status === "completed" && ch.winnerUid === uid;
    const isDraw = ch.status === "draw";
    const isFailed = ch.status === "failed";
    const isCancelled = ch.status === "cancelled";
    const claimed = !!me?.payoutApplied;
    const amount = stakeValue * 2;

    return `
      <div class="tka-card" style="text-align:center;">
        <div style="font-size:26px;font-weight:800;color:${
          isWin ? "#34d399" : isDraw ? "#22d3ee" : isCancelled || isFailed ? "#fbbf24" : "#fb7185"
        };">
          ${isWin ? "Victory!" : isDraw ? "Draw!" : isCancelled ? "Cancelled" : isFailed ? "Expired" : "Defeat"}
        </div>

        <div style="margin:12px 0;">
          ${isWin ? trophySVG(78) : isDraw ? scaleDrawSVG(78) : isCancelled || isFailed ? hourglassSVG(74) : crossedSwordsSVG(78)}
        </div>

        ${
          !isCancelled && !isFailed
            ? `<div class="tka-mono" style="font-size:26px;font-weight:800;color:${
                isWin ? "#fbbf24" : isDraw ? "#22d3ee" : "#fb7185"
              };">
                ${isWin ? "+" + amount + " PTS" : isDraw ? "Refunded" : "−" + stakeValue + " PTS"}
              </div>`
            : ""
        }

        ${buildResultComparisonHTML(ch)}

        <div style="display:flex;flex-direction:column;gap:8px;margin-top:14px;">
          ${
            isWin && !claimed
              ? `<button type="button" class="tka-btn tka-btn-primary" style="width:100%;" onclick="taskoraClaimPrize()">
                  Claim ${amount} PTS
                </button>`
              : ""
          }
          <button type="button" class="tka-btn tka-btn-ghost" style="width:100%;" onclick="taskoraDeleteEnded('${escJsAttr(code)}')">
            Remove
          </button>
        </div>
      </div>
    `;
  }

  function buildResultComparisonHTML(ch) {
    if (!ch || !ch.results) return "";
    const meRes = ch.results[uid];
    const oppRes = Object.values(ch.results).find((r) => r && r.uid !== uid);
    if (!meRes || !oppRes) return "";
    const isMini = getBattleMode(ch) === "minitasks";

    const myScoreObj = computeBattleScore(
      meRes.validFocusMs,
      meRes.completedMiniTasksCount,
      isMini,
      !!meRes.finishedFirst
    );
    const oppScoreObj = computeBattleScore(
      oppRes.validFocusMs,
      oppRes.completedMiniTasksCount,
      isMini,
      !!oppRes.finishedFirst
    );
    const myTotal = meRes.totalBattleScore ?? myScoreObj.totalPoints;
    const oppTotal = oppRes.totalBattleScore ?? oppScoreObj.totalPoints;
    const myBonus = Number(meRes.speedBonus ?? myScoreObj.speedBonus ?? 0);
    const oppBonus = Number(oppRes.speedBonus ?? oppScoreObj.speedBonus ?? 0);

    return `
      <div class="tka-subcard" style="padding:11px;margin-top:10px;text-align:left;">
        <div style="font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;color:#94a3b8;margin-bottom:8px;text-align:center;">
          ${isMini ? "Total Battle Points Breakdown" : "First to Finish Focus Timer"}
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
          <div style="padding:10px;border-radius:14px;background:var(--tka-input-bg);border:1px solid var(--tka-border);">
            <div style="font-size:12px;font-weight:700;color:#ffffff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(meRes.name || "You")}</div>
            <div class="tka-mono" style="font-size:16px;font-weight:800;color:#fbbf24;margin-top:4px;">${fmtScoreNum(myTotal)} PTS</div>
            <div class="tka-mono" style="font-size:11px;color:#94a3b8;margin-top:4px;">Time: ${fmtFocusedMinutes(meRes.validFocusMs)} (+${fmtScoreNum(myScoreObj.focusPoints)})</div>
            ${
              isMini
                ? `<div class="tka-mono" style="font-size:11px;color:#6ee7b7;margin-top:2px;">Tasks: ${Number(meRes.completedMiniTasksCount || 0)} (+${myScoreObj.taskPoints})</div>`
                : ""
            }
            ${
              myBonus > 0
                ? `<div class="tka-mono" style="font-size:10.5px;color:#c7d2fe;margin-top:2px;">1st Finish: +${myBonus} PTS</div>`
                : ""
            }
          </div>

          <div style="padding:10px;border-radius:14px;background:var(--tka-input-bg);border:1px solid var(--tka-border);">
            <div style="font-size:12px;font-weight:700;color:#ffffff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(oppRes.name || "Rival")}</div>
            <div class="tka-mono" style="font-size:16px;font-weight:800;color:#38bdf8;margin-top:4px;">${fmtScoreNum(oppTotal)} PTS</div>
            <div class="tka-mono" style="font-size:11px;color:#94a3b8;margin-top:4px;">Time: ${fmtFocusedMinutes(oppRes.validFocusMs)} (+${fmtScoreNum(oppScoreObj.focusPoints)})</div>
            ${
              isMini
                ? `<div class="tka-mono" style="font-size:11px;color:#6ee7b7;margin-top:2px;">Tasks: ${Number(oppRes.completedMiniTasksCount || 0)} (+${oppScoreObj.taskPoints})</div>`
                : ""
            }
            ${
              oppBonus > 0
                ? `<div class="tka-mono" style="font-size:10.5px;color:#c7d2fe;margin-top:2px;">1st Finish: +${oppBonus} PTS</div>`
                : ""
            }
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
      bootFailedError,
      uid,
      playerName: playerProfile?.name || "",
      playerAvatarId: playerProfile?.avatarId || "",
      playerAvatarUrl: playerProfile?.avatarUrl || "",
      playerPhotoUrl: playerProfile?.photoUrl || "",
      regAvatarId: selectedRegAvatarId,
      rosterBatch: avatarShuffleBatch,
      points: points(),
      currentView,
      activeCode,
      findLayout,
      expandedHistoryCode,
      diagOpen,
      statusBannerMsg,
      joinInputCode,
      joinPreviewCode: joinPreview?.code || "",
      joinLookupPending,
      joinLookupError,
      openCustomDropdown,
      createMode: createForm.mode,
      createProj: createForm.projectId,
      createTask: createForm.mainTaskId,
      createMinis: createForm.selectedMiniTaskIds.join(","),
      joinProj: joinTaskForm.projectId,
      joinTask: joinTaskForm.mainTaskId,
      joinMinis: joinTaskForm.selectedMiniTaskIds.join(","),
      fullHist: !!window.taskoraFullHistory,
      mineKeys,
      pubKeys,
    });
  }

  function updateArenaHeaderTitle(activeCh) {
    const sub = $("tkaHeaderSub");
    const title = $("tkaHeaderTitle");
    if (!sub || !title) return;

    if (activeCh) {
      sub.textContent = "Focus Arena";
      title.textContent = activeCh.title || "Focus Battle";
    } else if (currentView === "create") {
      sub.textContent = "Focus Arena";
      title.textContent = "Create Battle";
    } else if (currentView === "find") {
      sub.textContent = "Focus Arena";
      title.textContent = "Join Battle";
    } else if (currentView === "join") {
      sub.textContent = "Join Battle";
      title.textContent = joinPreview?.title || "Battle Preview";
    } else {
      sub.textContent = "Taskora";
      title.textContent = "Focus Arena";
    }
  }

  function render(force = false) {
    ensureArenaOverlays();
    syncTaskoraThemeTokens();

    document.querySelectorAll(".ch-hero").forEach((el) => el.classList.add("tka-legacy-hidden"));
    const legacyEntry = $("challengeEntryPanel");
    if (legacyEntry) legacyEntry.classList.add("tka-legacy-hidden");

    const fullArena = $("tkaFullArena");
    const fullArenaBody = $("tkaFullArenaBody");
    const box = $("challengeLiveContent");
    if (box) box.classList.remove("hidden");

    if (!isChallengeOpen) {
      fullArena?.classList.remove("active");
      if (box) {
        box.innerHTML = `
          <div class="tka-card" style="text-align:center;margin-bottom:14px;">
            <div style="font-size:17px;font-weight:800;color:#ffffff;margin-bottom:6px;">Focus Battle Arena</div>
            <div style="font-size:12px;color:#94a3b8;margin-bottom:14px;">1v1 Focus Battles & Mini-Task Sprints</div>
            <button type="button" class="tka-btn tka-btn-primary" style="width:100%;" onclick="taskoraOpenChallenges()">
              <i class="fa-solid fa-fire"></i> Open Focus Arena
            </button>
          </div>
        `;
      }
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

    if (!uid) {
      updateArenaHeaderTitle(null);
      const html = `<div class="tka-root" style="flex:1;display:flex;align-items:center;justify-content:center;">${renderAuthRequiredView()}</div>`;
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
              <div style="font-size:11px;color:#94a3b8;">${esc(ch.creatorName || "Player")}</div>
            </div>
            <span class="tka-mono" style="font-size:11px;font-weight:700;color:#fbbf24;">${Number(ch.stake || 0)} pts</span>
          </div>
          <button type="button" class="tka-btn tka-btn-primary" style="width:100%;margin-top:10px;min-height:36px;" onclick="taskoraOpenJoinCode('${escJsAttr(code)}')">
            Join
          </button>
        </div>`
          )
          .join("")
      : '<div style="text-align:center;font-size:12px;color:#64748b;padding:12px;">No open battles</div>';
  }

  /* ==========================================================================
     NAVIGATION & NOTIFICATION HOOKS
     ========================================================================== */

  function elevateNotificationDrawer() {
    const selectors = [
      "#notifModal",
      "#notificationModal",
      "#notificationsModal",
      "#notificationsDrawer",
      ".notif-modal",
      ".notification-modal",
    ];
    selectors.forEach((sel) => {
      document.querySelectorAll(sel).forEach((el) => {
        el.style.zIndex = "10055";
        el.classList.remove("hidden");
      });
    });
  }

  window.taskoraOpenNotifications = () => {
    playTacticalSfx("click");
    elevateNotificationDrawer();
    if (typeof window.openNotifModal === "function") {
      window.openNotifModal();
    } else if (typeof window.openNotifications === "function") {
      window.openNotifications();
    } else if (typeof window.toggleNotifModal === "function") {
      window.toggleNotifModal();
    } else {
      const bellBtn = document.querySelector("#bellBtn, #notifBellBtn, [data-action='notifications']");
      if (bellBtn && typeof bellBtn.click === "function") {
        bellBtn.click();
      }
    }
    setTimeout(() => {
      elevateNotificationDrawer();
      syncNotificationBadge();
    }, 60);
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
    if (currentView === "create" || currentView === "find") {
      window.taskoraSetArenaView("lobby");
      return;
    }
    window.taskoraExitChallengeToMain();
  };

  window.taskoraExitChallengeToMain = () => {
    exitCooldownUntil = Date.now() + 900;
    isChallengeOpen = false;
    openCustomDropdown = null;
    $("tkaFullArena")?.classList.remove("active");
    $("battleTimerScreen")?.classList.remove("active");
    $("battleResultModal")?.classList.remove("active");
    $("tkaConfirmCancelModal")?.classList.remove("active");
    $("tkaErrorPopupModal")?.classList.remove("active");
    $("chPointsModal")?.classList.remove("active", "flex");
    $("taskoraNameEditModal")?.classList.remove("active", "flex");
    syncBodyScrollLock();

    if (typeof window.closeChallenges === "function") {
      try {
        window.closeChallenges();
      } catch (_) {}
    } else if (typeof window.taskoraCloseChallenges === "function") {
      try {
        window.taskoraCloseChallenges();
      } catch (_) {}
    } else if (typeof window.switchTab === "function") {
      try {
        window.switchTab("tasks");
      } catch (_) {}
    } else if (typeof window.showView === "function") {
      try {
        window.showView("main");
      } catch (_) {}
    } else {
      const hostBackBtn = document.querySelector(
        '#challengeSection button, #challengesSection button, #challengeView button, #challengesView button, #challengeModal button, [data-tab="tasks"], [data-view="tasks"], #navTasksBtn, #tasksTabBtn'
      );
      if (hostBackBtn && typeof hostBackBtn.click === "function") {
        try {
          hostBackBtn.click();
        } catch (_) {}
      }
    }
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
      syncTaskSelectionForm(createForm, true);
    }
    render(true);
  };

  window.taskoraSelectBattleProject = (prefix, projectId) => {
    const formObj = prefix === "join" ? joinTaskForm : createForm;
    formObj.projectId = String(projectId || "");
    formObj.mainTaskId = "";
    formObj.selectedMiniTaskIds = [];
    openCustomDropdown = null;
    syncTaskSelectionForm(formObj, true);
    render(true);
  };
  window.taskoraSelectBattleProject_create = (projectId) => window.taskoraSelectBattleProject("create", projectId);
  window.taskoraSelectBattleProject_join = (projectId) => window.taskoraSelectBattleProject("join", projectId);

  window.taskoraSelectBattleMainTask = (prefix, mainTaskId) => {
    const formObj = prefix === "join" ? joinTaskForm : createForm;
    formObj.mainTaskId = String(mainTaskId || "");
    formObj.selectedMiniTaskIds = [];
    openCustomDropdown = null;
    syncTaskSelectionForm(formObj, true);
    render(true);
  };
  window.taskoraSelectBattleMainTask_create = (mainTaskId) => window.taskoraSelectBattleMainTask("create", mainTaskId);
  window.taskoraSelectBattleMainTask_join = (mainTaskId) => window.taskoraSelectBattleMainTask("join", mainTaskId);

  window.taskoraToggleBattleMiniTask = (prefix, miniTaskId) => {
    const formObj = prefix === "join" ? joinTaskForm : createForm;
    const id = String(miniTaskId || "");
    const setIds = new Set(formObj.selectedMiniTaskIds || []);
    if (setIds.has(id)) setIds.delete(id);
    else setIds.add(id);
    formObj.selectedMiniTaskIds = Array.from(setIds);
    render(true);
  };

  window.taskoraSelectAllMiniTasks = (prefix) => {
    const formObj = prefix === "join" ? joinTaskForm : createForm;
    const { availableMiniTasks } = syncTaskSelectionForm(formObj, false);
    if ((formObj.selectedMiniTaskIds || []).length === availableMiniTasks.length) {
      formObj.selectedMiniTaskIds = [];
    } else {
      formObj.selectedMiniTaskIds = availableMiniTasks.map((m) => m.id);
    }
    render(true);
  };

  window.taskoraSetFindLayout = (layout) => {
    findLayout = layout === "list" ? "list" : "grid";
    render(true);
  };

  window.taskoraToggleHistoryRow = (code) => {
    expandedHistoryCode = expandedHistoryCode === code ? null : code;
    render(true);
  };

  window.taskoraToggleDiagnostics = () => {
    diagOpen = !diagOpen;
    render(true);
  };

  window.taskoraClearStatus = () => setStatusMessage("");

  window.taskoraUpdateCreateField = (field, value, shouldRender = false) => {
    if (field === "title") {
      createForm.title = String(value ?? "").slice(0, 40);
    } else if (field === "goalValue") {
      createForm.goalValue = Math.max(1, Math.min(1440, Math.round(Number(value) || 1)));
      const badge = $("tkaGoalBadge");
      if (badge) badge.textContent = fmtMinutesLabel(getCreateGoalMinutes());
      document.querySelectorAll("[data-goal-quick]").forEach((btn) => {
        btn.classList.toggle("active", btn.getAttribute("data-goal-quick") === `${createForm.goalValue}-${createForm.goalUnit}`);
      });
    } else if (field === "stake") {
      createForm.stake = Math.max(1, Math.round(Number(value) || 1));
      const inp = $("tkaCreateStakeInput");
      if (inp && shouldRender) inp.value = String(createForm.stake);
      const badge = $("tkaPrizeBadge");
      if (badge) badge.textContent = createForm.stake * 2 + " PTS";
      document.querySelectorAll("[data-stake-preset]").forEach((btn) => {
        btn.classList.toggle("active", Number(btn.getAttribute("data-stake-preset")) === createForm.stake);
      });
    } else if (field === "deadlineValue") {
      createForm.deadlineValue = Math.max(1, Math.min(1440, Math.round(Number(value) || 1)));
      const badge = $("tkaDeadlineBadge");
      if (badge) badge.textContent = fmtMinutesLabel(getCreateDeadlineMinutes());
      document.querySelectorAll("[data-deadline-quick]").forEach((btn) => {
        btn.classList.toggle("active", btn.getAttribute("data-deadline-quick") === `${createForm.deadlineValue}-${createForm.deadlineUnit}`);
      });
    }
    if (shouldRender) render(true);
  };

  window.taskoraSetCreateUnit = (field, unit) => {
    if (field === "goalUnit") {
      createForm.goalUnit = unit === "hr" ? "hr" : "min";
      if (createForm.goalUnit === "hr" && createForm.goalValue > 24) createForm.goalValue = 1;
      if (createForm.goalUnit === "min" && createForm.goalValue < 5) createForm.goalValue = 30;
    } else if (field === "deadlineUnit") {
      createForm.deadlineUnit = unit === "hr" ? "hr" : "min";
      if (createForm.deadlineUnit === "hr" && createForm.deadlineValue > 168) createForm.deadlineValue = 6;
      if (createForm.deadlineUnit === "min" && createForm.deadlineValue < 15) createForm.deadlineValue = 60;
    }
    render(true);
  };

  window.taskoraQuickSetGoal = (val, unit) => {
    createForm.goalValue = val;
    createForm.goalUnit = unit;
    render(true);
  };

  window.taskoraQuickSetDeadline = (val, unit) => {
    createForm.deadlineValue = val;
    createForm.deadlineUnit = unit;
    render(true);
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

  window.taskoraOpenJoinCode = async (code) => {
    const clean = String(code || "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
    joinInputCode = clean;
    joinPreview = null;
    joinLookupError = "";
    currentView = "join";
    render(true);
    if (clean.length === 6) {
      await window.taskoraLookupJoinCode(clean);
    }
  };

  window.taskoraLookupJoinCode = async (rawCode) => {
    const code = String(rawCode || "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
    joinInputCode = code;
    if (code.length < 4) {
      joinLookupError = "Enter a valid 6-character code.";
      render(true);
      return;
    }
    if (!fbReady || !uid) {
      joinLookupError = "Connecting to Arena…";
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
        joinLookupError = "Challenge code not found.";
      } else {
        const ch = snap.val();
        const members = Object.values(ch.members || {});
        const creator = ch.members?.[ch.createdBy] || members[0];
        joinPreview = {
          code,
          mode: getBattleMode(ch),
          title: ch.title || "Focus Battle",
          stake: Number(ch.stake || 0),
          goalMinutes: Number(ch.goalMinutes || 30),
          deadlineMinutes: Number(ch.deadlineMinutes || 0),
          deadlineHours: Number(ch.deadlineHours || 1),
          status: ch.status,
          rivalName: creator?.name || ch.creatorName || "Host",
          rivalAvatarId: creator?.avatarId || ch.creatorAvatarId || "",
          rivalAvatarUrl: creator?.avatarUrl || ch.creatorAvatarUrl || "",
          rivalPhotoUrl: creator?.photoUrl || ch.creatorPhotoUrl || "",
        };
        if (joinPreview.mode === "minitasks") {
          syncTaskSelectionForm(joinTaskForm, true);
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

  window.taskoraRefreshPublicChallenges = async () => {
    if (!fbReady || !uid) return;
    try {
      const snap = await get(ref(db, "publicChallenges"));
      publicChallenges = snap.val() || {};
      render(true);
      notifyToast("Refreshed", "info");
    } catch (e) {
      showError("Refresh failed: " + permHint(e));
    }
  };

  /* ==========================================================================
     MATCHMAKING ACTIONS (CREATE / JOIN / CANCEL)
     ========================================================================== */

  window.createTaskoraChallenge = async () => {
    if (!fbReady || !uid) return showError("Connecting to Arena…");
    if (!playerProfile?.name) {
      currentView = "lobby";
      render(true);
      return;
    }
    const mode = createForm.mode === "minitasks" ? "minitasks" : "timer";
    const title = safe(createForm.title || (mode === "minitasks" ? "Mini-Task Sprint" : "Focus Battle"));
    const goalMinutes = getCreateGoalMinutes();
    const stake = Math.max(1, Number(createForm.stake) || 100);
    const deadlineMinutes = getCreateDeadlineMinutes();
    const deadlineHours = Math.max(0.05, Math.round((deadlineMinutes / 60) * 100) / 100);
    const creatorName = getMyDisplayName();

    let privateSelectionPayload = null;
    if (mode === "minitasks") {
      try {
        privateSelectionPayload = buildPrivateSelectionPayload(createForm);
      } catch (e) {
        return showError(e.message, "Task Required");
      }
    }

    if (points() < stake) {
      window.taskoraShowPointsError("Need " + stake + " points to create this battle.", points(), stake);
      return;
    }

    const genBtn = $("tkaGenerateBattleBtn");
    if (genBtn) genBtn.disabled = true;

    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let code = "";
    try {
      for (let i = 0; i < 6; i++) code += chars[Math.floor(Math.random() * chars.length)];
      const now = nowMs();
      const data = {
        code,
        mode,
        title,
        creatorName,
        creatorAvatarId: playerProfile?.avatarId || "",
        creatorAvatarUrl: playerProfile?.avatarUrl || "",
        creatorPhotoUrl: playerProfile?.photoUrl || "",
        createdBy: uid,
        createdAt: now,
        goalMinutes,
        stake,
        deadlineMinutes,
        deadlineHours,
        status: "open",
        members: {
          [uid]: {
            uid,
            name: creatorName,
            avatarId: playerProfile?.avatarId || "",
            avatarUrl: playerProfile?.avatarUrl || "",
            photoUrl: playerProfile?.photoUrl || "",
            stage: "waiting",
            elapsedMs: 0,
            runningSince: null,
            stakePaid: false,
            payoutApplied: false,
            completedMiniTasksCount: 0,
            selectedMiniTasksCount: privateSelectionPayload ? privateSelectionPayload.selectedCount : 0,
            battleScore: 0,
          },
        },
      };

      await set(ref(db, "challenges/" + code), data);
      if (privateSelectionPayload) {
        await set(ref(db, "challenges/" + code + "/privateSelections/" + uid), privateSelectionPayload);
        myPrivateSelections[code] = privateSelectionPayload;
      }

      set(ref(db, "publicChallenges/" + code), {
        code,
        mode,
        title,
        creatorName,
        creatorAvatarId: playerProfile?.avatarId || "",
        creatorAvatarUrl: playerProfile?.avatarUrl || "",
        creatorPhotoUrl: playerProfile?.photoUrl || "",
        createdBy: uid,
        createdAt: now,
        goalMinutes,
        stake,
        deadlineMinutes,
        deadlineHours,
        status: "open",
      }).catch((e) => console.warn("[Taskora publicChallenges]", permHint(e)));

      await indexCode(code);
      activeCode = code;
      currentView = "match";
      await watchCode(code);
      render(true);
    } catch (e) {
      showError("Could not create battle: " + permHint(e));
    } finally {
      if (genBtn) genBtn.disabled = false;
    }
  };

  window.joinTaskoraChallenge = async (codeArg) => {
    if (!fbReady || !uid) return showError("Connecting to Arena…");
    if (!playerProfile?.name) {
      currentView = "lobby";
      render(true);
      return;
    }
    const code = String(codeArg || $("challengeJoinCode")?.value || joinInputCode || "")
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, "")
      .slice(0, 6);
    if (code.length < 4) return showError("Enter a valid 6-character code.");

    const joinBtn = $("tkaAcceptBattleBtn");
    if (joinBtn) joinBtn.disabled = true;

    try {
      const snap = await get(ref(db, "challenges/" + code));
      if (!snap.exists()) return showError("Challenge code not found.");
      const ch = snap.val();
      const mode = getBattleMode(ch);

      let privateSelectionPayload = null;
      if (mode === "minitasks") {
        try {
          privateSelectionPayload = buildPrivateSelectionPayload(joinTaskForm);
        } catch (e) {
          return showError(e.message, "Task Required");
        }
      }

      if (ch.members && ch.members[uid]) {
        await indexCode(code);
        activeCode = code;
        currentView = "match";
        autoOpenTimerCode = code;
        await watchCode(code);
        render(true);
        return;
      }
      if (ch.status !== "open") return showError("Challenge is already " + ch.status + ".");
      if (Object.keys(ch.members || {}).length >= 2) return showError("Challenge is full.");
      if (points() < Number(ch.stake)) {
        window.taskoraShowPointsError("Need " + ch.stake + " points to join.", points(), ch.stake);
        return;
      }

      const memberObj = {
        uid,
        name: getMyDisplayName(),
        avatarId: playerProfile?.avatarId || "",
        avatarUrl: playerProfile?.avatarUrl || "",
        photoUrl: playerProfile?.photoUrl || "",
        stage: "waiting",
        elapsedMs: 0,
        runningSince: null,
        stakePaid: false,
        payoutApplied: false,
        completedMiniTasksCount: 0,
        selectedMiniTasksCount: privateSelectionPayload ? privateSelectionPayload.selectedCount : 0,
        battleScore: 0,
      };

      const tx = await runTransaction(ref(db, "challenges/" + code), (cur) => {
        if (cur === null) {
          cur = JSON.parse(JSON.stringify(ch));
        }
        if (cur.status !== "open") return;
        cur.members = cur.members || {};
        if (cur.members[uid] || Object.keys(cur.members).length >= 2) return;
        cur.members[uid] = memberObj;
        cur.status = "ready";
        return cur;
      });

      if (!tx.committed) {
        return showError("Someone else just joined this battle.");
      }

      if (privateSelectionPayload) {
        await set(ref(db, "challenges/" + code + "/privateSelections/" + uid), privateSelectionPayload);
        myPrivateSelections[code] = privateSelectionPayload;
      }

      remove(ref(db, "publicChallenges/" + code)).catch(() => {});
      await indexCode(code);
      activeCode = code;
      currentView = "match";
      autoOpenTimerCode = code;
      await watchCode(code);
      render(true);
    } catch (e) {
      showError("Could not join battle: " + permHint(e));
    } finally {
      if (joinBtn) joinBtn.disabled = false;
    }
  };

  window.copyChallengeCode = async () => {
    if (!activeCode) return;
    await copyTextSafe(activeCode, "Code copied: " + activeCode);
  };

  window.copyChallengeInvite = async () => {
    const ch = allChallenges[activeCode];
    if (!ch) return;
    const text = `Taskora Focus Battle · ${ch.title || "Focus Battle"} (${fmtMinutesLabel(ch.goalMinutes || 30)}, ${ch.stake} pts) · Code: ${activeCode}`;
    if (navigator.share) {
      try {
        await navigator.share({ title: "Taskora Focus Battle", text });
        return;
      } catch (_) {}
    }
    await copyTextSafe(text, "Invite copied");
  };

  window.startTaskoraChallenge = async () => {
    if (!fbReady || !uid) return;
    const ch = allChallenges[activeCode];
    if (!ch || ch.status !== "ready") return;
    const members = Object.values(ch.members || {});
    if (members.length < 2) return;
    if (!members.every((m) => m.stakePaid === true)) return;
    await autoStartReadyChallenge(activeCode);
  };

  /* ==========================================================================
     REAL-TIME POMODORO BATTLE ENGINE (100% SELF-CONTAINED + HOST SYNC)
     ========================================================================== */

  function getBattlePomodoroState(code, ch, me) {
    const defaults = getPomoDefaults();
    const goalMin = Math.max(1, Number(ch?.goalMinutes ?? ch?.goal ?? defaults.work));
    const workMin = Math.min(Math.max(1, Number(defaults.work) || 25), goalMin);
    const shortMin = Math.max(1, Number(defaults.short) || 5);
    const longMin = Math.max(1, Number(defaults.long) || 15);
    const every = Math.max(1, Number(defaults.every) || 4);

    if (!battlePomodoroState[code]) {
      const serverRunning = !!(me?.stage === "in_progress" && me?.runningSince && !me?.finishedAt);
      const initialPhaseTotalMs = workMin * 60000;
      const initialElapsed = Math.max(0, Number(me?.elapsedMs || 0)) % Math.max(1, initialPhaseTotalMs);
      battlePomodoroState[code] = {
        phase: "work", // 'work' | 'short' | 'long'
        sessionNum: 1,
        workMin,
        shortMin,
        longMin,
        every,
        phaseElapsedMs: initialElapsed,
        phaseStartedAt: serverRunning ? Number(me.runningSince) : null,
        localRunning: serverRunning,
        explicitlyPaused: !serverRunning,
        optimisticElapsedMs: Math.max(0, Number(me?.elapsedMs || 0)),
        optimisticRunningSince: serverRunning ? Number(me.runningSince) : null,
      };
    }

    const p = battlePomodoroState[code];
    p.workMin = workMin;
    p.shortMin = shortMin;
    p.longMin = longMin;
    p.every = every;

    if (
      !p.explicitlyPaused &&
      p.phase === "work" &&
      !p.localRunning &&
      me?.stage === "in_progress" &&
      me?.runningSince &&
      !me?.finishedAt
    ) {
      p.localRunning = true;
      p.phaseStartedAt = Number(me.runningSince);
      p.optimisticRunningSince = Number(me.runningSince);
    }

    if (me?.finishedAt) {
      p.localRunning = false;
      p.phaseStartedAt = null;
      p.optimisticRunningSince = null;
    }

    return p;
  }

  function getPhaseTotalMs(p) {
    if (p.phase === "short") return p.shortMin * 60000;
    if (p.phase === "long") return p.longMin * 60000;
    return p.workMin * 60000;
  }

  window.taskoraEnsureBattlePomodoro = (ch, me) => {
    const app = state();
    if (!app) return null;
    const id = "__taskora_battle__" + ch.code;
    const defaults = getPomoDefaults();
    const effWork = getEffectiveWorkMinutes(ch, null);
    app.tasks = app.tasks || [];
    let t = app.tasks.find((x) => x.id === id);
    if (!t) {
      t = {
        id,
        title: "Focus Battle: " + (ch.title || ch.code),
        category: "work",
        priority: "high",
        completed: false,
        focus: {
          workMin: effWork,
          shortMin: defaults.short,
          longMin: defaults.long,
          every: defaults.every,
          cycles: 0,
        },
      };
      app.tasks.push(t);
      save();
    } else if (t.focus) {
      t.focus.workMin = effWork;
      t.focus.shortMin = defaults.short;
      t.focus.longMin = defaults.long;
      t.focus.every = defaults.every;
    }
    return t;
  };

  window.taskoraOpenBattleTimer = () => {
    const ch = allChallenges[activeCode];
    const me = ch?.members?.[uid];
    if (!ch || !me) return;
    ensureArenaOverlays();
    isChallengeOpen = true;
    window.taskoraEnsureBattlePomodoro(ch, me);
    getBattlePomodoroState(activeCode, ch, me);
    $("tkaFullArena")?.classList.add("active");
    $("battleTimerScreen")?.classList.add("active");
    updateBattleTimerUI();
    syncBodyScrollLock();
  };

  window.taskoraCloseBattleTimer = () => {
    $("battleTimerScreen")?.classList.remove("active");
    syncBodyScrollLock();
  };

  window.taskoraToggleBattleTimer = async () => {
    const ch = allChallenges[activeCode];
    const me = ch?.members?.[uid];
    if (!fbReady || !uid || !ch || ch.status !== "active" || !me || me.finishedAt) return;

    const code = activeCode;
    const task = window.taskoraEnsureBattlePomodoro(ch, me);
    const p = getBattlePomodoroState(code, ch, me);
    const now = nowMs();

    if (p.localRunning) {
      // PAUSE
      playTacticalSfx("pause");
      const deltaMs = p.phaseStartedAt ? Math.max(0, now - p.phaseStartedAt) : 0;
      p.phaseElapsedMs += deltaMs;
      p.phaseStartedAt = null;
      p.localRunning = false;
      p.explicitlyPaused = true;

      if (p.phase === "work") {
        const addedWork = p.optimisticRunningSince ? Math.max(0, now - p.optimisticRunningSince) : deltaMs;
        p.optimisticElapsedMs = Math.max(Number(me.elapsedMs || 0), p.optimisticElapsedMs) + addedWork;
        p.optimisticRunningSince = null;
      }

      if (typeof window.pauseFocusTimer === "function") {
        try {
          window.pauseFocusTimer();
        } catch (_) {}
      }

      updateBattleTimerUI();

      try {
        await runTransaction(ref(db, "challenges/" + code + "/members/" + uid), (cur) => {
          if (cur === null && me) cur = JSON.parse(JSON.stringify(me));
          if (!cur || cur.finishedAt) return;
          if (cur.runningSince) {
            cur.elapsedMs = Number(cur.elapsedMs || 0) + Math.max(0, nowMs() - Number(cur.runningSince));
            cur.runningSince = null;
          }
          cur.stage = "in_progress";
          return cur;
        });
      } catch (e) {
        console.warn("[Taskora pause]", e);
      }
    } else {
      // START / RESUME
      playTacticalSfx("engage");
      p.localRunning = true;
      p.explicitlyPaused = false;
      p.phaseStartedAt = now;

      if (p.phase === "work") {
        p.optimisticElapsedMs = Math.max(Number(me.elapsedMs || 0), p.optimisticElapsedMs || 0);
        p.optimisticRunningSince = now;
      }

      if (task && typeof window.startFocusTimer === "function") {
        try {
          window.startFocusTimer(task.id);
        } catch (_) {}
      }

      updateBattleTimerUI();

      if (p.phase === "work") {
        try {
          await runTransaction(ref(db, "challenges/" + code + "/members/" + uid), (cur) => {
            if (cur === null && me) cur = JSON.parse(JSON.stringify(me));
            if (!cur || cur.finishedAt) return;
            cur.stage = "in_progress";
            if (!cur.runningSince) cur.runningSince = nowMs();
            return cur;
          });
        } catch (e) {
          console.warn("[Taskora resume]", e);
        }
      }
    }
  };

  window.taskoraBattleSkip = async () => {
    const ch = allChallenges[activeCode];
    const me = ch?.members?.[uid];
    if (!ch || !me || me.finishedAt) return;
    playTacticalSfx("click");

    const code = activeCode;
    const p = getBattlePomodoroState(code, ch, me);
    const now = nowMs();

    if (p.localRunning && p.phase === "work") {
      const addedWork = p.optimisticRunningSince ? Math.max(0, now - p.optimisticRunningSince) : 0;
      p.optimisticElapsedMs = Math.max(Number(me.elapsedMs || 0), p.optimisticElapsedMs || 0) + addedWork;
      p.optimisticRunningSince = null;

      try {
        await runTransaction(ref(db, "challenges/" + code + "/members/" + uid), (cur) => {
          if (cur === null && me) cur = JSON.parse(JSON.stringify(me));
          if (!cur || cur.finishedAt) return;
          if (cur.runningSince) {
            cur.elapsedMs = Number(cur.elapsedMs || 0) + Math.max(0, nowMs() - Number(cur.runningSince));
            cur.runningSince = null;
          }
          cur.stage = "in_progress";
          return cur;
        });
      } catch (_) {}
    }

    if (p.phase === "work") {
      p.phase = p.sessionNum % p.every === 0 ? "long" : "short";
    } else {
      p.phase = "work";
      p.sessionNum += 1;
    }
    p.phaseElapsedMs = 0;
    p.phaseStartedAt = p.localRunning ? now : null;
    p.optimisticRunningSince = p.localRunning && p.phase === "work" ? now : null;

    if (typeof window.skipFocusPhase === "function") {
      try {
        window.skipFocusPhase();
      } catch (_) {}
    }
    updateBattleTimerUI();
  };

  window.taskoraBattleRestart = () => {
    const ch = allChallenges[activeCode];
    const me = ch?.members?.[uid];
    if (!ch || !me || me.finishedAt) return;
    playTacticalSfx("click");

    const code = activeCode;
    const p = getBattlePomodoroState(code, ch, me);
    const now = nowMs();
    p.phaseElapsedMs = 0;
    p.phaseStartedAt = p.localRunning ? now : null;

    if (typeof window.restartFocusSection === "function") {
      try {
        window.restartFocusSection();
      } catch (_) {}
    }
    updateBattleTimerUI();
  };

  window.taskoraToggleInBattleMiniTask = async (miniTaskId) => {
    const code = activeCode;
    const ch = allChallenges[code];
    const me = ch?.members?.[uid];
    const priv = myPrivateSelections[code];
    if (!fbReady || !uid || !ch || ch.status !== "active" || !me || !priv || !Array.isArray(priv.miniTasks)) return;

    const goalMs = Number(ch.goalMinutes || 30) * 60000;
    const p = getBattlePomodoroState(code, ch, me);
    const validElapsedMs = me.finishedAt
      ? goalMs
      : Math.min(
          goalMs,
          Math.max(Number(me.elapsedMs || 0), Number(p?.optimisticElapsedMs || 0)) +
            (p?.localRunning && p?.phase === "work" && p?.optimisticRunningSince
              ? Math.max(0, nowMs() - Number(p.optimisticRunningSince))
              : 0)
        );

    let toggledTo = false;
    const updatedTasks = priv.miniTasks.map((mt) => {
      if (String(mt.id) === String(miniTaskId)) {
        toggledTo = !mt.completed;
        return {
          ...mt,
          completed: toggledTo,
          completedAt: toggledTo ? nowMs() : null,
        };
      }
      return mt;
    });

    if (toggledTo) {
      playTacticalSfx("task");
    } else {
      playTacticalSfx("pause");
    }

    const uniqueCompletedIds = new Set(updatedTasks.filter((mt) => mt.completed).map((mt) => String(mt.id)));
    const completedCount = uniqueCompletedIds.size;
    const scoreBreakdown = computeBattleScore(validElapsedMs, completedCount, true, false);

    myPrivateSelections[code] = {
      ...priv,
      miniTasks: updatedTasks,
      completedCount,
      miniTaskScore: scoreBreakdown.taskPoints,
    };

    syncMiniTaskCompletionToMainTaskora(priv.mainTaskId, miniTaskId, toggledTo);
    updateBattleTimerUI();

    try {
      await update(ref(db, "challenges/" + code + "/privateSelections/" + uid), {
        miniTasks: updatedTasks,
        completedCount,
        miniTaskScore: scoreBreakdown.taskPoints,
      });
      await update(ref(db, "challenges/" + code + "/members/" + uid), {
        completedMiniTasksCount: completedCount,
        battleScore: scoreBreakdown.totalPoints,
      });
    } catch (e) {
      showError("Sync error: " + permHint(e));
    }
  };

  window.taskoraBattlePomodoroGoalComplete = async (code) => {
    if (!fbReady || !uid) return;
    const ch = allChallenges[code];
    const me = ch?.members?.[uid];
    if (!ch || ch.status !== "active" || !me || me.finishedAt) return;
    const goalMs = Number(ch.goalMinutes || 30) * 60000;
    const mode = getBattleMode(ch);
    const p = getBattlePomodoroState(code, ch, me);
    const now = nowMs();

    const baseElapsed = Math.max(Number(me.elapsedMs || 0), Number(p?.optimisticElapsedMs || 0));
    const runStart = p?.explicitlyPaused ? null : p?.optimisticRunningSince || me.runningSince;
    const actualElapsedMs = Math.min(
      goalMs,
      baseElapsed + (runStart ? Math.max(0, now - Number(runStart)) : 0)
    );

    // Only finish the battle if the full focus target (goalMs) has actually been reached!
    if (actualElapsedMs < goalMs - 1000) {
      if (p && p.phase === "work") {
        p.phase = p.sessionNum % p.every === 0 ? "long" : "short";
        p.phaseElapsedMs = 0;
        p.phaseStartedAt = p.localRunning ? now : null;
        p.optimisticElapsedMs = actualElapsedMs;
        p.optimisticRunningSince = null;
        playTacticalSfx("task");
        notifyToast("Focus cycle complete — Break started!", "success");
      }
      updateBattleTimerUI();
      return;
    }

    const scoreObj = computeBattleScore(
      goalMs,
      Number(me.completedMiniTasksCount || 0),
      mode === "minitasks",
      false
    );
    try {
      await runTransaction(ref(db, "challenges/" + code + "/members/" + uid), (cur) => {
        if (cur === null && me) cur = JSON.parse(JSON.stringify(me));
        if (!cur || cur.finishedAt) return;
        cur.elapsedMs = goalMs;
        cur.runningSince = null;
        cur.finishedAt = nowMs();
        cur.stage = "completed";
        cur.battleScore = scoreObj.totalPoints;
        return cur;
      });
      await checkBattleCompletionOrDeadline(code, allChallenges[code]);
    } catch (e) {
      showError("Could not finish battle: " + permHint(e));
    }
  };

  function updateBattleTimerUI() {
    const ch = allChallenges[activeCode];
    const screen = $("battleTimerScreen");
    if (!ch || !screen) return;

    const sfxBtn = $("battleSfxToggleBtn");
    if (sfxBtn) {
      sfxBtn.innerHTML = `<i class="fa-solid ${battleSoundEnabled ? "fa-volume-high" : "fa-volume-xmark"}" style="font-size:12px;"></i>`;
      sfxBtn.style.color = battleSoundEnabled ? "#a5b4fc" : "#64748b";
    }

    if (ch.status !== "active") {
      screen.classList.remove("active");
      syncBodyScrollLock();
      return;
    }

    const me = ch.members?.[uid];
    const opp = Object.values(ch.members || {}).find((m) => m.uid !== uid);
    if (!me) return;

    const mode = getBattleMode(ch);
    const isMini = mode === "minitasks";
    const goalMs = Number(ch.goalMinutes ?? ch.goal ?? 30) * 60000;
    const now = nowMs();
    const p = getBattlePomodoroState(activeCode, ch, me);

    const phaseTotalMs = getPhaseTotalMs(p);
    let currentPhaseElapsedMs = p.phaseElapsedMs + (p.localRunning && p.phaseStartedAt ? Math.max(0, now - p.phaseStartedAt) : 0);

    const baseElapsed = Math.max(Number(me.elapsedMs || 0), Number(p.optimisticElapsedMs || 0));
    const activeWorkStart =
      p.localRunning && p.phase === "work" && p.optimisticRunningSince
        ? p.optimisticRunningSince
        : !p.explicitlyPaused && me.runningSince
        ? me.runningSince
        : null;
    const myElapsed = me.finishedAt
      ? goalMs
      : Math.min(goalMs, baseElapsed + (activeWorkStart ? Math.max(0, now - Number(activeWorkStart)) : 0));

    if (myElapsed >= goalMs) {
      p.localRunning = false;
      p.phaseStartedAt = null;
      p.optimisticRunningSince = null;
      p.optimisticElapsedMs = goalMs;
    }

    if (p.localRunning && currentPhaseElapsedMs >= phaseTotalMs && myElapsed < goalMs) {
      if (p.phase === "work") {
        p.optimisticElapsedMs = myElapsed;
        p.optimisticRunningSince = null;
        p.phase = p.sessionNum % p.every === 0 ? "long" : "short";
        playTacticalSfx("task");
        notifyToast("Focus cycle complete — Break started", "success");
        runTransaction(ref(db, "challenges/" + activeCode + "/members/" + uid), (cur) => {
          if (cur === null && me) cur = JSON.parse(JSON.stringify(me));
          if (!cur || cur.finishedAt) return;
          if (cur.runningSince) {
            cur.elapsedMs = Math.min(goalMs, Number(cur.elapsedMs || 0) + Math.max(0, nowMs() - Number(cur.runningSince)));
            cur.runningSince = null;
          }
          cur.stage = "in_progress";
          return cur;
        }).catch(() => {});
      } else {
        p.phase = "work";
        p.sessionNum += 1;
        p.optimisticRunningSince = now;
        playTacticalSfx("engage");
        notifyToast("Break complete — Focus resumed", "info");
        runTransaction(ref(db, "challenges/" + activeCode + "/members/" + uid), (cur) => {
          if (cur === null && me) cur = JSON.parse(JSON.stringify(me));
          if (!cur || cur.finishedAt) return;
          cur.stage = "in_progress";
          if (!cur.runningSince) cur.runningSince = nowMs();
          return cur;
        }).catch(() => {});
      }
      p.phaseElapsedMs = 0;
      p.phaseStartedAt = now;
      currentPhaseElapsedMs = 0;
    }

    const oppElapsed = opp ? getValidElapsedMs(opp, goalMs) : 0;
    const isRunning = !!(p.localRunning && !me.finishedAt);

    const ringBox = $("battleRingBox");
    if (ringBox) {
      ringBox.classList.toggle("engaged", isRunning);
    }

    const priv = myPrivateSelections[activeCode];
    const myDoneCount =
      isMini && priv && Array.isArray(priv.miniTasks)
        ? new Set(priv.miniTasks.filter((mt) => mt.completed).map((mt) => String(mt.id))).size
        : Number(me.completedMiniTasksCount || 0);
    const oppDoneCount = isMini ? Number(opp?.completedMiniTasksCount || 0) : 0;

    const myScoreObj = computeBattleScore(myElapsed, myDoneCount, isMini, false);
    const oppScoreObj = computeBattleScore(oppElapsed, oppDoneCount, isMini, false);

    if ($("battleTimerTitle")) $("battleTimerTitle").textContent = ch.title || "Focus Battle";
    if ($("battleTimerStake")) $("battleTimerStake").textContent = String(Number(ch.stake || 0) * 2);

    const myName = me.name || getMyDisplayName();
    const oppName = opp ? opp.name || "Rival" : "Rival";

    if ($("battleMyName")) $("battleMyName").textContent = myName;
    applyAvatarToElement($("battleMyAvatarBox"), myName, me || playerProfile);

    if ($("battleOppName")) $("battleOppName").textContent = oppName;
    applyAvatarToElement($("battleOppAvatarBox"), oppName, opp);

    const myScorePill = $("battleMyScorePill");
    if (myScorePill) myScorePill.textContent = `${fmtScoreNum(myScoreObj.totalPoints)} PTS`;

    const oppScorePill = $("battleOppScorePill");
    if (oppScorePill) oppScorePill.textContent = `${fmtScoreNum(oppScoreObj.totalPoints)} PTS`;

    const myPts = Number(myScoreObj.totalPoints) || 0;
    const oppPts = Number(oppScoreObj.totalPoints) || 0;
    const totalPts = myPts + oppPts;
    const mySharePct = totalPts > 0.01 ? Math.max(10, Math.min(90, Math.round((myPts / totalPts) * 100))) : 50;
    const oppSharePct = 100 - mySharePct;
    if ($("battleMomentumYou")) $("battleMomentumYou").style.width = mySharePct + "%";
    if ($("battleMomentumOpp")) $("battleMomentumOpp").style.width = oppSharePct + "%";

    const telemText = $("battleTelemetryText");
    const rateChip = $("battleRateChip");
    if (rateChip) {
      rateChip.textContent = isMini
        ? `+${POINTS_PER_FOCUS_MIN}/MIN · +${POINTS_PER_MINI_TASK}/TASK`
        : `+${POINTS_PER_FOCUS_MIN} PTS/MIN`;
    }
    if (telemText) {
      const diff = Math.round((myPts - oppPts) * 10) / 10;
      const curLead = diff > 0.4 ? "lead" : diff < -0.4 ? "trail" : "tied";
      if (lastLeadState === "trail" && curLead === "lead") {
        playTacticalSfx("lead");
      }
      lastLeadState = curLead;

      if (curLead === "lead") {
        telemText.style.color = "#34d399";
        telemText.innerHTML = `<i class="fa-solid fa-fire"></i><span>IN THE LEAD · +${fmtScoreNum(diff)} PTS</span>`;
      } else if (curLead === "trail") {
        telemText.style.color = "#fb7185";
        telemText.innerHTML = `<i class="fa-solid fa-bolt"></i><span>TRAILING BY ${fmtScoreNum(Math.abs(diff))} PTS</span>`;
      } else {
        telemText.style.color = "#a5b4fc";
        telemText.innerHTML = `<i class="fa-solid fa-crosshairs"></i><span>NECK AND NECK</span>`;
      }
    }

    const oppPill = $("battleOppStatusPill");
    if (oppPill) {
      if (!opp) {
        oppPill.className = "tka-opp-pill waiting";
        oppPill.textContent = "Standby";
      } else if (opp.finishedAt || oppElapsed >= goalMs) {
        oppPill.className = "tka-opp-pill completed";
        oppPill.textContent = "Finished";
      } else if (opp.runningSince) {
        oppPill.className = "tka-opp-pill in_progress";
        oppPill.textContent = "Focusing";
      } else if (oppElapsed > 0) {
        oppPill.className = "tka-opp-pill waiting";
        oppPill.textContent = "Paused";
      } else {
        oppPill.className = "tka-opp-pill waiting";
        oppPill.textContent = "Standby";
      }
    }

    if ($("battleModeGoalHint")) {
      $("battleModeGoalHint").textContent = isMini
        ? `Target: ${fmtMinutesLabel(ch.goalMinutes || 30)} · +${FIRST_FINISH_BONUS_PTS} 1st finish`
        : "First to finish wins";
    }

    const myPct = Math.min(100, Math.round((myElapsed / Math.max(1, goalMs)) * 100));
    if ($("battleMyProgress")) $("battleMyProgress").style.width = myPct + "%";
    if ($("battleMyProgressText")) $("battleMyProgressText").textContent = myPct + "%";
    if ($("battleMyProgressLabel")) $("battleMyProgressLabel").textContent = fmt(myElapsed) + " / " + fmt(goalMs);

    const activePhaseTotalMs = getPhaseTotalMs(p);
    const remainingMs = Math.max(0, activePhaseTotalMs - currentPhaseElapsedMs);
    if ($("battleTimerClock")) $("battleTimerClock").textContent = fmt(remainingMs);

    const phaseEl = $("battlePomodoroPhase");
    if (phaseEl) {
      phaseEl.textContent = p.phase === "short" ? "Short Break" : p.phase === "long" ? "Long Break" : "Focus";
      phaseEl.style.color = p.phase === "work" ? "#a5b4fc" : "#34d399";
    }
    if ($("battlePomodoroSession")) $("battlePomodoroSession").textContent = p.sessionNum + " / " + p.every;

    if ($("battleEngineLabel")) {
      $("battleEngineLabel").textContent = `${p.workMin}/${p.shortMin}/${p.longMin}m`;
    }

    const ring = $("battleTimerRingProgress");
    if (ring) {
      const r = Number(ring.getAttribute("r")) || 46;
      const c = 2 * Math.PI * r;
      ring.style.strokeDasharray = c.toFixed(1);
      const frac = activePhaseTotalMs > 0 ? Math.min(1, Math.max(0, remainingMs / activePhaseTotalMs)) : 0;
      ring.style.strokeDashoffset = (c * (1 - frac)).toFixed(1);
      ring.setAttribute("stroke", p.phase === "work" ? "url(#tkaRingWork)" : "url(#tkaRingBreak)");
    }

    const btn = $("battleTimerToggle");
    if (btn) {
      if (me.finishedAt) {
        btn.disabled = true;
        btn.className = "tka-btn tka-btn-emerald";
        btn.innerHTML = `<i class="fa-solid fa-check"></i><span>Completed</span>`;
      } else {
        btn.disabled = false;
        btn.className = isRunning ? "tka-btn tka-btn-warm" : "tka-btn tka-btn-primary";
        btn.innerHTML = isRunning
          ? `<i class="fa-solid fa-pause"></i><span>Pause</span>`
          : `<i class="fa-solid fa-play"></i><span>${myElapsed > 0 ? "Resume" : "Engage Focus"}</span>`;
      }
    }

    const skipBtn = $("battleSkipBtn");
    if (skipBtn) {
      skipBtn.disabled = !!me.finishedAt;
      skipBtn.innerHTML =
        p.phase === "work"
          ? `<i class="fa-solid fa-forward-step"></i><span>Break</span>`
          : `<i class="fa-solid fa-forward-step"></i><span>Focus</span>`;
    }
    if ($("battleRestartBtn")) $("battleRestartBtn").disabled = !!me.finishedAt;

    const checklistBox = $("battlePrivateChecklistBox");
    if (checklistBox) {
      if (isMini && priv && Array.isArray(priv.miniTasks)) {
        checklistBox.classList.remove("tka-hidden");
        checklistBox.innerHTML = `
          <div class="tka-subcard" style="padding:11px;">
            <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:7px;">
              <span style="font-size:11px;font-weight:700;color:#e2e8f0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:65%;">
                <i class="fa-solid fa-lock" style="color:var(--accent-primary);font-size:10px;margin-right:4px;"></i>${esc(priv.mainTaskTitle || "Tasks")}
              </span>
              <span class="tka-mono" style="font-size:10.5px;font-weight:700;color:#6ee7b7;">${myDoneCount}/${priv.miniTasks.length} · +${myDoneCount * POINTS_PER_MINI_TASK} PTS</span>
            </div>
            <div style="display:flex;flex-direction:column;gap:5px;max-height:110px;overflow-y:auto;">
              ${priv.miniTasks
                .map(
                  (mt) => `
                <label class="tka-mini-opt ${mt.completed ? "checked" : ""}" style="padding:7px 10px;">
                  <input type="checkbox" ${mt.completed ? "checked" : ""} onchange="taskoraToggleInBattleMiniTask('${escJsAttr(mt.id)}')" />
                  <span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;${
                    mt.completed ? "text-decoration:line-through;color:#94a3b8;" : "font-weight:600;"
                  }">${esc(mt.title)}</span>
                  <span class="tka-mono" style="font-size:10px;font-weight:700;color:${mt.completed ? "#34d399" : "#64748b"};">${
                    mt.completed ? `+${POINTS_PER_MINI_TASK}` : `${POINTS_PER_MINI_TASK}`
                  }</span>
                </label>
              `
                )
                .join("")}
            </div>
          </div>
        `;
      } else {
        checklistBox.classList.add("tka-hidden");
        checklistBox.innerHTML = "";
      }
    }

    if ($("battleTimerDeadline")) {
      $("battleTimerDeadline").textContent = ch.endsAt ? fmt(Math.max(0, Number(ch.endsAt) - now)) : "--:--";
    }
  }

  /* ==========================================================================
     RESULT MODAL & CLAIMING
     ========================================================================== */

  window.taskoraShowResult = () => {
    const ch = allChallenges[activeCode];
    const modal = $("battleResultModal");
    if (!ch || !modal) return;
    ensureArenaOverlays();

    const won = ch.status === "completed" && ch.winnerUid === uid;
    const isDraw = ch.status === "draw";
    const isFailed = ch.status === "failed";
    const amount = Number(ch.stake || 0) * 2;
    const claimed = !!ch.members?.[uid]?.payoutApplied;

    playTacticalSfx(won ? "victory" : isDraw ? "click" : "defeat");

    if ($("battleResultTitle")) {
      $("battleResultTitle").textContent = won ? "Victory!" : isDraw ? "Draw!" : isFailed ? "Time Expired" : "Defeat";
      $("battleResultTitle").style.color = won ? "#34d399" : isDraw ? "#22d3ee" : isFailed ? "#fbbf24" : "#fb7185";
    }
    if ($("battleResultIcon")) {
      $("battleResultIcon").innerHTML = won
        ? trophySVG(82)
        : isDraw
        ? scaleDrawSVG(82)
        : isFailed
        ? hourglassSVG(76)
        : crossedSwordsSVG(82);
    }
    if ($("battlePrizeAmount")) {
      $("battlePrizeAmount").textContent = won
        ? "+" + amount + " PTS"
        : isDraw
        ? "+" + Number(ch.stake || 0) + " PTS"
        : isFailed
        ? "0 PTS"
        : "−" + Number(ch.stake || 0) + " PTS";
      $("battlePrizeAmount").style.color = won ? "#fbbf24" : isDraw ? "#22d3ee" : "#fb7185";
    }
    if ($("battleResultText")) {
      $("battleResultText").textContent = won
        ? ch.title || "Focus Battle"
        : isDraw
        ? "Tie score — stake refunded"
        : isFailed
        ? "Goal period ended before completion"
        : (ch.winnerName || "Opponent") + " won";
    }
    if ($("battleResultComparison")) {
      $("battleResultComparison").innerHTML = buildResultComparisonHTML(ch);
    }

    const claim = $("battleClaimButton");
    if (claim) {
      claim.classList.toggle("tka-hidden", !won);
      claim.disabled = claimed;
      claim.textContent = claimed ? "Claimed" : "Claim " + amount + " PTS";
    }

    $("battleTimerScreen")?.classList.remove("active");
    modal.classList.add("active");
    syncBodyScrollLock();
  };

  window.taskoraCloseResult = () => {
    $("battleResultModal")?.classList.remove("active");
    syncBodyScrollLock();
  };

  window.taskoraClaimPrize = async () => {
    const ch = allChallenges[activeCode];
    if (!fbReady || !uid || !ch || ch.status !== "completed" || ch.winnerUid !== uid) return;
    if (ch.members?.[uid]?.payoutApplied || stakePending.has("claim:" + activeCode)) return;
    stakePending.add("claim:" + activeCode);
    try {
      const tx = await runTransaction(ref(db, "challenges/" + activeCode + "/members/" + uid), (cur) => {
        if (cur === null && ch.members?.[uid]) cur = JSON.parse(JSON.stringify(ch.members[uid]));
        if (!cur || cur.payoutApplied) return;
        cur.payoutApplied = true;
        cur.claimedAt = nowMs();
        return cur;
      });
      if (tx.committed) {
        const reward = Number(ch.stake || 0) * 2;
        changePoints(reward);
        notifyToast("Claimed +" + reward + " PTS", "success");
        window.taskoraShowResult();
        render(true);
      }
    } catch (e) {
      showError("Claim failed: " + permHint(e));
    } finally {
      stakePending.delete("claim:" + activeCode);
    }
  };

  /* ==========================================================================
     CLEAN IN-APP CONFIRMATION DIALOG (ZERO BROWSER confirm() CALLS)
     ========================================================================== */

  function askInAppConfirm(title, desc, confirmLabel = "Confirm") {
    ensureArenaOverlays();
    return new Promise((resolve) => {
      const modal = $("tkaConfirmCancelModal");
      const titleEl = $("tkaConfirmTitle");
      const descEl = $("tkaConfirmDesc");
      const yesBtn = $("tkaConfirmYes");
      const noBtn = $("tkaConfirmNo");
      if (!modal || !yesBtn || !noBtn) {
        resolve(true);
        return;
      }
      if (titleEl) titleEl.textContent = title;
      if (descEl) descEl.textContent = desc;
      yesBtn.textContent = confirmLabel;

      const finish = (result) => {
        modal.classList.remove("active");
        yesBtn.onclick = null;
        noBtn.onclick = null;
        modal.onclick = null;
        syncBodyScrollLock();
        resolve(result);
      };

      yesBtn.onclick = () => finish(true);
      noBtn.onclick = () => finish(false);
      modal.onclick = (ev) => {
        if (ev.target === modal) finish(false);
      };

      modal.classList.add("active");
      syncBodyScrollLock();
    });
  }

  /* ==========================================================================
     LEAVE / CANCEL / DELETE / PLAYER PROFILE (AVATAR UPLOAD & DICEBEAR AVATAAARS)
     ========================================================================== */

  window.taskoraLeaveChallenge = async (code) => {
    if (!fbReady || !uid) return;
    const ch = allChallenges[code];
    if (!ch) return;

    const ok = await askInAppConfirm(
      ch.status === "open" ? "Cancel Battle?" : "Forfeit Battle?",
      ch.status === "open"
        ? "Remove this open battle from the lobby?"
        : "Your opponent wins the match and claims the prize pool.",
      ch.status === "open" ? "Cancel Battle" : "Forfeit"
    );
    if (!ok) return;

    if (ch.status === "open" && ch.createdBy === uid) {
      await remove(ref(db, "publicChallenges/" + code)).catch(() => {});
      await remove(ref(db, "challenges/" + code));
      unwatchCode(code);
      if (activeCode === code) activeCode = "";
      currentView = "lobby";
      notifyToast("Battle cancelled", "info");
      render(true);
      return;
    }

    const opp = Object.values(ch.members || {}).find((m) => m.uid !== uid);
    if (opp && ["ready", "active"].includes(ch.status)) {
      await runTransaction(ref(db, "challenges/" + code), (cur) => {
        if (cur === null && ch) cur = JSON.parse(JSON.stringify(ch));
        if (!cur || !["ready", "active"].includes(cur.status)) return;
        cur.status = "completed";
        cur.winnerUid = opp.uid;
        cur.winnerName = opp.name || "Opponent";
        cur.endedAt = nowMs();
        return cur;
      });
    }
    $("battleTimerScreen")?.classList.remove("active");
    syncBodyScrollLock();
    render(true);
  };

  window.taskoraLeaveBattleFromTimer = () => window.taskoraLeaveChallenge(activeCode);

  window.taskoraDeleteEnded = async (code) => {
    const ch = allChallenges[code];
    if (!fbReady || !uid || !ch) return;
    if (ch.status === "completed" && ch.winnerUid === uid && !ch.members?.[uid]?.payoutApplied) {
      return showError("Claim your prize before removing.");
    }
    if (ch.status === "cancelled" && ch.members?.[uid]?.stakePaid && !ch.members?.[uid]?.refundApplied) {
      await refundCancelledStake(code, ch);
    }
    if (ch.status === "draw" && ch.members?.[uid]?.stakePaid && !ch.members?.[uid]?.refundApplied) {
      await refundDrawStake(code, ch);
    }
    try {
      await update(ref(db, "challenges/" + code), { archived: true });
      myCodes.delete(code);
      try {
        localStorage.setItem("taskora_challenge_codes", JSON.stringify([...myCodes]));
      } catch (_) {}
      remove(ref(db, "users/" + uid + "/challengeCodes/" + code)).catch(() => {});
      unwatchCode(code);
      if (activeCode === code) activeCode = "";
      currentView = "lobby";
      render(true);
    } catch (e) {
      showError("Could not remove: " + permHint(e));
    }
  };

  window.taskoraSelectRegAvatar = (avatarId, avatarUrl = "") => {
    selectedRegAvatarId = avatarId;
    const preset = getGamerAvatarPreset(avatarId, avatarUrl);
    selectedRegAvatarUrl = avatarUrl || preset?.url || "";
    playTacticalSfx("click");
    render(true);
  };

  window.taskoraUseHostProfileForReg = async () => {
    const host = getHostProfileInfo();
    const inp = $("tkaRegNameInput");
    if (inp) inp.value = host.name;
    playTacticalSfx("click");
    await window.taskoraRegisterPlayer({
      name: host.name,
      avatarId: host.photoUrl ? "" : selectedRegAvatarId,
      avatarUrl: host.photoUrl ? "" : selectedRegAvatarUrl,
      photoUrl: host.photoUrl,
    });
  };

  window.taskoraRegisterPlayer = async (overrideOpts = null) => {
    if (!fbReady || !uid) return showError("Connecting to Arena…");
    const msg = $("chRegistrationMessage");
    const btn = $("tkaRegSaveBtn");
    const name = safe(
      overrideOpts?.name ||
        $("tkaRegNameInput")?.value ||
        $("challengePlayerName")?.value ||
        getHostProfileInfo().name
    );
    const chosenPreset = getGamerAvatarPreset(
      overrideOpts ? overrideOpts.avatarId : selectedRegAvatarId,
      overrideOpts ? overrideOpts.avatarUrl : selectedRegAvatarUrl
    );
    const profilePayload = {
      uid,
      playerId: "TAS-" + uid.slice(0, 8).toUpperCase(),
      name,
      avatarId: overrideOpts ? overrideOpts.avatarId || "" : selectedRegAvatarId || "avataaars_ace",
      avatarUrl: overrideOpts
        ? overrideOpts.avatarUrl || chosenPreset?.url || ""
        : selectedRegAvatarUrl || chosenPreset?.url || BASE_GAMER_AVATARS[0].url,
      photoUrl: overrideOpts ? overrideOpts.photoUrl || "" : "",
      createdAt: nowMs(),
    };
    if (btn) btn.disabled = true;
    try {
      await set(ref(db, "players/" + uid), profilePayload);
      playerProfile = profilePayload;
      if ($("challengePlayerName")) $("challengePlayerName").value = name;
      playTacticalSfx("engage");
      render(true);
    } catch (e) {
      if (msg) msg.textContent = permHint(e);
      else showError(permHint(e));
    } finally {
      if (btn) btn.disabled = false;
    }
  };

  function renderEditGamerAvatarGrid() {
    const grid = $("tkaEditGamerGrid");
    if (!grid) return;
    grid.innerHTML = gamerAvatarRoster
      .map((g) => {
        const isSel = !selectedEditPhotoUrl && selectedEditAvatarId === g.id;
        return `
          <button
            type="button"
            class="tka-gamer-opt ${isSel ? "selected" : ""}"
            onclick="taskoraSelectEditGamerAvatar('${g.id}', '${escJsAttr(g.url)}')"
          >
            <span class="tka-gamer-badge" style="background:${g.grad};"><img src="${esc(g.url)}" alt="${esc(g.label)}" loading="lazy" /></span>
            <span style="font-size:10px;font-weight:700;">${esc(g.label)}</span>
          </button>
        `;
      })
      .join("");
  }

  window.taskoraRefreshEditAvatarPreview = () => {
    const preview = $("tkaEditAvatarPreview");
    const nameVal = $("taskoraNameEditInput")?.value || getMyDisplayName();
    applyAvatarToElement(preview, nameVal, {
      avatarId: selectedEditAvatarId,
      avatarUrl: selectedEditAvatarUrl,
      photoUrl: selectedEditPhotoUrl,
    });
  };

  window.taskoraSelectEditGamerAvatar = (avatarId, avatarUrl = "") => {
    selectedEditAvatarId = avatarId;
    const preset = getGamerAvatarPreset(avatarId, avatarUrl);
    selectedEditAvatarUrl = avatarUrl || preset?.url || "";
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
    } else if (!selectedEditAvatarId) {
      selectedEditAvatarId = "avataaars_ace";
      selectedEditAvatarUrl = BASE_GAMER_AVATARS[0].url;
      selectedEditPhotoUrl = "";
    }
    playTacticalSfx("click");
    renderEditGamerAvatarGrid();
    window.taskoraRefreshEditAvatarPreview();
    notifyToast("Synced with Taskora Profile", "success");
  };

  window.taskoraHandleAvatarFileUpload = (ev) => {
    const file = ev?.target?.files?.[0];
    if (!file) return;
    const err = $("taskoraNameEditError");
    if (err) err.textContent = "";

    const reader = new FileReader();
    reader.onerror = () => {
      if (err) err.textContent = "Could not read selected image file.";
    };
    reader.onload = (loadEv) => {
      const img = new Image();
      img.onload = () => {
        try {
          const canvas = document.createElement("canvas");
          const size = 128;
          canvas.width = size;
          canvas.height = size;
          const ctx = canvas.getContext("2d");
          const minDim = Math.min(img.width, img.height);
          const sx = (img.width - minDim) / 2;
          const sy = (img.height - minDim) / 2;
          ctx.drawImage(img, sx, sy, minDim, minDim, 0, 0, size, size);
          const dataUrl = canvas.toDataURL("image/jpeg", 0.78);
          selectedEditPhotoUrl = dataUrl;
          selectedEditAvatarId = "";
          selectedEditAvatarUrl = "";
          playTacticalSfx("task");
          renderEditGamerAvatarGrid();
          window.taskoraRefreshEditAvatarPreview();
        } catch (e) {
          if (err) err.textContent = "Could not process image.";
        }
      };
      img.onerror = () => {
        if (err) err.textContent = "Invalid image file.";
      };
      img.src = loadEv.target.result;
    };
    reader.readAsDataURL(file);
    ev.target.value = "";
  };

  window.taskoraEditPlayerName = () => {
    ensureArenaOverlays();
    const modal = $("taskoraNameEditModal");
    const inp = $("taskoraNameEditInput");
    const err = $("taskoraNameEditError");
    if (!modal || !inp) return;
    inp.value = playerProfile?.name || getMyDisplayName();
    selectedEditAvatarId = playerProfile?.avatarId || (!playerProfile?.photoUrl ? "avataaars_ace" : "");
    selectedEditAvatarUrl =
      playerProfile?.avatarUrl ||
      getGamerAvatarPreset(selectedEditAvatarId)?.url ||
      (!playerProfile?.photoUrl ? BASE_GAMER_AVATARS[0].url : "");
    selectedEditPhotoUrl = playerProfile?.photoUrl || "";
    if (err) err.textContent = "";
    renderEditGamerAvatarGrid();
    window.taskoraRefreshEditAvatarPreview();
    modal.classList.remove("hidden");
    modal.classList.add("active");
    syncBodyScrollLock();
    setTimeout(() => inp.focus(), 40);
  };

  window.taskoraCloseNameEdit = () => {
    const modal = $("taskoraNameEditModal");
    if (!modal) return;
    modal.classList.add("hidden");
    modal.classList.remove("active");
    syncBodyScrollLock();
  };

  window.taskoraSavePlayerName = async () => {
    if (!fbReady || !uid) return;
    const inp = $("taskoraNameEditInput");
    const err = $("taskoraNameEditError");
    const raw = String(inp?.value || "").trim();
    if (!raw) {
      if (err) err.textContent = "Enter a fighter name.";
      return;
    }
    const name = safe(raw);
    const chosenPreset = getGamerAvatarPreset(selectedEditAvatarId, selectedEditAvatarUrl);
    const avatarId = selectedEditPhotoUrl ? "" : selectedEditAvatarId || "avataaars_ace";
    const avatarUrl = selectedEditPhotoUrl
      ? ""
      : selectedEditAvatarUrl || chosenPreset?.url || BASE_GAMER_AVATARS[0].url;
    const photoUrl = selectedEditPhotoUrl || "";

    try {
      await update(ref(db, "players/" + uid), {
        name,
        avatarId,
        avatarUrl,
        photoUrl,
        updatedAt: nowMs(),
      });
      playerProfile = {
        ...(playerProfile || { uid, playerId: "TAS-" + uid.slice(0, 8).toUpperCase() }),
        name,
        avatarId,
        avatarUrl,
        photoUrl,
      };
      if ($("challengePlayerName")) $("challengePlayerName").value = name;
      window.taskoraCloseNameEdit();
      playTacticalSfx("task");
      notifyToast("Fighter profile updated", "success");
      render(true);
    } catch (e) {
      if (err) err.textContent = permHint(e);
    }
  };

  window.taskoraOpenBet = async (code) => {
    isChallengeOpen = true;
    activeCode = code;
    currentView = "match";
    resultShownCode = "";
    await watchCode(code);
    render(true);
  };

  window.taskoraBackToChallengeList = () => {
    activeCode = "";
    currentView = "lobby";
    openCustomDropdown = null;
    $("battleTimerScreen")?.classList.remove("active");
    $("battleResultModal")?.classList.remove("active");
    syncBodyScrollLock();
    render(true);
  };

  window.taskoraShowPointsError = (message, currentPoints, requiredPoints) => {
    ensureArenaOverlays();
    if ($("chPointsMessage")) $("chPointsMessage").textContent = message;
    if ($("chPointsCurrent")) $("chPointsCurrent").textContent = Number(currentPoints || 0).toLocaleString();
    if ($("chPointsNeeded")) $("chPointsNeeded").textContent = Number(requiredPoints || 0).toLocaleString();
    const m = $("chPointsModal");
    if (m) {
      m.classList.remove("hidden");
      m.classList.add("active");
      syncBodyScrollLock();
    }
  };

  window.taskoraClosePointsModal = () => {
    const m = $("chPointsModal");
    if (m) {
      m.classList.add("hidden");
      m.classList.remove("active");
      syncBodyScrollLock();
    }
  };

  window.taskoraToggleFullHistory = () => {
    window.taskoraFullHistory = !window.taskoraFullHistory;
    render(true);
  };

  window.taskoraOpenChallenges = () => {
    isChallengeOpen = true;
    if (!activeCode) currentView = "lobby";
    render(true);
  };
  window.openChallenges = window.taskoraOpenChallenges;

  window.taskoraFirebaseCheck = async () => {
    const out = $("chDiagOut");
    if (!out) return;
    out.classList.remove("hidden");
    out.textContent = "Checking…";
    try {
      await set(ref(db, "users/" + uid + "/_diag"), { ok: true, at: nowMs() });
      const snap = await get(ref(db, "publicChallenges"));
      const count = Object.keys(snap.val() || {}).length;
      out.textContent = "Connected · UID: " + uid + " · Open battles: " + count;
    } catch (e) {
      out.textContent = "Error: " + permHint(e);
    }
  };

  /* ==========================================================================
     RESILIENT MULTI-VERSION FIREBASE SDK DETECTOR & AUTO-BOOT
     ========================================================================== */

  function detectFirebaseSdkVersion() {
    try {
      const scripts = Array.from(document.querySelectorAll('script[src*="firebase"]'));
      for (const s of scripts) {
        const m = String(s.src).match(/firebasejs\/(\d+\.\d+\.\d+)\//);
        if (m && m[1]) return m[1];
      }
    } catch (_) {}
    return "10.12.2";
  }

  function buildCompatDbWrappers(compatDb) {
    return {
      ref: (_db, path) => compatDb.ref(path),
      get: (r) => r.get(),
      set: (r, val) => r.set(val),
      update: (r, val) => r.update(val),
      remove: (r) => r.remove(),
      onValue: (r, cb, errCb) => {
        const handler = r.on("value", cb, errCb);
        return () => r.off("value", handler);
      },
      runTransaction: (r, updater) => r.transaction(updater),
    };
  }

  async function initFirebaseBridge() {
    isBootstrapping = true;
    bootFailedError = "";
    bootStatusText = "Connecting to Arena…";
    render(true);

    try {
      let existingApp = null;
      let authMod = null;
      let dbMod = null;
      let onAuthStateChangedFn = null;

      // 1. Check if host page already exposed modular Firebase helpers on window
      if (window.firebaseDb && window.firebaseAuth && window.firebaseRef && window.firebaseOnValue) {
        app = window.firebaseApp || { options: window.firebaseConfig };
        db = window.firebaseDb;
        auth = window.firebaseAuth;
        ref = window.firebaseRef;
        get = window.firebaseGet;
        set = window.firebaseSet;
        update = window.firebaseUpdate;
        onValue = window.firebaseOnValue;
        runTransaction = window.firebaseRunTransaction;
        remove = window.firebaseRemove;
        signInAnonymouslyFn = window.firebaseSignInAnonymously || null;
        onAuthStateChangedFn = window.firebaseOnAuthStateChanged || ((a, cb) => a.onAuthStateChanged(cb));
      } else if (window.firebase && Array.isArray(window.firebase.apps) && window.firebase.apps.length > 0 && typeof window.firebase.database === "function") {
        // 2. Host uses Firebase Compat SDK
        existingApp = window.firebase.apps[0];
        app = existingApp;
        auth = window.firebase.auth();
        db = window.firebase.database();
        const w = buildCompatDbWrappers(db);
        ref = w.ref;
        get = w.get;
        set = w.set;
        update = w.update;
        remove = w.remove;
        onValue = w.onValue;
        runTransaction = w.runTransaction;
        signInAnonymouslyFn = () => auth.signInAnonymously();
        onAuthStateChangedFn = (a, cb) => a.onAuthStateChanged(cb);
      } else {
        // 3. Dynamically import modular Firebase matching the host page's SDK version
        const ver = detectFirebaseSdkVersion();
        const [appMod, importedAuthMod, importedDbMod] = await Promise.all([
          import(`https://www.gstatic.com/firebasejs/${ver}/firebase-app.js`),
          import(`https://www.gstatic.com/firebasejs/${ver}/firebase-auth.js`),
          import(`https://www.gstatic.com/firebasejs/${ver}/firebase-database.js`),
        ]);
        authMod = importedAuthMod;
        dbMod = importedDbMod;

        const apps = appMod.getApps();
        if (apps.length > 0) {
          existingApp = apps[0];
        } else if (window.firebaseConfig) {
          existingApp = appMod.initializeApp(window.firebaseConfig);
        } else {
          throw Error("Firebase config not found on page.");
        }

        app = existingApp;
        auth = authMod.getAuth(app);
        db = dbMod.getDatabase(app);
        ref = dbMod.ref;
        get = dbMod.get;
        set = dbMod.set;
        update = dbMod.update;
        onValue = dbMod.onValue;
        runTransaction = dbMod.runTransaction;
        remove = dbMod.remove;
        signInAnonymouslyFn = authMod.signInAnonymously
          ? () => authMod.signInAnonymously(auth)
          : null;
        onAuthStateChangedFn = authMod.onAuthStateChanged;
      }

      fbReady = true;

      onValue(ref(db, ".info/serverTimeOffset"), (snap) => {
        serverTimeOffsetMs = Number(snap.val() || 0);
      });

      let anonTried = false;
      onAuthStateChangedFn(auth, async (user) => {
        if (user) {
          await bootPlayer(user);
        } else if (!anonTried && typeof signInAnonymouslyFn === "function") {
          anonTried = true;
          bootStatusText = "Starting Arena Session…";
          render(true);
          try {
            const cred = await signInAnonymouslyFn();
            if (cred?.user) {
              await bootPlayer(cred.user);
            }
          } catch (authErr) {
            uid = null;
            isBootstrapping = false;
            bootFailedError = "Please sign in to Taskora (or enable Anonymous Auth in Firebase Console).";
            render(true);
          }
        } else {
          uid = null;
          isBootstrapping = false;
          bootFailedError = "Sign in to Taskora to enter Focus Battles.";
          render(true);
        }
      });

      if (auth.currentUser) {
        await bootPlayer(auth.currentUser);
      } else {
        setTimeout(() => {
          if (!uid && isBootstrapping) {
            isBootstrapping = false;
            render(true);
          }
        }, 4500);
      }
    } catch (e) {
      fbReady = false;
      isBootstrapping = false;
      bootFailedError = permHint(e);
      render(true);
    }
  }

  async function bootPlayer(user) {
    if (!user) return;
    if (uid === user.uid && !isBootstrapping && playerProfile) return;
    uid = user.uid;
    bootStatusText = "Loading Profile…";
    render(true);

    try {
      const snap = await get(ref(db, "players/" + uid));
      playerProfile = snap.exists() ? snap.val() : null;
      if (playerProfile?.name && $("challengePlayerName")) {
        $("challengePlayerName").value = playerProfile.name;
      }
    } catch (e) {
      playerProfile = null;
      setStatusMessage("Profile read notice: " + permHint(e));
    }

    isBootstrapping = false;
    bootFailedError = "";
    watchAll();
    render(true);

    if (!ticker) {
      ticker = setInterval(() => {
        const ch = allChallenges[activeCode];
        if (ch?.status === "active") {
          updateBattleTimerUI();
          checkBattleCompletionOrDeadline(activeCode, ch);
        }
      }, 250);
    }
  }

  window.taskoraRetryFirebaseInit = () => {
    initFirebaseBridge();
  };

  function startArena() {
    ensureArenaOverlays();
    installHostChallengeBridge();
    render(true);
    initFirebaseBridge();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", startArena);
  } else {
    startArena();
  }
})();