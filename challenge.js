/**
 * Taskora Focus Arena — 1v1 Competitive Focus & Task Points Battle
 * Features:
 * 1. Points-based 1v1 scoring within the Goal Period:
 *    - +10 PTS per focused minute
 *    - +50 PTS per completed task
 *    - +25 PTS per completed mini-task
 *    - Highest total points when the Goal Period ends wins 200% of the stake (ties refund 100%).
 * 2. Popup validation/error modals (e.g., "Select at least one task") & live battle notifications
 *    (Battle Created, Battle Revealed/Matched, Battle Joined) synced with Taskora's Notification Bell.
 * 3. Persistent Arena Header visible across every single screen.
 * 4. High-z-index Fighter Profile & Gamer Avatar editor with one-tap "Use Taskora Profile" (name + picture)
 *    and 16 custom SVG Gamer Avatars.
 */

import { initializeApp, getApps, getApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import { getAuth, onAuthStateChanged, signInAnonymously } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import {
  getDatabase,
  ref,
  set,
  get,
  update,
  remove,
  onValue,
  off,
  serverTimestamp
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js';

(function initTaskoraFocusArena() {
  'use strict';

  // Avoid double initialization if script is loaded twice
  if (window.__TASKORA_ARENA_BOOTED__) return;
  window.__TASKORA_ARENA_BOOTED__ = true;

  // ============================================================================
  // 1. SCORING & GAME CONSTANTS
  // ============================================================================
  const PTS_PER_FOCUS_MINUTE = 10;
  const PTS_PER_TASK = 50;
  const PTS_PER_MINITASK = 25;

  const GAMER_AVATARS = [
    { id: 'ninja', label: 'Cyber Ninja', bg: 'linear-gradient(135deg,#0ea5e9,#1e3a8a)', icon: '<path d="M12 3c-4.5 0-8 3.2-8 7.5 0 2.1.8 4 2.2 5.3L5 21l7-2.5L19 21l-1.2-5.2c1.4-1.3 2.2-3.2 2.2-5.3C20 6.2 16.5 3 12 3zm-4.5 7.5h9v2h-9v-2z" fill="#fff"/><circle cx="9.5" cy="11.5" r="1" fill="#0ea5e9"/><circle cx="14.5" cy="11.5" r="1" fill="#0ea5e9"/>' },
    { id: 'wolf', label: 'Apex Wolf', bg: 'linear-gradient(135deg,#6366f1,#312e81)', icon: '<path d="M5 4l3 4h8l3-4 1 7-3 5-5 4-5-4-3-5 1-7z" fill="none" stroke="#fff" stroke-width="2" stroke-linejoin="round"/><circle cx="9.5" cy="11.5" r="1.2" fill="#38bdf8"/><circle cx="14.5" cy="11.5" r="1.2" fill="#38bdf8"/><path d="M10.5 15h3l-1.5 1.5z" fill="#fff"/>' },
    { id: 'dragon', label: 'Dragon Slayer', bg: 'linear-gradient(135deg,#ef4444,#7f1d1d)', icon: '<path d="M6 17c0-5 3-9 6-12 3 3 6 7 6 12-2-1.5-4-2-6-2s-4 .5-6 2z" fill="#fff"/><path d="M9 11l3-3 3 3" stroke="#ef4444" stroke-width="2" fill="none"/>' },
    { id: 'samurai', label: 'Neon Samurai', bg: 'linear-gradient(135deg,#ec4899,#831843)', icon: '<path d="M4 9l8-4 8 4-2 3H6L4 9zm3 4h10l-1 6H8l-1-6z" fill="#fff"/><rect x="8" y="14" width="8" height="2" rx="1" fill="#ec4899"/>' },
    { id: 'phoenix', label: 'Phoenix Ace', bg: 'linear-gradient(135deg,#f97316,#9a3412)', icon: '<path d="M12 3c2 3 5 4 7 3-1 4-3 6-7 7-4-1-6-3-7-7 2 1 5 0 7-3zm0 10l-4 7 4-2 4 2-4-7z" fill="#fff"/>' },
    { id: 'mecha', label: 'Mecha Titan', bg: 'linear-gradient(135deg,#14b8a6,#115e59)', icon: '<rect x="5" y="5" width="14" height="14" rx="4" fill="none" stroke="#fff" stroke-width="2"/><rect x="8" y="9" width="8" height="3" rx="1.5" fill="#fff"/><path d="M9 15h6" stroke="#fff" stroke-width="2" stroke-linecap="round"/>' },
    { id: 'rogue', label: 'Shadow Rogue', bg: 'linear-gradient(135deg,#8b5cf6,#3b0764)', icon: '<path d="M12 3L4 12l4 8h8l4-8-8-9z" fill="none" stroke="#fff" stroke-width="2"/><path d="M8 12h8" stroke="#c084fc" stroke-width="2.5" stroke-linecap="round"/>' },
    { id: 'cosmic', label: 'Cosmic Striker', bg: 'linear-gradient(135deg,#3b82f6,#1d4ed8)', icon: '<circle cx="12" cy="12" r="5" fill="#fff"/><ellipse cx="12" cy="12" rx="10" ry="3.5" transform="rotate(-25 12 12)" fill="none" stroke="#93c5fd" stroke-width="2"/>' },
    { id: 'fox', label: 'Thunder Fox', bg: 'linear-gradient(135deg,#f59e0b,#b45309)', icon: '<path d="M5 5l4 4h6l4-4-1 8-6 6-6-6-1-8z" fill="#fff"/><circle cx="9.5" cy="12" r="1.1" fill="#b45309"/><circle cx="14.5" cy="12" r="1.1" fill="#b45309"/>' },
    { id: 'valkyrie', label: 'Frost Valkyrie', bg: 'linear-gradient(135deg,#06b6d4,#164e63)', icon: '<path d="M4 7l5 4V6l3-2 3 2v5l5-4-2 8-6 5-6-5-2-8z" fill="#fff"/>' },
    { id: 'reaper', label: 'Void Reaper', bg: 'linear-gradient(135deg,#475569,#0f172a)', icon: '<circle cx="12" cy="11" r="6" fill="#fff"/><circle cx="10" cy="10.5" r="1.2" fill="#0f172a"/><circle cx="14" cy="10.5" r="1.2" fill="#0f172a"/><path d="M9 17h6" stroke="#fff" stroke-width="2" stroke-linecap="round"/>' },
    { id: 'knight', label: 'Solar Knight', bg: 'linear-gradient(135deg,#eab308,#854d0e)', icon: '<path d="M12 3l7 3v6c0 4.5-3 7.8-7 9-4-1.2-7-4.5-7-9V6l7-3z" fill="none" stroke="#fff" stroke-width="2"/><path d="M12 7v10M8 11h8" stroke="#fff" stroke-width="2"/>' },
    { id: 'viper', label: 'Viper Ops', bg: 'linear-gradient(135deg,#10b981,#064e3b)', icon: '<path d="M7 17c0-4 10-4 10-8 0-2.5-2.5-4-5-4S7 6.5 7 9" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/><circle cx="12" cy="17" r="2" fill="#fff"/>' },
    { id: 'paladin', label: 'Star Paladin', bg: 'linear-gradient(135deg,#a855f7,#581c87)', icon: '<polygon points="12,3 14.8,8.8 21,9.6 16.5,14 17.6,20.2 12,17.2 6.4,20.2 7.5,14 3,9.6 9.2,8.8" fill="#fff"/>' },
    { id: 'bot', label: 'Turbo Bot', bg: 'linear-gradient(135deg,#64748b,#1e293b)', icon: '<rect x="6" y="7" width="12" height="11" rx="3" fill="#fff"/><circle cx="9.5" cy="12" r="1.4" fill="#0ea5e9"/><circle cx="14.5" cy="12" r="1.4" fill="#0ea5e9"/><path d="M12 3v4" stroke="#fff" stroke-width="2" stroke-linecap="round"/>' },
    { id: 'crown', label: 'Crown Legend', bg: 'linear-gradient(135deg,#f43f5e,#9f1239)', icon: '<path d="M4 17l2-9 6 4 6-4 2 9H4z" fill="#fff"/><circle cx="6" cy="6" r="1.3" fill="#fde047"/><circle cx="12" cy="5" r="1.5" fill="#fde047"/><circle cx="18" cy="6" r="1.3" fill="#fde047"/>' }
  ];

  // ============================================================================
  // 2. APPLICATION STATE
  // ============================================================================
  const state = {
    uid: null,
    playerProfile: null, // { uid, playerId, name, avatar: { type: 'gamer'|'profile'|'initials', value: string } }
    screen: 'lobby',     // 'lobby' | 'create' | 'find' | 'join' | 'ready' | 'active' | 'result'
    profileModalOpen: false,
    profileModalRequired: false,
    draftName: '',
    draftAvatar: { type: 'gamer', value: 'ninja' },

    // Create Battle Form
    createTitle: 'Focus Points Duel',
    createGoalMinutes: 25,
    createStake: 50,
    createVisibility: 'public', // 'public' | 'private'
    createSelectedTasks: [],    // [{ id, title, isMini, projectId, done }]

    // Find & Join State
    publicRooms: [],
    joinCodeInput: '',
    joinSelectedTasks: [],
    pendingJoinRoom: null,

    // Active Match State
    activeCode: null,
    activeChallenge: null,
    activeUnsubscribe: null,
    publicUnsubscribe: null,
    tickInterval: null,

    // Local Focus Timer inside Battle
    timerRunning: false,
    timerLastTickMs: 0,
    localFocusSeconds: 0,
    localTasks: [], // [{ id, title, isMini, projectId, done }]
    lastSyncedSeconds: 0,

    // Notifications unread counter
    unreadNotifs: 0
  };

  let fbApp = null;
  let fbAuth = null;
  let fbDb = null;

  // ============================================================================
  // 3. HOST TASKORA INTEGRATION HELPERS (Points, Profile, Tasks, Notifications)
  // ============================================================================
  function safeJsonParse(raw, fallback) {
    try {
      return raw ? JSON.parse(raw) : fallback;
    } catch (_) {
      return fallback;
    }
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  /**
   * Reads user's current Taskora points balance across possible host storage keys/globals
   */
  function getTaskoraPoints() {
    try {
      if (typeof window.userPoints === 'number' && !Number.isNaN(window.userPoints)) return window.userPoints;
      if (typeof window.points === 'number' && !Number.isNaN(window.points)) return window.points;
      if (window.state && typeof window.state.points === 'number') return window.state.points;

      const directKeys = ['taskora_points', 'taskora_user_points', 'userPoints', 'points'];
      for (const k of directKeys) {
        const v = localStorage.getItem(k);
        if (v !== null && v !== '' && !Number.isNaN(Number(v))) return Number(v);
      }

      const dataKeys = ['taskora_lite_data', 'taskoraData', 'taskora_state'];
      for (const dk of dataKeys) {
        const parsed = safeJsonParse(localStorage.getItem(dk), null);
        if (parsed && typeof parsed.points === 'number') return parsed.points;
      }
    } catch (_) {}
    return 500;
  }

  /**
   * Safely adds or subtracts Taskora points and refreshes host UI badges
   */
  function adjustTaskoraPoints(delta, reason) {
    const amount = Math.round(Number(delta) || 0);
    if (amount === 0) return getTaskoraPoints();

    try {
      if (typeof window.addPoints === 'function') {
        window.addPoints(amount, reason || 'Focus Arena');
        return getTaskoraPoints();
      }
    } catch (_) {}

    const current = getTaskoraPoints();
    const next = Math.max(0, current + amount);

    try {
      if (typeof window.userPoints === 'number') window.userPoints = next;
      if (typeof window.points === 'number') window.points = next;
      if (window.state && typeof window.state.points === 'number') window.state.points = next;

      localStorage.setItem('taskora_points', String(next));
      localStorage.setItem('taskora_user_points', String(next));

      const dataKeys = ['taskora_lite_data', 'taskoraData', 'taskora_state'];
      for (const dk of dataKeys) {
        const parsed = safeJsonParse(localStorage.getItem(dk), null);
        if (parsed && typeof parsed === 'object') {
          parsed.points = next;
          localStorage.setItem(dk, JSON.stringify(parsed));
        }
      }

      if (typeof window.updatePointsUI === 'function') window.updatePointsUI();
      if (typeof window.renderHeader === 'function') window.renderHeader();

      document.querySelectorAll('#headerPoints, #userPoints, .points-value, [data-taskora-points]').forEach((el) => {
        el.textContent = String(next);
      });
    } catch (_) {}

    return next;
  }

  /**
   * Reads user's main Taskora Profile Name & Picture (image URL / dataURL / emoji)
   */
  function getTaskoraMainProfile() {
    let name = '';
    let picture = '';

    try {
      if (fbAuth && fbAuth.currentUser) {
        if (fbAuth.currentUser.displayName) name = fbAuth.currentUser.displayName.trim();
        if (fbAuth.currentUser.photoURL) picture = fbAuth.currentUser.photoURL.trim();
      }
      if (window.currentUser) {
        if (!name && window.currentUser.displayName) name = String(window.currentUser.displayName).trim();
        if (!picture && window.currentUser.photoURL) picture = String(window.currentUser.photoURL).trim();
      }

      const profileKeys = ['taskora_profile', 'taskora_user_profile', 'userProfile', 'taskora_lite_data', 'taskoraData'];
      for (const k of profileKeys) {
        const obj = safeJsonParse(localStorage.getItem(k), null);
        if (!obj || typeof obj !== 'object') continue;
        const p = obj.profile || obj.user || obj;
        if (!name && (p.name || p.displayName || p.username)) {
          name = String(p.name || p.displayName || p.username).trim();
        }
        if (!picture && (p.photoURL || p.picture || p.avatarUrl || p.avatar)) {
          const picVal = String(p.photoURL || p.picture || p.avatarUrl || p.avatar).trim();
          if (picVal.startsWith('http') || picVal.startsWith('data:image')) {
            picture = picVal;
          }
        }
      }

      // Check host DOM profile elements as fallback
      if (!name) {
        const nameEl = document.querySelector('#profileName, #userName, #headerUserName, .profile-name');
        if (nameEl && nameEl.textContent && nameEl.textContent.trim().length >= 1) {
          const txt = nameEl.textContent.trim();
          if (txt.toLowerCase() !== 'guest' && txt.toLowerCase() !== 'player') name = txt;
        }
      }
      if (!picture) {
        const imgEl = document.querySelector('#profileAvatar img, #userAvatar img, #headerAvatar img, img.profile-avatar, img.user-avatar');
        if (imgEl && imgEl.src && (imgEl.src.startsWith('http') || imgEl.src.startsWith('data:image'))) {
          picture = imgEl.src;
        }
      }
    } catch (_) {}

    return {
      name: (name || 'Taskora Fighter').slice(0, 24),
      picture: picture || ''
    };
  }

  /**
   * Reads user's Projects, Tasks, and Mini-tasks from Taskora Lite
   */
  function getTaskoraAvailableTasks() {
    const items = [];
    const seen = new Set();

    function pushItem(id, title, isMini, projectId, projectTitle) {
      const cleanTitle = String(title || '').trim();
      if (!cleanTitle) return;
      const uid = String(id || `${projectId || 'p'}_${cleanTitle}`);
      if (seen.has(uid)) return;
      seen.add(uid);
      items.push({
        id: uid,
        title: cleanTitle.slice(0, 80),
        isMini: Boolean(isMini),
        projectId: String(projectId || 'default'),
        projectTitle: String(projectTitle || 'Tasks'),
        done: false
      });
    }

    try {
      let projects = [];
      let standaloneTasks = [];

      if (Array.isArray(window.projects)) projects = window.projects;
      else if (window.state && Array.isArray(window.state.projects)) projects = window.state.projects;

      if (Array.isArray(window.tasks)) standaloneTasks = window.tasks;
      else if (window.state && Array.isArray(window.state.tasks)) standaloneTasks = window.state.tasks;

      if (projects.length === 0 && standaloneTasks.length === 0) {
        const keys = ['taskora_projects', 'taskora_lite_data', 'taskoraData', 'taskora_tasks'];
        for (const k of keys) {
          const parsed = safeJsonParse(localStorage.getItem(k), null);
          if (!parsed) continue;
          if (Array.isArray(parsed)) {
            if (parsed[0] && (Array.isArray(parsed[0].tasks) || parsed[0].color)) projects = parsed;
            else standaloneTasks = parsed;
          } else if (typeof parsed === 'object') {
            if (Array.isArray(parsed.projects)) projects = parsed.projects;
            if (Array.isArray(parsed.tasks)) standaloneTasks = parsed.tasks;
          }
          if (projects.length || standaloneTasks.length) break;
        }
      }

      projects.forEach((proj, pIdx) => {
        const pid = proj.id || `proj_${pIdx}`;
        const pTitle = proj.title || proj.name || 'Project';
        const pTasks = Array.isArray(proj.tasks) ? proj.tasks : [];
        pTasks.forEach((t, tIdx) => {
          if (t.completed || t.done) return;
          const tid = t.id || `${pid}_t_${tIdx}`;
          pushItem(tid, t.title || t.text || t.name, false, pid, pTitle);

          const subs = Array.isArray(t.subtasks) ? t.subtasks : (Array.isArray(t.miniTasks) ? t.miniTasks : []);
          subs.forEach((st, sIdx) => {
            if (st.completed || st.done) return;
            pushItem(st.id || `${tid}_m_${sIdx}`, st.title || st.text || st.name, true, pid, pTitle);
          });
        });
      });

      standaloneTasks.forEach((t, idx) => {
        if (t.completed || t.done) return;
        const pid = t.projectId || 'general';
        const tid = t.id || `task_${idx}`;
        pushItem(tid, t.title || t.text || t.name, false, pid, t.projectTitle || 'My Tasks');

        const subs = Array.isArray(t.subtasks) ? t.subtasks : (Array.isArray(t.miniTasks) ? t.miniTasks : []);
        subs.forEach((st, sIdx) => {
          if (st.completed || st.done) return;
          pushItem(st.id || `${tid}_m_${sIdx}`, st.title || st.text || st.name, true, pid, t.projectTitle || 'My Tasks');
        });
      });
    } catch (_) {}

    return items;
  }

  /**
   * Pushes a Battle Notification into Taskora's Notification Feed + Live Banner
   */
  function pushArenaNotification(title, body, badgeType = 'battle') {
    state.unreadNotifs += 1;
    updateArenaNotifBadge();

    // 1. Push into Taskora's persistent notification feed if available
    try {
      if (typeof window.addNotification === 'function') {
        window.addNotification(title, body, badgeType);
      } else {
        const notifKeys = ['taskora_notifications', 'notifications'];
        for (const nk of notifKeys) {
          const existing = safeJsonParse(localStorage.getItem(nk), null);
          if (Array.isArray(existing) || nk === 'taskora_notifications') {
            const list = Array.isArray(existing) ? existing : [];
            list.unshift({
              id: `arena_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
              title,
              message: body,
              body,
              type: badgeType,
              read: false,
              createdAt: Date.now()
            });
            localStorage.setItem(nk, JSON.stringify(list.slice(0, 50)));
            break;
          }
        }
        if (typeof window.renderNotifications === 'function') window.renderNotifications();
        const hostBadge = document.querySelector('#notifBadge, .notif-badge');
        if (hostBadge) {
          const prev = parseInt(hostBadge.textContent || '0', 10) || 0;
          hostBadge.textContent = String(prev + 1);
          hostBadge.style.display = 'flex';
        }
      }
    } catch (_) {}

    // 2. Show live top notification banner inside Focus Arena
    showLiveNotificationBanner(title, body);
  }

  function updateArenaNotifBadge() {
    const badge = document.getElementById('arenaNotifBadge');
    if (!badge) return;
    if (state.unreadNotifs > 0) {
      badge.textContent = state.unreadNotifs > 9 ? '9+' : String(state.unreadNotifs);
      badge.style.display = 'flex';
    } else {
      badge.style.display = 'none';
    }
  }

  function openTaskoraNotifications() {
    state.unreadNotifs = 0;
    updateArenaNotifBadge();

    const notifModal = document.getElementById('notifModal');
    if (notifModal) {
      if (typeof window.openNotifications === 'function') {
        try { window.openNotifications(); } catch (_) {}
      }
      notifModal.style.display = 'flex';
      notifModal.classList.add('active', 'open');
      notifModal.style.zIndex = '250000';
      return;
    }

    // Fallback: render built-in notification drawer if host modal not found
    const list = safeJsonParse(localStorage.getItem('taskora_notifications'), []);
    const html = list.length === 0
      ? '<div style="text-align:center;padding:24px 0;color:var(--arena-muted);font-size:13px;">No notifications yet.</div>'
      : list.slice(0, 15).map((n) => `
          <div style="padding:12px;border-radius:14px;background:rgba(255,255,255,0.04);border:1px solid var(--arena-border);margin-bottom:8px;">
            <div style="font-weight:700;font-size:13px;color:var(--arena-text);">${escapeHtml(n.title || 'Arena Update')}</div>
            <div style="font-size:12px;color:var(--arena-muted);margin-top:3px;">${escapeHtml(n.message || n.body || '')}</div>
          </div>
        `).join('');

    showArenaPopup({
      type: 'info',
      title: 'Battle Notifications',
      customHtml: `<div style="max-height:280px;overflow-y:auto;text-align:left;margin-top:8px;">${html}</div>`,
      confirmText: 'Close'
    });
  }

  // ============================================================================
  // 4. POPUP ERROR / CONFIRMATION MODAL & LIVE NOTIFICATION BANNER
  // ============================================================================
  let bannerTimeout = null;
  function showLiveNotificationBanner(title, body) {
    const host = document.getElementById('arenaToastLayer');
    if (!host) return;
    if (bannerTimeout) clearTimeout(bannerTimeout);

    host.innerHTML = `
      <div class="arena-notif-banner" id="arenaNotifBannerCard">
        <div class="arena-notif-icon">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"></path>
            <path d="M13.73 21a2 2 0 0 1-3.46 0"></path>
          </svg>
        </div>
        <div class="arena-notif-copy">
          <div class="arena-notif-title">${escapeHtml(title)}</div>
          <div class="arena-notif-body">${escapeHtml(body)}</div>
        </div>
      </div>
    `;

    const card = document.getElementById('arenaNotifBannerCard');
    if (card) {
      card.onclick = () => {
        host.innerHTML = '';
        openTaskoraNotifications();
      };
    }

    bannerTimeout = setTimeout(() => {
      if (host) host.innerHTML = '';
    }, 4200);
  }

  /**
   * Shows a prominent Popup Alert / Error / Confirmation dialog inside Focus Arena
   */
  function showArenaPopup({
    type = 'error',
    title = 'Notice',
    message = '',
    customHtml = '',
    confirmText = 'Got It',
    cancelText = '',
    onConfirm = null
  }) {
    const layer = document.getElementById('arenaPopupLayer');
    if (!layer) return;

    const iconMap = {
      error: `<div class="arena-popup-badge is-error">
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round">
          <circle cx="12" cy="12" r="10"></circle>
          <line x1="12" y1="8" x2="12" y2="12"></line>
          <line x1="12" y1="16" x2="12.01" y2="16"></line>
        </svg>
      </div>`,
      confirm: `<div class="arena-popup-badge is-warn">
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round">
          <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path>
          <line x1="12" y1="9" x2="12" y2="13"></line>
          <line x1="12" y1="17" x2="12.01" y2="17"></line>
        </svg>
      </div>`,
      info: `<div class="arena-popup-badge is-info">
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round">
          <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"></path>
          <path d="M13.73 21a2 2 0 0 1-3.46 0"></path>
        </svg>
      </div>`
    };

    layer.innerHTML = `
      <div class="arena-popup-backdrop" id="arenaPopupBackdrop">
        <div class="arena-popup-card" role="dialog" aria-modal="true">
          ${iconMap[type] || iconMap.error}
          <h3 class="arena-popup-title">${escapeHtml(title)}</h3>
          ${message ? `<p class="arena-popup-msg">${escapeHtml(message)}</p>` : ''}
          ${customHtml || ''}
          <div class="arena-popup-actions">
            ${cancelText ? `<button type="button" class="arena-btn arena-btn-ghost" id="arenaPopupCancel">${escapeHtml(cancelText)}</button>` : ''}
            <button type="button" class="arena-btn arena-btn-primary" id="arenaPopupOk">${escapeHtml(confirmText)}</button>
          </div>
        </div>
      </div>
    `;

    const closePopup = () => {
      layer.innerHTML = '';
    };

    const okBtn = document.getElementById('arenaPopupOk');
    const cancelBtn = document.getElementById('arenaPopupCancel');
    const backdrop = document.getElementById('arenaPopupBackdrop');

    if (okBtn) {
      okBtn.onclick = () => {
        closePopup();
        if (typeof onConfirm === 'function') onConfirm();
      };
    }
    if (cancelBtn) {
      cancelBtn.onclick = closePopup;
    }
    if (backdrop && !cancelText) {
      backdrop.onclick = (e) => {
        if (e.target === backdrop) closePopup();
      };
    }
  }

  // ============================================================================
  // 5. AVATAR RENDERER HELPER (Gamer SVG / Taskora Profile Picture / Initials)
  // ============================================================================
  function renderAvatarHtml(avatarObj, fallbackName = 'P', sizePx = 44) {
    const av = avatarObj && typeof avatarObj === 'object' ? avatarObj : { type: 'gamer', value: 'ninja' };
    const radius = Math.round(sizePx * 0.32);

    if (av.type === 'profile' && av.value && (av.value.startsWith('http') || av.value.startsWith('data:image'))) {
      return `
        <div class="arena-avatar" style="width:${sizePx}px;height:${sizePx}px;border-radius:${radius}px;overflow:hidden;">
          <img src="${escapeHtml(av.value)}" alt="${escapeHtml(fallbackName)}" style="width:100%;height:100%;object-fit:cover;display:block;" onerror="this.style.display='none'" />
        </div>
      `;
    }

    if (av.type === 'gamer') {
      const g = GAMER_AVATARS.find((item) => item.id === av.value) || GAMER_AVATARS[0];
      const iconSize = Math.round(sizePx * 0.58);
      return `
        <div class="arena-avatar" style="width:${sizePx}px;height:${sizePx}px;border-radius:${radius}px;background:${g.bg};">
          <svg width="${iconSize}" height="${iconSize}" viewBox="0 0 24 24">${g.icon}</svg>
        </div>
      `;
    }

    const initials = (fallbackName || 'P')
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase() || '')
      .join('') || 'P';

    return `
      <div class="arena-avatar" style="width:${sizePx}px;height:${sizePx}px;border-radius:${radius}px;background:linear-gradient(135deg,var(--accent-primary,#06b6d4),#2563eb);font-weight:800;font-size:${Math.round(sizePx * 0.38)}px;color:#fff;">
        ${escapeHtml(initials)}
      </div>
    `;
  }

  // ============================================================================
  // 6. FIREBASE INITIALIZATION & AUTHENTICATION
  // ============================================================================
  function detectFirebaseConfig() {
    if (window.TASKORA_FIREBASE_CONFIG) return window.TASKORA_FIREBASE_CONFIG;
    if (window.firebaseConfig) return window.firebaseConfig;

    // Extract firebaseConfig object from inline script tags in Taskora HTML if present
    const scripts = document.querySelectorAll('script');
    for (const s of scripts) {
      const txt = s.textContent || '';
      if (txt.includes('apiKey') && txt.includes('databaseURL')) {
        const match = txt.match(/firebaseConfig\s*=\s*(\{[\s\S]*?\});/);
        if (match && match[1]) {
          try {
            // Convert JS object literal keys to valid JSON safely
            const jsonStr = match[1]
              .replace(/(['"])?([a-zA-Z0-9_]+)(['"])?\s*:/g, '"$2":')
              .replace(/'/g, '"')
              .replace(/,\s*}/g, '}');
            return JSON.parse(jsonStr);
          } catch (_) {}
        }
      }
    }
    return null;
  }

  async function initFirebaseBackend() {
    try {
      if (getApps().length > 0) {
        fbApp = getApp();
      } else if (window.firebaseApp) {
        fbApp = window.firebaseApp;
      } else {
        const cfg = detectFirebaseConfig();
        if (cfg) {
          fbApp = initializeApp(cfg);
        }
      }

      if (!fbApp) return;

      fbAuth = window.firebaseAuth || getAuth(fbApp);
      fbDb = window.firebaseDb || getDatabase(fbApp);

      onAuthStateChanged(fbAuth, async (user) => {
        if (user) {
          state.uid = user.uid;
          await loadPlayerProfile(user.uid);
          renderArena();
        } else {
          try {
            await signInAnonymously(fbAuth);
          } catch (err) {
            console.warn('Arena anonymous auth fallback:', err);
          }
        }
      });
    } catch (err) {
      console.warn('Arena Firebase init notice:', err);
    }
  }

  async function loadPlayerProfile(uid) {
    // Load local cached fighter profile first for instant UI
    const cached = safeJsonParse(localStorage.getItem(`taskora_fighter_${uid}`), null);
    if (cached && cached.name) {
      state.playerProfile = cached;
      state.draftName = cached.name;
      state.draftAvatar = cached.avatar || { type: 'gamer', value: 'ninja' };
    }

    if (!fbDb) return;

    try {
      const snap = await get(ref(fbDb, `users/${uid}/playerProfile`));
      if (snap.exists()) {
        const val = snap.val();
        state.playerProfile = {
          uid,
          playerId: val.playerId || `FTR-${uid.slice(0, 6).toUpperCase()}`,
          name: val.name || 'Fighter',
          avatar: val.avatar || { type: 'gamer', value: 'ninja' }
        };
        state.draftName = state.playerProfile.name;
        state.draftAvatar = { ...state.playerProfile.avatar };
        localStorage.setItem(`taskora_fighter_${uid}`, JSON.stringify(state.playerProfile));
      } else if (!state.playerProfile) {
        // First time user: prompt Fighter Profile setup popup right on top
        const mainProf = getTaskoraMainProfile();
        state.draftName = mainProf.name !== 'Taskora Fighter' ? mainProf.name : 'Player';
        state.draftAvatar = mainProf.picture
          ? { type: 'profile', value: mainProf.picture }
          : { type: 'gamer', value: 'ninja' };
        state.profileModalOpen = true;
        state.profileModalRequired = true;
      }
    } catch (err) {
      if (!state.playerProfile) {
        state.profileModalOpen = true;
        state.profileModalRequired = true;
      }
    }
  }

  async function saveFighterProfile() {
    const cleanName = (state.draftName || '').trim().slice(0, 24);
    if (!cleanName) {
      showArenaPopup({
        type: 'error',
        title: 'Fighter Name Required',
        message: 'Please enter a fighter name (1–24 characters) or tap "Use Taskora Profile".'
      });
      return;
    }

    const uid = state.uid || (fbAuth && fbAuth.currentUser && fbAuth.currentUser.uid);
    if (!uid) {
      showArenaPopup({
        type: 'error',
        title: 'Connecting to Arena',
        message: 'Still signing into Taskora Arena. Please wait a second and tap Save again.'
      });
      return;
    }

    const profileObj = {
      uid,
      playerId: (state.playerProfile && state.playerProfile.playerId) || `FTR-${uid.slice(0, 6).toUpperCase()}`,
      name: cleanName,
      avatar: state.draftAvatar || { type: 'gamer', value: 'ninja' }
    };

    try {
      if (fbDb) {
        await set(ref(fbDb, `users/${uid}/playerProfile`), profileObj);
      }
      state.playerProfile = profileObj;
      localStorage.setItem(`taskora_fighter_${uid}`, JSON.stringify(profileObj));
      state.profileModalOpen = false;
      state.profileModalRequired = false;
      renderArena();
      showLiveNotificationBanner('Fighter Profile Updated', `Ready for 1v1 battles as ${cleanName}`);
    } catch (err) {
      showArenaPopup({
        type: 'error',
        title: 'Could Not Save Profile',
        message: err && err.message ? err.message : 'Firebase Realtime Database permission denied.'
      });
    }
  }

  // ============================================================================
  // 7. POINTS CALCULATION & BATTLE SYNC ENGINE
  // ============================================================================
  function computeMemberScore(focusSeconds, tasksList) {
    const mins = Math.floor(Math.max(0, Number(focusSeconds) || 0) / 60);
    let tasksDone = 0;
    let miniTasksDone = 0;

    (tasksList || []).forEach((t) => {
      if (t && t.done) {
        if (t.isMini) miniTasksDone += 1;
        else tasksDone += 1;
      }
    });

    const battlePoints =
      mins * PTS_PER_FOCUS_MINUTE +
      tasksDone * PTS_PER_TASK +
      miniTasksDone * PTS_PER_MINITASK;

    return {
      focusMinutes: mins,
      tasksDone,
      miniTasksDone,
      battlePoints
    };
  }

  async function syncMyBattleProgress(force = false) {
    if (!fbDb || !state.activeCode || !state.uid || !state.activeChallenge) return;
    if (state.activeChallenge.status !== 'active') return;

    const now = Date.now();
    if (!force && now - state.lastSyncedSeconds < 4500) return;
    state.lastSyncedSeconds = now;

    const score = computeMemberScore(state.localFocusSeconds, state.localTasks);

    try {
      await update(ref(fbDb, `challenges/${state.activeCode}/members/${state.uid}`), {
        focusSeconds: Math.floor(state.localFocusSeconds),
        focusMinutes: score.focusMinutes,
        tasksDone: score.tasksDone,
        miniTasksDone: score.miniTasksDone,
        battlePoints: score.battlePoints,
        updatedAt: serverTimestamp()
      });

      await update(ref(fbDb, `challenges/${state.activeCode}/privateSelections/${state.uid}`), {
        uid: state.uid,
        projectId: state.localTasks[0]?.projectId || 'default',
        mainTaskId: state.localTasks[0]?.id || 'task_1',
        tasks: state.localTasks
      });
    } catch (_) {}
  }

  async function settleBattleIfGoalEnded(challenge) {
    if (!challenge || !challenge.code || !state.uid) return;
    if (challenge.status !== 'active') return;

    const goalMs = (Number(challenge.goalMinutes) || 25) * 60 * 1000;
    const startedAt = Number(challenge.startedAt) || 0;
    if (!startedAt) return;

    const endsAt = Number(challenge.endsAt) || (startedAt + goalMs);
    if (Date.now() < endsAt) return;

    // Goal period has ended! Sync final local score and settle once
    await syncMyBattleProgress(true);

    const members = challenge.members || {};
    const uids = Object.keys(members);
    if (uids.length < 2) return;

    const me = members[state.uid] || {};
    const oppUid = uids.find((id) => id !== state.uid);
    const opp = members[oppUid] || {};

    const myPts = Number(me.battlePoints) || computeMemberScore(state.localFocusSeconds, state.localTasks).battlePoints;
    const oppPts = Number(opp.battlePoints) || 0;

    let nextStatus = 'completed';
    let winnerUid = '';
    if (myPts > oppPts) {
      winnerUid = state.uid;
    } else if (oppPts > myPts) {
      winnerUid = oppUid;
    } else {
      nextStatus = 'draw';
      winnerUid = '';
    }

    try {
      if (fbDb) {
        await update(ref(fbDb, `challenges/${challenge.code}`), {
          status: nextStatus,
          winnerUid: winnerUid || null,
          endedAt: Date.now()
        });
      }
    } catch (_) {}

    applyLocalSettlementOnce(challenge.code, nextStatus, winnerUid, Number(challenge.stake) || 0, myPts, oppPts);
  }

  function applyLocalSettlementOnce(code, status, winnerUid, stake, myPts, oppPts) {
    const lockKey = `taskora_arena_settled_${code}_${state.uid}`;
    if (localStorage.getItem(lockKey)) return;
    localStorage.setItem(lockKey, '1');

    state.timerRunning = false;

    if (status === 'draw') {
      adjustTaskoraPoints(stake, `Focus Arena Draw Refund (#${code})`);
      pushArenaNotification(
        'Match Ended in a Draw',
        `Both scored ${myPts} PTS in #${code}. Your ${stake} PTS stake was refunded.`
      );
    } else if (winnerUid === state.uid) {
      const payout = stake * 2;
      adjustTaskoraPoints(payout, `Focus Arena Victory (#${code})`);
      pushArenaNotification(
        `Victory! +${payout} PTS Won`,
        `You won #${code} (${myPts} PTS vs ${oppPts} PTS)!`
      );
    } else {
      pushArenaNotification(
        'Battle Finished',
        `Opponent won #${code} (${oppPts} PTS vs ${myPts} PTS).`
      );
    }
  }

  // ============================================================================
  // 8. CREATE, FIND, JOIN & LEAVE BATTLE ACTIONS
  // ============================================================================
  function generateRoomCode() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let out = '';
    for (let i = 0; i < 6; i++) {
      out += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return out;
  }

  async function handleCreateBattle() {
    if (!state.playerProfile) {
      state.profileModalOpen = true;
      renderArena();
      return;
    }

    const title = (state.createTitle || 'Focus Points Duel').trim().slice(0, 60);
    const goalMinutes = Math.max(1, Math.min(1440, parseInt(state.createGoalMinutes, 10) || 25));
    const stake = Math.max(1, Math.min(1000000, parseInt(state.createStake, 10) || 50));

    if (!title) {
      showArenaPopup({
        type: 'error',
        title: 'Battle Title Required',
        message: 'Please enter a name for your 1v1 focus battle.'
      });
      return;
    }

    // Requirement #2: Popup error if no task selected
    if (!state.createSelectedTasks || state.createSelectedTasks.length === 0) {
      showArenaPopup({
        type: 'error',
        title: 'Select at Least One Task',
        message: 'Choose at least 1 task or mini-task (or add a quick battle task) so you can earn task points during the battle.'
      });
      return;
    }

    const currentPoints = getTaskoraPoints();
    if (currentPoints < stake) {
      showArenaPopup({
        type: 'error',
        title: 'Insufficient Taskora Points',
        message: `You need ${stake} PTS to stake this battle, but you currently have ${currentPoints} PTS.`
      });
      return;
    }

    if (!fbDb || !state.uid) {
      showArenaPopup({
        type: 'error',
        title: 'Arena Offline',
        message: 'Unable to reach Firebase Realtime Database right now. Check your internet connection.'
      });
      return;
    }

    const code = generateRoomCode();
    const now = Date.now();
    const myTasks = state.createSelectedTasks.map((t) => ({ ...t, done: false }));

    const memberPayload = {
      uid: state.uid,
      name: state.playerProfile.name,
      avatar: state.playerProfile.avatar || { type: 'gamer', value: 'ninja' },
      focusSeconds: 0,
      focusMinutes: 0,
      tasksDone: 0,
      miniTasksDone: 0,
      battlePoints: 0,
      finished: false,
      joinedAt: now
    };

    const challengePayload = {
      code,
      title,
      createdBy: state.uid,
      createdAt: now,
      goalMinutes,
      stake,
      mode: 'timer',
      visibility: state.createVisibility,
      status: 'open',
      members: {
        [state.uid]: memberPayload
      },
      privateSelections: {
        [state.uid]: {
          uid: state.uid,
          projectId: myTasks[0].projectId || 'default',
          mainTaskId: myTasks[0].id,
          tasks: myTasks
        }
      }
    };

    try {
      await set(ref(fbDb, `challenges/${code}`), challengePayload);
      await set(ref(fbDb, `users/${state.uid}/challengeCodes/${code}`), true);

      if (state.createVisibility === 'public') {
        await set(ref(fbDb, `publicChallenges/${code}`), {
          code,
          title,
          createdBy: state.uid,
          creatorName: state.playerProfile.name,
          creatorAvatar: state.playerProfile.avatar || { type: 'gamer', value: 'ninja' },
          createdAt: now,
          goalMinutes,
          stake,
          status: 'open'
        });
      }

      // Deduct stake upon room creation
      adjustTaskoraPoints(-stake, `Staked in Battle #${code}`);

      state.localFocusSeconds = 0;
      state.localTasks = myTasks;
      state.timerRunning = false;

      // Requirement #2: Show battle creation as notification
      pushArenaNotification(
        'Battle Created',
        `"${title}" (#${code}) • ${goalMinutes}m goal • ${stake} PTS stake is live!`
      );

      subscribeToChallenge(code);
    } catch (err) {
      showArenaPopup({
        type: 'error',
        title: 'Failed to Create Battle',
        message: err && err.message ? err.message : 'Permission denied while creating battle room.'
      });
    }
  }

  async function lookupAndPrepareJoin(rawCode) {
    const code = String(rawCode || '').trim().toUpperCase();
    if (code.length < 4) {
      showArenaPopup({
        type: 'error',
        title: 'Invalid Battle Code',
        message: 'Please enter the 6-character battle code shared by your friend.'
      });
      return;
    }

    if (!fbDb) return;

    try {
      const snap = await get(ref(fbDb, `challenges/${code}`));
      if (!snap.exists()) {
        showArenaPopup({
          type: 'error',
          title: 'Battle Room Not Found',
          message: `No active 1v1 room found with code "${code}". Check the code and try again.`
        });
        return;
      }

      const room = snap.val();
      if (room.status !== 'open') {
        showArenaPopup({
          type: 'error',
          title: 'Battle Already Started',
          message: `Room #${code} is already ${room.status} and cannot be joined.`
        });
        return;
      }

      if (room.createdBy === state.uid) {
        // Re-enter own open room
        subscribeToChallenge(code);
        return;
      }

      state.pendingJoinRoom = room;
      state.joinCodeInput = code;
      if (state.joinSelectedTasks.length === 0) {
        const avail = getTaskoraAvailableTasks();
        if (avail.length > 0) state.joinSelectedTasks = [avail[0]];
      }
      state.screen = 'join';
      renderArena();
    } catch (err) {
      showArenaPopup({
        type: 'error',
        title: 'Unable to Load Room',
        message: err && err.message ? err.message : 'Could not fetch battle room details.'
      });
    }
  }

  async function confirmJoinBattle() {
    const room = state.pendingJoinRoom;
    if (!room || !room.code) {
      showArenaPopup({
        type: 'error',
        title: 'No Battle Selected',
        message: 'Please choose a public room or enter a battle code first.'
      });
      return;
    }

    // Requirement #2: Popup error if no task selected
    if (!state.joinSelectedTasks || state.joinSelectedTasks.length === 0) {
      showArenaPopup({
        type: 'error',
        title: 'Select at Least One Task',
        message: 'Pick at least 1 task or mini-task before joining so you can earn task points in the arena.'
      });
      return;
    }

    const stake = Number(room.stake) || 50;
    const currentPoints = getTaskoraPoints();
    if (currentPoints < stake) {
      showArenaPopup({
        type: 'error',
        title: 'Insufficient Taskora Points',
        message: `Joining "${room.title}" requires ${stake} PTS, but you have ${currentPoints} PTS.`
      });
      return;
    }

    const code = room.code;
    const now = Date.now();
    const goalMs = (Number(room.goalMinutes) || 25) * 60 * 1000;
    const myTasks = state.joinSelectedTasks.map((t) => ({ ...t, done: false }));

    const myMember = {
      uid: state.uid,
      name: state.playerProfile.name,
      avatar: state.playerProfile.avatar || { type: 'gamer', value: 'ninja' },
      focusSeconds: 0,
      focusMinutes: 0,
      tasksDone: 0,
      miniTasksDone: 0,
      battlePoints: 0,
      finished: false,
      joinedAt: now
    };

    try {
      // Transition room from 'open' -> 'ready' first (matches Firebase rule transition), then start 'active'
      await update(ref(fbDb, `challenges/${code}`), {
        status: 'ready',
        [`members/${state.uid}`]: myMember,
        [`privateSelections/${state.uid}`]: {
          uid: state.uid,
          projectId: myTasks[0].projectId || 'default',
          mainTaskId: myTasks[0].id,
          tasks: myTasks
        }
      });

      await update(ref(fbDb, `challenges/${code}`), {
        status: 'active',
        startedAt: now,
        endsAt: now + goalMs
      });

      await set(ref(fbDb, `users/${state.uid}/challengeCodes/${code}`), true);

      // Remove public listing since match is now full
      try {
        await remove(ref(fbDb, `publicChallenges/${code}`));
      } catch (_) {}

      adjustTaskoraPoints(-stake, `Staked in Battle #${code}`);

      state.localFocusSeconds = 0;
      state.localTasks = myTasks;
      state.timerRunning = true;
      state.timerLastTickMs = Date.now();
      state.pendingJoinRoom = null;

      // Requirement #2: Show Battle Joined & Revealed as notification
      const creatorName = room.members?.[room.createdBy]?.name || 'Opponent';
      pushArenaNotification(
        'Battle Joined & Revealed!',
        `You joined "${room.title}" (#${code}) vs ${creatorName}. Timer started!`
      );

      subscribeToChallenge(code);
    } catch (err) {
      showArenaPopup({
        type: 'error',
        title: 'Could Not Join Battle',
        message: err && err.message ? err.message : 'Room may have already been taken.'
      });
    }
  }

  function subscribeToChallenge(code) {
    if (state.activeUnsubscribe) {
      state.activeUnsubscribe();
      state.activeUnsubscribe = null;
    }

    state.activeCode = code;
    const challengeRef = ref(fbDb, `challenges/${code}`);
    let prevStatus = null;

    const unsub = onValue(challengeRef, async (snap) => {
      if (!snap.exists()) {
        state.activeCode = null;
        state.activeChallenge = null;
        state.screen = 'lobby';
        renderArena();
        return;
      }

      const data = snap.val();
      state.activeChallenge = data;

      // Restore local tasks from privateSelections if reconnecting
      const savedSel = data.privateSelections && data.privateSelections[state.uid];
      if (savedSel && Array.isArray(savedSel.tasks) && state.localTasks.length === 0) {
        state.localTasks = savedSel.tasks;
      }

      // Restore local focus seconds if reconnecting
      const myMem = data.members && data.members[state.uid];
      if (myMem && typeof myMem.focusSeconds === 'number' && myMem.focusSeconds > state.localFocusSeconds) {
        state.localFocusSeconds = myMem.focusSeconds;
      }

      // Notify creator when an opponent joins and reveals/starts the match!
      if (prevStatus === 'open' && (data.status === 'ready' || data.status === 'active')) {
        const oppUid = Object.keys(data.members || {}).find((id) => id !== state.uid);
        const oppName = (oppUid && data.members[oppUid]?.name) || 'A Challenger';
        state.timerRunning = true;
        state.timerLastTickMs = Date.now();

        pushArenaNotification(
          'Challenger Joined • Match Revealed!',
          `${oppName} accepted "${data.title}" (#${code}). Highest points wins!`
        );
      }

      // Auto-start timer if room is active and wasn't running yet
      if (data.status === 'active' && prevStatus !== 'active') {
        state.timerRunning = true;
        state.timerLastTickMs = Date.now();
      }

      prevStatus = data.status;

      // Route screen based on live room status
      if (data.status === 'open' || data.status === 'ready') {
        state.screen = 'ready';
      } else if (data.status === 'active') {
        state.screen = 'active';
      } else if (data.status === 'completed' || data.status === 'draw') {
        state.screen = 'result';
        const members = data.members || {};
        const oppUid = Object.keys(members).find((id) => id !== state.uid);
        const myPts = Number(members[state.uid]?.battlePoints) || 0;
        const oppPts = Number((oppUid && members[oppUid]?.battlePoints) || 0);
        applyLocalSettlementOnce(data.code, data.status, data.winnerUid || '', Number(data.stake) || 0, myPts, oppPts);
      } else if (data.status === 'cancelled') {
        state.activeCode = null;
        state.activeChallenge = null;
        state.screen = 'lobby';
      }

      renderArena();
    });

    state.activeUnsubscribe = () => off(challengeRef);
  }

  function subscribeToPublicRooms() {
    if (!fbDb) return;
    if (state.publicUnsubscribe) {
      state.publicUnsubscribe();
      state.publicUnsubscribe = null;
    }

    const pubRef = ref(fbDb, 'publicChallenges');
    onValue(pubRef, (snap) => {
      const list = [];
      if (snap.exists()) {
        const val = snap.val();
        Object.keys(val).forEach((k) => {
          const item = val[k];
          if (item && item.status === 'open') list.push(item);
        });
      }
      list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
      state.publicRooms = list;
      if (state.screen === 'find' || state.screen === 'lobby') {
        renderArena();
      }
    });

    state.publicUnsubscribe = () => off(pubRef);
  }

  async function cancelOpenRoom() {
    const ch = state.activeChallenge;
    if (!ch || !fbDb) return;

    try {
      const stake = Number(ch.stake) || 0;
      await remove(ref(fbDb, `challenges/${ch.code}`));
      try {
        await remove(ref(fbDb, `publicChallenges/${ch.code}`));
      } catch (_) {}

      adjustTaskoraPoints(stake, `Cancelled Battle #${ch.code} Refund`);
      pushArenaNotification('Battle Cancelled', `Room #${ch.code} was closed and ${stake} PTS refunded.`);

      if (state.activeUnsubscribe) state.activeUnsubscribe();
      state.activeUnsubscribe = null;
      state.activeCode = null;
      state.activeChallenge = null;
      state.screen = 'lobby';
      renderArena();
    } catch (err) {
      showArenaPopup({
        type: 'error',
        title: 'Cannot Cancel Room',
        message: err && err.message ? err.message : 'Unable to cancel room.'
      });
    }
  }

  async function forfeitActiveBattle() {
    const ch = state.activeChallenge;
    if (!ch || !fbDb) return;

    const members = ch.members || {};
    const oppUid = Object.keys(members).find((id) => id !== state.uid) || '';

    try {
      await update(ref(fbDb, `challenges/${ch.code}`), {
        status: 'completed',
        winnerUid: oppUid || null,
        forfeitedBy: state.uid,
        endedAt: Date.now()
      });
    } catch (err) {
      showArenaPopup({
        type: 'error',
        title: 'Forfeit Failed',
        message: err && err.message ? err.message : 'Could not update match status.'
      });
    }
  }

  // ============================================================================
  // 9. LIVE 1-SECOND TIMER LOOP (Updates Goal Countdown & Focus Points)
  // ============================================================================
  function startArenaTicker() {
    if (state.tickInterval) clearInterval(state.tickInterval);
    state.tickInterval = setInterval(() => {
      if (state.screen !== 'active' || !state.activeChallenge) return;

      const now = Date.now();
      if (state.timerRunning) {
        const dt = Math.max(0, (now - (state.timerLastTickMs || now)) / 1000);
        state.timerLastTickMs = now;
        state.localFocusSeconds += dt;
        syncMyBattleProgress(false);
      } else {
        state.timerLastTickMs = now;
      }

      // Check if Goal Period ended
      settleBattleIfGoalEnded(state.activeChallenge);

      // Update live countdown & score numbers smoothly without re-mounting inputs
      updateLiveBattleDom();
    }, 1000);
  }

  function formatDuration(totalSec) {
    const s = Math.max(0, Math.floor(totalSec));
    const hrs = Math.floor(s / 3600);
    const mins = Math.floor((s % 3600) / 60);
    const secs = s % 60;
    if (hrs > 0) {
      return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    }
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }

  function updateLiveBattleDom() {
    const ch = state.activeChallenge;
    if (!ch) return;

    const goalMs = (Number(ch.goalMinutes) || 25) * 60 * 1000;
    const startedAt = Number(ch.startedAt) || Date.now();
    const endsAt = Number(ch.endsAt) || (startedAt + goalMs);
    const remainingSec = Math.max(0, Math.ceil((endsAt - Date.now()) / 1000));

    const goalClockEl = document.getElementById('arenaGoalCountdown');
    if (goalClockEl) goalClockEl.textContent = formatDuration(remainingSec);

    const focusClockEl = document.getElementById('arenaMyFocusClock');
    if (focusClockEl) focusClockEl.textContent = formatDuration(state.localFocusSeconds);

    const myScore = computeMemberScore(state.localFocusSeconds, state.localTasks);
    const members = ch.members || {};
    const oppUid = Object.keys(members).find((id) => id !== state.uid);
    const opp = (oppUid && members[oppUid]) || {};
    const oppPts = Number(opp.battlePoints) || 0;

    const myPtsEl = document.getElementById('arenaMyLivePts');
    if (myPtsEl) myPtsEl.textContent = `${myScore.battlePoints} PTS`;

    const mySubEl = document.getElementById('arenaMyLiveSub');
    if (mySubEl) {
      mySubEl.textContent = `${myScore.focusMinutes}m focus • ${myScore.tasksDone + myScore.miniTasksDone} tasks`;
    }

    const oppPtsEl = document.getElementById('arenaOppLivePts');
    if (oppPtsEl) oppPtsEl.textContent = `${oppPts} PTS`;

    const oppSubEl = document.getElementById('arenaOppLiveSub');
    if (oppSubEl) {
      const oppMins = Number(opp.focusMinutes) || 0;
      const oppTasks = (Number(opp.tasksDone) || 0) + (Number(opp.miniTasksDone) || 0);
      oppSubEl.textContent = `${oppMins}m focus • ${oppTasks} tasks`;
    }

    const total = Math.max(1, myScore.battlePoints + oppPts);
    const myPct = myScore.battlePoints === 0 && oppPts === 0
      ? 50
      : Math.min(92, Math.max(8, Math.round((myScore.battlePoints / total) * 100)));

    const barEl = document.getElementById('arenaTugFill');
    if (barEl) barEl.style.width = `${myPct}%`;

    const leadEl = document.getElementById('arenaLeadBadge');
    if (leadEl) {
      const diff = myScore.battlePoints - oppPts;
      if (diff > 0) {
        leadEl.textContent = `+${diff} PTS AHEAD`;
        leadEl.className = 'arena-lead-pill is-ahead';
      } else if (diff < 0) {
        leadEl.textContent = `${Math.abs(diff)} PTS BEHIND`;
        leadEl.className = 'arena-lead-pill is-behind';
      } else {
        leadEl.textContent = 'TIED SCORE';
        leadEl.className = 'arena-lead-pill';
      }
    }
  }

  // ============================================================================
  // 10. UI INJECTION, STYLES & PERSISTENT HEADER RENDERING
  // ============================================================================
  function injectArenaStyles() {
    if (document.getElementById('taskoraArenaStyles')) return;
    const style = document.createElement('style');
    style.id = 'taskoraArenaStyles';
    style.textContent = `
      #taskoraArenaRoot {
        position: fixed;
        inset: 0;
        z-index: 95000;
        display: none;
        flex-direction: column;
        background:
          radial-gradient(circle at 82% 10%, var(--accent-glow, rgba(6, 182, 212, 0.18)) 0%, transparent 45%),
          radial-gradient(circle at 12% 85%, rgba(99, 102, 241, 0.12) 0%, transparent 45%),
          var(--bg-base, #070b14);
        color: var(--arena-text, #f8fafc);
        font-family: 'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, sans-serif;
        --arena-card: rgba(17, 25, 40, 0.78);
        --arena-card-strong: rgba(15, 23, 42, 0.94);
        --arena-border: rgba(255, 255, 255, 0.09);
        --arena-muted: #94a3b8;
        --arena-text: #f8fafc;
        overflow: hidden;
      }
      #taskoraArenaRoot.is-open {
        display: flex;
      }

      /* Persistent Header Always Visible on Every Screen */
      .arena-header {
        flex-shrink: 0;
        position: relative;
        z-index: 40;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        padding: calc(12px + env(safe-area-inset-top, 0px)) 16px 12px;
        background: rgba(7, 11, 20, 0.82);
        backdrop-filter: blur(18px);
        -webkit-backdrop-filter: blur(18px);
        border-bottom: 1px solid var(--arena-border);
      }
      .arena-header-left {
        display: flex;
        align-items: center;
        gap: 12px;
        min-width: 0;
      }
      .arena-icon-btn {
        width: 40px;
        height: 40px;
        border-radius: 14px;
        border: 1px solid var(--arena-border);
        background: rgba(255, 255, 255, 0.05);
        color: var(--arena-text);
        display: flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        position: relative;
        flex-shrink: 0;
        transition: transform 0.14s ease, background 0.14s ease;
      }
      .arena-icon-btn:active {
        transform: scale(0.94);
      }
      .arena-header-titles {
        min-width: 0;
      }
      .arena-header-eyebrow {
        font-size: 11px;
        font-weight: 700;
        letter-spacing: 0.04em;
        color: var(--accent-primary, #22d3ee);
        text-transform: uppercase;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .arena-header-title {
        font-size: 17px;
        font-weight: 800;
        line-height: 1.2;
        letter-spacing: -0.01em;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .arena-header-right {
        display: flex;
        align-items: center;
        gap: 8px;
        flex-shrink: 0;
      }
      .arena-header-fighter-pill {
        display: flex;
        align-items: center;
        gap: 7px;
        padding: 4px 10px 4px 5px;
        border-radius: 999px;
        background: rgba(255, 255, 255, 0.06);
        border: 1px solid var(--arena-border);
        color: var(--arena-text);
        font-size: 12px;
        font-weight: 700;
        cursor: pointer;
        max-width: 126px;
      }
      .arena-header-fighter-pill span {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .arena-notif-badge {
        position: absolute;
        top: -4px;
        right: -4px;
        min-width: 18px;
        height: 18px;
        padding: 0 5px;
        border-radius: 999px;
        background: #ef4444;
        color: #fff;
        font-size: 10px;
        font-weight: 800;
        display: none;
        align-items: center;
        justify-content: center;
        border: 2px solid #070b14;
      }

      /* Scrollable Arena Body */
      .arena-body {
        flex: 1;
        overflow-y: auto;
        overflow-x: hidden;
        padding: 16px 16px calc(28px + env(safe-area-inset-bottom, 0px));
        position: relative;
        z-index: 10;
      }
      .arena-container {
        max-width: 480px;
        margin: 0 auto;
        display: flex;
        flex-direction: column;
        gap: 14px;
      }

      /* Glass Cards & Inputs */
      .arena-card {
        background: var(--arena-card);
        border: 1px solid var(--arena-border);
        border-radius: 24px;
        padding: 18px;
        backdrop-filter: blur(16px);
        -webkit-backdrop-filter: blur(16px);
        box-shadow: 0 12px 32px rgba(0, 0, 0, 0.28);
      }
      .arena-label {
        display: block;
        font-size: 11px;
        font-weight: 800;
        letter-spacing: 0.06em;
        text-transform: uppercase;
        color: var(--arena-muted);
        margin-bottom: 7px;
      }
      .arena-input {
        width: 100%;
        box-sizing: border-box;
        padding: 13px 15px;
        border-radius: 16px;
        border: 1px solid var(--arena-border);
        background: rgba(255, 255, 255, 0.05);
        color: var(--arena-text);
        font-family: inherit;
        font-size: 15px;
        font-weight: 600;
        outline: none;
        transition: border-color 0.16s ease;
      }
      .arena-input:focus {
        border-color: var(--accent-primary, #22d3ee);
      }

      /* Buttons */
      .arena-btn {
        width: 100%;
        padding: 14px 18px;
        border-radius: 16px;
        border: none;
        font-family: inherit;
        font-size: 14px;
        font-weight: 800;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 8px;
        transition: transform 0.14s ease, opacity 0.14s ease;
      }
      .arena-btn:active {
        transform: scale(0.97);
      }
      .arena-btn-primary {
        background: linear-gradient(135deg, var(--accent-primary, #06b6d4), #0284c7);
        color: #fff;
        box-shadow: 0 8px 22px var(--accent-glow, rgba(6, 182, 212, 0.3));
      }
      .arena-btn-secondary {
        background: rgba(255, 255, 255, 0.08);
        color: var(--arena-text);
        border: 1px solid var(--arena-border);
      }
      .arena-btn-ghost {
        background: transparent;
        color: var(--arena-muted);
        border: 1px solid var(--arena-border);
      }
      .arena-btn-danger {
        background: rgba(239, 68, 68, 0.16);
        color: #fca5a5;
        border: 1px solid rgba(239, 68, 68, 0.32);
      }

      /* Avatar Box */
      .arena-avatar {
        display: flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
        box-shadow: 0 6px 16px rgba(0, 0, 0, 0.3);
      }

      /* Scoring Rule Chips */
      .arena-rules-strip {
        display: grid;
        grid-template-columns: repeat(3, 1fr);
        gap: 8px;
      }
      .arena-rule-chip {
        padding: 10px 8px;
        border-radius: 16px;
        background: rgba(255, 255, 255, 0.04);
        border: 1px solid var(--arena-border);
        text-align: center;
      }
      .arena-rule-val {
        font-family: 'JetBrains Mono', monospace;
        font-size: 13px;
        font-weight: 800;
        color: #fbbf24;
      }
      .arena-rule-lbl {
        font-size: 11px;
        color: var(--arena-muted);
        margin-top: 2px;
      }

      /* Preset Chips */
      .arena-chip-row {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
      }
      .arena-chip {
        padding: 8px 13px;
        border-radius: 12px;
        border: 1px solid var(--arena-border);
        background: rgba(255, 255, 255, 0.04);
        color: var(--arena-muted);
        font-size: 12px;
        font-weight: 700;
        cursor: pointer;
      }
      .arena-chip.is-active {
        background: rgba(6, 182, 212, 0.18);
        border-color: var(--accent-primary, #22d3ee);
        color: #fff;
      }

      /* Task Selection & Battle Checklist */
      .arena-task-list {
        display: flex;
        flex-direction: column;
        gap: 8px;
        max-height: 220px;
        overflow-y: auto;
      }
      .arena-task-item {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        padding: 11px 13px;
        border-radius: 15px;
        background: rgba(255, 255, 255, 0.04);
        border: 1px solid var(--arena-border);
        cursor: pointer;
      }
      .arena-task-item.is-selected,
      .arena-task-item.is-done {
        border-color: var(--accent-primary, #22d3ee);
        background: rgba(6, 182, 212, 0.12);
      }
      .arena-task-item.is-done .arena-task-title {
        text-decoration: line-through;
        opacity: 0.7;
      }
      .arena-task-check {
        width: 20px;
        height: 20px;
        border-radius: 7px;
        border: 2px solid rgba(255, 255, 255, 0.28);
        display: flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
        color: #fff;
        font-size: 12px;
        font-weight: 900;
      }
      .arena-task-item.is-selected .arena-task-check,
      .arena-task-item.is-done .arena-task-check {
        background: var(--accent-primary, #06b6d4);
        border-color: var(--accent-primary, #06b6d4);
      }
      .arena-task-pts-tag {
        font-family: 'JetBrains Mono', monospace;
        font-size: 11px;
        font-weight: 800;
        color: #fbbf24;
        background: rgba(251, 191, 36, 0.12);
        padding: 3px 8px;
        border-radius: 8px;
        flex-shrink: 0;
      }

      /* VS Scoreboard & Tug Bar */
      .arena-vs-grid {
        display: grid;
        grid-template-columns: 1fr auto 1fr;
        align-items: center;
        gap: 10px;
      }
      .arena-vs-player {
        display: flex;
        flex-direction: column;
        align-items: center;
        text-align: center;
        gap: 6px;
      }
      .arena-vs-pts {
        font-family: 'JetBrains Mono', monospace;
        font-size: 20px;
        font-weight: 800;
        color: #fbbf24;
      }
      .arena-tug-track {
        height: 10px;
        border-radius: 999px;
        background: rgba(239, 68, 68, 0.35);
        overflow: hidden;
        margin-top: 12px;
      }
      .arena-tug-fill {
        height: 100%;
        width: 50%;
        background: linear-gradient(90deg, var(--accent-primary, #06b6d4), #38bdf8);
        transition: width 0.35s ease;
      }
      .arena-lead-pill {
        display: inline-block;
        padding: 4px 10px;
        border-radius: 999px;
        font-size: 11px;
        font-weight: 800;
        background: rgba(255, 255, 255, 0.08);
        color: var(--arena-muted);
      }
      .arena-lead-pill.is-ahead {
        background: rgba(16, 185, 129, 0.18);
        color: #6ee7b7;
      }
      .arena-lead-pill.is-behind {
        background: rgba(239, 68, 68, 0.18);
        color: #fca5a5;
      }

      /* Fighter Profile & Gamer Avatar Modal (Always High Z-Index Inside Arena) */
      .arena-modal-overlay {
        position: fixed;
        inset: 0;
        z-index: 100180;
        background: rgba(3, 7, 18, 0.82);
        backdrop-filter: blur(12px);
        -webkit-backdrop-filter: blur(12px);
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 16px;
      }
      .arena-modal-sheet {
        width: 100%;
        max-width: 420px;
        max-height: 88dvh;
        overflow-y: auto;
        background: var(--arena-card-strong);
        border: 1px solid var(--arena-border);
        border-radius: 28px;
        padding: 20px;
        box-shadow: 0 24px 60px rgba(0, 0, 0, 0.65);
      }
      .arena-avatar-grid {
        display: grid;
        grid-template-columns: repeat(4, 1fr);
        gap: 10px;
        margin-top: 8px;
      }
      .arena-avatar-option {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 5px;
        padding: 8px 4px;
        border-radius: 16px;
        border: 1.5px solid transparent;
        background: rgba(255, 255, 255, 0.04);
        cursor: pointer;
        color: var(--arena-muted);
        font-size: 10px;
        font-weight: 700;
        text-align: center;
      }
      .arena-avatar-option.is-picked {
        border-color: var(--accent-primary, #22d3ee);
        background: rgba(6, 182, 212, 0.16);
        color: #fff;
      }

      /* Popup Error / Confirm Dialog (Z-Index Above Everything) */
      .arena-popup-backdrop {
        position: fixed;
        inset: 0;
        z-index: 100250;
        background: rgba(2, 6, 23, 0.82);
        backdrop-filter: blur(10px);
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 20px;
      }
      .arena-popup-card {
        width: 100%;
        max-width: 360px;
        background: #0f172a;
        border: 1px solid rgba(255, 255, 255, 0.14);
        border-radius: 26px;
        padding: 22px 20px;
        text-align: center;
        box-shadow: 0 24px 60px rgba(0, 0, 0, 0.7);
        animation: arenaPopIn 0.18s ease-out;
      }
      .arena-popup-badge {
        width: 52px;
        height: 52px;
        border-radius: 18px;
        margin: 0 auto 12px;
        display: flex;
        align-items: center;
        justify-content: center;
      }
      .arena-popup-badge.is-error {
        background: rgba(239, 68, 68, 0.18);
        color: #f87171;
      }
      .arena-popup-badge.is-warn {
        background: rgba(245, 158, 11, 0.18);
        color: #fbbf24;
      }
      .arena-popup-badge.is-info {
        background: rgba(6, 182, 212, 0.18);
        color: #22d3ee;
      }
      .arena-popup-title {
        margin: 0 0 6px;
        font-size: 17px;
        font-weight: 800;
        color: #fff;
      }
      .arena-popup-msg {
        margin: 0 0 18px;
        font-size: 13px;
        line-height: 1.5;
        color: #cbd5e1;
      }
      .arena-popup-actions {
        display: flex;
        gap: 10px;
      }

      /* Live Battle Notification Toast Banner */
      #arenaToastLayer {
        position: fixed;
        top: calc(68px + env(safe-area-inset-top, 0px));
        left: 14px;
        right: 14px;
        z-index: 100200;
        pointer-events: none;
        display: flex;
        justify-content: center;
      }
      .arena-notif-banner {
        pointer-events: auto;
        width: 100%;
        max-width: 440px;
        display: flex;
        align-items: center;
        gap: 12px;
        padding: 12px 14px;
        border-radius: 18px;
        background: rgba(15, 23, 42, 0.96);
        border: 1px solid var(--accent-primary, #22d3ee);
        box-shadow: 0 14px 34px rgba(0, 0, 0, 0.55);
        cursor: pointer;
        animation: arenaSlideDown 0.22s ease-out;
      }
      .arena-notif-icon {
        width: 36px;
        height: 36px;
        border-radius: 12px;
        background: rgba(6, 182, 212, 0.18);
        color: var(--accent-primary, #22d3ee);
        display: flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
      }
      .arena-notif-title {
        font-size: 13px;
        font-weight: 800;
        color: #fff;
      }
      .arena-notif-body {
        font-size: 12px;
        color: #cbd5e1;
        margin-top: 2px;
      }

      @keyframes arenaPopIn {
        from { opacity: 0; transform: scale(0.92); }
        to { opacity: 1; transform: scale(1); }
      }
      @keyframes arenaSlideDown {
        from { opacity: 0; transform: translateY(-12px); }
        to { opacity: 1; transform: translateY(0); }
      }
    `;
    document.head.appendChild(style);
  }

  function ensureArenaShell() {
    injectArenaStyles();
    let root = document.getElementById('taskoraArenaRoot');
    if (!root) {
      root = document.createElement('div');
      root.id = 'taskoraArenaRoot';
      document.body.appendChild(root);
    }

    // Close host legacy challenge modal if open
    const legacyModal = document.getElementById('challengeModal');
    if (legacyModal) {
      legacyModal.style.display = 'none';
      legacyModal.classList.remove('active', 'open');
    }

    return root;
  }

  function getScreenSubtitle() {
    switch (state.screen) {
      case 'create': return 'New 1v1 Points Battle';
      case 'find': return 'Public Arenas';
      case 'join': return 'Accept Challenge';
      case 'ready': return 'Match Lobby • Waiting';
      case 'active': return 'Live 1v1 Points Battle';
      case 'result': return 'Match Results';
      default: return 'Taskora • 1v1 Points Arena';
    }
  }

  function handleHeaderBack() {
    if (state.profileModalOpen && !state.profileModalRequired) {
      state.profileModalOpen = false;
      renderArena();
      return;
    }

    if (state.screen === 'create' || state.screen === 'find' || state.screen === 'join') {
      state.screen = 'lobby';
      renderArena();
      return;
    }

    if (state.screen === 'ready') {
      showArenaPopup({
        type: 'confirm',
        title: 'Cancel Battle Room?',
        message: 'Leaving now will close this open room and refund your staked points.',
        confirmText: 'Close & Refund',
        cancelText: 'Stay',
        onConfirm: () => cancelOpenRoom()
      });
      return;
    }

    if (state.screen === 'active') {
      showArenaPopup({
        type: 'confirm',
        title: 'Forfeit Active Battle?',
        message: 'Your opponent will automatically win the battle and take the 200% stake.',
        confirmText: 'Forfeit Match',
        cancelText: 'Keep Fighting',
        onConfirm: () => forfeitActiveBattle()
      });
      return;
    }

    if (state.screen === 'result') {
      if (state.activeUnsubscribe) state.activeUnsubscribe();
      state.activeUnsubscribe = null;
      state.activeCode = null;
      state.activeChallenge = null;
      state.screen = 'lobby';
      renderArena();
      return;
    }

    // Exit Focus Arena back to main Taskora app
    closeFocusArena();
  }

  function openFighterProfileEditor(required = false) {
    const prof = state.playerProfile;
    const mainProf = getTaskoraMainProfile();
    state.draftName = (prof && prof.name) || (mainProf.name !== 'Taskora Fighter' ? mainProf.name : 'Player');
    state.draftAvatar = (prof && prof.avatar)
      ? { ...prof.avatar }
      : (mainProf.picture ? { type: 'profile', value: mainProf.picture } : { type: 'gamer', value: 'ninja' });
    state.profileModalRequired = required;
    state.profileModalOpen = true;
    renderArena();
  }

  // ============================================================================
  // 11. SCREEN TEMPLATES
  // ============================================================================
  function renderHeaderHtml() {
    const prof = state.playerProfile;
    const displayName = (prof && prof.name) || 'Fighter';
    const avatarHtml = renderAvatarHtml(prof && prof.avatar, displayName, 26);

    return `
      <header class="arena-header">
        <div class="arena-header-left">
          <button type="button" class="arena-icon-btn" id="arenaBackBtn" aria-label="Back">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
              <line x1="19" y1="12" x2="5" y2="12"></line>
              <polyline points="12 19 5 12 12 5"></polyline>
            </svg>
          </button>
          <div class="arena-header-titles">
            <div class="arena-header-eyebrow">${escapeHtml(getScreenSubtitle())}</div>
            <div class="arena-header-title">Focus Arena</div>
          </div>
        </div>
        <div class="arena-header-right">
          <button type="button" class="arena-header-fighter-pill" id="arenaHeaderProfileBtn" title="Edit Fighter Profile">
            ${avatarHtml}
            <span>${escapeHtml(displayName)}</span>
          </button>
          <button type="button" class="arena-icon-btn" id="arenaNotifBtn" aria-label="Notifications">
            <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"></path>
              <path d="M13.73 21a2 2 0 0 1-3.46 0"></path>
            </svg>
            <span class="arena-notif-badge" id="arenaNotifBadge" style="${state.unreadNotifs > 0 ? 'display:flex;' : 'display:none;'}">${state.unreadNotifs > 9 ? '9+' : state.unreadNotifs}</span>
          </button>
        </div>
      </header>
    `;
  }

  function renderProfileModalHtml() {
    if (!state.profileModalOpen) return '';
    const mainProf = getTaskoraMainProfile();

    return `
      <div class="arena-modal-overlay" id="arenaProfileModalBackdrop">
        <div class="arena-modal-sheet">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:14px;">
            <div>
              <div style="font-size:18px;font-weight:800;color:#fff;">Fighter Profile</div>
              <div style="font-size:12px;color:var(--arena-muted);">Customize your 1v1 arena identity</div>
            </div>
            ${!state.profileModalRequired ? `
              <button type="button" class="arena-icon-btn" id="arenaCloseProfileModal" style="width:34px;height:34px;border-radius:11px;">✕</button>
            ` : ''}
          </div>

          <!-- Live Preview Banner -->
          <div style="display:flex;align-items:center;gap:12px;padding:12px 14px;border-radius:18px;background:rgba(255,255,255,0.05);border:1px solid var(--arena-border);margin-bottom:14px;">
            ${renderAvatarHtml(state.draftAvatar, state.draftName || 'P', 52)}
            <div style="min-width:0;flex:1;">
              <div style="font-size:15px;font-weight:800;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
                ${escapeHtml((state.draftName || 'Player').trim() || 'Player')}
              </div>
              <div style="font-size:11px;color:var(--accent-primary,#22d3ee);font-weight:700;margin-top:2px;">
                ${state.draftAvatar.type === 'profile' ? 'Using Taskora Profile Picture' : 'Gamer Avatar Equipped'}
              </div>
            </div>
          </div>

          <!-- One-Tap Use Same as Taskora Profile Name & Picture -->
          <button type="button" class="arena-btn arena-btn-secondary" id="arenaUseTaskoraProfileBtn" style="margin-bottom:14px;justify-content:space-between;padding:11px 14px;">
            <span style="display:flex;align-items:center;gap:9px;min-width:0;">
              ${renderAvatarHtml(
                mainProf.picture ? { type: 'profile', value: mainProf.picture } : { type: 'initials', value: mainProf.name },
                mainProf.name,
                28
              )}
              <span style="text-align:left;min-width:0;">
                <div style="font-size:12px;font-weight:800;color:#fff;">Use Taskora Profile</div>
                <div style="font-size:11px;color:var(--arena-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
                  ${escapeHtml(mainProf.name)}${mainProf.picture ? ' + Photo' : ' (Name & Initials)'}
                </div>
              </span>
            </span>
            <span style="font-size:11px;font-weight:800;color:var(--accent-primary,#22d3ee);flex-shrink:0;">APPLY</span>
          </button>

          <!-- Fighter Name Input -->
          <label class="arena-label" for="arenaFighterNameInput">Fighter Name</label>
          <input
            type="text"
            id="arenaFighterNameInput"
            class="arena-input"
            maxlength="24"
            value="${escapeHtml(state.draftName)}"
            placeholder="Enter fighter name..."
            style="margin-bottom:14px;"
          />

          <!-- Gamer Avatar Grid -->
          <label class="arena-label">Choose Gamer Avatar</label>
          <div class="arena-avatar-grid">
            ${GAMER_AVATARS.map((g) => {
              const picked = state.draftAvatar.type === 'gamer' && state.draftAvatar.value === g.id;
              return `
                <button type="button" class="arena-avatar-option ${picked ? 'is-picked' : ''}" data-gamer-avatar="${g.id}">
                  ${renderAvatarHtml({ type: 'gamer', value: g.id }, g.label, 42)}
                  <span>${escapeHtml(g.label.split(' ')[1] || g.label)}</span>
                </button>
              `;
            }).join('')}
          </div>

          <div style="margin-top:16px;">
            <button type="button" class="arena-btn arena-btn-primary" id="arenaSaveProfileBtn">
              Save Fighter Profile
            </button>
          </div>
        </div>
      </div>
    `;
  }

  function renderLobbyScreen() {
    const prof = state.playerProfile || { name: 'Player', playerId: 'FTR-NEW', avatar: { type: 'gamer', value: 'ninja' } };
    const pts = getTaskoraPoints();

    return `
      <div class="arena-container">
        <!-- Fighter Card -->
        <div class="arena-card" style="display:flex;align-items:center;justify-content:space-between;gap:12px;">
          <div style="display:flex;align-items:center;gap:12px;min-width:0;">
            ${renderAvatarHtml(prof.avatar, prof.name, 52)}
            <div style="min-width:0;">
              <div style="font-size:16px;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(prof.name)}</div>
              <div style="font-size:12px;color:#fbbf24;font-weight:700;margin-top:2px;">${pts} Taskora PTS Available</div>
            </div>
          </div>
          <button type="button" class="arena-btn arena-btn-secondary" id="arenaLobbyEditProfileBtn" style="width:auto;padding:9px 14px;font-size:12px;">
            Edit Profile
          </button>
        </div>

        <!-- Points Battle Scoring Rules -->
        <div class="arena-card">
          <div style="font-size:13px;font-weight:800;margin-bottom:4px;">Highest Points Wins the Goal Period</div>
          <div style="font-size:12px;color:var(--arena-muted);margin-bottom:12px;">
            Earn battle points from focus minutes and completed tasks before the goal timer ends. Winner takes 200% of the stake!
          </div>
          <div class="arena-rules-strip">
            <div class="arena-rule-chip">
              <div class="arena-rule-val">+${PTS_PER_FOCUS_MINUTE} PTS</div>
              <div class="arena-rule-lbl">Per Focus Min</div>
            </div>
            <div class="arena-rule-chip">
              <div class="arena-rule-val">+${PTS_PER_TASK} PTS</div>
              <div class="arena-rule-lbl">Per Task</div>
            </div>
            <div class="arena-rule-chip">
              <div class="arena-rule-val">+${PTS_PER_MINITASK} PTS</div>
              <div class="arena-rule-lbl">Per Mini-Task</div>
            </div>
          </div>
        </div>

        <!-- Main Actions -->
        <button type="button" class="arena-btn arena-btn-primary" id="arenaGoCreateBtn" style="padding:16px;">
          + Create 1v1 Points Battle
        </button>

        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
          <button type="button" class="arena-btn arena-btn-secondary" id="arenaGoFindBtn">
            Public Rooms (${state.publicRooms.length})
          </button>
          <button type="button" class="arena-btn arena-btn-secondary" id="arenaOpenCodePromptBtn">
            Join by Code
          </button>
        </div>
      </div>
    `;
  }

  function renderTaskPickerHtml(selectedList, listPrefix) {
    const avail = getTaskoraAvailableTasks();
    // Merge any custom quick tasks already in selectedList
    const merged = [...avail];
    selectedList.forEach((sel) => {
      if (!merged.some((m) => m.id === sel.id)) merged.unshift(sel);
    });

    return `
      <div>
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:7px;">
          <label class="arena-label" style="margin:0;">Select Your Battle Tasks (Min 1)</label>
          <span style="font-size:11px;font-weight:800;color:var(--accent-primary,#22d3ee);">${selectedList.length} selected</span>
        </div>

        <!-- Inline Quick Add Battle Task -->
        <div style="display:flex;gap:8px;margin-bottom:10px;">
          <input type="text" id="${listPrefix}QuickTaskInput" class="arena-input" placeholder="Add quick task for this battle..." style="padding:10px 12px;font-size:13px;" />
          <button type="button" class="arena-btn arena-btn-secondary" id="${listPrefix}QuickTaskBtn" style="width:auto;padding:10px 14px;font-size:12px;">Add</button>
        </div>

        <div class="arena-task-list">
          ${merged.length === 0 ? `
            <div style="padding:14px;border-radius:14px;border:1px dashed var(--arena-border);text-align:center;font-size:12px;color:var(--arena-muted);">
              No pending Taskora tasks found. Add a quick battle task above!
            </div>
          ` : merged.map((t) => {
            const isSel = selectedList.some((s) => s.id === t.id);
            const ptsVal = t.isMini ? PTS_PER_MINITASK : PTS_PER_TASK;
            return `
              <div class="arena-task-item ${isSel ? 'is-selected' : ''}" data-pick-task="${escapeHtml(t.id)}" data-pick-prefix="${listPrefix}">
                <div style="display:flex;align-items:center;gap:10px;min-width:0;">
                  <div class="arena-task-check">${isSel ? '✓' : ''}</div>
                  <div style="min-width:0;">
                    <div class="arena-task-title" style="font-size:13px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(t.title)}</div>
                    <div style="font-size:10px;color:var(--arena-muted);">${escapeHtml(t.projectTitle)} • ${t.isMini ? 'Mini-task' : 'Task'}</div>
                  </div>
                </div>
                <span class="arena-task-pts-tag">+${ptsVal} PTS</span>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    `;
  }

  function renderCreateScreen() {
    const goalPresets = [15, 25, 45, 60, 90];
    const stakePresets = [25, 50, 100, 250];

    return `
      <div class="arena-container">
        <div class="arena-card" style="display:flex;flex-direction:column;gap:14px;">
          <div>
            <label class="arena-label" for="arenaCreateTitleInput">Battle Title</label>
            <input type="text" id="arenaCreateTitleInput" class="arena-input" maxlength="60" value="${escapeHtml(state.createTitle)}" placeholder="e.g. Deep Work Sprint" />
          </div>

          <div>
            <label class="arena-label">Goal Period (Battle Duration)</label>
            <div class="arena-chip-row">
              ${goalPresets.map((m) => `
                <button type="button" class="arena-chip ${Number(state.createGoalMinutes) === m ? 'is-active' : ''}" data-goal-min="${m}">${m} min</button>
              `).join('')}
            </div>
          </div>

          <div>
            <label class="arena-label">Point Stake (Winner Takes 200%)</label>
            <div class="arena-chip-row">
              ${stakePresets.map((s) => `
                <button type="button" class="arena-chip ${Number(state.createStake) === s ? 'is-active' : ''}" data-stake-val="${s}">${s} PTS</button>
              `).join('')}
            </div>
          </div>

          <div>
            <label class="arena-label">Match Visibility</label>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
              <button type="button" class="arena-chip ${state.createVisibility === 'public' ? 'is-active' : ''}" data-vis-val="public" style="padding:11px;">Public Arena</button>
              <button type="button" class="arena-chip ${state.createVisibility === 'private' ? 'is-active' : ''}" data-vis-val="private" style="padding:11px;">Private Code</button>
            </div>
          </div>

          ${renderTaskPickerHtml(state.createSelectedTasks, 'create')}

          <button type="button" class="arena-btn arena-btn-primary" id="arenaSubmitCreateBtn" style="margin-top:4px;">
            Stake ${state.createStake} PTS & Create Battle
          </button>
        </div>
      </div>
    `;
  }

  function renderFindScreen() {
    return `
      <div class="arena-container">
        <div class="arena-card">
          <label class="arena-label" for="arenaDirectCodeInput">Have a Friend's Code?</label>
          <div style="display:flex;gap:8px;">
            <input type="text" id="arenaDirectCodeInput" class="arena-input" maxlength="8" value="${escapeHtml(state.joinCodeInput)}" placeholder="ABC123" style="text-transform:uppercase;font-family:'JetBrains Mono',monospace;" />
            <button type="button" class="arena-btn arena-btn-primary" id="arenaLookupCodeBtn" style="width:auto;padding:0 18px;">Find</button>
          </div>
        </div>

        <div style="font-size:12px;font-weight:800;color:var(--arena-muted);letter-spacing:0.05em;text-transform:uppercase;padding:0 4px;">
          Open Public Battles (${state.publicRooms.length})
        </div>

        ${state.publicRooms.length === 0 ? `
          <div class="arena-card" style="text-align:center;padding:28px 18px;">
            <div style="font-size:14px;font-weight:700;margin-bottom:4px;">No Open Public Battles Right Now</div>
            <div style="font-size:12px;color:var(--arena-muted);margin-bottom:14px;">Create a public battle and let challengers join you!</div>
            <button type="button" class="arena-btn arena-btn-primary" id="arenaEmptyCreateBtn">Create Public Battle</button>
          </div>
        ` : state.publicRooms.map((r) => `
          <div class="arena-card" style="display:flex;align-items:center;justify-content:space-between;gap:12px;">
            <div style="display:flex;align-items:center;gap:11px;min-width:0;">
              ${renderAvatarHtml(r.creatorAvatar, r.creatorName || 'Host', 44)}
              <div style="min-width:0;">
                <div style="font-size:14px;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(r.title || 'Focus Duel')}</div>
                <div style="font-size:12px;color:var(--arena-muted);margin-top:2px;">
                  by ${escapeHtml(r.creatorName || 'Player')} • ${r.goalMinutes || 25}m • <span style="color:#fbbf24;font-weight:700;">${r.stake || 50} PTS</span>
                </div>
              </div>
            </div>
            <button type="button" class="arena-btn arena-btn-primary" data-join-public="${escapeHtml(r.code)}" style="width:auto;padding:10px 15px;font-size:12px;">
              Join
            </button>
          </div>
        `).join('')}
      </div>
    `;
  }

  function renderJoinScreen() {
    const r = state.pendingJoinRoom;
    if (!r) return renderFindScreen();
    const creator = (r.members && r.members[r.createdBy]) || { name: 'Challenger', avatar: { type: 'gamer', value: 'wolf' } };

    return `
      <div class="arena-container">
        <div class="arena-card" style="display:flex;align-items:center;gap:12px;">
          ${renderAvatarHtml(creator.avatar, creator.name, 50)}
          <div>
            <div style="font-size:11px;font-weight:800;color:var(--accent-primary,#22d3ee);text-transform:uppercase;">Room #${escapeHtml(r.code)}</div>
            <div style="font-size:16px;font-weight:800;">${escapeHtml(r.title)}</div>
            <div style="font-size:12px;color:var(--arena-muted);margin-top:2px;">
              Host: ${escapeHtml(creator.name)} • ${r.goalMinutes}m Goal • <span style="color:#fbbf24;font-weight:700;">${r.stake} PTS Stake</span>
            </div>
          </div>
        </div>

        <div class="arena-card" style="display:flex;flex-direction:column;gap:14px;">
          ${renderTaskPickerHtml(state.joinSelectedTasks, 'join')}

          <button type="button" class="arena-btn arena-btn-primary" id="arenaConfirmJoinBtn">
            Stake ${r.stake} PTS & Enter Battle
          </button>
        </div>
      </div>
    `;
  }

  function renderReadyScreen() {
    const ch = state.activeChallenge;
    if (!ch) return renderLobbyScreen();
    const me = (ch.members && ch.members[state.uid]) || state.playerProfile;

    return `
      <div class="arena-container">
        <div class="arena-card" style="text-align:center;padding:26px 18px;">
          <div style="font-size:11px;font-weight:800;letter-spacing:0.08em;color:var(--accent-primary,#22d3ee);text-transform:uppercase;margin-bottom:6px;">
            Waiting for Challenger
          </div>
          <div style="font-size:18px;font-weight:800;margin-bottom:14px;">${escapeHtml(ch.title)}</div>

          <div style="display:inline-flex;align-items:center;gap:10px;padding:12px 20px;border-radius:18px;background:rgba(255,255,255,0.06);border:1px dashed var(--accent-primary,#22d3ee);margin-bottom:14px;">
            <span style="font-family:'JetBrains Mono',monospace;font-size:24px;font-weight:800;letter-spacing:0.14em;color:#fff;">
              ${escapeHtml(ch.code)}
            </span>
            <button type="button" class="arena-btn arena-btn-secondary" id="arenaCopyCodeBtn" style="width:auto;padding:7px 12px;font-size:12px;">
              Copy
            </button>
          </div>

          <div style="font-size:12px;color:var(--arena-muted);margin-bottom:18px;">
            ${ch.goalMinutes} min Goal Period • <span style="color:#fbbf24;font-weight:700;">${ch.stake} PTS Stake</span> • Winner takes ${Number(ch.stake) * 2} PTS
          </div>

          <div style="display:flex;align-items:center;justify-content:center;gap:16px;margin-bottom:20px;">
            <div style="text-align:center;">
              ${renderAvatarHtml(me && me.avatar, (me && me.name) || 'You', 52)}
              <div style="font-size:12px;font-weight:700;margin-top:6px;">${escapeHtml((me && me.name) || 'You')}</div>
            </div>
            <div style="font-weight:900;color:var(--arena-muted);">VS</div>
            <div style="text-align:center;">
              <div style="width:52px;height:52px;border-radius:17px;border:2px dashed var(--arena-border);display:flex;align-items:center;justify-content:center;color:var(--arena-muted);font-weight:800;">?</div>
              <div style="font-size:12px;color:var(--arena-muted);margin-top:6px;">Opponent</div>
            </div>
          </div>

          <button type="button" class="arena-btn arena-btn-danger" id="arenaCancelRoomBtn">
            Cancel Room & Refund ${ch.stake} PTS
          </button>
        </div>
      </div>
    `;
  }

  function renderActiveBattleScreen() {
    const ch = state.activeChallenge;
    if (!ch) return renderLobbyScreen();

    const members = ch.members || {};
    const me = members[state.uid] || state.playerProfile || { name: 'You' };
    const oppUid = Object.keys(members).find((id) => id !== state.uid);
    const opp = (oppUid && members[oppUid]) || { name: 'Opponent', battlePoints: 0 };

    const myScore = computeMemberScore(state.localFocusSeconds, state.localTasks);
    const oppPts = Number(opp.battlePoints) || 0;

    const goalMs = (Number(ch.goalMinutes) || 25) * 60 * 1000;
    const startedAt = Number(ch.startedAt) || Date.now();
    const endsAt = Number(ch.endsAt) || (startedAt + goalMs);
    const remSec = Math.max(0, Math.ceil((endsAt - Date.now()) / 1000));

    return `
      <div class="arena-container">
        <!-- Goal Period Countdown Banner -->
        <div class="arena-card" style="padding:14px 16px;display:flex;align-items:center;justify-content:space-between;">
          <div>
            <div style="font-size:11px;font-weight:800;color:var(--arena-muted);text-transform:uppercase;">Goal Period Remaining</div>
            <div id="arenaGoalCountdown" style="font-family:'JetBrains Mono',monospace;font-size:22px;font-weight:800;color:#fff;margin-top:2px;">
              ${formatDuration(remSec)}
            </div>
          </div>
          <div style="text-align:right;">
            <span id="arenaLeadBadge" class="arena-lead-pill">TIED SCORE</span>
            <div style="font-size:11px;color:#fbbf24;font-weight:700;margin-top:4px;">Prize: ${Number(ch.stake) * 2} PTS</div>
          </div>
        </div>

        <!-- Live VS Points Scoreboard -->
        <div class="arena-card">
          <div class="arena-vs-grid">
            <div class="arena-vs-player">
              ${renderAvatarHtml(me.avatar, me.name, 48)}
              <div style="font-size:13px;font-weight:800;max-width:110px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(me.name)}</div>
              <div class="arena-vs-pts" id="arenaMyLivePts">${myScore.battlePoints} PTS</div>
              <div id="arenaMyLiveSub" style="font-size:11px;color:var(--arena-muted);">${myScore.focusMinutes}m focus • ${myScore.tasksDone + myScore.miniTasksDone} tasks</div>
            </div>

            <div style="font-weight:900;font-size:13px;color:var(--arena-muted);">VS</div>

            <div class="arena-vs-player">
              ${renderAvatarHtml(opp.avatar, opp.name, 48)}
              <div style="font-size:13px;font-weight:800;max-width:110px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(opp.name)}</div>
              <div class="arena-vs-pts" id="arenaOppLivePts">${oppPts} PTS</div>
              <div id="arenaOppLiveSub" style="font-size:11px;color:var(--arena-muted);">${Number(opp.focusMinutes) || 0}m focus • ${(Number(opp.tasksDone) || 0) + (Number(opp.miniTasksDone) || 0)} tasks</div>
            </div>
          </div>

          <div class="arena-tug-track">
            <div class="arena-tug-fill" id="arenaTugFill"></div>
          </div>
        </div>

        <!-- Focus Timer Controls (+10 PTS / min) -->
        <div class="arena-card" style="text-align:center;">
          <div style="font-size:11px;font-weight:800;color:var(--accent-primary,#22d3ee);text-transform:uppercase;">
            Your Focus Time (+${PTS_PER_FOCUS_MINUTE} PTS / Min)
          </div>
          <div id="arenaMyFocusClock" style="font-family:'JetBrains Mono',monospace;font-size:36px;font-weight:800;margin:8px 0 14px;">
            ${formatDuration(state.localFocusSeconds)}
          </div>
          <button type="button" class="arena-btn ${state.timerRunning ? 'arena-btn-secondary' : 'arena-btn-primary'}" id="arenaToggleTimerBtn">
            ${state.timerRunning ? 'Pause Focus Timer' : 'Resume Focus Timer'}
          </button>
        </div>

        <!-- Interactive Battle Tasks (+50 PTS Task / +25 PTS Mini-Task) -->
        <div class="arena-card">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;">
            <div style="font-size:13px;font-weight:800;">Your Battle Tasks</div>
            <div style="font-size:11px;color:#fbbf24;font-weight:700;">Tap to Complete</div>
          </div>

          <div class="arena-task-list">
            ${state.localTasks.map((t) => {
              const ptsVal = t.isMini ? PTS_PER_MINITASK : PTS_PER_TASK;
              return `
                <div class="arena-task-item ${t.done ? 'is-done' : ''}" data-toggle-battle-task="${escapeHtml(t.id)}">
                  <div style="display:flex;align-items:center;gap:10px;min-width:0;">
                    <div class="arena-task-check">${t.done ? '✓' : ''}</div>
                    <div style="min-width:0;">
                      <div class="arena-task-title" style="font-size:13px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(t.title)}</div>
                      <div style="font-size:10px;color:var(--arena-muted);">${t.isMini ? 'Mini-Task' : 'Task'}</div>
                    </div>
                  </div>
                  <span class="arena-task-pts-tag">${t.done ? 'EARNED' : `+${ptsVal} PTS`}</span>
                </div>
              `;
            }).join('')}
          </div>
        </div>
      </div>
    `;
  }

  function renderResultScreen() {
    const ch = state.activeChallenge;
    if (!ch) return renderLobbyScreen();

    const members = ch.members || {};
    const me = members[state.uid] || {};
    const oppUid = Object.keys(members).find((id) => id !== state.uid);
    const opp = (oppUid && members[oppUid]) || {};

    const myPts = Number(me.battlePoints) || 0;
    const oppPts = Number(opp.battlePoints) || 0;
    const stake = Number(ch.stake) || 0;

    const isDraw = ch.status === 'draw';
    const isWinner = !isDraw && ch.winnerUid === state.uid;

    const headline = isDraw ? 'Match Tied!' : (isWinner ? 'Victory!' : 'Defeat');
    const subline = isDraw
      ? `Both fighters scored ${myPts} PTS. Your ${stake} PTS stake was refunded.`
      : isWinner
        ? `You outscored ${opp.name || 'your opponent'} and won +${stake * 2} PTS!`
        : `${opp.name || 'Opponent'} finished with higher points in the goal period.`;

    return `
      <div class="arena-container">
        <div class="arena-card" style="text-align:center;padding:26px 18px;">
          <div style="font-size:28px;font-weight:900;color:${isWinner ? '#34d399' : (isDraw ? '#fbbf24' : '#f87171')};margin-bottom:6px;">
            ${headline}
          </div>
          <div style="font-size:13px;color:var(--arena-muted);margin-bottom:20px;">${escapeHtml(subline)}</div>

          <div class="arena-vs-grid" style="margin-bottom:20px;">
            <div class="arena-vs-player">
              ${renderAvatarHtml(me.avatar, me.name || 'You', 54)}
              <div style="font-size:13px;font-weight:800;">${escapeHtml(me.name || 'You')}</div>
              <div class="arena-vs-pts">${myPts} PTS</div>
            </div>
            <div style="font-weight:900;color:var(--arena-muted);">FINAL</div>
            <div class="arena-vs-player">
              ${renderAvatarHtml(opp.avatar, opp.name || 'Opponent', 54)}
              <div style="font-size:13px;font-weight:800;">${escapeHtml(opp.name || 'Opponent')}</div>
              <div class="arena-vs-pts">${oppPts} PTS</div>
            </div>
          </div>

          <button type="button" class="arena-btn arena-btn-primary" id="arenaBackToLobbyBtn">
            Back to Arena Lobby
          </button>
        </div>
      </div>
    `;
  }

  // ============================================================================
  // 12. MASTER RENDER & EVENT BINDING
  // ============================================================================
  function renderArena() {
    const root = ensureArenaShell();

    let bodyHtml = '';
    switch (state.screen) {
      case 'create': bodyHtml = renderCreateScreen(); break;
      case 'find': bodyHtml = renderFindScreen(); break;
      case 'join': bodyHtml = renderJoinScreen(); break;
      case 'ready': bodyHtml = renderReadyScreen(); break;
      case 'active': bodyHtml = renderActiveBattleScreen(); break;
      case 'result': bodyHtml = renderResultScreen(); break;
      default: bodyHtml = renderLobbyScreen(); break;
    }

    root.innerHTML = `
      ${renderHeaderHtml()}
      <main class="arena-body">
        ${bodyHtml}
      </main>
      ${renderProfileModalHtml()}
      <div id="arenaToastLayer"></div>
      <div id="arenaPopupLayer"></div>
    `;

    bindArenaEvents();
    if (state.screen === 'active') updateLiveBattleDom();
  }

  function bindArenaEvents() {
    // Persistent Header Buttons
    const backBtn = document.getElementById('arenaBackBtn');
    if (backBtn) backBtn.onclick = handleHeaderBack;

    const headerProfileBtn = document.getElementById('arenaHeaderProfileBtn');
    if (headerProfileBtn) headerProfileBtn.onclick = () => openFighterProfileEditor(false);

    const notifBtn = document.getElementById('arenaNotifBtn');
    if (notifBtn) notifBtn.onclick = openTaskoraNotifications;

    // Profile Modal Events
    const closeProfBtn = document.getElementById('arenaCloseProfileModal');
    if (closeProfBtn) {
      closeProfBtn.onclick = () => {
        state.profileModalOpen = false;
        renderArena();
      };
    }

    const nameInput = document.getElementById('arenaFighterNameInput');
    if (nameInput) {
      nameInput.oninput = (e) => {
        state.draftName = e.target.value;
      };
    }

    const useMainProfBtn = document.getElementById('arenaUseTaskoraProfileBtn');
    if (useMainProfBtn) {
      useMainProfBtn.onclick = () => {
        const mainProf = getTaskoraMainProfile();
        state.draftName = mainProf.name;
        state.draftAvatar = mainProf.picture
          ? { type: 'profile', value: mainProf.picture }
          : { type: 'initials', value: mainProf.name };
        renderArena();
      };
    }

    document.querySelectorAll('[data-gamer-avatar]').forEach((btn) => {
      btn.onclick = () => {
        state.draftAvatar = { type: 'gamer', value: btn.getAttribute('data-gamer-avatar') };
        renderArena();
      };
    });

    const saveProfBtn = document.getElementById('arenaSaveProfileBtn');
    if (saveProfBtn) saveProfBtn.onclick = saveFighterProfile;

    // Lobby Buttons
    const lobbyEditBtn = document.getElementById('arenaLobbyEditProfileBtn');
    if (lobbyEditBtn) lobbyEditBtn.onclick = () => openFighterProfileEditor(false);

    const goCreateBtn = document.getElementById('arenaGoCreateBtn');
    if (goCreateBtn) {
      goCreateBtn.onclick = () => {
        if (state.createSelectedTasks.length === 0) {
          const avail = getTaskoraAvailableTasks();
          if (avail.length > 0) state.createSelectedTasks = [avail[0]];
        }
        state.screen = 'create';
        renderArena();
      };
    }

    const goFindBtn = document.getElementById('arenaGoFindBtn');
    if (goFindBtn) {
      goFindBtn.onclick = () => {
        state.screen = 'find';
        renderArena();
      };
    }

    const openCodeBtn = document.getElementById('arenaOpenCodePromptBtn');
    if (openCodeBtn) {
      openCodeBtn.onclick = () => {
        state.screen = 'find';
        renderArena();
        setTimeout(() => {
          const inp = document.getElementById('arenaDirectCodeInput');
          if (inp) inp.focus();
        }, 50);
      };
    }

    // Create Screen Events
    const createTitleInp = document.getElementById('arenaCreateTitleInput');
    if (createTitleInp) {
      createTitleInp.oninput = (e) => {
        state.createTitle = e.target.value;
      };
    }

    document.querySelectorAll('[data-goal-min]').forEach((chip) => {
      chip.onclick = () => {
        state.createGoalMinutes = parseInt(chip.getAttribute('data-goal-min'), 10) || 25;
        renderArena();
      };
    });

    document.querySelectorAll('[data-stake-val]').forEach((chip) => {
      chip.onclick = () => {
        state.createStake = parseInt(chip.getAttribute('data-stake-val'), 10) || 50;
        renderArena();
      };
    });

    document.querySelectorAll('[data-vis-val]').forEach((chip) => {
      chip.onclick = () => {
        state.createVisibility = chip.getAttribute('data-vis-val') || 'public';
        renderArena();
      };
    });

    // Task Picker Toggle & Quick Add (Create & Join)
    document.querySelectorAll('[data-pick-task]').forEach((row) => {
      row.onclick = () => {
        const tid = row.getAttribute('data-pick-task');
        const prefix = row.getAttribute('data-pick-prefix');
        const targetList = prefix === 'join' ? state.joinSelectedTasks : state.createSelectedTasks;
        const idx = targetList.findIndex((t) => t.id === tid);

        if (idx >= 0) {
          targetList.splice(idx, 1);
        } else {
          const avail = getTaskoraAvailableTasks();
          const found = avail.find((a) => a.id === tid);
          if (found) targetList.push({ ...found });
        }
        renderArena();
      };
    });

    ['create', 'join'].forEach((prefix) => {
      const addBtn = document.getElementById(`${prefix}QuickTaskBtn`);
      const addInp = document.getElementById(`${prefix}QuickTaskInput`);
      if (addBtn && addInp) {
        addBtn.onclick = () => {
          const txt = addInp.value.trim();
          if (!txt) {
            showArenaPopup({
              type: 'error',
              title: 'Empty Task Name',
              message: 'Type a task title first before tapping Add.'
            });
            return;
          }
          const newTask = {
            id: `quick_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
            title: txt.slice(0, 80),
            isMini: false,
            projectId: 'arena_quick',
            projectTitle: 'Arena Quick Task',
            done: false
          };
          if (prefix === 'join') state.joinSelectedTasks.push(newTask);
          else state.createSelectedTasks.push(newTask);
          renderArena();
        };
      }
    });

    const submitCreateBtn = document.getElementById('arenaSubmitCreateBtn');
    if (submitCreateBtn) submitCreateBtn.onclick = handleCreateBattle;

    // Find & Join Events
    const directCodeInp = document.getElementById('arenaDirectCodeInput');
    if (directCodeInp) {
      directCodeInp.oninput = (e) => {
        state.joinCodeInput = e.target.value.toUpperCase();
      };
    }

    const lookupBtn = document.getElementById('arenaLookupCodeBtn');
    if (lookupBtn) {
      lookupBtn.onclick = () => lookupAndPrepareJoin(state.joinCodeInput);
    }

    const emptyCreateBtn = document.getElementById('arenaEmptyCreateBtn');
    if (emptyCreateBtn) {
      emptyCreateBtn.onclick = () => {
        state.screen = 'create';
        renderArena();
      };
    }

    document.querySelectorAll('[data-join-public]').forEach((btn) => {
      btn.onclick = () => lookupAndPrepareJoin(btn.getAttribute('data-join-public'));
    });

    const confirmJoinBtn = document.getElementById('arenaConfirmJoinBtn');
    if (confirmJoinBtn) confirmJoinBtn.onclick = confirmJoinBattle;

    // Ready Screen Events
    const copyCodeBtn = document.getElementById('arenaCopyCodeBtn');
    if (copyCodeBtn && state.activeChallenge) {
      copyCodeBtn.onclick = async () => {
        try {
          await navigator.clipboard.writeText(state.activeChallenge.code);
          showLiveNotificationBanner('Battle Code Copied', `Share ${state.activeChallenge.code} with your friend!`);
        } catch (_) {}
      };
    }

    const cancelRoomBtn = document.getElementById('arenaCancelRoomBtn');
    if (cancelRoomBtn) cancelRoomBtn.onclick = handleHeaderBack;

    // Active Battle Events
    const toggleTimerBtn = document.getElementById('arenaToggleTimerBtn');
    if (toggleTimerBtn) {
      toggleTimerBtn.onclick = () => {
        state.timerRunning = !state.timerRunning;
        state.timerLastTickMs = Date.now();
        syncMyBattleProgress(true);
        renderArena();
      };
    }

    document.querySelectorAll('[data-toggle-battle-task]').forEach((row) => {
      row.onclick = () => {
        const tid = row.getAttribute('data-toggle-battle-task');
        const task = state.localTasks.find((t) => t.id === tid);
        if (!task) return;
        task.done = !task.done;
        syncMyBattleProgress(true);
        renderArena();
      };
    });

    // Result Screen Events
    const backLobbyBtn = document.getElementById('arenaBackToLobbyBtn');
    if (backLobbyBtn) {
      backLobbyBtn.onclick = () => {
        if (state.activeUnsubscribe) state.activeUnsubscribe();
        state.activeUnsubscribe = null;
        state.activeCode = null;
        state.activeChallenge = null;
        state.screen = 'lobby';
        renderArena();
      };
    }
  }

  // ============================================================================
  // 13. OPEN / CLOSE & FIRST-CLICK LEGACY INTERCEPTION
  // ============================================================================
  function openFocusArena() {
    const root = ensureArenaShell();
    root.classList.add('is-open');
    subscribeToPublicRooms();
    startArenaTicker();
    renderArena();
  }

  function closeFocusArena() {
    const root = document.getElementById('taskoraArenaRoot');
    if (root) root.classList.remove('is-open');

    const legacyModal = document.getElementById('challengeModal');
    if (legacyModal) {
      legacyModal.style.display = 'none';
      legacyModal.classList.remove('active', 'open');
    }
  }

  // Expose public entrypoints on window
  window.openFocusArena = openFocusArena;
  window.openChallenges = openFocusArena;
  window.taskoraOpenChallengeArena = openFocusArena;
  window.taskoraExitChallengeToMain = closeFocusArena;

  // Intercept any click on Taskora's Challenge navigation button before legacy handlers run
  document.addEventListener(
    'click',
    (e) => {
      const target = e.target && e.target.closest
        ? e.target.closest('[onclick*="openChallenges"], #challengeNavBtn, #navChallengeBtn, [data-tab="challenge"]')
        : null;
      if (target) {
        e.preventDefault();
        e.stopPropagation();
        openFocusArena();
      }
    },
    true
  );

  // Immediately take over if user already tapped Challenge while ES module was loading
  const existingLegacy = document.getElementById('challengeModal');
  if (
    existingLegacy &&
    (existingLegacy.style.display === 'flex' ||
      existingLegacy.style.display === 'block' ||
      existingLegacy.classList.contains('active') ||
      existingLegacy.classList.contains('open'))
  ) {
    openFocusArena();
  }

  initFirebaseBackend();
})();