import { getApp } from "https://www.gstatic.com/firebasejs/13.3.0/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/13.3.0/firebase-auth.js";
import { getDatabase, ref, get, set, update, onValue, runTransaction, remove } from "https://www.gstatic.com/firebasejs/13.3.0/firebase-database.js";
(function(){
 const app=getApp(), auth=getAuth(app), db=getDatabase(app);
 let uid=null, allChallenges={}, publicChallenges={}, activeCode='', ticker=null, resultShownCode=''; window.taskoraFullHistory=false; const stakePending=new Set();
 const myCodes=new Set(); try{JSON.parse(localStorage.getItem('taskora_challenge_codes')||'[]').forEach(c=>myCodes.add(c));}catch(e){}
 const listeners={};
 function showError(msg){console.warn('[Taskora challenge]',msg);const st=$('challengeStatus');if(st)st.textContent=msg;}
 function permHint(e){const m=String(e&&e.message||e);return /permission[_ ]denied/i.test(m)?m+' - your Firebase Realtime Database rules block this action. Publish the Taskora rules (see Taskora_Firebase_Checklist.md).':m;}
 function remember(code){myCodes.add(code);try{localStorage.setItem('taskora_challenge_codes',JSON.stringify([...myCodes]));}catch(e){}}
 async function indexCode(code){remember(code);try{await set(ref(db,'users/'+uid+'/challengeCodes/'+code),true);}catch(e){console.warn('Challenge index not saved:',permHint(e));}}
 /* One listener per challenge code. Resolves after the FIRST server answer, so transactions always start from real data. */
 function watchCode(code){
   if(listeners[code])return listeners[code].ready;
   let done;const ready=new Promise(r=>{done=r;});
   const unsub=onValue(ref(db,'challenges/'+code),snap=>{
     const ch=snap.val();
     if(ch){const previousStatus=allChallenges[code]?.status;ch.code=code;allChallenges[code]=ch;if(ch.status==='active'&&previousStatus==='ready'){activeCode=code;}if(ch.status==='ready'){payMyStake(code,ch);if(Object.keys(ch.members||{}).length===2&&Object.values(ch.members||{}).every(m=>m.stakePaid===true))autoStartReadyChallenge(code);}if(ch.status!=='open')remove(ref(db,'publicChallenges/'+code)).catch(()=>{});if(ch.status==='active')finishIfDeadline(ch);applySettlement(ch);if(ch.status==='cancelled')refundCancelledStake(code,ch);}
     else delete allChallenges[code];
     done(!!ch);render();
   },err=>{showError('Cannot read challenge '+code+': '+permHint(err));done(false);});
   listeners[code]={unsub,ready};
   return ready;
 }
 function unwatchCode(code){if(listeners[code]){try{listeners[code].unsub();}catch(e){}delete listeners[code];}delete allChallenges[code];}
 const $=id=>document.getElementById(id), safe=v=>String(v||'Player').trim().slice(0,24)||'Player';
 const state=()=>window.taskoraGetAppState?window.taskoraGetAppState():null;
 const save=()=>{if(typeof window.saveStateToStorage==='function')window.saveStateToStorage();};
 const points=()=>Number(state()?.profile?.totalPoints||0);
 function changePoints(delta){const s=state();if(!s||!s.profile)throw Error('Taskora profile is not ready');const before=points();s.profile.totalPoints=Math.max(0,before+delta);const actual=s.profile.totalPoints-before;save();if(actual&&typeof window.taskoraLogChallengePoints==='function')window.taskoraLogChallengePoints(actual,'Focus Battle',actual>0?'Challenge reward claimed':'Challenge stake paid');}
 async function applySettlement(ch){ /* Reward is paid only after the winner presses CLAIM REWARD. */ }
 function elapsed(m){let n=Number(m?.elapsedMs||0);if(m?.runningSince)n+=Math.max(0,Date.now()-Number(m.runningSince));return n;}
 function fmt(ms){let sec=Math.floor(ms/1000),h=Math.floor(sec/3600),m=Math.floor(sec%3600/60),s=sec%60;return (h?String(h).padStart(2,'0')+':':'')+String(m).padStart(2,'0')+':'+String(s).padStart(2,'0');}
 async function finishIfDeadline(ch){if(ch.status!=='active'||Date.now()<Number(ch.endsAt))return;await runTransaction(ref(db,'challenges/'+ch.code),cur=>{if(!cur||cur.status!=='active'||Date.now()<Number(cur.endsAt))return;cur.status='failed';cur.endedAt=Date.now();cur.failureReason='deadline';return cur;});}
 function render(){
 const box=$('challengeLiveContent');if(!box)return;
 const entry=$('challengeEntryPanel');if(entry)entry.classList.toggle('hidden',!!(activeCode&&allChallenges[activeCode]));
 const mine=Object.entries(allChallenges).filter(([c,v])=>v&&!v.archived&&(v.createdBy===uid||(v.members&&v.members[uid]))&&!['completed','failed','cancelled'].includes(v.status)).sort((a,b)=>(b[1].createdAt||0)-(a[1].createdAt||0));
 const history=Object.entries(allChallenges).filter(([c,v])=>v&&(v.createdBy===uid||(v.members&&v.members[uid]))&&(['completed','failed','cancelled'].includes(v.status)||v.archived)).sort((a,b)=>(b[1].endedAt||b[1].createdAt||0)-(a[1].endedAt||a[1].createdAt||0));
 let html='';
 if(activeCode&&allChallenges[activeCode]){
  const ch=allChallenges[activeCode],members=Object.values(ch.members||{}),me=ch.members?.[uid],opp=members.find(m=>m.uid!==uid);
  const mineMs=elapsed(me),oppMs=elapsed(opp),goal=Number(ch.goalMinutes??ch.goal??60)*60000,stakeValue=Number(ch.stake??ch.stakePoints??ch.points??ch.betPoints??0),deadline=Number(ch.endsAt||0),canRun=ch.status==='active'&&me&&!ch.winnerUid;
  const pct=Math.min(100,Math.round(mineMs/Math.max(1,goal)*100)),oppPct=Math.min(100,Math.round(oppMs/Math.max(1,goal)*100));
  const app=state();const phase=app?.focusTimer&&app?.battlePomodoroTask&&app.focusTimer.taskId===app.battlePomodoroTask.id?app.focusTimer.phase:'work';
  const phaseName=phase==='short'?'SHORT BREAK':phase==='long'?'LONG BREAK':'POMODORO FOCUS';
  const status=ch.status==='open'?'WAITING FOR OPPONENT':ch.status==='ready'?'FIGHTERS READY':ch.status==='active'?'BATTLE IN PROGRESS':ch.status==='completed'?'BATTLE COMPLETE':ch.status==='cancelled'?'CANCELLED':'TIME EXPIRED';
  html+=`<div class="battle-hub ch-in">
   <div class="flex items-center justify-between"><button class="text-[11px] font-bold text-amber-300" onclick="taskoraBackToChallengeList()"><i class="fa-solid fa-chevron-left mr-1"></i> BATTLE LOBBY</button><span class="battle-status-pill">${status}</span></div>
   <div class="text-center pt-5 pb-4"><div class="text-[9px] font-black tracking-[.32em] text-amber-300">TASKORA ARENA · MATCH ${esc(activeCode)}</div><div class="text-2xl font-black text-white mt-2">${esc(ch.title||'FOCUS BATTLE')}</div><div class="text-[10px] text-slate-400 mt-1">FIRST FIGHTER TO COMPLETE THE FOCUS GOAL WINS</div></div>
   <div class="battle-fighters"><div class="battle-fighter"><div class="battle-fighter-avatar profile-avatar"><i class="fa-solid fa-user"></i><span>${esc((me?.name||'YOU').slice(0,1).toUpperCase())}</span></div><div class="text-xs font-black text-white truncate">${esc(me?.name||'You')}</div><div class="battle-player-tag you-tag"><i class="fa-solid fa-shield-halved"></i> YOU</div><div class="battle-progress"><span style="width:${pct}%"></span></div><div class="battle-progress-label"><b>${pct}%</b><span>${fmt(mineMs)}</span></div></div><div class="battle-versus"><span>VS</span></div><div class="battle-fighter"><div class="battle-fighter-avatar rival profile-avatar"><i class="fa-solid fa-user"></i><span>${esc((opp?.name||'?').slice(0,1).toUpperCase())}</span></div><div class="text-xs font-black text-white truncate">${esc(opp?.name||'Waiting for rival')}</div><div class="battle-player-tag rival-tag"><i class="fa-solid fa-crosshairs"></i> RIVAL</div><div class="battle-progress rival"><span style="width:${oppPct}%"></span></div><div class="battle-progress-label"><b>${oppPct}%</b><span>${fmt(oppMs)}</span></div></div></div>
   <div class="battle-stat-grid"><div><small>FOCUS GOAL</small><b>${fmt(goal)}</b></div><div><small>PRIZE POOL</small><b class="text-amber-300">${stakeValue*2} PTS</b></div><div><small>DEADLINE</small><b>${deadline?fmt(Math.max(0,deadline-Date.now())):'--'}</b></div></div>
   ${ch.status==='open'?`<div class="battle-wait-card"><div class="waiting-orbit"><span class="waiting-dot"></span><div class="waiting-core"><i class="fa-solid fa-user-clock"></i></div></div><div class="font-black text-white text-sm tracking-wide">WAITING FOR OPPONENT</div><p class="text-[10px] text-slate-300 mt-2 leading-relaxed">Your battle is live in the public arena. A challenger can join at any moment.</p><div class="mt-4 flex items-center justify-center gap-2 text-[9px] font-black tracking-[.18em] text-amber-300"><span class="ch-live-dot"></span> SEARCHING FOR A RIVAL</div></div>${ch.createdBy===uid?`<button class="battle-secondary-btn mt-3 border border-rose-400/30 text-rose-300" onclick="taskoraLeaveChallenge('${activeCode}')"><i class="fa-solid fa-ban mr-2"></i>CANCEL CHALLENGE</button>`:`<button class="ch-cta mt-3" onclick="taskoraAcceptBet('${activeCode}')">ACCEPT BATTLE · ${stakeValue} PTS</button>`}`:''}
   ${ch.status==='ready'?`<div class="battle-wait-card"><div class="battle-pulse">⚔️</div><div class="font-black text-white text-sm">BOTH FIGHTERS ARE IN</div><p class="text-[10px] text-slate-400 mt-1">${members.length===2&&members.every(m=>m.stakePaid)?'Stakes confirmed. Starting the battle automatically…':'Confirming both players’ stakes…'}</p></div>`:''}
   ${['ready','active'].includes(ch.status)&&me?`<button class="battle-secondary-btn mt-3 border border-rose-400/30 text-rose-300" onclick="taskoraLeaveChallenge('${activeCode}')"><i class="fa-solid fa-right-from-bracket mr-2"></i>LEAVE CHALLENGE</button>`:''}
   ${canRun?`<div class="battle-active-card"><div class="flex items-center justify-between"><div><div class="text-[9px] tracking-[.2em] text-amber-300 font-black">LIVE MATCH</div><div class="text-sm text-white font-extrabold mt-1">${phaseName}</div></div><span class="ch-live-dot"></span></div><p class="text-[10px] text-slate-400 mt-2">Battle uses your Taskora Pomodoro settings: ${(window.taskoraGetPomoDefaults?.()||{work:25,short:5,long:15}).work}m focus · ${(window.taskoraGetPomoDefaults?.()||{work:25,short:5,long:15}).short}m short break · ${(window.taskoraGetPomoDefaults?.()||{work:25,short:5,long:15}).long}m long break.</p><button class="ch-cta mt-3" onclick="taskoraOpenBattleTimer()"><i class="fa-solid fa-gamepad mr-2"></i> ENTER BATTLE ARENA</button></div>`:''}
   ${ch.status==='completed'||ch.status==='failed'?`<div class="battle-wait-card"><div class="text-3xl mb-2">${ch.status==='completed'?(ch.winnerUid===uid?'🏆':'⚔️'):'⌛'}</div><div class="font-black text-white">${ch.status==='completed'?(ch.winnerUid===uid?'VICTORY':'MATCH LOST'):'TIME EXPIRED'}</div><p class="text-[10px] text-slate-400 mt-1">${ch.status==='completed'?'Winner: '+esc(ch.winnerName||'Player'):'Neither fighter completed the goal in time.'}</p></div><button class="battle-secondary-btn mt-3" onclick="taskoraDeleteEnded('${activeCode}')">REMOVE FROM LOBBY</button>`:''}
   ${ch.status==='cancelled'?`<div class="battle-wait-card"><div class="text-3xl mb-2">🚪</div><div class="font-black text-white">CHALLENGE CANCELLED</div><p class="text-[10px] text-slate-400 mt-1">A player left before the battle started.</p></div><button class="battle-secondary-btn mt-3" onclick="taskoraDeleteEnded('${activeCode}')">REMOVE FROM LOBBY</button>`:''}
  </div>`;
 }
 html+=`<div class="battle-section-head"><div><div class="text-[9px] tracking-[.25em] text-amber-300 font-black">YOUR MATCHES</div><div class="text-lg font-black text-white">Battle Lobby</div></div><span class="text-[10px] text-slate-400">${mine.length} active</span></div>`;
 html+=mine.length?mine.map(([code,ch])=>`<button class="battle-lobby-card" onclick="taskoraOpenBet('${code}')"><div class="flex items-center justify-between gap-2"><div class="font-black text-white text-xs truncate">${esc(ch.title||'Focus Battle')}</div><span class="battle-status-pill">${esc(ch.status||'open').toUpperCase()}</span></div><div class="flex items-center justify-between mt-3"><div class="text-[10px] text-slate-400">${Number(ch.goalMinutes||0)} MIN · ${Number(ch.stake||0)*2} PTS PRIZE</div><div class="font-mono text-[10px] text-amber-300">${esc(code)}</div></div></button>`).join(''):'<div class="ch-glass p-4 text-center text-xs text-slate-400">No active matches. Create a battle or join a friend&#39;s code.</div>';
 const wins=history.filter(([c,h])=>h.status==='completed'&&h.winnerUid===uid).length,losses=history.filter(([c,h])=>h.status==='completed'&&h.winnerUid!==uid).length,expired=history.filter(([c,h])=>h.status==='failed'||h.status==='cancelled').length;
 html+=`<div class="battle-section-head mt-5"><div><div class="text-[9px] tracking-[.25em] text-slate-500 font-black">YOUR RECORD</div><div class="text-base font-black text-white">Battle Summary</div></div><span class="text-[10px] text-slate-500">${history.length} matches</span></div><div class="battle-history-summary"><div class="battle-history-stat"><b class="text-emerald-300">${wins}</b><span>WON</span></div><div class="battle-history-stat"><b class="text-rose-300">${losses}</b><span>LOST</span></div><div class="battle-history-stat"><b>${expired}</b><span>EXPIRED</span></div></div>`;
 html+=history.length?`<button type="button" class="battle-secondary-btn" onclick="taskoraToggleFullHistory()"><i class="fa-solid fa-clock-rotate-left mr-2"></i><span id="battleHistoryToggleLabel">${window.taskoraFullHistory?'HIDE FULL HISTORY':'SHOW FULL HISTORY'}</span></button>${window.taskoraFullHistory?history.map(([code,h])=>`<div class="battle-history-row"><b>${esc(h.title||code)}</b><span>${h.status==='completed'?(h.winnerUid===uid?'VICTORY':'DEFEAT'):h.status==='cancelled'?'CANCELLED':'EXPIRED'} · ${Number(h.stake||0)} pts</span></div>`).join(''):''}`:'<p class="text-[10px] text-slate-500 px-1">No completed matches yet. Your record will appear here.</p>';
 box.innerHTML=html;renderPublicChallenges();updateBattleTimerUI();const appNow=state();if(activeCode&&appNow?.focusTimer?.taskId==='__taskora_battle__'+activeCode)$('battleTimerScreen')?.classList.add('active');
 if(activeCode&&allChallenges[activeCode]&&['completed','failed'].includes(allChallenges[activeCode].status)&&resultShownCode!==activeCode){resultShownCode=activeCode;taskoraShowResult();}
 }
 function ensureBattlePomodoro(ch,me){return window.taskoraEnsureBattlePomodoro?window.taskoraEnsureBattlePomodoro(ch,me):null;}
 window.taskoraOpenBattleTimer=()=>{const code=activeCode,ch=allChallenges[code],me=ch?.members?.[uid];if(!ch||ch.status!=='active'||!me){showError('The battle is not active yet.');return;}const task=ensureBattlePomodoro(ch,me);if(!task)return;const screen=$('battleTimerScreen');if(screen)screen.dataset.challengeCode=code;screen?.classList.add('active');updateBattleTimerUI();};
 window.taskoraLeaveBattleFromTimer=()=>{const screen=$('battleTimerScreen'),code=screen?.dataset?.challengeCode||activeCode;window.taskoraLeaveChallenge(code);};
 window.taskoraCloseBattleTimer=()=>{$('battleTimerScreen')?.classList.remove('active');};
 window.taskoraBattlePomodoroSync=async()=>{const ch=allChallenges[activeCode],me=ch?.members?.[uid],app=state(),snap=window.taskoraGetBattlePomodoroSnapshot?.(),task=snap?.task,ft=snap?.timer;if(!ch||!me||!task||task.id!=='__taskora_battle__'+activeCode)return;const running=!!(ft&&ft.phase==='work'&&ft.endsAt);const patch={elapsedMs:elapsed(me),runningSince:running?Date.now():null,updatedAt:Date.now()};await update(ref(db,'challenges/'+activeCode+'/members/'+uid),patch);};
 window.taskoraBattlePomodoroGoalComplete=async()=>{const code=activeCode,ch=allChallenges[code],me=ch?.members?.[uid];if(!ch||!me)return;const total=Number(ch.goalMinutes||60)*60000;try{const tx=await runTransaction(ref(db,'challenges/'+code),cur=>{if(!cur||cur.status!=='active'||cur.winnerUid)return;cur.status='completed';cur.winnerUid=uid;cur.winnerName=me.name||'Player';cur.endedAt=Date.now();cur.members[uid].elapsedMs=total;cur.members[uid].runningSince=null;return cur;});if(tx.committed){showToast('VICTORY! You completed the battle Pomodoro goal.','success');render();}}catch(e){showError('Could not finish battle: '+e.message);}};
 window.taskoraToggleBattleTimer=async()=>{if(!activeCode)return;const ch=allChallenges[activeCode],me=ch?.members?.[uid];if(!ch||ch.status!=='active'||!me)return;const task=ensureBattlePomodoro(ch,me);if(!task)return;const app=state(),ft=app?.focusTimer;if(ft&&ft.taskId!==task.id){showToast('Another Pomodoro is already running. Stop it before battling.','penalty');return;}if(!app.focusTimer){const min=Math.min(task.focus.workMin,Math.max(1,task.focus.totalMin-task.focus.doneMin));task.focus.workMin=Number(task.focus.workMin)||25;app.focusTimer={taskId:task.id,phase:'work',phaseMin:min,endsAt:null,pausedLeft:min*60000};}if(!window.taskoraBattlePomodoroLocalToggle){showError('Pomodoro engine is not ready.');return;}window.taskoraBattlePomodoroLocalToggle(task.id);await window.taskoraBattlePomodoroSync();updateBattleTimerUI();};
 window.taskoraBattleRestart=async()=>{const ch=allChallenges[activeCode],me=ch?.members?.[uid];if(!ch||ch.status!=='active'||!me)return;const task=ensureBattlePomodoro(ch,me);if(!task)return;const app=state(),ft=app?.focusTimer;if(!ft||ft.taskId!==task.id){showToast('Start a Pomodoro section first.','info');return;}if(ft.phase==='work'){if(window.taskoraBattlePomodoroAccrue)window.taskoraBattlePomodoroAccrue(task,ft);else if(typeof accrueFocus==='function')accrueFocus(task,ft,false);if(typeof flushFocusLog==='function')flushFocusLog(task,ft,false);}ft.phaseMin=ft.phase==='work'?pomoPhaseMinutes(task,'work'):(ft.phase==='long'?task.focus.longMin:task.focus.shortMin);ft.pausedLeft=ft.phaseMin*60000;ft.endsAt=null;holdAwake(false);saveStateToStorage();await window.taskoraBattlePomodoroSync?.();updateBattleTimerUI();showToast('Current section restarted. Press Start to begin.','info');};
 window.taskoraBattleSkip=async()=>{const ch=allChallenges[activeCode],me=ch?.members?.[uid];if(!ch||ch.status!=='active'||!me)return;const task=ensureBattlePomodoro(ch,me);if(!task)return;const app=state(),ft=app?.focusTimer;if(!ft||ft.taskId!==task.id){showToast('Start a Pomodoro section first.','info');return;}if(ft.phase==='work'){if(typeof accrueFocus==='function')accrueFocus(task,ft,false);if(typeof flushFocusLog==='function')flushFocusLog(task,ft,false);const long=((task.focus.sessions||0)+1)%task.focus.every===0;const phase=long?'long':'short',mins=long?task.focus.longMin:task.focus.shortMin;app.focusTimer={taskId:task.id,phase,phaseMin:mins,endsAt:null,pausedLeft:mins*60000};showToast('Break is ready. Press Start break when you are ready.','info');}else{const mins=pomoPhaseMinutes(task,'work');app.focusTimer={taskId:task.id,phase:'work',phaseMin:mins,endsAt:null,pausedLeft:mins*60000};showToast('Next focus section is ready. Press Start focus when ready.','info');}holdAwake(false);saveStateToStorage();await window.taskoraBattlePomodoroSync?.();updateBattleTimerUI();};

 function renderBattlePomodoroUI(){if(!$('battleTimerScreen')?.classList.contains('active'))return;updateBattleTimerUI();}
 window.taskoraRenderBattlePomodoroUI=renderBattlePomodoroUI;
 function updateBattleTimerUI(){const ch=allChallenges[activeCode];if(!ch)return;const me=ch.members?.[uid],opp=Object.values(ch.members||{}).find(m=>m.uid!==uid),goal=Number(ch.goalMinutes||60)*60000,mine=elapsed(me),oppMs=elapsed(opp),left=Math.max(0,Number(ch.endsAt||0)-Date.now()),snap=window.taskoraGetBattlePomodoroSnapshot?.()||{},task=snap.task,ft=snap.timer,defaults=snap.defaults||{work:25},phase=ft?.phase||'work',running=!!ft?.endsAt,phaseLeft=Number.isFinite(Number(snap.phaseLeft))?Math.max(0,Number(snap.phaseLeft)):((Number(ft?.phaseMin)||Number(defaults.work)||25)*60000),phaseDuration=Math.max(1,(Number(ft?.phaseMin)||Number(phase==='work'?task?.focus?.workMin:phase==='long'?task?.focus?.longMin:task?.focus?.shortMin)||Number(defaults.work)||25)*60000),ringProgress=$('battleTimerRingProgress'),put=(id,v)=>{if($(id))$(id).textContent=v;};
  if(ringProgress){const circumference=2*Math.PI*45,remaining=Math.max(0,Math.min(1,phaseLeft/phaseDuration));ringProgress.style.strokeDasharray=String(circumference);ringProgress.style.strokeDashoffset=String(circumference*(1-remaining));ringProgress.classList.toggle('break',phase!=='work');ringProgress.setAttribute('aria-label',Math.round((1-remaining)*100)+' percent complete');}put('battleTimerTitle',ch.title||'Focus Battle');put('battleMyName',me?.name||'You');if($('battleMyAvatar'))$('battleMyAvatar').innerHTML='<i class="fa-solid fa-user"></i><span>'+esc((me?.name||'YOU').slice(0,1).toUpperCase())+'</span>';put('battleOppName',opp?.name||'Waiting for rival');if($('battleOppAvatar'))$('battleOppAvatar').innerHTML='<i class="fa-solid fa-user"></i><span>'+esc(opp?(opp.name||'R').slice(0,1).toUpperCase():'?')+'</span>';put('battleTimerClock',fmt(phaseLeft));put('battleTimerGoal',(phase==='work'?'BATTLE GOAL ':'BREAK · GOAL ')+fmt(goal));put('battleTimerStake',Number(ch.stake||0)*2);put('battleTimerDeadline',fmt(left));put('battlePomodoroPhase',phase==='work'?'POMODORO FOCUS':phase==='short'?'SHORT BREAK':'LONG BREAK');put('battlePomodoroSession','Session '+((task?.focus?.sessions||0)+1)+' · '+defaults.work+'m work cycles');put('battlePomodoroHint',phase==='work'?'Work time counts toward your battle score. Break time does not.':'Take your break. Your battle focus score is paused.');const myPct=Math.min(100,Math.round(mine/Math.max(1,goal)*100)),oppPct=Math.min(100,Math.round(oppMs/Math.max(1,goal)*100));if($('battleMyProgress'))$('battleMyProgress').style.width=myPct+'%';if($('battleOppProgress'))$('battleOppProgress').style.width=oppPct+'%';put('battleMyProgressText',myPct+'%');put('battleOppProgressText',oppPct+'%');const btn=$('battleTimerToggle');if(btn){btn.innerHTML=`<i class="fa-solid ${running?'fa-pause':'fa-play'}"></i><small>${running?'Pause':(phase==='short'?'Start short break':phase==='long'?'Start long break':'Start focus')}</small>`;btn.disabled=ch.status!=='active'||!task;btn.style.opacity=btn.disabled?'.45':'1';}const restart=$('battleRestartBtn'),skip=$('battleSkipBtn');if(restart)restart.disabled=ch.status!=='active'||!ft;if(skip){skip.disabled=ch.status!=='active'||!ft;const work=phase==='work';skip.innerHTML=`<i class="fa-solid fa-forward-step"></i><small>${work?'Go to break':'Skip break'}</small>`;}}
 window.taskoraShowResult=()=>{const ch=allChallenges[activeCode];if(!ch||!['completed','failed'].includes(ch.status))return;const battleId='__taskora_battle__'+activeCode;window.taskoraStopBattlePomodoroForResult?.(battleId);$('battleTimerScreen')?.classList.remove('active');const me=ch.members?.[uid],winner=ch.winnerUid===uid,claimed=!!me?.payoutApplied,amount=Number(ch.stake||0)*2,put=(id,v)=>{if($(id))$(id).textContent=v;};put('battleResultEyebrow',ch.status==='failed'?'BATTLE OVER':'FINAL RESULT');put('battleResultTitle',ch.status==='failed'?'TIME EXPIRED':winner?'VICTORY!':'DEFEAT');put('battleResultText',ch.status==='failed'?'The deadline passed before either fighter completed the goal.':winner?(ch.resultReason==='forfeit'?'Your opponent left the battle. You win by forfeit. Your prize is ready to claim.':'You reached the focus goal first. Your prize is ready to claim.'):(ch.resultReason==='forfeit'?'You left the battle. Your opponent wins by forfeit.':(ch.winnerName||'Your rival')+' completed the focus goal first.' ));put('battlePrizeAmount',winner?'+'+amount+' PTS':'−'+Number(ch.stake||0)+' PTS');if($('battlePrizeAmount'))$('battlePrizeAmount').className='text-4xl font-black mt-1 '+(winner?'text-emerald-300':'text-rose-400');put('battlePrizeStatus',winner?(claimed?'Reward already added to your Taskora score':'Tap below to add the prize to your Taskora score'):'Your stake was deducted when the battle started.');if($('battleResultIcon'))$('battleResultIcon').innerHTML=ch.status==='failed'?'<i class="fa-solid fa-hourglass-end"></i>':winner?'<i class="fa-solid fa-trophy"></i>':'<i class="fa-solid fa-flag-checkered"></i>';if($('battleClaimButton')){$('battleClaimButton').classList.toggle('hidden',!winner||claimed);$('battleClaimButton').textContent='CLAIM '+amount+' POINTS';}$('battleResultModal')?.classList.add('active');};
 window.taskoraCloseResult=()=>{$('battleResultModal')?.classList.remove('active');resultShownCode=activeCode;};
 window.taskoraClaimPrize=async()=>{const ch=allChallenges[activeCode],me=ch?.members?.[uid];if(!ch||ch.status!=='completed'||ch.winnerUid!==uid||!me)return;const btn=$('battleClaimButton');if(btn){btn.disabled=true;btn.textContent='CLAIMING…';}try{const tx=await runTransaction(ref(db,'challenges/'+activeCode+'/members/'+uid),cur=>{if(!cur||cur.payoutApplied)return;cur.payoutApplied=true;cur.payoutAppliedAt=Date.now();return cur;});if(tx.committed){me.payoutApplied=true;changePoints(Number(ch.stake||0)*2);if(typeof showToast==='function')showToast('Victory! '+Number(ch.stake||0)*2+' points added','success');}else if(!me.payoutApplied)throw Error('Reward could not be confirmed. Try again.');$('battleResultModal')?.classList.remove('active');render();}catch(e){showError('Prize claim failed: '+e.message);if(btn){btn.disabled=false;btn.textContent='TRY CLAIM AGAIN';}}};
 window.taskoraConfirmCancel=()=>new Promise(resolve=>{const modal=$('battleCancelModal');if(!modal){resolve(confirm('Cancel this challenge?'));return;}modal.classList.add('active');const yes=$('battleCancelYes'),no=$('battleCancelNo');const cleanup=value=>{modal.classList.remove('active');yes.onclick=null;no.onclick=null;resolve(value);};yes.onclick=()=>cleanup(true);no.onclick=()=>cleanup(false);});
 function esc(v){return String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
 async function payMyStake(code,ch){const me=ch?.members?.[uid];if(!me||me.stakePaid||stakePending.has(code))return;stakePending.add(code);try{if(points()<Number(ch.stake))throw Error('Not enough points to pay your challenge stake.');const tx=await runTransaction(ref(db,'challenges/'+code+'/members/'+uid),cur=>{if(!cur||cur.stakePaid)return;cur.stakePaid=true;cur.stakePaidAt=Date.now();return cur;});if(tx.committed)changePoints(-Number(ch.stake));}catch(e){console.warn('Challenge stake deduction:',e.message);const status=$('challengeStatus');if(status)status.textContent=e.message;}finally{stakePending.delete(code);}}
 async function refundCancelledStake(code,ch){const me=ch?.members?.[uid];if(ch?.status!=='cancelled'||!me?.stakePaid||me.refundApplied||stakePending.has('refund:'+code))return;stakePending.add('refund:'+code);try{const tx=await runTransaction(ref(db,'challenges/'+code+'/members/'+uid),cur=>{if(!cur||!cur.stakePaid||cur.refundApplied)return;cur.refundApplied=true;cur.refundedAt=Date.now();return cur;});if(tx.committed){changePoints(Number(ch.stake||0));showToast('Challenge cancelled. Your stake was refunded.','success');}}catch(e){console.warn('Challenge stake refund:',e.message);}finally{stakePending.delete('refund:'+code);}}
 function watchAll(){
   myCodes.forEach(watchCode);
   onValue(ref(db,'users/'+uid+'/challengeCodes'),snap=>{Object.keys(snap.val()||{}).forEach(c=>{remember(c);watchCode(c);});},err=>showError('Cannot read your challenge list: '+permHint(err)));
   onValue(ref(db,'publicChallenges'),snap=>{publicChallenges=snap.val()||{};renderPublicChallenges();},err=>showError('Cannot load public challenges: '+permHint(err)+' Add authenticated read access for /publicChallenges in Realtime Database rules.'));
 }
 window.taskoraBackToChallengeList=()=>{activeCode='';render();};
 window.taskoraToggleFullHistory=()=>{window.taskoraFullHistory=!window.taskoraFullHistory;render();};
 window.taskoraOpenBet=code=>{activeCode=code;resultShownCode='';render();};
 window.taskoraDeleteEnded=async code=>{const ch=allChallenges[code];if(!ch||!['completed','failed','cancelled'].includes(ch.status))return alert('Only ended challenges can be removed.');await update(ref(db,'challenges/'+code),{archived:true,archivedAt:Date.now()});activeCode='';render();};
 window.taskoraCancelChallenge=async code=>{const ch=allChallenges[code];if(!ch||ch.createdBy!==uid||ch.status!=='open')return alert('Only your waiting challenge can be cancelled.');if(!await taskoraConfirmCancel())return;try{await remove(ref(db,'challenges/'+code));try{await remove(ref(db,'publicChallenges/'+code));}catch(_){}unwatchCode(code);myCodes.delete(code);try{localStorage.setItem('taskora_challenge_codes',JSON.stringify([...myCodes]));}catch(_){}try{await remove(ref(db,'users/'+uid+'/challengeCodes/'+code));}catch(e){console.warn('Challenge index cleanup:',e.message);}activeCode='';showToast('Challenge cancelled.','success');render();}catch(e){showError('Could not cancel challenge: '+permHint(e));}};
 window.taskoraLeaveChallenge=async code=>{
   code=String(code||activeCode||'');
   // Always show confirmation first, even if the local challenge state is stale.
   if(!await taskoraConfirmCancel())return;
   const ch=allChallenges[code],me=ch?.members?.[uid];
   if(!ch||!me){showError('Challenge details are unavailable. Reload Taskora and try again.');return;}
   if(!['open','ready','active'].includes(ch.status)){showToast('This challenge has already ended.','info');return;}
   try{
     if(ch.status==='open'&&ch.createdBy===uid){
       await remove(ref(db,'challenges/'+code));
       try{await remove(ref(db,'publicChallenges/'+code));}catch(_){}
       unwatchCode(code);myCodes.delete(code);
       try{localStorage.setItem('taskora_challenge_codes',JSON.stringify([...myCodes]));}catch(_){}
       try{await remove(ref(db,'users/'+uid+'/challengeCodes/'+code));}catch(_){}
       delete allChallenges[code];activeCode='';$('battleTimerScreen')?.classList.remove('active');
       showToast('Challenge cancelled and removed.','success');render();return;
     }
     const tx=await runTransaction(ref(db,'challenges/'+code),cur=>{
       if(!cur||!cur.members?.[uid]||!['ready','active'].includes(cur.status))return;
       if(cur.status==='ready'){
         cur.status='cancelled';cur.cancelledBy=uid;cur.cancelReason='player_withdrew';cur.endedAt=Date.now();
       }else{
         const other=Object.values(cur.members||{}).find(m=>m&&m.uid!==uid);
         if(!other)return;
         cur.status='completed';cur.winnerUid=other.uid;cur.winnerName=other.name||'Opponent';cur.forfeitBy=uid;cur.resultReason='forfeit';cur.endedAt=Date.now();
         if(cur.members[uid]){cur.members[uid].runningSince=null;cur.members[uid].elapsedMs=elapsed(cur.members[uid]);}
       }
       return cur;
     });
     if(!tx.committed)throw Error('Transaction was not committed. Challenge status or permissions may have changed.');
     const updated=tx.snapshot?.val?.();if(updated){updated.code=code;allChallenges[code]=updated;}
     try{await remove(ref(db,'publicChallenges/'+code));}catch(_){}
     const battleId='__taskora_battle__'+code;
     window.taskoraStopBattlePomodoroForResult?.(battleId);
     if(state()?.focusTimer?.taskId===battleId){state().focusTimer=null;save();}
     $('battleTimerScreen')?.classList.remove('active');activeCode=code;
     showToast(ch.status==='active'?'You left the battle. Your opponent wins by forfeit.':'Challenge cancelled.','success');
     render();if(ch.status==='active')window.taskoraShowResult?.();
   }catch(e){showError('Could not cancel/leave challenge: '+permHint(e));}
 };
 window.taskoraCreateChallenge=async()=>{
   const title=$('challengeTitle').value.trim()||'Focus Battle',goal=Number($('challengeGoal').value),stake=Number($('challengeStake').value),hours=Number($('challengeDeadline').value);
   if(!Number.isInteger(goal)||goal<1||!Number.isInteger(stake)||stake<1||!Number.isInteger(hours)||hours<1)throw Error('Enter valid focus, stake and deadline values.');
   if(points()<stake)throw Error('You do not have enough Taskora points.');
   const code=Array.from(crypto.getRandomValues(new Uint8Array(6)),b=>'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[b%32]).join('');
   const payload={code,title,createdBy:uid,createdAt:Date.now(),goalMinutes:goal,stake,deadlineHours:hours,status:'open',members:{[uid]:{uid,name:safe($('challengePlayerName').value),elapsedMs:0,runningSince:null,stakePaid:false}}};
   try{await set(ref(db,'challenges/'+code),payload);}catch(e){throw Error('Could not create challenge: '+permHint(e));}
   allChallenges[code]=payload;activeCode=code;
   await indexCode(code);
   try{await set(ref(db,'publicChallenges/'+code),{code,title,createdBy:uid,creatorName:safe($('challengePlayerName').value),createdAt:payload.createdAt,goalMinutes:goal,stake,deadlineHours:hours,status:'open'});}catch(e){throw Error('Challenge created, but it could not be published to Find a Challenge. Check Firebase rules for /publicChallenges: '+permHint(e));}
   watchCode(code);
   $('challengeStatus').textContent='Challenge published! Waiting for an opponent to join…';
   render();return code;
 };
 window.taskoraJoinChallenge=async(code)=>{
   taskoraRequestNotificationPermission();
   code=String(code||'').toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,6);
   if(code.length!==6)throw Error('Enter the 6-character invite code.');
   /* Read THIS challenge directly (works with secure rules). The old code searched a cached list of ALL challenges,
      which is empty when the rules do not allow listing - so joining never went forward. */
   const found=await watchCode(code);
   const ch=allChallenges[code];
   if(!found||!ch){unwatchCode(code);throw Error('Challenge not found. Check the code, or ask your friend to confirm it was created.');}
   if(ch.members&&ch.members[uid]){await indexCode(code);activeCode=code;render();return code;}
   if(uid===ch.createdBy)throw Error('You cannot accept your own challenge.');
   if(ch.status!=='open')throw Error('This challenge was already accepted or has ended.');
   if(points()<Number(ch.stake))throw Error('Not enough Taskora points to accept (stake: '+ch.stake+').');
   let result;
   try{
     result=await runTransaction(ref(db,'challenges/'+code),cur=>{
       if(!cur||cur.status!=='open'||Object.keys(cur.members||{}).length!==1)return;
       cur.members=cur.members||{};
       cur.members[uid]={uid,name:safe($('challengePlayerName').value),elapsedMs:0,runningSince:null,stakePaid:false};
       cur.status='ready';cur.acceptedAt=Date.now();
       if(cur.members[cur.createdBy])cur.members[cur.createdBy].stakePaid=false;
       return cur;
     });
   }catch(e){throw Error('Could not join: '+permHint(e));}
   if(!result.committed)throw Error('This challenge has already been accepted.');
   await indexCode(code);
   try{await remove(ref(db,'publicChallenges/'+code));}catch(e){}
   activeCode=code;render();
   taskoraBrowserNotify('Focus Battle joined!', `You joined "${ch.title || 'Focus Battle'}". Your challenge is ready when both players confirm their stakes.`, 'taskora-challenge-joined-' + code);
   return code;
 };
 window.taskoraJoinPublicChallenge=async code=>{try{const c=String(code||'').toUpperCase();await window.taskoraJoinChallenge(c);const pane=$('chPaneJoin');if(pane)pane.classList.add('hidden');const create=$('chPaneCreate');if(create)create.classList.remove('hidden');$('challengeStatus').textContent='You joined the battle. Confirming stakes and starting automatically…';render();}catch(e){if(/not enough/i.test(e.message))taskoraShowPointsModal(Number(publicChallenges[code]?.stake||0),'You need enough points to accept this challenge.');else showError(e.message||String(e));}};
 function renderPublicChallenges(){const list=$('chPublicList');if(!list)return;const rows=Object.entries(publicChallenges).filter(([code,ch])=>ch&&ch.status==='open'&&ch.createdBy!==uid).sort((a,b)=>(b[1].createdAt||0)-(a[1].createdAt||0));list.innerHTML=rows.length?rows.map(([code,ch])=>`<div class="battle-lobby-card"><div class="flex items-center justify-between gap-2"><div class="min-w-0"><div class="font-black text-white text-xs truncate">${esc(ch.title||'Focus Battle')}</div><div class="text-[10px] text-slate-400 mt-1">Hosted by ${esc(ch.creatorName||'Taskora player')}</div></div><span class="battle-status-pill">OPEN</span></div><div class="flex items-center justify-between mt-3 text-[10px] text-slate-300"><span>${Number(ch.goalMinutes||0)} min focus</span><span>${Number(ch.stake||0)} pts stake</span></div><button type="button" class="ch-cta mt-3" onclick="taskoraJoinPublicChallenge('${code}')"><i class="fa-solid fa-swords mr-1"></i> JOIN BATTLE</button></div>`).join(''):'<div class="rounded-xl border border-white/5 bg-black/20 p-4 text-center text-xs text-slate-400">No open challenges right now. Create one and wait for another player.</div>';}
 window.taskoraRefreshPublicChallenges=async()=>{try{const snap=await get(ref(db,'publicChallenges'));publicChallenges=snap.val()||{};renderPublicChallenges();}catch(e){showError('Cannot load open challenges: '+permHint(e));}};
 window.copyChallengeCode=async()=>{const code=activeCode;if(!code)return;try{await navigator.clipboard.writeText(code);}catch(e){const ta=document.createElement('textarea');ta.value=code;document.body.appendChild(ta);ta.select();try{document.execCommand('copy');}catch(_){}ta.remove();}if(typeof showToast==='function')showToast('Invite code '+code+' copied','success');};
 /* Step-by-step Firebase check for the Challenge window (auth, rules, data). */
 window.taskoraFirebaseCheck=async()=>{
   const out=$('chDiagOut');if(!out)return;out.classList.remove('hidden');const lines=[];
   const put=(ok,label,note)=>{lines.push((ok===null?'INFO ':ok?'PASS ':'FAIL ')+label+(note?' - '+note:''));out.textContent=lines.join('\n');};
   const step=async(label,fn,expectDenied)=>{try{const r=await fn();put(expectDenied?false:true,label,r&&r.note?r.note:'');}catch(e){const denied=/permission[_ ]denied/i.test(String(e.message));put(expectDenied&&denied?null:false,label,(denied?'permission denied (rules)':String(e.message)));}};
   out.textContent='Running checks...';
   put(!!uid,'Signed in to Firebase',uid?('uid '+uid.slice(0,8)+'...'):'no user yet - wait a moment and retry');
   if(!uid)return;
   await step('Read your player profile (users/'+uid.slice(0,6)+'.../playerProfile)',async()=>{const s=await get(ref(db,'users/'+uid+'/playerProfile'));return{note:s.exists()?'found: '+(s.val().name||''):'not created yet'};});
   await step('Write your private data (users/.../diagnostics)',()=>set(ref(db,'users/'+uid+'/diagnostics/lastCheck'),Date.now()));
   await step('Read a challenge by code (challenges/ZZZZZZ)',async()=>{const s=await get(ref(db,'challenges/ZZZZZZ'));return{note:s.exists()?'exists':'empty (expected)'};});
   const probe='CHK'+uid.replace(/[^A-Za-z0-9]/g,'').slice(0,3).toUpperCase().padEnd(3,'X');
   await step('Create a test challenge ('+probe+')',()=>set(ref(db,'challenges/'+probe),{code:probe,title:'Firebase check',createdBy:uid,createdAt:Date.now(),goalMinutes:1,stake:1,deadlineHours:1,status:'open',members:{[uid]:{uid,name:'Check',elapsedMs:0,runningSince:null,stakePaid:false}}}));
   await step('Update your member data in it',()=>update(ref(db,'challenges/'+probe+'/members/'+uid),{elapsedMs:1000,updatedAt:Date.now()}));
   await step('Read it back',async()=>{const s=await get(ref(db,'challenges/'+probe));if(!s.exists())throw Error('not found after create');return{note:'status '+s.val().status};});
   await step('Delete the test challenge',()=>remove(ref(db,'challenges/'+probe)));
   await step('List ALL challenges (should be denied by safe rules)',async()=>{const s=await get(ref(db,'challenges'));return{note:'allowed - your rules are too open: anyone can read every challenge'};},true);
   put(null,'Done','Any FAIL above names the Firebase rule or path to fix.');
 };
 window.taskoraAcceptBet=async code=>{try{await window.taskoraJoinChallenge(code);$('challengeStatus').textContent='Accepted! Confirming both players’ stakes…';}catch(e){alert(e.message);}};
 window.taskoraShowPointsModal=(needed,reason)=>{const current=Number(state()?.profile?.totalPoints||0),need=Math.max(0,Number(needed)||0);if($('chPointsCurrent'))$('chPointsCurrent').textContent=current.toLocaleString();if($('chPointsNeeded'))$('chPointsNeeded').textContent=need.toLocaleString();if($('chPointsTitle'))$('chPointsTitle').textContent='Not enough points';if($('chPointsMessage'))$('chPointsMessage').textContent=(reason||'You need more Taskora points to enter this battle.')+' You are short by '+Math.max(0,need-current).toLocaleString()+' points.';$('chPointsModal')?.classList.remove('hidden');$('chPointsModal')?.classList.add('flex');};
 window.taskoraClosePointsModal=()=>{$('chPointsModal')?.classList.add('hidden');$('chPointsModal')?.classList.remove('flex');};
 window.createTaskoraChallenge=async()=>{try{const stake=Number($('challengeStake')?.value||0),current=Number(state()?.profile?.totalPoints||0);if(current<stake){taskoraShowPointsModal(stake,'You need enough points to create this challenge and pay your stake.');return;}const code=await window.taskoraCreateChallenge();$('challengeStatus').textContent='Created! Invite code: '+code;}catch(e){if(/not enough/i.test(e.message)){taskoraShowPointsModal(Number($('challengeStake')?.value||0),'You need enough points to create this challenge.');}else $('challengeStatus').textContent=e.message;}};
 window.joinTaskoraChallenge=async(providedCode)=>{try{const code=String(providedCode||$('challengeJoinCode')?.value||'').toUpperCase().trim();const found=allChallenges[code];const required=Number(found?.stake||0),current=Number(state()?.profile?.totalPoints||0);if(found&&current<required){taskoraShowPointsModal(required,'You need enough points to accept this challenge and pay the stake.');return;}const joined=await window.taskoraJoinChallenge(code);$('challengeStatus').textContent='Joined challenge '+joined;}catch(e){if(/not enough/i.test(e.message)){const code=String($('challengeJoinCode')?.value||'').toUpperCase().trim();taskoraShowPointsModal(Number(allChallenges[code]?.stake||$('challengeStake')?.value||0),'You need enough points to accept this challenge.');}else $('challengeStatus').textContent=e.message;}};
 async function autoStartReadyChallenge(code){try{await runTransaction(ref(db,'challenges/'+code),cur=>{if(!cur||cur.status!=='ready'||Object.keys(cur.members||{}).length!==2||!Object.values(cur.members||{}).every(m=>m.stakePaid===true))return;cur.status='active';cur.startedAt=Date.now();cur.endsAt=cur.startedAt+Number(cur.deadlineHours||1)*3600000;return cur;});}catch(e){showError('Could not start battle automatically: '+permHint(e));}}
 window.taskoraStartBetChallenge=async code=>{const tx=await runTransaction(ref(db,'challenges/'+code),cur=>{if(!cur||cur.status!=='ready'||!cur.members?.[uid]||Object.keys(cur.members||{}).length!==2||!Object.values(cur.members).every(m=>m.stakePaid===true))return;cur.status='active';cur.startedAt=Date.now();cur.endsAt=cur.startedAt+Number(cur.deadlineHours||1)*3600000;return cur;});if(!tx.committed)alert('Challenge is not ready to start. Make sure your friend has accepted.');};
 window.taskoraChallengeTimer=async code=>{const ch=allChallenges[code],m=ch?.members?.[uid];if(!ch||!m||ch.status!=='active')return;const path=ref(db,'challenges/'+code+'/members/'+uid);if(m.runningSince){await update(path,{elapsedMs:elapsed(m),runningSince:null});}else{await update(path,{runningSince:Date.now()});} };
 async function tick(){for(const [code,ch] of Object.entries(allChallenges)){if(ch?.status==='active')finishIfDeadline(ch);if(ch?.status!=='active')continue;const m=ch.members?.[uid];const local=state(),battleTask=local?.battlePomodoroTask,localTimer=local?.focusTimer;const isThisBattle=battleTask?.id==='__taskora_battle__'+code;const battleWorkRunning=isThisBattle&&localTimer?.taskId===battleTask.id&&localTimer.phase==='work'&&!!localTimer.endsAt;if(isThisBattle&&!battleWorkRunning){if(m?.runningSince)update(ref(db,'challenges/'+code+'/members/'+uid),{elapsedMs:elapsed(m),runningSince:null,updatedAt:Date.now()});continue;}if(!m?.runningSince)continue;const ms=elapsed(m);if(ms>=Number(ch.goalMinutes)*60000){const tx=await runTransaction(ref(db,'challenges/'+code),cur=>{if(!cur||cur.status!=='active'||cur.winnerUid)return;cur.status='completed';cur.winnerUid=uid;cur.winnerName=m.name||'Player';cur.endedAt=Date.now();cur.members[uid].elapsedMs=ms;cur.members[uid].runningSince=null;return cur;});if(tx.committed){await update(ref(db,'challenges/'+code+'/members/'+uid),{elapsedMs:ms,runningSince:null});}}else{update(ref(db,'challenges/'+code+'/members/'+uid),{elapsedMs:ms,runningSince:Date.now(),updatedAt:Date.now()});}}updateBattleTimerUI();window.taskoraRenderBattlePomodoroUI?.();}
 const oldOpen=window.openChallenges;window.openChallenges=()=>{if(oldOpen)oldOpen();setTimeout(()=>{const entry=$('challengeEntryPanel'),live=$('challengeLiveContent');if(entry&&live&&entry.parentNode===live.parentNode)live.parentNode.insertBefore(entry,live);render();},400);};
 const oldShare=window.shareTaskoraChallenge;window.shareTaskoraChallenge=async()=>{const code=activeCode;const msg='Join my Taskora Focus Battle! Challenge code: '+code;try{if(navigator.share)await navigator.share({title:'Taskora Focus Battle',text:msg});else{await navigator.clipboard.writeText(msg);alert('Invite code copied: '+code);}}catch(e){if(e.name!=='AbortError')prompt('Copy invite:',msg);}};
 // -------- PLAYER REGISTRATION (Firebase-backed) --------
 let playerProfile=null;
 function ensureRegistrationUI(){
   const hero=$('challengePlayerName')?.closest('.ch-hero');
   if(!hero||$('chRegistrationInline'))return;
   const input=$('challengePlayerName');
   const wrap=document.createElement('div');wrap.id='chRegistrationInline';wrap.className='mt-2 space-y-2';
   wrap.innerHTML='<button type="button" id="chRegisterPlayerBtn" class="ch-cta w-full">Save name &amp; create Player ID</button><div id="chRegistrationMessage" class="text-[10px] text-amber-200" role="status" aria-live="polite"></div>';
   input.insertAdjacentElement('afterend',wrap);
   $('chRegisterPlayerBtn').addEventListener('click',registerPlayer);
 }
 function heroEditButton(){return document.querySelector('.ch-hero button[onclick="taskoraEditPlayerName()"]');}
 function setRegistrationGate(registered){
   const save=$('chRegisterPlayerBtn'),live=$('challengeLiveContent'),entry=$('challengeEntryPanel');
   if(save)save.classList.toggle('hidden',!!registered);
   if(live)live.classList.toggle('hidden',!registered);
   if(entry)entry.classList.toggle('hidden',!registered);
   const name=$('challengePlayerName');if(name){name.readOnly=!!registered;name.classList.toggle('hidden',!!registered);}
   const edit=heroEditButton();if(edit)edit.classList.toggle('hidden',!registered);
 }
 async function loadPlayerProfile(){
   ensureRegistrationUI();setRegistrationGate(false);
   const snap=await get(ref(db,'users/'+uid+'/playerProfile'));
   playerProfile=snap.exists()?snap.val():null;
   if(playerProfile&&playerProfile.name){
     const name=$('challengePlayerName');if(name)name.value=safe(playerProfile.name);
      if($('chHeroPlayerName'))$('chHeroPlayerName').textContent=playerProfile.name;
      if($('chHeroPlayerId'))$('chHeroPlayerId').textContent=playerProfile.playerId||('TAS-'+uid.toUpperCase());
      if($('chHeroPlayerAvatar'))$('chHeroPlayerAvatar').textContent=(playerProfile.name||'P').slice(0,1).toUpperCase();
     setRegistrationGate(true);if(typeof window.chUpdateAvatar==='function')window.chUpdateAvatar();
   }else{
     if($('challengePlayerName')){$('challengePlayerName').readOnly=false;$('challengePlayerName').classList.remove('hidden');}
     const msg=$('chRegistrationMessage');if(msg)msg.textContent='Enter your player name above, then save it to continue.';
   }
 }
 async function registerPlayer(){
   const name=safe($('challengePlayerName')?.value);
   if(!name||name==='Player'&&!String($('challengePlayerName')?.value||'').trim()){if($('chRegistrationMessage'))$('chRegistrationMessage').textContent='Please enter a player name first.';return;}
   const btn=$('chRegisterPlayerBtn'),msg=$('chRegistrationMessage');if(btn)btn.disabled=true;if(msg)msg.textContent='Saving your player profile…';
   try{
     const profile={uid,playerId:'TAS-'+uid.toUpperCase(),name,createdAt:playerProfile?.createdAt||Date.now(),updatedAt:Date.now()};
     await set(ref(db,'users/'+uid+'/playerProfile'),profile);playerProfile=profile;
     if($('chHeroPlayerName'))$('chHeroPlayerName').textContent=profile.name;
     if($('chHeroPlayerId'))$('chHeroPlayerId').textContent=profile.playerId;
     if($('chHeroPlayerAvatar'))$('chHeroPlayerAvatar').textContent=profile.name.slice(0,1).toUpperCase();
     setRegistrationGate(true);if(typeof window.chUpdateAvatar==='function')window.chUpdateAvatar();
     if(msg)msg.textContent='Player profile saved successfully.';
     render();
   }catch(e){if(msg)msg.textContent='Could not save profile: '+e.message;}
   finally{if(btn)btn.disabled=false;}
 }
 window.taskoraEditPlayerName=()=>{
   if(!playerProfile||!uid)return;
   const modal=$('taskoraNameEditModal'),input=$('taskoraNameEditInput'),error=$('taskoraNameEditError');
   if(!modal||!input)return;
   input.value=playerProfile.name||'';if(error)error.textContent='';
   modal.classList.remove('hidden');modal.classList.add('flex');
   setTimeout(()=>{input.focus();input.select();},80);
 };
 window.taskoraCloseNameEdit=()=>{const m=$('taskoraNameEditModal');if(m){m.classList.add('hidden');m.classList.remove('flex');}};
 window.taskoraSavePlayerName=async()=>{
   if(!playerProfile||!uid)return;
   const input=$('taskoraNameEditInput'),error=$('taskoraNameEditError');
   const name=safe(input?.value||'').trim();
   if(!name||name==='Player'){if(error)error.textContent='Please enter a valid player name.';return;}
   const btn=document.querySelector('#taskoraNameEditModal button[onclick="taskoraSavePlayerName()"]');
   if(btn){btn.disabled=true;btn.textContent='Saving…';}
   try{
     const updated={...playerProfile,name,updatedAt:Date.now()};
     await set(ref(db,'users/'+uid+'/playerProfile'),updated);playerProfile=updated;
     if($('chHeroPlayerName'))$('chHeroPlayerName').textContent=name;
     if($('chHeroPlayerAvatar'))$('chHeroPlayerAvatar').textContent=name.slice(0,1).toUpperCase();
     window.taskoraCloseNameEdit();render();
   }catch(e){if(error)error.textContent='Could not save: '+(e.message||e);}
   finally{if(btn){btn.disabled=false;btn.textContent='Save name';}}
 };
 window.taskoraRegisterPlayer=registerPlayer;
 const oldSave=window.taskoraFirebaseSave;
 auth.onAuthStateChanged?auth.onAuthStateChanged(async u=>{if(u){uid=u.uid;try{await loadPlayerProfile();}catch(e){console.warn('Player profile load failed:',e);const msg=$('chRegistrationMessage');if(msg)msg.textContent='Could not load player profile: '+e.message;}watchAll();if(ticker)clearInterval(ticker);ticker=setInterval(tick,1000);}}):setTimeout(async()=>{uid=auth.currentUser?.uid;if(uid){try{await loadPlayerProfile();}catch(e){console.warn(e);}watchAll();ticker=setInterval(tick,1000);}},1000);
})();
