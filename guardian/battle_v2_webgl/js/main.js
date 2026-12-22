/* main.js — 《마지막 성문의 수호자》 2D WebGL 포트 · 부팅 · 입력 · 메인 루프
 * index.html 에는 <canvas id="game"> 하나뿐이다. 로딩 안내도 캔버스가 그린다. */
(function () {
  const G = window.G = window.G || {};
  const W = 1280, H = 720;
  const qs = new URLSearchParams(location.search);
  const capture = qs.get('capture') === '1';
  window.__errors = [];
  function fail(msg) {
    window.__errors.push(String(msg));
    try { console.error(msg); } catch (e) { /* noop */ }
  }
  window.addEventListener('error', (e) => fail((e.message || 'error') + ' @ ' + (e.filename || '') + ':' + (e.lineno || '')));
  window.addEventListener('unhandledrejection', (e) => fail('promise: ' + (e.reason && e.reason.message ? e.reason.message : e.reason)));

  /* ============================================================
   * 간단 오디오 (HTMLAudio 풀 · 파일은 본편 audio/ 그대로)
   * ============================================================ */
  const AUDIO = (function () {
    const SFX = {
      slash: ['audio/sfx/sword_whoosh_light.mp3', 0.34],
      slashHeavy: ['audio/sfx/sword_whoosh_heavy.mp3', 0.42],
      hit: ['audio/sfx/hit_slash_metal.mp3', 0.5],
      hitHeavy: ['audio/sfx/hit_impact_heavy.mp3', 0.55],
      magic: ['audio/sfx/magic_skill_burst.mp3', 0.46],
      ultCharge: ['audio/sfx/ult_charge.mp3', 0.7],
      ultBlast: ['audio/sfx/ult_engine_blast.mp3', 0.85],
      ultZap: ['audio/sfx/ult_zap.mp3', 0.42],
      counter: ['audio/sfx/counter_parry.mp3', 0.6],
      bossRoar: ['audio/sfx/boss_roar_deep.mp3', 0.75],
      kill: ['audio/sfx/hit_impact_heavy.mp3', 0.28],
      ui: ['audio/sfx/counter_parry.mp3', 0.22],
      victory: ['audio/kael_skill.mp3', 0.4],
      defeat: ['audio/boss_roar.mp3', 0.5],
      bossTele: ['audio/sfx/magic_skill_burst.mp3', 0.22],
    };
    const VOICE = { kael_atk: 'audio/kael_atk.mp3', kael_skill: 'audio/kael_skill.mp3', lia_ult: 'audio/lia_ult.mp3', boss_roar: 'audio/boss_roar.mp3' };
    const last = {};
    let muted = false;
    let bgm = null, bgmName = 'off';
    let unlocked = false;
    function unlock() { unlocked = true; if (bgmName === 'battle') bgmStart(); }
    function play(name, rate) {
      if (muted || !unlocked) return;
      const s = SFX[name]; if (!s) return;
      const now = performance.now();
      if (last[name] && now - last[name] < 30) return;
      last[name] = now;
      try { const a = new Audio(s[0]); a.volume = Math.min(1, s[1]); a.playbackRate = rate || 1; a.play().catch(() => {}); } catch (e) { /* noop */ }
    }
    function voice(name, gain) {
      if (muted || !unlocked) return;
      const src = VOICE[name]; if (!src) return;
      const now = performance.now();
      if (now - (voice._t || 0) < 900) return;
      voice._t = now;
      try { const a = new Audio(src); a.volume = Math.min(1, 0.5 * (gain || 1)); a.play().catch(() => {}); } catch (e) { /* noop */ }
    }
    function bgmStart() {
      if (muted || !unlocked || bgmName !== 'battle') return;
      if (!bgm) { try { bgm = new Audio('audio/boss_bgm.mp3'); bgm.loop = true; bgm.volume = 0.16; } catch (e) { bgm = null; } }
      if (bgm) bgm.play().catch(() => {});
    }
    function bgmSet(name) {
      bgmName = name;
      if (name === 'battle') bgmStart();
      else if (bgm) { try { bgm.pause(); } catch (e) { /* noop */ } }
    }
    return {
      play, voice, bgm: bgmSet, unlock,
      setMuted(v) { muted = !!v; if (muted && bgm) { try { bgm.pause(); } catch (e) { /* noop */ } } else if (!muted) bgmStart(); },
      isMuted() { return muted; },
    };
  })();
  G.Audio = AUDIO;

  /* ============================================================
   * 부팅
   * ============================================================ */
  const canvas = document.getElementById('game');
  let glr = null, game = null;
  let curCssW = 0, curCssH = 0;

  function fit() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    curCssW = Math.max(240, window.innerWidth || 240);
    curCssH = Math.max(240, window.innerHeight || 240);
    glr.resize(curCssW, curCssH, dpr);
  }

  function drawLoading(p) {
    const gl = glr;
    gl.begin();
    gl.setProj('ui');
    gl.rect(0, 0, W, H, [0.02, 0.03, 0.05], 1);
    gl.text('성문을 여는 중…  ' + Math.round(p * 100) + '%', 640, 330, { size: 26, weight: 700, color: '#9dc4e8', stroke: '#04070d', sw: 4 });
    gl.rect(640 - 140, 372, 280, 8, [0.07, 0.12, 0.18], 1);
    gl.rect(640 - 140, 372, 280 * p, 8, [0.3, 0.6, 1], 1);
    gl.text('2D WebGL · webgl-v0.1', 640, 410, { size: 13, weight: 700, color: '#6f8fb0' });
    gl.flush();
  }

  async function boot() {
    glr = new G.GL2(canvas, { preserve: capture });
    fit();
    window.addEventListener('resize', fit);
    glr.begin(); drawLoading(0.02);
    try {
      await G.loadAssets(glr, (p) => { drawLoading(Math.min(0.99, p)); });
    } catch (e) {
      fail('asset load: ' + e.message);
      drawLoading(0);
      return;
    }
    game = new G.Game(glr);
    window.__GAME = game;
    const qa = qs.get('auto');
    if (qa && ['manual', 'counter', 'full'].indexOf(qa) >= 0) game.autoMode = qa;
    if (qs.get('start') === '1') game.startBattle();
    if (qs.get('auto') === 'full' && qs.get('start') === '1') { /* ok */ }
    window.__debug = makeDebug(game);
    lastT = performance.now();
    requestAnimationFrame(frame);
  }

  /* ============================================================
   * 입력
   * ============================================================ */
  function logicalPos(e) {
    const r = canvas.getBoundingClientRect();
    const dx = (e.clientX - r.left) * (canvas.width / Math.max(1, r.width));
    const dy = (e.clientY - r.top) * (canvas.height / Math.max(1, r.height));
    const f = glr.fit;
    return { x: (dx - f.ox) / f.s, y: (dy - f.oy) / f.s };
  }
  function releaseHeld() {
    if (!game) return;
    game.keys = {};
    game.touchHold = null;
  }
  window.addEventListener('keydown', (e) => {
    if (!game) return;
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)) e.preventDefault();
    game.keys[k] = true;
    AUDIO.unlock();
    if (e.repeat) return;
    if (game.phase === 'title') {
      if (k === 'Enter' || k === ' ' || k === 'j') game.startBattle();
      return;
    }
    if (game.phase === 'victory' || game.phase === 'defeat') {
      if (k === 'Enter') game.startBattle();
      else if (k === 'Escape') { game.resetRun(); game.phase = 'title'; AUDIO.bgm('off'); }
      return;
    }
    if (k === 'j') game.input.attack = true;
    if (k === ' ' || k === 'ArrowUp') game.input.jump = true;
    if (k === 'k') game.input.skill1 = true;
    if (k === 'l') game.input.skill2 = true;
    if (k === 'r' || k === 'c') game.input.coop = true;
    if (k === 'q') game.input.potion = true;
    if (k === 'Shift') game.input.dodge = true;
    if (k === 'Escape' || k === 'p') game.input.pause = true;
    if (k === 'm') game.input.mute = true;
    if (k === 't') game.input.auto = true;
  });
  window.addEventListener('keyup', (e) => {
    if (!game) return;
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    game.keys[k] = false;
  });
  window.addEventListener('blur', releaseHeld);
  document.addEventListener('visibilitychange', () => { if (document.hidden) releaseHeld(); });

  const activePointers = new Map();
  function onDown(e) {
    if (!game) return;
    e.preventDefault();
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    AUDIO.unlock();
    const p = logicalPos(e);
    const act = G.Hud.hit(p.x, p.y, game);
    activePointers.set(e.pointerId, act);
    handleAction(act, true);
  }
  function onMove(e) {
    if (!game || !activePointers.has(e.pointerId)) return;
    const act = activePointers.get(e.pointerId);
    if (act === 'left' || act === 'right') {
      const p = logicalPos(e);
      if (p.x > 900) { // 손을 화면 오른쪽으로 끌면 이동 중지
        game.touchHold = null;
      } else {
        game.touchHold = { left: p.x < 320, right: p.x >= 320 && p.x < 900 };
      }
    }
  }
  function onUp(e) {
    if (!game) return;
    const act = activePointers.get(e.pointerId);
    activePointers.delete(e.pointerId);
    if (act === 'left' || act === 'right') game.touchHold = null;
  }
  function handleAction(act, down) {
    if (!act) return;
    if (act === 'start') { game.startBattle(); return; }
    if (act === 'retry') { game.startBattle(); return; }
    if (act === 'title') { game.resetRun(); game.phase = 'title'; AUDIO.bgm('off'); return; }
    if (act === 'resume') { game.paused = false; return; }
    if (act === 'auto') { game.cycleAuto(); return; }
    if (act === 'pause') { game.input.pause = true; return; }
    if (act === 'mute') { game.input.mute = true; return; }
    if (act === 'left' || act === 'right') { game.touchHold = { left: act === 'left', right: act === 'right' }; return; }
    if (['attack', 'skill1', 'skill2', 'dodge', 'jump', 'coop', 'potion'].includes(act)) game.input[act] = true;
  }
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onUp);
  canvas.addEventListener('lostpointercapture', onUp);
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  /* ============================================================
   * 메인 루프
   * ============================================================ */
  let lastT = 0;
  let fpsAcc = 0, fpsN = 0, fps = 60;
  function frame(now) {
    const realDt = Math.min(0.05, Math.max(0.0001, (now - lastT) / 1000));
    lastT = now;
    fpsAcc += realDt; fpsN++;
    if (fpsAcc > 0.5) { fps = fpsN / fpsAcc; fpsAcc = 0; fpsN = 0; }
    if (game && !game.frozen) {
      try { game.update(realDt); } catch (e) { fail('update: ' + e.message + ' | ' + (e.stack || '').split('\n')[1]); game.frozen = true; }
      try { game.draw(); } catch (e) { fail('draw: ' + e.message + ' | ' + (e.stack || '').split('\n')[1]); game.frozen = true; }
    }
    if (window.__errors.length && window.__errors.length > 20) window.__errors.length = 20;
    requestAnimationFrame(frame);
  }

  /* ============================================================
   * 검증/디버그 훅 (본편 window.__debug 와 비슷한 이름)
   * ============================================================ */
  function makeDebug(g) {
    const d = {
      version: () => G.VERSION,
      state: () => {
        const k = g.kael;
        return {
          phase: g.phase, timeLeft: Math.round(g.timeLeft), time: +g.time.toFixed(2),
          hp: Math.round(k.hp), hpMax: k.hpMax, mp: Math.round(k.mp),
          enemies: g.enemies.filter((e) => e.alive && !e.dying).length,
          bossHp: g.boss ? Math.round(g.boss.hp) : null,
          bossState: g.boss ? g.boss.state : null, bossKind: g.boss ? g.boss.kind : null,
          bossPhase: g.boss ? g.boss.phaseKey : null, bossPhaseIdx: g.boss ? g.boss.phaseIdx : null,
          autoMode: g.autoMode, combo: g.combo, maxCombo: g.stats.maxCombo, damage: Math.round(g.stats.damage),
          kaelState: k.state, comboStep: g.comboStep, x: Math.round(k.x), y: Math.round(k.y), z: +k.z.toFixed(1), facing: k.facing,
          waveIndex: g.waveIndex, zoneIndex: g.zoneIndex, potions: g.potions,
          cooldowns: { skill1: +g.cooldowns.skill1.toFixed(2), skill2: +g.cooldowns.skill2.toFixed(2) },
          kaelSkillActive: +g.kaelSkillActive.toFixed(2),
          coop: { gauge: Math.round(g.coopGauge), active: +g.coopActive.toFixed(2), cd: +g.coopCd.toFixed(2), uses: g.coopUses },
          hitStop: +g.hitStop.toFixed(3), slowT: +g.slowT.toFixed(2), zoom: +g.cam.zoom.toFixed(3), punchZ: +g.cam.punchZ.toFixed(3),
          shakeT: +g.cam.shakeT.toFixed(2), pause: g.paused, muted: g.muted,
          cutin: g.cutin ? g.cutin.kind : null, dialogue: g.dialogue ? g.dialogue.text : null,
          fxCount: g.fx.count, timers: g.timers.length, feel: g.feelLog.slice(-4),
          errors: window.__errors.slice(), version: G.VERSION, fps: +fps.toFixed(1),
          drawCalls: g.gl.drawCalls, quads: Math.round(g.gl.quadCount),
        };
      },
      ultInfo: () => ({ ultLog: g.ultLog.slice(-8), zoom: +g.cam.zoom.toFixed(3), slowT: +g.slowT.toFixed(2), state: g.kael.state, ghosts: g.fx.ghosts.length, fxCount: g.fx.count }),
      heroInfo: () => ({ state: g.kael.state, rig: g.kael.rig.debug(), x: g.kael.x, y: g.kael.y, z: g.kael.z }),
      freeze: () => { g.frozen = true; },
      unfreeze: () => { g.frozen = false; },
      step: (n = 60, dt = 1 / 60) => { for (let i = 0; i < n; i++) g.update(dt); },
      render: () => g.draw(),
      press: (k) => { g.input[k] = true; },
      setAutoMode: (m) => { g.autoMode = m; },
      setKey: (k, v) => { g.keys[k] = v; },
      startBattle: () => g.startBattle(),
      resetTitle: () => { g.resetRun(); g.phase = 'title'; },
      forceBoss: () => g.enterBossPhase(),
      damageBoss: (n) => { if (!g.boss) return null; g.boss.phaseLock = 0; g.boss.takeDamage(n, { crit: false }); return Math.round(g.boss.hp); },
      killBoss: () => { if (g.boss) { const hp = g.boss.hp; g.boss.phaseLock = 0; g.stats.damage += hp; g.boss.takeDamage(hp + 1, { crit: true }); } },
      setBossHp: (ratio) => { if (g.boss) g.boss.hp = Math.max(1, Math.round(g.boss.hpMax * ratio)); return g.boss ? g.boss.hp : null; },
      forceBossPattern: (kind, frac) => {
        const b = g.boss; if (!b || !b.alive) return null;
        b.phaseLock = 0; b.startAttack(kind);
        if (frac != null && b.cfgP) b.stateT = +(b.cfgP.tele * frac).toFixed(3);
        return { kind: b.kind, state: b.state, tele: b.cfgP ? +b.cfgP.tele.toFixed(2) : null };
      },
      setCoopGauge: (v) => { g.coopGauge = v; },
      giveMp: (v) => { g.kael.mp = v; },
      quiet: () => {
        g.autoMode = 'manual';
        g.enemies.forEach((e) => { if (e.alive && !e.dying) e.die(); });
        g.timers.length = 0; g.nextWaveDelay = 999;
        g.attackBuffer = 0; g.queued = { attack: false, skill1: false, skill2: false, dodge: false, potion: false, jump: false, coop: false };
        g.hitStop = 0; g.slowT = 0; g._pendingSettle = null;
        const h = g.kael; h.x = 460; h.y = 588; h.facing = 1; h.state = 'idle'; h.stateT = 0; h.vx = 0; h.vy = 0; h.z = 0; h.vz = 0;
      },
      dummy: (dx, dy, variant, hp) => {
        const h = g.kael;
        const e = new G.Enemy(g, { variant: variant || 'scout', hp: hp || 999999, atk: 20, lv: 3, x: h.x + dx, y: h.y + dy });
        g.enemies.push(e); e.state = 'walk'; e.stateT = 9;
        return e;
      },
      feel: () => g.feelLog.slice(-20),
      log: () => g.log.slice(-20),
      dumpBoss: () => g.boss ? { hp: Math.round(g.boss.hp), hpMax: g.boss.hpMax, state: g.boss.state, kind: g.boss.kind, phase: g.boss.phaseKey, teleTargets: g.boss.teleTargets, phaseLog: g.bossPhaseLog, atkLog: g.boss.atkLog.slice(-8) } : null,
    };
    return d;
  }

  if (document.readyState === 'complete') boot().catch((e) => fail('boot: ' + (e && e.message ? e.message : e)));
  else window.addEventListener('load', () => { boot().catch((e) => fail('boot: ' + (e && e.message ? e.message : e))); });
})();
