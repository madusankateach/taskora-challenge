/**
 * Taskora Focus Battle 2.0 — Unified Arena Module (challenge.js)
 * --------------------------------------------------------------------------
 * Styled to match Taskora's native dark glass aesthetic, dynamic accent
 * palettes (--accent-primary, --accent-glow), background depths (--bg-base),
 * Plus Jakarta Sans + JetBrains Mono typography, and notification drawer.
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
  const app = getApp();
  const auth = getAuth(app);
  const db = getDatabase(app);

  // Scoring Constants: Points per focus minute & per completed mini-task
  const POINTS_PER_FOCUS_MIN = 2;
  const POINTS_PER_MINI_TASK = 10;
  const FIRST_FINISH_BONUS_PTS = 15;

  // Free Gamer Avatars from DiceBear API (deterministic, instant SVG/PNG, styled to match Taskora's dark focus palette)
  const GAMER_AVATARS = [
    {
      id: "cyber_unit",
      label: "Unit-01",
      url: "https://api.dicebear.com/9.x/bottts-neutral/svg?seed=CyberUnit01&backgroundColor=4f46e5,6366f1&backgroundType=gradientLinear",
      grad: "linear-gradient(135deg, #6366f1, #22d3ee)",
    },
    {
      id: "neon_viper",
      label: "Viper",
      url: "https://api.dicebear.com/9.x/bottts-neutral/svg?seed=NeonViperX&backgroundColor=0891b2,06b6d4&backgroundType=gradientLinear",
      grad: "linear-gradient(135deg, #06b6d4, #10b981)",
    },
    {
      id: "crimson_reaper",
      label: "Reaper",
      url: "https://api.dicebear.com/9.x/bottts-neutral/svg?seed=CrimsonReaper&backgroundColor=e11d48,f43f5e&backgroundType=gradientLinear",
      grad: "linear-gradient(135deg, #f43f5e, #f59e0b)",
    },
    {
      id: "shadow_ronin",
      label: "Ronin",
      url: "https://api.dicebear.com/9.x/adventurer-neutral/svg?seed=ShadowRonin&backgroundColor=7c3aed,8b5cf6&backgroundType=gradientLinear",
      grad: "linear-gradient(135deg, #8b5cf6, #ec4899)",
    },
    {
      id: "apex_titan",
      label: "Titan",
      url: "https://api.dicebear.com/9.x/bottts-neutral/svg?seed=ApexTitan99&backgroundColor=d97706,f59e0b&backgroundType=gradientLinear",
      grad: "linear-gradient(135deg, #eab308, #f59e0b)",
    },
    {
      id: "quantum_ghost",
      label: "Ghost",
      url: "https://api.dicebear.com/9.x/lorelei-neutral/svg?seed=QuantumGhost&backgroundColor=2563eb,3b82f6&backgroundType=gradientLinear",
      grad: "linear-gradient(135deg, #3b82f6, #1d4ed8)",
    },
    {
      id: "pixel_striker",
      label: "Striker",
      url: "https://api.dicebear.com/9.x/pixel-art-neutral/svg?seed=PixelStriker&backgroundColor=059669,10b981&backgroundType=gradientLinear",
      grad: "linear-gradient(135deg, #10b981, #059669)",
    },
    {
      id: "nova_valkyrie",
      label: "Nova",
      url: "https://api.dicebear.com/9.x/adventurer-neutral/svg?seed=NovaValkyrie&backgroundColor=db2777,ec4899&backgroundType=gradientLinear",
      grad: "linear-gradient(135deg, #ec4899, #8b5cf6)",
    },
  ];

  // Core Firebase & Arena state
  let uid = null;
  let isBootstrapping = true;
  let bootStatusText = "Connecting to Arena…";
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

  // Arena navigation & UI state
  let isChallengeOpen = false;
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
  let selectedEditPhotoUrl = "";
  let selectedRegAvatarId = "cyber_unit";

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
  const finalizePending = new Set();
  const myCodes = new Set();
  const listeners = {};
  const privateListeners = {};

  try {
    JSON.parse(localStorage.getItem("taskora_challenge_codes") || "[]").forEach((c) => myCodes.add(c));
  } catch (_) {}

  /* ==========================================================================
     SERVER TIME, SCORING & UTILITIES
     ========================================================================== */

  onValue(ref(db, ".info/serverTimeOffset"), (snap) => {
    const val = snap.val();
    if (typeof val === "number" && Number.isFinite(val)) {
      serverTimeOffsetMs = val;
    }
  });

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

  // Calculate unified battle score: 2 PTS/min + 10 PTS/task + 15 PTS speed bonus if first to finish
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
    const u = auth.currentUser;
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

  // Push battle lifecycle events to Taskora's native Notification drawer + toast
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
      type === "success" ? "fa-circle-check" : type === "error" || type === "penalty" ? "fa-circle-exclamation" : "fa-bell"
    }" style="margin-right:6px;"></i><span>${esc(msg)}</span>`;
    stack.appendChild(item);
    setTimeout(() => {
      item.style.opacity = "0";
      setTimeout(() => item.remove(), 250);
    }, 3400);
  }

  // Show errors as an unmistakable centered popup modal + toast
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
     TASKORA THEME & NOTIFICATION BADGE SYNC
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
      /* HEADER — FIXED EDGE-TO-EDGE FLEX LAYOUT MATCHING TASKORA */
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

      /* GAMING RANK BADGE & HUD ACCENTS */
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
        background: color-mix(in srgb, var(--tka-accent) 20%, rgba(15, 23, 42, 0.85));
        border: 1px solid color-mix(in srgb, var(--tka-accent) 48%, transparent);
        color: #e0e7ff;
      }
      .tka-vs-crest {
        position: relative;
        width: 34px;
        height: 34px;
        border-radius: 11px;
        background: linear-gradient(135deg, rgba(245, 158, 11, 0.22), rgba(244, 63, 94, 0.22));
        border: 1px solid rgba(251, 191, 36, 0.42);
        box-shadow: 0 0 18px rgba(245, 158, 11, 0.25);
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
        box-shadow: 0 0 8px #34d399;
        display: inline-block;
        animation: tkaPulseDot 1.6s ease-in-out infinite;
      }
      @keyframes tkaPulseDot {
        0%, 100% { opacity: 1; transform: scale(1); }
        50% { opacity: 0.45; transform: scale(0.8); }
      }
      .tka-momentum-bar {
        display: flex;
        height: 6px;
        border-radius: 999px;
        overflow: hidden;
        background: rgba(2, 6, 23, 0.8);
        border: 1px solid rgba(255, 255, 255, 0.08);
      }
      .tka-momentum-you {
        height: 100%;
        background: linear-gradient(90deg, var(--tka-accent), #22d3ee);
        transition: width 0.45s cubic-bezier(0.22, 1, 0.36, 1);
      }
      .tka-momentum-opp {
        height: 100%;
        background: linear-gradient(90deg, #f59e0b, #f43f5e);
        transition: width 0.45s cubic-bezier(0.22, 1, 0.36, 1);
      }

      .tka-arena-body {
        width: 100%;
        max-width: 36rem;
        margin: 0 auto;
        padding: 16px 16px calc(32px + env(safe-area-inset-bottom, 0px));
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
        border-radius: 28px;
        padding: 18px;
        box-shadow: 0 24px 48px -24px rgba(0, 0, 0, 0.85), inset 0 1px 0 rgba(255, 255, 255, 0.07);
        color: #f1f5f9;
        animation: tkaCardIn 0.26s cubic-bezier(0.16, 1, 0.3, 1) both;
      }
      .tka-subcard {
        background: var(--tka-sub-bg);
        border: 1px solid var(--tka-border);
        border-radius: 20px;
      }
      @keyframes tkaCardIn {
        from { opacity: 0; transform: translateY(10px) scale(0.99); }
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

      .tka-back-btn {
        background: rgba(255, 255, 255, 0.05);
        border: 1px solid var(--tka-border);
        border-radius: 12px;
        color: #cbd5e1;
        font-size: 11.5px;
        font-weight: 700;
        display: inline-flex;
        align-items: center;
        gap: 6px;
        cursor: pointer;
        padding: 7px 11px;
      }
      .tka-back-btn:hover { color: #ffffff; background: rgba(255, 255, 255, 0.09); }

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
        transition: width 0.4s ease;
      }

      /* ACTIVE TIMER SCREEN — WITH TOPBAR HEADER ON ALL SCREENS */
      #battleTimerScreen.tka-upgraded {
        position: fixed !important;
        inset: 0 !important;
        width: 100vw;
        width: 100dvw;
        min-height: 100vh;
        min-height: 100dvh;
        height: 100dvh;
        z-index: 9990 !important;
        background:
          radial-gradient(60% 40% at 90% -5%, var(--tka-glow) 0%, transparent 70%),
          radial-gradient(50% 35% at -10% 30%, rgba(34, 211, 238, 0.07) 0%, transparent 70%),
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
        max-width: 100%;
        margin: 0 auto;
        padding: 12px 14px calc(18px + env(safe-area-inset-bottom, 0px));
        flex: 1;
        display: flex;
        flex-direction: column;
      }
      .tka-timer-shell > .tka-card {
        width: 100%;
        flex: 1;
        padding: 18px 16px;
        border-radius: 26px;
        display: flex;
        flex-direction: column;
        justify-content: space-between;
      }

      .tka-ring-box {
        position: relative;
        width: clamp(205px, 54vw, 248px);
        height: clamp(205px, 54vw, 248px);
        display: flex;
        align-items: center;
        justify-content: center;
      }
      .tka-timer-controls {
        display: grid;
        grid-template-columns: 1fr auto auto;
        gap: 8px;
        align-items: stretch;
        margin-bottom: 12px;
      }
      .tka-timer-hud {
        padding: 11px 12px;
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 6px;
        align-items: center;
      }

      .tka-opp-pill {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        padding: 3px 9px;
        border-radius: 999px;
        font-size: 10px;
        font-weight: 700;
      }
      .tka-opp-pill.waiting {
        background: rgba(251, 191, 36, 0.14);
        border: 1px solid rgba(251, 191, 36, 0.3);
        color: #fbbf24;
      }
      .tka-opp-pill.in_progress {
        background: color-mix(in srgb, var(--tka-accent) 18%, transparent);
        border: 1px solid color-mix(in srgb, var(--tka-accent) 38%, transparent);
        color: #c7d2fe;
      }
      .tka-opp-pill.completed {
        background: rgba(52, 211, 153, 0.15);
        border: 1px solid rgba(52, 211, 153, 0.32);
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
        top: 68px;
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
     AVATAR & INLINE SVG ICONS
     ========================================================================== */

  function getGamerAvatarPreset(avatarId) {
    return GAMER_AVATARS.find((g) => g.id === avatarId) || null;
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
    const gamerPreset = avatarOpt?.avatarId ? getGamerAvatarPreset(avatarOpt.avatarId) : null;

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
    const gamerPreset = avatarOpt?.avatarId ? getGamerAvatarPreset(avatarOpt.avatarId) : null;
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
    const gamerPreset = avatarOpt?.avatarId ? getGamerAvatarPreset(avatarOpt.avatarId) : null;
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
     ARENA SHELL & MODAL DOM BOOTSTRAP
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
      document.body.appendChild(timerScreen);
    }
    if (!timerScreen.classList.contains("tka-upgraded")) {
      timerScreen.classList.add("tka-upgraded");
      timerScreen.innerHTML = `
        <header class="tka-topbar">
          <div class="tka-topbar-inner">
            <div class="tka-topbar-left">
              <button type="button" class="tka-icon-btn" onclick="taskoraCloseBattleTimer()" aria-label="Back to Lobby">
                <i class="fa-solid fa-arrow-left" style="font-size:13px;"></i>
              </button>
              <div class="tka-topbar-titles">
                <div style="display:flex;align-items:center;gap:6px;font-size:10.5px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:#34d399;line-height:1.1;margin-bottom:3px;">
                  <span class="tka-live-dot"></span><span>Live Focus Battle</span>
                </div>
                <h1 id="battleTimerTitle" style="font-size:16.5px;font-weight:800;color:#ffffff;margin:0;line-height:1.15;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">Focus Battle</h1>
              </div>
            </div>
            <div class="tka-topbar-right">
              <button type="button" class="tka-icon-btn" onclick="taskoraOpenNotifications()" aria-label="Notifications">
                <i class="fa-regular fa-bell" style="font-size:13px;"></i>
                <span class="tka-bell-badge tka-hidden">0</span>
              </button>
            </div>
          </div>
        </header>

        <div class="tka-timer-shell">
          <div class="tka-card">
            <div>
              <div class="tka-subcard" style="padding:12px 14px;display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:8px;">
                <div style="display:flex;align-items:center;gap:10px;min-width:0;flex:1;">
                  <div id="battleMyAvatarBox" class="tka-avatar sm"><span id="battleMyAvatar">YO</span></div>
                  <div style="min-width:0;">
                    <div id="battleMyName" style="font-size:13.5px;font-weight:800;color:#ffffff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">You</div>
                    <div id="battleMyProgressLabel" class="tka-mono" style="font-size:10.5px;color:#94a3b8;">00:00 / 30:00</div>
                    <div id="battleMyScorePill" class="tka-mono" style="font-size:12px;font-weight:800;color:#fbbf24;margin-top:1px;">0 PTS</div>
                  </div>
                </div>

                <div class="tka-vs-crest">VS</div>

                <div style="display:flex;align-items:center;justify-content:flex-end;gap:10px;min-width:0;flex:1;text-align:right;">
                  <div style="min-width:0;">
                    <div id="battleOppName" style="font-size:13.5px;font-weight:800;color:#ffffff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">Rival</div>
                    <div style="margin-top:2px;">
                      <span id="battleOppStatusPill" class="tka-opp-pill waiting">Waiting</span>
                    </div>
                    <div id="battleOppScorePill" class="tka-mono" style="font-size:12px;font-weight:800;color:#38bdf8;margin-top:2px;">0 PTS</div>
                  </div>
                  <div id="battleOppAvatarBox" class="tka-avatar rival sm"><span id="battleOppAvatar">?</span></div>
                </div>
              </div>

              <div class="tka-momentum-bar" style="margin-bottom:10px;" title="Live Score Momentum">
                <div id="battleMomentumYou" class="tka-momentum-you" style="width:50%;"></div>
                <div id="battleMomentumOpp" class="tka-momentum-opp" style="width:50%;"></div>
              </div>
            </div>

            <div style="margin-bottom:10px;">
              <div style="display:flex;justify-content:space-between;font-size:11px;font-weight:700;margin-bottom:5px;">
                <span id="battleModeGoalHint" style="color:#94a3b8;">First to finish wins</span>
                <span id="battleMyProgressText" class="tka-mono" style="color:#e2e8f0;">0%</span>
              </div>
              <div class="tka-prog-track">
                <div id="battleMyProgress" class="tka-prog-fill" style="width:0%"></div>
              </div>
            </div>

            <div style="position:relative;display:flex;align-items:center;justify-content:center;flex:1;margin:8px 0 12px;">
              <div class="tka-ring-box">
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
                    style="transition:stroke-dashoffset 0.35s linear;"
                  />
                </svg>
                <div style="position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:8px;">
                  <div id="battleTimerClock" class="tka-mono" style="font-size:38px;font-weight:800;color:#ffffff;letter-spacing:-0.03em;line-height:1;">25:00</div>
                  <div id="battlePomodoroPhase" style="font-size:11px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:#a5b4fc;margin-top:7px;">Focus</div>
                  <div id="battlePomodoroSession" class="tka-mono" style="font-size:11px;color:#64748b;margin-top:3px;">1 / 4</div>
                </div>
              </div>
            </div>

            <div>
              <div id="battlePomodoroControls" class="tka-timer-controls">
                <button id="battleTimerToggle" type="button" class="tka-btn tka-btn-primary" onclick="taskoraToggleBattleTimer()" style="width:100%;">
                  <i class="fa-solid fa-play"></i><span>Start</span>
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
                  <div style="font-size:10px;font-weight:600;color:#64748b;">Pool</div>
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

          <div style="display:flex;align-items:center;gap:12px;margin-bottom:12px;">
            <div id="tkaEditAvatarPreview" class="tka-avatar lg">PL</div>
            <div style="flex:1;min-width:0;">
              <label class="tka-label" for="taskoraNameEditInput" style="margin-bottom:4px;">Fighter Name</label>
              <input id="taskoraNameEditInput" type="text" maxlength="24" class="tka-input" placeholder="Fighter name" oninput="taskoraRefreshEditAvatarPreview()" />
            </div>
          </div>

          <button type="button" class="tka-btn tka-btn-ghost" style="width:100%;min-height:38px;margin-bottom:12px;font-size:12px;" onclick="taskoraSyncProfileNameAndPic()">
            <i class="fa-solid fa-user-check" style="color:var(--accent-primary);"></i> Use Same as Taskora Profile
          </button>

          <div style="margin-bottom:10px;">
            <div class="tka-label" style="margin-bottom:6px;">Gamer Avatar</div>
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
  }

  /* ==========================================================================
     FIREBASE LISTENERS & POINT-BASED SETTLEMENT
     ========================================================================== */

  function watchPrivateSelection(code) {
    if (privateListeners[code]) return;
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

          // Notify opponent join & reveal
          if (prev && prev.status === "open" && (ch.status === "ready" || ch.status === "active")) {
            const opp = Object.values(ch.members || {}).find((m) => m.uid !== uid);
            pushBattleNotification(
              "Rival Joined!",
              `${opp?.name || "Opponent"} joined "${ch.title || "Focus Battle"}".`,
              "success"
            );
          }

          // Notify final score reveal when battle concludes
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
  }

  async function checkBattleCompletionOrDeadline(code, ch) {
    if (!ch || ch.status !== "active" || finalizePending.has(code)) return;
    const members = Object.values(ch.members || {});
    if (members.length < 2) return;

    const mode = getBattleMode(ch);
    const goalMs = Number(ch.goalMinutes || 30) * 60000;
    const deadlinePassed = !!(ch.endsAt && nowMs() >= Number(ch.endsAt));

    // Record my own completion timestamp as soon as I hit the focus target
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
        await runTransaction(ref(db, "challenges/" + code + "/members/" + uid), (cur) => {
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

    // Mode 1 ("timer"): First player to complete the focus timer wins immediately!
    // Mode 2 ("minitasks"): Finishes when both complete or deadline passes; first finisher gets +15 PTS speed bonus & total points decides!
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

        // Determine who finished their focus timer first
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
          // Focus Timer Mode: First to finish the focus timer wins!
          if (firstFinisherUid) {
            winner = curMembers.find((m) => m.uid === firstFinisherUid) || p1;
          } else if (Math.abs(r1.totalBattleScore - r2.totalBattleScore) < 0.05) {
            isDraw = true;
          } else {
            winner = r1.totalBattleScore > r2.totalBattleScore ? p1 : p2;
          }
        } else {
          // Timer + Tasks Mode: Total points (focus pts + task pts + first-finish bonus) decides winner!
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
    const me = ch?.members?.[uid];
    if (!me || me.stakePaid || stakePending.has(code)) return;
    stakePending.add(code);
    try {
      if (points() < Number(ch.stake)) {
        throw Error("Not enough points to pay your stake.");
      }
      const tx = await runTransaction(ref(db, "challenges/" + code + "/members/" + uid), (cur) => {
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

  // Intercept host "Challenge code error" popups from GitHub script loaders and open the Arena cleanly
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

    document.addEventListener(
      "click",
      (ev) => {
        const target = ev.target;
        if (!target || target.closest?.("#tkaFullArena")) return;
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
            handleInterceptedError();
          }
        }
      },
      true
    );
  }

  async function refundCancelledStake(code, ch) {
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
      </div>
    `;
  }

  function renderRegistrationView() {
    const host = getHostProfileInfo();
    const initialVal = esc($("challengePlayerName")?.value || host.name || "");
    return `
      <div class="tka-card" style="max-width:400px;width:100%;margin:auto;">
        <div style="display:flex;align-items:center;gap:12px;margin-bottom:14px;">
          ${avatarHTML(initialVal || "Player", "", "lg", { avatarId: selectedRegAvatarId })}
          <div>
            <h2 class="tka-title" style="font-size:18px;">Fighter Profile</h2>
            <div style="font-size:12px;color:#94a3b8;margin-top:2px;">Choose your callsign & gamer avatar</div>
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
          <div class="tka-label">Gamer Avatar</div>
          <div class="tka-gamer-grid">
            ${GAMER_AVATARS.map(
              (g) => `
              <button
                type="button"
                class="tka-gamer-opt ${selectedRegAvatarId === g.id ? "selected" : ""}"
                onclick="taskoraSelectRegAvatar('${g.id}')"
              >
                <span class="tka-gamer-badge" style="background:${g.grad};"><img src="${esc(g.url)}" alt="${esc(g.label)}" loading="lazy" /></span>
                <span style="font-size:10px;font-weight:700;">${g.label}</span>
              </button>
            `
            ).join("")}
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
      <div style="display:flex;flex-direction:column;gap:14px;">
        <div class="tka-card">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:16px;">
            <div style="display:flex;align-items:center;gap:12px;min-width:0;">
              ${avatarHTML(displayName, "", "lg", playerProfile)}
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
    const rows = Object.entries(publicChallenges)
      .filter(([, ch]) => ch && ch.status === "open" && ch.createdBy !== uid)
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
                      ${avatarHTML(ch.creatorName || "Host", "rival", "sm", { avatarId: ch.creatorAvatarId, photoUrl: ch.creatorPhotoUrl })}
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
            ${avatarHTML(p ? rivalName : "?", "rival", "lg", { avatarId: p?.rivalAvatarId, photoUrl: p?.rivalPhotoUrl })}
            <span style="font-size:12px;font-weight:700;color:#e2e8f0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%;">${esc(rivalName)}</span>
          </div>
        </div>

        <button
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
      uid,
      playerName: playerProfile?.name || "",
      playerAvatarId: playerProfile?.avatarId || "",
      playerPhotoUrl: playerProfile?.photoUrl || "",
      regAvatarId: selectedRegAvatarId,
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
    if (currentView === "create" || currentView === "find") {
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
      const mainNavBtn = document.querySelector(
        '[data-tab="tasks"], [data-view="tasks"], [data-view="main"], #navTasksBtn, #tasksTabBtn'
      );
      if (mainNavBtn && typeof mainNavBtn.click === "function") {
        try {
          mainNavBtn.click();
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
      syncTaskSelectionForm(createForm);
    }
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
    const id = String(miniTaskId || "");
    const setIds = new Set(formObj.selectedMiniTaskIds || []);
    if (setIds.has(id)) setIds.delete(id);
    else setIds.add(id);
    formObj.selectedMiniTaskIds = Array.from(setIds);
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

  window.taskoraSetFindLayout = (layout) => {
    findLayout = layout === "list" ? "list" : "grid";
    render(true);
  };

  window.taskoraToggleDiagnostics = () => {
    diagOpen = !diagOpen;
    render(true);
  };

  window.taskoraToggleHistoryRow = (code) => {
    expandedHistoryCode = expandedHistoryCode === code ? null : code;
    render(true);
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
    render(true);
  };

  window.taskoraQuickSetGoal = (val, unit) => {
    createForm.goalValue = Math.max(1, Number(val) || 1);
    createForm.goalUnit = unit === "hr" ? "hr" : "min";
    render(true);
  };

  window.taskoraQuickSetDeadline = (val, unit) => {
    createForm.deadlineValue = Math.max(1, Number(val) || 1);
    createForm.deadlineUnit = unit === "hr" ? "hr" : "min";
    render(true);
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
        if ($("tkaPrizeBadge")) $("tkaPrizeBadge").textContent = createForm.stake * 2 + " PTS";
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

  window.taskoraOpenJoinCode = (code) => {
    isChallengeOpen = true;
    const clean = String(code || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
    joinInputCode = clean;
    currentView = "join";
    if (clean.length === 6) {
      window.taskoraLookupJoinCode(clean);
    } else {
      joinPreview = null;
      joinLookupError = clean ? "Code must be 6 characters." : "";
      render(true);
    }
  };

  window.taskoraLookupJoinCode = async (rawCode) => {
    const code = String(rawCode || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
    joinInputCode = code;
    joinLookupError = "";
    if (code.length !== 6) {
      joinPreview = null;
      joinLookupError = "Enter a 6-character code.";
      render(true);
      return;
    }

    if (publicChallenges[code]) {
      const pub = publicChallenges[code];
      joinPreview = {
        code,
        mode: getBattleMode(pub),
        title: pub.title || "Focus Battle",
        rivalName: pub.creatorName || "Player",
        rivalAvatarId: pub.creatorAvatarId || "",
        rivalPhotoUrl: pub.creatorPhotoUrl || "",
        stake: Number(pub.stake || 0),
        goalMinutes: Number(pub.goalMinutes || 30),
        deadlineHours: Number(pub.deadlineHours || 12),
        deadlineMinutes: Number(pub.deadlineMinutes || 0) || undefined,
      };
      if (joinPreview.mode === "minitasks") syncTaskSelectionForm(joinTaskForm);
      render(true);
      return;
    }

    joinLookupPending = true;
    render(true);
    try {
      const snap = await get(ref(db, "challenges/" + code));
      if (!snap.exists()) {
        joinPreview = null;
        joinLookupError = "Battle not found.";
      } else {
        const ch = snap.val();
        const hostMember = ch.members?.[ch.createdBy] || Object.values(ch.members || {})[0];
        joinPreview = {
          code,
          mode: getBattleMode(ch),
          title: ch.title || "Focus Battle",
          rivalName: hostMember?.name || "Player",
          rivalAvatarId: hostMember?.avatarId || "",
          rivalPhotoUrl: hostMember?.photoUrl || "",
          stake: Number(ch.stake || 0),
          goalMinutes: Number(ch.goalMinutes || 30),
          deadlineHours: Number(ch.deadlineHours || 12),
          deadlineMinutes: Number(ch.deadlineMinutes || 0) || undefined,
        };
        if (joinPreview.mode === "minitasks") syncTaskSelectionForm(joinTaskForm);
      }
    } catch (e) {
      joinPreview = null;
      joinLookupError = permHint(e);
    } finally {
      joinLookupPending = false;
      render(true);
    }
  };

  /* ==========================================================================
     POMODORO ENGINE
     ========================================================================== */

  function ensureBattlePomodoro(ch, me) {
    if (typeof window.taskoraEnsureBattlePomodoro !== "function") return null;
    const task = window.taskoraEnsureBattlePomodoro(ch, me);
    if (task && task.focus) {
      const effWork = getEffectiveWorkMinutes(ch, task);
      const goalMin = Math.max(1, Number(ch?.goalMinutes ?? ch?.goal ?? effWork));
      task.focus.totalMin = goalMin;
      task.focus.workMin = Math.min(25, effWork);
      task.focus.shortMin = Number(task.focus.shortMin) || 5;
      task.focus.longMin = Number(task.focus.longMin) || 15;
      task.focus.every = Number(task.focus.every) || 4;
    }
    return task;
  }

  window.taskoraOpenBattleTimer = () => {
    const code = activeCode;
    const ch = allChallenges[code];
    const me = ch?.members?.[uid];
    if (!ch || ch.status !== "active" || !me) {
      showError("Battle is not active yet.");
      return;
    }
    ensureBattlePomodoro(ch, me);
    if (getBattleMode(ch) === "minitasks") {
      watchPrivateSelection(code);
    }
    ensureArenaOverlays();
    const screen = $("battleTimerScreen");
    if (screen) {
      screen.dataset.challengeCode = code;
      screen.classList.add("active");
    }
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
    isChallengeOpen = true;
    render(true);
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
    const goalMs = Number(ch.goalMinutes || 30) * 60000;
    const valid = getValidElapsedMs(me, goalMs);
    const scoreObj = computeBattleScore(
      valid,
      Number(me.completedMiniTasksCount || 0),
      getBattleMode(ch) === "minitasks"
    );
    const patch = {
      elapsedMs: valid,
      runningSince: running ? nowMs() : null,
      stage: valid >= goalMs ? "completed" : valid > 0 || running ? "in_progress" : "waiting",
      battleScore: scoreObj.totalPoints,
      updatedAt: nowMs(),
    };
    await update(ref(db, "challenges/" + activeCode + "/members/" + uid), patch);
  };

  window.taskoraBattlePomodoroGoalComplete = async () => {
    const code = activeCode;
    const ch = allChallenges[code];
    const me = ch?.members?.[uid];
    if (!ch || !me) return;
    const total = Number(ch.goalMinutes || 30) * 60000;
    const scoreObj = computeBattleScore(
      total,
      Number(me.completedMiniTasksCount || 0),
      getBattleMode(ch) === "minitasks"
    );
    try {
      await runTransaction(ref(db, "challenges/" + code + "/members/" + uid), (cur) => {
        if (!cur || cur.finishedAt) return;
        cur.elapsedMs = total;
        cur.runningSince = null;
        cur.finishedAt = nowMs();
        cur.stage = "completed";
        cur.battleScore = scoreObj.totalPoints;
        return cur;
      });
      await checkBattleCompletionOrDeadline(code, allChallenges[code]);
      notifyToast("Focus target reached! Points locked in.", "success");
      updateBattleTimerUI();
    } catch (e) {
      showError(e.message);
    }
  };

  window.taskoraToggleBattleTimer = async () => {
    const code = activeCode;
    const ch = allChallenges[code];
    const me = ch?.members?.[uid];
    if (!ch || ch.status !== "active" || !me) return;

    const goalMs = Number(ch.goalMinutes || 30) * 60000;
    if (me.finishedAt || getValidElapsedMs(me, goalMs) >= goalMs) {
      notifyToast("Focus target already completed.", "info");
      return;
    }

    const task = ensureBattlePomodoro(ch, me);
    if (task && typeof window.taskoraBattlePomodoroLocalToggle === "function") {
      const appState = state();
      const ft = appState?.focusTimer;
      if (ft && ft.taskId !== task.id) {
        notifyToast("Stop your active Taskora focus timer first.", "penalty");
        return;
      }
      if (!appState.focusTimer) {
        const effWork = getEffectiveWorkMinutes(ch, task);
        const min = Math.min(
          effWork,
          Math.max(1, Number(task.focus.totalMin || effWork) - Number(task.focus.doneMin || 0))
        );
        task.focus.workMin = effWork;
        appState.focusTimer = {
          taskId: task.id,
          phase: "work",
          phaseMin: min,
          endsAt: null,
          pausedLeft: min * 60000,
        };
      }
      window.taskoraBattlePomodoroLocalToggle(task.id);
      await window.taskoraBattlePomodoroSync();
      updateBattleTimerUI();
      return;
    }

    try {
      await runTransaction(ref(db, "challenges/" + code + "/members/" + uid), (cur) => {
        if (!cur || cur.finishedAt) return;
        const now = nowMs();
        if (cur.runningSince) {
          const valid = getValidElapsedMs(cur, goalMs);
          cur.elapsedMs = valid;
          cur.runningSince = null;
          cur.pausedAt = now;
          if (valid >= goalMs) {
            cur.finishedAt = now;
            cur.stage = "completed";
          } else {
            cur.stage = "in_progress";
          }
        } else {
          cur.runningSince = now;
          cur.stage = "in_progress";
        }
        cur.updatedAt = now;
        return cur;
      });
      updateBattleTimerUI();
    } catch (e) {
      showError(permHint(e));
    }
  };

  window.taskoraBattleRestart = async () => {
    const ch = allChallenges[activeCode];
    const me = ch?.members?.[uid];
    if (!ch || ch.status !== "active" || !me) return;
    const task = ensureBattlePomodoro(ch, me);
    if (!task) return;
    const appState = state();
    const ft = appState?.focusTimer;
    if (!ft || ft.taskId !== task.id) return;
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
      ft.phase === "work" ? workMins : ft.phase === "long" ? task.focus.longMin || 15 : task.focus.shortMin || 5;
    ft.pausedLeft = ft.phaseMin * 60000;
    ft.endsAt = null;
    if (typeof window.holdAwake === "function") window.holdAwake(false);
    save();
    await window.taskoraBattlePomodoroSync?.();
    updateBattleTimerUI();
  };

  window.taskoraBattleSkip = async () => {
    const ch = allChallenges[activeCode];
    const me = ch?.members?.[uid];
    if (!ch || ch.status !== "active" || !me) return;
    const task = ensureBattlePomodoro(ch, me);
    if (!task) return;
    const appState = state();
    const ft = appState?.focusTimer;
    if (!ft || ft.taskId !== task.id) return;
    if (ft.phase === "work") {
      if (typeof window.accrueFocus === "function") window.accrueFocus(task, ft, false);
      if (typeof window.flushFocusLog === "function") window.flushFocusLog(task, ft, false);
      const every = Number(task.focus.every) || 4;
      const long = ((task.focus.sessions || 0) + 1) % every === 0;
      const phase = long ? "long" : "short";
      const mins = long ? Number(task.focus.longMin) || 15 : Number(task.focus.shortMin) || 5;
      appState.focusTimer = {
        taskId: task.id,
        phase,
        phaseMin: mins,
        endsAt: null,
        pausedLeft: mins * 60000,
      };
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

  window.taskoraToggleBattleChecklistItem = async (miniTaskId) => {
    const code = activeCode;
    const ch = allChallenges[code];
    const me = ch?.members?.[uid];
    if (!ch || ch.status !== "active" || !me || getBattleMode(ch) !== "minitasks") return;

    const goalMs = Number(ch.goalMinutes || 30) * 60000;
    if (me.finishedAt || getValidElapsedMs(me, goalMs) >= goalMs) return;

    const id = String(miniTaskId || "");
    try {
      const tx = await runTransaction(
        ref(db, "challenges/" + code + "/privateSelections/" + uid),
        (cur) => {
          if (!cur || !Array.isArray(cur.miniTasks)) return;
          let changed = false;
          const seen = new Set();
          let completedCount = 0;

          cur.miniTasks = cur.miniTasks.map((mt) => {
            if (!mt) return mt;
            const mtId = String(mt.id);
            if (mtId === id) {
              mt.completed = !mt.completed;
              mt.completedAt = mt.completed ? nowMs() : null;
              changed = true;
            }
            if (mt.completed && !seen.has(mtId)) {
              seen.add(mtId);
              completedCount += 1;
            }
            return mt;
          });

          if (!changed) return;
          cur.completedCount = completedCount;
          cur.miniTaskScore = completedCount * POINTS_PER_MINI_TASK;
          cur.updatedAt = nowMs();
          return cur;
        }
      );

      if (tx.committed && tx.snapshot?.exists()) {
        const updatedPriv = tx.snapshot.val();
        myPrivateSelections[code] = updatedPriv;
        const toggledItem = (updatedPriv.miniTasks || []).find((m) => String(m.id) === id);
        if (toggledItem && updatedPriv.mainTaskId) {
          syncMiniTaskCompletionToMainTaskora(updatedPriv.mainTaskId, id, !!toggledItem.completed);
        }
        const validMs = getValidElapsedMs(me, goalMs);
        const scoreObj = computeBattleScore(validMs, Number(updatedPriv.completedCount || 0), true);
        await update(ref(db, "challenges/" + code + "/members/" + uid), {
          completedMiniTasksCount: Number(updatedPriv.completedCount || 0),
          battleScore: scoreObj.totalPoints,
          updatedAt: nowMs(),
        }).catch(() => {});
        updateBattleTimerUI();
      }
    } catch (e) {
      showError(permHint(e));
    }
  };

  function renderBattlePrivateChecklist(ch, me, goalMs) {
    const box = $("battlePrivateChecklistBox");
    if (!box) return;
    if (getBattleMode(ch) !== "minitasks") {
      box.classList.add("tka-hidden");
      box.innerHTML = "";
      return;
    }

    box.classList.remove("tka-hidden");
    const priv = myPrivateSelections[activeCode] || {};
    const items = Array.isArray(priv.miniTasks) ? priv.miniTasks : [];
    const completedCount = Number(priv.completedCount || 0);
    const battlePts = completedCount * POINTS_PER_MINI_TASK;
    const isMyTimerDone = !!(me?.finishedAt || getValidElapsedMs(me, goalMs) >= goalMs);

    box.innerHTML = `
      <div class="tka-subcard" style="padding:11px;">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:7px;">
          <span style="font-size:12px;font-weight:700;color:#ffffff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(priv.mainTaskTitle || "Tasks")}</span>
          <span class="tka-mono" style="font-size:12px;font-weight:800;color:#fbbf24;flex-shrink:0;">+${battlePts} PTS (${completedCount}/${items.length})</span>
        </div>

        <div style="display:flex;flex-direction:column;gap:5px;max-height:145px;overflow-y:auto;">
          ${
            items.length
              ? items
                  .map((mt) => {
                    const done = !!mt.completed;
                    return `
                      <button
                        type="button"
                        ${isMyTimerDone ? "disabled" : ""}
                        onclick="taskoraToggleBattleChecklistItem('${escJsAttr(mt.id)}')"
                        style="width:100%;display:flex;align-items:center;gap:9px;padding:8px 10px;border-radius:12px;background:${
                          done ? "rgba(52,211,153,0.12)" : "var(--tka-input-bg)"
                        };border:1px solid ${
                          done ? "rgba(52,211,153,0.35)" : "var(--tka-border)"
                        };color:#f1f5f9;text-align:left;cursor:${isMyTimerDone ? "default" : "pointer"};"
                      >
                        <i class="fa-solid ${done ? "fa-square-check" : "fa-square"}" style="color:${
                          done ? "#34d399" : "#64748b"
                        };font-size:14px;"></i>
                        <span style="flex:1;min-width:0;font-size:12px;font-weight:600;text-decoration:${
                          done ? "line-through" : "none"
                        };color:${done ? "#94a3b8" : "#f1f5f9"};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(
                          mt.title
                        )}</span>
                        <span class="tka-mono" style="font-size:10px;font-weight:700;color:${done ? "#34d399" : "#fbbf24"};">+${POINTS_PER_MINI_TASK}</span>
                      </button>
                    `;
                  })
                  .join("")
              : `<div style="font-size:11px;color:#64748b;text-align:center;padding:6px;">No mini-tasks</div>`
          }
        </div>
      </div>
    `;
  }

  function updateBattleTimerUI() {
    const ch = allChallenges[activeCode];
    if (!ch) return;
    const me = ch.members?.[uid];
    const opp = Object.values(ch.members || {}).find((m) => m.uid !== uid);
    const goalMs = Number(ch.goalMinutes || 30) * 60000;
    const mineMs = getValidElapsedMs(me, goalMs);
    const oppMs = getValidElapsedMs(opp, goalMs);
    const deadlineLeftMs = Math.max(0, Number(ch.endsAt || 0) - nowMs());
    const isMyDone = !!(me?.finishedAt || mineMs >= goalMs);
    const isMini = getBattleMode(ch) === "minitasks";

    const myCompletedTasks = Number(
      myPrivateSelections[activeCode]?.completedCount ?? me?.completedMiniTasksCount ?? 0
    );
    const oppCompletedTasks = Number(opp?.completedMiniTasksCount ?? 0);
    const myScoreObj = computeBattleScore(mineMs, myCompletedTasks, isMini);
    const oppScoreObj = computeBattleScore(oppMs, oppCompletedTasks, isMini);

    const totalBothPts = myScoreObj.totalPoints + oppScoreObj.totalPoints;
    const youSharePct =
      totalBothPts > 0 ? Math.max(12, Math.min(88, Math.round((myScoreObj.totalPoints / totalBothPts) * 100))) : 50;
    if ($("battleMomentumYou")) $("battleMomentumYou").style.width = youSharePct + "%";
    if ($("battleMomentumOpp")) $("battleMomentumOpp").style.width = 100 - youSharePct + "%";

    const put = (id, v) => {
      if ($(id)) $(id).textContent = v;
    };

    put("battleResultTitle", isFailed ? "Expired" : isDraw ? "Draw!" : isWin ? "Victory!" : "Defeat");
    if ($("battleResultTitle")) {
      $("battleResultTitle").style.color = isFailed
        ? "#fbbf24"
        : isDraw
        ? "#22d3ee"
        : isWin
        ? "#34d399"
        : "#fb7185";
    }

    put(
      "battleResultText",
      isFailed
        ? "Goal period passed"
        : isDraw
        ? "Equal score · Stakes refunded"
        : ch.resultReason === "forfeit"
        ? isWin
          ? "Opponent forfeited"
          : "You forfeited"
        : ch.resultReason === "first_finish"
        ? isWin
          ? "You finished the focus timer first!"
          : "Opponent finished the focus timer first"
        : isWin
        ? "Highest total battle points!"
        : "Opponent earned more total battle points"
    );

    put(
      "battlePrizeAmount",
      isFailed
        ? "0 PTS"
        : isDraw
        ? "Refunded"
        : isWin
        ? "+" + amount + " PTS"
        : "−" + Number(ch.stake || 0) + " PTS"
    );
    if ($("battlePrizeAmount")) {
      $("battlePrizeAmount").style.color = isFailed
        ? "#fbbf24"
        : isDraw
        ? "#22d3ee"
        : isWin
        ? "#fbbf24"
        : "#fb7185";
    }

    if ($("battleResultComparison")) {
      $("battleResultComparison").innerHTML = buildResultComparisonHTML(ch);
    }

    if ($("battleResultIcon")) {
      $("battleResultIcon").innerHTML = isFailed
        ? hourglassSVG(76)
        : isDraw
        ? scaleDrawSVG(80)
        : isWin
        ? trophySVG(80)
        : crossedSwordsSVG(80);
    }

    if ($("battleClaimButton")) {
      $("battleClaimButton").classList.toggle("tka-hidden", !isWin || claimed);
      $("battleClaimButton").disabled = false;
      $("battleClaimButton").textContent = "Claim " + amount + " PTS";
    }

    $("battleResultModal")?.classList.add("active");
    syncBodyScrollLock();
  };

  window.taskoraCloseResult = () => {
    $("battleResultModal")?.classList.remove("active");
    resultShownCode = activeCode;
    activeCode = "";
    currentView = "lobby";
    isChallengeOpen = true;
    render(true);
    syncBodyScrollLock();
  };

  window.taskoraClaimPrize = async () => {
    const ch = allChallenges[activeCode];
    const me = ch?.members?.[uid];
    if (!ch || ch.status !== "completed" || ch.winnerUid !== uid || !me) return;
    const btn = $("battleClaimButton");
    if (btn) {
      btn.disabled = true;
      btn.textContent = "Claiming…";
    }
    try {
      const tx = await runTransaction(ref(db, "challenges/" + activeCode + "/members/" + uid), (cur) => {
        if (!cur || cur.payoutApplied) return;
        cur.payoutApplied = true;
        cur.payoutAppliedAt = nowMs();
        return cur;
      });
      if (tx.committed) {
        me.payoutApplied = true;
        const reward = Number(ch.stake || 0) * 2;
        changePoints(reward);
        pushBattleNotification("Prize Claimed!", `+${reward} PTS added to your balance.`, "success");
      } else if (!me.payoutApplied) {
        throw Error("Could not claim reward.");
      }
      $("battleResultModal")?.classList.remove("active");
      syncBodyScrollLock();
      render(true);
    } catch (e) {
      showError(e.message);
      if (btn) {
        btn.disabled = false;
        btn.textContent = "Retry Claim";
      }
    }
  };

  window.taskoraConfirmCancel = (title, desc, confirmLabel) =>
    new Promise((resolve) => {
      ensureArenaOverlays();
      const modal = $("tkaConfirmCancelModal");
      const yes = $("tkaConfirmYes");
      const no = $("tkaConfirmNo");
      if (!modal || !yes || !no) return resolve(true);
      if ($("tkaConfirmTitle")) $("tkaConfirmTitle").textContent = title || "Leave Battle?";
      if ($("tkaConfirmDesc")) {
        $("tkaConfirmDesc").textContent = desc || "Leaving an active battle counts as a forfeit.";
      }
      yes.textContent = confirmLabel || "Confirm";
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
     CHALLENGE ACTIONS
     ========================================================================== */

  window.taskoraBackToChallengeList = () => {
    activeCode = "";
    autoOpenTimerCode = "";
    currentView = "lobby";
    isChallengeOpen = true;
    render(true);
  };

  window.taskoraToggleFullHistory = () => {
    window.taskoraFullHistory = !window.taskoraFullHistory;
    render(true);
  };

  window.taskoraOpenBet = (code) => {
    isChallengeOpen = true;
    activeCode = code;
    currentView = "match";
    resultShownCode = "";
    if (allChallenges[code]?.status === "active") {
      autoOpenTimerCode = code;
    }
    render(true);
  };

  window.taskoraDeleteEnded = async (code) => {
    const ch = allChallenges[code];
    if (!ch || !["completed", "draw", "failed", "cancelled"].includes(ch.status)) return;
    try {
      await update(ref(db, "challenges/" + code), { archived: true, archivedAt: nowMs() });
      activeCode = "";
      currentView = "lobby";
      render(true);
    } catch (e) {
      showError(permHint(e));
    }
  };

  window.taskoraLeaveChallenge = async (code) => {
    code = String(code || activeCode || "");
    const preCh = allChallenges[code];
    const isWaitingOpen = preCh && preCh.status === "open" && preCh.createdBy === uid;
    const isActiveBattle = preCh && preCh.status === "active";
    const confirmed = await window.taskoraConfirmCancel(
      isWaitingOpen ? "Cancel Battle?" : isActiveBattle ? "Forfeit Battle?" : "Leave Battle?",
      isWaitingOpen
        ? "Remove this open battle from the arena?"
        : isActiveBattle
        ? "Your opponent will win the prize pool."
        : "Stakes will be refunded.",
      isWaitingOpen ? "Cancel" : isActiveBattle ? "Forfeit" : "Leave"
    );
    if (!confirmed) return;

    const ch = allChallenges[code];
    const me = ch?.members?.[uid];
    if (!ch || (!me && ch.createdBy !== uid)) return;
    if (!["open", "ready", "active"].includes(ch.status)) return;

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
              endedAt: nowMs(),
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
        activeCode = "";
        autoOpenTimerCode = "";
        currentView = "lobby";
        $("battleTimerScreen")?.classList.remove("active");
        syncBodyScrollLock();
        pushBattleNotification("Battle Cancelled", "Your open battle was removed.", "info");
        render(true);
        return;
      }

      const tx = await runTransaction(ref(db, "challenges/" + code), (cur) => {
        if (!cur || !cur.members?.[uid] || !["ready", "active"].includes(cur.status)) return;
        if (cur.status === "ready") {
          cur.status = "cancelled";
          cur.cancelledBy = uid;
          cur.cancelReason = "player_withdrew";
          cur.endedAt = nowMs();
        } else {
          const other = Object.values(cur.members || {}).find((m) => m && m.uid !== uid);
          if (!other) return;
          cur.status = "completed";
          cur.winnerUid = other.uid;
          cur.winnerName = other.name || "Opponent";
          cur.forfeitBy = uid;
          cur.resultReason = "forfeit";
          cur.endedAt = nowMs();
          if (cur.members[uid]) {
            const gMs = Number(cur.goalMinutes || 30) * 60000;
            cur.members[uid].elapsedMs = getValidElapsedMs(cur.members[uid], gMs);
            cur.members[uid].runningSince = null;
          }
        }
        return cur;
      });
      if (!tx.committed) throw Error("Could not update battle.");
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
      render(true);
      if (ch.status === "active") window.taskoraShowResult?.();
    } catch (e) {
      showError(permHint(e));
    }
  };

  window.taskoraCreateChallenge = async () => {
    const mode = createForm.mode === "minitasks" ? "minitasks" : "timer";
    const title =
      ($("tkaCreateTitle")?.value ?? createForm.title ?? "").trim() ||
      (mode === "minitasks" ? "Mini-Task Sprint" : "Focus Battle");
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
      throw Error("Enter valid focus target, stake, and goal period.");
    }

    let privateSelection = null;
    if (mode === "minitasks") {
      privateSelection = buildPrivateSelectionPayload(createForm);
      if (!privateSelection.miniTasks || privateSelection.miniTasks.length === 0) {
        throw Error("Please select at least one task before creating the battle.");
      }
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
      throw Error("Not enough points.");
    }

    const code = Array.from(
      crypto.getRandomValues(new Uint8Array(6)),
      (b) => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[b % 32]
    ).join("");
    const myName = getMyDisplayName();
    const createdTs = nowMs();

    const basePayload = {
      code,
      mode,
      title,
      createdBy: uid,
      createdAt: createdTs,
      goalMinutes: goal,
      stake,
      deadlineHours: exactDeadlineHours,
      deadlineMinutes,
      status: "open",
      members: {
        [uid]: {
          uid,
          name: myName,
          avatarId: playerProfile?.avatarId || "",
          photoUrl: playerProfile?.photoUrl || "",
          elapsedMs: 0,
          runningSince: null,
          stakePaid: false,
          stage: "waiting",
          battleScore: 0,
          selectedMiniTasksCount: privateSelection ? privateSelection.selectedCount : 0,
          completedMiniTasksCount: 0,
        },
      },
    };

    try {
      await set(ref(db, "challenges/" + code), basePayload);
    } catch (e) {
      if (/permission[_ ]denied/i.test(String(e?.message || e))) {
        delete basePayload.deadlineMinutes;
        basePayload.deadlineHours = Math.max(1, Math.ceil(deadlineMinutes / 60));
        await set(ref(db, "challenges/" + code), basePayload);
      } else {
        throw Error(permHint(e));
      }
    }

    if (mode === "minitasks" && privateSelection) {
      await set(ref(db, "challenges/" + code + "/privateSelections/" + uid), privateSelection);
      myPrivateSelections[code] = privateSelection;
    }

    allChallenges[code] = basePayload;
    prevChallengeStates[code] = { status: "open", memberCount: 1 };
    activeCode = code;
    autoOpenTimerCode = code;
    currentView = "match";
    isChallengeOpen = true;
    await indexCode(code);

    const pubPayload = {
      code,
      mode,
      title,
      createdBy: uid,
      creatorName: myName,
      creatorAvatarId: playerProfile?.avatarId || "",
      creatorPhotoUrl: playerProfile?.photoUrl || "",
      createdAt: createdTs,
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
        await set(ref(db, "publicChallenges/" + code), pubPayload).catch(() => {});
      }
    }

    watchCode(code);
    pushBattleNotification("Battle Created!", `Invite code ${code} is live (${stake * 2} PTS pool).`, "success");
    render(true);
    return code;
  };

  window.taskoraJoinChallenge = async (code) => {
    if (typeof window.taskoraRequestNotificationPermission === "function") {
      window.taskoraRequestNotificationPermission();
    }
    code = String(code || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
    if (code.length !== 6) throw Error("Enter a 6-character code.");

    const found = await watchCode(code);
    const ch = allChallenges[code];
    if (!found || !ch) {
      unwatchCode(code);
      throw Error("Battle not found.");
    }
    if (ch.members && ch.members[uid]) {
      await indexCode(code);
      activeCode = code;
      autoOpenTimerCode = code;
      currentView = "match";
      isChallengeOpen = true;
      render(true);
      return code;
    }
    if (uid === ch.createdBy) throw Error("Cannot join your own battle.");
    if (ch.status !== "open") throw Error("Battle already started or ended.");
    if (points() < Number(ch.stake)) {
      throw Error("Not enough points (stake: " + ch.stake + ").");
    }

    const mode = getBattleMode(ch);
    let privateSelection = null;
    if (mode === "minitasks") {
      privateSelection = buildPrivateSelectionPayload(joinTaskForm);
      if (!privateSelection.miniTasks || privateSelection.miniTasks.length === 0) {
        throw Error("Please select at least one task before joining the battle.");
      }
    }

    let result;
    try {
      result = await runTransaction(ref(db, "challenges/" + code), (cur) => {
        if (!cur || cur.status !== "open" || Object.keys(cur.members || {}).length !== 1) return;
        cur.members = cur.members || {};
        cur.members[uid] = {
          uid,
          name: getMyDisplayName(),
          avatarId: playerProfile?.avatarId || "",
          photoUrl: playerProfile?.photoUrl || "",
          elapsedMs: 0,
          runningSince: null,
          stakePaid: false,
          stage: "waiting",
          battleScore: 0,
          selectedMiniTasksCount: privateSelection ? privateSelection.selectedCount : 0,
          completedMiniTasksCount: 0,
        };
        cur.status = "ready";
        cur.acceptedAt = nowMs();
        if (cur.members[cur.createdBy]) cur.members[cur.createdBy].stakePaid = false;
        return cur;
      });
    } catch (e) {
      throw Error(permHint(e));
    }

    if (!result.committed) throw Error("Battle already accepted.");

    if (mode === "minitasks" && privateSelection) {
      try {
        await set(ref(db, "challenges/" + code + "/privateSelections/" + uid), privateSelection);
        myPrivateSelections[code] = privateSelection;
      } catch (e) {
        throw Error(permHint(e));
      }
    }

    await indexCode(code);
    try {
      await remove(ref(db, "publicChallenges/" + code));
    } catch (_) {}
    activeCode = code;
    autoOpenTimerCode = code;
    currentView = "match";
    isChallengeOpen = true;
    pushBattleNotification("Battle Joined!", `You entered "${ch.title || code}".`, "success");
    render(true);
    return code;
  };

  window.taskoraRefreshPublicChallenges = async () => {
    try {
      const snap = await get(ref(db, "publicChallenges"));
      publicChallenges = snap.val() || {};
      renderPublicChallenges();
      if (currentView === "find") render(true);
      notifyToast("Refreshed.", "success");
    } catch (e) {
      showError(permHint(e));
    }
  };

  window.copyChallengeCode = async () => {
    const code = activeCode;
    if (!code) return;
    await copyTextSafe(code, "Copied: " + code);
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
    const u = auth.currentUser;
    put(!!u, "Auth", u ? u.uid : "Not signed in");
    put(null, "DB URL", db.app.options.databaseURL || "missing");
    if (!u) return;
    try {
      const s = await get(ref(db, ".info/connected"));
      put(!!s.val(), ".info/connected", String(s.val()));
    } catch (e) {
      put(false, ".info/connected", permHint(e));
    }
    try {
      await set(ref(db, "users/" + u.uid + "/_diag"), nowMs());
      await remove(ref(db, "users/" + u.uid + "/_diag"));
      put(true, "Write users/" + u.uid, "Allowed");
    } catch (e) {
      put(false, "Write users/" + u.uid, permHint(e));
    }
    try {
      await get(ref(db, "publicChallenges"));
      put(true, "Read publicChallenges", "Allowed");
    } catch (e) {
      put(false, "Read publicChallenges", permHint(e));
    }
  };

  window.taskoraShowPointsModal = (title, message, needed) => {
    ensureArenaOverlays();
    if ($("chPointsTitle")) $("chPointsTitle").textContent = title || "Not Enough Points";
    if ($("chPointsMessage")) $("chPointsMessage").textContent = message || "Earn more points in Taskora.";
    if ($("chPointsCurrent")) $("chPointsCurrent").textContent = points();
    if ($("chPointsNeeded")) $("chPointsNeeded").textContent = Number(needed || 0);
    $("chPointsModal")?.classList.remove("hidden");
    $("chPointsModal")?.classList.add("active");
    syncBodyScrollLock();
  };

  window.taskoraClosePointsModal = () => {
    $("chPointsModal")?.classList.add("hidden");
    $("chPointsModal")?.classList.remove("active");
    syncBodyScrollLock();
  };

  window.createTaskoraChallenge = async () => {
    const mode = createForm.mode === "minitasks" ? "minitasks" : "timer";
    const stake = Math.round(Number($("tkaCreateStakeInput")?.value || createForm.stake));
    const goal = Math.round(Number($("tkaCreateGoalInput")?.value || createForm.goalValue));
    const deadline = Math.round(Number($("tkaCreateDeadlineInput")?.value || createForm.deadlineValue));
    if (!Number.isInteger(goal) || goal < 1 || !Number.isInteger(stake) || stake < 1 || !Number.isInteger(deadline) || deadline < 1) {
      showError("Please enter valid focus target, stake, and goal period.", "Invalid Settings");
      return;
    }
    if (mode === "minitasks") {
      const { proj, mainTask } = syncTaskSelectionForm(createForm);
      if (!proj || !mainTask || !(createForm.selectedMiniTaskIds || []).length) {
        showError("Please select at least one task before creating the battle.", "Select a Task");
        return;
      }
    }
    if (points() < stake) {
      window.taskoraShowPointsModal(
        "Not Enough Points",
        "You need " + stake + " points to create this battle.",
        stake
      );
      return;
    }
    const genBtn = $("tkaGenerateBattleBtn");
    if (genBtn) {
      genBtn.disabled = true;
      genBtn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> Creating…`;
    }
    try {
      await window.taskoraCreateChallenge();
    } catch (e) {
      showError(e.message);
    } finally {
      if (genBtn) {
        genBtn.disabled = false;
        genBtn.innerHTML = `<i class="fa-solid fa-fire"></i> Create Battle`;
      }
    }
  };

  window.joinTaskoraChallenge = async (codeArg) => {
    const raw = codeArg || $("challengeJoinCode")?.value || joinInputCode || "";
    const code = String(raw).toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
    if (code.length !== 6) {
      showError("Please enter a valid 6-character invite code.", "Invalid Code");
      return;
    }

    let ch = allChallenges[code] || publicChallenges[code];
    if (!ch) {
      try {
        const snap = await get(ref(db, "challenges/" + code));
        if (snap.exists()) ch = snap.val();
      } catch (e) {
        showError(permHint(e));
        return;
      }
    }

    if (!ch) {
      showError("Battle not found. Check the invite code and try again.", "Not Found");
      return;
    }
    if (getBattleMode(ch) === "minitasks") {
      const { proj, mainTask } = syncTaskSelectionForm(joinTaskForm);
      if (!proj || !mainTask || !(joinTaskForm.selectedMiniTaskIds || []).length) {
        showError("Please select at least one task before joining the battle.", "Select a Task");
        return;
      }
    }
    if (!ch.members?.[uid] && points() < Number(ch.stake)) {
      window.taskoraShowPointsModal(
        "Not Enough Points",
        "You need " + ch.stake + " points to join.",
        ch.stake
      );
      return;
    }

    try {
      await window.taskoraJoinChallenge(code);
    } catch (e) {
      showError(e.message);
    }
  };

  /* ==========================================================================
     ARENA ENTRY POINT
     ========================================================================== */

  window.taskoraOpenChallengeArena = () => {
    isChallengeOpen = true;
    openCustomDropdown = null;
    ensureArenaOverlays();
    if (!activeCode) currentView = "lobby";
    render(true);
    syncBodyScrollLock();
  };

  window.openChallenges = () => {
    isChallengeOpen = true;
    openCustomDropdown = null;
    ensureArenaOverlays();
    if (!activeCode) currentView = "lobby";
    render(true);
    syncBodyScrollLock();
  };

  window.shareTaskoraChallenge = async (code) => {
    const c = String(code || activeCode || "");
    if (!c) return;
    await copyTextSafe(c, "Copied: " + c);
  };

  /* ==========================================================================
     FIGHTER PROFILE, GAMER AVATARS & BOOTSTRAP
     ========================================================================== */

  async function loadPlayerProfile(user) {
    if (!user) return;
    uid = user.uid;
    const snap = await get(ref(db, "users/" + uid + "/playerProfile"));
    playerProfile = snap.exists() ? snap.val() : null;
    if (playerProfile?.name) {
      const inp = $("challengePlayerName");
      if (inp) inp.value = playerProfile.name;
      if (state()?.profile) state().profile.name = playerProfile.name;
    }
  }

  function renderEditGamerAvatarGrid() {
    const grid = $("tkaEditGamerGrid");
    if (!grid) return;
    grid.innerHTML = GAMER_AVATARS.map((g) => {
      const isSelected = !selectedEditPhotoUrl && selectedEditAvatarId === g.id;
      return `
        <button
          type="button"
          class="tka-gamer-opt ${isSelected ? "selected" : ""}"
          onclick="taskoraSelectEditGamerAvatar('${g.id}')"
        >
          <span class="tka-gamer-badge" style="background:${g.grad};"><img src="${esc(g.url)}" alt="${esc(g.label)}" loading="lazy" /></span>
          <span style="font-size:10px;font-weight:700;">${g.label}</span>
        </button>
      `;
    }).join("");
  }

  window.taskoraRefreshEditAvatarPreview = () => {
    const preview = $("tkaEditAvatarPreview");
    const nameVal = $("taskoraNameEditInput")?.value || getMyDisplayName();
    applyAvatarToElement(preview, nameVal, {
      avatarId: selectedEditAvatarId,
      photoUrl: selectedEditPhotoUrl,
    });
  };

  window.taskoraSelectEditGamerAvatar = (avatarId) => {
    selectedEditAvatarId = String(avatarId || "");
    selectedEditPhotoUrl = "";
    renderEditGamerAvatarGrid();
    window.taskoraRefreshEditAvatarPreview();
  };

  window.taskoraSyncProfileNameAndPic = () => {
    const host = getHostProfileInfo();
    const input = $("taskoraNameEditInput");
    if (input) input.value = host.name;
    selectedEditPhotoUrl = host.photoUrl || "";
    if (!selectedEditPhotoUrl && !selectedEditAvatarId) {
      selectedEditAvatarId = "cyber_unit";
    }
    renderEditGamerAvatarGrid();
    window.taskoraRefreshEditAvatarPreview();
    notifyToast(`Synced profile: ${host.name}`, "success");
  };

  window.taskoraSelectRegAvatar = (avatarId) => {
    selectedRegAvatarId = String(avatarId || "cyber_unit");
    render(true);
  };

  window.taskoraUseHostProfileForReg = async () => {
    const host = getHostProfileInfo();
    const regInput = $("tkaRegNameInput");
    if (regInput) regInput.value = host.name;
    if (!uid) {
      notifyToast("Name pre-filled from profile.", "info");
      return;
    }
    const profile = {
      uid,
      playerId: "TAS-" + uid.slice(0, 8).toUpperCase(),
      name: host.name,
      avatarId: host.photoUrl ? "" : selectedRegAvatarId || "cyber_unit",
      photoUrl: host.photoUrl || "",
      createdAt: nowMs(),
      updatedAt: nowMs(),
    };
    try {
      await set(ref(db, "users/" + uid + "/playerProfile"), profile);
      playerProfile = profile;
      if ($("challengePlayerName")) $("challengePlayerName").value = host.name;
      notifyToast(`Synced profile: ${host.name}`, "success");
      render(true);
    } catch (e) {
      showError(permHint(e));
    }
  };

  window.taskoraEditPlayerName = () => {
    ensureArenaOverlays();
    const modal = $("taskoraNameEditModal");
    const input = $("taskoraNameEditInput");
    const error = $("taskoraNameEditError");
    if (!modal || !input) return;

    input.value = playerProfile?.name || $("challengePlayerName")?.value || getHostProfileInfo().name || "";
    selectedEditAvatarId = playerProfile?.avatarId || (!playerProfile?.photoUrl ? "cyber_unit" : "");
    selectedEditPhotoUrl = playerProfile?.photoUrl || "";
    if (error) error.textContent = "";

    renderEditGamerAvatarGrid();
    window.taskoraRefreshEditAvatarPreview();

    modal.classList.remove("hidden");
    modal.classList.add("active");
    syncBodyScrollLock();

    requestAnimationFrame(() => {
      setTimeout(() => {
        input.focus();
        input.select();
      }, 30);
    });
  };

  window.taskoraCloseNameEdit = () => {
    $("taskoraNameEditModal")?.classList.add("hidden");
    $("taskoraNameEditModal")?.classList.remove("active");
    syncBodyScrollLock();
  };

  window.taskoraSavePlayerName = async () => {
    if (!uid) return;
    const input = $("taskoraNameEditInput");
    const error = $("taskoraNameEditError");
    const name = String(input?.value || "").trim().slice(0, 24);
    if (!name) {
      if (error) error.textContent = "Enter a fighter name.";
      input?.focus();
      return;
    }
    const existing = playerProfile || {};
    const profile = {
      uid,
      playerId: existing.playerId || "TAS-" + uid.slice(0, 8).toUpperCase(),
      name,
      avatarId: selectedEditPhotoUrl ? "" : selectedEditAvatarId || "cyber_unit",
      photoUrl: selectedEditPhotoUrl || "",
      createdAt: existing.createdAt || nowMs(),
      updatedAt: nowMs(),
    };
    try {
      await set(ref(db, "users/" + uid + "/playerProfile"), profile);
      playerProfile = profile;
      const hiddenInput = $("challengePlayerName");
      if (hiddenInput) hiddenInput.value = name;
      if (state()?.profile) {
        state().profile.name = name;
        save();
        if (typeof window.renderApp === "function") window.renderApp();
      }
      window.taskoraCloseNameEdit();
      notifyToast("Fighter profile updated!", "success");
      render(true);
    } catch (e) {
      if (error) error.textContent = permHint(e);
    }
  };

  window.taskoraRegisterPlayer = async () => {
    if (!uid) return;
    const regInput = $("tkaRegNameInput") || $("challengePlayerName");
    const name = String(regInput?.value || "").trim().slice(0, 24);
    const msg = $("chRegistrationMessage");
    const btn = $("tkaRegSaveBtn");
    if (!name) {
      if (msg) msg.textContent = "Enter your name first.";
      regInput?.focus();
      return;
    }
    if (btn) {
      btn.disabled = true;
      btn.textContent = "Saving…";
    }
    const profile = {
      uid,
      playerId: "TAS-" + uid.slice(0, 8).toUpperCase(),
      name,
      avatarId: selectedRegAvatarId || "cyber_unit",
      photoUrl: "",
      createdAt: nowMs(),
      updatedAt: nowMs(),
    };
    try {
      await set(ref(db, "users/" + uid + "/playerProfile"), profile);
      playerProfile = profile;
      if ($("challengePlayerName")) $("challengePlayerName").value = name;
      if (state()?.profile) {
        state().profile.name = name;
        save();
        if (typeof window.renderApp === "function") window.renderApp();
      }
      if (msg) msg.textContent = "";
      render(true);
    } catch (e) {
      if (msg) msg.textContent = permHint(e);
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = "Continue";
      }
    }
  };

  function bootChallengeEngine(user) {
    if (!user) {
      uid = null;
      isBootstrapping = false;
      bootStatusText = "Sign in to Taskora to enter the Arena.";
      render(true);
      return;
    }
    uid = user.uid;
    isBootstrapping = true;
    bootStatusText = "Loading Arena…";
    render(true);

    loadPlayerProfile(user)
      .then(() => {
        watchAll();
        isBootstrapping = false;
        render(true);
      })
      .catch((err) => {
        isBootstrapping = false;
        showError(permHint(err));
        render(true);
      });

    if (ticker) clearInterval(ticker);
    ticker = setInterval(() => {
      if (activeCode && allChallenges[activeCode]) {
        const ch = allChallenges[activeCode];
        if (ch.status === "active") {
          checkBattleCompletionOrDeadline(activeCode, ch);
          if ($("battleTimerScreen")?.classList.contains("active")) {
            updateBattleTimerUI();
          }
        }
      }
    }, 1000);
  }

  if (typeof auth.onAuthStateChanged === "function") {
    auth.onAuthStateChanged((user) => {
      bootChallengeEngine(user);
    });
  } else if (auth.currentUser) {
    bootChallengeEngine(auth.currentUser);
  }

  installGitHubChallengeErrorInterceptor();
})();