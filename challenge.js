/**
 * Taskora Focus Battle 2.0 — Unified Full-Screen Arena Module (challenge.js)
 * --------------------------------------------------------------------------
 * Integrated directly into the main Taskora application & Firebase Realtime Database:
 *  - Full-Screen Arena Shell (#tkaFullArena) covering all Challenge screens:
 *    Loading, Fighter Registration, Lobby, Create Battle, Available Battles,
 *    Join Preview, Matchmaking Radar, Active Pomodoro Duel, and Results.
 *  - Persistent "Back to Taskora" navigation button to return seamlessly to the
 *    main Taskora screen from any Challenge view.
 *  - Unified Taskora Integration: live theme/color token synchronization (Light & Dark),
 *    shared Taskora Points balance, shared Pomodoro engine (25m / 5m / 15m after 4),
 *    and two-way mini-task completion sync with Taskora's main task list.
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

  // Core Firebase & Arena state
  let uid = null;
  let isBootstrapping = true;
  let bootStatusText = "Connecting to Taskora Arena…";
  let serverTimeOffsetMs = 0;
  let allChallenges = {};
  let publicChallenges = {};
  let myPrivateSelections = {};
  let activeCode = "";
  let ticker = null;
  let resultShownCode = "";
  let playerProfile = null;
  window.taskoraFullHistory = false;

  // Full-screen Arena visibility & navigation state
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
     SERVER TIME & UTILITIES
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
    return mins % 1 === 0 ? `${mins} min` : `${mins.toFixed(1)} min`;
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

  function getBattleMode(ch) {
    return ch?.mode === "minitasks" ? "minitasks" : "timer";
  }

  function getMyDisplayName() {
    return safe(playerProfile?.name || $("challengePlayerName")?.value || state()?.profile?.name || "Player");
  }

  function permHint(e) {
    const m = String((e && e.message) || e);
    return /permission[_ ]denied/i.test(m)
      ? m + " - update your Firebase Realtime Database security rules."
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
    item.className =
      "tka-toast " + (type === "success" ? "ok" : type === "error" || type === "penalty" ? "err" : "info");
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
     TASKORA DUE / AVAILABLE TASKS ADAPTER & TWO-WAY SYNC (MODE 2)
     ========================================================================== */

  function isTaskCompletedOrArchived(t) {
    if (!t) return true;
    if (t.completed === true || t.done === true || t.isCompleted === true || t.archived === true) return true;
    const st = String(t.status || "").toLowerCase();
    return st === "completed" || st === "done" || st === "archived" || st === "cancelled";
  }

  function formatDueBadge(t) {
    const rawDue = t?.dueDate || t?.deadline || t?.due || t?.dueAt;
    if (!rawDue) return "Available";
    const parsed = typeof rawDue === "number" ? new Date(rawDue) : new Date(String(rawDue));
    if (Number.isNaN(parsed.getTime())) return String(rawDue);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const dueDay = new Date(parsed);
    dueDay.setHours(0, 0, 0, 0);
    const diffDays = Math.round((dueDay.getTime() - today.getTime()) / 86400000);
    if (diffDays < 0) return `Overdue (${Math.abs(diffDays)}d)`;
    if (diffDays === 0) return "Due Today";
    if (diffDays === 1) return "Due Tomorrow";
    return "Due " + parsed.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  }

  function getAvailableDueProjectsAndTasks() {
    const s = state() || {};
    const rawProjects = Array.isArray(s.projects) ? s.projects : [];
    const rawTasks = Array.isArray(s.tasks) ? s.tasks : [];

    const availableDueTasks = rawTasks.filter(
      (t) => t && !String(t.id || "").startsWith("__taskora_battle__") && !isTaskCompletedOrArchived(t)
    );

    const projectMap = new Map();
    rawProjects.forEach((p) => {
      if (!p || !p.id || p.archived || p.completed) return;
      projectMap.set(String(p.id), {
        id: String(p.id),
        name: String(p.name || p.title || "Untitled Project"),
        tasks: [],
      });
    });

    if (!projectMap.has("__general__")) {
      projectMap.set("__general__", {
        id: "__general__",
        name: "General Due Tasks",
        tasks: [],
      });
    }

    availableDueTasks.forEach((t) => {
      const pid = t.projectId && projectMap.has(String(t.projectId)) ? String(t.projectId) : "__general__";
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

  /**
   * Keeps main Taskora subtasks synchronized when checked off during a Focus Battle.
   */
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
      throw Error("No available due tasks found in Taskora. Create a task with mini-tasks first.");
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
        <div class="tka-subcard" style="padding:14px;margin-bottom:16px;border-color:rgba(251,146,60,0.4);">
          <div style="font-size:12px;font-weight:800;color:#fb923c;">No Available Due Tasks Found</div>
          <p style="font-size:11px;color:var(--tka-muted);margin:4px 0 10px;line-height:1.45;">
            Mode 2 pulls directly from your active Taskora projects &amp; due tasks. Add a due task with mini-tasks in Taskora first, or switch to Mode 1.
          </p>
          <button type="button" class="tka-btn tka-btn-ghost" style="width:100%;min-height:36px;font-size:11px;" onclick="taskoraExitChallengeToMain()">
            <i class="fa-solid fa-arrow-left"></i> GO TO TASKORA TO ADD TASKS
          </button>
        </div>
      `;
    }

    return `
      <div class="tka-subcard" style="padding:15px;margin-bottom:16px;border-color:var(--tka-accent-soft-border);background:var(--tka-surface-elevated);">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:12px;">
          <span style="font-size:11px;font-weight:900;letter-spacing:0.14em;color:var(--tka-accent-text);display:inline-flex;align-items:center;gap:6px;">
            <i class="fa-solid fa-lock"></i> TASKORA DUE TASK LOADOUT
          </span>
          <span style="font-size:10px;font-weight:800;color:var(--tka-muted);background:var(--tka-chip-bg);padding:3px 8px;border-radius:999px;">Hidden until end</span>
        </div>

        <div style="margin-bottom:12px;">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;">
            <label class="tka-label" style="margin:0;">1. TASKORA PROJECT</label>
            <span style="font-size:10px;font-weight:800;color:var(--tka-accent-text);">${projects.length} active</span>
          </div>
          ${renderCustomDropdown({
            id: `${prefix}-project`,
            icon: "fa-folder-open",
            selectedTitle: proj.name,
            badgeText: `${proj.tasks.length} due`,
            items: projects.map((p) => ({
              value: p.id,
              title: p.name,
              subtitle: `${p.tasks.length} due task${p.tasks.length === 1 ? "" : "s"}`,
              selected: p.id === proj.id,
            })),
            onSelectFn: `taskoraSelectBattleProject_${prefix}`,
          })}
        </div>

        <div style="margin-bottom:13px;">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;">
            <label class="tka-label" style="margin:0;">2. DUE MAIN TASK</label>
            <span style="font-size:10px;font-weight:800;color:var(--tka-emerald-text);background:var(--tka-emerald-soft);padding:2px 8px;border-radius:999px;">${esc(mainTask.dueLabel)}</span>
          </div>
          ${renderCustomDropdown({
            id: `${prefix}-task`,
            icon: "fa-bullseye",
            selectedTitle: mainTask.title,
            badgeText: `${mainTask.miniTasks.length} mini`,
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
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;">
            <label class="tka-label" style="margin:0;">3. AVAILABLE MINI-TASKS (+10 PTS EACH)</label>
            <div style="display:flex;align-items:center;gap:8px;">
              ${
                availableMiniTasks.length > 1
                  ? `<button type="button" onclick="taskoraSelectAllMiniTasks('${escJsAttr(prefix)}')" style="background:transparent;border:none;color:var(--tka-accent-text);font-size:10px;font-weight:900;letter-spacing:0.08em;text-transform:uppercase;cursor:pointer;padding:0;">
                      ${selectedSet.size === availableMiniTasks.length ? "CLEAR ALL" : "SELECT ALL"}
                    </button>`
                  : ""
              }
              <span style="font-size:11px;font-weight:900;color:var(--tka-emerald-text);">${selectedSet.size}/${availableMiniTasks.length}</span>
            </div>
          </div>

          <div style="display:flex;flex-direction:column;gap:6px;max-height:175px;overflow-y:auto;">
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
                            style="accent-color:var(--tka-emerald);width:16px;height:16px;cursor:pointer;flex-shrink:0;"
                          />
                          <span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600;">${esc(
                            mt.title
                          )}</span>
                          <span style="font-size:10px;font-weight:900;color:var(--tka-gold-text);flex-shrink:0;">+10 PTS</span>
                        </label>
                      `;
                    })
                    .join("")
                : `<div style="font-size:11px;color:#fb923c;padding:10px;text-align:center;background:var(--tka-input-bg);border:1px dashed rgba(251,146,60,0.35);border-radius:10px;">
                    This due task has no incomplete mini-tasks left. Choose another due task above or add mini-tasks in Taskora first.
                  </div>`
            }
          </div>
        </div>
      </div>
    `;
  }

  /* ==========================================================================
     MAIN TASKORA THEME SYNC & FULL-SCREEN SCOPED STYLES
     ========================================================================== */

  function syncTaskoraThemeTokens() {
    const root = document.documentElement;
    const body = document.body;
    if (!root) return;

    const isLight =
      body?.classList.contains("light-mode") ||
      body?.classList.contains("theme-light") ||
      root?.classList.contains("light") ||
      root?.getAttribute("data-theme") === "light" ||
      body?.getAttribute("data-theme") === "light";

    root.classList.toggle("tka-theme-light", !!isLight);

    const cs = getComputedStyle(body || root);
    const hostBg = (cs.getPropertyValue("--bg") || cs.getPropertyValue("--bg-primary") || "").trim();
    const hostCard = (cs.getPropertyValue("--card") || cs.getPropertyValue("--surface") || "").trim();
    const hostAccent = (cs.getPropertyValue("--accent") || cs.getPropertyValue("--primary") || "").trim();
    const hostFont = (cs.getPropertyValue("font-family") || "").trim();

    if (hostBg && /^#|^rgb|^hsl/.test(hostBg)) {
      root.style.setProperty("--tka-host-bg", hostBg);
    }
    if (hostCard && /^#|^rgb|^hsl/.test(hostCard)) {
      root.style.setProperty("--tka-host-card", hostCard);
    }
    if (hostAccent && /^#|^rgb|^hsl/.test(hostAccent)) {
      root.style.setProperty("--tka-host-accent", hostAccent);
    }
    if (hostFont) {
      root.style.setProperty("--tka-host-font", hostFont);
    }
  }

  function injectArenaStyles() {
    syncTaskoraThemeTokens();
    if ($("tkaArenaStyles")) return;
    const style = document.createElement("style");
    style.id = "tkaArenaStyles";
    style.textContent = `
      :root {
        --tka-bg: var(--tka-host-bg, #070b14);
        --tka-topbar-bg: rgba(10, 15, 26, 0.88);
        --tka-card-bg: linear-gradient(180deg, rgba(21, 29, 46, 0.97) 0%, rgba(12, 18, 30, 0.99) 100%);
        --tka-surface: rgba(13, 19, 32, 0.92);
        --tka-surface-elevated: linear-gradient(180deg, rgba(22, 31, 52, 0.96) 0%, rgba(13, 19, 34, 0.98) 100%);
        --tka-input-bg: #0b111e;
        --tka-border: rgba(255, 255, 255, 0.09);
        --tka-text: #f8fafc;
        --tka-text-soft: #cbd5e1;
        --tka-muted: #94a3b8;
        --tka-chip-bg: rgba(255, 255, 255, 0.06);
        --tka-emerald: var(--tka-host-accent, #22f59e);
        --tka-emerald-text: #34d399;
        --tka-emerald-soft: rgba(34, 245, 158, 0.14);
        --tka-gold-text: #facc15;
        --tka-accent-text: #c4b5fd;
        --tka-accent-soft-border: rgba(167, 139, 250, 0.34);
        --tka-shadow: 0 22px 48px -18px rgba(0, 0, 0, 0.78), inset 0 1px 0 rgba(255, 255, 255, 0.06);
      }

      :root.tka-theme-light {
        --tka-bg: var(--tka-host-bg, #f1f5f9);
        --tka-topbar-bg: rgba(255, 255, 255, 0.9);
        --tka-card-bg: linear-gradient(180deg, #ffffff 0%, #f8fafc 100%);
        --tka-surface: #f1f5f9;
        --tka-surface-elevated: linear-gradient(180deg, #f8fafc 0%, #eef2ff 100%);
        --tka-input-bg: #ffffff;
        --tka-border: rgba(15, 23, 42, 0.12);
        --tka-text: #0f172a;
        --tka-text-soft: #334155;
        --tka-muted: #64748b;
        --tka-chip-bg: rgba(15, 23, 42, 0.06);
        --tka-emerald: var(--tka-host-accent, #10b981);
        --tka-emerald-text: #059669;
        --tka-emerald-soft: rgba(16, 185, 129, 0.14);
        --tka-gold-text: #d97706;
        --tka-accent-text: #6d28d9;
        --tka-accent-soft-border: rgba(109, 40, 217, 0.28);
        --tka-shadow: 0 18px 38px -16px rgba(15, 23, 42, 0.14), inset 0 1px 0 rgba(255, 255, 255, 0.95);
      }

      .ch-hero.tka-legacy-hidden,
      #challengeEntryPanel.tka-legacy-hidden {
        display: none !important;
      }

      body.tka-no-scroll {
        overflow: hidden !important;
      }

      /* FULL-SCREEN UNIFIED TASKORA ARENA SHELL */
      #tkaFullArena {
        position: fixed !important;
        inset: 0 !important;
        width: 100vw;
        width: 100dvw;
        height: 100vh;
        height: 100dvh;
        z-index: 9980 !important;
        background:
          radial-gradient(circle at 15% 8%, rgba(34, 245, 158, 0.10), transparent 40%),
          radial-gradient(circle at 85% 12%, rgba(167, 139, 250, 0.11), transparent 42%),
          var(--tka-bg) !important;
        color: var(--tka-text);
        font-family: var(--tka-host-font, 'Inter', system-ui, -apple-system, sans-serif);
        display: none;
        flex-direction: column;
        overflow-y: auto;
        overflow-x: hidden;
        -webkit-overflow-scrolling: touch;
        overscroll-behavior: contain;
      }
      #tkaFullArena.active {
        display: flex !important;
      }

      .tka-topbar {
        position: sticky;
        top: 0;
        z-index: 40;
        width: 100%;
        background: var(--tka-topbar-bg);
        backdrop-filter: blur(14px);
        -webkit-backdrop-filter: blur(14px);
        border-bottom: 1px solid var(--tka-border);
        padding: max(10px, env(safe-area-inset-top)) max(14px, env(safe-area-inset-right)) 10px max(14px, env(safe-area-inset-left));
      }
      .tka-topbar-inner {
        max-width: 780px;
        margin: 0 auto;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
      }
      .tka-main-back-btn {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        padding: 8px 13px;
        border-radius: 12px;
        background: var(--tka-chip-bg);
        border: 1px solid var(--tka-border);
        color: var(--tka-text);
        font-size: 12px;
        font-weight: 800;
        letter-spacing: 0.03em;
        cursor: pointer;
        transition: all 0.16s ease;
        flex-shrink: 0;
      }
      .tka-main-back-btn:hover {
        border-color: var(--tka-emerald);
        color: var(--tka-emerald-text);
        transform: translateX(-1px);
      }
      .tka-brand-pill {
        display: inline-flex;
        align-items: center;
        gap: 7px;
        padding: 5px 12px;
        border-radius: 999px;
        background: var(--tka-emerald-soft);
        border: 1px solid rgba(34, 245, 158, 0.28);
        font-size: 11px;
        font-weight: 900;
        letter-spacing: 0.12em;
        color: var(--tka-emerald-text);
        white-space: nowrap;
      }
      .tka-wallet-pill {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 7px 12px;
        border-radius: 12px;
        background: var(--tka-surface);
        border: 1px solid var(--tka-border);
        font-size: 12px;
        font-weight: 900;
        color: var(--tka-text);
        flex-shrink: 0;
      }

      .tka-arena-body {
        width: 100%;
        max-width: 780px;
        margin: 0 auto;
        padding: 16px max(14px, env(safe-area-inset-right)) calc(34px + env(safe-area-inset-bottom, 0px)) max(14px, env(safe-area-inset-left));
        flex: 1;
        display: flex;
        flex-direction: column;
      }

      .tka-root {
        font-family: var(--tka-host-font, 'Inter', system-ui, -apple-system, sans-serif);
        color: var(--tka-text);
        width: 100%;
        box-sizing: border-box;
      }
      #tkaFullArena *, #tkaFullArena *::before, #tkaFullArena *::after,
      #tkaMatchOverlay *, #battleTimerScreen *, #battleResultModal *, #tkaConfirmCancelModal * {
        box-sizing: border-box;
      }
      .tka-hidden { display: none !important; }
      .tka-tabular { font-variant-numeric: tabular-nums; }

      .tka-card {
        background: var(--tka-card-bg);
        border: 1px solid var(--tka-border);
        border-radius: 22px;
        padding: 20px;
        box-shadow: var(--tka-shadow);
        color: var(--tka-text);
        animation: tkaFadeIn 0.2s ease-out;
      }
      .tka-subcard {
        background: var(--tka-surface);
        border: 1px solid var(--tka-border);
        border-radius: 15px;
      }
      @keyframes tkaFadeIn {
        from { opacity: 0; transform: translateY(4px); }
        to { opacity: 1; transform: translateY(0); }
      }

      .tka-dd {
        position: relative;
        width: 100%;
      }
      .tka-dd-trigger {
        width: 100%;
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 11px 13px;
        border-radius: 12px;
        background: var(--tka-input-bg);
        border: 1px solid var(--tka-accent-soft-border);
        color: var(--tka-text);
        font-size: 13px;
        font-weight: 700;
        text-align: left;
        cursor: pointer;
        transition: border-color 0.16s ease, box-shadow 0.16s ease;
      }
      .tka-dd-trigger:hover,
      .tka-dd-trigger.open {
        border-color: #a78bfa;
        box-shadow: 0 0 0 3px rgba(167, 139, 250, 0.16);
      }
      .tka-dd-icon {
        color: var(--tka-accent-text);
        font-size: 13px;
        flex-shrink: 0;
      }
      .tka-dd-val {
        flex: 1;
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .tka-dd-pill {
        font-size: 10px;
        font-weight: 800;
        color: var(--tka-accent-text);
        background: rgba(167, 139, 250, 0.14);
        padding: 2px 8px;
        border-radius: 999px;
        flex-shrink: 0;
      }
      .tka-dd-chev {
        color: var(--tka-muted);
        font-size: 11px;
        transition: transform 0.18s ease;
        flex-shrink: 0;
      }
      .tka-dd-trigger.open .tka-dd-chev {
        transform: rotate(180deg);
      }
      .tka-dd-menu {
        position: absolute;
        left: 0;
        right: 0;
        top: calc(100% + 6px);
        z-index: 60;
        max-height: 220px;
        overflow-y: auto;
        padding: 6px;
        border-radius: 14px;
        background: var(--tka-input-bg);
        border: 1px solid rgba(167, 139, 250, 0.45);
        box-shadow: 0 18px 38px rgba(0, 0, 0, 0.45);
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
        border-radius: 10px;
        border: 1px solid transparent;
        background: transparent;
        color: var(--tka-text);
        text-align: left;
        cursor: pointer;
        transition: background 0.14s ease, border-color 0.14s ease;
      }
      .tka-dd-item:hover {
        background: rgba(167, 139, 250, 0.12);
      }
      .tka-dd-item.selected {
        background: var(--tka-emerald-soft);
        border-color: rgba(34, 245, 158, 0.4);
      }
      .tka-dd-item-title {
        font-size: 12.5px;
        font-weight: 700;
        color: var(--tka-text);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .tka-dd-item-sub {
        font-size: 10.5px;
        color: var(--tka-muted);
        margin-top: 2px;
      }
      .tka-dd-radio {
        width: 20px;
        height: 20px;
        border-radius: 50%;
        border: 1.5px solid var(--tka-border);
        display: inline-flex;
        align-items: center;
        justify-content: center;
        font-size: 10px;
        color: #051811;
        flex-shrink: 0;
      }
      .tka-dd-item.selected .tka-dd-radio {
        background: #22f59e;
        border-color: #22f59e;
      }

      .tka-mini-opt {
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 10px 12px;
        border-radius: 11px;
        background: var(--tka-input-bg);
        border: 1px solid var(--tka-border);
        cursor: pointer;
        font-size: 12px;
        color: var(--tka-text);
        transition: all 0.15s ease;
      }
      .tka-mini-opt.checked {
        background: var(--tka-emerald-soft);
        border-color: rgba(34, 245, 158, 0.48);
      }

      .tka-boot-wrap {
        padding: 40px 20px;
        text-align: center;
        margin: auto 0;
      }
      .tka-boot-orb {
        position: relative;
        width: 78px;
        height: 78px;
        margin: 0 auto 18px;
        display: flex;
        align-items: center;
        justify-content: center;
      }
      .tka-boot-ring-outer {
        position: absolute;
        inset: 0;
        border-radius: 50%;
        border: 2.5px solid rgba(34, 245, 158, 0.15);
        border-top-color: #22f59e;
        border-right-color: #a78bfa;
        animation: tkaSpin 1.1s linear infinite;
      }
      .tka-boot-ring-inner {
        position: absolute;
        inset: 10px;
        border-radius: 50%;
        border: 2px solid rgba(250, 204, 21, 0.14);
        border-bottom-color: #facc15;
        animation: tkaSpinRev 1.6s linear infinite;
      }
      @keyframes tkaSpin {
        from { transform: rotate(0deg); }
        to { transform: rotate(360deg); }
      }
      @keyframes tkaSpinRev {
        from { transform: rotate(360deg); }
        to { transform: rotate(0deg); }
      }
      .tka-boot-bar {
        width: 180px;
        height: 4px;
        border-radius: 999px;
        background: var(--tka-chip-bg);
        margin: 14px auto 0;
        overflow: hidden;
      }
      .tka-boot-bar-fill {
        width: 45%;
        height: 100%;
        border-radius: 999px;
        background: linear-gradient(90deg, #22f59e, #a78bfa);
        animation: tkaSlide 1.3s ease-in-out infinite;
      }
      @keyframes tkaSlide {
        0% { transform: translateX(-110%); }
        100% { transform: translateX(240%); }
      }

      .tka-eyebrow {
        font-size: 10px;
        font-weight: 900;
        letter-spacing: 0.24em;
        color: var(--tka-emerald-text);
        text-transform: uppercase;
      }
      .tka-title {
        font-size: 23px;
        font-weight: 900;
        letter-spacing: -0.02em;
        color: var(--tka-text);
        margin: 4px 0 0;
        line-height: 1.15;
      }
      .tka-subtitle {
        font-size: 12px;
        color: var(--tka-muted);
        margin-top: 4px;
      }
      .tka-label {
        display: block;
        font-size: 11px;
        font-weight: 800;
        letter-spacing: 0.14em;
        color: var(--tka-text-soft);
        text-transform: uppercase;
        margin-bottom: 8px;
      }

      .tka-mode-grid {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 10px;
        margin-bottom: 18px;
      }
      @media (max-width: 460px) {
        .tka-mode-grid { grid-template-columns: 1fr; }
      }
      .tka-mode-card {
        text-align: left;
        padding: 14px;
        border-radius: 16px;
        background: var(--tka-input-bg);
        border: 1.5px solid var(--tka-border);
        color: var(--tka-text);
        cursor: pointer;
        transition: all 0.18s ease;
        position: relative;
        overflow: hidden;
      }
      .tka-mode-card:hover {
        border-color: rgba(148, 163, 184, 0.45);
        transform: translateY(-1px);
      }
      .tka-mode-card.active-timer {
        background: linear-gradient(160deg, rgba(34, 245, 158, 0.15) 0%, var(--tka-input-bg) 100%);
        border-color: #22f59e;
        box-shadow: 0 0 22px rgba(34, 245, 158, 0.18);
      }
      .tka-mode-card.active-minitasks {
        background: linear-gradient(160deg, rgba(167, 139, 250, 0.18) 0%, var(--tka-input-bg) 100%);
        border-color: #a78bfa;
        box-shadow: 0 0 22px rgba(167, 139, 250, 0.2);
      }

      .tka-status-bar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        padding: 10px 14px;
        margin-bottom: 12px;
        border-radius: 12px;
        background: var(--tka-emerald-soft);
        border: 1px solid rgba(34, 245, 158, 0.3);
        color: var(--tka-emerald-text);
        font-size: 12px;
        font-weight: 700;
      }
      .tka-status-close {
        background: transparent;
        border: none;
        color: var(--tka-muted);
        cursor: pointer;
        padding: 2px 6px;
        font-size: 13px;
      }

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
        box-shadow: 0 0 22px rgba(34, 245, 158, 0.3), inset 0 1px 0 rgba(255, 255, 255, 0.4);
      }
      .tka-btn-violet {
        background: linear-gradient(135deg, #c4b5fd 0%, #8b5cf6 100%);
        color: #13072c;
        box-shadow: 0 0 22px rgba(139, 92, 246, 0.3), inset 0 1px 0 rgba(255, 255, 255, 0.4);
      }
      .tka-btn-gold {
        background: linear-gradient(135deg, #fde047 0%, #f59e0b 100%);
        color: #1c1303;
        box-shadow: 0 0 22px rgba(250, 204, 21, 0.28), inset 0 1px 0 rgba(255, 255, 255, 0.45);
      }
      .tka-btn-warm {
        background: linear-gradient(135deg, #facc15 0%, #fb923c 55%, #ff6b6b 100%);
        color: #1d0c04;
        box-shadow: 0 0 22px rgba(251, 146, 60, 0.28), inset 0 1px 0 rgba(255, 255, 255, 0.38);
      }
      .tka-btn-coral {
        background: linear-gradient(135deg, #fb923c 0%, #ff6363 100%);
        color: #1e0808;
        box-shadow: 0 0 20px rgba(255, 107, 107, 0.28);
      }
      .tka-btn-outline-coral {
        background: rgba(255, 107, 107, 0.08);
        border: 1px solid rgba(251, 146, 60, 0.58);
        color: #f97316;
      }
      .tka-btn-outline-coral:hover:not(:disabled) {
        background: rgba(251, 146, 60, 0.16);
        border-color: #fb923c;
      }
      .tka-btn-ghost {
        background: var(--tka-chip-bg);
        border: 1px solid var(--tka-border);
        color: var(--tka-text);
      }
      .tka-btn-ghost:hover:not(:disabled) {
        border-color: rgba(148, 163, 184, 0.45);
      }
      .tka-back-btn {
        background: transparent;
        border: none;
        color: var(--tka-muted);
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
      .tka-back-btn:hover { color: var(--tka-text); }

      .tka-input {
        width: 100%;
        padding: 12px 14px;
        border-radius: 12px;
        background: var(--tka-input-bg);
        border: 1px solid var(--tka-border);
        color: var(--tka-text);
        font-size: 14px;
        font-weight: 600;
        outline: none;
        transition: border-color 0.16s ease, box-shadow 0.16s ease;
      }
      .tka-input:focus {
        border-color: rgba(34, 245, 158, 0.72);
        box-shadow: 0 0 0 3px rgba(34, 245, 158, 0.12);
      }
      .tka-input::placeholder { color: var(--tka-muted); }

      .tka-grid-2 {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 12px;
      }
      @media (max-width: 600px) {
        .tka-grid-2 { grid-template-columns: 1fr; }
      }

      .tka-stake-grid {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 8px;
      }
      .tka-stake-pill {
        padding: 9px 8px;
        border-radius: 11px;
        background: var(--tka-input-bg);
        border: 1px solid var(--tka-border);
        color: var(--tka-text-soft);
        font-size: 12px;
        font-weight: 800;
        cursor: pointer;
        transition: all 0.16s ease;
        white-space: nowrap;
      }
      .tka-stake-pill.active {
        background: var(--tka-emerald-soft);
        border-color: var(--tka-emerald);
        color: var(--tka-emerald-text);
        box-shadow: 0 0 14px rgba(34, 245, 158, 0.18);
      }

      .tka-field-row {
        display: flex;
        align-items: stretch;
        gap: 8px;
      }
      .tka-unit-toggle {
        display: inline-flex;
        padding: 3px;
        border-radius: 12px;
        background: var(--tka-input-bg);
        border: 1px solid var(--tka-border);
        flex-shrink: 0;
      }
      .tka-unit-btn {
        border: none;
        border-radius: 9px;
        padding: 0 12px;
        min-height: 36px;
        background: transparent;
        color: var(--tka-muted);
        font-size: 11px;
        font-weight: 900;
        letter-spacing: 0.06em;
        text-transform: uppercase;
        cursor: pointer;
        transition: all 0.15s ease;
      }
      .tka-unit-btn.active {
        background: var(--tka-emerald-soft);
        color: var(--tka-emerald-text);
      }

      .tka-avatar {
        width: 44px;
        height: 44px;
        border-radius: 50%;
        border: 2px solid #22f59e;
        background: radial-gradient(circle at 30% 25%, rgba(34, 245, 158, 0.35), #0c1724 72%);
        box-shadow: 0 0 16px rgba(34, 245, 158, 0.28);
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
        box-shadow: 0 0 16px rgba(255, 107, 107, 0.28);
      }
      .tka-avatar.amber {
        border-color: #facc15;
        background: radial-gradient(circle at 30% 25%, rgba(250, 204, 21, 0.32), #1c160b 72%);
        box-shadow: 0 0 14px rgba(250, 204, 21, 0.24);
      }
      .tka-avatar.sm { width: 38px; height: 38px; font-size: 11px; }
      .tka-avatar.lg { width: 56px; height: 56px; font-size: 16px; }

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

      .tka-radar-wrap {
        position: relative;
        width: 186px;
        height: 186px;
        margin: 18px auto;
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

      .tka-prog-track {
        height: 8px;
        border-radius: 999px;
        background: rgba(148, 163, 184, 0.18);
        overflow: hidden;
      }
      .tka-prog-fill {
        height: 100%;
        border-radius: 999px;
        background: linear-gradient(90deg, #10b981, #22f59e);
        box-shadow: 0 0 12px rgba(34, 245, 158, 0.5);
        transition: width 0.45s ease;
      }

      #tkaMatchOverlay {
        position: fixed !important;
        inset: 0 !important;
        width: 100vw;
        width: 100dvw;
        height: 100vh;
        height: 100dvh;
        z-index: 9985 !important;
        background:
          radial-gradient(circle at 18% 12%, rgba(34, 245, 158, 0.11), transparent 42%),
          radial-gradient(circle at 82% 14%, rgba(250, 204, 21, 0.08), transparent 40%),
          var(--tka-bg) !important;
        color: var(--tka-text);
        font-family: var(--tka-host-font, 'Inter', system-ui, -apple-system, sans-serif);
        display: none;
        flex-direction: column;
        align-items: center;
        justify-content: flex-start;
        overflow-y: auto;
        overflow-x: hidden;
        -webkit-overflow-scrolling: touch;
        overscroll-behavior: contain;
        padding: max(14px, env(safe-area-inset-top)) 14px calc(28px + env(safe-area-inset-bottom, 0px));
      }
      #tkaMatchOverlay.active {
        display: flex !important;
      }
      .tka-fullscreen-inner {
        width: 100%;
        max-width: 540px;
        margin: auto 0;
        flex-shrink: 0;
      }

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
          radial-gradient(circle at 20% 10%, rgba(34, 245, 158, 0.12), transparent 42%),
          radial-gradient(circle at 80% 15%, rgba(167, 139, 250, 0.14), transparent 42%),
          var(--tka-bg) !important;
        color: var(--tka-text);
        font-family: var(--tka-host-font, 'Inter', system-ui, -apple-system, sans-serif);
        backdrop-filter: blur(14px);
        display: none;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        padding: 0;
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
        max-width: 560px;
        min-height: 100dvh;
        border-radius: 0;
        border-left: none;
        border-right: none;
        margin: 0 auto;
        padding: max(14px, env(safe-area-inset-top)) max(16px, env(safe-area-inset-right)) max(22px, env(safe-area-inset-bottom)) max(16px, env(safe-area-inset-left));
        display: flex;
        flex-direction: column;
        justify-content: space-between;
        flex-shrink: 0;
      }
      @media (min-width: 600px) {
        #battleTimerScreen.tka-upgraded {
          padding: 20px;
        }
        #battleTimerScreen.tka-upgraded > .tka-card {
          min-height: auto;
          border-radius: 24px;
          border: 1px solid var(--tka-border);
          padding: 24px;
        }
      }

      .tka-ring-box {
        position: relative;
        width: clamp(160px, 42vw, 200px);
        height: clamp(160px, 42vw, 200px);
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
        gap: 6px;
        padding: 5px 10px;
        border-radius: 999px;
        font-size: 11px;
        font-weight: 800;
        letter-spacing: 0.06em;
      }
      .tka-opp-pill.waiting {
        background: rgba(250, 204, 21, 0.14);
        border: 1px solid rgba(250, 204, 21, 0.35);
        color: #f59e0b;
      }
      .tka-opp-pill.in_progress {
        background: rgba(56, 189, 248, 0.14);
        border: 1px solid rgba(56, 189, 248, 0.35);
        color: #0284c7;
      }
      .tka-opp-pill.completed {
        background: var(--tka-emerald-soft);
        border: 1px solid rgba(34, 245, 158, 0.38);
        color: var(--tka-emerald-text);
      }

      @media (max-width: 440px) {
        .tka-title { font-size: 20px; }
        .tka-radar-wrap { width: 158px; height: 158px; margin: 14px auto; }
        .tka-btn { padding: 10px 11px; font-size: 11px; min-height: 40px; }
        #battleTimerClock { font-size: 28px !important; }
        .tka-brand-pill { display: none; }
      }

      .tka-modal-backdrop,
      #battleResultModal.tka-upgraded {
        position: fixed !important;
        inset: 0 !important;
        z-index: 9995 !important;
        background: rgba(4, 7, 14, 0.86) !important;
        backdrop-filter: blur(8px);
        display: none;
        align-items: center;
        justify-content: center;
        padding: max(14px, env(safe-area-inset-top)) 14px calc(28px + env(safe-area-inset-bottom, 0px));
        overflow-y: auto;
        -webkit-overflow-scrolling: touch;
      }
      #tkaConfirmCancelModal {
        position: fixed !important;
        inset: 0 !important;
        z-index: 2147483640 !important;
        background: rgba(4, 7, 14, 0.86) !important;
        backdrop-filter: blur(10px);
        display: none !important;
        align-items: center;
        justify-content: center;
        padding: max(14px, env(safe-area-inset-top)) 14px calc(28px + env(safe-area-inset-bottom, 0px));
        overflow-y: auto;
        -webkit-overflow-scrolling: touch;
      }
      #tkaConfirmCancelModal.active {
        display: flex !important;
        opacity: 1 !important;
        visibility: visible !important;
        pointer-events: auto !important;
      }
      @media (max-height: 680px) {
        .tka-modal-backdrop,
        #battleResultModal.tka-upgraded,
        #tkaConfirmCancelModal { align-items: flex-start; }
      }
      .tka-modal-backdrop.active,
      #battleResultModal.tka-upgraded.active {
        display: flex !important;
      }

      .tka-toast-stack {
        position: fixed;
        bottom: 18px;
        right: 16px;
        left: 16px;
        max-width: 340px;
        margin-left: auto;
        z-index: 2147483645;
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

    // Watch main Taskora theme changes continuously so Challenge stays unified
    try {
      const themeObs = new MutationObserver(() => syncTaskoraThemeTokens());
      themeObs.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "data-theme", "style"] });
      if (document.body) {
        themeObs.observe(document.body, { attributes: true, attributeFilter: ["class", "data-theme", "style"] });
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
      $("tkaMatchOverlay")?.classList.contains("active") ||
      $("battleTimerScreen")?.classList.contains("active") ||
      $("battleResultModal")?.classList.contains("active") ||
      $("tkaConfirmCancelModal")?.classList.contains("active");
    document.body.classList.toggle("tka-no-scroll", !!overlayOpen);
  }

  /* ==========================================================================
     INLINE SVG ASSETS
     ========================================================================== */

  function avatarHTML(name, variant = "", size = "") {
    const initials = (String(name || "P").trim().slice(0, 2) || "P").toUpperCase();
    return `<div class="tka-avatar ${variant} ${size}">${esc(initials)}</div>`;
  }

  function trophySVG(size = 86) {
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

  function crossedSwordsSVG(size = 86) {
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

  function scaleDrawSVG(size = 86) {
    return `
      <svg viewBox="0 0 120 120" width="${size}" height="${size}" style="display:block;margin:0 auto;filter:drop-shadow(0 0 20px rgba(56,189,248,0.4))" aria-hidden="true">
        <rect x="56" y="22" width="8" height="76" rx="4" fill="#38bdf8" />
        <rect x="24" y="34" width="72" height="7" rx="3.5" fill="#bae6fd" />
        <rect x="36" y="94" width="48" height="8" rx="4" fill="#0284c7" />
        <circle cx="30" cy="58" r="14" fill="rgba(56,189,248,0.22)" stroke="#38bdf8" stroke-width="4" />
        <circle cx="90" cy="58" r="14" fill="rgba(56,189,248,0.22)" stroke="#38bdf8" stroke-width="4" />
      </svg>
    `;
  }

  function hourglassSVG(size = 80) {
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
     FULL-SCREEN ARENA, OVERLAY & MODAL DOM BOOTSTRAP
     ========================================================================== */

  function ensureArenaOverlays() {
    injectArenaStyles();

    if (!$("tkaFullArena")) {
      const full = document.createElement("div");
      full.id = "tkaFullArena";
      full.innerHTML = `
        <header class="tka-topbar">
          <div class="tka-topbar-inner">
            <button type="button" class="tka-main-back-btn" onclick="taskoraExitChallengeToMain()" title="Return to Main Taskora Screen">
              <i class="fa-solid fa-arrow-left"></i>
              <span>Back to Taskora</span>
            </button>
            <div class="tka-brand-pill">
              <i class="fa-solid fa-bolt"></i>
              <span>TASKORA · FOCUS ARENA</span>
            </div>
            <div class="tka-wallet-pill tka-tabular" title="Your Taskora Points">
              <i class="fa-solid fa-coins" style="color:var(--tka-gold-text);"></i>
              <span id="tkaTopbarPoints">0 PTS</span>
            </div>
          </div>
        </header>
        <main id="tkaFullArenaBody" class="tka-arena-body"></main>
      `;
      document.body.appendChild(full);
    }

    if (!$("tkaMatchOverlay")) {
      const ov = document.createElement("div");
      ov.id = "tkaMatchOverlay";
      ov.innerHTML = `<div id="tkaMatchOverlayInner" class="tka-fullscreen-inner"></div>`;
      document.body.appendChild(ov);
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
        <div class="tka-card">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;">
            <div style="display:flex;align-items:center;gap:6px;">
              <button type="button" class="tka-back-btn" onclick="taskoraExitChallengeToMain()" title="Back to Main Taskora">
                <i class="fa-solid fa-house"></i> TASKORA
              </button>
              <span style="color:var(--tka-border);">|</span>
              <button type="button" class="tka-back-btn" onclick="taskoraCloseBattleTimer()">
                <i class="fa-solid fa-chevron-left"></i> LOBBY
              </button>
            </div>
            <div style="display:flex;align-items:center;gap:6px;min-width:0;">
              <span style="width:8px;height:8px;border-radius:50%;background:#22f59e;box-shadow:0 0 10px #22f59e;flex-shrink:0;"></span>
              <span id="battleTimerTitle" style="font-size:11px;font-weight:900;letter-spacing:0.14em;text-transform:uppercase;color:var(--tka-text-soft);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">FOCUS BATTLE</span>
            </div>
            <button type="button" onclick="taskoraLeaveBattleFromTimer()" style="background:transparent;border:none;color:#fb7185;font-size:11px;font-weight:800;letter-spacing:0.08em;cursor:pointer;padding:6px 4px;flex-shrink:0;">
              FORFEIT
            </button>
          </div>

          <div style="text-align:center;margin-bottom:12px;">
            <div id="battleModeHeaderBadge" style="display:inline-block;font-size:10px;font-weight:900;letter-spacing:0.14em;padding:3px 10px;border-radius:999px;background:var(--tka-emerald-soft);color:var(--tka-emerald-text);margin-bottom:4px;">MODE 1 · POMODORO FOCUS</div>
            <div id="battleTimerGoal" style="font-size:11px;color:var(--tka-muted);">25m Focus · 5m Break · 15m Break after 4 sessions</div>
          </div>

          <div class="tka-subcard" style="padding:12px 14px;display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:12px;">
            <div style="display:flex;align-items:center;gap:10px;min-width:0;">
              <div class="tka-avatar sm"><span id="battleMyAvatar">YO</span></div>
              <div style="min-width:0;">
                <div id="battleMyName" style="font-size:13px;font-weight:900;color:var(--tka-emerald-text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">YOU</div>
                <div id="battleMyProgressLabel" class="tka-tabular" style="font-size:11px;color:var(--tka-text-soft);">00:00 focused</div>
              </div>
            </div>

            <div style="font-size:13px;font-weight:900;font-style:italic;color:var(--tka-muted);">VS</div>

            <div style="display:flex;align-items:center;gap:10px;min-width:0;text-align:right;">
              <div style="min-width:0;">
                <div id="battleOppName" style="font-size:13px;font-weight:900;color:#fb7185;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">RIVAL</div>
                <div style="margin-top:3px;">
                  <span id="battleOppStatusPill" class="tka-opp-pill waiting">WAITING</span>
                </div>
              </div>
              <div class="tka-avatar rival sm"><span id="battleOppAvatar">?</span></div>
            </div>
          </div>

          <div style="margin-bottom:10px;">
            <div style="display:flex;justify-content:space-between;font-size:11px;font-weight:800;margin-bottom:5px;">
              <span style="color:var(--tka-muted);">YOUR FOCUS PROGRESS</span>
              <span id="battleMyProgressText" class="tka-tabular" style="color:var(--tka-emerald-text);">0%</span>
            </div>
            <div class="tka-prog-track">
              <div id="battleMyProgress" class="tka-prog-fill" style="width:0%"></div>
            </div>
          </div>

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
                <circle cx="55" cy="55" r="51" fill="none" stroke="rgba(148,163,184,0.12)" stroke-width="1.2" />
                <circle cx="55" cy="55" r="45" fill="none" stroke="rgba(148,163,184,0.18)" stroke-width="6.5" />
                <circle
                  id="battleTimerRingProgress"
                  cx="55"
                  cy="55"
                  r="45"
                  fill="none"
                  stroke="url(#tkaRingWork)"
                  stroke-width="6.5"
                  stroke-linecap="round"
                  style="transition:stroke-dashoffset 0.35s linear;"
                />
              </svg>
              <div style="position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:8px;">
                <div id="battleTimerClock" class="tka-tabular" style="font-size:32px;font-weight:900;color:var(--tka-text);letter-spacing:-0.02em;line-height:1;">25:00</div>
                <div id="battlePomodoroPhase" style="font-size:9px;font-weight:800;letter-spacing:0.12em;color:var(--tka-emerald-text);margin-top:5px;">POMODORO FOCUS</div>
                <div id="battlePomodoroSession" style="font-size:10px;color:var(--tka-muted);margin-top:2px;">Session 1 / 4</div>
              </div>
            </div>
          </div>

          <div id="battlePomodoroControls" class="tka-timer-controls">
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

          <div id="battlePrivateChecklistBox" class="tka-hidden" style="margin-bottom:10px;"></div>

          <div id="battlePomodoroHint" style="text-align:center;font-size:11px;color:var(--tka-muted);margin-bottom:10px;line-height:1.4;">
            25m focus · 5m short break · 15m long break after 4 sessions. Break time does not count.
          </div>

          <div class="tka-subcard tka-timer-hud">
            <div style="min-width:0;">
              <div style="font-size:9px;font-weight:800;letter-spacing:0.12em;color:var(--tka-muted);">DEADLINE</div>
              <div id="battleTimerDeadline" class="tka-tabular" style="font-size:12px;font-weight:900;color:var(--tka-text);margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">--:--</div>
            </div>
            <div style="text-align:center;min-width:0;">
              <div style="font-size:9px;font-weight:800;letter-spacing:0.12em;color:var(--tka-muted);">CYCLE</div>
              <div id="battleEngineLabel" style="font-size:11px;font-weight:800;color:var(--tka-emerald-text);margin-top:2px;white-space:nowrap;">25/5/15m</div>
            </div>
            <div style="text-align:right;min-width:0;">
              <div style="font-size:9px;font-weight:800;letter-spacing:0.12em;color:var(--tka-muted);">PRIZE POOL</div>
              <div class="tka-tabular" style="font-size:12px;font-weight:900;color:var(--tka-gold-text);margin-top:2px;white-space:nowrap;"><span id="battleTimerStake">0</span> PTS</div>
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
        <div class="tka-card" style="width:100%;max-width:460px;text-align:center;">
          <div id="battleResultEyebrow" class="tka-eyebrow">BATTLE RESULTS</div>
          <div id="battleResultTitle" style="font-size:28px;font-weight:900;margin-top:4px;letter-spacing:-0.01em;color:#22f59e;">VICTORY!</div>
          <div id="battleResultIcon" style="margin:12px 0;"></div>
          <div id="battlePrizeAmount" class="tka-tabular" style="font-size:30px;font-weight:900;color:#22f59e;">+0 PTS</div>
          <p id="battleResultText" style="font-size:12px;color:var(--tka-text-soft);margin:6px 0 12px;line-height:1.45;"></p>
          <div id="battleResultComparison" style="text-align:left;margin-bottom:14px;"></div>
          <p id="battlePrizeStatus" style="font-size:11px;color:var(--tka-muted);margin:0 0 14px;"></p>
          <div style="display:flex;flex-direction:column;gap:9px;">
            <button id="battleClaimButton" type="button" class="tka-btn tka-btn-emerald" style="width:100%;" onclick="taskoraClaimPrize()">
              CLAIM PRIZE
            </button>
            <button type="button" class="tka-btn tka-btn-ghost" style="width:100%;" onclick="taskoraCloseResult()">
              RETURN TO ARENA LOBBY
            </button>
            <button type="button" class="tka-btn tka-btn-outline-coral" style="width:100%;" onclick="taskoraExitChallengeToMain()">
              <i class="fa-solid fa-arrow-left"></i> BACK TO TASKORA
            </button>
          </div>
        </div>
      `;
    }

    if (!$("tkaConfirmCancelModal")) {
      const cancelModal = document.createElement("div");
      cancelModal.id = "tkaConfirmCancelModal";
      cancelModal.innerHTML = `
        <div class="tka-card" style="width:100%;max-width:360px;text-align:center;">
          <div style="width:48px;height:48px;border-radius:14px;background:rgba(255,107,107,0.14);border:1px solid rgba(255,107,107,0.34);color:#fb7185;display:inline-flex;align-items:center;justify-content:center;font-size:20px;margin-bottom:12px;">
            <i class="fa-solid fa-triangle-exclamation"></i>
          </div>
          <div id="tkaConfirmTitle" style="font-size:18px;font-weight:900;color:var(--tka-text);">Cancel Challenge?</div>
          <p id="tkaConfirmDesc" style="font-size:12px;color:var(--tka-muted);margin:8px 0 20px;line-height:1.5;">
            Are you sure you want to leave or cancel this challenge?
          </p>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
            <button id="tkaConfirmNo" type="button" class="tka-btn tka-btn-ghost">STAY IN</button>
            <button id="tkaConfirmYes" type="button" class="tka-btn tka-btn-coral">CONFIRM</button>
          </div>
        </div>
      `;
      document.body.appendChild(cancelModal);
    }

    if (!$("chPointsModal")) {
      const pm = document.createElement("div");
      pm.id = "chPointsModal";
      pm.className = "tka-modal-backdrop hidden";
      pm.innerHTML = `
        <div class="tka-card" style="width:100%;max-width:370px;text-align:center;">
          <div style="width:48px;height:48px;border-radius:14px;background:rgba(250,204,21,0.14);border:1px solid rgba(250,204,21,0.34);color:var(--tka-gold-text);display:inline-flex;align-items:center;justify-content:center;font-size:20px;margin-bottom:12px;">
            <i class="fa-solid fa-coins"></i>
          </div>
          <div id="chPointsTitle" style="font-size:18px;font-weight:900;color:var(--tka-text);">Not Enough Points</div>
          <p id="chPointsMessage" style="font-size:12px;color:var(--tka-muted);margin:8px 0 16px;line-height:1.5;"></p>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:18px;">
            <div class="tka-subcard" style="padding:10px;">
              <div style="font-size:10px;font-weight:800;color:var(--tka-muted);">YOUR POINTS</div>
              <div id="chPointsCurrent" class="tka-tabular" style="font-size:18px;font-weight:900;color:var(--tka-text);margin-top:2px;">0</div>
            </div>
            <div class="tka-subcard" style="padding:10px;">
              <div style="font-size:10px;font-weight:800;color:var(--tka-gold-text);">REQUIRED</div>
              <div id="chPointsNeeded" class="tka-tabular" style="font-size:18px;font-weight:900;color:var(--tka-gold-text);margin-top:2px;">0</div>
            </div>
          </div>
          <button type="button" class="tka-btn tka-btn-ghost" style="width:100%;" onclick="taskoraClosePointsModal()">CLOSE</button>
        </div>
      `;
      document.body.appendChild(pm);
    }

    if (!$("taskoraNameEditModal")) {
      const nm = document.createElement("div");
      nm.id = "taskoraNameEditModal";
      nm.className = "tka-modal-backdrop hidden";
      nm.innerHTML = `
        <div class="tka-card" style="width:100%;max-width:360px;">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:14px;">
            <div style="font-size:16px;font-weight:900;color:var(--tka-text);">EDIT FIGHTER NAME</div>
            <button type="button" onclick="taskoraCloseNameEdit()" style="background:transparent;border:none;color:var(--tka-muted);font-size:16px;cursor:pointer;">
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
     FIREBASE REALTIME DATABASE LISTENERS, PRIVATE SELECTIONS & SETTLEMENT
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
          const previousStatus = allChallenges[code]?.status;
          ch.code = code;
          allChallenges[code] = ch;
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
  }

  async function checkBattleCompletionOrDeadline(code, ch) {
    if (!ch || ch.status !== "active" || finalizePending.has(code)) return;
    const members = Object.values(ch.members || {});
    if (members.length < 2) return;

    const goalMs = Number(ch.goalMinutes || 30) * 60000;
    const deadlinePassed = !!(ch.endsAt && nowMs() >= Number(ch.endsAt));

    const me = ch.members?.[uid];
    if (me && !me.finishedAt) {
      const myValidMs = getValidElapsedMs(me, goalMs);
      if (myValidMs >= goalMs) {
        await runTransaction(ref(db, "challenges/" + code + "/members/" + uid), (cur) => {
          if (!cur || cur.finishedAt) return;
          cur.elapsedMs = goalMs;
          cur.runningSince = null;
          cur.finishedAt = nowMs();
          cur.stage = "completed";
          return cur;
        }).catch(() => {});
        return;
      }
    }

    const bothFinished = members.every(
      (m) => !!m.finishedAt || getValidElapsedMs(m, goalMs) >= goalMs
    );

    if (!bothFinished && !deadlinePassed) return;

    finalizePending.add(code);
    try {
      let revealedSelections = {};
      if (getBattleMode(ch) === "minitasks") {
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

        const gMs = Number(cur.goalMinutes || 30) * 60000;
        const now = nowMs();
        const isDeadline = !!(cur.endsAt && now >= Number(cur.endsAt));
        const allDone = curMembers.every(
          (m) => !!m.finishedAt || getValidElapsedMs(m, gMs) >= gMs
        );
        if (!allDone && !isDeadline) return;

        const mode = getBattleMode(cur);
        const resultsSummary = {};

        curMembers.forEach((m) => {
          const validMs = getValidElapsedMs(m, gMs);
          cur.members[m.uid].elapsedMs = validMs;
          cur.members[m.uid].runningSince = null;
          if (!cur.members[m.uid].finishedAt && validMs >= gMs) {
            cur.members[m.uid].finishedAt = now;
          }
          cur.members[m.uid].stage = "completed";

          const priv = revealedSelections[m.uid] || {};
          const miniTasksList = Array.isArray(priv.miniTasks) ? priv.miniTasks : [];
          const uniqueCompletedIds = new Set(
            miniTasksList.filter((mt) => mt && mt.completed).map((mt) => String(mt.id))
          );
          const completedCount =
            mode === "minitasks"
              ? uniqueCompletedIds.size > 0
                ? uniqueCompletedIds.size
                : Number(m.completedMiniTasksCount || 0)
              : 0;
          const selectedCount =
            mode === "minitasks"
              ? miniTasksList.length > 0
                ? miniTasksList.length
                : Number(m.selectedMiniTasksCount || completedCount)
              : 0;
          const miniTaskScore = completedCount * 10;

          resultsSummary[m.uid] = {
            uid: m.uid,
            name: m.name || "Player",
            validFocusMs: validMs,
            focusedMinutes: Math.round((validMs / 60000) * 10) / 10,
            selectedMiniTasksCount: selectedCount,
            completedMiniTasksCount: completedCount,
            miniTaskScore,
            finalScore: mode === "minitasks" ? miniTaskScore : Math.round(validMs / 1000),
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

        if (mode === "minitasks") {
          if (r1.completedMiniTasksCount === r2.completedMiniTasksCount) {
            isDraw = true;
          } else {
            winner = r1.completedMiniTasksCount > r2.completedMiniTasksCount ? p1 : p2;
          }
        } else {
          const s1 = Math.floor(r1.validFocusMs / 1000);
          const s2 = Math.floor(r2.validFocusMs / 1000);
          if (s1 === s2) {
            isDraw = true;
          } else {
            winner = s1 > s2 ? p1 : p2;
          }
        }

        cur.results = resultsSummary;
        cur.endedAt = now;
        cur.resultReason = isDeadline && !allDone ? "deadline" : "completed";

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
        throw Error("Not enough points to pay your challenge stake.");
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
        notifyToast("Challenge cancelled. Your stake was refunded.", "success");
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
        notifyToast("Battle ended in a Draw! Your stake was refunded.", "success");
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
            " Check Firebase Realtime Database rules for /publicChallenges."
        )
    );
  }

  /* ==========================================================================
     FULL-SCREEN SCREEN RENDERERS
     ========================================================================== */

  function renderLoadingView() {
    return `
      <div class="tka-card tka-boot-wrap" style="max-width:440px;width:100%;margin:auto;">
        <div class="tka-boot-orb">
          <div class="tka-boot-ring-outer"></div>
          <div class="tka-boot-ring-inner"></div>
          <i class="fa-solid fa-bolt" style="font-size:24px;color:#22f59e;filter:drop-shadow(0 0 10px rgba(34,245,158,0.65));"></i>
        </div>
        <div class="tka-eyebrow">TASKORA ARENA</div>
        <h2 class="tka-title" style="margin-top:6px;">LOADING FOCUS BATTLE</h2>
        <p class="tka-subtitle" style="margin-top:6px;">${esc(bootStatusText)}</p>
        <div class="tka-boot-bar">
          <div class="tka-boot-bar-fill"></div>
        </div>
      </div>
    `;
  }

  function renderRegistrationView() {
    const initialVal = esc($("challengePlayerName")?.value || state()?.profile?.name || "");
    return `
      <div class="tka-card" style="max-width:440px;width:100%;margin:auto;text-align:center;">
        <div class="tka-eyebrow">TASKORA ARENA</div>
        <h2 class="tka-title">FOCUS BATTLE 2.0</h2>
        <p class="tka-subtitle" style="margin-bottom:18px;">Create your Fighter Profile inside Taskora to enter 1v1 Focus Battles</p>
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
          <i class="fa-solid fa-shield-halved"></i> SAVE NAME &amp; ENTER ARENA
        </button>
        <div id="chRegistrationMessage" style="font-size:11px;color:var(--tka-gold-text);margin-top:10px;min-height:16px;" role="status" aria-live="polite"></div>
      </div>
    `;
  }

  function renderLobbyView(mine, history) {
    const wins = history.filter(([, h]) => h.status === "completed" && h.winnerUid === uid).length;
    const losses = history.filter(([, h]) => h.status === "completed" && h.winnerUid && h.winnerUid !== uid).length;
    const drawsOrExp = history.filter(
      ([, h]) => h.status === "draw" || h.status === "failed" || h.status === "cancelled"
    ).length;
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
          <h2 class="tka-title">FOCUS BATTLE 2.0</h2>
          <p class="tka-subtitle">Pomodoro Timer Duels &amp; Taskora Mini-Task Sprint Battles</p>
        </div>

        <div class="tka-subcard" style="padding:14px 16px;display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:16px;">
          <div style="display:flex;align-items:center;gap:12px;min-width:0;">
            ${avatarHTML(displayName, "", "")}
            <div style="min-width:0;">
              <div style="display:flex;align-items:center;gap:6px;">
                <span style="font-size:15px;font-weight:900;color:var(--tka-text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(displayName)}</span>
                <button type="button" onclick="taskoraEditPlayerName()" title="Edit Fighter Name" style="background:transparent;border:none;color:var(--tka-muted);cursor:pointer;padding:4px;">
                  <i class="fa-solid fa-pen-to-square" style="font-size:12px;"></i>
                </button>
              </div>
              <div style="font-size:11px;font-family:ui-monospace,monospace;color:var(--tka-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(pid)}</div>
            </div>
          </div>
          <div style="text-align:right;flex-shrink:0;">
            <div style="font-size:10px;font-weight:800;letter-spacing:0.14em;color:var(--tka-muted);">TASKORA WALLET</div>
            <div class="tka-tabular" style="display:flex;align-items:center;justify-content:flex-end;gap:6px;margin-top:2px;">
              <span style="font-size:20px;font-weight:900;color:var(--tka-text);">${points().toLocaleString()}</span>
              <i class="fa-solid fa-coins" style="color:var(--tka-gold-text);font-size:14px;"></i>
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
                <div style="font-size:12px;font-weight:900;color:var(--tka-gold-text);">VICTORY REWARD READY!</div>
                <div style="font-size:11px;color:var(--tka-text-soft);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(unclaimedWins[0][1].title || "Focus Battle")} · +${Number(unclaimedWins[0][1].stake || 0) * 2} PTS</div>
              </div>
            </div>
            <button type="button" class="tka-btn tka-btn-emerald" style="min-height:36px;padding:8px 14px;font-size:11px;" onclick="taskoraOpenBet('${escJsAttr(unclaimedWins[0][0])}')">
              CLAIM PRIZE
            </button>
          </div>
        `
            : ""
        }

        <div class="tka-grid-2" style="margin-bottom:20px;">
          <button type="button" class="tka-btn tka-btn-emerald" onclick="taskoraSetArenaView('create')">
            <i class="fa-solid fa-plus"></i> CREATE BATTLE
          </button>
          <button type="button" class="tka-btn tka-btn-warm" onclick="taskoraSetArenaView('find')">
            <i class="fa-solid fa-bolt"></i> JOIN BATTLE
          </button>
        </div>

        <div class="tka-grid-2">
          <div style="display:flex;flex-direction:column;">
            <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;padding:0 2px;">
              <span style="font-size:11px;font-weight:900;letter-spacing:0.14em;color:var(--tka-text-soft);">YOUR ACTIVE MATCHES</span>
              <span style="font-size:11px;font-weight:800;color:var(--tka-emerald-text);">${mine.length} active</span>
            </div>
            <div style="display:flex;flex-direction:column;gap:9px;flex:1;">
              ${
                mine.length
                  ? mine
                      .map(([code, ch]) => {
                        const opp = Object.values(ch.members || {}).find((m) => m.uid !== uid);
                        const isLive = ch.status === "active";
                        const isMini = getBattleMode(ch) === "minitasks";
                        const badgeBg = isLive
                          ? "var(--tka-emerald-soft);color:var(--tka-emerald-text);"
                          : "rgba(250,204,21,0.15);color:var(--tka-gold-text);";
                        return `
                          <button type="button" onclick="taskoraOpenBet('${escJsAttr(code)}')" class="tka-subcard" style="width:100%;padding:12px;display:flex;align-items:center;justify-content:space-between;gap:10px;text-align:left;cursor:pointer;transition:border-color 0.16s;">
                            <div style="display:flex;align-items:center;gap:10px;min-width:0;">
                              ${avatarHTML(opp ? opp.name : ch.title, isLive ? "" : "amber", "sm")}
                              <div style="min-width:0;">
                                <div style="display:flex;align-items:center;gap:6px;">
                                  <span style="font-size:13px;font-weight:800;color:var(--tka-text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(ch.title || "Focus Battle")}</span>
                                </div>
                                <div style="font-size:11px;color:var(--tka-muted);margin-top:3px;display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                                  <span style="color:${isMini ? "var(--tka-accent-text)" : "var(--tka-emerald-text)"};font-weight:800;">${isMini ? "TASKS" : "POMODORO"}</span>
                                  <span style="color:var(--tka-gold-text);font-weight:700;">${Number(ch.stake || 0) * 2} pts</span>
                                  <span>· ${fmtMinutesLabel(ch.goalMinutes || 0)}</span>
                                  <span style="font-size:9px;font-weight:900;padding:2px 6px;border-radius:6px;text-transform:uppercase;background:${badgeBg}">${esc(ch.status || "open")}</span>
                                </div>
                              </div>
                            </div>
                            <i class="fa-solid fa-chevron-right" style="font-size:11px;color:var(--tka-muted);"></i>
                          </button>
                        `;
                      })
                      .join("")
                  : `
                    <div class="tka-subcard" style="padding:22px 14px;text-align:center;">
                      <div style="font-size:12px;color:var(--tka-muted);">No active matches yet.</div>
                      <button type="button" onclick="taskoraSetArenaView('create')" style="margin-top:8px;background:transparent;border:none;color:var(--tka-emerald-text);font-size:12px;font-weight:800;cursor:pointer;">
                        Create a battle or join an invite code →
                      </button>
                    </div>
                  `
              }
            </div>
          </div>

          <div style="display:flex;flex-direction:column;">
            <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;padding:0 2px;">
              <span style="font-size:11px;font-weight:900;letter-spacing:0.14em;color:var(--tka-text-soft);">YOUR RECORD</span>
              <span style="font-size:11px;color:var(--tka-muted);font-weight:700;">${history.length} matches</span>
            </div>
            <div class="tka-subcard" style="padding:14px;flex:1;display:flex;flex-direction:column;">
              <div style="display:grid;grid-template-columns:repeat(3,1fr);text-align:center;padding-bottom:12px;border-bottom:1px solid var(--tka-border);">
                <div>
                  <div style="font-size:11px;color:var(--tka-muted);font-weight:700;display:inline-flex;align-items:center;gap:4px;">${miniTrophySVG(14)}<span>Won</span></div>
                  <div class="tka-tabular" style="font-size:22px;font-weight:900;color:var(--tka-emerald-text);margin-top:2px;">${wins}</div>
                </div>
                <div style="border-left:1px solid var(--tka-border);border-right:1px solid var(--tka-border);">
                  <div style="font-size:11px;color:var(--tka-muted);font-weight:700;display:inline-flex;align-items:center;gap:4px;">${miniSwordsSVG(14)}<span>Lost</span></div>
                  <div class="tka-tabular" style="font-size:22px;font-weight:900;color:#ff6b6b;margin-top:2px;">${losses}</div>
                </div>
                <div>
                  <div style="font-size:11px;color:var(--tka-muted);font-weight:700;display:inline-flex;align-items:center;gap:4px;">${miniClockSVG(14)}<span>Draw/End</span></div>
                  <div class="tka-tabular" style="font-size:22px;font-weight:900;color:var(--tka-gold-text);margin-top:2px;">${drawsOrExp}</div>
                </div>
              </div>

              <div style="display:flex;flex-direction:column;gap:7px;margin-top:12px;flex:1;">
                ${
                  visibleHistory.length
                    ? visibleHistory
                        .map(([code, h]) => {
                          const isWin = h.status === "completed" && h.winnerUid === uid;
                          const isLoss = h.status === "completed" && h.winnerUid && h.winnerUid !== uid;
                          const isDraw = h.status === "draw";
                          const outcomeLabel = isWin
                            ? `+${Number(h.stake || 0) * 2} PTS`
                            : isLoss
                            ? `−${Number(h.stake || 0)} PTS`
                            : isDraw
                            ? "DRAW"
                            : h.status === "cancelled"
                            ? "CANCELLED"
                            : "EXPIRED";
                          const outcomeColor = isWin
                            ? "var(--tka-emerald-text)"
                            : isLoss
                            ? "#ff6b6b"
                            : isDraw
                            ? "#0284c7"
                            : "var(--tka-muted)";
                          const badgeCls = isWin ? "tka-outcome-win" : isLoss ? "tka-outcome-loss" : "tka-outcome-exp";
                          const badgeIcon = isWin ? miniTrophySVG(15) : isLoss ? miniSwordsSVG(15) : miniClockSVG(15);
                          const isOpen = expandedHistoryCode === code;
                          const opp = Object.values(h.members || {}).find((m) => m.uid !== uid);
                          const myRes = h.results?.[uid];
                          return `
                            <div style="border-radius:11px;background:var(--tka-input-bg);border:1px solid var(--tka-border);overflow:hidden;">
                              <button type="button" onclick="taskoraToggleHistoryRow('${escJsAttr(code)}')" style="width:100%;padding:8px 10px;background:transparent;border:none;display:flex;align-items:center;justify-content:space-between;gap:8px;cursor:pointer;text-align:left;">
                                <span style="display:flex;align-items:center;gap:8px;min-width:0;">
                                  <span class="tka-outcome-badge ${badgeCls}">${badgeIcon}</span>
                                  <span style="font-size:12px;font-weight:700;color:var(--tka-text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(h.title || code)}</span>
                                </span>
                                <span style="display:flex;align-items:center;gap:7px;flex-shrink:0;">
                                  <span style="font-size:10px;font-weight:900;color:${outcomeColor};">${outcomeLabel}</span>
                                  <i class="fa-solid fa-chevron-down" style="font-size:9px;color:var(--tka-muted);transform:${isOpen ? "rotate(180deg)" : "none"};transition:transform 0.16s;"></i>
                                </span>
                              </button>
                              ${
                                isOpen
                                  ? `
                                <div style="padding:7px 11px 9px;border-top:1px solid var(--tka-border);font-size:11px;color:var(--tka-muted);display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
                                  <span>${isWin ? "Victory" : isLoss ? "Defeat" : isDraw ? "Draw" : "Ended"} vs <strong style="color:var(--tka-text);">${esc(opp?.name || "Rival")}</strong> · ${
                                      getBattleMode(h) === "minitasks" && myRes
                                        ? `${myRes.completedMiniTasksCount} tasks (${myRes.miniTaskScore} pts)`
                                        : fmtMinutesLabel(h.goalMinutes || 0)
                                    }</span>
                                  <span style="font-family:ui-monospace,monospace;">${esc(code)}</span>
                                </div>
                              `
                                  : ""
                              }
                            </div>
                          `;
                        })
                        .join("")
                    : `<div style="font-size:11px;color:var(--tka-muted);text-align:center;padding:12px 0;">No completed matches yet.</div>`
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

  function renderCreateView() {
    const isMini = createForm.mode === "minitasks";
    const goalQuick = [
      { label: "25 min", val: 25, unit: "min" },
      { label: "50 min", val: 50, unit: "min" },
      { label: "100 min", val: 100, unit: "min" },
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
      <div class="tka-card" style="max-width:520px;width:100%;margin:0 auto;">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;">
          <button type="button" class="tka-back-btn" onclick="taskoraSetArenaView('lobby')">
            <i class="fa-solid fa-chevron-left"></i> ARENA LOBBY
          </button>
          <span style="font-size:10px;font-weight:900;letter-spacing:0.18em;color:var(--tka-gold-text);background:rgba(250,204,21,0.12);border:1px solid rgba(250,204,21,0.28);padding:4px 10px;border-radius:999px;">CHOOSE MODE</span>
        </div>

        <h2 class="tka-title" style="text-align:center;margin-bottom:16px;">CREATE BATTLE</h2>

        <div class="tka-mode-grid">
          <button
            type="button"
            class="tka-mode-card ${!isMini ? "active-timer" : ""}"
            onclick="taskoraSetCreateMode('timer')"
          >
            <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;">
              <div style="width:34px;height:34px;border-radius:10px;background:var(--tka-emerald-soft);color:var(--tka-emerald-text);display:flex;align-items:center;justify-content:center;font-size:15px;">
                <i class="fa-solid fa-stopwatch"></i>
              </div>
              <span style="font-size:9px;font-weight:900;letter-spacing:0.12em;color:${!isMini ? "var(--tka-emerald-text)" : "var(--tka-muted)"};">MODE 1</span>
            </div>
            <div style="font-size:13px;font-weight:900;color:var(--tka-text);line-height:1.25;">FOCUS TIMER BATTLE</div>
            <p style="font-size:11px;color:var(--tka-muted);margin:5px 0 0;line-height:1.4;">
              Pomodoro cycle (25m focus, 5m break, 15m break after 4 sessions). Valid focus time decides the winner.
            </p>
          </button>

          <button
            type="button"
            class="tka-mode-card ${isMini ? "active-minitasks" : ""}"
            onclick="taskoraSetCreateMode('minitasks')"
          >
            <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;">
              <div style="width:34px;height:34px;border-radius:10px;background:rgba(167,139,250,0.18);color:var(--tka-accent-text);display:flex;align-items:center;justify-content:center;font-size:15px;">
                <i class="fa-solid fa-list-check"></i>
              </div>
              <span style="font-size:9px;font-weight:900;letter-spacing:0.12em;color:${isMini ? "var(--tka-accent-text)" : "var(--tka-muted)"};">MODE 2</span>
            </div>
            <div style="font-size:13px;font-weight:900;color:var(--tka-text);line-height:1.25;">TIMER + MINI-TASKS</div>
            <p style="font-size:11px;color:var(--tka-muted);margin:5px 0 0;line-height:1.4;">
              Pomodoro timer (25m/5m/15m) + your Taskora due mini-tasks (+10 pts each). Most mini-tasks wins!
            </p>
          </button>
        </div>

        <div style="margin-bottom:15px;">
          <label class="tka-label" for="tkaCreateTitle">BATTLE NAME (OPTIONAL)</label>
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

        <div style="margin-bottom:15px;">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;">
            <label class="tka-label" for="tkaCreateGoalInput" style="margin:0;">FOCUS TIMER DURATION</label>
            <span id="tkaGoalBadge" class="tka-tabular" style="font-size:12px;font-weight:900;color:var(--tka-emerald-text);">${fmtMinutesLabel(goalTotalMin)}</span>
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
              placeholder="Enter duration"
            />
            <div class="tka-unit-toggle" role="group" aria-label="Duration time unit">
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

        <div style="margin-bottom:15px;">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;">
            <label class="tka-label" for="tkaCreateStakeInput" style="margin:0;">STAKE POINTS</label>
            <span style="font-size:11px;color:var(--tka-muted);">Winner Pool: <strong id="tkaPrizeBadge" class="tka-tabular" style="color:var(--tka-gold-text);">${createForm.stake * 2} pts</strong></span>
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

        <div style="margin-bottom:18px;">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;">
            <label class="tka-label" for="tkaCreateDeadlineInput" style="margin:0;">BATTLE DEADLINE</label>
            <span id="tkaDeadlineBadge" class="tka-tabular" style="font-size:12px;font-weight:900;color:var(--tka-text-soft);">${fmtMinutesLabel(deadlineTotalMin)}</span>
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

        <button id="tkaGenerateBattleBtn" type="button" class="tka-btn tka-btn-gold" style="width:100%;font-size:13px;" onclick="createTaskoraChallenge()">
          <i class="fa-solid fa-fire"></i> GENERATE ${isMini ? "MINI-TASK" : "POMODORO"} BATTLE
        </button>

        <div style="margin-top:12px;text-align:center;font-size:12px;color:var(--tka-muted);display:flex;align-items:center;justify-content:center;gap:6px;">
          <i class="fa-solid fa-coins" style="color:var(--tka-gold-text);font-size:11px;"></i>
          <span>Available Taskora points: <strong class="tka-tabular" style="color:var(--tka-gold-text);">${points().toLocaleString()} pts</strong></span>
        </div>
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
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px;">
          <button type="button" class="tka-back-btn" onclick="taskoraSetArenaView('lobby')">
            <i class="fa-solid fa-chevron-left"></i> ARENA LOBBY
          </button>
          <div style="display:flex;align-items:center;gap:6px;">
            <div style="display:inline-flex;background:var(--tka-input-bg);border:1px solid var(--tka-border);border-radius:10px;padding:3px;">
              <button type="button" onclick="taskoraSetFindLayout('grid')" style="border:none;border-radius:7px;padding:5px 9px;font-size:11px;font-weight:800;cursor:pointer;background:${isGrid ? "var(--tka-emerald-soft)" : "transparent"};color:${isGrid ? "var(--tka-emerald-text)" : "var(--tka-muted)"};">
                <i class="fa-solid fa-grip"></i> Grid
              </button>
              <button type="button" onclick="taskoraSetFindLayout('list')" style="border:none;border-radius:7px;padding:5px 9px;font-size:11px;font-weight:800;cursor:pointer;background:${!isGrid ? "var(--tka-emerald-soft)" : "transparent"};color:${!isGrid ? "var(--tka-emerald-text)" : "var(--tka-muted)"};">
                <i class="fa-solid fa-list"></i> List
              </button>
            </div>
            <button type="button" onclick="taskoraToggleDiagnostics()" title="Firebase Diagnostics" style="width:32px;height:32px;border-radius:10px;background:var(--tka-input-bg);border:1px solid var(--tka-border);color:var(--tka-muted);cursor:pointer;">
              <i class="fa-solid fa-gear"></i>
            </button>
          </div>
        </div>

        <div style="text-align:center;margin-bottom:16px;">
          <h2 class="tka-title">${isGrid ? "AVAILABLE BATTLES" : "FIND A BATTLE"}</h2>
          <p class="tka-subtitle">Public matchmaking · Join live open Taskora challenges</p>
        </div>

        <div style="display:flex;flex-wrap:wrap;gap:8px;margin-bottom:16px;">
          <div style="flex:1;min-width:200px;display:flex;align-items:center;gap:6px;background:var(--tka-input-bg);border:1px solid var(--tka-border);border-radius:12px;padding:4px 6px 4px 12px;">
            <i class="fa-solid fa-key" style="color:var(--tka-muted);font-size:12px;"></i>
            <input
              id="tkaQuickCodeInput"
              type="text"
              maxlength="6"
              value="${esc(joinInputCode)}"
              oninput="this.value=this.value.toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,6)"
              placeholder="ENTER INVITE CODE"
              style="flex:1;background:transparent;border:none;color:var(--tka-text);font-family:ui-monospace,monospace;font-size:13px;font-weight:800;letter-spacing:0.16em;outline:none;padding:8px 0;"
            />
            <button type="button" onclick="taskoraOpenJoinCode(document.getElementById('tkaQuickCodeInput').value)" class="tka-btn tka-btn-emerald" style="min-height:34px;padding:6px 12px;font-size:11px;">
              GO
            </button>
          </div>
          <button type="button" onclick="taskoraRefreshPublicChallenges()" class="tka-btn" style="background:var(--tka-emerald-soft);border:1px solid rgba(34,245,158,0.42);color:var(--tka-emerald-text);">
            <i class="fa-solid fa-rotate"></i> Refresh Arena
          </button>
        </div>

        ${
          diagOpen
            ? `
          <div class="tka-subcard" style="padding:12px;margin-bottom:16px;">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;">
              <span style="font-size:11px;font-weight:900;color:var(--tka-text-soft);letter-spacing:0.1em;">FIREBASE DIAGNOSTICS</span>
              <button type="button" onclick="taskoraFirebaseCheck()" class="tka-btn tka-btn-ghost" style="min-height:30px;padding:4px 10px;font-size:10px;">RUN CHECK</button>
            </div>
            <pre id="chDiagOut" class="hidden" style="margin:0;white-space:pre-wrap;font-size:11px;color:var(--tka-emerald-text);font-family:ui-monospace,monospace;background:var(--tka-input-bg);padding:10px;border-radius:10px;border:1px solid var(--tka-border);"></pre>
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
                  const isMini = getBattleMode(ch) === "minitasks";
                  const btnClass = isMini ? "tka-btn-violet" : idx % 2 === 1 ? "tka-btn-coral" : "tka-btn-emerald";
                  return `
                    <div class="tka-subcard" style="padding:15px;display:flex;flex-direction:column;justify-content:space-between;">
                      <div>
                        <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px;">
                          <div style="min-width:0;">
                            <span style="display:inline-block;font-size:9px;font-weight:900;letter-spacing:0.12em;padding:2px 7px;border-radius:6px;margin-bottom:4px;background:${
                              isMini ? "rgba(167,139,250,0.16);color:var(--tka-accent-text);" : "var(--tka-emerald-soft);color:var(--tka-emerald-text);"
                            }">${isMini ? "MODE 2 · MINI-TASKS" : "MODE 1 · POMODORO"}</span>
                            <div style="font-size:14px;font-weight:900;color:var(--tka-text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(ch.title || "Focus Battle")}</div>
                            <div style="font-size:11px;color:var(--tka-muted);margin-top:2px;">Host ${esc(ch.creatorName || "Taskora Player")}</div>
                          </div>
                          <span style="font-size:10px;font-family:ui-monospace,monospace;font-weight:800;color:var(--tka-muted);background:var(--tka-chip-bg);padding:3px 7px;border-radius:6px;">${esc(code)}</span>
                        </div>
                        <div style="margin-top:12px;display:flex;flex-direction:column;gap:5px;font-size:12px;">
                          <div style="display:flex;justify-content:space-between;">
                            <span style="color:var(--tka-muted);">Focus Timer</span>
                            <span class="tka-tabular" style="font-weight:800;color:var(--tka-text);">${fmtMinutesLabel(ch.goalMinutes || 0)}</span>
                          </div>
                          <div style="display:flex;justify-content:space-between;">
                            <span style="color:var(--tka-muted);">Stake</span>
                            <span class="tka-tabular" style="font-weight:800;color:var(--tka-gold-text);">${Number(ch.stake || 0)} pts</span>
                          </div>
                        </div>
                      </div>
                      <button type="button" class="tka-btn ${btnClass}" style="width:100%;margin-top:14px;min-height:38px;" onclick="taskoraOpenJoinCode('${escJsAttr(code)}')">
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
                .map(([code, ch]) => {
                  const isMini = getBattleMode(ch) === "minitasks";
                  return `
                  <div class="tka-subcard" style="padding:12px 14px;display:flex;align-items:center;justify-content:space-between;gap:12px;">
                    <div style="display:flex;align-items:center;gap:11px;min-width:0;">
                      ${avatarHTML(ch.creatorName || "Host", "rival", "sm")}
                      <div style="min-width:0;">
                        <div style="font-size:14px;font-weight:800;color:var(--tka-text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(ch.creatorName || "Taskora Player")}</div>
                        <div style="font-size:11px;color:var(--tka-muted);margin-top:2px;display:flex;gap:8px;flex-wrap:wrap;">
                          <span style="color:${isMini ? "var(--tka-accent-text)" : "var(--tka-emerald-text)"};font-weight:800;">${isMini ? "MINI-TASKS" : "POMODORO"}</span>
                          <span style="color:var(--tka-gold-text);font-weight:800;">${Number(ch.stake || 0)} pts</span>
                          <span>${fmtMinutesLabel(ch.goalMinutes || 0)}</span>
                        </div>
                      </div>
                    </div>
                    <button type="button" class="tka-btn tka-btn-emerald" style="min-height:36px;padding:8px 16px;" onclick="taskoraOpenJoinCode('${escJsAttr(code)}')">
                      JOIN
                    </button>
                  </div>
                `;
                })
                .join("")}
            </div>
          `
            : `
          <div class="tka-subcard" style="padding:28px 16px;text-align:center;">
            <div style="font-size:13px;font-weight:800;color:var(--tka-text-soft);">No open public battles right now.</div>
            <p style="font-size:11px;color:var(--tka-muted);margin:6px 0 14px;">Enter a friend's 6-character code above or create your own duel.</p>
            <button type="button" class="tka-btn tka-btn-gold" onclick="taskoraSetArenaView('create')">
              CREATE BATTLE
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
    const rivalName = p?.rivalName || "Waiting for code";
    const isMini = p?.mode === "minitasks";

    return `
      <div class="tka-card" style="max-width:500px;width:100%;margin:0 auto;">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;">
          <button type="button" class="tka-back-btn" onclick="taskoraSetArenaView('find')">
            <i class="fa-solid fa-chevron-left"></i> AVAILABLE BATTLES
          </button>
          <span style="font-size:11px;font-family:ui-monospace,monospace;font-weight:800;color:var(--tka-emerald-text);">${esc(codeVal || "------")}</span>
        </div>

        <div style="text-align:center;margin-bottom:16px;">
          ${
            p
              ? `<span style="display:inline-block;font-size:10px;font-weight:900;letter-spacing:0.14em;padding:3px 10px;border-radius:999px;margin-bottom:5px;background:${
                  isMini ? "rgba(167,139,250,0.18);color:var(--tka-accent-text);" : "var(--tka-emerald-soft);color:var(--tka-emerald-text);"
                }">${isMini ? "MODE 2 · FOCUS TIMER + MINI-TASKS" : "MODE 1 · POMODORO FOCUS BATTLE"}</span>`
              : ""
          }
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
          ${joinLookupPending ? `<div style="font-size:11px;color:var(--tka-emerald-text);margin-top:6px;">Searching Firebase arena…</div>` : ""}
          ${joinLookupError ? `<div style="font-size:11px;color:#fb7185;margin-top:6px;">${esc(joinLookupError)}</div>` : ""}
        </div>

        <div class="tka-subcard" style="display:grid;grid-template-columns:repeat(3,1fr);text-align:center;padding:14px 8px;margin-bottom:18px;">
          <div>
            <div style="font-size:10px;font-weight:800;letter-spacing:0.12em;color:var(--tka-muted);">STAKE</div>
            <div class="tka-tabular" style="font-size:15px;font-weight:900;color:var(--tka-gold-text);margin-top:4px;">${p ? p.stake + " pts" : "--"}</div>
          </div>
          <div style="border-left:1px solid var(--tka-border);border-right:1px solid var(--tka-border);">
            <div style="font-size:10px;font-weight:800;letter-spacing:0.12em;color:var(--tka-muted);">FOCUS TIME</div>
            <div class="tka-tabular" style="font-size:15px;font-weight:900;color:var(--tka-text);margin-top:4px;">${p ? fmtMinutesLabel(p.goalMinutes) : "--"}</div>
          </div>
          <div>
            <div style="font-size:10px;font-weight:800;letter-spacing:0.12em;color:var(--tka-muted);">DEADLINE</div>
            <div class="tka-tabular" style="font-size:15px;font-weight:900;color:var(--tka-text);margin-top:4px;">${p ? fmtChallengeDeadline(p) : "--"}</div>
          </div>
        </div>

        ${isMini ? renderTaskSelectorUI(joinTaskForm, "join") : ""}

        <div style="text-align:center;margin-bottom:18px;">
          <div style="font-size:12px;font-weight:900;letter-spacing:0.16em;margin-bottom:12px;">
            <span style="color:var(--tka-emerald-text);">YOU</span>
            <span style="color:var(--tka-muted);margin:0 8px;">VS</span>
            <span style="color:#ff6b6b;">RIVAL</span>
          </div>
          <div style="display:flex;align-items:center;justify-content:center;gap:22px;">
            <div style="display:flex;flex-direction:column;align-items:center;gap:6px;max-width:110px;">
              ${avatarHTML(myName, "", "lg")}
              <span style="font-size:11px;font-weight:800;color:var(--tka-text-soft);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%;">${esc(myName)}</span>
            </div>
            <span style="font-size:18px;font-weight:900;font-style:italic;color:var(--tka-muted);">VS</span>
            <div style="display:flex;flex-direction:column;align-items:center;gap:6px;max-width:110px;">
              ${avatarHTML(p ? rivalName : "?", "rival", "lg")}
              <span style="font-size:11px;font-weight:800;color:var(--tka-text-soft);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%;">${esc(rivalName)}</span>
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

        <div style="margin-top:11px;text-align:center;font-size:11px;color:var(--tka-muted);">
          ${p ? `Prize pool: <strong style="color:var(--tka-gold-text);">${p.stake * 2} PTS</strong> · ` : ""}Your Taskora points: <strong style="color:var(--tka-text-soft);">${points().toLocaleString()} pts</strong>
        </div>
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
        <div class="tka-card" style="max-width:460px;width:100%;margin:0 auto;text-align:center;">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:14px;">
            <div style="display:flex;align-items:center;gap:6px;">
              <button type="button" class="tka-back-btn" onclick="taskoraExitChallengeToMain()">
                <i class="fa-solid fa-house"></i> TASKORA
              </button>
              <span style="color:var(--tka-border);">|</span>
              <button type="button" class="tka-back-btn" onclick="taskoraBackToChallengeList()">
                <i class="fa-solid fa-chevron-left"></i> LOBBY
              </button>
            </div>
            <span style="font-size:10px;font-weight:900;letter-spacing:0.14em;color:${isMini ? "var(--tka-accent-text)" : "var(--tka-emerald-text)"};background:${
              isMini ? "rgba(167,139,250,0.16)" : "var(--tka-emerald-soft)"
            };padding:4px 10px;border-radius:999px;">${isMini ? "MODE 2 · MINI-TASKS" : "MODE 1 · POMODORO"}</span>
          </div>

          <div style="display:flex;align-items:center;justify-content:center;gap:12px;margin-bottom:16px;">
            ${avatarHTML(me?.name || getMyDisplayName(), "", "")}
            <div style="text-align:left;">
              <div style="font-size:15px;font-weight:900;color:var(--tka-text);">${esc(me?.name || getMyDisplayName())}</div>
              <div style="font-size:12px;color:var(--tka-muted);">Waiting for opponent…</div>
            </div>
          </div>

          <div style="font-size:10px;font-weight:800;letter-spacing:0.2em;color:var(--tka-muted);margin-bottom:8px;">INVITE CODE</div>
          <div style="display:flex;align-items:center;justify-content:center;gap:10px;flex-wrap:wrap;">
            <div style="padding:11px 18px;border-radius:12px;background:var(--tka-input-bg);border:1px solid var(--tka-border);font-family:ui-monospace,monospace;font-size:20px;font-weight:900;letter-spacing:0.22em;color:var(--tka-text);">
              ${esc(code)}
            </div>
            <button type="button" class="tka-btn tka-btn-gold" onclick="copyChallengeCode()">
              COPY INVITE
            </button>
          </div>

          <div class="tka-radar-wrap">
            <div class="tka-radar-dish">
              <div class="tka-radar-ring" style="inset:18px;"></div>
              <div class="tka-radar-ring" style="inset:42px;"></div>
              <div class="tka-radar-ring" style="inset:64px;"></div>
              <div style="position:absolute;inset-inline:0;top:50%;height:1px;background:rgba(34,245,158,0.16);"></div>
              <div style="position:absolute;inset-block:0;left:50%;width:1px;background:rgba(34,245,158,0.16);"></div>
              <div class="tka-radar-sweep"></div>
              <span class="tka-radar-blip" style="top:36px;left:42px;background:#facc15;box-shadow:0 0 12px #facc15;"></span>
              <span class="tka-radar-blip" style="bottom:34px;left:56px;background:#22f59e;box-shadow:0 0 10px #22f59e;animation-delay:0.65s;"></span>
              <span class="tka-radar-blip" style="top:70px;right:36px;background:#fde047;box-shadow:0 0 10px #fde047;animation-delay:1.25s;"></span>
              <div style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;">
                <span style="width:10px;height:10px;border-radius:50%;background:#22f59e;box-shadow:0 0 14px #22f59e;"></span>
              </div>
            </div>
          </div>

          <div style="font-size:15px;font-weight:900;letter-spacing:0.14em;color:var(--tka-text);">SEARCHING FOR A RIVAL</div>
          <p style="font-size:12px;color:var(--tka-muted);margin:6px 0 18px;">
            ${esc(ch.title || "Focus Battle")} · ${fmtMinutesLabel(ch.goalMinutes || 30)} · <strong style="color:var(--tka-gold-text);">${stakeValue * 2} PTS prize</strong>
          </p>

          ${
            ch.createdBy === uid
              ? `<button type="button" class="tka-btn tka-btn-outline-coral" style="width:100%;" onclick="taskoraLeaveChallenge('${escJsAttr(code)}')">
                  CANCEL CHALLENGE
                </button>`
              : `<button type="button" class="tka-btn tka-btn-emerald" style="width:100%;" onclick="taskoraOpenJoinCode('${escJsAttr(code)}')">
                  JOIN BATTLE (${stakeValue} PTS)
                </button>`
          }
        </div>
      `;
    }

    if (ch.status === "ready") {
      return `
        <div class="tka-card" style="max-width:460px;width:100%;margin:0 auto;text-align:center;">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:14px;">
            <div style="display:flex;align-items:center;gap:6px;">
              <button type="button" class="tka-back-btn" onclick="taskoraExitChallengeToMain()">
                <i class="fa-solid fa-house"></i> TASKORA
              </button>
              <span style="color:var(--tka-border);">|</span>
              <button type="button" class="tka-back-btn" onclick="taskoraBackToChallengeList()">
                <i class="fa-solid fa-chevron-left"></i> LOBBY
              </button>
            </div>
            <span style="font-size:10px;font-weight:900;letter-spacing:0.16em;color:var(--tka-emerald-text);background:var(--tka-emerald-soft);border:1px solid rgba(34,245,158,0.3);padding:4px 10px;border-radius:999px;">FIGHTERS READY</span>
          </div>

          <div style="font-size:20px;font-weight:900;color:var(--tka-text);">${esc(ch.title || "Focus Battle")}</div>
          <div style="font-size:11px;color:var(--tka-muted);margin-top:4px;">Match ${esc(code)} · Focus ${fmt(goalMs)} · Prize ${stakeValue * 2} PTS</div>

          <div style="display:flex;align-items:center;justify-content:center;gap:22px;margin:22px 0;">
            <div style="display:flex;flex-direction:column;align-items:center;gap:6px;">
              ${avatarHTML(me?.name || "You", "", "lg")}
              <span style="font-size:12px;font-weight:800;color:var(--tka-emerald-text);">${esc(me?.name || "You")}</span>
            </div>
            <span style="font-size:18px;font-weight:900;font-style:italic;color:var(--tka-muted);">VS</span>
            <div style="display:flex;flex-direction:column;align-items:center;gap:6px;">
              ${avatarHTML(opp?.name || "Rival", "rival", "lg")}
              <span style="font-size:12px;font-weight:800;color:#fb7185;">${esc(opp?.name || "Rival")}</span>
            </div>
          </div>

          <div class="tka-subcard" style="padding:16px;margin-bottom:14px;">
            <div style="font-size:13px;font-weight:900;color:var(--tka-gold-text);">LOCKING SELECTIONS &amp; STAKES</div>
            <p style="font-size:11px;color:var(--tka-muted);margin:6px 0 0;line-height:1.45;">
              ${
                members.length === 2 && members.every((m) => m.stakePaid)
                  ? "Stakes locked. Launching your Pomodoro Focus Battle Arena…"
                  : "Confirming both players’ stakes in Firebase…"
              }
            </p>
          </div>

          ${
            me
              ? `<button type="button" class="tka-btn tka-btn-outline-coral" style="width:100%;" onclick="taskoraLeaveChallenge('${escJsAttr(code)}')">
                  LEAVE CHALLENGE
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
      <div class="tka-card" style="max-width:460px;width:100%;margin:0 auto;text-align:center;">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px;">
          <div style="display:flex;align-items:center;gap:6px;">
            <button type="button" class="tka-back-btn" onclick="taskoraExitChallengeToMain()">
              <i class="fa-solid fa-house"></i> TASKORA
            </button>
            <span style="color:var(--tka-border);">|</span>
            <button type="button" class="tka-back-btn" onclick="taskoraBackToChallengeList()">
              <i class="fa-solid fa-chevron-left"></i> LOBBY
            </button>
          </div>
          <span style="font-size:10px;font-family:ui-monospace,monospace;color:var(--tka-muted);">${esc(code)}</span>
        </div>

        <div class="tka-eyebrow">${esc(ch.title || "FOCUS BATTLE")}</div>
        <div style="font-size:28px;font-weight:900;margin-top:6px;color:${
          isWin ? "var(--tka-emerald-text)" : isDraw ? "#0284c7" : isCancelled || isFailed ? "var(--tka-gold-text)" : "#ff6b6b"
        };">
          ${isWin ? "VICTORY!" : isDraw ? "DRAW!" : isCancelled ? "CANCELLED" : isFailed ? "TIME EXPIRED" : "DEFEAT"}
        </div>

        <div style="margin:14px 0;">
          ${isWin ? trophySVG(86) : isDraw ? scaleDrawSVG(86) : isCancelled || isFailed ? hourglassSVG(80) : crossedSwordsSVG(86)}
        </div>

        ${
          !isCancelled && !isFailed
            ? `<div class="tka-tabular" style="font-size:28px;font-weight:900;color:${
                isWin ? "var(--tka-emerald-text)" : isDraw ? "#0284c7" : "#ff6b6b"
              };">
                ${isWin ? "+" + amount + " PTS" : isDraw ? "STAKE REFUNDED" : "−" + stakeValue + " PTS"}
              </div>`
            : ""
        }

        ${buildResultComparisonHTML(ch)}

        <div style="display:flex;flex-direction:column;gap:10px;margin-top:14px;">
          ${
            isWin && !claimed
              ? `<button type="button" class="tka-btn tka-btn-emerald" style="width:100%;" onclick="taskoraClaimPrize()">
                  CLAIM ${amount} POINTS
                </button>`
              : ""
          }
          <button type="button" class="tka-btn tka-btn-ghost" style="width:100%;" onclick="taskoraDeleteEnded('${escJsAttr(code)}')">
            REMOVE FROM LOBBY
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
    const goalLabel = fmtMinutesLabel(ch.goalMinutes || 30);

    return `
      <div class="tka-subcard" style="padding:12px;margin-top:10px;text-align:left;">
        <div style="display:flex;justify-content:space-between;font-size:10px;font-weight:900;letter-spacing:0.12em;color:var(--tka-muted);margin-bottom:8px;">
          <span>${isMini ? "MODE 2 · MINI-TASKS SCORE" : "MODE 1 · FOCUS TIME"}</span>
          <span>TARGET: ${esc(goalLabel)}</span>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
          <div style="padding:10px;border-radius:11px;background:var(--tka-input-bg);border:1px solid rgba(34,245,158,0.28);">
            <div style="font-size:12px;font-weight:900;color:var(--tka-emerald-text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(meRes.name || "You")}</div>
            <div style="font-size:11px;color:var(--tka-text-soft);margin-top:5px;">Focus: <strong>${fmtFocusedMinutes(meRes.validFocusMs)}</strong></div>
            ${
              isMini
                ? `
              <div style="font-size:11px;color:var(--tka-text-soft);margin-top:3px;">Selected: <strong>${Number(meRes.selectedMiniTasksCount || 0)}</strong></div>
              <div style="font-size:11px;color:var(--tka-text-soft);margin-top:3px;">Completed: <strong style="color:var(--tka-emerald-text);">${Number(meRes.completedMiniTasksCount || 0)}</strong></div>
              <div style="font-size:13px;font-weight:900;color:var(--tka-gold-text);margin-top:5px;">${Number(meRes.miniTaskScore || 0)} PTS</div>
            `
                : `
              <div style="font-size:13px;font-weight:900;color:var(--tka-emerald-text);margin-top:5px;">${fmt(meRes.validFocusMs)}</div>
            `
            }
          </div>

          <div style="padding:10px;border-radius:11px;background:var(--tka-input-bg);border:1px solid rgba(255,107,107,0.28);">
            <div style="font-size:12px;font-weight:900;color:#fb7185;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(oppRes.name || "Rival")}</div>
            <div style="font-size:11px;color:var(--tka-text-soft);margin-top:5px;">Focus: <strong>${fmtFocusedMinutes(oppRes.validFocusMs)}</strong></div>
            ${
              isMini
                ? `
              <div style="font-size:11px;color:var(--tka-text-soft);margin-top:3px;">Selected: <strong>${Number(oppRes.selectedMiniTasksCount || 0)}</strong></div>
              <div style="font-size:11px;color:var(--tka-text-soft);margin-top:3px;">Completed: <strong style="color:var(--tka-emerald-text);">${Number(oppRes.completedMiniTasksCount || 0)}</strong></div>
              <div style="font-size:13px;font-weight:900;color:var(--tka-gold-text);margin-top:5px;">${Number(oppRes.miniTaskScore || 0)} PTS</div>
            `
                : `
              <div style="font-size:13px;font-weight:900;color:#fb7185;margin-top:5px;">${fmt(oppRes.validFocusMs)}</div>
            `
            }
          </div>
        </div>
      </div>
    `;
  }

  /* ==========================================================================
     MASTER RENDER PIPELINE (FULL-SCREEN ARENA + ANTI-FLICKER GUARD)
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

  function render(force = false) {
    ensureArenaOverlays();
    syncTaskoraThemeTokens();

    document.querySelectorAll(".ch-hero").forEach((el) => el.classList.add("tka-legacy-hidden"));
    const legacyEntry = $("challengeEntryPanel");
    if (legacyEntry) legacyEntry.classList.add("tka-legacy-hidden");

    const fullArena = $("tkaFullArena");
    const fullArenaBody = $("tkaFullArenaBody");
    const topWallet = $("tkaTopbarPoints");
    if (topWallet) {
      topWallet.textContent = points().toLocaleString() + " PTS";
    }

    // Keep host #challengeLiveContent updated too in case host checks it
    const box = $("challengeLiveContent");
    if (box) box.classList.remove("hidden");

    if (!isChallengeOpen) {
      fullArena?.classList.remove("active");
      $("tkaMatchOverlay")?.classList.remove("active");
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
      const html = `<div class="tka-root" style="flex:1;display:flex;align-items:center;justify-content:center;">${renderLoadingView()}</div>`;
      if (fullArenaBody) fullArenaBody.innerHTML = html;
      if (box) box.innerHTML = "";
      $("tkaMatchOverlay")?.classList.remove("active");
      syncBodyScrollLock();
      return;
    }

    if (uid && !playerProfile?.name) {
      const html = `<div class="tka-root" style="flex:1;display:flex;align-items:center;justify-content:center;">${renderRegistrationView()}</div>`;
      if (fullArenaBody) fullArenaBody.innerHTML = html;
      if (box) box.innerHTML = "";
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

    const matchOverlay = $("tkaMatchOverlay");
    const matchInner = $("tkaMatchOverlayInner");
    const activeCh = activeCode ? allChallenges[activeCode] : null;
    const shouldDirectTimer = !!(
      uid &&
      playerProfile?.name &&
      activeCh &&
      activeCh.status === "active" &&
      activeCh.members?.[uid]
    );
    const isMatchFullscreen = !!(uid && playerProfile?.name && activeCh && !shouldDirectTimer);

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

    let viewHtml = "";
    if (currentView === "create") viewHtml = renderCreateView();
    else if (currentView === "find") viewHtml = renderFindView();
    else if (currentView === "join") viewHtml = renderJoinView();
    else viewHtml = renderLobbyView(mine, history);

    const renderedShell = `
      <div class="tka-root">
        <div class="tka-status-bar ${statusBannerMsg && !isMatchFullscreen ? "" : "tka-hidden"}">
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
              <div style="font-size:13px;font-weight:800;color:var(--tka-text);">${esc(ch.title || "Focus Battle")}</div>
              <div style="font-size:11px;color:var(--tka-muted);">Hosted by ${esc(ch.creatorName || "Taskora Player")}</div>
            </div>
            <span style="font-size:10px;font-weight:900;color:var(--tka-emerald-text);">OPEN</span>
          </div>
          <button type="button" class="tka-btn tka-btn-emerald" style="width:100%;margin-top:10px;min-height:36px;" onclick="taskoraOpenJoinCode('${escJsAttr(code)}')">
            JOIN BATTLE
          </button>
        </div>`
          )
          .join("")
      : '<div style="text-align:center;font-size:12px;color:var(--tka-muted);padding:12px;">No open challenges right now.</div>';
  }

  /* ==========================================================================
     NAVIGATION: BACK TO MAIN TASKORA & IN-ARENA VIEW SWITCHING
     ========================================================================== */

  window.taskoraExitChallengeToMain = () => {
    isChallengeOpen = false;
    openCustomDropdown = null;
    $("tkaFullArena")?.classList.remove("active");
    $("tkaMatchOverlay")?.classList.remove("active");
    $("battleTimerScreen")?.classList.remove("active");
    $("battleResultModal")?.classList.remove("active");
    $("tkaConfirmCancelModal")?.classList.remove("active");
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
      joinLookupError = clean ? "Invite code must be 6 characters." : "";
      render(true);
    }
  };

  window.taskoraLookupJoinCode = async (rawCode) => {
    const code = String(rawCode || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
    joinInputCode = code;
    joinLookupError = "";
    if (code.length !== 6) {
      joinPreview = null;
      joinLookupError = "Enter a valid 6-character invite code.";
      render(true);
      return;
    }

    if (publicChallenges[code]) {
      const pub = publicChallenges[code];
      joinPreview = {
        code,
        mode: getBattleMode(pub),
        title: pub.title || "Focus Battle",
        rivalName: pub.creatorName || "Taskora Player",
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
        joinLookupError = "Challenge not found. Double-check the 6-character code.";
      } else {
        const ch = snap.val();
        const hostMember = ch.members?.[ch.createdBy] || Object.values(ch.members || {})[0];
        joinPreview = {
          code,
          mode: getBattleMode(ch),
          title: ch.title || "Focus Battle",
          rivalName: hostMember?.name || "Taskora Player",
          stake: Number(ch.stake || 0),
          goalMinutes: Number(ch.goalMinutes || 30),
          deadlineHours: Number(ch.deadlineHours || 12),
          deadlineMinutes: Number(ch.deadlineMinutes || 0) || undefined,
        };
        if (joinPreview.mode === "minitasks") syncTaskSelectionForm(joinTaskForm);
      }
    } catch (e) {
      joinPreview = null;
      joinLookupError = "Could not inspect challenge: " + permHint(e);
    } finally {
      joinLookupPending = false;
      render(true);
    }
  };

  /* ==========================================================================
     POMODORO ENGINE (25m FOCUS / 5m SHORT BREAK / 15m LONG BREAK AFTER 4 SESSIONS)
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
      showError("The battle is not active yet.");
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
    const patch = {
      elapsedMs: valid,
      runningSince: running ? nowMs() : null,
      stage: valid >= goalMs ? "completed" : valid > 0 || running ? "in_progress" : "waiting",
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
    try {
      await runTransaction(ref(db, "challenges/" + code + "/members/" + uid), (cur) => {
        if (!cur || cur.finishedAt) return;
        cur.elapsedMs = total;
        cur.runningSince = null;
        cur.finishedAt = nowMs();
        cur.stage = "completed";
        return cur;
      });
      await checkBattleCompletionOrDeadline(code, allChallenges[code]);
      notifyToast("Focus target completed! Checking opponent status…", "success");
      updateBattleTimerUI();
    } catch (e) {
      showError("Could not finish focus session: " + e.message);
    }
  };

  window.taskoraToggleBattleTimer = async () => {
    const code = activeCode;
    const ch = allChallenges[code];
    const me = ch?.members?.[uid];
    if (!ch || ch.status !== "active" || !me) return;

    const goalMs = Number(ch.goalMinutes || 30) * 60000;
    if (me.finishedAt || getValidElapsedMs(me, goalMs) >= goalMs) {
      notifyToast("You have already completed your focus timer! Waiting for opponent.", "info");
      return;
    }

    const task = ensureBattlePomodoro(ch, me);
    if (task && typeof window.taskoraBattlePomodoroLocalToggle === "function") {
      const appState = state();
      const ft = appState?.focusTimer;
      if (ft && ft.taskId !== task.id) {
        notifyToast("Another Pomodoro is already running. Stop it before battling.", "penalty");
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
      showError("Timer sync failed: " + permHint(e));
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
      ft.phase === "work" ? workMins : ft.phase === "long" ? task.focus.longMin || 15 : task.focus.shortMin || 5;
    ft.pausedLeft = ft.phaseMin * 60000;
    ft.endsAt = null;
    if (typeof window.holdAwake === "function") window.holdAwake(false);
    save();
    await window.taskoraBattlePomodoroSync?.();
    updateBattleTimerUI();
    notifyToast("Current Pomodoro section restarted.", "info");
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
      notifyToast(
        long
          ? "4 sessions milestone! 15-minute long break is ready."
          : "5-minute short break is ready. Press Start break when ready.",
        "info"
      );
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

  window.taskoraToggleBattleChecklistItem = async (miniTaskId) => {
    const code = activeCode;
    const ch = allChallenges[code];
    const me = ch?.members?.[uid];
    if (!ch || ch.status !== "active" || !me || getBattleMode(ch) !== "minitasks") return;

    const goalMs = Number(ch.goalMinutes || 30) * 60000;
    if (me.finishedAt || getValidElapsedMs(me, goalMs) >= goalMs) {
      notifyToast("Your battle session is already completed and locked.", "info");
      return;
    }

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
          cur.miniTaskScore = completedCount * 10;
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
        await update(ref(db, "challenges/" + code + "/members/" + uid), {
          completedMiniTasksCount: Number(updatedPriv.completedCount || 0),
          updatedAt: nowMs(),
        }).catch(() => {});
        updateBattleTimerUI();
      }
    } catch (e) {
      showError("Could not update mini-task: " + permHint(e));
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
    const battlePts = completedCount * 10;
    const isMyTimerDone = !!(me?.finishedAt || getValidElapsedMs(me, goalMs) >= goalMs);

    box.innerHTML = `
      <div class="tka-subcard" style="padding:12px;">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;">
          <div style="min-width:0;">
            <div style="font-size:10px;font-weight:900;letter-spacing:0.12em;color:var(--tka-accent-text);">YOUR TASKORA MINI-TASKS</div>
            <div style="font-size:11px;color:var(--tka-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
              ${esc(priv.projectName || "Project")} · ${esc(priv.mainTaskTitle || "Main Task")}
            </div>
          </div>
          <div style="text-align:right;flex-shrink:0;">
            <div class="tka-tabular" style="font-size:14px;font-weight:900;color:var(--tka-gold-text);">${battlePts} PTS</div>
            <div style="font-size:10px;color:var(--tka-muted);">${completedCount}/${items.length} done</div>
          </div>
        </div>

        <div style="display:flex;flex-direction:column;gap:6px;max-height:155px;overflow-y:auto;">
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
                        style="width:100%;display:flex;align-items:center;gap:10px;padding:9px 11px;border-radius:10px;background:${
                          done ? "var(--tka-emerald-soft)" : "var(--tka-input-bg)"
                        };border:1px solid ${
                          done ? "rgba(34,245,158,0.45)" : "var(--tka-border)"
                        };color:var(--tka-text);text-align:left;cursor:${isMyTimerDone ? "default" : "pointer"};"
                      >
                        <i class="fa-solid ${done ? "fa-square-check" : "fa-square"}" style="color:${
                          done ? "var(--tka-emerald-text)" : "var(--tka-muted)"
                        };font-size:15px;"></i>
                        <span style="flex:1;min-width:0;font-size:12px;font-weight:600;text-decoration:${
                          done ? "line-through" : "none"
                        };color:${done ? "var(--tka-muted)" : "var(--tka-text)"};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(
                          mt.title
                        )}</span>
                        <span style="font-size:10px;font-weight:900;color:${done ? "var(--tka-emerald-text)" : "var(--tka-gold-text)"};">${
                          done ? "+10" : "+10 PTS"
                        }</span>
                      </button>
                    `;
                  })
                  .join("")
              : `<div style="font-size:11px;color:var(--tka-muted);text-align:center;padding:8px;">No mini-tasks selected for this sprint.</div>`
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
    const deadlineLeftMs = Math.max(0, Number(ch.endsAt || 0) - nowMs());
    const isMyDone = !!(me?.finishedAt || mineMs >= goalMs);
    const isMini = getBattleMode(ch) === "minitasks";

    const put = (id, v) => {
      if ($(id)) $(id).textContent = v;
    };

    put("battleTimerTitle", ch.title || "Focus Battle");
    put("battleMyName", me?.name || "You");
    put("battleMyAvatar", (me?.name || "YOU").slice(0, 2).toUpperCase());
    put("battleMyProgressLabel", `${fmt(mineMs)} / ${fmt(goalMs)}`);
    put("battleOppName", opp?.name || "Opponent");
    put("battleOppAvatar", opp ? (opp.name || "R").slice(0, 2).toUpperCase() : "?");
    put("battleTimerStake", Number(ch.stake || 0) * 2);
    put("battleTimerDeadline", fmt(deadlineLeftMs));

    const oppPill = $("battleOppStatusPill");
    if (oppPill) {
      const oppDone = !!(opp?.finishedAt || getValidElapsedMs(opp, goalMs) >= goalMs);
      const oppStarted = !!(opp?.runningSince || Number(opp?.elapsedMs || 0) > 0 || opp?.stage === "in_progress");
      const oppState = oppDone ? "completed" : oppStarted ? "in_progress" : "waiting";
      oppPill.className = "tka-opp-pill " + oppState;
      oppPill.textContent = oppDone ? "COMPLETED" : oppStarted ? "IN PROGRESS" : "WAITING";
    }

    const myPct = Math.min(100, Math.round((mineMs / Math.max(1, goalMs)) * 100));
    if ($("battleMyProgress")) $("battleMyProgress").style.width = myPct + "%";
    put("battleMyProgressText", myPct + "%");

    const modeBadge = $("battleModeHeaderBadge");
    if (modeBadge) {
      if (isMini) {
        modeBadge.textContent = "MODE 2 · POMODORO + MINI-TASKS";
        modeBadge.style.background = "rgba(167,139,250,0.18)";
        modeBadge.style.color = "var(--tka-accent-text)";
      } else {
        modeBadge.textContent = "MODE 1 · POMODORO FOCUS";
        modeBadge.style.background = "var(--tka-emerald-soft)";
        modeBadge.style.color = "var(--tka-emerald-text)";
      }
    }

    const snap = window.taskoraGetBattlePomodoroSnapshot?.() || {};
    const task = snap.task;
    const ft = snap.timer;
    const effWorkMin = getEffectiveWorkMinutes(ch, task);
    const shortMin = Number(task?.focus?.shortMin) || 5;
    const longMin = Number(task?.focus?.longMin) || 15;
    const everySessions = Number(task?.focus?.every) || 4;
    const completedSessions = Number(task?.focus?.sessions) || 0;
    const currentSessionInCycle = (completedSessions % everySessions) + 1;
    const phase = ft?.phase || "work";
    const running = !!ft?.endsAt;

    put("battleEngineLabel", `${effWorkMin}/${shortMin}/${longMin}m`);

    const rawPhaseMin =
      phase === "work"
        ? Math.min(effWorkMin, Number(ft?.phaseMin) || effWorkMin)
        : Number(ft?.phaseMin) || (phase === "long" ? longMin : shortMin);
    const phaseDuration = Math.max(1, rawPhaseMin * 60000);
    const phaseLeft = Number.isFinite(Number(snap.phaseLeft))
      ? Math.max(0, Math.min(phase === "work" ? phaseDuration : Number(snap.phaseLeft), Number(snap.phaseLeft)))
      : phaseDuration;

    const ringProgress = $("battleTimerRingProgress");
    if (ringProgress) {
      const circumference = 2 * Math.PI * 45;
      const remaining = Math.max(0, Math.min(1, phaseLeft / phaseDuration));
      ringProgress.style.strokeDasharray = String(circumference);
      ringProgress.style.strokeDashoffset = String(circumference * (1 - remaining));
      ringProgress.setAttribute("stroke", phase === "work" ? "url(#tkaRingWork)" : "url(#tkaRingBreak)");
    }

    put("battleTimerClock", isMyDone ? "00:00" : fmt(phaseLeft));
    put(
      "battleTimerGoal",
      isMini
        ? `Target ${fmt(goalMs)} · Complete Taskora mini-tasks (+10 pts each) during focus`
        : (phase === "work" ? "LIVE ARENA · TARGET " : "BREAK · TARGET ") + fmt(goalMs)
    );
    put(
      "battlePomodoroPhase",
      isMyDone
        ? "GOAL COMPLETED"
        : phase === "work"
        ? "POMODORO FOCUS"
        : phase === "short"
        ? `SHORT BREAK (${shortMin}M)`
        : `LONG BREAK (${longMin}M)`
    );
    put(
      "battlePomodoroSession",
      isMyDone
        ? "Waiting for opponent to finish"
        : `Session ${currentSessionInCycle}/${everySessions} · ${effWorkMin}m work`
    );
    put(
      "battlePomodoroHint",
      phase === "work"
        ? `${effWorkMin}m focus · ${shortMin}m break · ${longMin}m break after ${everySessions} sessions. Break time does not count.`
        : "Break active — your battle focus clock is paused until you resume work."
    );

    const btn = $("battleTimerToggle");
    if (btn) {
      if (isMyDone) {
        btn.className = "tka-btn tka-btn-ghost";
        btn.disabled = true;
        btn.innerHTML = `<i class="fa-solid fa-check"></i><small style="font-size:11px;">COMPLETED</small>`;
      } else {
        btn.className = "tka-btn " + (running ? "tka-btn-ghost" : "tka-btn-emerald");
        btn.style.borderColor = running ? "rgba(34,245,158,0.5)" : "";
        btn.style.color = running ? "var(--tka-emerald-text)" : "";
        btn.innerHTML = `<i class="fa-solid ${running ? "fa-pause" : "fa-play"}"></i><small style="font-size:11px;">${
          running
            ? "PAUSE"
            : phase === "short" || phase === "long"
            ? "START BREAK"
            : "START FOCUS"
        }</small>`;
        btn.disabled = ch.status !== "active" || !task;
      }
    }

    const restart = $("battleRestartBtn");
    const skip = $("battleSkipBtn");
    if (restart) restart.disabled = ch.status !== "active" || !ft || isMyDone;
    if (skip) {
      skip.disabled = ch.status !== "active" || !ft || isMyDone;
      const work = phase === "work";
      skip.innerHTML = `<i class="fa-solid fa-forward-step"></i><small style="font-size:11px;">${
        work ? "BREAK" : "SKIP"
      }</small>`;
    }

    renderBattlePrivateChecklist(ch, me, goalMs);
  }

  /* ==========================================================================
     RESULT MODAL, PRIZE CLAIM & CONFIRMATIONS
     ========================================================================== */

  window.taskoraShowResult = () => {
    const ch = allChallenges[activeCode];
    if (!ch || !["completed", "draw", "failed"].includes(ch.status)) return;
    ensureArenaOverlays();
    const battleId = "__taskora_battle__" + activeCode;
    window.taskoraStopBattlePomodoroForResult?.(battleId);
    $("battleTimerScreen")?.classList.remove("active");

    const me = ch.members?.[uid];
    const isWin = ch.status === "completed" && ch.winnerUid === uid;
    const isDraw = ch.status === "draw";
    const isFailed = ch.status === "failed";
    const claimed = !!me?.payoutApplied;
    const amount = Number(ch.stake || 0) * 2;
    const put = (id, v) => {
      if ($(id)) $(id).textContent = v;
    };

    put("battleResultEyebrow", isFailed ? "BATTLE OVER" : "FINAL BATTLE RESULTS");
    put("battleResultTitle", isFailed ? "TIME EXPIRED" : isDraw ? "DRAW!" : isWin ? "VICTORY!" : "DEFEAT");
    if ($("battleResultTitle")) {
      $("battleResultTitle").style.color = isFailed
        ? "var(--tka-gold-text)"
        : isDraw
        ? "#0284c7"
        : isWin
        ? "var(--tka-emerald-text)"
        : "#ff6b6b";
    }

    put(
      "battleResultText",
      isFailed
        ? "The deadline passed before either fighter finished."
        : isDraw
        ? "Both fighters tied! Both stakes are refunded."
        : isWin
        ? ch.resultReason === "forfeit"
          ? "Your opponent left the battle. You win by forfeit!"
          : getBattleMode(ch) === "minitasks"
          ? "You completed more mini-tasks to claim victory!"
          : "You completed the most valid focus time!"
        : ch.resultReason === "forfeit"
        ? "You left the battle. Your opponent wins by forfeit."
        : (ch.winnerName || "Your rival") + " won the Focus Battle."
    );

    put(
      "battlePrizeAmount",
      isFailed
        ? "0 PTS"
        : isDraw
        ? "STAKE REFUNDED"
        : isWin
        ? "+" + amount + " PTS"
        : "−" + Number(ch.stake || 0) + " PTS"
    );
    if ($("battlePrizeAmount")) {
      $("battlePrizeAmount").style.color = isFailed
        ? "var(--tka-gold-text)"
        : isDraw
        ? "#0284c7"
        : isWin
        ? "var(--tka-emerald-text)"
        : "#ff6b6b";
    }

    if ($("battleResultComparison")) {
      $("battleResultComparison").innerHTML = buildResultComparisonHTML(ch);
    }

    put(
      "battlePrizeStatus",
      isFailed
        ? "No points awarded."
        : isDraw
        ? "Your stake has been returned to your Taskora wallet."
        : isWin
        ? claimed
          ? "Reward already added to your Taskora balance."
          : "Tap below to claim your prize pool."
        : "Your stake was deducted when the battle started."
    );

    if ($("battleResultIcon")) {
      $("battleResultIcon").innerHTML = isFailed
        ? hourglassSVG(80)
        : isDraw
        ? scaleDrawSVG(86)
        : isWin
        ? trophySVG(86)
        : crossedSwordsSVG(86);
    }

    if ($("battleClaimButton")) {
      $("battleClaimButton").classList.toggle("tka-hidden", !isWin || claimed);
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
      btn.textContent = "CLAIMING…";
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
        notifyToast("Victory! " + reward + " points added to Taskora.", "success");
      } else if (!me.payoutApplied) {
        throw Error("Reward could not be confirmed. Try again.");
      }
      $("battleResultModal")?.classList.remove("active");
      syncBodyScrollLock();
      render(true);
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
      const modal = $("tkaConfirmCancelModal");
      const yes = $("tkaConfirmYes");
      const no = $("tkaConfirmNo");
      if (!modal || !yes || !no) return resolve(true);
      if ($("tkaConfirmTitle")) $("tkaConfirmTitle").textContent = title || "Cancel Challenge?";
      if ($("tkaConfirmDesc")) {
        $("tkaConfirmDesc").textContent =
          desc || "If the battle is active, leaving counts as a forfeit and your rival wins the prize pool.";
      }
      yes.textContent = confirmLabel || "CONFIRM";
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
     CHALLENGE ACTIONS (Create, Join, Leave, Archive, Share)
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
    if (!ch || !["completed", "draw", "failed", "cancelled"].includes(ch.status)) {
      notifyToast("Only ended challenges can be removed.", "info");
      return;
    }
    try {
      await update(ref(db, "challenges/" + code), { archived: true, archivedAt: nowMs() });
      activeCode = "";
      currentView = "lobby";
      render(true);
    } catch (e) {
      showError("Could not archive challenge: " + permHint(e));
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
        $("tkaMatchOverlay")?.classList.remove("active");
        syncBodyScrollLock();
        notifyToast("Challenge cancelled and removed.", "success");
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
      if (!tx.committed) {
        throw Error("Transaction was not committed.");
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
      render(true);
      if (ch.status === "active") window.taskoraShowResult?.();
    } catch (e) {
      showError("Could not cancel/leave challenge: " + permHint(e));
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
      throw Error("Enter valid duration, stake points, and deadline values.");
    }

    let privateSelection = null;
    if (mode === "minitasks") {
      privateSelection = buildPrivateSelectionPayload(createForm);
      if (!privateSelection.miniTasks || privateSelection.miniTasks.length === 0) {
        throw Error("Select at least 1 available mini-task from a due task for Mode 2.");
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
      throw Error("You do not have enough Taskora points.");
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
          elapsedMs: 0,
          runningSince: null,
          stakePaid: false,
          stage: "waiting",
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
        throw Error("Could not create challenge: " + permHint(e));
      }
    }

    if (mode === "minitasks" && privateSelection) {
      await set(ref(db, "challenges/" + code + "/privateSelections/" + uid), privateSelection);
      myPrivateSelections[code] = privateSelection;
    }

    allChallenges[code] = basePayload;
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
    setStatusMessage("Challenge published! Invite code: " + code);
    notifyToast("Battle live! Share code " + code, "success");
    render(true);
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
      isChallengeOpen = true;
      render(true);
      return code;
    }
    if (uid === ch.createdBy) throw Error("You cannot accept your own challenge.");
    if (ch.status !== "open") throw Error("This challenge was already accepted or has ended.");
    if (points() < Number(ch.stake)) {
      throw Error("Not enough Taskora points to accept (stake: " + ch.stake + ").");
    }

    const mode = getBattleMode(ch);
    let privateSelection = null;
    if (mode === "minitasks") {
      privateSelection = buildPrivateSelectionPayload(joinTaskForm);
      if (!privateSelection.miniTasks || privateSelection.miniTasks.length === 0) {
        throw Error("Select at least 1 available mini-task from a due task before joining Mode 2.");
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
          elapsedMs: 0,
          runningSince: null,
          stakePaid: false,
          stage: "waiting",
          selectedMiniTasksCount: privateSelection ? privateSelection.selectedCount : 0,
          completedMiniTasksCount: 0,
        };
        cur.status = "ready";
        cur.acceptedAt = nowMs();
        if (cur.members[cur.createdBy]) cur.members[cur.createdBy].stakePaid = false;
        return cur;
      });
    } catch (e) {
      throw Error("Could not join: " + permHint(e));
    }

    if (!result.committed) throw Error("This challenge has already been accepted.");

    if (mode === "minitasks" && privateSelection) {
      try {
        await set(ref(db, "challenges/" + code + "/privateSelections/" + uid), privateSelection);
        myPrivateSelections[code] = privateSelection;
      } catch (e) {
        throw Error("Joined battle, but could not save private mini-tasks: " + permHint(e));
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
    render(true);
    return code;
  };

  window.taskoraRefreshPublicChallenges = async () => {
    try {
      const snap = await get(ref(db, "publicChallenges"));
      publicChallenges = snap.val() || {};
      renderPublicChallenges();
      if (currentView === "find") render(true);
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
    await step("Write private diagnostics", () => set(ref(db, "users/" + uid + "/diagnostics/lastCheck"), nowMs()));
    await step(
      "List ALL challenges (should be denied by safe rules)",
      async () => {
        await get(ref(db, "challenges"));
        return { note: "allowed - restrict root /challenges read in rules" };
      },
      true
    );
    put(null, "Done", "Verification complete.");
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
      setStatusMessage("Joined challenge " + joined + "! Launching Focus Battle Arena…");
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

  /* ==========================================================================
     1-SECOND PROTECTED POMODORO & SETTLEMENT TICKER
     ========================================================================== */

  async function tick() {
    for (const [code, ch] of Object.entries(allChallenges)) {
      if (!ch || ch.status !== "active") continue;

      const m = ch.members?.[uid];
      const local = state();
      const battleTask = local?.battlePomodoroTask;
      const localTimer = local?.focusTimer;
      const isThisBattle = battleTask?.id === "__taskora_battle__" + code;
      const battleWorkRunning =
        isThisBattle && localTimer?.taskId === battleTask.id && localTimer.phase === "work" && !!localTimer.endsAt;

      if (isThisBattle && !battleWorkRunning && m?.runningSince) {
        const goalMs = Number(ch.goalMinutes || 30) * 60000;
        await update(ref(db, "challenges/" + code + "/members/" + uid), {
          elapsedMs: getValidElapsedMs(m, goalMs),
          runningSince: null,
          updatedAt: nowMs(),
        }).catch(() => {});
      } else if (m?.runningSince && !m?.finishedAt) {
        const goalMs = Number(ch.goalMinutes || 30) * 60000;
        const ms = getValidElapsedMs(m, goalMs);
        if (ms < goalMs) {
          update(ref(db, "challenges/" + code + "/members/" + uid), {
            elapsedMs: ms,
            runningSince: nowMs(),
            updatedAt: nowMs(),
          }).catch(() => {});
        }
      }

      await checkBattleCompletionOrDeadline(code, ch);
    }
    if ($("tkaTopbarPoints")) {
      $("tkaTopbarPoints").textContent = points().toLocaleString() + " PTS";
    }
    updateBattleTimerUI();
    window.taskoraRenderBattlePomodoroUI?.();
  }

  /* ==========================================================================
     HOST HOOKS & PLAYER REGISTRATION
     ========================================================================== */

  function openChallengeArena(targetView) {
    isChallengeOpen = true;
    if (targetView) {
      currentView = targetView;
      if (targetView !== "match") activeCode = "";
    }
    render(true);
  }

  const oldOpen = window.openChallenges;
  window.openChallenges = (...args) => {
    if (oldOpen) {
      try {
        oldOpen(...args);
      } catch (_) {}
    }
    openChallengeArena();
    setTimeout(() => {
      openChallengeArena();
    }, 120);
  };

  window.taskoraOpenChallengeArena = openChallengeArena;

  // Detect if host Taskora reveals #challengeLiveContent directly via tabs/views
  function watchHostChallengeContainerVisibility() {
    const checkVisibility = () => {
      const box = $("challengeLiveContent");
      if (!box) return;
      const visible = !!(box.offsetParent !== null || box.getClientRects().length > 0);
      if (visible && !isChallengeOpen) {
        isChallengeOpen = true;
        render(true);
      }
    };
    try {
      const visObs = new MutationObserver(checkVisibility);
      visObs.observe(document.body, {
        attributes: true,
        subtree: true,
        attributeFilter: ["class", "style", "hidden"],
      });
    } catch (_) {}
    setTimeout(checkVisibility, 300);
  }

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

  async function loadPlayerProfile() {
    ensureArenaOverlays();
    bootStatusText = "Loading fighter profile…";
    render();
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
        createdAt: playerProfile?.createdAt || nowMs(),
        updatedAt: nowMs(),
      };
      await set(ref(db, "users/" + uid + "/playerProfile"), profile);
      playerProfile = profile;
      if ($("challengePlayerName")) $("challengePlayerName").value = profile.name;
      if ($("chHeroPlayerName")) $("chHeroPlayerName").textContent = profile.name;
      if ($("chHeroPlayerId")) $("chHeroPlayerId").textContent = profile.playerId;
      if ($("chHeroPlayerAvatar")) $("chHeroPlayerAvatar").textContent = profile.name.slice(0, 1).toUpperCase();
      if (typeof window.chUpdateAvatar === "function") window.chUpdateAvatar();
      notifyToast("Fighter profile saved!", "success");
      render(true);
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
      const updated = { ...playerProfile, name, updatedAt: nowMs() };
      await set(ref(db, "users/" + uid + "/playerProfile"), updated);
      playerProfile = updated;
      if ($("challengePlayerName")) $("challengePlayerName").value = name;
      if ($("chHeroPlayerName")) $("chHeroPlayerName").textContent = name;
      if ($("chHeroPlayerAvatar")) $("chHeroPlayerAvatar").textContent = name.slice(0, 1).toUpperCase();
      window.taskoraCloseNameEdit();
      notifyToast("Fighter name updated to " + name, "success");
      render(true);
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

  async function bootForUser(userUid) {
    uid = userUid;
    isBootstrapping = true;
    bootStatusText = "Syncing arena & player profile…";
    render(true);
    try {
      await loadPlayerProfile();
    } catch (e) {
      console.warn("Player profile load failed:", e);
      showError("Could not load player profile: " + e.message);
    } finally {
      isBootstrapping = false;
    }
    watchAll();
    render(true);
    if (ticker) clearInterval(ticker);
    ticker = setInterval(tick, 1000);
  }

  ensureArenaOverlays();
  watchHostChallengeContainerVisibility();
  render(true);

  if (typeof auth.onAuthStateChanged === "function") {
    auth.onAuthStateChanged(async (u) => {
      if (u) {
        await bootForUser(u.uid);
      } else {
        bootStatusText = "Waiting for player sign-in…";
        render(true);
      }
    });
  } else {
    setTimeout(async () => {
      if (auth.currentUser?.uid) await bootForUser(auth.currentUser.uid);
    }, 1000);
  }
})();