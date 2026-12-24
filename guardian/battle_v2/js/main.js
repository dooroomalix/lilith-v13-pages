/* main.js : 부팅, 화면 스케일, 입력 연결, 메인 루프 */
(function () {
  const errBox = document.getElementById('err');
  const errMsg = document.getElementById('errMsg');
  const loadingEl = document.getElementById('loading');
  window.__errors = [];
  function hideLoading() { if (loadingEl) loadingEl.classList.add('hide'); }
  /* build747 — 오류가 나면 이유를 보여 주고 '다시 시도' 버튼으로 스스로 복구할 수 있게 한다 */
  function fail(msg) {
    window.__errors.push(String(msg));
    hideLoading();
    if (!errBox) return;
    errBox.style.display = 'flex';
    const text = window.__errors.slice(-4).join('\n');
    if (errMsg) errMsg.textContent = text; else errBox.textContent = text;
  }
  const errRetry = document.getElementById('errRetry');
  if (errRetry) errRetry.addEventListener('click', () => { try { location.reload(); } catch (_) {} });

  /* build747 — PixiJS(WebGL)를 세울 수 없는 브라우저·웹뷰인지 먼저 확인한다.
     예전에는 Pixi 내부의 영문 예외('CanvasRenderer is not yet implemented')만 빨간 상자에 떴다. */
  function webglAvailable() {
    try {
      if (!window.WebGLRenderingContext) return false;
      const c = document.createElement('canvas');
      const gl = c.getContext('webgl2') || c.getContext('webgl') || c.getContext('experimental-webgl');
      if (!gl) return false;
      const lose = gl.getExtension && gl.getExtension('WEBGL_lose_context');
      if (lose) { try { lose.loseContext(); } catch (_) {} }
      return true;
    } catch (e) { return false; }
  }
  window.addEventListener('error', (e) => fail((e.message || 'error') + ' @ ' + (e.filename || '') + ':' + (e.lineno || '')));
  window.addEventListener('unhandledrejection', (e) => fail('promise: ' + (e.reason && e.reason.message ? e.reason.message : e.reason)));

  const canvas = document.getElementById('game');

  let app = null;
  let game = null;
  let curW = G.W, curH = G.H;

  /* 화면 배치 (Step 9-1)
     가로(1280×720): 지금까지 그대로 — 16:9 판을 화면 안에 맞춰 가운데 둔다.
     세로: 캔버스가 화면을 꽉 채우고, 월드는 폭에 맞춰 축소한 띠로 위쪽에 놓는다.
           HUD·로비는 화면 픽셀 좌표로 다시 배치된다 (hud.relayout / lobby). */
  function measure() {
    const vw = Math.max(240, Math.round(window.innerWidth || 0) || 240);
    const vh = Math.max(240, Math.round(window.innerHeight || 0) || 240);
    const portrait = vw < vh;
    return { vw, vh, portrait, mode: portrait ? 'portrait' : 'landscape' };
  }

  function fit() {
    const m = measure();
    const tw = m.portrait ? m.vw : G.W;
    const th = m.portrait ? m.vh : G.H;
    if (!m.portrait) {
      const s = Math.min(m.vw / G.W, m.vh / G.H);
      canvas.style.width = Math.round(G.W * s) + 'px';
      canvas.style.height = Math.round(G.H * s) + 'px';
    }
    if (app && (tw !== curW || th !== curH)) {
      app.renderer.resize(tw, th);
      curW = tw; curH = th;
    }
    if (m.portrait) {
      canvas.style.width = m.vw + 'px';
      canvas.style.height = m.vh + 'px';
    }
    G.VIEW.mode = m.mode;
    G.VIEW.w = curW;
    G.VIEW.h = curH;
    if (game && game.applyLayout) game.applyLayout(m.mode, curW, curH);
    return m;
  }

  async function boot() {
    if (!webglAvailable()) {
      fail('이 브라우저에서는 게임 그래픽(WebGL)을 켤 수 없습니다.\nChrome 앱에서 다시 열거나, 브라우저 설정의 하드웨어 가속을 켠 뒤 다시 시도해 주세요.');
      return;
    }
    const res = Math.min(window.devicePixelRatio || 1, 2);
    const m0 = measure();
    curW = m0.portrait ? m0.vw : G.W;
    curH = m0.portrait ? m0.vh : G.H;
    G.VIEW.mode = m0.mode;
    G.VIEW.w = curW;
    G.VIEW.h = curH;
    app = new PIXI.Application();
    // 검증(스크린샷) 세션에서만 프레임 버퍼를 보존한다 — ?capture=1
    const capture = typeof location !== 'undefined' && /[?&]capture=1/.test(location.search);
    await app.init({
      canvas,
      width: curW,
      height: curH,
      resolution: res,
      autoDensity: false,
      antialias: true,
      background: 0x05070d,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: capture,
    });
    fit();
    window.addEventListener('resize', fit);
    window.addEventListener('orientationchange', () => setTimeout(fit, 120));

    try {
      await G.Assets.load();
    } catch (e) {
      fail('asset load: ' + e.message + '\n인터넷 연결을 확인한 뒤 다시 시도해 주세요.');
      return;
    }

    // 파츠 리그 목차(rig meta) — 로비 미리보기·전투 출전이 같은 표를 본다
    try { await G.Rigs.loadMeta('assets/rig/meta.json'); } catch (e) { fail('rig meta: ' + e.message); }

    const game2 = new G.Game(app, { skipStartupIntro: true });
    game = game2;
    window.__GAME = game;
    if (game.applyLayout) game.applyLayout(G.VIEW.mode, G.VIEW.w, G.VIEW.h);
    app.ticker.add(() => {
      const dt = Math.min(app.ticker.deltaMS / 1000, 0.05);
      if (game.frozen) return;
      try {
        game.update(dt);
      } catch (e) {
        fail('update: ' + e.message + ' | ' + (e.stack || '').split('\n')[1]);
        app.ticker.stop();
      }
    });

    let kaelControls = { sync() {}, release() {} };
    try {
      kaelControls = G.installKaelControls(game) || kaelControls;
    } catch (e) {
      try { console.warn('kael controls skipped:', e && e.message ? e.message : e); } catch (_) {}
    }
    app.ticker.add(() => kaelControls.sync());

    // ---- 입력 ----
    function localPos(e) {
      const r = canvas.getBoundingClientRect();
      return {
        x: ((e.clientX - r.left) / Math.max(1, r.width)) * G.VIEW.w,
        y: ((e.clientY - r.top) / Math.max(1, r.height)) * G.VIEW.h,
      };
    }
    const active = new Map();
    canvas.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      // Step 16: 모바일 첫 터치에서 오디오 잠금을 확실히 푼다(대기 중 BGM·보이스 재시도 포함)
      G.Sfx.resume('pointer');
      const p = localPos(e);
      active.set(e.pointerId, p);
      // 화면 가장자리 밖으로 손가락이 이동해도 드래그/해제 이벤트를 받는다.
      if (canvas.setPointerCapture) canvas.setPointerCapture(e.pointerId);
      game.handlePointerDown(p.x, p.y, e.pointerId);
    });
    canvas.addEventListener('pointermove', (e) => {
      const p = localPos(e);
      if (active.has(e.pointerId)) game.handlePointerMove(p.x, p.y, e.pointerId);
    });
    const up = (e) => {
      const p = localPos(e);
      if (active.has(e.pointerId)) {
        active.delete(e.pointerId);
        game.handlePointerUp(p.x, p.y, e.pointerId);
      }
    };
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    // 캡처가 외부 요인으로 사라진 경우에도 입력이 붙잡히지 않도록 정리한다.
    canvas.addEventListener('lostpointercapture', up);
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    window.addEventListener('keydown', (e) => {
      const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      game.keys[k] = true;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)) e.preventDefault();
      G.Sfx.resume();
      // 로비에서는 전투 키가 먹지 않는다 — 소리 토글과 Enter(출격), 1/2(스테이지 선택)만
      if (game.phase === 'lobby') {
        if (!e.repeat) {
          if (k === 'm') game.lobby.toggleSound();
          else if (k === 'Enter') { const ch = game.lobby.chosen(); game.deployFromLobby(ch.key, ch.skin); }
          else if (/^[1-9]$/.test(k) && Number(k) <= G.STAGES.length) game.lobby.selectStage(Number(k) - 1);
        }
        return;
      }
      if (!e.repeat && !e.ctrlKey && !e.altKey && !e.metaKey) {
        const skill=G.KaelSkillForKey[k];
        if (skill && game.queueKaelSkill(skill)) { e.preventDefault(); return; }
      }
      /* Step 24 — 키보드 입력에도 그림이 눌린다 (터치 버튼과 같은 피드백) */
      const pressBtn = (key) => { if (game.hud.buttons[key]) game.hud.buttons[key].press = 0.16; };
      if (k === 'j' && !e.repeat) { game.hud.input.attack = true; pressBtn('attack'); }
      if ((k === ' ' || k === 'ArrowUp') && !e.repeat) { game.hud.input.jump = true; pressBtn('jump'); }
      if (k === 'k' && !e.repeat) { game.hud.input.skill1 = true; pressBtn('skill1'); }
      if (k === 'l' && !e.repeat) { game.hud.input.skill2 = true; pressBtn('skill2'); }
      if ((k === 'r' || k === 'c') && !e.repeat) game.hud.input.coop = true;   // 리아 협동 (Step 4-3)
      if (k === 'q' && !e.repeat) { game.hud.input.potion = true; pressBtn('potion'); }
      if (k === 'Shift' && !e.repeat) { game.hud.input.dodge = true; pressBtn('dodge'); }
      if (k === 'h' && !e.repeat) game.toggleDebugBoxes();      // 2.5D 판정 박스 (기본 OFF)
      // 길게 누르는 동안 keydown 반복으로 토글이 여러 번 실행되지 않도록 제한
      if (!e.repeat) {
        if (k === 'Escape' || k === 'p') game.togglePause();
        if (k === 'm') { game.muted = G.Sfx.toggleMute(); }
        if (k === 't') game.cycleAuto();
      }
    });
    window.addEventListener('keyup', (e) => {
      const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      game.keys[k] = false;
    });
    // 앱 전환·전화 수신 중 pointerup이 누락되면 조이스틱이 계속 움직이는 문제 방지.
    function releaseHeldInputs() {
      game.keys = {};
      kaelControls.release();
      for (const [id, pos] of active) game.handlePointerUp(pos.x, pos.y, id);
      active.clear();
      // 히트스톱에 보관된 공격/스킬도 화면 복귀 후 뒤늦게 발동하지 않도록 비운다.
      for (const key of ['queuedAttack', 'queuedSkill1', 'queuedSkill2', 'queuedDodge', 'queuedPotion', 'queuedJump', 'queuedCoop']) {
        game[key] = false;
      }
      // 화면 복귀 후 이전 프레임의 일회성 공격/스킬 입력이 실행되지 않도록 제거.
      for (const key of ['attack', 'skill1', 'skill2', 'dodge', 'potion', 'jump', 'auto', 'pause', 'mute', 'coop', 'judge']) {
        game.hud.input[key] = false;
      }
      // Step 24 — 좌우 이동 아치 버튼도 떨어뜨린다 (눌림 그림·걷기 유지 방지)
      game.hud.releaseMovement();
      game.attackBuffer = 0;
    }
    window.addEventListener('blur', releaseHeldInputs);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) releaseHeldInputs();
    });

    // 이전 내장형 플레이어와의 신호 호환만 유지한다. 이 페이지는 영상을 표시하지 않는다.
    const fromTeaser = new URLSearchParams(location.search).get('entry')==='after-teaser';
    let introHost = '';
    try { if (window.parent !== window && window.parent.location.origin === location.origin) introHost = location.origin; } catch (_) {}
    try {
      const parentURL = new URL(document.referrer);
      if (parentURL.protocol === 'https:' && parentURL.hostname.endsWith('.chatgpt.site')) introHost = parentURL.origin;
      if (parentURL.origin === location.origin) introHost = parentURL.origin;
    } catch (_) {}
    const embeddedIntro = !capture && fromTeaser && window.parent !== window
      && new URLSearchParams(location.search).get('introFlow') === '1'
      && !!introHost;
    // The private intro owns the soundtrack until the actual first wave starts.
    if (embeddedIntro) G.Sfx._bgmScheduled = true;
    try {
      game.enterLobby();
    } catch (e) {
      fail('lobby: ' + (e && e.message ? e.message : e));
    }
    hideLoading();
    if (embeddedIntro) {
      let launched = false;
      const signal = (state) => window.parent.postMessage({kind:'guardian-intro-v1', state}, introHost);
      signal('lobby-ready');
      app.ticker.add(() => {
        if (launched || game.phase !== 'wave') return;
        launched = true;
        signal('battle-started');
        setTimeout(() => G.Sfx._loadBgm(), 250);
      });
    }
    // 보스/몬스터 추가 프레임은 첫 화면을 막지 않고 뒤에서 받는다
    setTimeout(() => { G.Assets.loadLazy(); }, 900);

    // ---- 디버그/검증 훅 ----
    window.__debug = {
      state: () => ({
        phase: game.phase,
        timeLeft: Math.round(game.timeLeft),
        hp: Math.round(game.kael.hp),
        enemies: game.enemies.filter((e) => e.alive && !e.dying).length,
        bossHp: game.boss ? Math.round(game.boss.hp) : null,
        autoMode: game.autoMode,
        combo: game.combo,
        errors: window.__errors,
        lobbyActive: !!(game.lobby && game.lobby.root.visible),
        lobbyChar: game.lobby ? game.lobby.state().char : null,
        fading: !!game._fade,
        kaelState: game.kael.state,
        anim: game.kael.animName,
        frame: game.kael.sprite.currentFrame,
        comboStep: game.comboStep,
        liaMp: Math.round(game.lia.mp),
        liaActive: !!(game.lia && game.lia.active),
        cutin: !!game.cutin,
        bossCutin: !!game.bossCutin,
        bossCutT: +game.bossCutT.toFixed(2),
        bossCutCD: +game.bossCutCD.toFixed(2),
        bossCutKind: game.boss && game.boss.kind || null,
        bossPhase: game.boss ? (game.boss.phaseKey || null) : null,
        bossPhaseIdx: game.boss ? game.boss.phaseIdx : null,
        bossPhaseLock: game.boss ? +game.boss.phaseLock.toFixed(2) : null,
        bossPhaseLog: game.bossPhaseLog.slice(-6),
        ending: { active: !!game.endingActive, step: game.endingStep, t: +game.endingT.toFixed(2) },
        bossAtkLog: game.boss && game.boss.atkLog ? game.boss.atkLog.slice(-12) : [],
        dialogue: game.dialogueC ? game.lastLine : null,
        bossAura: game.boss && game.boss.aura ? game.boss.aura.alpha : null,
        z: game.kael.z, vz: game.kael.vz, groundY: game.kael.y,
        jumping: game.kael.z > 0,
        bossTele: game.boss && game.boss.state === 'windup' ?
          (game.boss.teleTargets || []).map(q=>({kind:game.boss.kind,x:q.x,y:q.y,r:q.r,left:Math.max(0,game.boss.cfg.tele-game.boss.stateT)})) : [],
        support: game.support.state(),
        supportLog: game.support.log.slice(-8),
        stun: game.enemies.filter((e) => e.alive && e.stunT > 0).length,
        defDown: game.enemies.filter((e) => e.alive && e.defDown > 0).length +
          (game.boss && game.boss.defDown > 0 ? 1 : 0),
        feel: game.feelLog.slice(-8),
        feelLog: game.feelLog.slice(-8),
        hitStop: +game.hitStop.toFixed(3),
        shakeAmp: +(game.scene.shakeAmp || 0).toFixed(1),
        audio: G.Sfx.mixState ? G.Sfx.mixState() : null,
        stage: game.stage ? { key: game.stage.key, order: game.stage.order, name: game.stage.name } : null,
        zone: game.zoneInfo ? game.zoneInfo() : null,
        coop: game.coopState ? game.coopState() : null,
      }),
      /* build740 — 궁극기 4대 요소 검증용 한 번에 보기 */
      ultInfo: () => {
        const k = game.kael;
        const rd = (k && k.rig && k.rig.debug) ? k.rig.debug() : null;
        return {
          state: k ? k.state : null,
          stateT: k ? +k.stateT.toFixed(3) : null,
          x: k ? Math.round(k.x) : null,
          pose: rd ? rd.pose : null,
          body: rd ? rd.body : null,
          ghosts: game.fx.ghosts,
          fxCount: game.fx.count,
          fxLog: game.fx.log.slice(-12),
          fxKinds: Object.assign({}, game.fx.kindCount || {}),
          zoom: +game.scene.zoom.toFixed(3),
          zoomEff: +(game.scene.zoom * (game.scene.punchZ || 1)).toFixed(3),
          camShift: { x: +game.scene.camShift.x.toFixed(1), y: +game.scene.camShift.y.toFixed(1) },
          /* build746 — 카엘·보스가 실제 화면 어디에 있는지 (프레임 이탈 실측) */
          kaelScreen: (k ? (() => { const q = game.scene.worldToScreen(k.x, k.centerY); return { x: +q.x.toFixed(1), y: +q.y.toFixed(1) }; })() : null),
          bossScreen: (game.boss ? (() => { const q = game.scene.worldToScreen(game.boss.x, game.boss.centerY); return { x: +q.x.toFixed(1), y: +q.y.toFixed(1) }; })() : null),
          frameSpan: game.scene._frameSpan || null,
          ultPlanLog: (G.Sfx._ultPlanLog || []).slice(-8),
          slowT: +(game.slowT || 0).toFixed(2),
          hitStop: +game.hitStop.toFixed(3),
          time: +game.time.toFixed(3),
          ult: (game.ultLog || []).slice(-10),
          sfx: G.Sfx.counts,
          samples: G.Sfx.sampleCount === undefined ? null : G.Sfx.sampleCount,
          sampleLog: (G.Sfx.sampleLog || []).slice(-8),
          cueCount: (G.Sfx._cueLog || []).length,
          sheets: game.fx.sheetLog.slice(-6),
        };
      },
      animInfo: () => Object.fromEntries(Object.entries(G.Assets.anim).map(([k, v]) => [k, { n: v.frames.length, fw: v.fw, fh: v.fh }])),
      dismissIntro: () => game._dismissIntro(),
      stopTicker: () => app.ticker.stop(),
      startTicker: () => app.ticker.start(),
      freeze: () => { game.frozen = true; },
      unfreeze: () => { game.frozen = false; },
      step: (n = 60, dt = 1 / 60) => { for (let i = 0; i < n; i++) game.update(dt); },
      render: () => app.renderer.render(app.stage),
      setAutoMode: (m) => { game.autoMode = m; },
      press: (k) => {
        game.hud.input[k] = true;
        /* Step 24 — 키보드 입력에도 그림이 눌린다 (터치와 같은 피드백) */
        const b = game.hud.buttons;
        if (b && b[k]) b[k].press = 0.16;
      },
      killBoss: () => { if (game.boss) { game.stats.damage += Math.round(game.boss.hp); game.boss.takeDamage(99999, { crit: true }); } },
      forceBoss: () => game.enterBossPhase(),
      /* Step 25 — 검증용: 정밀 회피 반격 창을 직접 열고 닫는다 (표식 표시 확인) */
      forcePerfectWindow: (v) => { game.perfectWindow = !!v; return game.perfectWindow; },
      dodgeLog: () => game.dodgeLog.slice(),
      /* Step 27 — 검증용: 보스 패턴을 지정해 예고를 세우고 진행률(frac)을 바로 맞춘다 */
      forceBossPattern: (kind, frac) => {
        const b = game.boss;
        if (!b || !b.alive) return null;
        b.startAttack(kind);
        if (frac != null && b.cfg) b.stateT = +(b.cfg.tele * frac).toFixed(3);
        try { b.update(0.0001, game.time, game.kael); } catch (e) { /* 다음 프레임에 다시 그린다 */ }
        return { kind: b.kind, state: b.state, tele: b.cfg ? +b.cfg.tele.toFixed(2) : null, t: +b.stateT.toFixed(2) };
      },
      /* Step 27 — 검증용: 회피 무적 상태로 타격을 받아 본다(피해 0 + 표식 확인) */
      dodgeProbe: (perfect) => {
        const k = game.kael;
        if (!k) return null;
        const hp0 = k.hp;
        const x0 = k.x, y0 = k.y;
        k.state = 'dodge';
        k.stateT = 0.30;                 // 누른 지 한참 지난 회피 = 일반 회피 기준
        k.invuln = 0.40;
        k.dodgeCD = 1.85;
        k.dodgeDir = k.facing || 1;
        game.dodgePerfectT = perfect ? 0.9 : 0;   // 완벽 회피는 반격 창을 쓴 경우와 같은 표시
        game.damageHero(30, k.x + 40);
        return { hpBefore: Math.round(hp0), hpAfter: Math.round(k.hp), x: Math.round(x0), y: Math.round(y0),
          log: game.dodgeLog.slice(-1) };
      },
      // ---- Step 9-2 : 보스 2페이즈 ----
      setBossHp: (ratio) => {
        if (!game.boss) return null;
        game.boss.hp = G.clamp(Math.round(game.boss.hpMax * ratio), 1, game.boss.hpMax);
        return Math.round(game.boss.hp);
      },
      damageBoss: (n) => {
        if (!game.boss) return null;
        game.boss.takeDamage(n, {});
        return Math.round(game.boss.hp);
      },
      bossPhaseInfo: () => (game.boss ? {
        key: game.boss.phaseKey, idx: game.boss.phaseIdx, lock: +game.boss.phaseLock.toFixed(2),
        hp: Math.round(game.boss.hp), hpMax: game.boss.hpMax,
        phases: game.boss.phases ? game.boss.phases.map((p) => p.key) : null,
        atk: game.boss.phaseCfg ? game.boss.phaseCfg.atk : null,
        tele: game.boss.phaseCfg ? game.boss.phaseCfg.tele : null,
        dmg: game.boss.phaseCfg ? game.boss.phaseCfg.dmg : null,
        pool: game.boss.phaseCfg ? game.boss.phaseCfg.pool : null,
        chain: game.boss.phaseCfg ? game.boss.phaseCfg.chain : 0,
        teleDrawn: game.boss.tele ? game.boss.tele.alpha : null,
      } : null),
      /* Step 18 — 4스테이지 전용 3페이즈·패턴 기록 */
      bossPhases: () => (game.boss && game.boss.phases ? game.boss.phases.map((p) => ({
        key: p.key, label: p.label, min: p.min, atk: p.atk, tele: p.tele, dmg: p.dmg,
        radius: p.radius, pool: p.pool.slice(), chain: p.chain, adds: p.adds, aura: p.aura || null,
        cut: p.cut ? { move: p.cut.move, en: p.cut.en, line: p.cut.line, tone: p.cut.tone || null } : null,
      })) : []),
      bossPatternLog: () => ({
        atk: game.boss && game.boss.atkLog ? game.boss.atkLog.slice() : [],
        ring: game.boss && game.boss.ringLog ? game.boss.ringLog.slice() : [],
        burst: game.boss && game.boss.burstLog ? game.boss.burstLog.slice() : [],
        counts: game.boss && game.boss.patternCount ? { ...game.boss.patternCount } : {},
      }),
      endingInfo: () => ({
        phase: game.phase, active: !!game.endingActive, step: game.endingStep,
        t: +game.endingT.toFixed(2), log: game.endingLog.slice(),
        texts: (() => { const out = []; const walk = (n) => { if (!n) return; if (typeof n.text === 'string' && n.text) out.push(n.text); if (n.children) n.children.forEach(walk); }; walk(game.endingC); return out; })(),
        hudVisible: !!(game.hud && game.hud.root.visible),
      }),
      skipEnding: () => { if (game.endingActive && game.endingT > 0.45) game._advanceEnding(); return game.endingStep; },
      finishEnding: () => { if (game.endingActive) game._finishEnding(); return game.phase; },
      bossAtkLog: () => (game.boss && game.boss.atkLog ? game.boss.atkLog.slice() : []),
      phaseLog: () => game.bossPhaseLog.slice(),
      dialogueTexts: () => {
        const out = [];
        const walk = (n) => { if (!n) return; if (typeof n.text === 'string') out.push(n.text); if (n.children) n.children.forEach(walk); };
        walk(game.dialogueC);
        return out;
      },
      setAuto: (m) => { game.autoMode = m; },
      forceSupport: (k, instant) => game.support.fire(k, { instant: !!instant }),
      feelLog: () => game.feelLog.slice(),
      clearFeelLog: () => { game.feelLog.length = 0; },
      audioState: () => G.Sfx.mixState(),
      // ---- Step 16 : 오디오 믹스·잠금 해제·백그라운드 복귀 검증 훅 ----
      audioInfo: () => G.Sfx.mixState(),
      audioUnlock: (via) => G.Sfx.resume(via || 'debug'),
      audioReset: (base) => G.Sfx.resetMix(base),
      audioBackground: (via) => G.Sfx._onBackground(via || 'debug'),
      audioForeground: (via) => G.Sfx._onForeground(via || 'debug'),
      audioRetryVoice: () => G.Sfx._retryPendingVoice(),
      supportCd: (sec) => { Object.keys(game.support.ally).forEach((k) => { game.support.ally[k].cd = Math.max(0, sec); }); },
      setKaelHp: (ratio) => { game.kael.hp = Math.max(1, Math.round(game.kael.hpMax * ratio)); },
      attack: () => game.hud.input.attack = true,
      // ---- Step 8 : 2.5D 사각 링 판정 ----
      toggleBoxes: (on) => game.toggleDebugBoxes(on),
      // ---- Step 10-2 : 판정 표시 · 몸통 겹침 방지 · 오토 이동 ----
      setJudge: (on) => game.toggleDebugBoxes(on),
      judgeInfo: () => ({
        on: !!game.debugBoxes, t: +game.debugT.toFixed(2),
        shapes: (game.judgeShapes || []).slice(0, 60),
        trails: (game.hitTrails || []).map((t) => ({ x: Math.round(t.x), y: Math.round(t.y), f: t.f, reach: t.reach, t: +t.t.toFixed(2) })),
        marks: (game.hitMarks || []).map((m) => ({ x: Math.round(m.x), y: Math.round(m.y), t: +m.t.toFixed(2) })),
        lane: G.LANE, pushbox: G.PUSHBOX,
        strokes: { scale: +game._judgeScale().toFixed(2), attack: +(2.6 * game._judgeScale()).toFixed(2),
          hurt: +(2.2 * game._judgeScale()).toFixed(2), enemy: +(2.0 * game._judgeScale()).toFixed(2),
          trail: +(1.2 * game._judgeScale()).toFixed(2) },
        cam: { scale: +(G.VIEW.cam.scale || 1).toFixed(3), zoom: +(G.VIEW.cam.zoom || 1).toFixed(2), active: !!G.VIEW.cam.active },
        hudBtn: game.hud && game.hud.buttons.judge ? { ...game.hud.buttons.judge } : null,
      }),
      pushboxInfo: () => {
        const live = game.enemies.filter((e) => e.alive && !e.dying && e !== game.boss);
        const pairs = [];
        let minD = null;
        for (let i = 0; i < live.length; i++) {
          for (let j = i + 1; j < live.length; j++) {
            const a = live[i], b = live[j];
            const dx = Math.abs(b.x - a.x);
            const dy = Math.abs((b.y || 0) - (a.y || 0));
            if (dy >= G.PUSHBOX.lane) continue;                 // 다른 레인은 겹침 계산 대상이 아니다
            pairs.push({ ax: +a.x.toFixed(1), bx: +b.x.toFixed(1), dx: +dx.toFixed(1), dy: +dy.toFixed(1) });
            if (minD == null || dx < minD) minD = dx;
          }
        }
        return {
          lane: G.PUSHBOX,
          enemyEnemy: G.PUSHBOX.enemyEnemy,
          enemyMinDist: minD == null ? null : +minD.toFixed(1),
          enemyPairs: pairs,
          enemyOverlaps: pairs.filter((p) => p.dx < G.PUSHBOX.enemyEnemy - 0.01).length,
          hero: { x: Math.round(game.kael.x), y: Math.round(game.kael.y), facing: game.kael.facing },
          enemies: game.enemies.filter((e) => e.alive && !e.dying).map((e) => ({
            x: Math.round(e.x), y: Math.round(e.y), dx: Math.round(e.x - game.kael.x), dy: Math.round(e.y - game.kael.y),
          })),
          boss: game.boss ? { x: Math.round(game.boss.x), y: Math.round(game.boss.y),
            dx: Math.round(game.boss.x - game.kael.x), dy: Math.round(game.boss.y - game.kael.y) } : null,
        };
      },
      autoMoveInfo: () => {
        const t = game._nearestEnemy();
        return {
          mode: game.autoMode,
          target: t ? { x: Math.round(t.x), dx: Math.round(t.x - game.kael.x), boss: t === game.boss } : null,
          hero: { x: Math.round(game.kael.x), y: Math.round(game.kael.y), facing: game.kael.facing, state: game.kael.state },
        };
      },
      laneInfo: () => ({
        lane: G.LANE, ring: G.RING, spawn: G.SPAWN,
        hero: { x: Math.round(game.kael.x), y: Math.round(game.kael.y), facing: game.kael.facing },
        enemies: game.enemies.filter((e) => e.alive && !e.dying).map((e) => ({
          x: Math.round(e.x), y: Math.round(e.y), facing: e.facing,
          state: e.state, atkDir: e.atkDir, atkY: Math.round(e.atkY == null ? e.y : e.atkY),
        })),
        boss: game.boss ? { x: Math.round(game.boss.x), y: Math.round(game.boss.y), facing: game.boss.facing } : null,
        debugOn: !!game.debugBoxes,
      }),
      // 검증용: 지금 위치의 적에게 정면 공격을 한 번 넣고 데미지 변화를 돌려받는다
      probeStrike: (opts) => {
        const h = game.kael;
        const o = opts || {};
        const before = game.stats.damage;
        if (o.facing) h.facing = o.facing;
        if (o.heroY != null) { h.y = o.heroY; h.obj.y = h.y; }
        if (o.enemyX != null && game.enemies[0]) {
          game.enemies[0].x = o.enemyX; game.enemies[0].obj.x = o.enemyX;
        }
        if (o.enemyY != null && game.enemies[0]) {
          game.enemies[0].y = o.enemyY; game.enemies[0].obj.y = o.enemyY;
        }
        game.heroStrike(h, h.atkCfg || { reach: 252, dmg: 1, spread: 1.3, ang: -0.3 }, 0);
        return Math.round(game.stats.damage - before);
      },
      // ---- 로비(성문 대기실) ----
      lobbyInfo: () => game.lobby.state(),
      lobbyHits: () => game.lobby.hits(),
      sortie: () => { if (game.phase === 'lobby') game.sortie(); },
      enterLobby: () => game.enterLobby(),
      // ---- Step 7 : 캐릭터·스킨 출전 / 관절 리그 ----
      deploy: (key, skin) => game.deployFromLobby(key, skin),
      lobbySelect: (key) => {
        const i = G.CHARS.order.indexOf(key);
        if (i >= 0) game.lobby.select(i);
        return game.lobby.state();
      },
      lobbySkin: (skin) => { game.lobby.setSkin(skin); return game.lobby.state(); },
      heroInfo: () => {
        const h = game.kael;
        if (!h) return null;
        return {
          char: h.char ? h.char.key : null, skin: h.skin,
          name: h.name, hp: Math.round(h.hp), hpMax: h.hpMax, atk: h.atk,
          rig: !!h.rig, rigKey: h.rig ? h.rig.key : null,
          parts: h.rig ? h.rig.partNames.length : 0,
          state: h.state, facing: h.facing,
          pose: h.rig ? h.rig.debug() : null,
          skill: h.char ? h.char.skill.name : null,
          ult: h.char ? h.char.ult.name : null,
        };
      },
      enemyInfo: () => game.enemies.filter((e) => e.alive && !e.dying).map((e) => ({
        variant: e.variant, hp: Math.round(e.hp), state: e.state,
        rig: !!e.rig, parts: e.rig ? e.rig.partNames.length : 0,
        pose: e.rig ? e.rig.debug() : null,
      })),
      bossInfo: () => (game.boss ? {
        name: game.boss.name, hp: Math.round(game.boss.hp), state: game.boss.state,
        rig: !!game.boss.rig, parts: game.boss.rig ? game.boss.rig.partNames.length : 0,
        pose: game.boss.rig ? game.boss.rig.debug() : null,
      } : null),
      rigTurn: (which) => {
        const t = which === 'boss' ? game.boss : which === 'enemy' ? game.enemies.find((e) => e.alive) : game.kael;
        return t && t.rig ? t.rig.turnLog.slice(-6) : null;
      },
      spawnElite: () => { const e = game._spawnEnemy({ hp: 360, atk: 20 }, 980, 'elite'); return e ? e.variant : null; },
      // ---- 스테이지 · 구역 (Step 4-3) ----
      setStage: (i) => { game.setStage(i); if (game.lobby) game.lobby.syncStage(); return game.stage.key; },
      stages: () => G.STAGES.map((s) => ({ key: s.key, order: s.order, name: s.name, zones: s.zones.map((z) => z.name) })),
      // ---- Step 9-3 : 3스테이지 확장 ----
      stageLoad: () => G.STAGES.map((s) => G.stageLoad(s)),
      stageLookInfo: () => ({
        stage: game.stage ? game.stage.key : null,
        order: game.stage ? game.stage.order : null,
        look: game.scene ? game.scene.stageLook : null,
        bgTint: game.scene && game.scene.bg ? game.scene.bg.tint : null,
        citadel: !!(game.scene && game.scene.citadelC && game.scene.citadelC.visible),
        sanctum: !!(game.scene && game.scene.sanctumC && game.scene.sanctumC.visible),
        looks: game.scene && game.scene.lookAnims
          ? game.scene.lookAnims.reduce((o, L) => { o[L.key] = !!(L.c && L.c.visible); return o; }, {}) : null,
        warmTint: game.scene && game.scene.warmGlow ? game.scene.warmGlow.tint : null,
        ringTint: game.scene && game.scene.ringG ? game.scene.ringG.tint : null,
        floorTint: game.scene && game.scene.floorGlow ? game.scene.floorGlow.tint : null,
        beamTint: game.scene && game.scene.beamList && game.scene.beamList[0] ? game.scene.beamList[0].s.tint : null,
        lookChildren: game.scene && game.scene.citadelC ? game.scene.citadelC.children.length : 0,
        area: game.zoneInfo ? game.zoneInfo().area : null,
        bossArea: game.stage ? game.stage.bossArea : null,
        reward: game.stage ? game.stage.reward : null,
        bossHp: game.stage ? game.stage.bossHp : null,
        bossTime: game.stage ? game.stage.bossTime : null,
        timeLimit: game.stage ? game.stage.timeLimit : null,
      }),
      resultTexts: () => {
        const out = [];
        const walk = (n) => { if (!n) return; if (typeof n.text === 'string' && n.text) out.push(n.text); if (n.children) n.children.forEach(walk); };
        walk(game.overlay);
        return out;
      },
      /* Step 23 — 신규 UI 자산 적용 상태 (체력바 틀 · 스킬 버튼 그림 · 자동전투 토글)
         자산이 실제로 로드됐는지, 지금 어느 상태 그림이 떠 있는지 그대로 돌려준다. */
      hudUI: () => {
        const h = game.hud;
        if (!h) return null;
        const tex = G.Assets.tex || {};
        const box = (o) => {
          if (!o || o.destroyed || !o.visible) return null;
          const b = o.getBounds();
          return { x: +b.x.toFixed(1), y: +b.y.toFixed(1), w: +b.width.toFixed(1), h: +b.height.toFixed(1) };
        };
        const skillTex = h.skillArt ? h.skillArt.texture : null;
        const autoTex = h.autoArt ? h.autoArt.texture : null;
        return {
          assets: {
            hp: !!tex.uiHpFrame, boss: !!tex.uiBossEmpty, bossFill: !!tex.uiBossFill, bossSlash: !!tex.uiBossSlash,
            bossStaged: [!!tex.uiBossEmpty1, !!tex.uiBossEmpty2, !!tex.uiBossEmpty3],
            skillReady: !!tex.uiSkillReady, skillCool: !!tex.uiSkillCool,
            window: !!(tex.uiRewardWinClaim || tex.uiRewardWindow), slot: !!tex.uiRewardSlot, coin: !!tex.uiRewardCoin,
            claim: !!(tex.uiRewardClaim || tex.uiRewardWinClaim), claimed: !!(tex.uiRewardClaimed || tex.uiRewardWinClaimed),
            autoOn: !!tex.uiAutoOn, autoOff: !!tex.uiAutoOff,
            jumpCue: !!tex.uiCueJump, bossTrail: !!tex.uiBossTrail,
            stompCue: !!tex.uiStompCue, stompWave: !!tex.uiStompWave, stompGlow: !!tex.uiStompGlow,
          },
          hp: { box: box(h.hpFrame), hole: h._hpHole ? h._hpHole() : null,
            track: h._hpTrack || null, fill: h._hpFill || null },
          boss: { crop: false, box: box(h.bossFrame), hole: h.bossUI ? h.bossUI.track : null,
            staged: !!(h.bossUI && h.bossUI.staged), framePhase: h._framePhase || null,
            frameTex: (h.bossFrame && h.bossFrame.texture === tex.uiBossEmpty1) ? 'P1'
              : (h.bossFrame && h.bossFrame.texture === tex.uiBossEmpty2) ? 'P2'
                : (h.bossFrame && h.bossFrame.texture === tex.uiBossEmpty3) ? 'P3'
                  : (h.bossFrame && h.bossFrame.texture === tex.uiBossEmpty) ? 'single' : null,
            badgeVisible: !!(h.bossPhaseText && h.bossPhaseText.visible),
            fillSprite: h.bossFill ? { w: +h.bossFill.width.toFixed(1), h: +h.bossFill.height.toFixed(1) } : null,
            track: h._bossTrack || null, fill: h._bossFill || null, frame: h.bossUI || null,
            portrait: !!h.bossPortrait, aspect: +(h.bossAspect || 0).toFixed(4),
            ghost: h._bossGhostP === undefined ? null : +h._bossGhostP.toFixed(4),
            trail: h._bossTrail || null,
            trailOn: !!(h.bossTrail && h.bossTrail.visible),
            trailTex: !!(h.bossTrail && h.bossTrail.texture),
            nameBox: box(h.bossName), badgeBox: box(h.bossPhaseText), hpBox: box(h.bossHpText),
            slash: h.bossSlash ? { alpha: +h.bossSlash.alpha.toFixed(3), visible: !!h.bossSlash.visible } : null },
          skill: {
            art: box(h.skillArt),
            state: (h.skillArt && h.skillArt.visible)
              ? (skillTex === tex.uiSkillCool ? 'cooldown' : (skillTex === tex.uiSkillReady ? 'ready' : null))
              : null,
            cd: game.cooldowns ? +game.cooldowns.skill1.toFixed(2) : null,
          },
          auto: {
            mode: game.autoMode, on: game.autoMode !== 'manual',
            art: box(h.autoArt),
            tex: autoTex === tex.uiAutoOn ? 'on' : (autoTex === tex.uiAutoOff ? 'off' : null),
          },
          /* Step 25 — 물약 그림·수량 배지, 스킬2 준비 배지, 정밀 회피 표식 */
          potion: {
            count: game.potions,
            art: box(h.potionArt),
            tex: !h.potionArt || !h.potionArt.visible ? null : (h.potionArt.texture === tex.uiPotionFull ? 'full' : (h.potionArt.texture === tex.uiPotionEmpty ? 'empty' : null)),
            badge: box(h.potionBadge),
            label: h.potionLabel ? h.potionLabel.text : null,
            labelPos: h.potionLabel ? { x: +h.potionLabel.x.toFixed(1), y: +h.potionLabel.y.toFixed(1) } : null,
          },
          skillBadge: {
            art: box(h.skillBadge),
            tex: !h.skillBadge || !h.skillBadge.visible ? null : (h.skillBadge.texture === tex.uiSkillBadgeCool ? 'cool' : (h.skillBadge.texture === tex.uiSkillBadgeReady ? 'ready' : null)),
            cd: game.cooldowns ? +game.cooldowns.skill2.toFixed(2) : null,
          },
          /* Step 30 — 발구르기(지진파): 발밑 예고 표식 · 퍼지는 파도 · 바닥 잔광 */
          stomp: {
            cue: box(game.boss && game.boss.cueArt),
            cueTex: !!(game.boss && game.boss.cueArt && game.boss.cueArt.visible
              && game.boss.cueArt.texture === tex.uiStompCue),
            cueAlpha: game.boss && game.boss.cueArt ? +game.boss.cueArt.alpha.toFixed(3) : null,
            wave: (game.boss && game.boss.wave) ? {
              R: Math.round(game.boss.wave.R), x0: Math.round(game.boss.wave.x0), y0: Math.round(game.boss.wave.y0),
              band: Math.round(game.boss.wave.band),
              hit: !!game.boss.wave.hit, t: +game.boss.wave.t.toFixed(2),
            } : null,
            art: box(game.boss && game.boss.waveArt),
            artTex: !!(game.boss && game.boss.waveArt && game.boss.waveArt.visible
              && game.boss.waveArt.texture === tex.uiStompWave),
            glow: box(game.boss && game.boss.stompGlow),
            glowOn: !!(game.boss && game.boss.stompGlow && game.boss.stompGlow.visible),
            logN: (game.boss && game.boss.waveLog) ? game.boss.waveLog.length : 0,
          },
          cue: {
            window: !!game.perfectWindow,
            art: box(h.cue),
            tex: h.cue && h.cue.visible && h.cue.texture === tex.uiCueDodge ? 'dodge' : null,
            /* Step 29 — 점프 회피 안내(심연 균열·봉인 파동·봉인 사선) */
            jump: {
              art: box(h.cueJump),
              tex: h.cueJump && h.cueJump.visible && h.cueJump.texture === tex.uiCueJump ? 'jump' : null,
              alpha: h.cueJump ? +h.cueJump.alpha.toFixed(3) : null,
              win: h._jumpCue ? { left: h._jumpCue.left, kind: h._jumpCue.kind } : null,
            },
            kael: game.kael ? { x: +game.kael.x.toFixed(1), y: +game.kael.y.toFixed(1) } : null,
            kaelBox: (() => { try { const b = game.kael.obj.getBounds();
              return { x: +b.x.toFixed(1), y: +b.y.toFixed(1), w: +b.width.toFixed(1), h: +b.height.toFixed(1) }; }
              catch (e) { return null; } })(),
          },
          /* Step 24 — 전투·이동 버튼 그림 상태 (실제 입력·쿨타임·이동 연동) */
          btns: {
            attack: h.artBtns && h.artBtns.attack ? h.artBtns.attack.sprite.texture === tex.uiAttackPressed ? 'pressed'
              : (h.artBtns.attack.sprite.texture === tex.uiAttackNormal ? 'normal' : null) : null,
            jump: h.artBtns && h.artBtns.jump ? h.artBtns.jump.sprite.texture === tex.uiJumpPressed ? 'pressed'
              : (h.artBtns.jump.sprite.texture === tex.uiJumpNormal ? 'normal' : null) : null,
            dodge: h.artBtns && h.artBtns.dodge ? ((((game.kael && game.kael.dodgeCD) || 0) > 0) ? 'cooldown'
              : (h.artBtns.dodge.sprite.texture === tex.uiDodgeReady ? 'ready' : null)) : null,
            /* Step 28 — 회피 대기: 준비 그림 + 어두운 틴트 + 모래시계 표식 (그림 교체 없음) */
            dodgeArt: h.artBtns && h.artBtns.dodge ? {
              tex: h.artBtns.dodge.sprite.texture === tex.uiDodgeReady ? 'ready'
                : (h.artBtns.dodge.sprite.texture === tex.uiDodgeCool ? 'cool' : null),
              tint: '#' + ((h.artBtns.dodge.sprite.tint || 0xffffff) >>> 0).toString(16).padStart(6, '0'),
              box: box(h.artBtns.dodge.sprite),
              mark: box(h.dodgeMark),
              markOn: !!(h.dodgeMark && h.dodgeMark.visible),
              markTex: !!(h.dodgeMark && h.dodgeMark.texture),
            } : null,
            moveLeft: h.artBtns && h.artBtns.moveLeft ? h.artBtns.moveLeft.sprite.texture === tex.uiMoveLeftPressed ? 'pressed'
              : (h.artBtns.moveLeft.sprite.texture === tex.uiMoveLeftNormal ? 'normal' : null) : null,
            moveRight: h.artBtns && h.artBtns.moveRight ? h.artBtns.moveRight.sprite.texture === tex.uiMoveRightPressed ? 'pressed'
              : (h.artBtns.moveRight.sprite.texture === tex.uiMoveRightNormal ? 'normal' : null) : null,
            dodgeCD: +((game.kael && game.kael.dodgeCD) || 0).toFixed(2),
            hold: h.hold ? { left: h.hold.left, right: h.hold.right } : null,
            assets: {
              attackN: !!tex.uiAttackNormal, attackP: !!tex.uiAttackPressed,
              jumpN: !!tex.uiJumpNormal, jumpP: !!tex.uiJumpPressed,
              dodgeR: !!tex.uiDodgeReady, dodgeC: !!tex.uiDodgeCool,
              moveLN: !!tex.uiMoveLeftNormal, moveLP: !!tex.uiMoveLeftPressed,
              moveRN: !!tex.uiMoveRightNormal, moveRP: !!tex.uiMoveRightPressed,
            },
          },
          /* Step 27 — 예고 아트·회피 성공 표식 (자산 로드 + 지금 화면 상태) */
          teleArt: {
            assets: {
              multi1: !!tex.uiMultiRing1, multi2: !!tex.uiMultiRing2, multi3: !!tex.uiMultiRing3,
              slamEarly: !!tex.uiBossSlamEarly, slamImminent: !!tex.uiBossSlamImminent,
              chargeEarly: !!tex.uiBossChargeEarly, chargeImminent: !!tex.uiBossChargeImminent,
            },
            kind: game.boss ? game.boss.kind : null,
            on: !!(game.boss && game.boss.teleArtOn),
            sprites: game.boss && game.boss.teleArt ? game.boss.teleArt.map((sp) => {
              const keys = ['uiMultiRing1', 'uiMultiRing2', 'uiMultiRing3', 'uiBossSlamEarly', 'uiBossSlamImminent', 'uiBossChargeEarly', 'uiBossChargeImminent'];
              const k = keys.find((kk) => tex[kk] && sp.texture === tex[kk]) || null;
              return { vis: !!sp.visible, tex: k, w: Math.round(sp.width), h: Math.round(sp.height),
                x: Math.round(sp.x), y: Math.round(sp.y), rot: +(sp.rotation || 0).toFixed(3), alpha: +(sp.alpha || 0).toFixed(2) };
            }) : [],
          },
          dodgeFx: {
            assets: { perfect: !!tex.uiDodgePerfect, normal: !!tex.uiDodgeNormal },
            markers: (h.dodgeFx || []).filter((sp) => sp.visible).map((sp) => {
              const b = sp.getBounds();
              return { perfect: !!sp.perfect, dir: sp.dir, alpha: +sp.alpha.toFixed(2), life: +sp.life.toFixed(2),
                tex: sp.texture === tex.uiDodgePerfect ? 'perfect' : (sp.texture === tex.uiDodgeNormal ? 'normal' : null),
                box: { x: +b.x.toFixed(1), y: +b.y.toFixed(1), w: +b.width.toFixed(1), h: +b.height.toFixed(1) } };
            }),
            log: game.dodgeLog.slice(-6),
          },
        };
      },
      /* Step 23 — 승리 보상창(보상 슬롯·금화·보상 받기↔수령 완료) 상태 */
      rewardInfo: () => {
        const tex = G.Assets.tex || {};
        const box = (o) => {
          if (!o || o.destroyed) return null;
          const b = o.getBounds();
          return { x: +b.x.toFixed(1), y: +b.y.toFixed(1), w: +b.width.toFixed(1), h: +b.height.toFixed(1) };
        };
        const win = (game.overlay && game.overlay.children) ? game.overlay.children.find((c) => c.isSprite && (c.texture === tex.uiRewardWinClaim || c.texture === tex.uiRewardWinClaimed || c.texture === tex.uiRewardWindow)) : null;
        return {
          active: !!game.resultActive,
          window: box(game.rewardWindowSprite || win),
          slot: box(game.rewardSlot),
          coin: box(game.rewardCoin),
          claim: box(game.claimSprite),
          claimBtn: game.resultClaimBtn ? { ...game.resultClaimBtn } : null,
          claimed: !!game.rewardClaimed,
          claimTex: game.rewardWinTex || (!game.claimSprite ? null : (game.claimSprite.texture === tex.uiRewardClaimed ? 'claimed' : 'claim')),
          rewardText: game.rewardText && !game.rewardText.destroyed ? game.rewardText.text : null,
          rewardCount: box(game.rewardCountSprite),
          rewardCountText: game.rewardCountText && !game.rewardCountText.destroyed
            ? { t: game.rewardCountText.text, box: box(game.rewardCountText) } : null,
        };
      },
      claimReward: () => game._claimReward(),
      /* Step 28 — 화면에는 문구와 수량판이 나뉘어 있지만, 검증·요약용으로는 한 줄로 합쳐 돌려준다 */
      rewardText: () => {
        const a = (game.rewardText && !game.rewardText.destroyed) ? game.rewardText.text : '';
        const b = (game.rewardCountText && !game.rewardCountText.destroyed) ? game.rewardCountText.text : '';
        return a ? (b ? a + ' ' + b : a) : null;
      },
      stageFlow: () => ({ stage: game.stage ? game.stage.key : null, order: game.stage ? game.stage.order : null,
        phase: game.phase, waveIndex: game.waveIndex, waveCount: game.waves.length,
        zoneIndex: game.zoneIndex, zoneCount: game.zones.length, zoneInfo: game.zoneInfo ? game.zoneInfo() : null,
        banner: game.phaseMsg }),
      zoneInfo: () => game.zoneInfo(),
      forceZone: (zi) => {
        // 검증용: n번째 구역의 첫 웨이브로 건너뛴다
        const z = game.zones[zi];
        if (!z) return false;
        game.enemies.forEach((e) => { if (e.alive) e.die(); });
        game.waveIndex = z.from - 1;
        game.zoneIndex = zi;
        game.phaseT = 2.0;
        game.nextWaveDelay = 0;
        return true;
      },
      clearWave: () => { game.enemies.forEach((e) => { if (e.alive && !e.dying) e.die(); }); game.phaseT = 2.0; game.nextWaveDelay = 0; },
      // ---- 리아 협동 (Step 4-3) ----
      coopState: () => game.coopState(),
      setCoopGauge: (v) => { game.coopGauge = G.clamp(v, 0, game.coopMax); return game.coopGauge; },
      fillCoop: () => { game.coopGauge = game.coopMax; game.coopCd = 0; return game.coopState(); },
      useCoop: () => game.useCoop(),
      coopCutInTexts: () => {
        const out = [];
        const walk = (n) => { if (!n) return; if (typeof n.text === 'string') out.push(n.text); if (n.children) n.children.forEach(walk); };
        walk(game.coopCutin);
        return out;
      },
      hudTexts: () => {
        const out = [];
        const walk = (n) => { if (!n) return; if (typeof n.text === 'string' && n.visible) out.push(n.text); if (n.children) n.children.forEach(walk); };
        walk(game.hud.root);
        return out;
      },
      hudHits: () => ({ coop: { ...game.hud.buttons.coop } }),
      result: (win) => { if (win) game._victory(); else game._defeat('다시 시작'); },
      jump: () => game.kael.jump(),
      summon: () => game.useSkill2(),
      skill1: () => game.useSkill1(),
      damageBurst: () => {
        const e = game.enemies.find((x) => x.alive);
        if (e) {
          e.takeDamage(142, { crit: false });
          game.fx.slash(e.x - 60, e.centerY, { radius: 170, spread: 2.2, angle: -0.3, width: 44, color: 0x3f7dff });
          game.scene.shake(8, 0.2);
        }
      },
      // ---- Step 9-1 : 화면 배치(가로/세로) ----
      viewInfo: () => ({
        mode: G.VIEW.mode, w: G.VIEW.w, h: G.VIEW.h,
        world: { ...G.VIEW.world }, bandBottom: G.VIEW.bandBottom,
        cam: { ...G.VIEW.cam },
        canvas: { w: canvas.width, h: canvas.height, css: { w: canvas.clientWidth, h: canvas.clientHeight } },
      }),
      /* ---- Step 10-1 : 세로 추적 카메라 ----
         히어로·보스의 화면(캔버스) 좌표 바운딩과 카메라 창을 그대로 돌려준다.
         가로에서는 cam.active=false · scale=1 · 창 = 1280×720 이다. */
      camInfo: () => {
        const v = G.VIEW, c = v.cam, band = v.world;
        const rect = (a) => {
          if (!a) return null;
          try {
            const o = (a.rig && a.rig.body && !a.rig.body.destroyed) ? a.rig.body : a.sprite;
            if (!o) return null;
            const b = o.getBounds();
            return { x: +b.x.toFixed(1), y: +b.y.toFixed(1), w: +b.width.toFixed(1), h: +b.height.toFixed(1) };
          } catch (e) { return null; }
        };
        return {
          active: !!c.active, zoom: +c.zoom.toFixed(4), x: +c.x.toFixed(2), y: +c.y.toFixed(2),
          visW: +c.visW.toFixed(2), visH: +c.visH.toFixed(2), scale: +(c.scale || band.scale).toFixed(4),
          band: { x: band.x, y: band.y, w: band.w, h: band.h, scale: band.scale },
          root: { sx: +game.scene.root.scale.x.toFixed(4), px: +game.scene.root.x.toFixed(2), py: +game.scene.root.y.toFixed(2) },
          hero: rect(game.kael),
          boss: rect(game.boss),
          heroWorld: game.kael ? { x: Math.round(game.kael.x), y: Math.round(game.kael.y), z: +game.kael.z.toFixed(1) } : null,
          clamp: { minX: 0, maxX: +Math.max(0, G.W - c.visW).toFixed(2), minY: 0, maxY: +Math.max(0, G.H - c.visH).toFixed(2) },
        };
      },
      /* 결과판 — 보상 줄과 통계 줄의 바운딩(캔버스 좌표)을 그대로 준다 */
      resultLayout: () => {
        const box = (t) => {
          if (!t || t.destroyed) return null;
          const b = t.getBounds();
          return { t: t.text, x: +b.x.toFixed(1), y: +b.y.toFixed(1), w: +b.width.toFixed(1), h: +b.height.toFixed(1) };
        };
        return {
          reward: box(game.rewardText),
          stats: (game.resultStatTexts || []).map(box).filter(Boolean),
          buttons: (game.overlayButtons || []).map((b) => {
            const s = game.overlay.scale.x || 1;
            return { x: +(game.overlay.x + b.x * s).toFixed(1), y: +(game.overlay.y + b.y * s).toFixed(1),
              w: +(b.w * s).toFixed(1), h: +(b.h * s).toFixed(1) };
          }),
          overlay: { x: +game.overlay.x.toFixed(1), y: +game.overlay.y.toFixed(1), s: +game.overlay.scale.x.toFixed(3) },
          texts: window.__debug.resultTexts(),
        };
      },
      hudLayout: () => (game.hud && game.hud.layoutInfo ? game.hud.layoutInfo() : null),
      /* Step 19 — HUD 가독성 상태: 키 표시·쿨타임·쯤비·협동·페이즈 배지·오토 */
      hudState: () => {
        const h = game.hud;
        if (!h) return null;
        const box = (o) => {
          if (!o || o.destroyed || !o.visible || o.alpha <= 0.01) return null;
          const b = o.getBounds();
          return { t: typeof o.text === 'string' ? o.text : null, x: +b.x.toFixed(1), y: +b.y.toFixed(1),
            w: +b.width.toFixed(1), h: +b.height.toFixed(1), a: +o.alpha.toFixed(2) };
        };
        const keys = {};
        Object.keys(h.keyTexts || {}).forEach((k) => { keys[k] = box(h.keyTexts[k]); });
        const cds = {};
        Object.keys(h.cdTexts || {}).forEach((k) => { cds[k] = box(h.cdTexts[k]); });
        const ready = {};
        Object.keys(h.readyTexts || {}).forEach((k) => { ready[k] = box(h.readyTexts[k]); });
        const cd = game.cooldowns || {};
        return {
          mode: h.mode,
          keys: keys, cds: cds, ready: ready,
          cdVals: { skill1: +(cd.skill1 || 0).toFixed(2), skill2: +(cd.skill2 || 0).toFixed(2), dodge: +(game.kael.dodgeCD || 0).toFixed(2) },
          coop: { glyph: h.coopGlyph.text, label: h.coopLabel.text, ready: h.coopLabel.text === '준비',
            glyphBox: box(h.coopGlyph), labelBox: box(h.coopLabel),
            gauge: +(game.coopGauge || 0).toFixed(1), active: +(game.coopActive || 0).toFixed(2) },
          badge: { t: h.bossPhaseText.text, fill: h.bossPhaseText.style.fill,
            scale: +h.bossPhaseText.scale.x.toFixed(2), box: box(h.bossPhaseText),
            alpha: +h.bossPhaseText.alpha.toFixed(2) },
          bossBar: box(h.bossG),
          bossName: box(h.bossName),
          bossHp: box(h.bossHpText),
          auto: { mode: game.autoMode, label: h.autoModeText.text, box: box(h.autoModeText), btn: h.layoutInfo().buttons.auto },
          timer: box(h.timerText), area: box(h.areaText), mapLabel: box(h.mapLabel),
          panel: box(h.panelG),
        };
      },
      lobbyLayout: () => (game.lobby && game.lobby.layoutInfo ? game.lobby.layoutInfo() : null),
      hitAt: (x, y) => ({ hud: game.hud && game.hud.ownerAt ? game.hud.ownerAt(x, y) : null }),
      /* ---- Step 10-5 : 카메라 흔들림·줌 펀치·타격 이펙트 ----
         흔들림·킥·펀치가 지금 얼마나 걸려 있는지와, 월드가 실제로 얼마나 움직였는지(offX/offY)를
         그대로 돌려준다. 잔류 0 복구를 검사할 때 t·punchT 가 0 인지 본다. */
      shakeInfo: () => {
        const s = game.scene;
        const w = s.world;
        const cam = G.VIEW.cam;
        return {
          amp: +(s.shakeAmp || 0).toFixed(3), t: +(s.shakeT || 0).toFixed(4), dur: +(s.shakeDur || 0).toFixed(4),
          kickX: +(s.kickX || 0).toFixed(3), kickY: +(s.kickY || 0).toFixed(3),
          kickT: +(s.kickT || 0).toFixed(4), kickDur: +(s.kickDur || 0).toFixed(4),
          punchAmp: +(s.punchAmp || 0).toFixed(4), punchT: +(s.punchT || 0).toFixed(4),
          punchZ: +(s.punchZ || 1).toFixed(4), zoom: +(s.zoom || 1).toFixed(4),
          worldScale: +(w.scale.x || 1).toFixed(4),
          offX: +(w.x - w.pivot.x).toFixed(2), offY: +(w.y - w.pivot.y).toFixed(2),
          pivot: { x: +w.pivot.x.toFixed(2), y: +w.pivot.y.toFixed(2) },
          limit: (() => { const l = s._shakeLimit(); return { x: +l.x.toFixed(2), y: +l.y.toFixed(2) }; })(),
          cam: { active: !!cam.active, x: +cam.x.toFixed(2), y: +cam.y.toFixed(2),
            visW: +cam.visW.toFixed(2), visH: +cam.visH.toFixed(2) },
        };
      },
      fxInfo: () => ({
        items: game.fx.items.length, count: game.fx.count || 0, emitted: game.fx.emitted || 0,
        log: game.fx.log.slice(-16), last: game.fx.log[game.fx.log.length - 1] || null,
      }),
      /* 검증용 — 지금 판의 타격 이펙트·셰이크를 모두 지운 깨끗한 상태로 만든다 */
      resetFeel: () => {
        game.scene.resetShake();
        game.feelLog.length = 0;
        game.hitStop = 0;
        return window.__debug.shakeInfo();
      },
    };
  }

  boot().catch((e) => fail('boot: ' + (e && e.message ? e.message : e)));
})();
