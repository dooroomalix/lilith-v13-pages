/* battle.js : 전투 진행, 웨이브/보스 페이즈, AUTO AI, 데미지 판정, 오버레이 */
(function () {
  const AUTO_CYCLE = ['counter', 'full', 'manual'];

  /* 보스 컷인 배너 문구 — 시전하는 기술마다 이름이 바뀐다 */
  const BOSS_SKILL_CUTIN = {
    slam: { move: '어둠의 균열', en: 'DARK SLAM' },
    multi: { move: '삼중 그림자 파동', en: 'SHADOW WAVE' },
    perfect: { move: '암흑의 심판', en: 'DARK JUDGEMENT' },
    /* Step 30 — 발구르기 지진파 */
    stomp: { move: '황동 발구르기', en: 'BRASS STOMP' },
    /* Step 18 — 4스테이지(성문 최심부) 전용 : 배너도 자줏빛 대신 심연빛으로 */
    rift: { move: '심연 균열', en: 'ABYSSAL RIFT', tone: 'abyss' },
    seal: { move: '연쇄 봉인 파동', en: 'SEAL CASCADE', tone: 'abyss' },
    lane: { move: '봉인 사선', en: 'SEALING LINE', tone: 'abyss' },
  };

  /* 애니 판타지풍 패널/버튼 (오버레이 공용) */
  function platePath(g, x, y, w, h, cut, fill, alpha) {
    const p = [x + cut, y, x + w - cut, y, x + w, y + cut, x + w, y + h - cut,
      x + w - cut, y + h, x + cut, y + h, x, y + h - cut, x, y + cut];
    g.poly(p).fill({ color: fill, alpha });
    return p;
  }
  function plateEdge(g, x, y, w, h, cut, color, alpha, width) {
    const p = [x + cut, y, x + w - cut, y, x + w, y + cut, x + w, y + h - cut,
      x + w - cut, y + h, x + cut, y + h, x, y + h - cut, x, y + cut];
    g.poly(p).stroke({ width: width || 1.6, color, alpha });
  }
  function gem(g, x, y, r, color, alpha) {
    g.poly([x, y - r, x + r * 0.72, y, x, y + r, x - r * 0.72, y]).fill({ color, alpha });
  }

  class Game {
    constructor(app, { skipStartupIntro = false } = {}) {
      this.app = app;
      this.scene = new G.Scene(app);
      this.actorLayer = this.scene.actorLayer;
      this.bossTeleLayer = new PIXI.Container();
      this.bossTeleLayer.zIndex = 515;
      this.scene.world.addChildAt(this.bossTeleLayer, 4);
      /* build746 — 궁극기 원판·돔은 캐릭터 '뒤'로 보내 카엘이 폭발에 먹히지 않게 한다. */
      this.fx = new G.Fx(this.scene.fxLayer, this.scene.fxBackLayer);

      // 2.5D 판정 디버그 (H 키 / HUD [판정] 버튼) — 발밑 좌표·타점/피격 박스 표시용. 기본 OFF
      this.debugBoxes = false;
      this.debugT = 0;
      this.debugG = new PIXI.Graphics();
      this.debugG.zIndex = 9;
      this.scene.fxLayer.addChild(this.debugG);
      this.debugText = null;
      /* Step 10-2 — 공격 활성 프레임의 짧은 타격 범위 잔상과 피격 표식.
         판정 표시가 꺼져 있어도 아주 옅게 남아 "어디까지 닿았는지"를 보여 준다. */
      this.trailG = new PIXI.Graphics();
      this.trailG.zIndex = 8;
      this.scene.fxLayer.addChild(this.trailG);
      this.hitTrails = [];
      this.hitMarks = [];
      this.judgeShapes = [];      // 지금 화면에 그려진 판정 도형 목록(검증용)

      this.root = new PIXI.Container();
      this.root.sortableChildren = true;
      this.root.addChild(this.scene.root);

      /* Step 10-1: 세로 추적 카메라 상태 — 가로에서는 active false 로 종전 고정 뷰 그대로다.
         x·y = 지금 보이는 월드 창의 왼쪽 위, zoom = 띠 배율에 곱하는 확대 배율 */
      this.cam = { active: false, zoom: 1, x: 0, y: 0, visW: G.W, visH: G.H, probe: 0 };

      /* 1280×720 화면 좌표계를 쓰는 연출(사선 컷인·보스 컷인) — 세로 화면에서는
         월드 띠와 같은 배율로 함께 줄어 화면 밖으로 잘리지 않는다 (Step 9-1) */
      this.screenC = new PIXI.Container();
      this.screenC.sortableChildren = true;
      this.screenC.zIndex = 15;
      this.root.addChild(this.screenC);

      this.hud = new G.Hud(app, this);
      this.hud.root.zIndex = 10;
      this.root.addChild(this.hud.root);

      // 화면 비네트 (배경 위, HUD 아래)
      this.vignette = new PIXI.Sprite(G.Assets.tex.vignette);
      this.vignette.width = G.W; this.vignette.height = G.H;
      this.vignette.alpha = 0.62;
      this.vignette.zIndex = 5;
      this.root.addChild(this.vignette);

      this.overlay = new PIXI.Container();
      this.overlay.zIndex = 20;
      this.root.addChild(this.overlay);
      /* 세로 화면에서 결과·일시정지 판이 화면 일부만 어둡게 남지 않도록 깔는 전체 안개 */
      this.overlayDark = new PIXI.Graphics();
      this.overlayDark.zIndex = 19;
      this.overlayDark.visible = false;
      this.root.addChild(this.overlayDark);

      /* Step 7: 로비에서 고른 캐릭터·스킨이 그대로 전투 메인으로 출전한다 */
      this.deployChar = 'kael';
      this.deploySkin = 'basic';
      this.heroChar = (G.CHARS && G.CHARS.get) ? G.CHARS.get('kael') : null;
      this.kaelSkillActive = 0;
      this._critPop = -9;
      this._perfectHintShown = false;

      // 로비(성문 대기실) — 타이틀과 전투 사이의 허브. 로비가 root 에 자기를 붙인다.
      this.lobby = new G.Lobby(this);

      // 화면 전환 페이드 (로비→전투, 결과→로비)
      this.fadeG2 = new PIXI.Graphics();
      this.fadeG2.rect(0, 0, G.W, G.H).fill({ color: 0x02040a, alpha: 1 });
      this.fadeG2.zIndex = 26;
      this.fadeG2.visible = false;
      this.fadeG2.alpha = 0;
      this.root.addChild(this.fadeG2);
      this._fade = null;

      this.flashG = new PIXI.Graphics();
      this.flashG.alpha = 1;
      this.flashG.zIndex = 30;
      this.scene.root.addChild(this.flashG);

      app.stage.addChild(this.root);

      this.autoMode = 'counter';
      this.muted = false;
      this.paused = false;
      this.phase = 'intro';
      this.phaseT = 0;
      this.timeLeft = 60;
      this.combo = 0;
      this.comboT = 0;
      this.cooldowns = { skill1: 0, skill2: 0 };
      this.skillMax = { skill1: 7, skill2: 13 };
      this.enemies = [];
      this.projectiles = [];
      this.hitStop = 0;
      this.queuedAttack = false;
      this.queuedJump = false;
      this.potions = 3;
      this.buffTime = 0;
      this.potionPulse = 0;
      this.timeScale = 1;
      this.slowT = 0;
      this.promptMsg = '';
      this.promptT = 0;
      this.promptMax = 1.8;
      this.phaseBanner = 0;
      this.phaseMsg = '';
      this.stats = { damage: 0, maxCombo: 0, kills: 0 };
      this.feelLog = [];      // 검증용: 타격감(히트스톱·셰이크) 적용 기록
      this._skillFeelT = -9;
      this.perfectCounter = false;
      this.perfectWindow = false;
      /* Step 27 — 회피 성공 표식: 표식 스로틀·완벽 판정 잔여시간·검증 로그 */
      this.dodgeFxCd = 0;
      this.dodgePerfectT = 0;
      this.dodgeLog = [];
      this.keys = {};
      this.kaelParkour=true;
      this.parkourLog=[];
      this.waveIndex = -1;
      this.waveQueue = [];
      this.atkCD = 0;
      this.attackBuffer = 0;
      this.comboStep = 0;
      this.comboWindow = 0;
      this.cutin = null;
      this.cutT = 0;
      this.bossCutin = null;
      this.bossCutT = 0;
      this.bossCutCD = 0;    // 보스 컷인 재발동 최소 간격(초)
      this.bossCutDur = 1.22; // 컷인 유지 시간 — 페이즈 전환만 더 길게 쓴다
      this.bossCutKind = null;
      this.bossCutLog = [];  // 검증용: 컷인 발동 시각·종류
      this.bossPhaseLog = []; // 검증용: P1→P2 전환 시각·HP (Step 9-2)
      /* Step 18 — 4스테이지 최종 클리어 에필로그 상태 */
      this.endingActive = false;
      this.endingStep = -1;
      this.endingT = 0;
      this.endingC = null;
      this.endingLog = [];   // 검증용: 시작·줄·종료 시각
      this.dialogueC = null;  // 보스 대사 자막 (Step 9-2)
      this.dialogueT = 0;
      this.dialogueDur = 0;
      this.lastLine = null;
      this.summonActive = false;
      this.bossSpawned = false;
      this.overlayButtons = [];
      this.time = 0;
      this.timers = [];

      // ---- 스테이지 · 구역 진행 (Step 4-3) ----
      // 기본은 1스테이지(성문 외곽 수비전) — 웨이브 표가 v5.5.0 까지와 완전히 같다.
      this.stageIndex = 0;
      this.stage = G.STAGES[0];
      this.stageLook = 'gate';     // 지금 깔린 배경 공기 (scene.applyStageLook)
      this.waves = [];
      this.zones = [];
      this.zoneIndex = 0;
      this.lastResult = null;        // 직전 전투 결과 — 로비 첫 대사가 반응한다

      // ---- 리아 협동 · 성광 협공 (Step 4-3) — R/C 또는 HUD 협동 버튼 ----
      this.coopMax = G.COOP.max;
      this.coopGauge = 0;
      this.coopActive = 0;           // 남은 지속(초)
      this.coopCd = 0;               // 재사용 대기(초)
      this.coopUses = 0;
      this.coopLog = [];             // 검증용: 발동 · 호응타 기록
      this.coopLia = null;           // 필드에 합류한 리아 SD
      this.coopShield = null;        // 카엘을 감싸는 성문 빛의 결계
      this.coopCutin = null;         // 협동 전용 사선 컷인 (궁극기 cutin 과 별개)
      this.coopCutT = 0;
      this._coopFollowT = -9;

      // 아라·보른·세나 지원 시스템 (쿨타임 자동 등장 + 컷인 + 보이스)
      this.support = new G.Support(this);

      this._initActors();
      if (!skipStartupIntro) this._buildIntro();
      this.enableDuelLab(); // 본편의 카엘 전투. 보스 기술은 상태와 캐릭터 조건으로 제한한다.
    }

    _initActors() {
      const C = (G.CHARS && G.CHARS.get) ? G.CHARS.get(this.deployChar) : null;
      this.heroChar = C;
      this.kael = new G.Hero(this, {
        char: C, skin: this.deploySkin,
        name: C ? C.name : '카엘', role: C ? C.role : '성문기사',
        x: 380, bodyPx: C ? C.bodyPx : 332, hpMax: C ? C.hpMax : 780, shadowW: 160,
        glowColor: C ? C.colors.glow : 0x5fb0ff,
        haloColor: C ? C.colors.glow : 0x6fb8ff,
        rimColor: C ? C.colors.slash2 : 0x8fd6ff,
      });
      this.kael.atk = C ? C.atk : 152;
      // 컷인·HUD 초상은 지금 스킨과 다른 스킨까지 미리 받아 둔다 (컷인 순간 빈 사각형 방지)
      if (C) {
        G.CHARS.skins.forEach((sk) => { this._portraitTex(C, sk); });
        G.CHARS.get('kael') && this._portraitTex(C, this.deploySkin);
      }
      // HUD 이름·직함·초상·스킬 쿨을 출전 캐릭터·스킨에 맞춘다
      if (this.hud) {
        if (this.hud.setHero) this.hud.setHero(C, this.deploySkin);
        this.skillMax.skill1 = C ? C.skill.cd : 7;
        this.skillMax.skill2 = C ? C.ult.cd : 13;
      }
      // 리아는 필드에 상주하지 않고 궁극기·협동에서만 등장한다
      this.lia = new G.LiaSummon(this);
      this.actorLayer.addChild(this.kael.obj);
    }

    after(delay, fn) {
      this.timers.push({ t: delay, fn });
    }

    _kaelUltLocked() {
      return this.kael?.char?.key==='kael'
        && (this.kael.state==='ult' || !!this._kaelUltToken);
    }

    _lockKaelUlt(h) {
      if (h.char?.key!=='kael') return;
      const token = this._kaelUltToken = {};
      this.after(.90, () => { if(this._kaelUltToken===token)this._kaelUltToken=null; });
    }

    _processTimers(dt) {
      for (let i = this.timers.length - 1; i >= 0; i--) {
        const tm = this.timers[i];
        tm.t -= dt;
        if (tm.t <= 0) {
          this.timers.splice(i, 1);
          try { tm.fn(); } catch (e) { console.error('timer', e); }
        }
      }
    }

    /* ---------------- 시작 ---------------- */
    /* 스테이지 선택 (로비 · 검증 훅) */
    setStage(i) {
      const idx = typeof i === 'number' ? i : G.STAGES.indexOf(G.stageByKey(i));
      if (!(idx >= 0 && idx < G.STAGES.length)) return false;
      this.stageIndex = idx;
      this.stage = G.STAGES[idx];
      return true;
    }

    start() {
      this.phase = 'wave';
      this.phaseT = 0;
      this.phaseBanner = 2.6;
      this.phaseMsg = 'STAGE ' + this.stage.order + ' · ' + this.stage.name;
      this.timeLeft = this.stage.timeLimit;
      this.waveIndex = -1;
      this.waveQueue = [];
      this.nextWaveDelay = 0.8;
      this.zoneIndex = 0;
      this._buildWaves();
      this._applyStageLook();
      this.spawnWave();
      this._camSnap();          // 새 판은 카메라를 히어로 자리에서 바로 시작한다
      G.Sfx.resume();
    }

    /* 스테이지별 배경 색온도 — 결전(2스테이지)은 노을·핏빛, 성채(3스테이지)는 자줏빛 어둠.
       실제 색·오버레이는 장면(scene.js applyStageLook)이 한 곳에서 맞춘다. */
    _applyStageLook() {
      const st = this.stage;
      if (this.scene && this.scene.applyStageLook) {
        this.stageLook = this.scene.applyStageLook(st);
      } else if (this.scene && this.scene.bg) {
        this.scene.bg.tint = st.bgTint || 0xffffff;
      }
    }

    /* ---------------- 로비 ↔ 전투 ----------------
     * 타이틀 → 로비 → (출격) 전투 → 결과 → 로비 … 의 닫힌 고리.
     * 전투 조작 체계는 이 전환에서도 건드리지 않는다. */
    /* 필드에 남은 전투 요소를 모두 걷어낸다 — 재도전·로비 복귀 공통 */
    _teardownBattle() {
      if(this.duelLab){
        this.duelLab.active?.pFx?.destroy();
        this.duelLab.active=null;this.duelLab.queue=null;this.duelLab.next=0;this.duelLab.finish=false;
        this.touchGuard=false;
        this._kaelDuelPace=null;
      }
      this._clearOverlay();
      // Step 16: 판을 넘길 때 남은 보이스·더킹 곡선을 끊는다(다음 화면 볼륨이 흘러 보이지 않게)
      if (G.Sfx.resetMix) G.Sfx.resetMix();
      this.overlay.alpha = 1;
      // 2.5D 디버그 박스는 판을 넘기지 않는다
      this.debugBoxes = false;
      this.debugT = 0;
      if (this.debugG) this.debugG.clear();
      if (this.debugText) this.debugText.visible = false;
      // 협동 연출·게이지 정리 (Step 4-3)
      if (this.coopShield) { this.coopShield.obj.destroy({ children: true }); this.coopShield = null; }
      if (this.coopLia && this.coopLia.obj) { this.coopLia.obj.destroy({ children: true }); this.coopLia = null; }
      if (this.coopCutin) { this.coopCutin.destroy({ children: true }); this.coopCutin = null; }
      this.coopActive = 0;
      this.coopCd = 0;
      this.coopGauge = 0;
      this.coopCutT = 0;
      this.coopUses = 0;          // 판마다 집계를 새로 센다 (재도전 시 이전 횟수가 남지 않게)
      this.coopLog.length = 0;
      this._coopFollowT = -9;
      this.enemies.forEach((e) => { if (e.obj) e.obj.destroy({ children: true }); });
      this.enemies = [];
      if (this.boss && this.boss.obj) this.boss.obj.destroy({ children: true });
      // 보스 예고 그래픽은 actorLayer 밖에 있으므로 별도로 정리한다.
      for (const tele of this.bossTeleLayer.removeChildren()) tele.destroy();
      this.boss = null;
      this.bossSpawned = false;
      this.projectiles.forEach((p) => p.spr.destroy());
      this.projectiles = [];
      this.fx.clear();
      this.actorLayer.removeChildren();
      this.stats = { damage: 0, maxCombo: 0, kills: 0 };
      this.feelLog.length = 0;
      this._skillFeelT = -9;
      this.cooldowns = { skill1: 0, skill2: 0 };
      this.timers.length = 0;
      this._kaelUltToken = null;
      if (this.cutin) { this.cutin.destroy({ children: true }); this.cutin = null; }
      if (this.bossCutin) { this.bossCutin.destroy({ children: true }); this.bossCutin = null; this.bossCutPor = null; }
      if (this.dialogueC) { this.dialogueC.destroy({ children: true }); this.dialogueC = null; }
      if (this.endingC) { this.endingC.destroy({ children: true }); this.endingC = null; }
      this.endingActive = false;
      this.endingStep = -1;
      this.endingT = 0;
      this.endingLog.length = 0;
      this.dialogueT = 0; this.dialogueDur = 0; this.lastLine = null;
      this.bossCutCD = 0;
      this.bossCutT = 0;
      this.bossCutDur = 1.22;
      this.bossCutKind = null;
      this.bossPhaseLog.length = 0;
      if (this.support) this.support.reset();
      this.comboStep = 0; this.comboWindow = 0; this.attackBuffer = 0;
      this.combo = 0; this.comboT = 0;
      this.avoiding = false;              // Step 15 — 오토 회피 상태도 초기화
      this.kael = null; this.lia = null;
      this._initActors();
      this.kaelSkillActive = 0;
      this.perfectWindow = false;
      this.perfectCounter = false;
      this.dodgeFxCd = 0;
      this.dodgePerfectT = 0;
      this.dodgeLog.length = 0;
      this._perfectHintShown = false;
      this.hitStop = 0;
      this.queuedAttack = this.queuedSkill1 = this.queuedSkill2 = this.queuedDodge = this.queuedPotion = this.queuedJump = this.queuedCoop = false;
      // 이전 판의 일회성 입력(공격/스킬/점프)과 잡고 있던 조이스틱이 따라오지 않게 비운다.
      if (this.hud) {
        for (const key of ['attack', 'skill1', 'skill2', 'dodge', 'potion', 'jump', 'auto', 'pause', 'mute', 'coop', 'judge']) {
          this.hud.input[key] = false;
        }
        const j = this.hud.joy;
        if (j) { j.active = false; j.id = null; j.vx = 0; j.vy = 0; }
      }
      this.potions = 3; this.buffTime = 0; this.potionPulse = 0;
      this.slowT = 0;
      this.timeLeft = 60;
      this.time = 0;
      this.waveIndex = -1;
      this.waveQueue = [];
      this.nextWaveDelay = 0.8;
      this.zoneIndex = 0;
      this.promptT = 0;
      this.phaseBanner = 0;
      this.phaseMsg = '';
      this.paused = false;
      // 판을 넘길 때 흔들림·줌 펀치를 0 으로 — 다음 화면(로비·결과)이 흘러 보이지 않게 (Step 10-5)
      if (this.scene && this.scene.resetShake) this.scene.resetShake();
    }

    /* 성문 대기실(로비)로 들어간다 — 타이틀 / 결과 화면 [로비로] */
    enterLobby() {
      this._teardownBattle();
      this.phase = 'lobby';
      this.phaseT = 0;
      this.kael.hp = this.kael.hpMax;
      this.hud.root.visible = false;
      this.vignette.visible = false;
      // 전투 카메라 줌·흔들림이 남아 있으면 다음 출격·로비 배경이 어긋난다
      this.scene.zoom = 1;
      this.scene._zoomDur = 0;
      if (this.scene.resetShake) this.scene.resetShake();
      this.scene.focus = 0;
      this.scene._focusTarget = 0;
      G.Sfx.resume();
      this.lobby.enter();
    }

    /* 로비 [전투 출격] → 웨이브 1부터 */
    sortie() {
      if (this.phase !== 'lobby') return;
      this.lobby.exit();
      if (this.lobby && this.lobby.autoPick) this.autoMode = this.lobby.autoPick;   // Step 19 — 로비에서 고른 오토 시작 모드
      this.hud.root.visible = true;
      this.vignette.visible = true;
      if (this.hud) { this.hud.hpGhost = 1; this.hud.mpGhost = 1; this.hud._bossGhostP = 1; }
      this.kael.hp = this.kael.hpMax;
      this.phase = 'wave';
      this.phaseT = 0;
      this.start();
    }

    sortieWithFade() { if (this.phase === 'lobby') this._fadeTransition(() => this.sortie()); }
    enterLobbyWithFade() { if (this.phase !== 'lobby') this._fadeTransition(() => this.enterLobby()); }

    /* 로비 [출격] — 고른 캐릭터·스킨으로 전투 메인을 다시 세우고 바로 출격한다 (Step 7) */
    async deployFromLobby(key, skin) {
      if (this.phase !== 'lobby') return false;
      if (this.lobby && this.lobby.autoPick) this.autoMode = this.lobby.autoPick;   // Step 19 — 로비 오토 시작 모드
      this.deployChar = (key && G.CHARS[key]) ? key : 'kael';
      this.deploySkin = G.CHARS.skins.indexOf(skin) >= 0 ? skin : 'basic';
      if (this.lobby) this.lobby.deployLock = true;
      try { await G.Rigs.load(G.CHARS.rigKey(this.deployChar, this.deploySkin)); } catch (e) { /* 리그가 없으면 기존 스프라이트로 */ }
      try { await Promise.all(['scout', 'elite', 'arcanon'].map((k) => G.Rigs.load(k).catch(() => {}))); } catch (e) { /* 무시 */ }
      this.lobby.exit();
      this._teardownBattle();
      this.hud.root.visible = true;
      this.vignette.visible = true;
      this.kael.hp = this.kael.hpMax;
      this.phase = 'wave';
      this.phaseT = 0;
      this.start();
      this.showPrompt('WAVE 1', 0xbfe0ff, 1.2);
      if (this.lobby) this.lobby.deployLock = false;
      return true;
    }

    /* 짧은 암전으로 화면을 바꿔 전환의 이질감을 없앤다.
     * 페이드인이 끝나기 전에 다음 화면 버튼을 눌러도 입력이 먹히지 않게(묻히지 않게)
     * '밝아지는 중'일 때는 새 전환을 받아들인다. 목적지 함수들은 스스로 중복 호출을 막는다. */
    _fadeTransition(fn, dur = 0.3) {
      if (this._fade && this._fade.stage === 'out') return;
      this._fade = { t: 0, dur, fn, stage: 'out' };
      this.fadeG2.visible = true;
      this.fadeG2.alpha = 0;
    }

    _updateFade(dt) {
      const f = this._fade;
      if (!f) return;
      f.t += dt;
      if (f.stage === 'out') {
        const p = Math.min(1, f.t / f.dur);
        this.fadeG2.alpha = p;
        if (p >= 1) {
          f.stage = 'in';
          f.t = 0;
          try { f.fn(); } catch (e) { console.error('fade', e); }
        }
      } else {
        const p = Math.min(1, f.t / (f.dur * 1.15));
        this.fadeG2.alpha = 1 - p;
        if (p >= 1) { this.fadeG2.visible = false; this.fadeG2.alpha = 0; this._fade = null; }
      }
    }

    _buildWaves() {
      const built = G.buildStageWaves(this.stage);
      this.waves = built.waves;
      this.zones = built.zones;
    }

    /* 구역 배너 문구 — 지금 몇 구역 몇 웨이브인지 */
    _waveLabel() {
      const z = this.zones[this.zoneIndex] || null;
      return (z ? z.short + ' · ' : '') + 'WAVE ' + (this.waveIndex + 1);
    }

    /* HUD 미니맵·진행 표시용 현재 위치 */
    zoneInfo() {
      const z = this.zones[this.zoneIndex] || null;
      const boss = this.phase === 'boss' || this.phase === 'bossIntro' || this.phase === 'victory' || this.phase === 'ending';
      return {
        stage: this.stage.key,
        stageName: this.stage.name,
        order: this.stage.order,
        zoneIndex: this.zoneIndex,
        zoneCount: this.zones.length,
        zoneName: boss ? '결전' : (z ? z.short : '1구역'),
        zoneFull: boss ? this.stage.bossArea : (z ? z.name : ''),
        area: boss ? this.stage.bossArea : this.stage.area,
        waveIndex: this.waveIndex,
        waveCount: this.waves.length,
      };
    }

    _buildIntro() {
      const c = this.introC = new PIXI.Container();
      // 배경을 어둡게 깔아 '타이틀 화면' 느낌
      const shot = new PIXI.Sprite(G.Assets.tex.bg);
      shot.anchor.set(0.5);
      shot.scale.set(Math.max(G.W / shot.width, G.H / shot.height) * 1.12);
      shot.x = G.W / 2; shot.y = G.H / 2;
      shot.tint = 0x6f89b0;
      shot.alpha = 0.55;
      c.addChild(shot);
      const bg = new PIXI.Graphics();
      bg.rect(0, 0, G.W, G.H).fill({ color: 0x03060d, alpha: 0.55 });
      bg.rect(0, G.H * 0.3, G.W, G.H * 0.42).fill({ color: 0x03060d, alpha: 0.35 });
      c.addChild(bg);
      const deco = new PIXI.Graphics();
      deco.moveTo(G.W / 2 - 300, G.H / 2 - 96).lineTo(G.W / 2 - 60, G.H / 2 - 96).stroke({ width: 1.6, color: 0xe8c27a, alpha: 0.55 });
      deco.moveTo(G.W / 2 + 60, G.H / 2 - 96).lineTo(G.W / 2 + 300, G.H / 2 - 96).stroke({ width: 1.6, color: 0xe8c27a, alpha: 0.55 });
      deco.poly([G.W / 2, G.H / 2 - 102, G.W / 2 + 7, G.H / 2 - 96, G.W / 2, G.H / 2 - 90, G.W / 2 - 7, G.H / 2 - 96]).fill({ color: 0xe8c27a, alpha: 0.9 });
      deco.moveTo(G.W / 2 - 210, G.H / 2 + 66).lineTo(G.W / 2 + 210, G.H / 2 + 66).stroke({ width: 1, color: 0x9fd0ff, alpha: 0.25 });
      c.addChild(deco);
      const t = new PIXI.Text({
        text: '마지막 성문의 수호자',
        style: { fontFamily: G.FONT, fontSize: 58, fontWeight: '900', fill: 0xeaf4ff, letterSpacing: 8, stroke: { color: 0x0a1c38, width: 8 } },
      });
      t.anchor.set(0.5);
      t.x = G.W / 2; t.y = G.H / 2 - 34;
      c.addChild(t);
      const sub = new PIXI.Text({
        text: 'THE LAST GATEKEEPER   ·   ' + G.VERSION.split('-')[0],
        style: { fontFamily: G.FONT, fontSize: 18, fontWeight: '700', fill: 0x8fb8e0, letterSpacing: 3 },
      });
      sub.anchor.set(0.5);
      sub.x = G.W / 2; sub.y = G.H / 2 + 30;
      c.addChild(sub);
      // 시작 버튼
      const btn = new PIXI.Graphics();
      const bw = 300, bh = 56, bx = G.W / 2 - bw / 2, by = G.H / 2 + 88;
      const p = [bx + 14, by, bx + bw - 14, by, bx + bw, by + 14, bx + bw, by + bh - 14,
        bx + bw - 14, by + bh, bx + 14, by + bh, bx, by + bh - 14, bx, by + 14];
      btn.poly(p).fill({ color: 0x142a44, alpha: 0.8 });
      btn.poly(p).stroke({ width: 1.8, color: 0xe8c27a, alpha: 0.7 });
      c.addChild(btn);
      const bt = new PIXI.Text({
        text: '터치하여 시작',
        style: { fontFamily: G.FONT, fontSize: 22, fontWeight: '900', fill: 0xf6e6c0, letterSpacing: 3 },
      });
      bt.anchor.set(0.5);
      bt.x = G.W / 2; bt.y = by + bh / 2;
      c.addChild(bt);
      this.introBtn = { g: btn, t: bt, y: by };
      c.zIndex = 120;              // HUD 위에 올려 타이틀 화면이 깔끔하게 덮이도록
      this.hud.root.visible = false;
      this.vignette.visible = false;
      const hint = new PIXI.Text({
        text: '시작하면 성문 대기실에서 동료들이 기다립니다 · 가로 화면 권장',
        style: { fontFamily: G.FONT, fontSize: 13, fill: 0x6f8fb0, letterSpacing: 1 },
      });
      hint.anchor.set(0.5);
      hint.x = G.W / 2; hint.y = G.H / 2 + 164;
      c.addChild(hint);
      this.root.addChild(c);
    }

    /* ================================================================ 화면 배치 (Step 9-1)
       가로(1280×720): 모든 변환이 항등 — 지금까지와 픽셀 단위로 같다.
       세로: 월드(장면·컷인·비네트)는 폭에 맞춰 줄여 위쪽 띠에, HUD·로비는 화면 픽셀로 재배치. */
    applyLayout(mode, w, h) {
      const portrait = mode === 'portrait';
      G.VIEW.mode = mode;
      G.VIEW.w = w;
      G.VIEW.h = h;
      const band = this.hud.relayout(mode, w, h);
      G.VIEW.world = { x: band.x, y: band.y, scale: band.scale, w: band.w, h: band.h };
      G.VIEW.bandBottom = band.y + band.h;
      if (this.lobby && this.lobby.applyLayout) this.lobby.applyLayout(mode, w, h);

      this._layoutCamera(band, portrait);
      this.screenC.scale.set(band.scale);
      this.screenC.position.set(band.x, band.y);
      this.vignette.scale.set(band.scale);
      this.vignette.position.set(band.x, band.y);

      // 결과·일시정지 판 — 세로에서는 화면 폭에 맞춰 줄여 가운데에 둔다 (Step 23 승리 판 = 보상창 620×465)
      const so = portrait ? G.clamp((w * 0.96) / 620, 0.4, 1) : 1;
      this.overlay.scale.set(so);
      this.overlay.position.set(portrait ? w / 2 - 640 * so : 0, portrait ? h * 0.42 - 350 * so : 0);

      // 타이틀 화면
      const fi = this.introC || this.introFade;
      if (fi) {
        fi.scale.set(portrait ? band.scale : 1);
        fi.position.set(portrait ? band.x : 0, portrait ? band.y : 0);
      }

      // 화면 전체를 덮는 판들 — 캔버스 크기를 따라간다
      this.fadeG2.clear();
      this.fadeG2.rect(0, 0, portrait ? w : G.W, portrait ? h : G.H).fill({ color: 0x02040a, alpha: 1 });
      this.overlayDark.clear();
      if (portrait) this.overlayDark.rect(0, 0, w, h).fill({ color: 0x02060d, alpha: 0.9 });
      if (this.scene.flashG) {
        this.scene.flashG.clear();
        this.scene.flashG.rect(0, 0, G.W, G.H).fill({ color: 0xffffff, alpha: 1 });
      }
      return band;
    }

    /* ================================================================ 세로 추적 카메라 (Step 10-1)
       가로: 종전 고정 뷰 — scene.root 배율 = 띠 배율, 이동 0 (픽셀 단위로 같다).
       세로: 띠 안에서 월드를 G.CAM.zoom 배로 키우고 히어로 X 를 따라간다.
             창은 월드(0~1280 · 0~720) 밖으로 나가지 않게 클램프한다. */
    _layoutCamera(band, portrait) {
      if (!portrait) {
        this.cam.active = false;
        this.cam.zoom = 1;
        this.cam.x = 0;
        this.cam.y = 0;
        this.cam.visW = G.W;
        this.cam.visH = G.H;
        this.scene.root.scale.set(band.scale);
        this.scene.root.position.set(band.x, band.y);
        this._publishCam();
        return;
      }
      this.cam.active = true;
      const t = this._camTargets();
      this.cam.zoom = t.zoom;
      this.cam.visW = G.W / t.zoom;
      this.cam.visH = G.H / t.zoom;
      this.cam.x = t.x;
      this.cam.y = t.y;
      this._publishCam();
      this._applyCamera();
    }

    /* 배우(히어로·보스)의 머리 끝(월드 좌표) — 리그·스프라이트 바운딩을 0.1초에 한 번 잰다.
       getBounds 는 화면 좌표를 주므로 scene.root 변환을 되돌려 월드 좌표로 바꿔 쓴다. */
    _actorTop(a, probeNow) {
      if (!a) return 0;
      let box = a._camBox || null;
      if (probeNow || !box) {
        box = null;
        try {
          const o = (a.rig && a.rig.body && !a.rig.body.destroyed) ? a.rig.body : (a.sprite || null);
          if (o) {
            const b = o.getBounds();
            const sy = this.scene.root.scale.y || 1;
            if (b && b.height > 0 && sy > 0) {
              box = { top: (b.y - this.scene.root.y) / sy, bottom: (b.y + b.height - this.scene.root.y) / sy };
            }
          }
        } catch (e) { box = null; }
        if (!box) {
          const bp = a.bodyPx || 330;
          box = { top: (a.y || 0) - bp + bp * 0.2 - (a.z || 0), bottom: a.y || 0 };
        }
        a._camBox = box;
      }
      return box.top;
    }

    /* 지금 프레임의 카메라 목표 — 확대 배율과 창 위치 */
    _camTargets() {
      const base = G.CAM.zoom;
      const h = this.kael;
      const airNow = !!(h && ((h.z || 0) > 4 || (h.vz || 0) > 0));
      const probeNow = airNow || this.cam.probe <= 0;   // 공중에는 매 프레임 잰다(빠른 상승)
      if (this.cam.probe <= 0) this.cam.probe = 0.08;
      let zoom = base;
      let visH = G.H / base;
      let cy = G.H - visH;
      let cx = 0;
      if (!h) return { zoom, x: 0, y: cy };
      const boss = this.boss;
      const bossOn = !!(boss && boss.alive !== false && !boss.dying
        && (this.phase === 'boss' || this.phase === 'bossIntro' || this.phase === 'victory' || this.phase === 'ending'));
      const top = this._actorTop(h, probeNow);
      const padB = airNow ? G.CAM.padAir : G.CAM.padGround;
      let needTop = top - G.CAM.padTop;
      let needBottom = (h.y || G.RING.centerY) + 26 + padB;
      if (bossOn) {
        needTop = Math.min(needTop, this._actorTop(boss, probeNow) - 18);
        needBottom = Math.max(needBottom, (boss.y || 600) + 34);
      }
      const span = Math.max(140, needBottom - needTop);
      zoom = G.clamp(G.H / span, G.CAM.minZoom, base);
      visH = G.H / zoom;
      cy = G.clamp((needTop + needBottom) / 2 - visH / 2, 0, G.H - visH);
      const visW = G.W / zoom;
      // 좌우: 히어로 중심. 보스전에서는 보스도 화면 안에 남게 조금 치우친다.
      let fx = h.x || G.RING.centerX;
      if (bossOn && Math.abs(boss.x - fx) < visW - 100) {
        fx = G.lerp(fx, (fx + boss.x) / 2, G.CAM.bossBias);
      }
      cx = G.clamp(fx - visW / 2, 0, Math.max(0, G.W - visW));
      return { zoom, x: cx, y: cy };
    }

    /* 매 프레임 — 목표를 부드럽게 따라가고 월드 밖으로 나가지 않게 클램프한다 */
    _updateCamera(dt) {
      if (!this.cam.active) return;
      if (this.cam.probe > 0) this.cam.probe -= dt;
      const t = this._camTargets();
      const h = this.kael;
      const air = !!(h && ((h.z || 0) > 4 || (h.vz || 0) > 0));
      const kx = 1 - Math.exp(-G.CAM.followX * dt);
      const kz = 1 - Math.exp(-(t.zoom < this.cam.zoom ? G.CAM.zoomOut : G.CAM.zoomIn) * dt);
      const ky = 1 - Math.exp(-(air ? G.CAM.followYAir : G.CAM.followY) * dt);
      this.cam.zoom = G.lerp(this.cam.zoom, t.zoom, kz);
      this.cam.visW = G.W / this.cam.zoom;
      this.cam.visH = G.H / this.cam.zoom;
      this.cam.x = G.lerp(this.cam.x, t.x, kx);
      this.cam.y = G.lerp(this.cam.y, t.y, Math.max(ky, kz));
      this.cam.x = G.clamp(this.cam.x, 0, Math.max(0, G.W - this.cam.visW));
      this.cam.y = G.clamp(this.cam.y, 0, Math.max(0, G.H - this.cam.visH));
      // 보간이 덜 끝나 머리가 창 위로 나가면 그만큼은 바로 따라 올린다 (점프 중 잘림 방지)
      if (h) {
        const head = this._actorTop(h, air) - 10;
        if (head < this.cam.y) this.cam.y = G.clamp(head, 0, Math.max(0, G.H - this.cam.visH));
      }
      this._publishCam();          // 흔들림 재잠금이 '지금' 창을 기준으로 하도록 먼저 공개한다
      this._applyCamera();
    }

    /* 배치가 바뀌거나 새 판이 시작할 때 — 보간 없이 바로 자리를 잡는다 */
    _camSnap() {
      if (!G.isPortrait()) return;
      this.cam.active = true;
      this.cam.probe = 0;
      const t = this._camTargets();
      this.cam.zoom = t.zoom;
      this.cam.visW = G.W / t.zoom;
      this.cam.visH = G.H / t.zoom;
      this.cam.x = t.x;
      this.cam.y = t.y;
      this._publishCam();
      this._applyCamera();
    }

    _applyCamera() {
      const band = G.VIEW.world;
      const s = band.scale * this.cam.zoom;
      this.scene.root.scale.set(s);
      this.scene.root.position.set(band.x - this.cam.x * s, band.y - this.cam.y * s);
      // 카메라가 움직였으니 흔들림이 새 창 여백을 넘지 않게 다시 잠근다
      if (this.scene.reclampShake) this.scene.reclampShake();
    }

    _publishCam() {
      const c = G.VIEW.cam;
      c.active = this.cam.active;
      c.zoom = this.cam.zoom;
      c.x = this.cam.x;
      c.y = this.cam.y;
      c.visW = this.cam.visW;
      c.visH = this.cam.visH;
      c.scale = G.VIEW.world.scale * this.cam.zoom;
    }

    /* 화면 좌표 → 결과 판(1280×720 설계 좌표) 좌표 */
    _overlayLocal(x, y) {
      const s = this.overlay.scale.x || 1;
      return { x: (x - this.overlay.x) / s, y: (y - this.overlay.y) / s };
    }

    /* ---------------- 입력 ---------------- */
    handlePointerDown(x, y, id) {
      G.Sfx.resume('pointer');
      if (this.introC) {
        this._dismissIntro();
        return;
      }
      if (this.phase === 'lobby') {
        this.lobby.pointerDown(x, y, id);
        return;
      }
      if (this.resultActive) {
        const p = this._overlayLocal(x, y);
        const cb = this.resultClaimBtn;
        if (cb && !this.rewardClaimed && p.x > cb.x && p.x < cb.x + cb.w && p.y > cb.y && p.y < cb.y + cb.h) {
          this._claimReward();
          return;
        }
        const hit = this.overlayButtons.find((b) => p.x > b.x && p.x < b.x + b.w && p.y > b.y && p.y < b.y + b.h);
        if (hit) { hit.fn(); G.Sfx.ui(true); }
        return;
      }
      // 최종 클리어 에필로그 — 화면 어디를 눌러도 다음 줄 (Step 18)
      if (this.phase === 'ending') {
        if (this.endingT > 0.45) this._advanceEnding();
        return;
      }
      if (this.paused) {
        const p = this._overlayLocal(x, y);
        const hit = this.overlayButtons.find((b) => p.x > b.x && p.x < b.x + b.w && p.y > b.y && p.y < b.y + b.h);
        if (hit) { hit.fn(); G.Sfx.ui(true); }
        return;
      }
      this.hud.pointerDown(x, y, id);
    }

    _dismissIntro() {
      if (!this.introC) return;
      // 첫 제스처에서 오디오 잠금을 풀고 체험음(UI)을 바로 울린다
      G.Sfx.resume();
      G.Sfx.ui(true);
      const c = this.introC;
      this.introC = null;
      if (this.introBtn) this.introBtn = null;
      this.introT = 0;
      this.introFade = c;          // 타이틀이 걷히듯 로비로 넘어간다
      this.enterLobby();
    }

    handlePointerMove(x, y, id) {
      if (this.phase === 'lobby') return;
      this.hud.pointerMove(x, y, id);
    }
    handlePointerUp(x, y, id) {
      if (this.phase === 'lobby') return;
      this.hud.pointerUp(x, y, id);
    }

    togglePause() {
      if (this.phase === 'lobby') return;          // 로비에는 일시정지가 없다
      if (this.phase === 'victory' || this.phase === 'defeat' || this.phase === 'ending') return;
      this.paused = !this.paused;
      if (this.paused) {
        // 일시정지 화면에서 흔들림·펀치가 남아 배경이 흘러 보이지 않게 0 으로 되돌린다
        if (this.scene.resetShake) this.scene.resetShake();
        this._buildPauseOverlay();
      } else this._clearOverlay();
    }

    cycleAuto() {
      if (this.phase === 'lobby') return;
      const i = AUTO_CYCLE.indexOf(this.autoMode);
      this.autoMode = AUTO_CYCLE[(i + 1) % AUTO_CYCLE.length];
      const msg = { full: 'AUTO · 완전 자동', counter: 'AUTO · 반격만 수동', manual: 'MANUAL · 완전 수동' }[this.autoMode];
      this.showPrompt(msg, this.autoMode === 'manual' ? 0xffb0a0 : 0x9fe8ff, 1.2);
    }

    showPrompt(msg, color = 0xffffff, dur = 1.6) {
      this.promptMsg = msg;
      this.promptT = dur;
      this.promptMax = dur;
      this.promptColor = color;
      this.hud.promptText.style.fill = color;
    }

    /* ---------------- 데미지 ---------------- */
    /* 타격감 적용: G.FEEL(util.js) 기준표의 값을 히트스톱·셰이크·줌 펀치에 반영하고
       검증용 로그를 남긴다. stop 은 상한(cap)을 넘지 않게 잘라 조작감이 끊기지 않도록 한다.
       Step 10-5 — dir(좌우)·dirY(위아래)를 주면 그 방향으로 미는 셰이크가 함께 걸린다. */
    _feel(kind, o = {}) {
      const stop = Math.max(0, Math.min(o.stop === undefined ? 0 : o.stop, G.FEEL.cap));
      const shake = o.shake === undefined ? 0 : o.shake;
      const punch = o.punch === undefined ? 0 : o.punch;
      const dir = o.dir || 0;
      const dirY = o.dirY || 0;
      if (stop > 0) this.hitStop = Math.max(this.hitStop, stop);
      if (shake > 0) this.scene.shake(shake, o.shakeDur || 0.2, { dirX: dir, dirY });
      if (punch > 0) this.scene.punch(punch, o.punchDur || Math.max(0.13, (o.shakeDur || 0.2) * 0.8));
      const rec = {
        t: +this.time.toFixed(3), kind, stop: +stop.toFixed(3), shake: +shake.toFixed(1),
        punch: +punch.toFixed(3), dir: +dir.toFixed(0), dirY: +dirY.toFixed(1), combo: this.combo,
      };
      this.feelLog.push(rec);
      if (this.feelLog.length > 200) this.feelLog.shift();
      return rec;
    }

    heroStrike(hero, cfg, idx = 0) {
      if(this.kaelParkour&&hero._parkStrike)return this._parkHit(hero);
      const near = this._nearestEnemy();
      const reachDist = near ? G.clamp(Math.abs(near.x - hero.x) * 0.55, 110, 260) : 170;
      const cx = hero.x + 78 * hero.facing;
      const cy = hero.centerY;
      const heavy = idx === 2;
      const groundedKael = hero.char && hero.char.key === 'kael' && !hero.atkAir && hero.z <= 12;
      const air = hero.z > 40 || hero.atkAir;      // 공중 공격은 내려찍는 무게로 따로 튜닝
      /* Step 34 — 캐릭터별 타격감 오버라이드(G.FEEL.charFeel)가 있으면 그 값을 먼저 쓴다.
         없으면 공통 표(G.FEEL.combo) 그대로 — 다른 네 캐릭터의 손맛은 바뀌지 않는다. */
      const CF = (!air && hero.char && G.FEEL.charFeel && G.FEEL.charFeel[hero.char.key])
        ? (G.FEEL.charFeel[hero.char.key].combo || {})[idx] : null;
      const F = air ? G.FEEL.air : (CF || G.FEEL.combo[idx] || G.FEEL.combo[0]);
      const f = hero.facing || 1;
      /* Step 32 — 판정 상자(프레임 데이터)를 이펙트·판정이 함께 쓴다.
         찌르기는 앞으로 길고 좁게, 올려·내려는 세로로 넓게. */
      const BOX = cfg.box || null;
      const reachX = BOX ? BOX.x + BOX.w : cfg.reach + 40;
      const lane = BOX && BOX.lane ? BOX.lane : G.LANE.hero;
      const COL = (hero.char && hero.char.colors) || null;
      /* Step 31 — 타별 검기 궤도(1타 수평 · 2타 올려 · 3타 수직 · 공중 내려) */
      const ARC = (G.SLASH_ARC && (air ? G.SLASH_ARC.air : G.SLASH_ARC.combo[idx])) || null;
      const arcAng = ARC ? ARC.ang : cfg.ang;
      const arcSpread = ARC ? ARC.spread : cfg.spread;
      const arcR = ARC ? ARC.radius : (heavy ? 206 : 162);
      const arcW = ARC ? ARC.width : (heavy ? 27 : 20);
      // 검궤적: 바깥 잔광 + 금테 + 백색 코어. 색은 캐릭터(검기 색)를 따른다 (Step 7)
      this.fx.slash(cx, cy, {
        radius: arcR, spread: arcSpread * 0.95, angle: arcAng,
        width: arcW,
        color: cfg.c1 != null ? cfg.c1 : (COL ? (heavy ? COL.slash : COL.slash2) : (heavy ? 0x2f6bff : 0x3f7dff)),
        color2: cfg.c2 != null ? cfg.c2 : (COL ? COL.slash2 : (heavy ? 0x9fd6ff : 0x8fd0ff)),
        edge: cfg.edge != null ? cfg.edge : (COL ? COL.edge : (heavy ? 0xffd166 : 0xbfe4ff)),
        dur: ARC ? ARC.dur : (heavy ? 0.26 : 0.19), scale: 1.0, flip: f < 0,
      });
      this.fx.slash(cx + 10 * f, cy - 4, {
        radius: arcR * 0.76, spread: arcSpread * 0.72, angle: arcAng - 0.07, width: 8,
        color: 0xffffff, color2: 0xffffff, dur: 0.13, scale: 1.0, flip: f < 0,
      });
      this.fx.trail(hero, Object.assign({}, cfg, { ang: arcAng, spread: arcSpread, arc: ARC }), idx);
      /* 2026-12-12 — ParticleFX 시트 검기(하이브리드). 카엘의 푸른 대검에만 얹는다 —
         다른 네 수호자는 제 색(리아 보라·아라 주황·보른 적갈·세나 하늘)의 절차적 검기를 그대로 쓴다.
         시트가 아직 안 실렸으면 null 이라 위의 절차적 검기만 남는다(로딩 중에도 그대로 동작). */
      let fxSheet = null;
      if (!air && hero.char && hero.char.key === 'kael') {
        if (heavy) {
          // 3타 내려찍기: 대검 스윕 — 바람 호가 앞을 쓸고 돌조각과 먼지 링이 바닥에 떨어진다
          fxSheet = this.fx.sheet('sweep', cx + 54 * f, cy + 52, {
            start: 8, end: 26, fps: 44, scale: 1.05, flip: f < 0, alpha: 1, fade: 0.18,
          });
        } else {
          // 1·2타: 초승달 검기 — 타격 순간에 이미 터져 있는 프레임(4)부터 시작해 늦게 뜨지 않는다.
          //   시트는 왼쪽으로 날아가는 그림이라 오른쪽(+1)을 볼 때 좌우를 뒤집어 꼬리가 뒤에 남게 한다.
          fxSheet = this.fx.sheet('crescent', cx + 66 * f, cy + 56, {
            start: 4, end: 17, fps: 46, scale: 0.92, flip: f > 0, alpha: 0.85, dir: f, travel: 150, fade: 0.14,
          });
        }
      }
      // 타격 지점 섬광 (별 + 방사 버스트 + 스파크)
      const hx = cx + (reachDist - 20) * f;
      /* Step 10-2 — 공격 활성 프레임의 짧은 타점 범위 잔상 (검기 궤적과 같은 방향) */
      this._markStrike(hero, cfg, f, reachX, cfg.c1 != null ? cfg.c1 : 0x9fd6ff);
      /* Step 10-5 — 방향성 검기 파편: 벨어낸 방향으로 짧게 뻗는 잔광이 속도를 만든다 */
      const sang = f >= 0 ? arcAng : Math.PI - arcAng;
      this.fx.slashStreaks(hx, cy, sang, heavy ? 10 : 5, heavy ? 1.35 : 1.0,
        heavy ? 0xffe6b0 : 0xcfe9ff, heavy ? 1.25 : 1.0);
      if (!groundedKael) this.fx.burst(hx, cy, {
        color: 0x9fd6ff, core: 0xffffff, rays: heavy ? 22 : 16, length: heavy ? 210 : 155,
        width: heavy ? 9 : 7, dur: 0.19, angle: arcAng * 0.3,
      });
      if (!groundedKael) this.fx.sparkBurst(hx, cy, heavy ? 0xffe0a0 : 0xbfe4ff, heavy ? 18 : 10, heavy ? 560 : 390, arcAng,
        { tex: 'spark', spread: 0.9, speed: heavy ? 1.15 : 1.0 });
      if (heavy && !groundedKael) {
        this.fx.shockRing(hero.x + 150 * f, hero.y - 8, 0x9fd6ff, 410, 0.6);
        this.fx.sparkBurst(hx, cy, 0xffd79a, 30, 620, arcAng, { tex: 'spark', spread: 1.4 });
        this.fx.groundBurst(hero.x + 170 * f, hero.y);
      }

      let hits = 0;
      let critHit = false;
      let contact = null, contactDist = Infinity;
      const registerContact = e => {
        if (!groundedKael) return;
        const d = Math.abs(e.x - hero.x);
        if (d < contactDist) { contactDist = d; contact = { x: e.x, y: e.centerY, foot: e.y, lifted: e.state === 'kaelLift' }; }
      };
      /* 2.5D 링 타점 (Step 8) — 바라보는 정면 + 무기 리치 + 좁은 깊이 레인.
         등 뒤(G.LANE.back = 6px 허용)나 다른 깊이 레인(±48px 밖)의 적은 절대 맞지 않는다. */
      this.enemies.forEach((e) => {
        if (!e.alive || e.dying) return;
        if (G.inFront(hero.x, e.x, f, reachX) && G.inLane(e.y, hero.y, lane)) {
          hits++;
          registerContact(e);
          if (this._hitEnemy(e, hero, cfg.dmg, cfg, idx, air)) critHit = true;
        }
      });
      let bossDidHit = false;
      if (this.boss && this.boss.alive && !this.boss.dying) {
        // 보스도 같은 정면·레인 기준 — 몸집이 커서 사거리·레인만 조금 넓다
        if (G.inFront(hero.x, this.boss.x, f, reachX + 200) && G.inLane(this.boss.y, hero.y, G.LANE.boss)) {
          hits++;
          bossDidHit = true;
          registerContact(this.boss);
          if (this._hitBoss(hero, cfg.dmg, cfg, idx, air)) critHit = true;
        }
      }
      if (hits > 0) {
        // 콤보·공중·보스·크리티컬별로 히트스톱·셰이크·줌 펀치를 구분한다 (G.FEEL 기준표)
        const bossHit = bossDidHit;
        const multi = idx >= 2 && hits > 1 ? G.FEEL.multiFinisher : { stopScale: 1, shakeScale: 1, punchScale: 1 };
        let sStop = F.stop * (bossHit ? G.FEEL.bossHit.stopScale : critHit ? G.FEEL.crit.stopScale : 1) * multi.stopScale;
        let sShake = F.shake * (bossHit ? G.FEEL.bossHit.shakeScale : critHit ? G.FEEL.crit.shakeScale : 1) * multi.shakeScale;
        const sPunch = (F.punch || 0) * (bossHit ? G.FEEL.bossHit.punchScale : critHit ? G.FEEL.crit.punchScale : 1) * multi.punchScale;
        const quick = groundedKael && hero._quickChain;
        if (quick && hero._motionSpec) {
          sStop = hero._motionSpec.impact.stopFrames / G.KaelActions.fps;
          sShake = hero._motionSpec.impact.shake;
        }
        this._feel((air ? 'air-' : 'combo-') + (idx + 1), {
          stop: sStop, shake: sShake, shakeDur: F.shakeDur + (bossHit ? 0.04 : 0),
          punch: sPunch, dir: f, dirY: air ? 0.7 : (heavy ? 0.3 : 0),
        });
        /* Step 34 — 히트스톱이 풀리는 순간의 미세 셰이크(settle). 정지가 '끊긴' 느낌 대신
           한 번 튕기고 정리되는 느낌을 준다. 값이 있는 캐릭터·타에서만 건다. */
        if (F.settle) this._pendingSettle = { amp: F.settle * (bossHit ? 1.3 : 1), dur: 0.07, dir: f };
        this.flashImpact(quick ? (heavy ? .26 : .075) : heavy ? 0.4 : air ? 0.2 : (critHit ? 0.17 : 0.11));
        if (contact) {
          this.fx.burst(contact.x, contact.y, {
            color: heavy ? 0xffcc80 : 0xa1dfff, core: 0xffffff, rays: heavy ? 15 : 7 + idx * 2,
            length: heavy ? 148 : 72 + 16 * idx, width: heavy ? 7 : 4, dur: heavy ? .19 : .12, angle: sang,
          });
          if (heavy && !contact.lifted) {
            this.fx.groundBurst(contact.x, contact.foot);
            this.fx.shockRing(contact.x, contact.foot, 0xe6bc84, 285, .4);
          }
        } else if (heavy) {
          this.fx.shockRing(hx, cy, 0xbfe4ff, 465, 0.5);
          this.fx.sparkBurst(hx, cy, 0xd7baff, 76, 850, cfg.ang, { tex: 'spark', spread: 1.5 });
        }
        if (critHit || bossHit) {
          this.fx.impactFrame(contact ? contact.x : hx, contact ? contact.y : cy, bossHit ? this.boss : null);
          if (!heavy) this.flashImpact(0.2, 0xffffff);
        }
        if (!this._remasterContact(air?'air_combo':hero._remasterKey,contact?.x??hero.x,heavy?1.06:.94) && (!groundedKael || !G.Sfx.combatCue?.('cut',{pan:((contact?.x||hero.x)/1280-.5)*.55,gain:heavy?1.26:1}))) {
          G.Sfx.hit(heavy || critHit);
        }
        this.combo += hits;
        this.comboT = 2.4;
        this.stats.maxCombo = Math.max(this.stats.maxCombo, this.combo);
      } else {
        // 빗나간 공격은 기존 히트스톱을 덮어쓰지 않는다.
      }
    }

    flashImpact(alpha, color = 0xbfe4ff) {
      this.flashG.clear();
      this.flashG.rect(0, 0, G.W, G.H).fill({ color, alpha });
      this.flashT = 0.06;
      this.flashDuration = 0.06;
      this.flashG.alpha = 1;
    }

    _hitEnemy(e, hero, mult, cfg, idx = 0, air = false) {
      const crit = G.chance(0.24);
      const coopMul = this.coopActive > 0 ? G.COOP.atkMul : 1;
      const dmg = Math.round(hero.atk * (this.buffTime > 0 ? 1.1 : 1) * coopMul * mult * (crit ? 1.95 : 1) * G.rand(1.08, 0.94));
      this.stats.damage += dmg;
      this._coopGain(G.COOP.hitGain);
      const knock = air ? G.FEEL.air.knock : ((G.FEEL.combo[idx] || G.FEEL.combo[0]).knock);
      const dir = Math.sign(e.x - hero.x) || (hero.facing || 1);   // 때린 쪽 반대로 밀린다
      e.takeDamage(dmg, { crit, knock, dir });
      if (!air && hero.char && hero.char.key === 'kael' && hero._groundRush) {
        if (idx === 1) e.kaelLift(dir);
        else if (idx === 2) e.kaelDrop(dir);
      }
      this._markHit(e.x, e.centerY, crit ? 0xffe9a8 : 0xbfe4ff);   // 누가 맞았는지 즉시 보이게 (Step 10-2)
      /* Step 10-5 — 맞은 자리에 임팩트 크로스 + 별 섬광 (3타·크리티컬은 크고 밝게) */
      const heavyHit = idx >= 2;
      /* 2026-12-12 — ParticleFX 타격 시트: steel 초승달 + 호박색 버스트 + 칼날 방향으로 튀는 불티/파편 */
      const hitSheet = this.fx.sheet('hit', e.x, e.centerY, {
        start: 0, end: 13, fps: 44, scale: crit ? 0.52 : heavyHit ? 0.44 : 0.34,
        flip: (hero.facing || 1) < 0, alpha: 0.62, fade: 0.1,
      });
      // 기존 X자 크로스는 그대로 둔다(이 게임의 타격 표식). 시트가 안고 있는 버스트와 겹치는
      // 네 갈래 별 섬광만 시트에 맡긴다.
      this.fx.impactCross(e.x, e.centerY, {
        size: crit ? 195 : heavyHit ? 178 : 122,
        angle: G.rand(0.9, 0.35),
        color: crit ? 0xffe08a : heavyHit ? 0xffe6b0 : 0xcfe9ff,
        dur: crit || heavyHit ? 0.2 : 0.15,
        glow: crit ? 0.6 : 0.4,
      });
      if (!hitSheet && (!heavyHit || crit)) this.fx.hitSpark(e.x, e.centerY, crit ? 0xffe0a0 : 0xdff2ff, crit ? 0.85 : 0.6, 0.17);
      if (air) {
        // 공중 공격은 적을 아래로 눌러 찍는 느낌을 더한다
        this.fx.debris(e.x, e.centerY + e.baseH * 0.3, 5, 0xbfe4ff, 0.9);
        this.fx.sparkBurst(e.x, e.centerY + 40, 0xcfeaff, 10, 300, Math.PI / 2);
      }
      if (crit) {
        this.fx.impactFrame(e.x, e.centerY, e);
        if (this.time - (this._critPop || -9) > 0.3) {
          this._critPop = this.time;
          this.fx.popText(e.x, e.centerY - 146, 'CRITICAL', { color: 0xffd166, size: 18, dur: 0.7, stroke: 0x3a1e04, letter: 2 });
        }
        this.fx.debris(e.x, e.centerY, 5, 0xffe0a0, 1.0);
        // 크리티컬 타격음은 공격 1회당 한 번만 — _doAttack()에서 critHit로 울린다.
      }
      // 성광 결계 중이면 리아의 호응타가 따라붙는다
      this._coopFollow(e, hero, false);
      return crit;
    }

    _hitBoss(hero, mult, cfg, idx = 0, air = false) {
      const crit = G.chance(0.24);
      const coopMul = this.coopActive > 0 ? G.COOP.atkMul : 1;
      const dmg = Math.round(hero.atk * (this.buffTime > 0 ? 1.1 : 1) * coopMul * mult * (crit ? 1.95 : 1) * G.rand(1.1, 0.92));
      this.stats.damage += dmg;
      this._coopGain(G.COOP.hitGain);
      const kb = air ? 110 : (idx === 2 ? 90 : 45);
      this.boss.takeDamage(dmg, { crit, kb, dir: Math.sign(this.boss.x - hero.x) || 1 });
      this._markHit(this.boss.x, this.boss.centerY, crit ? 0xffe9a8 : 0xffc27a);
      /* Step 10-5 — 보스를 맞힌 타점에도 임팩트 크로스 (보스는 크게, 한결 밝게) */
      const heavyBoss = idx >= 2 || air;
      /* 2026-12-12 — ParticleFX 타격 시트(보스는 몸집에 맞춰 크게). 시트가 칼자국·버스트를 안고 있으니
         X자 크로스는 크리티컬에만, 네 갈래 별은 아예 시트에 맡긴다. */
      const hitSheetB = this.fx.sheet('hit', this.boss.x, this.boss.centerY, {
        start: 0, end: 13, fps: 44, scale: crit ? 0.62 : heavyBoss ? 0.56 : 0.44,
        flip: (hero.facing || 1) < 0, alpha: 0.62, fade: 0.1,
      });
      this.fx.impactCross(this.boss.x, this.boss.centerY, {
        size: crit ? 235 : heavyBoss ? 215 : 150,
        angle: G.rand(0.9, 0.35),
        color: crit ? 0xffe08a : 0xffc27a,
        dur: crit || heavyBoss ? 0.22 : 0.16,
        glow: crit ? 0.66 : 0.46,
      });
      if (!hitSheetB && (!heavyBoss || crit)) this.fx.hitSpark(this.boss.x, this.boss.centerY, crit ? 0xffe0a0 : 0xffd9a8, crit ? 1.0 : 0.7, 0.19);
      if (crit) {
        this.fx.impactFrame(this.boss.x, this.boss.centerY, this.boss);
        if (this.time - (this._critPop || -9) > 0.3) {
          this._critPop = this.time;
          this.fx.popText(this.boss.x - 40, this.boss.centerY - 165, 'CRITICAL', { color: 0xffd166, size: 18, dur: 0.7, stroke: 0x3a1e04, letter: 2 });
        }
        // 크리티컬 타격음은 _doAttack() 한 곳에서만 (중복 재생 제거)
      }
      this._coopFollow(this.boss, hero, true);
      return crit;
    }

    _tickGuard(dt) {
      const h = this.kael;
      const physicalHold = !!this.keys.f || !!this.touchGuard;
      if(!physicalHold) h._guardComboConsumed=false;
      const held = physicalHold && !h._guardComboConsumed;
      const fresh = held && !h._guardHeld;
      h._guardHeld = held;
      const ready = h.char && h.char.key === 'kael' && h.rig && h.z <= 0
        && h.hurtT <= 0 && h.invuln <= 0 && (h.state === 'idle' || h.state === 'move')
        && (this.phase === 'wave' || this.phase === 'boss');
      h._guard = held && ready;
      if(h._guard&&fresh) this._remasterCue?.('guard','_wind',h.x,.65);
      h._parryT = h._guard ? (fresh ? .105 : Math.max(0, (h._parryT || 0) - dt)) : 0;
      h._guardImpact = Math.max(0, (h._guardImpact || 0) - dt);
      if (h._guard) {
        h.vx = h.vy = 0;
        if (h.state === 'move') h.state = 'idle';
      }
    }

    // Ordinary, front-facing melee only. Existing dodge-only boss patterns are unchanged.
    damageHero(amount, fromX, melee = null) {
      if (this.phase === 'victory' || this.phase === 'defeat') return;
      const kael = this.kael;
      // 성광 결계 중에는 받는 피해가 줄어든다 (리아가 앞에서 빛을 받아낸다)
      const dealt = this.coopActive > 0 ? Math.max(1, Math.round(amount * G.COOP.dmgTakenMul)) : amount;
      if (melee && kael._guard && kael.z <= 0 && kael.invuln <= 0
        && (kael.state === 'idle' || kael.state === 'move')
        && (fromX - kael.x) * kael.facing >= 2) {
        const parry = kael._parryT > 0;
        kael._parryT = 0;
        kael._guardImpact = parry ? .18 : .10;
        kael._guardParry = parry;
        const x = kael.x + kael.facing * 67, y = kael.centerY - 12;
        if (parry) {
          this._armKaelAction('parry');
          melee.state = melee === this.boss ? 'idle' : 'recover';
          melee.stateT = melee === this.boss ? 0 : -.38;
          if (melee===this.boss) melee.stagger=.46;
          melee.telegraph = false;
          this._feel('parry', {stop: .074, shake: 7, shakeDur: .12, punch: .025, dir: -kael.facing});
          if (this.kaelCinematic !== false && this.scene.contactPush) {
            this.scene.contactPush(x, y, .105, .23);
          }
          this.fx.impactCross(x, y, {size: 144, angle: -.36, color: 0xffe699, dur: .2, glow: .6});
          this.fx.burst(x,y,{color:0xffcf78, core:0xffffff, rays:13,length:110,width:5,dur:.19,angle:0});
          if (G.Sfx.layeredCombat) this.fx.sparkBurst(x,y,0xffedaf,10,470,-Math.PI/2,{tex:'spark',spread:.65});
          if(this.kaelRemaster) this._remasterCue('parry','_wind',x,.70);
          if (!this._remasterContact('parry',x,1.04,.09) && !G.Sfx.combatCue?.('parry',{pan:(x/1280-.5)*.55})) G.Sfx.counter();
        } else {
          kael.hp = Math.max(0, kael.hp - Math.max(1, Math.round(dealt * .22)));
          this._feel('guard', {stop: .034, shake: 3, shakeDur: .09, dir: -kael.facing});
          this.fx.burst(x,y,{color:0x9dd7ff, core:0xe4f4ff, rays:6,length:53,width:4,dur:.12,angle:0});
          if (!this._remasterContact('guard',x,.90,.075) && !G.Sfx.combatCue?.('guard',{pan:(x/1280-.5)*.55})) G.Sfx.hit(false);
          if (kael.hp <= 0) { kael.state = 'dead'; this._defeat(); }
        }
        this.fx.popText(x, y-76, parry ? 'PARRY' : 'GUARD', {color:parry?0xffe699:0xb5e1ff, size:19, dur:.52, stroke:0x182435});
        return parry ? 'parry' : 'guard';
      }
      if (kael.hurt(dealt, fromX)) {
        // 피해량에 따라 가벼운 피격 / 강한 피격을 구분한다 (보스 강타는 묵직하게)
        const heavyHurt = dealt >= G.FEEL.hurt.heavyAt;
        const H = heavyHurt ? G.FEEL.hurt.heavy : G.FEEL.hurt.light;
        this._feel(heavyHurt ? 'hurt-heavy' : 'hurt-light', {
          stop: H.stop, shake: H.shake, shakeDur: H.shakeDur, punch: H.punch,
          dir: -(Math.sign((fromX || this.kael.x + 1) - this.kael.x) || 1), dirY: heavyHurt ? 0.4 : 0,
        });
        this.flashG.clear();
        this.flashG.rect(0, 0, G.W, G.H).fill({ color: 0xff1a2a, alpha: 0.16 });
        this.flashT = 0.14;
        this.flashDuration = 0.14;
        this.flashG.alpha = 1;
        G.Sfx.hit(true);
        if (kael.hp <= 0) this._defeat();
      } else if (kael.state === 'dodge' && kael.invuln > 0) {
        /* Step 27 — 회피 무적으로 막아낸 타격: 일반/완벽 회피 표식을 남긴다.
           누른 직후(0.18초 안)에 맞은 경우와 '암흑의 심판' 반격 창을 쓴 경우가 완벽 회피다. */
        const perfect = (this.dodgePerfectT > 0) || ((kael.stateT || 0) <= 0.18);
        this._dodgeSuccess(fromX, perfect);
      }
    }

    /* Step 27 — 회피 성공 표식 (HUD). 연속 타격(3연속 착탄)에서 겹치지 않게 0.32초 간격. */
    _dodgeSuccess(fromX, perfect) {
      const k = this.kael;
      if (!k) return;
      if (this.dodgeLog.length < 40) {
        this.dodgeLog.push({ t: +this.time.toFixed(2), perfect: !!perfect,
          stateT: +(k.stateT || 0).toFixed(3), fromX: Math.round(fromX || 0) });
      }
      if (this.dodgeFxCd > 0) return;
      if (perfect && !this.dodgePerfectT) this._armKaelAction('perfect_dodge');
      this.dodgeFxCd = 0.32;
      const dir = k.dodgeDir || k.facing || 1;
      if (this.hud && this.hud.showDodgeSuccess) this.hud.showDodgeSuccess(k.x, k.y, dir, !!perfect);
    }

    /* ---------------- 웨이브/보스 ---------------- */
    spawnWave() {
      this.waveIndex++;
      const cfg = this.waves[Math.min(this.waveIndex, this.waves.length - 1)];
      // 구역이 바뀌면 구역 배너를 띄운다 (1구역 → 2구역 진입의 신호)
      const zi = cfg.zone || 0;
      if (zi !== this.zoneIndex) {
        this.zoneIndex = zi;
        const z = this.zones[zi];
        if (z) {
          this.phaseBanner = 2.2;
          this.phaseMsg = z.name;
          this.flashImpact(0.10, 0xffe9a8);
          if (this.kael) {
            this.fx.ring(this.kael.x, this.kael.y - 8, 0xffd166, 260, 0.6, 6, 0.4);
            this.fx.sparkBurst(this.kael.x, this.kael.y - 90, 0xffe9a8, 16, 320);
          }
          G.Sfx.ui(true);
        }
      }
      /* 2.5D 링 양방향 스폰 (Step 8) — 오른쪽 편중을 없애고 좌·우를 번갈아 들여보낸다.
         dual 웨이브(구역 마지막)는 첫 두 기가 양쪽에서 동시에 진입한다. */
      for (let i = 0; i < cfg.count; i++) {
        const side = i % 2 === 0 ? 'right' : 'left';
        const delay = (cfg.dual && i < 2) ? G.rand(0.18, 0)
          : i * G.rand(0.28, 0.12) + G.rand(0.2, 0);
        const elite = cfg.elite && i >= cfg.count - cfg.elite ? 'elite' : 'scout';
        this.after(delay, () => {
          if (this.phase !== 'wave') return;
          this._spawnEnemy(cfg, null, elite, side);
        });
      }
    }

    _spawnEnemy(cfg, x, variant, side) {
      const s = side === 'left' ? 'left' : 'right';
      const e = new G.Enemy(this, {
        variant: variant || 'scout',
        hp: cfg.hp + this.waveIndex * 12,
        atk: cfg.atk,
        x: x == null ? G.spawnX(s) : x,
        y: G.GROUND_Y - 2 + G.rand(G.SPAWN.lane, -G.SPAWN.lane),
        facing: s === 'left' ? 1 : -1,        // 링 안쪽(플레이어 쪽)을 본다
        scale: G.rand(0.6, 0.46),
        lv: 2 + Math.min(3, this.waveIndex),
      });
      this.enemies.push(e);
      this.actorLayer.addChild(e.obj);
      return e;
    }

    spawnAdds(n) {
      for (let i = 0; i < n; i++) {
        this.after(0.38 * i, () => {
          if (this.phase !== 'boss') return;
          this._spawnEnemy({ hp: 200, atk: 12 }, null, 'scout', i % 2 === 0 ? 'left' : 'right');
        });
      }
    }

    enterBossPhase() {
      if (this.phase === 'boss' || this.phase === 'bossIntro') return;
      this.phase = 'bossIntro';
      this.phaseT = 0;
      this.phaseBanner = 2.6;
      this.phaseMsg = 'BOSS · ' + (this.stage.bossTitle || '그림자 군주 아르카논');
      this.zoneIndex = Math.max(0, this.zones.length - 1);
      G.Sfx.bossRoar();
      this.scene.shake(14, 0.9, { dirY: 0.5 });
      this.scene.punch(0.03, 0.3);
      this.scene.zoomTo(1.06, 1.4);
      // 남은 잡몹 정리
      this.enemies.forEach((e) => { if (e.alive && !e.dying) e.die(); });
      this.after(0.7, () => {
        this.boss = new G.Boss(this, { hp: this.stage.bossHp || 24000, x: 820, variant: 'arcanon' });
        this.boss.name = this.stage.bossName || '그림자 군주 아르카논';
        this.actorLayer.addChild(this.boss.obj);
        this.bossSpawned = true;
        if (G.Sfx.playVoice) G.Sfx.playVoice('boss_roar', { priority: 3 });
        this.fx.shockRing(820, G.GROUND_Y - 10, 0xff3355, 300, 0.9);
        this.fx.sparkBurst(820, G.GROUND_Y - 180, 0xff6b4a, 34, 620);
        this.fx.debris(820, G.GROUND_Y - 6, 12, 0xff8a6a, 1.3);
      });
      this.after(2.1, () => {
        this.phase = 'boss';
        this.timeLeft = this.stage.bossTime || 180;
        this.showPrompt('보스 등장!', 0xff8a99, 1.6);
      });
    }

    onEnemyKilled(e) {
      this.stats.kills++;
      this._coopGain(G.COOP.killGain);
      this.combo += 1;
      this.comboT = 2.4;
      this.stats.maxCombo = Math.max(this.stats.maxCombo, this.combo);
    }

    onBossKilled() {
      this.stats.kills++;
      this._feel('killBoss', { stop: G.FEEL.killBoss.stop, shake: G.FEEL.killBoss.shake, shakeDur: G.FEEL.killBoss.shakeDur, punch: G.FEEL.killBoss.punch });
      this.scene.zoomTo(1.12, 1.6);
      G.Sfx.counter();
      // Step 18 — 4스테이지는 보스가 쓰러진 자리에서 짧은 에필로그를 거친 뒤 결과판으로 넘어간다.
      // 1~3스테이지는 종전 그대로 1.6초 뒤 결과판.
      const fin = this.stage && this.stage.ending;
      this.after(1.6, () => (fin ? this._startEnding() : this._victory()));
    }

    onPerfectCounter(boss) {
      this.perfectCounter = false;
      this.slowT = 0.85;
      this._feel('perfect', { stop: G.FEEL.perfect.stop, shake: G.FEEL.perfect.shake, shakeDur: G.FEEL.perfect.shakeDur, punch: G.FEEL.perfect.punch, dir: this.kael ? this.kael.facing : 0 });
      this.scene.zoomTo(1.09, 0.4);
      this.flashImpact(0.22, 0xfff2c0);
      this.fx.popText(640, 300, 'PERFECT COUNTER', { color: 0xffe9a8, size: 52, dur: 1.4, stroke: 0x3a2404, letter: 4 });
      // 카엘 주변에서 보스로 뻗는 골드 충격파
      this.fx.ring(this.kael.x + 40, this.kael.centerY, 0xfff2c0, 300, 0.6, 8, 0.7);
      this.fx.ring(boss.x - 60, boss.y - 40, 0xffe9a8, 260, 0.55, 9, 0.8);
      this.fx.shockRing(boss.x - 70, boss.y - 6, 0xffd166, 300, 0.6);
      this.fx.burst(boss.x - 70, boss.centerY, { color: 0xffd166, core: 0xffffff, rays: 22, length: 230, width: 10, dur: 0.32 });
      this.fx.sparkBurst(this.kael.x + 120, this.kael.centerY, 0xfff0b0, 34, 780);
      this.fx.sparkBurst(boss.x - 60, boss.centerY, 0xfff0b0, 30, 700);
      this.fx.speedLines(boss.x - 60, boss.centerY, 1, 10, 1.4);
      this.fx.speedLines(boss.x - 60, boss.centerY, -1, 10, 1.4);
      const dmg = 980;
      this.stats.damage += dmg;
      boss.takeDamage(dmg, { crit: true });
      this.combo += 6;
      this.comboT = 2.6;
      this.kael.invuln = 1.2;
      this.kael.hp = Math.min(this.kael.hpMax, this.kael.hp + 45);
      if(this.kaelRemaster) this._remasterCue('counter','_wind',this.kael.x,.7);
      if(!this._remasterContact('counter',boss.x,1.03)) G.Sfx.counter();
      this.after(0.7, () => this.scene.zoomTo(1.0, 0.6));
    }

    /* ---------------- 스킬 ---------------- */
    usePotion() {
      if (this.potions <= 0 || this.kael.hp >= this.kael.hpMax || this.kael.state === 'dead') return false;
      this.potions--;
      const heal = Math.min(this.kael.hpMax - this.kael.hp, Math.round(this.kael.hpMax * 0.3));
      this.kael.hp += heal;
      this.buffTime = 8;
      this.potionPulse = 0.5;
      this.fx.popText(this.kael.x, this.kael.y - 140, '+' + heal + ' 회복', { color: 0x8dffc1, size: 28, dur: 0.95 });
      this.fx.sparkBurst(this.kael.x, this.kael.y - 80, 0x85ffc5, 20, 270);
      return true;
    }

    /* 캐릭터별 K 스킬 (Step 7) — 무기·이펙트·판정이 캐릭터에 맞게 움직인다 */
    useSkill1() {
      if (this.duelLab?.active || this.kael._guard) return false;
      const h = this.kael;
      if (h.char?.key==='kael' && (this._kaelUltLocked() || this.kaelSkillActive>0 || !['idle','move'].includes(h.state))) return false;
      const C = this.heroChar || G.CHARS.get('kael');
      const sk = C.skill;
      if (this.phase !== 'wave' && this.phase !== 'boss' && this.phase !== 'bossIntro') return false;
      if (this.cooldowns.skill1 > 0 || h.mp < (sk.mp || 25) || h.state === 'dead') return false;
      this._faceForAttack();
      h.mp -= (sk.mp || 25);
      this.skillMax.skill1 = sk.cd || 7;
      this.cooldowns.skill1 = this.skillMax.skill1;
      h.cast();
      h.facing = h.facing || 1;
      if (!this._remasterCue('keeper_cleave','_wind',h.x,.89)) G.Sfx.magic();
      if (G.Sfx.playVoice && C.voice.skill) G.Sfx.playVoice(C.voice.skill, { min: 2400, chance: 0.8 });
      this.showPrompt(sk.name, C.colors.slash2, 1.0);
      const f = h.facing || 1;
      const cx = h.x + 70 * f;
      const cy = h.centerY;
      const dmg = Math.round(h.atk * (sk.dmg || 2));
      const kind = sk.kind;
      /* Step 15 — 시전 방향·시전 자리를 박아 둔다.
         다단히트·지연 연출이 끝난 뒤에 판정이 돌아도 "지금 보는 쪽/지금 선 자리"가 아니라
         "시전할 때 보던 쪽/서 있던 자리" 기준으로 데미지가 들어간다(연출과 판정이 어긋나지 않게). */
      this.castFace = f;
      this.castX = h.x;
      const lock = { facing: f, fromX: h.x };
      if (kind === 'cleave') {
        // 카엘 — 성문의 참격: 3초 연속 참격 (update 의 kaelSkillActive 틱)
        this.kaelSkillActive = 3;
        return true;
      }
      if (kind === 'starfall') {
        const target = this._densestTarget(true);
        const tx = target ? G.clamp(target.x, 220, 1060) : G.clamp(h.x + 380 * f, 220, 1060);
        const ty = target ? target.y : G.GROUND_Y;
        this.fx.rune(tx, ty - 6, C.colors.slash, 150, 0.9);
        this.fx.pillar(tx, ty - 10, C.colors.slash2, 520, 0.8, 160);
        this.fx.ring(tx, ty - 8, C.colors.slash, 320, 0.7, 10);
        this.fx.sparkBurst(tx, ty - 80, C.colors.slash2, 40, 620, null, { tex: 'spark' });
        this.scene.shake(10, 0.36, { dirX: f, dirY: 0.5 });
        this.scene.punch(0.024, 0.2);
        this._skillHit(tx, ty, sk.radius || 320, dmg, { crit: true, color: C.colors.slash2, knock: 260, ...lock });
      } else if (kind === 'prayer') {
        this.fx.rune(h.x, h.y - 6, C.colors.slash2, 160, 0.9);
        this.fx.ring(h.x, h.y - 10, C.colors.slash, 300, 0.8, 9);
        this.fx.ring(h.x, h.y - 10, 0xffffff, 200, 0.6, 5);
        this.fx.sparkBurst(h.x, h.y - 90, C.colors.ult2, 34, 460);
        this.scene.punch(0.018, 0.18);
        const heal = Math.round(h.hpMax * (sk.heal || 0.2));
        h.hp = Math.min(h.hpMax, h.hp + heal);
        this.fx.damage(h.x, h.y - 150, heal, { color: 0x8effc0, size: 26 });
        this._skillHit(h.x, h.y, sk.radius || 210, dmg, { color: C.colors.slash2, knock: 520, ...lock });
      } else if (kind === 'quake') {
        this.fx.shockRing(h.x + 40 * f, h.y - 6, C.colors.slash, 420, 0.6);
        this.fx.groundBurst(h.x + 90 * f, h.y);
        this.fx.sparkBurst(h.x + 90 * f, h.y - 30, C.colors.slash2, 30, 560);
        this.fx.debris(h.x + 90 * f, h.y, 10, 0xffcf9a, 1.1);
        this.scene.shake(15, 0.42, { dirX: f, dirY: 0.75 });
        this.scene.punch(0.032, 0.24);
        this._skillHit(h.x + 60 * f, h.y, sk.radius || 260, dmg, { crit: true, color: C.colors.slash2, knock: 300, stun: sk.stun || 1.5, ...lock });
      } else if (kind === 'frost') {
        this.fx.ring(h.x, h.y - 8, C.colors.slash, 300, 0.8, 8);
        this.fx.shockRing(h.x, h.y - 6, C.colors.slash2, 380, 0.5);
        this.fx.sparkBurst(h.x + 60 * f, h.y - 60, C.colors.slash2, 26, 420, null, { tex: 'spark' });
        this.scene.punch(0.02, 0.2);
        this._skillHit(h.x + 30 * f, h.y, sk.radius || 250, dmg, { color: C.colors.slash, slow: sk.slow || 2.2, ...lock });
      }
      return true;
    }

    /* 스킬 공통 판정 — 적·보스에 한 번에 적용
       Step 9-1: 원형 AoE 라도 데미지는 히어로가 보는 쪽(h.x · h.facing)의 반원 안에만 들어간다.
       뒤쪽 허용은 G.LANE.back(6px)까지 — 등 뒤·허공 데미지 0 원칙을 전 캐릭터에 통일.
       Step 10-4: 보스 분기에도 적과 같은 깊이(Y) 판정(반경 × 0.75)을 넣어 다른 레인의 보스가
       AoE 중심점에 피격되지 않게 한다.
       Step 15: opts.facing / opts.fromX 로 "시전할 때의 방향·자리"를 고정해 받는다.
       지연 판정(L 궁극 0.62초 등)에서 히어로가 돌아서거나 밀려나도 효과가 그려진 자리와
       데미지 판정이 같은 기준을 쓴다. */
    _skillHit(cx, cy, radius, dmg, opts = {}) {
      const h = this.kael;
      const hf = opts.facing != null ? opts.facing : ((h && h.facing) || 1);
      const hx = opts.fromX != null ? opts.fromX : (h ? h.x : cx);
      const front = (x) => G.inFront(hx, x, hf, 1e9);
      let n = 0;
      this.enemies.forEach((e) => {
        if (!e.alive || e.dying || !front(e.x)) return;
        if (Math.abs(e.x - cx) < radius && Math.abs(e.y - cy) < radius * 0.75) {
          n++;
          this.stats.damage += dmg;
          const dir = Math.sign(e.x - cx) || 1;
          e.takeDamage(dmg, { crit: !!opts.crit, color: opts.color, knock: opts.knock, dir });
          if (opts.stun && e.stun) e.stun(opts.stun);
          if (opts.slow && e.applySlow) e.applySlow(opts.slow);
          this._coopGain(G.COOP.hitGain);
        }
      });
      if (this.boss && this.boss.alive && !this.boss.dying && front(this.boss.x)
        && Math.abs(this.boss.x - cx) < radius + 40
        && Math.abs(this.boss.y - cy) < radius * 0.75) {
        this.stats.damage += dmg;
        const dir = Math.sign(this.boss.x - cx) || 1;
        this.boss.takeDamage(dmg, { crit: !!opts.crit, kb: opts.knock ? opts.knock * 0.12 : 40, dir });
        n++;
        this._coopGain(G.COOP.hitGain);
      }
      if (n) {
        this.hitStop = Math.max(this.hitStop, 0.05);
        this.scene.shake(11, 0.32, { dirX: hf });
        this.scene.punch(0.026, 0.18);
        /* Step 10-5 — 스킬은 맞은 무리 위에 큰 크로스를 하나 더 얹어 타점을 명확히 한다 */
        this.fx.impactCross(cx, cy - 46, {
          size: G.clamp(radius * 0.62, 150, 260), angle: 0.72,
          color: opts.color == null ? 0x9fd6ff : opts.color, dur: 0.22, glow: 0.5, squash: 0.92,
        });
        this.combo += n;
        this.comboT = 2.6;
        this.stats.maxCombo = Math.max(this.stats.maxCombo, this.combo);
      }
      return n;
    }

    /* 캐릭터별 L 궁극기 — 자기 사선 컷인 + 고유 연출 (Step 7) */
    // 카엘 보스전 피니시. 일반 L의 연출과 재사용 대기는 유지한다.
    _gateNova(h, spec) {
      if (this.phase!=='boss'||h.char?.key!=='kael'||!this.boss?.alive||this.boss.dying
        ||this.duelLab?.active||this._kaelUltLocked()||this.kaelSkillActive>0||h.z>0||h.hurtT>0||h._guard||!['idle','move'].includes(h.state)
        ||this.cooldowns.skill2>0||h.mp<40) return false;
      const e=this.boss;
      this._faceForAttack();
      const pivot={x:h.x,y:h.y,f:h.facing||1};
      h.mp-=40; this.cooldowns.skill2=13; this.skillMax.skill2=13;
      h.state='ult';h.stateT=0;
      this._lockKaelUlt(h);
      const blue=Number(spec.vfx.initialColor), core=Number(spec.vfx.coreColor), ember=Number(spec.vfx.groundColor);
      this.showPrompt(spec.label,core,1.2);
      this.fx.rune(e.x,e.y-8,blue,185,.94);
      if (!this._remasterCue('gate_collapse','_wind',h.x,1.01) && !G.Sfx.combatCue?.('nova_charge',{pan:(h.x/1280-.5)*.55})) G.Sfx.magic();
      this.after(spec.frames.wind/60,()=>{
        this.fx.gateLight(pivot.x+48*pivot.f,pivot.y-178,e.x,e.y-176);
        this.fx.ring(e.x,e.y-13,blue,180,.36,5,.65);
      });
      this.after(spec.frames.impact/60,()=>{
        if (h.state==='dead'||this.phase!=='boss'||!e.alive||e.dying) return;
        const {reach,lane}=spec.hitbox;
        const ok=G.inFront(pivot.x,e.x,pivot.f,reach)&&G.inLane(e.y,pivot.y,lane);
        if(!ok){this.fx.ring(e.x,e.y-8,blue,150,.3,4,.4);return;}
        const x=e.x,y=e.y,k=Math.round(h.atk*spec.damageScale);
        this.fx.pillar(x,y-8,blue,660,.56,230);
        this.fx.pillar(x,y-8,core,565,.36,75);
        this.fx.ring(x,y-18,ember,560,.68,12,.55);
        this.fx.shockRing(x,y-7,core,475,.56);
        this.fx.impactCross(x,y-180,{color:core,size:285,angle:-.44,glow:.74,dur:.28});
        this.fx.groundBurst(x,y);
        this.fx.debris(x,y-8,24,ember,1.5);
        this.fx.sparkBurst(x,y-67,ember,48,735,-Math.PI/2,{spread:2.7,tex:'spark'});
        this.flashImpact(.26,core);
        this._feel('gate-nova',{stop:.095,shake:18,shakeDur:.32,punch:.055,dirY:.95});
        this.scene.contactPush?.(x,y-142,.128,.39);
        if (!this._remasterContact('gate_collapse',x,1.10,.15) && !G.Sfx.combatCue?.('nova',{pan:(x/1280-.5)*.55})) G.Sfx.hit(true);
        this.stats.damage+=k; this.combo++; this.comboT=2.6;
        this.stats.maxCombo=Math.max(this.stats.maxCombo||0,this.combo);
        e.takeDamage(k,{crit:true,kb:30,dir:pivot.f,gateNova:true});
      });
      return true;
    }

    useSkill2() {
      if (this.duelLab?.active || this.kael._guard) return false;
      const h = this.kael;
      if (h.char?.key==='kael' && (this._kaelUltLocked() || this.kaelSkillActive>0 || !['idle','move'].includes(h.state))) return false;
      const C = this.heroChar || G.CHARS.get('kael');
      const u = C.ult;
      if (this.phase !== 'wave' && this.phase !== 'boss' && this.phase !== 'bossIntro') return false;
      if (this.cooldowns.skill2 > 0 || h.mp < (u.mp || 40) || h.state === 'dead') return false;
      if (h.state === 'ult') return false;
      h.mp -= (u.mp || 40);
      this.skillMax.skill2 = u.cd || 13;
      this.cooldowns.skill2 = this.skillMax.skill2;
      h.state = 'ult';
      h.stateT = 0;
      this._lockKaelUlt(h);
      const remasteredUlt=this._remasterCue('keeper_ult','_wind',h.x,1.01);
      if (!remasteredUlt) G.Sfx.magic();
      if (G.Sfx.playVoice && C.voice.ult) G.Sfx.playVoice(C.voice.ult, { min: 1200, chance: 1 });

      const target = this._densestTarget(true);
      const f = h.facing || 1;
      /* 타격 지점은 화면 가운데 띠(300~985) 안으로 잡는다 — 카메라는 월드 밖으로 나갈 수 없어서
         가장자리에서 터뜨리면 폭발이 화면 밖으로 잘린다(build746). AoE 반경(280~340)이 그대로라
         화면 맨 끝의 적도 여전히 맞는다. */
      const tx = target ? G.clamp(target.x, 300, 985) : G.clamp(h.x + 380 * (h.facing || 1), 300, 985);
      const ty = target ? target.y : G.GROUND_Y;
      const dmg = Math.round(h.atk * (u.dmg || 3));
      const kind = u.kind;
      const gateLight = kind === 'pillar' && C.key === 'kael' && this.kaelGateVfx !== false;
      /* Step 15 — 궁극 판정은 시전 방향·시전 자리로 고정한다(0.62초 뒤에 내려꽃는 판정이
         그사이 돌아선 방향을 따라가면 그려진 자리와 데미지가 어긋난다). */
      this.castFace = f;
      this.castX = h.x;
      const lock = { facing: f, fromX: h.x };

      /* 궁극기 4대 요소 (2026-12-16 · build744, 08:17 지시)
         ① 스킬 액션 모션 : 0.18~0.46초 도약(실제 좌표 이동) + 잔상 + 검기 궤적
         ② 이펙트 : 다층 번개 아크 + 전기 스펙트럼 파동 + 고휘도 글로우·스파크
         ③ 사운드 : 엔진 폭발음(ult_engine_blast) + 대검 바람 + 전격음
         ④ 줌인 : 타격 지점으로 카메라 줌인(1.42배) + 약 1초 슬로우 */
      this.ultLog = this.ultLog || [];
      this._ultNote('cast', { tx: Math.round(tx), ty: Math.round(ty), kind });

      // ── ① 도약 — 목표 앞까지 실제로 날아간다 (리그는 1.35초 ult 포즈) ──
      const landX = G.clamp(tx - f * 150, 160, 1040);
      h.ultLunge = { from: h.x, to: landX, t0: 0.18, t1: 0.46 };
      this._ultNote('lunge', { from: Math.round(h.x), to: Math.round(landX) });

      // 1) 사선 컷인 — 고른 캐릭터의 초상·이름·기술명 (도약을 가리지 않게 compact)
      this._ultCutIn(C, true);
      this.flashImpact(gateLight ? .11 : .34, gateLight ? 0x77bdff : 0xffffff);
      if (!gateLight) this.fx.cinematicCross();
      /* ④ 프레이밍 (build746) — 카엘·도약 착지점·타격점을 한 화면에 담는다.
         예전엔 타격점만 1.42배로 밀어 카엘이 화면 오른쪽 밖으로 나갔다.
         (11시 지시: "카엘이 화면 밖으로 나갔다가 다시 들어오고…전투를 보여줄 수가 없다") */
      const castFrame = this.scene.frameSpan([
        { x: h.x, y: h.centerY - 90 },
        { x: landX, y: h.y - 130 },
        { x: tx, y: ty - 90 },
      ], 0.22, { zoomMax: 1.16, padX: 170, padY: 120 });
      this._ultNote('frame_cast', { z: castFrame });
      this.after(0.90, () => {
        if (this.kael && this.kael.state === 'ult') return;   // 강타 뒤 줌아웃은 _ultImpact 가 맡는다
        this.scene.zoomTo(1.0, 0.42);
      });
      if (this.boss && this.boss.alive) {
        this.fx.ring(this.boss.x, this.boss.centerY, C.colors.ult, 470, 0.65, 11);
        this.fx.ring(this.boss.x, this.boss.centerY, 0xffffff, 600, 0.78, 7);
      }
      this.summonActive = true;

      /* ── ③ 사운드 — 레이어드 큐 시퀀스 (build746)
         모으기(전) → 도약(전) → 하강(중) → 폭발(중) → 잔향(후) 를 0~2.4초에 끊기지 않게 잇는다.
         예전처럼 '킹' 하고 끊기는 단발음 대신, 88개 레이어가 시간축으로 이어진다. */
      const pan = G.clamp(((h.x / 1280) - 0.5) * 0.55, -0.42, 0.42);
      G.Sfx.ultSequence && G.Sfx.ultSequence(pan, 1.0);
      G.Sfx.ultCharge();

      /* ② 모으기 — 선이 아니라 '면'으로: 검끝 전기 구체 + 바닥 원판 + 두께 있는 띠.
         선(bolt)은 위에 얹는 보조로 3가닥만 남긴다. */
      const cx0 = h.x + f * 46, cy0 = h.centerY - 26;
      this.fx.orb(cx0, cy0, { size: 96, dur: 0.60, color: 0x7ff4ff, core: 0xffffff,
        alpha: 0.50, grow: 2.0, spin: 3.4 });
      this.fx.disc(cx0, cy0, { color: 0x2f6bff, core: 0xffffff, size: 190, dur: 0.60,
        grow: 1.7, alpha: 0.20 });
      this.fx.disc(h.x, h.y - 6, { color: 0x3f7bff, size: 340, dur: 0.62, grow: 1.5,
        alpha: 0.18, squash: 0.34 });
      this.fx.band(h.x, h.y - 6, { color: 0x8ff0ff, radius: 210, dur: 0.58, squash: 0.34,
        alpha: 0.38, width: 1.1 });
      this.fx.band(h.x, h.y - 6, { color: 0xc3a4ff, radius: 165, dur: 0.58, squash: 0.34,
        alpha: 0.28, delay: 0.14 });
      for (let i = 0; i < 3; i++) {
        this.after(0.10 + i * 0.14, () => {
          const ax = h.x + f * G.rand(120, 40), ay = h.centerY - G.rand(80, 10);
          this.fx.bolt(ax, ay, ax + G.rand(60, -60), ay + G.rand(70, -70), {
            color: 0x9ff0ff, glow: 0x2f6bff, width: 3.0, dur: 0.12, branches: 1, jag: 0.26,
          });
        });
      }
      // 도약하며 검을 휘두르는 궤적 — 세 번, 서로 다른 각도 (면 원판이 흐른다)
      [0.24, 0.33, 0.41].forEach((tt, i) => this.after(tt, () => {
        this.fx.slash(h.x + f * 30, h.centerY - 20, {
          radius: 250, spread: 1.5, angle: (i - 1) * 0.5 - 0.2 * f, width: 30, dir: f,
          color: C.colors.ult, color2: C.colors.ult2, edge: 0xffffff, dur: 0.2, flare: 1.25, flip: f < 0,
        });
        this.fx.disc(h.x, h.centerY - 30, { color: C.colors.ult, core: 0xffffff,
          size: 210, dur: 0.34, grow: 2.0, alpha: 0.22 });
        this.fx.band(h.x, h.centerY - 30, { color: C.colors.ult2, radius: 175, dur: 0.34,
          alpha: 0.30, width: 0.95 });
        this.fx.sparkBurst(h.x + f * 20, h.centerY - 30, C.colors.ult2, 14, 560, null, { tex: 'spark' });
      }));
      this.after(0.20, () => {
        G.Sfx.playSample && G.Sfx.playSample('sword_whoosh_heavy', { gain: 0.34, rate: 1.06 });
        this._ultNote('leap');
      });
      // 2) 소환 마법진 — 카엘의 폭쇄는 리아가 함께 내려찍는다 (기존 연출 유지)
      this.after(0.24, () => {
        if (kind === 'pillar' && C.key === 'kael') {
          if (gateLight) {
            this.fx.gateLight(h.x+55*f,h.centerY-24,tx,ty-160);
            this.fx.rune(tx, ty - 9, 0x7951fe, 170, .84);
          } else this.fx.rune(tx - 60, ty - 20, 0xb98bff, 150, 1.0);
          this._spawnLia(tx - 150, ty - 2);
        } else {
          this.fx.rune(h.x, h.y - 10, C.colors.ult, 140, 0.9);
        }
      });
      // 3) 타격 — 착지 순간 (0.62초). 연출은 _ultImpact 한 곳에 모은다.
      this.after(0.62, () => this._ultImpact(tx, ty, C, u, dmg, lock, kind, h,
        { gateLight, remasteredUlt }));
      this.after(1.14, () => {
        if (gateLight) {
          this.fx.sparkBurst(tx,ty-42,0xac9ae8,9,170,-Math.PI/2,{spread:1.2});
          return;
        }
        this.fx.sparkBurst(tx, ty - 85, C.colors.ult2, 60, 780, null, { tex: 'spark' });
        this.scene.shake(18, 0.42, { dirY: 0.6 });
        this.scene.punch(0.03, 0.2);
      });
      this.after(1.9, () => { this.summonActive = false; });
      return true;
    }

    /* 궁극기 타격 한 번 — 4대 요소 중 ②③④가 여기에 모인다.
       캐릭터별 결(kind)은 그대로 두고, 그 위에 번개·스펙트럼·줌인·슬로우를 공통으로 얹는다. */
    _ultImpact(tx, ty, C, u, dmg, lock, kind, h, opt = {}) {
      const gateLight = !!opt.gateLight;
      const remasteredUlt = opt.remasteredUlt || null;
      const impactAt = { x: tx, y: ty - 90 };
      /* ④ 줌인 — 강타 순간에 1.42배로 한 번 밀어 넣고, 곧바로 '둘 다 남는' 프레임으로 앉힌다.
         예전엔 타격점만 계속 확대해 카엘이 화면 밖으로 밀렸다(build746). */
      this.scene.zoomTo(1.42, 0.10, impactAt);
      this.after(0.05, () => {
        const settled = this.scene.frameSpan([
          { x: h.x, y: h.centerY - 70 },
          { x: tx, y: ty - 90 },
        ], 0.22, { zoomMax: 1.42, padX: 150, padY: 90, padScreen: 160 });
        this._ultNote('frame_impact', { z: settled });
      });
      this.scene.punch(0.055, 0.24);
      this.scene.shake(26, 0.66, { dirY: 0.55 });
      this.flashImpact(0.28, 0xffffff);
      this._ultNote('impact', { zoom: 1.42 });

      /* ② 이펙트 — "선이 아니라 원·면" (build746)
         중심부 원판 → 두께 있는 파동 띠 → 반구 돔 → 전기 구체 → 면 꽃 순서로 면적을 쌓는다.
         선(번개)은 위에 얹는 보조로만 4가닥 남긴다. */
      /* 가) 중심 원판 — 흰 코어 + 청록 → 보라로 퍼지는 두꺼운 면 */
      /* 면은 '보통 합성'으로 칠해 색이 살아나게 한다(가산 합성으로 겹치면 금방 흰 덩어리가 된다) */
      this.fx.disc(tx, ty - 96, { color: 0x4f9cff, core: 0xd6f2ff, size: 320, dur: 0.60,
        grow: 2.0, alpha: 0.52, blend: 'normal' });
      this.fx.disc(tx, ty - 12, { color: 0x2f6bff, core: null, size: 440, dur: 0.76,
        grow: 1.8, alpha: 0.42, squash: 0.32, blend: 'normal' });
      this.fx.disc(tx, ty - 40, { color: 0x9f7bff, core: null, size: 260, dur: 0.80,
        grow: 2.1, alpha: 0.30, squash: 0.75, blend: 'normal' });
      /* 나) 바닥으로 밀려가는 두께 있는 띠 4겹 — 시안 → 보라 → 금빛 */
      this.fx.band(tx, ty - 8, { color: 0x9fe9ff, radius: 330, dur: 0.58, squash: 0.32,
        alpha: 1.0, width: 2.2, blend: 'normal' });
      this.fx.band(tx, ty - 8, { color: 0x2fb8ff, radius: 460, dur: 0.74, squash: 0.32,
        alpha: 0.85, width: 1.9, delay: 0.05 });
      this.fx.band(tx, ty - 8, { color: 0x8a4dff, radius: 600, dur: 0.92, squash: 0.32,
        alpha: 0.62, width: 1.6, delay: 0.12 });
      this.fx.band(tx, ty - 8, { color: 0xffb03a, radius: 730, dur: 1.08, squash: 0.32,
        alpha: 0.40, width: 1.3, delay: 0.2 });
      /* 다) 부푸는 반구 돔 — 폭발의 부피 */
      this.fx.dome(tx, ty - 4, { w: 420, h: 250, color: 0x3fc6ff, core: 0xd8f6ff, alpha: 0.42,
        blend: 'normal' });
      this.fx.dome(tx, ty - 4, { w: 300, h: 185, color: 0x8f6bff, core: 0xd8c6ff, alpha: 0.32,
        delay: 0.08, band: false, blend: 'normal' });
      /* 라) 가운데 전기 구체 + 주위 면 꽃 */
      this.fx.orb(tx, ty - 100, { size: 150, dur: 0.64, color: 0xffcf6a, core: 0xfff2cc,
        grow: 2.0, alpha: 0.34, spin: -3.0 });
      this.fx.bloom(tx, ty - 76, { count: 7, dist: 250, size: 165, dur: 0.66,
        squash: 0.92, alpha: 0.26, blend: 'normal' });
      /* 마) 전기 스펙트럼 파동 — 링이 아니라 '살'을 가진 면으로 퍼진다 */
      this.fx.spectrum(tx, ty - 10, { rings: 3, maxRadius: 540, dur: 0.88, width: 9,
        stagger: 0.09, fill: true, fillAlpha: 0.10 });
      this.fx.spectrum(tx, ty - 180, { rings: 2, maxRadius: 370, dur: 0.72, width: 7,
        squash: 0.72, stagger: 0.08, fill: true, fillAlpha: 0.08 });
      /* 바) 선은 보조 — 위에서 내리꽂히는 번개 3파 */
      this.fx.lightning(tx, ty - 6, { count: 5, spread: 110, width: 4.4, dur: 0.26, height: 560,
        color: 0x8ff0ff, glow: 0x2f6bff });
      this.after(0.05, () => this.fx.lightning(tx - 130, ty - 4, { count: 2, spread: 55, width: 3.0, dur: 0.20, height: 470,
        color: 0xc3a4ff, glow: 0x7a4bff }));
      this.after(0.11, () => this.fx.lightning(tx + 140, ty - 4, { count: 2, spread: 55, width: 3.0, dur: 0.20, height: 470,
        color: 0xffe0a0, glow: 0xff9d3d }));
      G.Sfx.ultZap(0.34);
      this.after(0.07, () => G.Sfx.ultZap(0.22));
      /* ② 고휘도 글로우·스파크 */
      this.fx.glow(tx, ty - 80, 0xffffff, 130, 0.24, { alpha: 0.34 });
      this.fx.glow(tx, ty - 80, C.colors.ult2, 340, 0.50, { alpha: 0.22 });
      this.fx.sparkBurst(tx, ty - 90, 0xffffff, 40, 1180, -Math.PI / 2, { spread: 1.5, tex: 'spark' });
      this.fx.sparkBurst(tx, ty - 20, C.colors.ult2, 34, 820);

      /* 캐릭터별 결 — 기존 연출을 그대로 유지한다 */
      if (gateLight) {
        this.fx.pillar(tx, ty - 7, 0x8250ff, 640, .60, 145);
        this.fx.pillar(tx, ty - 7, 0xddd2ff, 590, .36, 48);
        this.fx.shockRing(tx, ty - 5, 0xbf98ff, 420, .53);
        this.fx.groundBurst(tx, ty);
        this.fx.debris(tx, ty - 7, 12, 0xd1b4ff, 1.15);
        if (this.scene.contactPush) this.scene.contactPush(tx, ty - 140, .105, .32);
        const contacts = this._skillHit(tx, ty, u.radius || 280, dmg,
          { crit: true, color: C.colors.ult, knock: G.FEEL.ult.knock, ...lock });
        if (remasteredUlt && contacts) this._remasterContact('keeper_ult', tx, 1.06, .13);
      } else if (kind === 'pillar') {
        this.fx.pillar(tx, ty - 10, C.colors.ult2, 680, 1.05, 240);
        this.fx.pillar(tx - 90, ty - 10, C.colors.ult, 520, 0.9, 110);
        this.fx.pillar(tx + 90, ty - 10, C.colors.ult, 520, 0.9, 110);
        this.fx.ring(tx, ty - 10, C.colors.ult, 400, 0.8, 12, 0.42);
        this.fx.shockRing(tx, ty - 30, 0xffffff, 690, 0.6);
        this.fx.groundBurst(tx, ty);
        const contacts = this._skillHit(tx, ty, u.radius || 280, dmg,
          { crit: true, color: C.colors.ult, knock: G.FEEL.ult.knock, ...lock });
        if (remasteredUlt && contacts) this._remasterContact('keeper_ult', tx, 1.06, .13);
      } else if (kind === 'blessing') {
        this.fx.ring(h.x, h.y - 10, C.colors.ult, 460, 0.9, 14);
        this.fx.pillar(h.x, h.y - 10, C.colors.ult2, 620, 1.0, 220);
        this.fx.sparkBurst(h.x, h.y - 90, 0xfff0c0, 70, 720);
        const heal = Math.round(h.hpMax * (u.heal || 0.4));
        h.hp = Math.min(h.hpMax, h.hp + heal);
        this.fx.damage(h.x, h.y - 170, heal, { color: 0x8effc0, size: 34 });
        this._skillHit(h.x, h.y, u.radius || 320, dmg, { crit: true, color: C.colors.ult, knock: 560, ...lock });
      } else if (kind === 'quake') {
        this.fx.shockRing(h.x, h.y - 6, C.colors.ult, 700, 0.8);
        this.fx.shockRing(h.x, h.y - 6, 0xffffff, 460, 0.55);
        this.fx.groundBurst(h.x, h.y);
        this.fx.debris(h.x, h.y, 16, 0xffcf9a, 1.3);
        this._skillHit(h.x, h.y, u.radius || 340, dmg, { crit: true, color: C.colors.ult2, knock: 340, stun: u.stun || 2, ...lock });
      } else if (kind === 'hunt') {
        for (let i = 0; i < 5; i++) {
          this.after(i * 0.09, () => {
            const ex = tx + G.rand(90, -90), ey = ty + G.rand(30, -30);
            this.fx.slash(ex - 60, ey - 90, { radius: 220, spread: 1.5, angle: G.rand(0.6, -0.6), width: 20,
              color: C.colors.slash, color2: C.colors.slash2, edge: 0xffffff, dur: 0.18 });
            this.fx.sparkBurst(ex, ey - 90, 0xdff2ff, 20, 520);
          });
        }
        this._skillHit(tx, ty, u.radius || 250, dmg, { crit: true, color: C.colors.slash2, knock: 420, slow: 2.5, ...lock });
      }
      /* ParticleFX 'sweep' 시트는 궁극기에서 뺐다(build746) — 흰 판때기처럼 화면을 덮어
         원·면 이펙트를 가리고 카엘까지 묻혔다. 면 연출은 위의 원판·띠·돔이 맡는다. */

      /* ③ 엔진 폭발음 — 중저음 임팩트 (새 합성 샘플) + 절차적 히트.
         다른 개발선의 리마스터 큐(레이어드)가 있으면 그 위에 얹히고, 없으면 단독으로 난다. */
      G.Sfx.ultBlast();
      if (!remasteredUlt) G.Sfx.hit(true);

      /* ④ 약 1초 슬로우 — 타격 프레임부터 세계가 천천히 흐른다 */
      this.slowT = Math.max(this.slowT || 0, 1.0);
      this.feelLog.push({ t: +this.time.toFixed(3), kind: 'ultSlow', stop: 0, shake: 0, punch: 0,
        dir: 0, dirY: 0, combo: this.combo });
      if (this.feelLog.length > 200) this.feelLog.shift();

      /* 타격감(히트스톱·셰이크) — 기존 값 유지 */
      this._feel('ult', { stop: G.FEEL.ult.stop, shake: G.FEEL.ult.shake, shakeDur: G.FEEL.ult.shakeDur,
        punch: G.FEEL.ult.punch, dirY: 0.55 });
      this.combo += 3;
      this.comboT = 2.8;
      this.stats.maxCombo = Math.max(this.stats.maxCombo, this.combo);
      /* ② 한 흐름으로 잇기 — 폭발 뒤로 잔향·잔류가 끊기지 않고 이어진다 (build746)
         "하나로 이어져야 되는데…" 지시에 따라 타격 후 2초까지 면이 마르지 않게 쌓는다. */
      this.after(0.14, () => {
        this.fx.band(tx, ty - 6, { color: 0x8ff0ff, radius: 500, dur: 0.60, squash: 0.30, alpha: 0.28 });
        this.fx.disc(tx, ty - 60, { color: 0xc3a4ff, core: 0xffffff, size: 280, dur: 0.45, grow: 2.0, alpha: 0.16 });
      });
      this.after(0.34, () => {
        this.fx.band(tx, ty - 6, { color: 0xffe0a0, radius: 620, dur: 0.72, squash: 0.30, alpha: 0.18 });
        this.fx.debris(tx, ty - 8, 18, C.colors.ult2, 1.35);
      });
      this.after(0.58, () => {
        this.fx.spectrum(tx, ty - 8, { rings: 2, maxRadius: 480, dur: 0.85, width: 7, stagger: 0.12,
          fill: true, fillAlpha: 0.08, colors: [0x8ff0ff, 0xc3a4ff] });
        this.fx.disc(tx, ty - 40, { color: 0x3f7bff, size: 380, dur: 0.70, grow: 1.5, alpha: 0.10, squash: 0.55 });
      });
      this.after(0.95, () => {
        this.fx.band(tx, ty - 6, { color: 0x8ff0ff, radius: 900, dur: 0.90, squash: 0.26, alpha: 0.14, width: 0.8 });
        this.fx.sparkBurst(tx, ty - 120, 0xc3a4ff, 16, 260, -Math.PI / 2, { spread: 1.1, tex: 'spark' });
      });
      this.after(1.30, () => {
        this.fx.disc(tx, ty - 90, { color: C.colors.ult2, size: 460, dur: 0.9, grow: 1.3, alpha: 0.10, squash: 0.8 });
        this.fx.dust(tx, ty, 1, 0.7);
      });
      this.after(1.75, () => this.fx.disc(tx, ty - 70, { color: C.colors.ult, size: 380, dur: 1.0, grow: 1.2, alpha: 0.07, squash: 0.7 }));

      /* 줌을 풀어 준다 — 느린 화면에서 천천히 빠져나온다 (카엘·타격점을 함께 담은 채) */
      this.after(0.55, () => this.scene.frameSpan([
        { x: h.x, y: h.centerY - 70 },
        { x: tx, y: ty - 90 },
      ], 0.85, { zoomMax: 1.0, padX: 260, padY: 150 }));
    }

    _ultNote(phase, extra) {
      this.ultLog = this.ultLog || [];
      const k = this.kael;
      this.ultLog.push(Object.assign({
        phase, t: +this.time.toFixed(3),
        x: k ? Math.round(k.x) : null, stateT: k ? +k.stateT.toFixed(2) : null,
        zoom: +this.scene.zoom.toFixed(3), camX: +(this.scene.camShift.x).toFixed(1),
        slowT: +(this.slowT || 0).toFixed(2), fx: this.fx.count,
      }, extra || {}));
      if (this.ultLog.length > 40) this.ultLog.shift();
      return this.ultLog[this.ultLog.length - 1];
    }

    /* ---------------- 리아 협동 · 성광 협공 (Step 4-3) ----------------
     * 궁극기(L · 빛의 심판)와는 다른 축의 기믹이다.
     *   L : 리아를 잠깐 소환해 한 번 크게 내려찍는 광역 폭딜 (리아 MP 40, 13초 쿨)
     *   R : 게이지를 모아 8초짜리 '성광 결계'를 두르는 지속 협동 (리아가 필드에 합류)
     * 같은 리아의 힘을 쓰지만 자원·연출·지속이 달라서, 둘을 섞어 쓰면 서로를 보완한다.
     * 조작은 R(또는 C) 키와 HUD 협동 버튼 두 길만 추가했고 기존 키는 건드리지 않았다. */
    /* 협동 파트너 — 기본은 리아. 리아가 직접 출전하면 카엘이 호응한다 (Step 7) */
    coopPartner() {
      const key = this.deployChar === 'lia' ? 'kael' : 'lia';
      return (G.CHARS && G.CHARS.get) ? G.CHARS.get(key) : null;
    }

    coopLabel() {
      const P = this.coopPartner();
      if (!P) return '성광 협공';
      return P.name + ' · ' + (P.key === 'lia' ? '성광 협공' : '성광 호응');
    }

    coopState() {
      return {
        gauge: +this.coopGauge.toFixed(1),
        max: this.coopMax,
        pct: +(this.coopGauge / this.coopMax).toFixed(3),
        ready: this.coopGauge >= this.coopMax && this.coopActive <= 0 && this.coopCd <= 0,
        active: +this.coopActive.toFixed(2),
        cd: +this.coopCd.toFixed(2),
        uses: this.coopUses,
        shield: !!this.coopShield,
        companion: !!(this.coopLia && this.coopLia.obj),
        cutin: !!this.coopCutin,
        atkMul: this.coopActive > 0 ? G.COOP.atkMul : 1,
        dmgTakenMul: this.coopActive > 0 ? G.COOP.dmgTakenMul : 1,
        log: this.coopLog.slice(-8),
      };
    }

    _coopGain(n) {
      this.coopGauge = G.clamp(this.coopGauge + n, 0, this.coopMax);
    }

    useCoop() {
      if (this.phase !== 'wave' && this.phase !== 'boss' && this.phase !== 'bossIntro') return false;
      if (!this.kael || this.kael.state === 'dead') return false;
      if (this.coopActive > 0 || this.coopCd > 0) return false;
      if (this.coopGauge < this.coopMax) {
        this.showPrompt('협동 게이지가 아직 모자라', 0xa9c9e8, 0.8);
        return false;
      }
      this.coopGauge = 0;
      this.coopActive = G.COOP.dur;
      this.coopCd = G.COOP.cd;
      this.coopUses++;
      const kael = this.kael;
      const before = kael.hp;
      const heal = Math.max(1, Math.round(kael.hpMax * G.COOP.healPct));
      kael.hp = Math.min(kael.hpMax, kael.hp + heal);
      this.coopLog.push({ t: +this.time.toFixed(2), kind: 'activate', heal: Math.round(kael.hp - before), dur: G.COOP.dur });

      // 1) 협동 사선 컷인 — 파트너 초상 (리아 또는 카엘)
      const P = this.coopPartner();
      this._liaCoopCutIn(P);
      this.flashImpact(0.6, 0xfff2c8);
      this.fx.cinematicCross();
      this.scene.zoomTo(1.05, 0.22);
      this.after(0.5, () => { if (this.phase === 'wave' || this.phase === 'boss') this.scene.zoomTo(1, 0.45); });
      if (P && P.voice && P.voice.ult && G.Sfx.playVoice) G.Sfx.playVoice(P.voice.ult, { min: 2600, chance: 1 });
      const shieldRemastered=this._remasterCue('lia_shield','_wind',kael.x,.97);
      if(!shieldRemastered) G.Sfx.magic();
      this.showPrompt(this.coopLabel(), 0xffe9a8, 1.5);

      // 2) 발동 순간: 빛기둥 + 성문 빛의 결계
      this.after(0.16, () => {
        if (!this.kael || this.kael.state === 'dead') return;
        this.fx.pillar(kael.x, kael.y - 8, 0xffe9a8, 540, 0.72, 150);
        this.fx.ring(kael.x, kael.y - 8, 0xffd166, 330, 0.72, 8, 0.42);
        this.fx.rune(kael.x, kael.y - 10, 0xffd166, 128, 0.9);
        this.fx.sparkBurst(kael.x, kael.y - 110, 0xffe9a8, 26, 460);
        this.fx.popText(kael.x, kael.y - 168, '성광 결계', { color: 0xffe9a8, size: 26, dur: 1.1, stroke: 0x3a2404 });
        this._spawnCoopPartner();
        this._spawnCoopShield();
        if(shieldRemastered) this._remasterCue('lia_shield','',kael.x,1.04);
      });
      return true;
    }

    /* 결계 종료 — 필드의 리아가 서서히 사라진다 */
    _endCoop() {
      this.coopLog.push({ t: +this.time.toFixed(2), kind: 'end' });
      if (this.coopLia) this.coopLia.ending = 0;
      if(this.kael) this._remasterCue('lia_shield','_tail',this.kael.x,.80);
      if (this.kael) this.fx.ring(this.kael.x, this.kael.y - 96, 0xffd166, 250, 0.5, 5, 0.5);
    }

    /* 성광 호응타 — 플레이어가 적을 맞히면 파트너의 빛이 반 박자 늦게 따라 꽂힌다 */
    _coopFollow(target, hero, isBoss) {
      if (this.coopActive <= 0 || !target) return;
      if (this.time - this._coopFollowT < G.COOP.followGap) return;
      this._coopFollowT = this.time;
      const P = this.coopPartner();
      const PC = P ? P.colors : { slash: 0xffd166, slash2: 0xfff2c8 };
      const dmg = Math.max(1, Math.round((hero.atk || 150) * G.COOP.followMul * G.rand(1.08, 0.92)));
      const tx = target.x;
      const ty = target.centerY;
      const dir = Math.sign(target.x - hero.x) || (hero.facing || 1);
      this._remasterCue('lia_follow','_wind',hero.x,.69);
      this.after(G.COOP.followDelay, () => {
        // 맞은 적이 그 사이 쓰러졌으면 근처에 남은 적에게 빛이 대신 꽂힌다
        let tgt = target;
        if (!tgt || !tgt.alive || tgt.dying) {
          tgt = null;
          if (this.boss && this.boss.alive && !this.boss.dying && Math.abs(this.boss.x - tx) < 220) tgt = this.boss;
          if (!tgt) tgt = this.enemies.find((e) => e.alive && !e.dying && Math.abs(e.x - tx) < 190) || null;
        }
        if (!tgt) return;
        this.stats.damage += dmg;
        if (tgt === this.boss) tgt.takeDamage(dmg, { crit: false, kb: 12, dir });
        else tgt.takeDamage(dmg, { crit: false, color: 0xffe9a8, knock: 26, dir });
        this._remasterContact('lia_follow',tgt.x,.86,.11);
        this.fx.slash(tx, ty - 10, {
          radius: 132, spread: 0.9, angle: -1.15, width: 13,
          color: PC.slash, color2: PC.slash2, edge: 0xffffff, dur: 0.19,
        });
        this.fx.sparkBurst(tx, ty - 30, PC.slash2, 9, 300);
        this.fx.impactCross(tx, ty - 20, { size: 96, angle: G.rand(0.9, 0.35), color: PC.slash, dur: 0.14, glow: 0.3 });
        this.scene.punch(0.012, 0.13);
        const L = this.coopLia;
        if (L && L.obj) this.fx.ring(L.obj.x, L.obj.y - 150, 0xffe9a8, 110, 0.32, 3, 0.4);
        this.combo += 1;
        this.comboT = 2.4;
        this.stats.maxCombo = Math.max(this.stats.maxCombo, this.combo);
        this.coopLog.push({ t: +this.time.toFixed(2), kind: 'follow', dmg, boss: !!isBoss });
      });
    }

    /* 필드에 합류한 협동 파트너 — 3/4 관절 리그로 플레이어 옆을 따라다닌다 (Step 7) */
    _spawnCoopPartner() {
      const prev = this.coopLia;
      if (prev && prev.obj) { prev.obj.destroy({ children: true }); this.coopLia = null; }
      const kael = this.kael;
      if (!kael) return;
      const P = this.coopPartner();
      const PC = P ? P.colors : { slash: 0xffd166, slash2: 0xfff2c8, glow: 0xffd166 };
      const o = new PIXI.Container();
      const sh = new PIXI.Sprite(G.Assets.tex.shadow);
      sh.anchor.set(0.5); sh.width = 150; sh.height = 52; sh.alpha = 0.34; sh.tint = 0x000000;
      o.addChild(sh);
      const glow = new PIXI.Sprite(G.Assets.tex.glow);
      glow.anchor.set(0.5); glow.blendMode = 'add'; glow.tint = PC.glow;
      glow.width = 400; glow.height = 400; glow.y = -180; glow.alpha = 0.3;
      o.addChild(glow);
      let spr = null;
      let rig = null;
      const def = P && G.Rigs ? G.Rigs.get(G.CHARS.rigKey(P.key, 'basic')) : null;
      if (def) {
        rig = new G.Rig(def, { artFacing: P.artFacing || 1, mainArm: P.mainArm || 'near' });
        rig.setBodyPx(236);
        rig.setState('cast', 0.6, {});
        rig.update(0.016);
        o.addChild(rig.root);
      } else {
        const sd = G.Assets.sd && G.Assets.sd.lia_sd_idle;
        if (sd && sd.texture) {
          spr = new PIXI.Sprite(sd.texture);
          spr.anchor.set(sd.ax, sd.ay);
          spr.scale.set(236 / (sd.bodyH || sd.h));
          o.addChild(spr);
        }
      }
      // 발밑 성광 문양
      const rune = new PIXI.Graphics();
      rune.y = -6;
      rune.ellipse(0, 0, 96, 30).stroke({ width: 2.4, color: 0xffd166, alpha: 0.8 });
      rune.ellipse(0, 0, 70, 21).stroke({ width: 1.4, color: 0xfff2c8, alpha: 0.6 });
      for (let i = 0; i < 8; i++) {
        const ang = (i / 8) * G.TAU;
        rune.moveTo(Math.cos(ang) * 70, Math.sin(ang) * 21);
        rune.lineTo(Math.cos(ang) * 96, Math.sin(ang) * 30);
      }
      rune.stroke({ width: 1.2, color: 0xffe9a8, alpha: 0.55 });
      o.addChild(rune);

      const f = kael.facing || 1;
      o.x = G.clamp(kael.x - 150 * f, 120, 1120);
      o.y = kael.y + 6;
      o.zIndex = o.y;
      o.alpha = 0;
      this.actorLayer.addChild(o);
      this.coopLia = { obj: o, spr, rig, glow, rune, alpha: 0, ending: -1, t: 0, facing: -f };
      this.fx.rune(o.x, o.y - 8, 0xffd166, 120, 0.8);
      this.fx.sparkBurst(o.x, o.y - 140, PC.slash2, 20, 380);
    }

    /* 카엘을 감싸는 성문 빛의 결계 (지속이 끝나면 옅어지며 사라진다) */
    _spawnCoopShield() {
      if (this.coopShield) { this.coopShield.obj.destroy({ children: true }); this.coopShield = null; }
      const kael = this.kael;
      if (!kael) return;
      const c = new PIXI.Container();
      const dome = new PIXI.Graphics();
      dome.ellipse(0, 0, 116, 152).fill({ color: 0xffd166, alpha: 0.05 });
      dome.ellipse(0, 0, 116, 152).stroke({ width: 3, color: 0xffd166, alpha: 0.55 });
      dome.ellipse(0, 0, 98, 128).stroke({ width: 1.4, color: 0xfff2c8, alpha: 0.32 });
      for (let i = 0; i < 6; i++) {
        const a = -Math.PI / 2 + (i / 6) * Math.PI;
        dome.moveTo(Math.cos(a) * 116, Math.sin(a) * 152);
        dome.lineTo(Math.cos(a) * 116 * 0.84, Math.sin(a) * 152 * 0.84);
      }
      dome.stroke({ width: 1.6, color: 0xffe9a8, alpha: 0.3 });
      dome.blendMode = 'add';
      c.addChild(dome);
      c.x = kael.x;
      c.y = kael.y - 148;         // 반원 결계의 바닥이 카엘 발치에 닿는다
      c.zIndex = kael.y - 1;      // 카엘 뒤에 깔려 검을 가리지 않는다
      c.alpha = 0.8;
      this.actorLayer.addChild(c);
      this.coopShield = { obj: c, dome, t: 0, fade: 1 };
    }

    _updateCoop(dt) {
      const kael = this.kael;
      const S = this.coopShield;
      if (S && kael) {
        S.t += dt;
        const target = this.coopActive > 0 ? 1 : 0;
        S.fade = G.lerp(S.fade, target, 1 - Math.pow(0.02, dt));
        S.obj.x = kael.x;
        S.obj.y = kael.y - 148;
        S.obj.zIndex = kael.y - 1;
        S.obj.alpha = (0.72 + Math.sin(S.t * 6) * 0.14) * S.fade;
        S.dome.rotation = Math.sin(S.t * 0.8) * 0.03;
        if (S.fade < 0.02) { S.obj.destroy({ children: true }); this.coopShield = null; }
      }
      const L = this.coopLia;
      if (L && L.obj && kael) {
        L.t += dt;
        const f = kael.facing || 1;
        const tx = G.clamp(kael.x - 148 * f, 120, 1120);
        const ty = kael.y + 4;
        L.obj.x = G.lerp(L.obj.x, tx, 1 - Math.pow(0.0025, dt));
        L.obj.y = G.lerp(L.obj.y, ty, 1 - Math.pow(0.01, dt)) - Math.sin(L.t * 3.4) * 0.6;
        L.obj.zIndex = L.obj.y;
        L.alpha = Math.min(1, L.alpha + dt * 6);
        if (L.ending >= 0) {
          L.ending += dt;
          L.obj.alpha = Math.max(0, 1 - L.ending / 0.35);
          if (L.ending >= 0.35) { L.obj.destroy({ children: true }); this.coopLia = null; }
        } else {
          L.obj.alpha = L.alpha * (0.92 + Math.sin(L.t * 8) * 0.08);
        }
        if (L.glow) L.glow.alpha = 0.26 + Math.sin(L.t * 9) * 0.08;
        if (L.rune) L.rune.rotation += dt * 1.4;
        if (L.spr && 'rotation' in L.spr) L.spr.rotation = Math.sin(L.t * 7) * 0.02;
        if (L.rig && L.rig.body && !L.rig.body.destroyed) {
          // 플레이어를 바라보며 서 있고, 반 박자마다 성광을 쏘는 자세
          L.rig.setFacing(kael.facing || 1);
          L.rig.setState('cast', 0.35 + 0.3 * Math.sin(L.t * 2.6), {});
          L.rig.update(dt);
        }
        if (this.coopActive > 0 && G.chance(0.3)) {
          this.fx._particle(L.obj.x + G.rand(50, -50), L.obj.y - G.rand(200, 20), {
            color: 0xffe9a8, size: G.rand(14, 5), vx: G.rand(40, -40), vy: G.rand(-10, -90),
            life: 0.5, additive: true,
          });
        }
      }
    }

    /* 협동 전용 사선 컷인 — 파트너(리아/카엘)의 초상과 문구 (Step 7) */
    _liaCoopCutIn(P) {
      if (this.coopCutin) {
        this.coopCutin.destroy({ children: true });
        this.coopCutin = null;
      }
      const c = new PIXI.Container();
      c.zIndex = 15;
      const band = new PIXI.Graphics();
      band.poly([-30, 168, 512, 78, 626, 322, -30, 448]).fill({ color: 0x241703, alpha: 0.88 });
      band.poly([-30, 196, 512, 106, 604, 304, -30, 420]).fill({ color: 0xffb030, alpha: 0.20 });
      band.poly([-30, 438, 210, 348, 252, 362, -30, 466]).fill({ color: 0xffe9a8, alpha: 0.34 });
      band.moveTo(-30, 168).lineTo(512, 78).stroke({ width: 3, color: 0xffd166, alpha: 0.85 });
      band.moveTo(512, 78).lineTo(626, 322).stroke({ width: 1.8, color: 0xffe9a8, alpha: 0.6 });
      c.addChild(band);

      const por = new PIXI.Sprite(P ? this._portraitTex(P, 'basic') : G.Assets.tex.portraitLia);
      por.anchor.set(0.5);
      por.width = 288; por.height = 288;
      por.x = 172; por.y = 276;
      if (por.texture && por.texture !== PIXI.Texture.WHITE) c.addChild(por);

      const g = new PIXI.Sprite(G.Assets.tex.glow);
      g.anchor.set(0.5);
      g.blendMode = 'add';
      g.tint = 0xffd166;
      g.width = 520; g.height = 520;
      g.x = 172; g.y = 286;
      g.alpha = 0.36;
      c.addChild(g);

      const name = new PIXI.Text({
        text: P ? (P.name + ' · ' + (P.key === 'lia' ? '성광 협공' : '성광 호응')) : '리아 · 성광 협공',
        style: G.style({ fontSize: 38, fontWeight: '900', fill: 0xfff6e0, letterSpacing: 3, stroke: { color: 0x3a2404, width: 8 } }),
      });
      name.anchor.set(0, 0.5);
      name.x = 330; name.y = 248;
      c.addChild(name);

      const sub = new PIXI.Text({
        text: 'CO-OP  ·  성문 빛의 결계',
        style: G.style({ fontSize: 17, fill: 0xffd9a0, fontWeight: '800', letterSpacing: 2 }),
      });
      sub.anchor.set(0, 0.5);
      sub.x = 334; sub.y = 296;
      c.addChild(sub);

      c.x = -660;
      c.alpha = 0;
      this.screenC.addChild(c);
      this.coopCutin = c;
      this.coopCutT = 0;
    }

    /* ---------------- 보스 스킬 컷인 ---------------- */
    /* 보스가 강력 기술을 시전할 때 오른쪽에서 붉은 배너 + 초상화가 밀려 들어온다.
       판정을 바꾸지 않고 "누구의 어떤 기술인지"만 알려 주는 연출이라, 예고가 막 시작되는
       순간에 띄우고 1.2초만 유지한다. 오른쪽 1/3만 덮어 장판·회피 판단을 가리지 않는다. */
    onBossSkill(kind) {
      if (this.bossCutCD > 0) return;
      if (this.phase !== 'boss' && this.phase !== 'bossIntro') return;
      if (!this.boss || !this.boss.alive || this.boss.dying) return;
      const info = BOSS_SKILL_CUTIN[kind];
      if (!info) return;
      this.bossCutCD = 13;
      this.bossCutDur = 1.22;
      this.bossCutLog.push({ t: +this.time.toFixed(2), kind });
      this.bossCutKind = kind;
      this._bossCutIn(info);
      this.flashImpact(0.38, 0xff2a3c);
      this.scene.shake(9, 0.3);
      this.scene.punch(0.02, 0.18);
      this.scene.zoomTo(1.03, 0.18);
      this.after(0.45, () => { if (this.phase === 'boss') this.scene.zoomTo(1, 0.42); });
      G.Sfx.bossRoar();
      if (G.Sfx.playVoice) G.Sfx.playVoice('boss_roar', { min: 6000, chance: 0.85, priority: 3 });
    }

    /* 아르카논 2페이즈 전환 (Step 9-2) — 사선 컷인 + 하단 자막 구어체 대사 + 예고판 정리.
     * 보스 쪽(_checkPhase)에서 phaseLock 1.7초 · tele.clear() 를 이미 세워 두고 부른다.
     * 여기서는 보이는 것만 담당한다: 컷인 · 화면 진동 · 자막 · 보이스. */
    onBossPhaseTransition(boss, idx) {
      const PH = boss && boss.phases ? boss.phases[idx] : (G.BOSS_PHASES && G.BOSS_PHASES[idx]);
      if (!PH || !PH.cut) return;
      this.bossPhaseLog.push({ t: +this.time.toFixed(2), phase: PH.key, hp: Math.round(boss.hp) });
      this.bossCutCD = 6;          // 전환 컷인 뒤 바로 스킬 컷인이 겹치지 않게
      this.bossCutDur = 1.95;      // phaseLock(1.7초)과 같은 리듬으로 보여 준다
      this.bossCutKind = 'phase';
      this._bossCutIn(PH.cut);
      const abyss = PH.cut.tone === 'abyss';
      this.flashImpact(0.6, abyss ? 0x7fe8ff : 0xff7a8a);
      this.scene.shake(18, 0.7, { dirY: 0.5 });
      this.scene.punch(0.038, 0.3);
      this.scene.zoomTo(1.08, 0.32);
      this.fx.shockRing(boss.x - 60, boss.y - 8, abyss ? 0x4fd6ff : 0xff5a6e, 470, 0.8);
      this.fx.sparkBurst(boss.x - 40, boss.centerY, abyss ? 0xbff6ff : 0xffd0d8, 42, 720);
      this.showPrompt(PH.label + ' 돌입', abyss ? 0x7fe8ff : 0xff8a99, 1.8);
      this.after(0.62, () => { if (this.phase === 'boss') this.scene.zoomTo(1, 0.6); });
      this.after(1.28, () => this.dialogueLine(this.stage && this.stage.key === 'sanctum' ? '아르카논 · 심연' : '아르카논', PH.cut.line, 3.2));
      G.Sfx.bossRoar();
      if (G.Sfx.playVoice) G.Sfx.playVoice('boss_roar', { min: 0, chance: 1, priority: 3 });
    }

    /* 하단 자막 한 줄 — 컷인이 지나간 자리에 남겨 전환 대사를 읽게 한다 */
    dialogueLine(name, text, dur = 2.6) {
      if (!text) return;
      if (this.dialogueC) { this.dialogueC.destroy({ children: true }); this.dialogueC = null; }
      const c = new PIXI.Container();
      c.zIndex = 14;
      const w = 520, h = 78, x = 286, y = 618;
      const g = new PIXI.Graphics();
      platePath(g, x, y, w, h, 12, 0x0a0912, 0.88);
      plateEdge(g, x, y, w, h, 12, 0xff8a5a, 0.55, 1.4);
      gem(g, x, y + 13, 6, 0xff8a5a, 0.9);
      gem(g, x + w, y + 13, 6, 0xff8a5a, 0.9);
      c.addChild(g);
      const nm = new PIXI.Text({
        text: name,
        style: G.style({ fontSize: 14, fontWeight: '900', fill: 0xffb08a, letterSpacing: 2 }),
      });
      nm.x = x + 18; nm.y = y + 8;
      c.addChild(nm);
      const tx = new PIXI.Text({
        text,
        style: G.style({
          fontSize: 19, fontWeight: '700', fill: 0xf2f8ff,
          wordWrap: true, wordWrapWidth: w - 40, lineHeight: 25,
        }),
      });
      tx.x = x + 18; tx.y = y + 30;
      c.addChild(tx);
      c.alpha = 0;
      this.screenC.addChild(c);
      this.dialogueC = c;
      this.dialogueT = 0;
      this.dialogueDur = dur;
      this.lastLine = name + ': ' + text;
    }

    _updateDialogue(realDt) {
      if (!this.dialogueC) return;
      this.dialogueT += realDt;
      const tin = G.clamp(this.dialogueT / 0.18, 0, 1);
      const out = G.clamp((this.dialogueT - Math.max(0.2, this.dialogueDur - 0.3)) / 0.3, 0, 1);
      this.dialogueC.alpha = Math.min(tin, 1 - out);
      if (this.dialogueT >= this.dialogueDur) {
        this.dialogueC.destroy({ children: true });
        this.dialogueC = null;
      }
    }

    _bossCutIn(info) {
      if (this.bossCutin) {
        this.bossCutin.destroy({ children: true });
        this.bossCutin = null;
      }
      /* Step 18 — 4스테이지 보스는 같은 사선 배너를 심연빛(칡록)으로 쓴다.
         1~3스테이지는 종전 붉은 배너 그대로(기본 tone). */
      const abyss = info.tone === 'abyss';
      const T = abyss
        ? { deep: 0x02131c, mid: 0x0d7f9c, edge: 0x4fe0ff, glow: 0x2fe0ff, aura: 0x7ff2ff,
            line: 0x4fe0ff, line2: 0xbff6ff, name: 0xe6fdff, move: 0xa8f2ff, sub: 0x7fe4ff, stroke: 0x02222c,
            lord: 'ABYSS LORD  ·  ' }
        : { deep: 0x24050a, mid: 0xa80f1c, edge: 0xff5a3c, glow: 0xff2a22, aura: 0xff3a1e,
            line: 0xff3b32, line2: 0xff6a4a, name: 0xffe6dc, move: 0xffb4a2, sub: 0xff8f78, stroke: 0x3a0409,
            lord: 'SHADOW LORD  ·  ' };
      const c = new PIXI.Container();
      c.zIndex = 16;

      const band = new PIXI.Graphics();
      band.poly([1310, 176, 792, 104, 676, 340, 1310, 452]).fill({ color: T.deep, alpha: 0.9 });
      band.poly([1310, 208, 788, 136, 700, 322, 1310, 428]).fill({ color: T.mid, alpha: 0.22 });
      band.poly([1310, 444, 1076, 360, 1034, 376, 1310, 470]).fill({ color: T.edge, alpha: 0.32 });
      band.moveTo(1310, 176).lineTo(792, 104).stroke({ width: 4, color: T.line, alpha: 0.9 });
      band.moveTo(792, 104).lineTo(676, 340).stroke({ width: 2.4, color: T.line2, alpha: 0.75 });
      band.moveTo(1310, 452).lineTo(676, 340).stroke({ width: 1.6, color: T.edge, alpha: 0.4 });
      c.addChild(band);

      // 초상화 뒤 잔광
      const g = new PIXI.Sprite(G.Assets.tex.glow);
      g.anchor.set(0.5);
      g.blendMode = 'add';
      g.tint = T.glow;
      g.width = 660; g.height = 660;
      g.x = 1104; g.y = 292;
      g.alpha = 0.34;
      c.addChild(g);

      // 배너를 가로지르는 잔상선 (위압감)
      const sl = new PIXI.Graphics();
      sl.blendMode = 'add';
      for (let i = 0; i < 4; i++) {
        const y = 152 + i * 76;
        sl.moveTo(700 + i * 26, y + 118).lineTo(1300, y - 26)
          .stroke({ width: i === 1 ? 12 : 5, color: i === 1 ? T.line : T.line2, alpha: i === 1 ? 0.30 : 0.16 });
      }
      c.addChild(sl);

      const por = new PIXI.Sprite(G.Assets.tex.portraitBoss);
      por.anchor.set(0.5);
      por.height = 344;
      por.width = 344 * (441 / 560);
      por.x = 1110; por.y = 286;

      // 같은 실루엣을 살짝 키워 태운 뒤 가산 블렌드 → 어두운 갑옷이 배너에서 떠 보인다
      const aura = new PIXI.Sprite(G.Assets.tex.portraitBoss);
      aura.anchor.set(0.5);
      aura.height = 358; aura.width = 358 * (441 / 560);
      aura.x = 1108; aura.y = 286;
      aura.tint = T.aura;
      aura.blendMode = 'add';
      aura.alpha = 0.34;
      c.addChild(aura);
      c.addChild(por);
      this.bossCutPor = por;
      this.bossCutPorBase = por.scale.x;

      const name = new PIXI.Text({
        text: abyss ? '아르카논 · 심연' : '아르카논',
        style: G.style({ fontSize: abyss ? 38 : 42, fontWeight: '900', fill: T.name, letterSpacing: 4, stroke: { color: T.stroke, width: 8 } }),
      });
      name.anchor.set(1, 0.5);
      name.x = 972; name.y = 232;
      c.addChild(name);

      const mv = new PIXI.Text({
        text: info.move,
        style: G.style({ fontSize: 27, fontWeight: '900', fill: T.move, letterSpacing: 2, stroke: { color: T.stroke, width: 6 } }),
      });
      mv.anchor.set(1, 0.5);
      mv.x = 972; mv.y = 282;
      c.addChild(mv);

      const sub = new PIXI.Text({
        text: T.lord + info.en,
        style: G.style({ fontSize: 14, fontWeight: '800', fill: T.sub, letterSpacing: 3 }),
      });
      sub.anchor.set(1, 0.5);
      sub.x = 972; sub.y = 320;
      c.addChild(sub);

      c.x = 760;
      c.alpha = 0;
      this.screenC.addChild(c);
      this.bossCutin = c;
      this.bossCutT = 0;
    }

    /* 캐릭터 초상 텍스처 (컷인·HUD 공용) — 배포 시 미리 받아 둔다 */
    _portraitTex(C, skin) {
      const key = 'cutin_' + C.key + '_' + (skin || 'basic');
      if (!G.Assets.tex[key]) {
        G.Assets.tex[key] = PIXI.Texture.WHITE;
        G.Assets._img(G.CHARS.portrait(C.key, skin || 'basic')).then((img) => {
          const t = PIXI.Texture.from(img);
          t.source.scaleMode = 'linear';
          G.Assets.tex[key] = t;
        }).catch(() => {});
      }
      return G.Assets.tex[key];
    }

    /* 궁극기 사선 컷인 — 고른 캐릭터의 초상·이름·기술명 (Step 7) */
    _ultCutIn(C, compact = false, timing = null) {
      if (this.cutin) { this.cutin.destroy({ children: true }); this.cutin = null; }
      /* 컷인 길이 — compact(궁극기)는 0.22+0.17초로 짧게 잡혀 도약·강타를 가리지 않는다.
         timing 을 직접 주면 그 값이 우선한다. */
      this._cutTiming = timing || null;
      const c = new PIXI.Container();
      c.zIndex = 15;
      const band = new PIXI.Graphics();
      band.poly([-30, 150, 500, 76, 610, 330, -30, 460]).fill({ color: 0x0e0a1c, alpha: 0.88 });
      band.poly([-30, 180, 500, 106, 590, 310, -30, 430]).fill({ color: C.colors.ult, alpha: 0.22 });
      band.poly([-30, 450, 200, 360, 240, 374, -30, 476]).fill({ color: C.colors.ult2, alpha: 0.35 });
      band.moveTo(-30, 150).lineTo(500, 76).stroke({ width: 3, color: C.colors.ult, alpha: 0.85 });
      band.moveTo(500, 76).lineTo(610, 330).stroke({ width: 1.8, color: C.colors.ult2, alpha: 0.6 });
      c.addChild(band);

      const por = new PIXI.Sprite(this._portraitTex(C, this.deploySkin));
      por.anchor.set(0.5);
      por.width = 300; por.height = 300;
      por.x = 168; por.y = 268;
      if (por.texture && por.texture !== PIXI.Texture.WHITE) c.addChild(por);

      const g = new PIXI.Sprite(G.Assets.tex.glow);
      g.anchor.set(0.5);
      g.blendMode = 'add';
      g.tint = C.colors.ult;
      g.width = 520; g.height = 520;
      g.x = 168; g.y = 278;
      g.alpha = 0.35;
      c.addChild(g);

      const name = new PIXI.Text({
        text: C.name + ' · ' + C.ult.name,
        style: G.style({ fontSize: 38, fontWeight: '900', fill: 0xf8f2ff, letterSpacing: 3, stroke: { color: 0x1a1030, width: 8 } }),
      });
      name.anchor.set(0, 0.5);
      name.x = 322; name.y = 242;
      c.addChild(name);

      const sub = new PIXI.Text({
        text: 'ULTIMATE  ·  ' + C.ult.en,
        style: G.style({ fontSize: 17, fill: C.colors.ult2, fontWeight: '800', letterSpacing: 2 }),
      });
      sub.anchor.set(0, 0.5);
      sub.x = 326; sub.y = 292;
      c.addChild(sub);

      c.x = -640;
      c.alpha = 0;
      this.screenC.addChild(c);
      this.cutin = c;
      this.cutT = 0;
      this.cutHold = compact ? .22 : .85;
      this.cutExit = compact ? .17 : .28;
    }

    _spawnLia(x, y) {
      const L = this.lia;
      if (L.obj) {
        L.obj.destroy({ children: true });
        L.obj = null;
      }
      const a = G.Assets.anim.lia;
      if (!a) return;
      const o = new PIXI.Container();
      const sh = new PIXI.Sprite(G.Assets.tex.shadow);
      sh.anchor.set(0.5);
      sh.width = 160; sh.height = 54;
      sh.alpha = 0.34;
      o.addChild(sh);
      const sdLia = G.Assets.sd?.lia_sd_idle;
      const spr = sdLia ? new PIXI.Sprite(sdLia.texture) : new PIXI.AnimatedSprite(a.frames);
      spr.anchor.set(sdLia ? sdLia.ax : a.ax, sdLia ? sdLia.ay : a.ay);
      const sc = (sdLia ? 250 / sdLia.h : 340 / (a.fh || 465));
      spr.scale.set(sc);
      if (spr.gotoAndStop) { spr.animationSpeed = 0; spr.gotoAndStop(0); }
      o.addChild(spr);

      const glow = new PIXI.Sprite(G.Assets.tex.glow);
      glow.anchor.set(0.5);
      glow.blendMode = 'add';
      glow.tint = 0xb98bff;
      glow.width = 420; glow.height = 420;
      glow.y = -190;
      glow.alpha = 0.38;
      o.addChildAt(glow, 0);

      const rune = new PIXI.Graphics();
      rune.y = -4;
      rune.circle(0, 0, 96).stroke({ width: 3, color: 0xc9a8ff, alpha: 0.9 });
      rune.circle(0, 0, 72).stroke({ width: 1.6, color: 0xe4d6ff, alpha: 0.7 });
      for (let i = 0; i < 10; i++) {
        const ang = (i / 10) * G.TAU;
        rune.moveTo(Math.cos(ang) * 72, Math.sin(ang) * 72 * 0.32);
        rune.lineTo(Math.cos(ang + 0.22) * 96, Math.sin(ang + 0.22) * 96 * 0.32);
      }
      rune.stroke({ width: 1.4, color: 0xc9a8ff, alpha: 0.7 });
      o.addChildAt(rune, 0);

      o.x = x; o.y = y; o.zIndex = y;
      this.actorLayer.addChild(o);

      L.obj = o; L.sprite = spr; L.glow = glow; L.rune = rune;
      L.shadow = sh;
      L.x = x; L.y = y; L.t = 0; L.active = true; L.dur = 1.6;

      this.fx.ring(x, y - 6, 0xb98bff, 180, 0.6, 5, 0.4);
      this.fx.sparkBurst(x, y - 140, 0xd9c8ff, 22, 440);
      this.fx.shockRing(x, y - 6, 0xc9a8ff, 150, 0.55);
      G.Sfx.magic();
    }

    /* 스킬 대상 고르기 — front 를 주면 "히어로가 보는 쪽"만 후보로 본다 (Step 9-1).
       등 뒤 대상에 스킬을 내리찍어 허공만 때리는 일을 없앤다. */
    _densestTarget(front) {
      const h = this.kael;
      const hf = (h && h.facing) || 1;
      const ok = (o) => !front || G.inFront(h.x, o.x, hf, 1e9);
      let best = null, bestScore = -1;
      this.enemies.forEach((e) => {
        if (!e.alive || e.dying || !ok(e)) return;
        const score = this.enemies.filter((o) => o.alive && Math.abs(o.x - e.x) < 180).length + (e.x > 700 ? 0.5 : 0);
        if (score > bestScore) { bestScore = score; best = e; }
      });
      if (!best && this.boss && this.boss.alive && !this.boss.dying && ok(this.boss)) return this.boss;
      return best;
    }

    /* ---------------- 메인 루프 ---------------- */
    update(realDt) {
      this.time += realDt;
      // Step 16 — 오디오 더킹·기저 볼륨 램프를 게임 프레임에 맞춰 굴린다(로비에서도)
      if (G.Sfx && G.Sfx.mixTick) G.Sfx.mixTick(realDt);

      if (this.introFade) {
        this.introT += realDt;
        const p = G.clamp(this.introT / 1.1, 0, 1);
        this.introFade.alpha = 1 - p;
        if (p >= 1) {
          this.introFade.destroy({ children: true });
          this.introFade = null;
        }
      }

      if (this.flashT > 0) {
        this.flashT -= realDt;
        this.flashG.alpha = Math.max(0, this.flashT / (this.flashDuration || 0.06));
        if (this.flashT <= 0) this.flashG.clear();
      }

      this._updateFade(realDt);
      // Step 34 — 카엘 1타 스프라이트의 복귀 크로스페이드·잔상은 실시간으로 지운다
      //            (히트스톱·일시정지·로비에서도 멈추지 않아야 이음새가 자연스럽다)
      if (G.Kael3D && G.Kael3D.update) G.Kael3D.update(realDt);

      // 로비는 전투 연산을 타지 않는다 (장판·웨이브·HUD 모두 쉼)
      if (this.phase === 'lobby') {
        this.lobby.update(realDt);
        return;
      }

      // 4스테이지 최종 클리어 에필로그 — 장면은 은은하게 돌고, 입력은 '다음 줄'에만 쓴다 (Step 18)
      if (this.phase === 'ending') {
        this.scene.update(realDt * 0.6);
        this._updateEnding(realDt);
        return;
      }

      if (this.paused || this.introC) {
        this.scene.update(realDt * 0.2);
        return;
      }

      // 히트스톱 / 슬로우
      let dt = realDt;
      if (this.hitStop > 0) {
        this.hitStop = Math.max(0, this.hitStop - realDt);
        dt = 0;
        // Step 34 — 멈춤이 풀리는 프레임에 미세 셰이크(settle)를 한 번 얹는다
        if (this.hitStop === 0 && this._pendingSettle) {
          const s = this._pendingSettle;
          this._pendingSettle = null;
          this.scene.shake(s.amp, s.dur, { dirX: s.dir });
          this.feelLog.push({ t: +this.time.toFixed(3), kind: 'settle', stop: 0, shake: +s.amp.toFixed(1),
            punch: 0, dir: +s.dir.toFixed(0), dirY: 0, combo: this.combo });
          if (this.feelLog.length > 200) this.feelLog.shift();
        }
      }
      if (this.slowT > 0) { this.slowT -= realDt; dt *= 0.35; }
      if (this.dodgeFxCd > 0) this.dodgeFxCd = Math.max(0, this.dodgeFxCd - realDt);
      if (this.dodgePerfectT > 0) this.dodgePerfectT = Math.max(0, this.dodgePerfectT - realDt);

      this._processTimers(dt);
      this.scene.update(dt, realDt);

      // 입력
      const inp = this.hud.consume();
      const k = this.keys;
      let mx = inp.moveX, my = inp.moveY;
      const kx = (k['ArrowRight'] || k['d'] ? 1 : 0) - (k['ArrowLeft'] || k['a'] ? 1 : 0);
      const ky = (k['s'] ? 1 : 0) - (k['w'] ? 1 : 0);
      if (kx || ky) {
        const len = Math.hypot(kx, ky) || 1;
        mx = kx / len; my = ky / len;
      }
      /* Step 24 — HUD 가 이미 좌우 이동 버튼·키보드·조이스틱을 합쳐 주므로,
         버튼만 누른 순수 가로 이동(holdX)은 여기서 덮어쓰지 않는다 (ky 에만 키보드를 섞는다). */
      const holdX = this.hud && this.hud.hold ? ((this.hud.hold.right ? 1 : 0) - (this.hud.hold.left ? 1 : 0)) : 0;
      if (!holdX && (!kx || ky)) {
        // 키보드 대각선·전후 이동은 종전대로
      } else if (holdX) {
        my = 0;
      }
      const manualMove = Math.abs(mx) > 0.12 || Math.abs(my) > 0.12;
      this.manualMove = manualMove;

      if (inp.pause) this.togglePause();
      if (inp.judge) this.toggleDebugBoxes();      // HUD [판정] 버튼 — H 키와 같은 상태
      if (inp.mute) {
        this.muted = G.Sfx.toggleMute();
        if (!this.muted) G.Sfx.ui(true);   // 소리를 다시 켰을 때 확인음
      }
      if (inp.auto) this.cycleAuto();

      if (this.phase === 'wave' || this.phase === 'boss' || this.phase === 'bossIntro') {
        this.timeLeft = Math.max(0, this.timeLeft - dt);
      }

      if (this.phase === 'wave' && this.timeLeft <= 0) this.enterBossPhase();
      if (this.phase === 'boss' && this.timeLeft <= 0) this._defeat('시간 초과');

      // 히트스톱 동안에도 입력을 수집해 해제 직후 처리한다.
      if (dt === 0) {
        if (inp.attack) this.queuedAttack = true;
        if (inp.skill1) this.queuedSkill1 = true;
        if (inp.skill2) this.queuedSkill2 = true;
        if (inp.dodge) this.queuedDodge = true;
        if (inp.potion) this.queuedPotion = true;
        if (inp.jump) this.queuedJump = true;
        if (inp.coop) this.queuedCoop = true;
        this.hud.update(realDt, this);
        this.support.update(0, realDt);   // 히트스톱 중에도 컷인 배너는 부드럽게
        this._updateCamera(realDt);       // 히트스톱 중에도 카메라는 매끈하게 따라간다
        return;
      }
      if (this.queuedJump) { inp.jump = true; this.queuedJump = false; }
      if (this.queuedCoop) { inp.coop = true; this.queuedCoop = false; }

      if (this.queuedAttack) { inp.attack = true; this.queuedAttack = false; }
      if (this.queuedSkill1) { inp.skill1 = true; this.queuedSkill1 = false; }
      if (this.queuedSkill2) { inp.skill2 = true; this.queuedSkill2 = false; }
      if (this.queuedDodge) { inp.dodge = true; this.queuedDodge = false; }
      if (this.queuedPotion) { inp.potion = true; this.queuedPotion = false; }
      if (inp.potion) this.usePotion();
      this._tickGuard(dt);
      // An existing air-dash strike keeps priority. Holding guard and pressing jump+attack is the finisher input.
      let parkAttack=false, linkedAttack=false;
      const guardingKael = !!(this.phase==='boss' && this.kael.char?.key==='kael' && this.kael._guard);
      if (guardingKael && inp.jump) this.kael._guardJumpUntil=this.time+.32;
      if (!guardingKael) this.kael._guardJumpUntil=0;
      const bufferedGuardJump=guardingKael && (this.kael._guardJumpUntil||0)>this.time;
      if (inp.attack) {
        parkAttack=this._parkAttack();
        linkedAttack=!parkAttack&&this._tryKaelCombination(mx,my,inp.jump||bufferedGuardJump);
        if(linkedAttack && bufferedGuardJump) this.kael._guardJumpUntil=0;
      }
      if (inp.jump && !guardingKael && !linkedAttack && !parkAttack && !this.duelLab?.active && !this._kaelUltLocked() && !this._parkJump(mx)) this.kael.jump();
      this._kaelFinisherPoll();
      if(this.duelLab)this._duelAdvance(dt,mx,my);
      // 조작
      if (inp.attack && !linkedAttack && !parkAttack) this._tryAttack();
      if (this.attackBuffer > 0) {
        this.attackBuffer = Math.max(0, this.attackBuffer - dt);
        if (this.attackBuffer > 0) this._tryAttack(true);
      }
      if (this.kael.char?.key!=='kael' && inp.skill1 && !this.duelLab?.active) this.useSkill1();
      if (this.kael.char?.key!=='kael' && inp.skill2 && !this.duelLab?.active) this.useSkill2();
      if (inp.coop) this.useCoop();
      if (inp.dodge && !this._parkDash(mx,my)) this._tryDodge(mx, my);

      const kaelUlt=this._kaelUltLocked();
      // 위협 회피 (Step 15) — 보스 예고 중이면 이동·점프·회피를 여기서 먼저 고른다
      if (this.autoMode !== 'manual' && !kaelUlt && !manualMove && !this.duelLab?.active && !this.kael._guard) this._autoAvoid(dt);
      else this.avoiding = false;
      if (!inp.attack && !inp.dodge && !inp.jump && this.autoMode !== 'manual' && !kaelUlt && !manualMove && !this.avoiding && !this.duelLab?.active && !this.kael._guard) this._autoAI(dt);
      if (manualMove && !kaelUlt && !this.kael._parkFx && !this.kael._guard && !this.duelLab?.active && this.kael.state !== 'dead') {
        const sp = 260;
        this.kael.moveSpeed = Math.abs(mx) * sp;
        this.kael.move(mx * sp, my * sp, dt);
      } else if (this.autoMode === 'manual' && !kaelUlt && !this._kaelUltToken && (this.kael.vx || this.kael.vy || this.kael.state === 'move')) {
        this.kael.move(0, 0, dt);
      } else if (this.autoMode !== 'manual' && !this.avoiding && !kaelUlt && !this.kael._parkFx && !this.duelLab?.active && !this.kael._guard) {
        this._autoMove(dt);
      }

      // 공격 쿨다운
      this.atkCD -= dt;
      if (this.atkCD <= 0.42) this.atkCD = Math.max(this.atkCD, 0);

      // 스킬 쿨다운 (수동 모드에서도 흐른다)
      this.buffTime = Math.max(0, this.buffTime - dt);
      this.potionPulse = Math.max(0, this.potionPulse - realDt);
      this.cooldowns.skill1 = Math.max(0, this.cooldowns.skill1 - dt);
      this.cooldowns.skill2 = Math.max(0, this.cooldowns.skill2 - dt);

      // 콤보 유지 시간이 지나면 1타로 리셋
      if (this.comboWindow > 0) {
        this.comboWindow -= dt;
        if (this.comboWindow <= 0) this.comboStep = 0;
      }

      this._parkTick(dt);
      this.kael.update(dt, this.time);
      this.lia.update(dt);

      // 협동 게이지 · 결계 지속 (Step 4-3)
      this.coopCd = Math.max(0, this.coopCd - dt);
      if (this.phase === 'wave' || this.phase === 'boss' || this.phase === 'bossIntro') {
        const wasActive = this.coopActive > 0;
        if (wasActive) {
          this.coopActive = Math.max(0, this.coopActive - dt);
          if (this.coopActive <= 0) this._endCoop();
        }
        if (this.kael && this.kael.state !== 'dead') this._coopGain(G.COOP.fill * dt);
      } else if (this.coopActive > 0) {
        this.coopActive = 0;
        this._endCoop();
      }
      this._updateCoop(dt);

      // 컷인 연출
      if (this.cutin) {
        const CT = this._cutTiming || { hold: this.cutHold ?? .85, out: this.cutExit ?? .28 };
        this.cutT += realDt;
        const tin = G.clamp(this.cutT / 0.18, 0, 1);
        const hold = CT.hold, exit = CT.out;
        const tout = G.clamp((this.cutT - hold) / exit, 0, 1);
        this.cutin.x = -640 * (1 - G.easeOutCubic(tin)) - 320 * G.easeInCubic(tout);
        this.cutin.alpha = (this.cutT < hold ? G.clamp(this.cutT / 0.12, 0, 1) : 1 - tout);
        if (this.cutT > hold + exit) {
          this.cutin.destroy({ children: true });
          this.cutin = null;
        }
      }

      // 협동 사선 컷인 (궁극기 컷인과 별개로 움직인다)
      if (this.coopCutin) {
        this.coopCutT += realDt;
        const tin = G.clamp(this.coopCutT / 0.17, 0, 1);
        const tout = G.clamp((this.coopCutT - 0.82) / 0.28, 0, 1);
        this.coopCutin.x = -660 * (1 - G.easeOutCubic(tin)) - 340 * G.easeInCubic(tout);
        this.coopCutin.alpha = (this.coopCutT < 0.82 ? G.clamp(this.coopCutT / 0.11, 0, 1) : 1 - tout);
        if (this.coopCutT > 1.12) {
          this.coopCutin.destroy({ children: true });
          this.coopCutin = null;
        }
      }

      // 보스 스킬 컷인 연출 (오른쪽에서 들어왔다가 오른쪽으로 나간다)
      if (this.bossCutCD > 0) this.bossCutCD = Math.max(0, this.bossCutCD - realDt);
      if (this.bossCutin) {
        this.bossCutT += realDt;
        const dur = this.bossCutDur || 1.22;
        const tin = G.clamp(this.bossCutT / 0.2, 0, 1);
        const tout = G.clamp((this.bossCutT - (dur - 0.3)) / 0.3, 0, 1);
        this.bossCutin.x = 760 * (1 - G.easeOutCubic(tin)) + 540 * G.easeInCubic(tout);
        this.bossCutin.alpha = (this.bossCutT < dur - 0.3 ? G.clamp(this.bossCutT / 0.1, 0, 1) : 1 - tout);
        if (this.bossCutPor) {
          const p = G.clamp(this.bossCutT / 0.28, 0, 1);
          this.bossCutPor.scale.set(this.bossCutPorBase * (0.9 + 0.1 * G.easeOutBack(p)));
        }
        if (this.bossCutT > dur) {
          this.bossCutin.destroy({ children: true });
          this.bossCutin = null;
          this.bossCutPor = null;
        }
      }
      this._updateDialogue(realDt);

      // 콤보 타이머
      if (this.comboT > 0) {
        this.comboT -= dt;
        if (this.comboT <= 0) this.combo = 0;
      }

      // 웨이브 진행
      if (this.phase === 'wave') {
        const alive = this.enemies.filter((e) => e.alive && !e.dying).length;
        if (this.phaseT > 1.4 && alive === 0) {
          this.nextWaveDelay -= dt;
          if (this.nextWaveDelay <= 0) {
            if (this.waveIndex + 1 >= this.waves.length) {
              this.enterBossPhase();
            } else {
              this.spawnWave();
              this.kael.hp = Math.min(this.kael.hpMax, this.kael.hp + 55);
              this.nextWaveDelay = 1.2;
              // 구역 배너가 떴으면 덮어쓰지 않는다
              if (this.phaseBanner <= 0) {
                this.phaseBanner = 1.4;
                this.phaseMsg = this._waveLabel();
              }
            }
          }
        }
      }
      if (this.phase === 'boss' && !this.bossSpawned) this._lateBossSpawn();

      // 적들 (세나의 기록의 인장이 걸려 있으면 이동·공격이 35% 느려진다)
      const edt = this.support && this.support.slowT > 0 ? dt * 0.65 : dt;
      this.enemies.forEach((e) => e.update(edt, this.time, this.kael));
      this.enemies = this.enemies.filter((e) => !e.dead);

      // 보스
      if (this.boss && this.boss.alive) {
        this.boss.update(edt, this.time, this.kael);
        this._bossWindow(dt);
      }

      // 몸통 겹침 방지 — 적·보스와 같은 레인에서 0px로 겹쳐 서지 않게 (Step 10-2)
      this._pushbox(dt);

      // 마법 탄
      this._updateProjectiles(dt);

      // 카엘 스킬 참격 연출
      if (this.kaelSkillActive > 0) {
        this.kaelSkillActive -= dt;
        this.kaelSkillTick = (this.kaelSkillTick || 0) - dt;
        if (this.kaelSkillTick <= 0) {
          this.kaelSkillTick = 0.11;
          const h = this.kael;
          const hf = h.facing || 1;
          const HC = (h.char && h.char.colors) || { slash: 0x2f7bff, slash2: 0x7fc8ff, edge: 0xffd166 };
          this.fx.slash(h.x + 150 * hf, h.centerY - 20, {
            radius: 160, spread: 1.1, angle: G.rand(-0.15, -0.75), width: 17,
            color: HC.slash, color2: HC.slash2, edge: HC.edge, dur: 0.24,
          });
          this.fx.slash(h.x + 175 * hf, h.centerY, {
            radius: 176, spread: 1.0, angle: G.rand(0.45, 0.05), width: 7,
            color: 0xffffff, color2: 0xffffff, dur: 0.17,
          });
          this.fx.speedLines(h.x + 120 * hf, h.centerY, hf, 4, 1.1);
          let tickHit = false;
          this.enemies.forEach((e) => {
            if (e.alive && !e.dying && G.inFront(h.x, e.x, h.facing || 1, 340)
              && G.inLane(e.y, h.y, G.LANE.hero + 22)) {
              const dmg = Math.round(h.atk * 1.35 * G.rand(1.05, 0.95));
              this.stats.damage += dmg;
              e.takeDamage(dmg, { crit: G.chance(0.3), knock: G.FEEL.skillTick.knock, dir: 1 });
              tickHit = true;
            }
          });
          if (this.boss && this.boss.alive && !this.boss.dying && G.inFront(h.x, this.boss.x, hf, 470)
            && G.inLane(this.boss.y, h.y, G.LANE.boss + 22)) {
            const dmg = Math.round(h.atk * 1.2);
            this.stats.damage += dmg;
            this.boss.takeDamage(dmg, { kb: 30, dir: 1 });
            tickHit = true;
          }
          if (this.kaelRemaster&&h.char?.key==='kael') {
            if(tickHit) this._remasterContact('keeper_cleave',this.boss?.x??h.x+hf*140,.57,.12);
          } else G.Sfx.slash(1.3);
          // 다단히트(0.11초 간격): 히트스톱은 0.2초에 한 번만 걸어 3초 스킬이 끊겨 보이지 않게 한다
          if (tickHit && this.time - this._skillFeelT >= G.FEEL.skillTick.minGap) {
            this._skillFeelT = this.time;
            this._feel('skill-tick', { stop: G.FEEL.skillTick.stop, shake: G.FEEL.skillTick.shake, shakeDur: G.FEEL.skillTick.shakeDur, punch: G.FEEL.skillTick.punch, dir: this.kael ? this.kael.facing : 0 });
          }
        }
      }

      this.fx.update(dt);
      this.support.update(dt, realDt);
      this._updateCamera(realDt);      // 세로 추적 카메라 — 가로에서는 아무 일도 하지 않는다
      this.hud.update(realDt, this);
      this.phaseT += realDt;
      this._updateDebugBoxes(realDt);
      this._updateJudgeFx(realDt);
    }

    /* ---------------- 2.5D 판정 표시 (H 키 · HUD [판정] 버튼) ---------------- */
    /* 발밑 기준점·전방 타점 박스·피격 박스를 실시간으로 그린다. 기본은 OFF.
       Step 10-2: 모바일에서도 누를 수 있게 HUD 에 [판정] 토글 버튼을 두었고,
       버튼과 H 키는 같은 상태(this.debugBoxes)를 공유한다.
       sec 를 주면 그 초 뒤 저절로 꺼진다(기본은 누를 때까지 유지). */
    toggleDebugBoxes(on, sec) {
      this.debugBoxes = on == null ? !this.debugBoxes : !!on;
      this.debugT = this.debugBoxes ? (sec == null ? 1e9 : sec) : 0;
      if (!this.debugBoxes && this.debugG) { this.debugG.clear(); this.judgeShapes = []; }
      if (this.debugText) this.debugText.visible = this.debugBoxes;
      if (this.debugBoxes) {
        this.showPrompt('판정 표시 ON', 0x9fe8ff, 0.9);
        G.Sfx.ui(true);
      }
      return this.debugBoxes;
    }

    _updateDebugBoxes(dt) {
      if (!this.debugBoxes) return;
      this.debugT -= dt;
      if (this.debugT <= 0) { this.toggleDebugBoxes(false); return; }
      this._drawDebug();
    }

    /* 판정선 두께 보정 배율 (Step 10-3)
       세로에서는 scene.root 배율(=떠 배율 × 카메라 확대)이 1보다 작아 선이 화면에서 얇아진다.
       배율의 역수를 곱해 가로와 같은 굵기로 보이게 하고, 1.5~2.0배 사이로 묶는다.
       가로(1280×720)는 배율 1.0 그대로다. */
    _judgeScale() {
      if (!G.isPortrait()) return 1;
      const s = (G.VIEW.cam && G.VIEW.cam.scale) || 1;
      const k = s > 0 ? 1 / s : 1;
      return G.clamp(k, G.JUDGE.portMin, G.JUDGE.portMax);
    }

    _drawDebug() {
      const g = this.debugG, h = this.kael;
      if (!g || !h) return;
      g.clear();
      const shapes = this.judgeShapes = [];
      const f = h.facing || 1;
      const k = this._judgeScale();                    // 세로 보정 배율 (가로 1.0)
      const reach = (h.atkCfg && h.atkCfg.reach ? h.atkCfg.reach : 252) + 40;
      // 내 전방 타점 박스(초록) — 정면 + 무기 리치, 이 안의 적만 맞는다
      const x0 = f > 0 ? h.x - 6 : h.x - reach;
      g.rect(x0, h.y - G.LANE.hero, reach + 6, G.LANE.hero * 2).fill({ color: 0x54ffa8, alpha: 0.16 });
      g.rect(x0, h.y - G.LANE.hero, reach + 6, G.LANE.hero * 2).stroke({ color: 0x8dffc0, width: 2.6 * k, alpha: 0.9 });
      shapes.push({ kind: 'attack', color: '#54ffa8', x: Math.round(x0), y: Math.round(h.y - G.LANE.hero), w: reach + 6, h: G.LANE.hero * 2, wpx: +(2.6 * k).toFixed(2) });
      // 내 피격 레인(노랑) — 적 공격이 나에게 닿는 깊이
      g.rect(h.x - 22, h.y - G.LANE.enemy, 44, G.LANE.enemy * 2).fill({ color: 0xffe066, alpha: 0.16 });
      g.rect(h.x - 22, h.y - G.LANE.enemy, 44, G.LANE.enemy * 2).stroke({ color: 0xffe97a, width: 2.2 * k, alpha: 0.8 });
      shapes.push({ kind: 'hurt', color: '#ffe066', x: Math.round(h.x - 22), y: Math.round(h.y - G.LANE.enemy), w: 44, h: G.LANE.enemy * 2, wpx: +(2.2 * k).toFixed(2) });
      g.moveTo(h.x, h.y).lineTo(h.x + 46 * f, h.y).stroke({ color: 0x54ffa8, width: 2 * k, alpha: 0.9 });
      this._dbgFoot(h.x, h.y, 0x9fe8ff, shapes, 'hero', k);
      // 적·보스 피격 박스(빨강) + 예고 중인 공격 범위(보라)
      this.enemies.forEach((e) => { if (e.alive && !e.dying) this._dbgActor(e, 0xff5a7a, G.LANE.hero, shapes, k); });
      if (this.boss && this.boss.alive && !this.boss.dying) this._dbgActor(this.boss, 0xff3b6b, G.LANE.boss, shapes, k);
      // 공격 잔상·피격 표식
      this._drawJudgeTrails(g, shapes, k);
      const txt = 'X ' + Math.round(h.x) + ' · Y ' + Math.round(h.y)
        + ' · 레인 ±' + G.LANE.hero + ' · ' + (f > 0 ? '오른쪽' : '왼쪽') + ' 보기 · 판정 ON';
      if (!this.debugText) {
        this.debugText = new PIXI.Text({ text: txt, style: G.style({ fontSize: 15, fontWeight: '800', fill: 0xd8ffe8, stroke: { color: 0x06210f, width: 4 } }) });
        this.scene.fxLayer.addChild(this.debugText);
      }
      this.debugText.scale.set(k);                      // 세로에서는 좌표 텍스트도 같이 키운다
      this.debugText.text = txt;
      this.debugText.visible = true;
      /* 세로는 글자를 키운 만큼 화면(카메라 창) 오른쪽으로 넘칠 수 있어, 창 안으로 당겨 놓는다 */
      const cam = G.VIEW.cam;
      let tx = h.x - 110;
      if (G.isPortrait() && cam && cam.active) {
        const tw = (this.debugText.width || 0) * k;
        tx = G.clamp(tx, cam.x + 8, Math.max(cam.x + 8, cam.x + cam.visW - tw - 8));
      }
      this.debugText.x = tx;
      this.debugText.y = h.y + 10;
    }

    /* 발밑 기준점 — 이 점이 같은 레인(|dy| ≤ 48)에 있으면 서로 맞을 수 있다 */
    _dbgFoot(x, y, color, shapes, tag, k) {
      const g = this.debugG;
      const s = k == null ? 1 : k;
      g.ellipse(x, y, 26, 9).stroke({ color, width: 1.3 * s, alpha: 0.75 });
      g.moveTo(x - 6, y).lineTo(x + 6, y).stroke({ color, width: 1.6 * s, alpha: 0.8 });
      g.moveTo(x, y - 4).lineTo(x, y + 4).stroke({ color, width: 1.6 * s, alpha: 0.8 });
      if (shapes) shapes.push({ kind: 'foot', tag, x: Math.round(x), y: Math.round(y), w: 52, h: 18, wpx: +(1.3 * s).toFixed(2) });
    }

    _dbgActor(e, color, lane, shapes, k) {
      const g = this.debugG;
      const L = lane || G.LANE.hero;
      const s = k == null ? 1 : k;
      g.rect(e.x - 20, e.y - L, 40, L * 2).fill({ color, alpha: 0.12 });
      g.rect(e.x - 20, e.y - L, 40, L * 2).stroke({ color, width: 2.0 * s, alpha: 0.7 });
      g.moveTo(e.x, e.y).lineTo(e.x + 30 * (e.facing || -1), e.y).stroke({ color, width: 1.6 * s, alpha: 0.7 });
      if (shapes) shapes.push({ kind: 'enemy', x: Math.round(e.x - 20), y: Math.round(e.y - L), w: 40, h: L * 2, wpx: +(2.0 * s).toFixed(2) });
      if (e.state === 'windup') {
        // 예고 중인 적 공격 범위 — 이 박스 안에 있으면 맞는다
        const d = e.atkDir || e.facing || -1;
        const ax0 = d > 0 ? e.x - 6 : e.x - 210;
        const ay = e.atkY == null ? e.y : e.atkY;
        g.rect(ax0, ay - G.LANE.enemy, 216, G.LANE.enemy * 2).fill({ color: 0xb45bff, alpha: 0.12 });
        g.rect(ax0, ay - G.LANE.enemy, 216, G.LANE.enemy * 2).stroke({ color: 0xc9a8ff, width: 1.6 * s, alpha: 0.8 });
        if (shapes) shapes.push({ kind: 'enemyAtk', x: Math.round(ax0), y: Math.round(ay - G.LANE.enemy), w: 216, h: G.LANE.enemy * 2, wpx: +(1.6 * s).toFixed(2) });
      }
    }

    /* 공격 활성 프레임의 짧은 타점 잔상 — 판정 표시 ON 이면 밝게, OFF 면 아주 옅게 */
    _updateJudgeFx(dt) {
      const g = this.trailG;
      if (!g) return;
      for (let i = this.hitTrails.length - 1; i >= 0; i--) {
        const tr = this.hitTrails[i];
        tr.t -= dt;
        if (tr.t <= 0) this.hitTrails.splice(i, 1);
      }
      for (let i = this.hitMarks.length - 1; i >= 0; i--) {
        const m = this.hitMarks[i];
        m.t -= dt;
        if (m.t <= 0) this.hitMarks.splice(i, 1);
      }
      g.clear();
      const on = this.debugBoxes;
      const k = this._judgeScale();                     // 세로 보정 배율 (가로 1.0)
      this.hitTrails.forEach((tr) => {
        const p = G.clamp(tr.t / tr.dur, 0, 1);
        const a = (on ? 0.30 : 0.10) * p;
        const x0 = tr.f > 0 ? tr.x - 6 : tr.x - tr.reach;
        g.rect(x0, tr.y - tr.lane, tr.reach + 6, tr.lane * 2).fill({ color: tr.color, alpha: a });
        g.rect(x0, tr.y - tr.lane, tr.reach + 6, tr.lane * 2).stroke({ color: tr.color, width: 1.2 * k, alpha: Math.min(1, a * 2.4) });
      });
      this.hitMarks.forEach((m) => {
        const p = G.clamp(m.t / m.dur, 0, 1);
        g.circle(m.x, m.y, 18 + 26 * (1 - p)).stroke({ color: 0xffffff, width: 2.2 * k, alpha: 0.55 * p });
        g.circle(m.x, m.y, 10 + 12 * (1 - p)).fill({ color: m.color || 0xffe9a8, alpha: 0.28 * p });
      });
    }

    _drawJudgeTrails(g, shapes, k) {
      const on = this.debugBoxes;
      const s = k == null ? 1 : k;
      this.hitTrails.forEach((tr) => {
        const p = G.clamp(tr.t / tr.dur, 0, 1);
        const x0 = tr.f > 0 ? tr.x - 6 : tr.x - tr.reach;
        g.rect(x0, tr.y - tr.lane, tr.reach + 6, tr.lane * 2).fill({ color: 0xffffff, alpha: (on ? 0.26 : 0.10) * p });
        shapes.push({ kind: 'trail', x: Math.round(x0), y: Math.round(tr.y - tr.lane), w: tr.reach + 6, h: tr.lane * 2, a: +((on ? 0.26 : 0.10) * p).toFixed(2), wpx: +(1.2 * s).toFixed(2) });
      });
      this.hitMarks.forEach((m) => {
        const p = G.clamp(m.t / m.dur, 0, 1);
        g.circle(m.x, m.y, 22 + 30 * (1 - p)).stroke({ color: 0xffe9a8, width: 2.4 * s, alpha: 0.7 * p });
        shapes.push({ kind: 'hit', x: Math.round(m.x - 20), y: Math.round(m.y - 20), w: 40, h: 40, a: +(0.7 * p).toFixed(2), wpx: +(2.4 * s).toFixed(2) });
      });
    }

    /* 공격 시작 순간 — 타격 범위 잔상과 피격 표식을 남긴다 (Step 10-2) */
    _markStrike(hero, cfg, f, reach, color) {
      this.hitTrails.push({
        x: hero.x, y: hero.y, f, reach, lane: G.LANE.hero,
        color: color == null ? 0x9fd6ff : color, t: 0.20, dur: 0.20,
      });
      if (this.hitTrails.length > 6) this.hitTrails.shift();
    }

    _markHit(x, y, color) {
      this.hitMarks.push({ x, y, color, t: 0.22, dur: 0.22 });
      if (this.hitMarks.length > 8) this.hitMarks.shift();
    }

    _lateBossSpawn() {}

    /* 공격 직전에 몸을 돌린다 (Step 8) — 뒤돌아 허공에 휘두르는 일을 없앤다.
       수동: 눌린 이동 방향(또는 조이스틱)을 먼저 본다.
       오토: 가장 가까운 적 쪽으로 먼저 돌아 정면을 보고 때린다. */
    _faceForAttack(explicitTarget) {
      const h = this.kael;
      if (!h || h.state === 'dead') return;
      let dir = 0;
      if (this.autoMode !== 'manual') {
        const t = explicitTarget || this._nearestEnemy();
        if (t) dir = Math.sign(t.x - h.x);
      } else {
        const k = this.keys || {};
        const left = (k['ArrowLeft'] || k['a']) ? 1 : 0;
        const right = (k['ArrowRight'] || k['d']) ? 1 : 0;
        if (left && !right) dir = -1;
        else if (right && !left) dir = 1;
        else {
          const j = this.hud && this.hud.joy;
          if (j && Math.abs(j.vx) > 0.25) dir = Math.sign(j.vx);
          /* Step 24 — 좌우 이동 아치 버튼을 잡고 있으면 그쪽을 본다 */
          const hd = this.hud && this.hud.hold ? ((this.hud.hold.right ? 1 : 0) - (this.hud.hold.left ? 1 : 0)) : 0;
          if (!dir && hd) dir = hd;
        }
      }
      if (dir) h.facing = dir >= 0 ? 1 : -1;
    }

    _armKaelAction(kind) {
      const id=G.KaelActions?.triggers[kind];
      const h=this.kael, a=G.KaelActions?.actions[id];
      if (!a?.trigger || this.kaelQuickTempo === false || (h.char?.key !== 'kael' || !h.rig)) return;
      h._profileWindow={id,till:this.time + a.trigger.window/G.KaelActions.fps};
    }
    _tryAttack(fromBuffer = false, autoTarget = null) {
      if (this.kael.state === 'dead' || this.kael._guard || this.duelLab?.active) return;
      if (this.kael.char?.key==='kael' && (this.kaelSkillActive>0 || this._kaelUltLocked())) return;
      const CI = G.COMBO_INPUT;
      if (this.kael.state === 'attack') {
        const a = this.kael.atkCfg;
        /* Step 15 — 콤보 캔슬: 입력이 대기 중이고 타격 뒤 cancel 초가 지났으면
           모션이 끝나기를 기다리지 않고 다음 타를 바로 받는다(대기 입력이 없으면 모션은 끝까지 간다). */
        if (this.attackBuffer > 0 && this.kael.hitDone && this.kael.stateT >= this._cancelAt(a)) {
          this.kael.state = 'idle';
          this.kael.weaponGlow.alpha = 0;
          this._tryAttack();
          return;
        }
        // 공격 중 입력은 버퍼링해서 콤보로 이어진다 (게이트를 0.45 로 앞당겨 조금 일찍 눌러도 먹는다)
        if (!fromBuffer) {
          if (this.kael._quickChain && this.kael.atkIdx < 2) {
            this.attackBuffer = Math.max(CI.buffer, this._cancelAt(a) - this.kael.stateT + .045);
          } else if (this.kael.stateT > a.dur * CI.gate) this.attackBuffer = CI.buffer;
        }
        return;
      }
      if (this.kael.state === 'dodge' || this.kael.state === 'cast') return;
      this._faceForAttack(autoTarget);
      const h=this.kael, w=h._profileWindow;
      const id=w && this.time<=w.till && h.z<=12 ? w.id : null;
      if (this.kael.attack(id ? 0 : this.comboStep, id)) {
        if (id) {
          h._profileWindow=null;
          this.showPrompt(G.KaelActions.actions[id].label, id==='gate_riposte' ? 0xffdf96 : 0xa8eaff, .8);
        } else if (h._spinFinish) {
          this.showPrompt('회전 내려찍기',0xffd79a,.52);
        }
        // 2·3타는 앞으로 미세 전진 (콤보 손맛) — 바라보는 방향으로만 (Step 10-2)
        const adv = this.kael.atkCfg.advance;
        const fwd = this.kael.facing || 1;
        // 조작(조이스틱·방향키)으로 걷는 중에는 전진을 넣지 않는다 — 스틱과 서로 당기지 않게.
        // 서 있을 때만 바라보는 방향으로 미세 전진한다.
        const steer = !!this.manualMove || Math.abs((this.hud && this.hud.joy && this.hud.joy.vx) || 0) > 0.12;
        if (!steer && !this.kael._groundRush) this.kael.x = G.clamp(this.kael.x + adv * fwd, 120, 1120);
        this.kael.obj.x = this.kael.x;
        this.comboStep = this.kael.comboStep;
        this.comboWindow = h.char?.key==='kael'&&!id ? Math.max(.62,h.atkCfg.dur+.56) : .62;
        this.atkCD = this.kael.atkCfg.dur * 0.55;
        this.attackBuffer = 0;
      }
    }

    /* 다음 콤보 타를 받아 주는 시각 — 타격 뒤 cancel 초, 그래도 모션의 cancelCap 전에는 끊지 않는다 */
    _cancelAt(a) {
      const CI = G.COMBO_INPUT;
      /* Step 32 — 프레임 데이터의 cancelFrom(초)이 있으면 그 프레임부터 다음 타를 받는다.
         없으면 예전처럼 hit + cancel. */
      const base = a && a.cancelFrom != null ? a.cancelFrom : ((a && a.hit) || 0) + CI.cancel;
      return Math.min(base, ((a && a.dur) || 0) * CI.cancelCap);
    }

    _tryDodge(mx = 0, my = 0) {
      const h=this.kael;
      if(this._kaelUltLocked())return;
      if (h.state === 'dead' || (h.state === 'attack' && h._spinFinish && h.z > 0)) return;
      if(this.duelLab?.active)return;
      const wasDodge = this.kael.state === 'dodge';
      if (this.kael.dodgeCD > 0 || this.kael.state === 'attack') {
        if (this.kael.state !== 'attack') return;
        this.kael.state = 'dodge';
        this.kael.stateT = 0;
        this.kael.dodgeDir = this.kael.facing;
        this.kael.dodgeY = this.kael.y;
        this.kael.dodgeYDir = Math.sign(this.kael.vy || 0);
        this.kael.dodgeFrom = this.kael.x;
        this.kael.dodgeDist = 150;
        this.kael.dashing = true;
        this.kael._ghostIdx = 0;
        this.kael.invuln = 0.36;
        this.kael.obj.alpha = 1;
      } else {
        this.kael.dodge();
      }
      if (wasDodge || h.state !== 'dodge') return;
      if (h.rig && h.char && h.char.key === 'kael') {
        const len = Math.hypot(mx,my);
        h._dodgeVector = len > .16
          ? {x: 172*mx/len, y: 110*my/len}
          : {x: -h.dodgeDir*h.dodgeDist, y: 0};
        h.vx = h.vy = 0;
      }
      // 회피가 실제로 시작된 뒤에만 퍼펙트 반격을 인정한다.
      if (this.perfectWindow && this.boss && this.boss.state === 'windup' && this.boss.kind === 'perfect') {
        this.perfectWindow = false;
        this.perfectCounter = true;
        this.dodgePerfectT = 0.9;      // Step 27 — 이 회피의 성공 표식은 '완벽 회피'로 남긴다
        this.slowT = Math.max(this.slowT || 0, 0.35);
        this.flashImpact(0.28, 0xffe7aa);
        this.fx.perfectSeal();
        G.Sfx.counter();
      }
      // A dodge departure has air/cloth, not a fake contact strike.
      if(h.char?.key==='kael'){
       if(this._remasterCue('dodge','_wind',h.x,.75)){
          this.after(.085,()=>{if(h.state==='dodge')this._remasterContact('dodge',h.x,.74,.105);});
       }else G.Sfx.combatCue?.('dodge',{pan:(h.x/1280-.5)*.55});
      }
      // 회피 이펙트 + 잔상
      this.fx.sparkBurst(this.kael.x - 20, this.kael.centerY, 0x9fd6ff, 10, 240, Math.PI);
      this.fx.ring(this.kael.x, this.kael.y - 6, 0x9fd6ff, 90, 0.35, 3, 0.4);
      this.fx.speedLines(this.kael.x + 30, this.kael.centerY, 1, 5, 1.0);
      if (this.kael.rig) this.kael.ghost(0x7cc4ff, 0.38, 0.30);
      else this.fx.spriteAfterimage(this.kael, 0.55);
    }

    _bossWindow() {
      const b = this.boss;
      if (!b || b.dying) { this.perfectWindow = false; return; }
      if (b.state === 'windup' && b.kind === 'perfect') {
        const p = b.stateT / b.cfg.tele;
        this.perfectWindow = p > 0.5 && p < 1.0;
        if (p > 0.62 && !this._perfectHintShown) {
          this._perfectHintShown = true;
          this.showPrompt('회피 타이밍!', 0xffffff, 0.7);
        }
        if (this.autoMode === 'full' && p > 0.78) this._tryDodge();
      } else {
        this.perfectWindow = false;
        this._perfectHintShown = false;
      }

      // 자동 회피 — Step 15: 일반 패턴(slam·line·multi·combo)은 "몇 초 뒤 어디가 터지는가"로
      // 계산해 _autoAvoid 가 이동·점프·회피까지 직접 고른다(보스 예고 중에만 움직인다).
      // 여기서는 퍼펙트(암흑의 심판)의 반격 창만 관리한다.
    }

    /* ------------------------------------------------------------------
     * 오토 위협 회피 (Step 15)
     *   보스 예고는 패턴마다 폭발하는 자리·시각이 다르다.
     *     · multi  : 장판 3개가 0.45초 간격으로 따로 터진다 → 가장 먼저 터지는 것부터
     *     · line   : 길쭉한 직선 — 원(반경)이 아니라 폭 62px 띠로 판정된다
     *     · combo  : 본타 뒤 0.19·0.38초에 이어 치는 두 타 → 세 번 다 피해야 안전
     *   지금 내 위치를 덮는 폭발까지 남은 시간(t)을 구해
     *     ① 코앞(≤0.30초)이면 회피(무적 0.40초) ② 점프 공중 구간에 들어오면 점프
     *     ③ 시간이 있으면 깊이(W/S)·가로로 장판 밖까지 걸어 나간다.
     *   맞을 자리가 없으면 보스 예고가 끝날 때까지 제자리를 지킨다 — 걸어 들어갔다가
     *   다시 맞는 일을 만들지 않는다(거리 유지).
     * ------------------------------------------------------------------ */
    _aiZones(b) {
      const tele = b.cfg.tele;
      const left = Math.max(0, tele - b.stateT);
      const out = [];
      const kind = b.kind;
      if (kind === 'multi') {
        (b.teleTargets || []).forEach((q) => {
          const burst = (q.at || 0) + (q.dur || 0);
          if (burst > tele + 0.02) return;            // 예고가 끝난 뒤 터지는 장판은 실제로 안 터진다
          out.push({ x: q.x, y: q.y, r: q.r, t: Math.max(0, burst - b.stateT), shape: 'ellipse' });
        });
        return out;
      }
      if (kind === 'rift') {
        // Step 18 — 심연 균열: 내 발밑을 가로지르는 장판 세 곳이 0.4초 간격으로 터진다
        (b.teleTargets || []).forEach((q) => {
          const burst = (q.at || 0) + (q.dur || 0);
          if (burst > tele + 0.02) return;
          out.push({ x: q.x, y: q.y, r: q.r, t: Math.max(0, burst - b.stateT), shape: 'ellipse' });
        });
        return out;
      }
      if (kind === 'seal') {
        // Step 18 — 연쇄 봉인 파동: 보스를 중심으로 퍼지는 고리. 고리 위(band)에 서 있으면 맞는다
        (b.teleTargets || []).forEach((q) => {
          out.push({ x: q.x, y: q.y, r: q.r, band: q.band, t: Math.max(0, (q.at || 0) + (q.dur || 0) - b.stateT), shape: 'ring' });
        });
        return out;
      }
      if (kind === 'lane') {
        // Step 18 — 봉인 사선: 내가 선 깊이 줄 전체가 잠긴다
        const q = (b.teleTargets || [])[0];
        if (q) out.push({ x: q.x, y: q.y, half: q.half, t: Math.max(0, b.cfg.tele - b.stateT), shape: 'lane' });
        return out;
      }
      if (kind === 'line') return out;                 // 직선은 _aiLine 이 따로 본다
      if (kind === 'stomp') return out;                // Step 30 — 지진파는 _autoAvoid 가 점프로 따로 본다
      const q = b.teleTarget || { x: b.teleX, y: b.y };
      out.push({ x: q.x, y: q.y, r: b.cfg.radius, t: left, shape: 'ellipse' });
      if (kind === 'combo') {
        // 이어 치는 두 타는 원(반경) 판정이다
        out.push({ x: b.x, y: b.y, r: b.cfg.radius, t: left + 0.19, shape: 'circle' });
        out.push({ x: b.x, y: b.y, r: b.cfg.radius, t: left + 0.38, shape: 'circle' });
      }
      return out;
    }

    /* 장판 안인가 — 그리는 모양과 판정이 같아야 한다(타원: 가로 r, 세로 0.4r / 연격: 원)
       Step 18 — ring(고리)은 "반경 r 에서 band 두께 안", lane(사선)은 "깊이 줄 안" 이다. */
    _aiInZone(q, x, y, pad) {
      const m = pad == null ? G.AUTO.margin : pad;
      if (q.shape === 'circle') return Math.hypot(x - q.x, y - q.y) < q.r + m;
      if (q.shape === 'ring') {
        const d = Math.hypot(x - q.x, (y - q.y) / 0.4);
        return Math.abs(d - q.r) < q.band + m;
      }
      if (q.shape === 'lane') return Math.abs(y - q.y) < q.half + m;
      return Math.hypot(x - q.x, (y - q.y) / 0.4) < q.r + m;
    }

    /* 직선(돌진) 예고 — 보스 위치에서 히어로를 지나는 폭 62px 띠 */
    _aiLine(b, h) {
      if (b.kind !== 'line' || !b.teleTarget) return null;
      const a = b.teleTarget.angle || 0;
      const dx = h.x - b.x, dy = h.y - b.y;
      const along = dx * Math.cos(a) + dy * Math.sin(a);
      const across = Math.abs(-dx * Math.sin(a) + dy * Math.cos(a));
      const half = 62 + G.AUTO.margin;
      return {
        a, bx: b.x, by: b.y, along, across, half,
        inRay: along >= -10 && along <= 900 && across <= half,
        t: Math.max(0, b.cfg.tele - b.stateT),
      };
    }

    _aiLineHit(line, x, y) {
      if (!line) return false;
      const dx = x - line.bx, dy = y - line.by;
      const along = dx * Math.cos(line.a) + dy * Math.sin(line.a);
      const across = Math.abs(-dx * Math.sin(line.a) + dy * Math.cos(line.a));
      return along >= -10 && along <= 900 && across <= line.half;
    }

    /* 걸어서 나갈 수 있는 축을 고른다 — 남은 시간 안에 모든 폭발 밖에 서는 방향 */
    _aiExit(zones, line) {
      const h = this.kael;
      const A = G.AUTO;
      const opts = [{ mx: 0, my: -1 }, { mx: 0, my: 1 }, { mx: -1, my: 0 }, { mx: 1, my: 0 }];
      let best = null, bestT = -1;
      for (const o of opts) {
        let ok = true, need = 0;
        for (const q of zones) {
          if (q.t < 0) continue;
          const t = Math.min(q.t, 2.4);
          const x = G.clamp(h.x + o.mx * A.stepX * t, 120, 1040);
          const y = G.clamp(h.y + o.my * A.stepY * t, 492, 664);
          if (this._aiInZone(q, x, y)) { ok = false; break; }
          if (t > need) need = t;
        }
        if (ok && line && line.t >= 0) {
          const t = Math.min(line.t, 2.4);
          const x = G.clamp(h.x + o.mx * A.stepX * t, 120, 1040);
          const y = G.clamp(h.y + o.my * A.stepY * t, 492, 664);
          if (this._aiLineHit(line, x, y)) ok = false;
          if (t > need) need = t;
        }
        if (ok && need > bestT) { best = o; bestT = need; }
      }
      return best;
    }

    _autoAvoid(dt) {
      this.avoiding = false;
      const h = this.kael;
      const b = this.boss;
      if (!b || !b.alive || b.dying || !h || h.state === 'dead') return;
      if (b.state !== 'windup' || !b.cfg || b.kind === 'summon') return;
      if (h.state === 'dodge') { this.avoiding = true; return; }
      const A = G.AUTO;
      /* Step 30 — 발구르기 지진파: 파도 앞머리가 내 x 에 닿는 시각에 맞춰 점프한다.
         깊이·가로 이동으로는 피할 수 없고(바닥 전체), 공중(z>40)이면 넘어간다. */
      if (b.kind === 'stomp' && (b.state === 'windup' || b.wave)) {
        const speed = (b.cfg && b.cfg.speed) || (b.wave && b.wave.speed) || 1500;
        let tHit;
        if (b.wave) tHit = Math.max(0, (Math.abs(h.x - b.wave.x0) - b.wave.band) / b.wave.speed);
        else tHit = Math.max(0, b.cfg.tele - b.stateT) + Math.max(0, Math.abs(h.x - b.x) - 40) / speed;
        if (tHit <= 0.46 && h.z <= 0 && h.state !== 'cast') {
          if (h.jump()) { this.avoiding = true; return; }
        }
        this.avoiding = true;
        return;
      }
      const zones = this._aiZones(b);
      const line = this._aiLine(b, h);
      if (!zones.length && !(line && line.inRay)) return;

      // 지금 내 위치를 덮는 폭발 중 가장 급한 것
      let tHit = null;
      zones.forEach((q) => {
        if (q.t < 0) return;
        if (this._aiInZone(q, h.x, h.y) && (tHit == null || q.t < tHit)) tHit = q.t;
      });
      if (line && line.inRay && (tHit == null || line.t < tHit)) tHit = line.t;

      // 맞을 자리가 없다 — 예고가 끝날 때까지 제자리(다시 걸어 들어가지 않는다)
      if (tHit == null) { this.avoiding = A.hold; return; }

      // ① 코앞이면 회피(무적 0.40초) — 공격 중이어도 캔슬하고 빠져나간다
      if (tHit <= A.dodgeIn && h.dodgeCD <= 0 && h.state !== 'cast') {
        this._tryDodge();
        this.avoiding = true;
        return;
      }
      // ② 점프 공중 구간(z>40)에 폭발이 들어온다
      //    Step 18 — 공중 구간의 끝자락(0.60초)에 폭발이 걸리면 착지 직전이라 맞는다.
      //    폭발까지 0.52초 남았을 때 뜨도록 조금 늦춰 0.08초 여유를 둔다(rift·seal·lane 같은
      //    바닥 파동은 특히 끝자락에 걸리기 쉽다).
      if (tHit >= A.jumpFrom && tHit <= Math.min(A.jumpTo, 0.52) && h.z <= 0 && h.state !== 'cast') {
        if (h.jump()) { this.avoiding = true; return; }
      }
      // ③ 시간이 있으면 깊이·가로로 걸어 나간다
      const exit = this._aiExit(zones, line);
      if (exit) {
        const vx = exit.mx * A.stepX, vy = exit.my * A.stepY;
        h.moveSpeed = Math.abs(vx);
        h.move(vx, vy, dt);
        this.avoiding = true;
        return;
      }
      // ④ 나갈 축이 없다 — 아직 점프·회피 타이밍이 아니면 제자리에서 기다린다.
      //    (일찍 회피를 써 버리면 정작 폭발 순간에 쿨다운이 남아 그대로 맞는다)
      this.avoiding = A.hold;
    }

    _tryKaelCombination(mx,my,jump) {
      const h=this.kael, l=this.duelLab;
      if (!h || !l || h.char?.key!=='kael' || h.hp<=0 || l.active || this._kaelUltLocked()
          || this.kaelSkillActive>0 || this.time<(l.next||0) || !['idle','move','attack','dodge'].includes(h.state)
          || (h.state==='attack' && (!h.hitDone || !h.atkCfg || h.stateT<this._cancelAt(h.atkCfg)))) return false;
      const w=h._profileWindow;
      const counter=this.phase==='boss'&&w&&w.till>=this.time
        ? ({gate_riposte:'gate_answer',low_tide:'afterimage_turn'})[w.id] : null;
      if(h.state==='dodge'&&!counter)return false;
      const enemy=this._autoTarget()?.e;
      const targetDir=Math.sign((enemy?.x??h.x)-h.x)||(h.facing||1);
      const sx=Math.abs(mx)>=.43?Math.sign(mx):0, sy=Math.abs(my)>=.43?Math.sign(my):0;
      const direction=sx&&sy?'diagonal':sy<0?'high':sy>0?'low':sx===targetDir?'forward':sx?'back':null;
      const id=G.kaelComboSelection?.({counter,guard:h._guard,air:!h._guard&&(h.z>12||jump),
        down:sy>0||h.vz<0,back:sx===-targetDir,direction,jump,chain:this.comboStep>0&&this.comboWindow>0});
      if (id==='legacy_skill1'||id==='legacy_skill2') {
        if(!enemy||!h._guard||!['idle','move'].includes(h.state)||!['wave','boss'].includes(this.phase))return false;
        h._guard=false;
        const ok=id==='legacy_skill1'?this.useSkill1():this.useSkill2();
        if(!ok){h._guard=true;return false;}
        h._guardComboConsumed=true;h._parryT=0;this.attackBuffer=0;
        return true;
      }
      if(!id || (this.phase==='wave'&&!G.KaelWaveSkills.includes(id))
        || (id==='gate_collapse'&&(this.cooldowns.skill2>0||h.mp<40||h.z>0)))return false;
      if(!this.queueKaelSkill(id))return false;
      if(h._guard){h._guardComboConsumed=true;h._guard=false;h._parryT=0;}
      if(h.state==='attack'||h.state==='dodge'){h.state='idle';h.weaponGlow.alpha=0;}
      if(targetDir)h.facing=targetDir;
      // Overwrite steering only for this chosen action, so a back-step combo still strikes towards its opponent.
      l.queue.aim=targetDir;
      this.attackBuffer=0;
      return true;
    }

    _autoTarget() {
      const h = this.kael;
      const w = h._profileWindow;
      const named = !!(h.rig && h.char?.key === 'kael' && this.kaelQuickTempo !== false && w && this.time <= w.till && h.z <= 12);
      const geom = G.heroComboGeometry(h, named ? 0 : (this.comboStep || 0) % 3, named);
      let best = null;
      for (const e of [...this.enemies, this.boss]) {
        if (!e?.alive || e.dying) continue;
        const dx = e.x - h.x, dy = e.y - h.y;
        const boss = e === this.boss;
        const lane = boss ? G.LANE.boss : geom.lane;
        const reach = geom.reach + (boss ? 200 : 0);
        const inRange = Math.abs(dx) <= reach && Math.abs(dy) <= lane;
        const score = Math.hypot(dx,dy * 2.5) + (inRange ? 0 : 500);
        if (!best || score < best.score) best = { e, dx, dy, boss, lane, reach, inRange, score };
      }
      return best;
    }

    _autoAI(dt) {
      const t = this._autoTarget(), h = this.kael;
      if(t?.boss && this._autoBossBeat(t))return;
      if (!t?.inRange || h.state === 'dead' || h.state === 'attack' || h.state === 'cast' || h.state === 'dodge') return;
      if (t.dx) h.facing = Math.sign(t.dx);
      const closeTarget = !(t.boss && h.char?.key==='kael') && Math.abs(t.dx) < 330;
      if (closeTarget && this.cooldowns.skill1 <= 0 && h.mp >= 30) {
        this.useSkill1();
        if (h.state === 'cast' || h.state === 'attack') return;
      }
      if (closeTarget && this.cooldowns.skill2 <= 0 && h.mp >= 45 && !this.summonActive) {
        this.useSkill2();
        if (h.state === 'cast' || h.state === 'attack') return;
      }
      if (this.coopState) {
        const cs = this.coopState();
        const live = this.enemies.filter((e) => e.alive && !e.dying).length;
        if (cs.ready && Math.abs(t.dx) < G.COOP.followRange && (h.hp < h.hpMax * 0.7 || t.boss || live >= 3)) {
          this.useCoop();
        }
      }
      if (this.atkCD <= 0 && !this._autoBossLink(t)) this._tryAttack(false, t.e);
    }

    _autoBossBeat(t) {
      const h=this.kael,b=t.e;
      if(!h.rig||h.char?.key!=='kael'||!['idle','move'].includes(h.state)||h.z>12)return false;
      const pace=this._kaelDuelPace??=( { next:0, beat:0, until:0, link:0 } );
      if(b.state!=='idle'){pace.until=0;return false;}
      if(pace.until>this.time)return true;
      if(h._profileWindow?.till>=this.time || this.time<pace.next || !t.inRange || b.stagger>.05 || b.state!=='idle')return false;
      pace.next=this.time+2.55;pace.until=this.time+.24;pace.beat++;
      const f=Math.sign(t.dx)||h.facing||1, side=Math.sign(580-h.y)||(pace.beat%2?1:-1);
      const cycle=(pace.beat-1)%3;
      pace.vx=cycle===0?-f*155:cycle===1?f*108:-f*48;
      pace.vy=cycle===1?0:side*(cycle===2?150:82);
      return true;
    }

    _autoBossLink(t) {
      if(!t.boss||this.kael.char?.key!=='kael'||!this.duelLab||t.e.state==='windup'||this.time<(this.duelLab.next||0))return false;
      const h=this.kael,w=h._profileWindow;
      const gap=Math.abs(t.dx),depth=Math.abs(t.dy);
      const counter=w?.till>=this.time&&(w.id==='gate_riposte'?'gate_answer':w.id==='low_tide'?'afterimage_turn':null);
      const pace=this._kaelDuelPace;
      if(!counter&&(!pace||pace.beat<1||pace.link>=pace.beat||t.e.stagger<=0&&t.e.state!=='recover'))return false;
      const variants=gap>245?['crescent_cast','return_moon','iron_wedge']:gap<147?['wheel_impact','chain_lock','falling_star']:['silver_rush','cross_step','sky_split'];
      const id=counter||variants[(pace.beat-1)%variants.length];
      const spec=G.DuelSkills[id];
      if(!spec || depth>spec.lane || gap>spec.reach+spec.motion.forward+26 || !this.queueKaelSkill(id))return false;
      this.duelLab.queue.aim=Math.sign(t.dx)||h.facing||1;
      if(pace)pace.link=pace.beat;
      return true;
    }

    _autoMove(dt) {
      const h = this.kael, t = this._autoTarget();
      if (!t) { h.move(0, 0, dt); return; }
      const dir = Math.sign(t.dx), abs = Math.abs(t.dx);
      const min = t.boss ? 150 : 95;
      const max = Math.min(t.boss ? 260 : 210, t.reach - 10);
      let vx = abs > max ? dir * 210 : abs < min && Math.abs(t.dy) <= t.lane ? -dir * 115 : 0;
      // Do not keep issuing outward movement against a hard wall; align depth or face the live target.
      if ((h.x <= 120.5 && vx < 0) || (h.x >= 1039.5 && vx > 0)) vx = 0;
      const dy = G.clamp(t.e.y, 492, 664) - h.y;
      let vy = Math.abs(dy) > 12 ? Math.sign(dy) * 95 : 0;
      const pace=this._kaelDuelPace;
      if(t.boss&&pace?.until>this.time&&t.e.state==='idle'&&['idle','move'].includes(h.state)){
        vx=pace.vx;vy=pace.vy;
        if((h.x<=120.5&&vx<0)||(h.x>=1039.5&&vx>0))vx=0;
      }
      h.move(vx, vy, dt);
      if (dir && h.state !== 'cast' && h.state !== 'ult' && h.state !== 'attack' && h.state !== 'dodge') h.facing = dir;
    }

    /* 몸통 겹침 방지 (Step 10-2 · 10-3) — 같은 레인(|dy| < 36)에서 히어로와 적·보스가,
       적끼리도 X·Y 0px로 완전히 겹쳐 서지 않게 최소 이격을 만든다.
       판정·공격·회피·넉백 계산에는 관여하지 않고 좌표만 부드럽게 민다.
       · 제자리에서 겹쳤을 때: 둘이 나눠서 비켜난다
       · 히어로가 걸어 들어올 때: 히어로는 그대로, 적을 같은 속도로 밀고 나간다
       · 보스는 밀리지 않는다: 히어로가 접촉면까지만 물러난다 (걸어 들어오는 만큼만)
       · 적↔적(10-3): 같은 레인의 살아있는 적 쌍을 50:50 으로 갈라놓는다 (보스·사망 적 제외)
       · 회피(GUARDIAN-FB-001): 회피 중에는 히어로↔적·보스 이격만 건너뛰고,
         적끼리 겹침은 그대로 정리한다(회피로 빠져나가도 적들이 한 점에 뭉치지 않게).
         히어로가 쓰러졌을 때는 판이 끝나는 중이라 전부 멈춘다. */
    _pushbox(dt) {
      const h = this.kael;
      if (!h || h.state === 'dead') return;
      const lane = G.PUSHBOX.lane;

      /* ---- 적↔적 (Step 10-3) ----
         히어로와의 이격보다 먼저 처리해, 같은 프레임에서 적이 히어로 접촉면으로
         밀려나는 일이 없게 한다(히어로 이격이 마지막에 한 번 더 정리한다).
         클램프는 사각 링(G.RING.left~right) 안쪽을 지키되, 링 밖에서 걸어 들어오는
         적은 더 바깥으로 밀지 않는다(스폰 위치가 순간이동하지 않게). */
      const minE = G.PUSHBOX.enemyEnemy;
      const live = this.enemies.filter((e) => e && e.alive && !e.dying && e !== this.boss);
      for (let i = 0; i < live.length; i++) {
        const a = live[i];
        for (let j = i + 1; j < live.length; j++) {
          const b = live[j];
          if (Math.abs((b.y || 0) - (a.y || 0)) >= lane) continue;   // 다른 레인은 서로 통과
          const dx = b.x - a.x;
          const ad = Math.abs(dx);
          if (ad >= minE) continue;
          const dir = Math.sign(dx) || (a.facing || b.facing || 1);  // 완전히 겹치면 보는 쪽으로
          const need = Math.min(minE - ad, G.PUSHBOX.speed * dt) * 0.5;
          a.x = G.clamp(a.x - dir * need, Math.min(a.x, G.RING.left), Math.max(a.x, G.RING.right));
          b.x = G.clamp(b.x + dir * need, Math.min(b.x, G.RING.left), Math.max(b.x, G.RING.right));
          a.obj.x = a.x;
          b.obj.x = b.x;
        }
      }

      if (h.state === 'dodge') return;   // 회피 중 영웅과 적의 이격만 제외
      const pushOne = (a, minSep, heavy) => {
        if (!a || !a.alive || a.dying) return;
        if (Math.abs((a.y || 0) - h.y) >= lane) return;              // 다른 레인은 서로 통과
        const dx = a.x - h.x;
        const ad = Math.abs(dx);
        if (ad >= minSep) return;
        const dir = Math.sign(dx) || (h.facing || 1);                // 완전히 겹치면 보는 쪽으로 갈라놓는다
        const walkIn = (h.vx || 0) * dir > 30;                       // 히어로가 그 쪽으로 걸어 들어오는 중
        const walkSpd = Math.max(260, Math.abs(h.vx || 0));
        if (heavy) {
          const back = Math.min(minSep - ad, walkSpd * dt);
          h.x = G.clamp(h.x - dir * back, 120, 1040);
        } else if (walkIn) {
          const shove = Math.min(minSep - ad, walkSpd * dt);
          a.x = G.clamp(a.x + dir * shove, 60, 1240);
        } else {
          const need = Math.min(minSep - ad, G.PUSHBOX.speed * dt);
          h.x = G.clamp(h.x - dir * need * 0.4, 120, 1040);
          a.x = G.clamp(a.x + dir * need * 0.6, 60, 1240);
        }
        h.obj.x = h.x;
        a.obj.x = a.x;
        // 발밑 먼지를 조금 일으켜 "몸으로 밀어냈다"는 느낌만 준다 (판정·데미지 없음)
        if (Math.random() < 0.06) this.fx.dust(a.x, a.y, dir, 0.35);
      };
      this.enemies.forEach((e) => pushOne(e, G.PUSHBOX.enemy, false));
      if (this.boss && this.boss.alive && !this.boss.dying) pushOne(this.boss, G.PUSHBOX.boss, true);
    }

    _nearestEnemy() {
      let best = null, bd = 1e9;
      this.enemies.forEach((e) => {
        if (!e.alive || e.dying) return;
        const d = Math.abs(e.x - this.kael.x);
        if (d < bd) { bd = d; best = e; }
      });
      if (!best && this.boss && this.boss.alive && !this.boss.dying) return this.boss;
      return best;
    }

    _updateProjectiles(dt) {
      for (let i = this.projectiles.length - 1; i >= 0; i--) {
        const p = this.projectiles[i];
        p.t += dt;
        const k = G.clamp(p.t / p.dur, 0, 1);
        const e = G.easeInQuad(k);
        p.spr.x = G.lerp(p.from.x, p.to.x, e);
        p.spr.y = G.lerp(p.from.y, p.to.y, e) - Math.sin(k * Math.PI) * 26;
        p.trailT -= dt;
        if (p.trailT <= 0) {
          p.trailT = 0.03;
          this.fx._particle(p.spr.x, p.spr.y, {
            color: 0xc9a8ff, size: G.rand(20, 8), vx: G.rand(30, -30), vy: G.rand(30, -30), life: 0.28, additive: true,
          });
        }
        if (k >= 1) {
          p.spr.destroy();
          this.projectiles.splice(i, 1);
          this.fx.impact(p.to.x, p.to.y, 0xd9c8ff, 1.1);
          this.fx.sparkBurst(p.to.x, p.to.y, 0xd0b8ff, 12, 320);
          if (p.target && p.target.alive && !p.target.dying) {
            const dmg = Math.round(this.lia.atk * G.rand(1.15, 0.85));
            this.stats.damage += dmg;
            p.target.takeDamage(dmg, { crit: G.chance(0.15), color: 0xd9c8ff });
          } else if (this.boss && this.boss.alive && Math.abs(this.boss.x - p.to.x) < 160) {
            const dmg = Math.round(this.lia.atk * 0.9);
            this.stats.damage += dmg;
            this.boss.takeDamage(dmg, {});
          }
        }
      }
    }

    /* ---------------- 결과/오버레이 ---------------- */
    _clearOverlay() {
      this.overlay.removeChildren().forEach((c) => c.destroy({ children: true }));
      this.overlayButtons = [];
      this.resultStatTexts = [];
      this.resultActive = false;
      this.pauseActive = false;
      // Step 23 — 보상 수령 상태는 판마다 새로 시작한다
      this.rewardClaimed = false;
      this.claimSprite = null;
      this.resultClaimBtn = null;
      this.rewardSlot = null;
      this.rewardCoin = null;
      this.rewardWindowSprite = null;
      this.rewardWinTex = null;
      if (this.overlayDark) this.overlayDark.visible = false;
    }

    /* Step 23 — 승리 보상창의 "보상 받기" → "수령 완료" 전환
       Step 26 — F안(세로형)은 버튼이 그림에 박혀 있어서 창 그림 자체를 «수령 완료» 판으로 바꿔 끼운다. */
    _claimReward() {
      if (this.rewardClaimed) return false;
      const winSwap = this.rewardWindowSprite && !this.rewardWindowSprite.destroyed && this.rewardWinTex === 'claim';
      if (!winSwap && (!this.claimSprite || this.claimSprite.destroyed)) return false;
      this.rewardClaimed = true;
      if (winSwap) {
        const tex = G.Assets.tex.uiRewardWinClaimed;
        if (tex) {
          this.rewardWindowSprite.texture = tex;
          this.rewardWindowSprite.width = 540;
          this.rewardWindowSprite.height = Math.round(540 * 1303 / 1207);
          this.rewardWinTex = 'claimed';
        }
      } else {
        const tex = G.Assets.tex.uiRewardClaimed;
        if (tex) this.claimSprite.texture = tex;
        this.claimSprite.width = this.claimBtnW || 212;
        this.claimSprite.height = this.claimBtnH || 70.67;
      }
      if (this.rewardText) this.rewardText.style.fill = 0x9fffc0;
      if (this.stats) this.rewardClaimLog = (this.rewardClaimLog || 0) + 1;
      G.Sfx.ui(true);
      // 수령 피드백 — 보상 줄 위로 금빛 조각이 튄다
      if (this.fx) {
        const cx = this.rewardText ? this.rewardText.x : G.W / 2;
        const cy = this.rewardText ? this.rewardText.y : 470;
        this.fx.sparkBurst(cx, cy, 0xffd166, 10, 160);
      }
      return true;
    }

    _buildPauseOverlay() {
      this._clearOverlay();
      const c = new PIXI.Container();
      const bg = new PIXI.Graphics();
      bg.rect(0, 0, G.W, G.H).fill({ color: 0x02060d, alpha: 0.72 });
      c.addChild(bg);
      const g = new PIXI.Graphics();
      platePath(g, G.W / 2 - 230, 180, 460, 350, 16, 0x0a1626, 0.96);
      plateEdge(g, G.W / 2 - 230, 180, 460, 350, 16, 0xe8c27a, 0.75, 2);
      plateEdge(g, G.W / 2 - 224, 186, 448, 338, 14, 0x9fd0ff, 0.22, 1);
      gem(g, G.W / 2 - 230, 355, 7, 0xe8c27a, 0.95);
      gem(g, G.W / 2 + 230, 355, 7, 0xe8c27a, 0.95);
      c.addChild(g);
      const t = new PIXI.Text({ text: '일시정지', style: G.style({ fontSize: 36, fontWeight: '900', fill: 0xf6e6c0, letterSpacing: 5, stroke: { color: 0x2a1a08, width: 6 } }) });
      t.anchor.set(0.5); t.x = G.W / 2; t.y = 240;
      c.addChild(t);

      const mkBtn = (label, y, fn) => {
        const bg2 = new PIXI.Graphics();
        platePath(bg2, G.W / 2 - 150, y, 300, 54, 12, 0x14304d, 0.92);
        plateEdge(bg2, G.W / 2 - 150, y, 300, 54, 12, 0x7fb8e8, 0.8, 1.8);
        c.addChild(bg2);
        const lt = new PIXI.Text({ text: label, style: G.style({ fontSize: 20, fontWeight: '800', fill: 0xeaf4ff }) });
        lt.anchor.set(0.5); lt.x = G.W / 2; lt.y = y + 27;
        c.addChild(lt);
        this.overlayButtons.push({ x: G.W / 2 - 150, y, w: 300, h: 54, fn });
      };
      mkBtn('계속하기', 296, () => this.togglePause());
      mkBtn(this.muted ? '소리 켜기' : '소리 끄기', 362, () => {
        this.muted = G.Sfx.toggleMute();
        if (!this.muted) G.Sfx.ui(true);
        this._buildPauseOverlay();
      });
      mkBtn('처음부터', 428, () => { this.togglePause(); this._defeat('판을 새로 시작'); });
      this.overlay.addChild(c);
      this.pauseActive = true;
      if (this.overlayDark && G.isPortrait()) this.overlayDark.visible = true;
    }

    _defeat(reason = '') {
      if (this.phase === 'defeat') return;
      this.phase = 'defeat';
      this._buildResult(false, reason);
    }

    /* ================================================================ 4스테이지 최종 클리어 에필로그 (Step 18)
     * 보스가 쓰러지고 1.6초 뒤 이 화면이 올라온다.
     *  · 심연빛 베일 위에 에필로그 제목과 세 줄의 대사가 차례로 올라온다(한 줄 2.9초).
     *  · 탭·아무 키로 다음 줄로 넘어가고, 마지막 줄 뒤에 결과판이 열린다.
     *  · 입력이 없어도 끝까지 흐른다(손을 놓고 봐도 막히지 않는다).
     * 판정·보상은 _victory() → _buildResult() 가 종전 그대로 맞는다(보상 줄 = 심연의 성문 인장 ×4).
     * ================================================================= */
    _startEnding() {
      const fin = this.stage && this.stage.ending;
      if (!fin) { this._victory(); return; }
      if (this.phase !== 'boss' && this.phase !== 'bossIntro') return;
      this.phase = 'ending';
      this.endingActive = true;
      this.endingStep = -1;
      this.endingT = 0;
      this.endingLog.push({ t: +this.time.toFixed(2), event: 'start', stage: this.stage.key });
      this.flashImpact(0.5, 0xbff6ff);
      this.scene.shake(14, 0.8);
      this.scene.zoomTo(1.05, 1.2);
      this._buildEndingPanel(fin);
      if (this.hud) this.hud.root.visible = false;   // 연출에 집중할 수 있게 HUD 를 걷는다
    }

    _buildEndingPanel(fin) {
      if (this.endingC) { this.endingC.destroy({ children: true }); this.endingC = null; }
      const c = new PIXI.Container();
      const veil = new PIXI.Graphics();
      veil.rect(0, 0, G.W, G.H).fill({ color: 0x01080e, alpha: 0.93 });
      c.addChild(veil);
      const glow = new PIXI.Sprite(G.Assets.tex.glow);
      glow.anchor.set(0.5);
      glow.blendMode = 'add';
      glow.tint = 0x2fe0ff;
      glow.width = 980; glow.height = 780;
      glow.x = 640; glow.y = 392;
      glow.alpha = 0.22;
      c.addChild(glow);
      const g = new PIXI.Graphics();
      platePath(g, 230, 86, 820, 566, 20, 0x04141c, 0.95);
      plateEdge(g, 230, 86, 820, 566, 20, 0x4fe0ff, 0.8, 2.2);
      plateEdge(g, 238, 94, 804, 550, 17, 0x9fd0ff, 0.18, 1);
      gem(g, 230, 369, 9, 0x4fe0ff, 0.95);
      gem(g, 1050, 369, 9, 0x4fe0ff, 0.95);
      gem(g, 640, 86, 8, 0x9fe8ff, 0.9);
      g.moveTo(300, 214).lineTo(980, 214).stroke({ color: 0x4fe0ff, width: 1.4, alpha: 0.45 });
      g.moveTo(460, 560).lineTo(820, 560).stroke({ color: 0x4fe0ff, width: 1.2, alpha: 0.35 });
      c.addChild(g);

      const title = new PIXI.Text({
        text: fin.title,
        style: G.style({ fontSize: 34, fontWeight: '900', fill: 0xdffcff, letterSpacing: 4, stroke: { color: 0x02222c, width: 6 } }),
      });
      title.anchor.set(0.5); title.x = G.W / 2; title.y = 146;
      c.addChild(title);
      const sub = new PIXI.Text({
        text: fin.sub,
        style: G.style({ fontSize: 15, fontWeight: '800', fill: 0x7fe4ff, letterSpacing: 3 }),
      });
      sub.anchor.set(0.5); sub.x = G.W / 2; sub.y = 186;
      c.addChild(sub);

      this.endingWho = new PIXI.Text({
        text: '',
        style: G.style({ fontSize: 21, fontWeight: '900', fill: 0x9fe8ff, letterSpacing: 3 }),
      });
      this.endingWho.anchor.set(0.5); this.endingWho.x = G.W / 2; this.endingWho.y = 286;
      c.addChild(this.endingWho);
      this.endingLine = new PIXI.Text({
        text: '',
        style: G.style({ fontSize: 25, fontWeight: '700', fill: 0xf2f8ff, wordWrap: true, wordWrapWidth: 670, lineHeight: 38, align: 'center' }),
      });
      this.endingLine.anchor.set(0.5, 0); this.endingLine.x = G.W / 2; this.endingLine.y = 330;
      c.addChild(this.endingLine);
      const foot = new PIXI.Text({
        text: fin.footer || '',
        style: G.style({ fontSize: 13, fill: 0x6f8fb0 }),
      });
      foot.anchor.set(0.5); foot.x = G.W / 2; foot.y = 578;
      c.addChild(foot);
      const hint = new PIXI.Text({
        text: '탭 · 아무 키로 넘어가기',
        style: G.style({ fontSize: 12, fill: 0x5f7f9f, letterSpacing: 1 }),
      });
      hint.anchor.set(0.5); hint.x = G.W / 2; hint.y = 618;
      c.addChild(hint);

      c.alpha = 0;
      this.overlay.addChild(c);
      this.endingC = c;
      if (this.overlayDark && G.isPortrait()) this.overlayDark.visible = true;
    }

    /* 다음 줄로 — 줄이 끝나면 결과판으로 */
    _advanceEnding() {
      if (!this.endingActive) return;
      const fin = this.stage && this.stage.ending;
      if (!fin) return;
      this.endingStep++;
      this.endingT = 0;
      if (this.endingStep >= fin.lines.length) { this._finishEnding(); return; }
      const L = fin.lines[this.endingStep];
      if (this.endingWho) { this.endingWho.text = L.who; this.endingWho.alpha = 0; }
      if (this.endingLine) { this.endingLine.text = L.text; this.endingLine.alpha = 0; }
      this.endingLog.push({ t: +this.time.toFixed(2), event: 'line', step: this.endingStep, who: L.who });
      G.Sfx.ui(true);
    }

    _updateEnding(dt) {
      if (!this.endingActive) return;
      this.endingT += dt;
      if (this.endingC) this.endingC.alpha = Math.min(1, this.endingC.alpha + dt * 2.4);
      if (this.endingWho) this.endingWho.alpha = Math.min(1, this.endingT / 0.35);
      if (this.endingLine) this.endingLine.alpha = Math.min(1, this.endingT / 0.35);
      // 아무 입력이나 다음 줄로 — 줄이 올라오는 도중 연타로 건너뛰지 않게 0.45초 뒤부터 받는다
      const inp = this.hud.consume();
      if (this.endingT > 0.45 && (inp.attack || inp.jump || inp.skill1 || inp.skill2 || inp.dodge || inp.coop)) {
        this._advanceEnding();
        return;
      }
      // 입력이 없어도 흐른다 — 첫 줄은 0.9초 뒤, 이후에는 한 줄에 2.9초
      const wait = this.endingStep < 0 ? 0.9 : 2.9;
      if (this.endingT >= wait) this._advanceEnding();
    }

    _finishEnding() {
      this.endingLog.push({ t: +this.time.toFixed(2), event: 'done', steps: this.endingStep });
      if (this.endingC) { this.endingC.destroy({ children: true }); this.endingC = null; }
      this.endingWho = null;
      this.endingLine = null;
      this.endingActive = false;
      if (this.hud) this.hud.root.visible = true;
      this._victory();
    }

    _victory() {
      if (this.phase === 'victory') return;
      this.phase = 'victory';
      this._buildResult(true);
    }

    /* Step 26 — 결과 판 버튼 하나 (판 경로 + 금테 + 글자). y 를 직접 받아 두 안(F·패배)에서 같이 쓴다. */
    _mkResultBtn(c, label, x, w, fill, edgeColor, y, h = 54) {
      const bg = new PIXI.Graphics();
      platePath(bg, x, y, w, h, 12, fill, 0.95);
      plateEdge(bg, x, y, w, h, 12, edgeColor, 0.85, 2);
      c.addChild(bg);
      const bt = new PIXI.Text({ text: label, style: G.style({ fontSize: 21, fontWeight: '900', fill: 0xf2f8ff }) });
      bt.anchor.set(0.5); bt.x = x + w / 2; bt.y = y + h / 2;
      c.addChild(bt);
      return { x, y, w, h };
    }

    _buildResult(win, reason = '') {
      this._clearOverlay();
      // 결과 판 뒤로 흔들림·펌치가 남아 배경이 흘러 보이지 않게 0 으로 되돌린다 (Step 10-5)
      if (this.scene && this.scene.resetShake) this.scene.resetShake();
      // 로비 첫 대사가 직전 전투 결과에 반응한다 (Step 4-3)
      this.lastResult = win ? 'victory' : 'defeat';
      if (this.lobby) this.lobby.resultEcho = this.lastResult;
      const c = new PIXI.Container();
      this._resultC = c;
      const bg = new PIXI.Graphics();
      bg.rect(0, 0, G.W, G.H).fill({ color: 0x02060d, alpha: 0.88 });
      c.addChild(bg);
      /* Step 26 — 승리는 F안(세로형 보상창 · 모바일 세로 대응)으로 바꿨다.
         그림 안에 「승리 보상」 리본·보상 슬롯 3칸·「보상 받기」 버튼이 박혀 있고, 누르면 같은 창이
         「수령 완료」로 바뀐다. 그림의 슬롯 칸 자리에는 우리 판의 실제 결과(통계·보상)를 올린다.
         패배는 종전 어두운 판 그대로. */
      const rw = this.stage && this.stage.reward;
      const winTex = win && G.Assets.tex.uiRewardWinClaim;
      const PW = 540, PH = Math.round(PW * 1303 / 1207);
      const px = (G.W - PW) / 2, py = 26;
      const RW = 620, RH = 465, rx = (G.W - RW) / 2, ry = 105;
      if (winTex) {
        const sp = new PIXI.Sprite(winTex);
        sp.width = PW; sp.height = PH;
        sp.position.set(px, py);
        c.addChild(sp);
        this.rewardWindowSprite = sp;
        this.rewardWinTex = 'claim';
      } else {
        this.rewardWindowSprite = null;
        this.rewardWinTex = null;
        const g = new PIXI.Graphics();
        platePath(g, G.W / 2 - 290, 128, 580, 470, 18, 0x081422, 0.97);
        plateEdge(g, G.W / 2 - 290, 128, 580, 470, 18, win ? 0xffd166 : 0xff6b7a, 0.8, 2.2);
        plateEdge(g, G.W / 2 - 282, 136, 564, 454, 15, 0x9fd0ff, 0.2, 1);
        gem(g, G.W / 2 - 290, 375, 9, win ? 0xffd166 : 0xff6b7a, 0.95);
        gem(g, G.W / 2 + 290, 375, 9, win ? 0xffd166 : 0xff6b7a, 0.95);
        gem(g, G.W / 2, 128, 8, win ? 0xffd166 : 0xff6b7a, 0.9);
        c.addChild(g);
      }
      this.rewardSlot = null;
      this.rewardCoin = null;
      this.claimSprite = null;
      this.rewardClaimBtn = null;

      const hName = this.heroChar ? this.heroChar.name : '카엘';
      // 받침에 따라 조사를 고른다 (카엘·보른 → 이 / 리아·아라·세나 → 가)
      const last = hName.charCodeAt(hName.length - 1) - 0xac00;
      const josa = last >= 0 && last <= 11171 && last % 28 > 0 ? '이' : '가';
      this.resultStatTexts = [];
      const statLines = [
        ['누적 피해량', G.num(this.stats.damage)],
        ['최대 콤보', `${this.stats.maxCombo} HIT`],
        ['처치 수', `${this.stats.kills}`],
        ['남은 시간', G.fmtTime(this.timeLeft)],
      ];

      if (winTex) {
        /* ── F안: 세로 보상창 ──────────────────────────────────────────
           그림 안의 보상 슬롯 칸(패널 기준 x 14.5~85.5%, y 32.5~60.5%)을 어두운 석판으로 덮고,
           그 안에 승리 문구·통계 4항목·이번 판 보상을 올린다. */
        const cx0 = px + PW * 0.145, cw = PW * 0.71;
        const cy0 = py + PH * 0.325, chh = PH * 0.28;
        const plate2 = new PIXI.Graphics();
        platePath(plate2, cx0, cy0, cw, chh, 12, 0x140f0b, 0.95);
        plateEdge(plate2, cx0, cy0, cw, chh, 12, 0xc9a86a, 0.5, 1.4);
        c.addChild(plate2);

        const title = new PIXI.Text({
          text: 'VICTORY',
          style: G.style({ fontSize: 26, fontWeight: '900', fill: 0xffd166, letterSpacing: 6, stroke: { color: 0x1a0e04, width: 5 } }),
        });
        title.anchor.set(0.5); title.x = G.W / 2; title.y = cy0 + 26;
        c.addChild(title);

        const sub = new PIXI.Text({
          text: '아르카논을 쓰러뜨렸습니다',
          style: G.style({ fontSize: 13, fill: 0xbcd8f0, fontWeight: '700' }),
        });
        sub.anchor.set(0.5); sub.x = G.W / 2; sub.y = cy0 + 51;
        c.addChild(sub);

        statLines.forEach(([k, v], i) => {
          const colX = i % 2 === 0 ? cx0 + 20 : cx0 + cw / 2 + 8;
          const rowY = cy0 + 72 + Math.floor(i / 2) * 23;
          const kt = new PIXI.Text({ text: k, style: G.style({ fontSize: 12, fill: 0x9db7cf }) });
          kt.x = colX; kt.y = rowY;
          c.addChild(kt);
          const vt = new PIXI.Text({ text: v, style: G.style({ fontSize: 13.5, fill: 0xeaf4ff, fontWeight: '900' }) });
          vt.anchor.set(1, 0); vt.x = colX + cw / 2 - 26; vt.y = rowY - 1;
          c.addChild(vt);
          this.resultStatTexts.push(kt, vt);
        });

        if (win && rw) {
          /* Step 28 — 수량(×N)은 석조·황동 수량판 위에 올린다(작은 화면에서도 숫자가 테두리와 떨어져 읽히게).
             문구는 "N스테이지 보상 · 이름", 판은 그 오른쪽에 붙이고 둘을 함께 가운데 정렬한다. */
          const plateTex = G.Assets.tex.uiRewardCount;
          const plateH = 19;
          const plateW = plateTex && plateTex.height
            ? Math.round(plateH * (plateTex.width / plateTex.height)) : 0;
          const gap = 9;
          const label = `${this.stage.order}스테이지 보상 · ${rw.name}`;
          const rt = new PIXI.Text({
            text: label,
            style: G.style({ fontSize: 14, fontWeight: '900', fill: 0xffd166, letterSpacing: 0.2 }),
          });
          rt.anchor.set(0, 0.5);
          const nt = new PIXI.Text({
            text: `×${rw.count}`,
            style: G.style({ fontSize: 13.5, fontWeight: '900', fill: 0xfff3c8, letterSpacing: 0.4,
              stroke: { color: 0x241708, width: 3 } }),
          });
          nt.anchor.set(0.5, 0.5);
          const halfW = (rt.width + gap + plateW) / 2;
          const rowY = cy0 + 131;
          rt.x = G.W / 2 - halfW; rt.y = rowY;
          c.addChild(rt);
          this.rewardCountSprite = null;
          if (plateTex && plateW) {
            const sp = new PIXI.Sprite(plateTex);
            sp.anchor.set(0, 0.5);
            sp.width = plateW; sp.height = plateH;
            sp.x = rt.x + rt.width + gap; sp.y = rowY;
            c.addChild(sp);
            this.rewardCountSprite = sp;
            nt.x = sp.x + plateW / 2;
          } else {
            nt.x = rt.x + rt.width + gap + nt.width / 2;
          }
          nt.y = rowY + 0.5;
          c.addChild(nt);
          this.rewardCountText = nt;
          this.rewardText = rt;
        } else {
          this.rewardText = null;
          this.rewardCountSprite = null;
          this.rewardCountText = null;
        }

        // 4스테이지 최종 클리어 인장 (Step 18)
        if (win && this.stage && this.stage.ending && this.stage.ending.stamp) {
          const stamp = new PIXI.Text({
            text: '✦ ' + this.stage.ending.stamp,
            style: G.style({ fontSize: 12, fontWeight: '900', fill: 0x9fe8ff, letterSpacing: 0.6 }),
          });
          stamp.anchor.set(0.5); stamp.x = G.W / 2; stamp.y = cy0 + 152;
          c.addChild(stamp);
        }

        // 그림에 박혀 있는 「보상 받기」 버튼 자리 — 누르면 「수령 완료」 그림으로 바뀐다
        this.resultClaimBtn = {
          x: px + PW * 0.135, y: py + PH * 0.655,
          w: PW * 0.73, h: PH * 0.145,
        };

        const bRetry = this._mkResultBtn(this._resultC, '다시 도전', G.W / 2 - 207, 200, 0x2a3f1f, 0xffd166, 626);
        bRetry.fn = () => this.restart();
        const bLobby = this._mkResultBtn(this._resultC, '로비로', G.W / 2 + 7, 200, 0x1b2334, 0xc9a86a, 626);
        bLobby.fn = () => this.enterLobbyWithFade();
        this.overlayButtons = [bRetry, bLobby];
      } else {
        /* ── 패배(또는 보상창 그림 없음): 종전 어두운 판 ───────────────── */
        const title = new PIXI.Text({
          text: win ? 'VICTORY' : 'DEFEAT',
          style: G.style({ fontSize: 54, fontWeight: '900', fill: win ? 0xffd166 : 0xff8899,
            letterSpacing: 8, stroke: { color: 0x1a0e04, width: 6 } }),
        });
        title.anchor.set(0.5); title.x = G.W / 2; title.y = 196;
        c.addChild(title);

        const sub = new PIXI.Text({
          text: win ? '아르카논을 쓰러뜨렸습니다' : hName + josa + ' 쓰러졌습니다' + (reason ? ' · ' + reason : ''),
          style: G.style({ fontSize: 19, fill: 0xbcd8f0, fontWeight: '700' }),
        });
        sub.anchor.set(0.5); sub.x = G.W / 2; sub.y = 246;
        c.addChild(sub);

        if (win && this.stage && this.stage.ending && this.stage.ending.stamp) {
          const stamp = new PIXI.Text({
            text: '✦ ' + this.stage.ending.stamp,
            style: G.style({ fontSize: 15, fontWeight: '900', fill: 0x9fe8ff, letterSpacing: 1 }),
          });
          stamp.anchor.set(0.5); stamp.x = G.W / 2; stamp.y = 274;
          c.addChild(stamp);
        }

        statLines.forEach(([k, v], i) => {
          const sy = 300 + i * 34;
          const kt = new PIXI.Text({ text: k, style: G.style({ fontSize: 18, fill: 0x8fb0cc }) });
          kt.x = G.W / 2 - 170; kt.y = sy;
          c.addChild(kt);
          const vt = new PIXI.Text({ text: v, style: G.style({ fontSize: 20, fill: 0xeaf4ff, fontWeight: '900' }) });
          vt.anchor.set(1, 0); vt.x = G.W / 2 + 170; vt.y = sy - 2;
          c.addChild(vt);
          this.resultStatTexts.push(kt, vt);
        });

        if (win && rw) {
          const rt = new PIXI.Text({
            text: `${this.stage.order}스테이지 보상  ·  ${rw.name} ×${rw.count}`,
            style: G.style({ fontSize: 16, fontWeight: '900', fill: 0xffd166, letterSpacing: 0.4, align: 'center' }),
          });
          rt.anchor.set(0.5, 0.5); rt.x = G.W / 2; rt.y = 452;
          c.addChild(rt);
          this.rewardText = rt;
        } else {
          this.rewardText = null;
        }

        const bRetry = this._mkResultBtn(this._resultC, '다시 도전', G.W / 2 - 286, 268, win ? 0x2a3f1f : 0x14304d, win ? 0xffd166 : 0x7fb8e8, 492);
        bRetry.fn = () => this.restart();
        const bLobby = this._mkResultBtn(this._resultC, '로비로', G.W / 2 + 18, 268, 0x1b2334, 0xc9a86a, 492);
        bLobby.fn = () => this.enterLobbyWithFade();
        this.overlayButtons = [bRetry, bLobby];

        const foot = new PIXI.Text({
          text: '대기실로 돌아가 동료를 만나거나, 다시 도전할 수 있습니다',
          style: G.style({ fontSize: 12, fill: 0x7f9bba }),
        });
        foot.anchor.set(0.5); foot.x = G.W / 2; foot.y = 566;
        c.addChild(foot);
      }

      this.overlay.addChild(c);
      this.resultActive = true;
      this.overlay.alpha = 1;
      if (this.overlayDark && G.isPortrait()) this.overlayDark.visible = true;
    }

    restart() {
      this._teardownBattle();
      this.lobby.exit();
      this.hud.root.visible = true;
      this.vignette.visible = true;
      this.kael.hp = this.kael.hpMax;
      this.scene.zoomTo(1, 0.4);
      this.scene.focus = 0;
      this.scene._focusTarget = 0;
      if (this.hud) { this.hud.hpGhost = 1; this.hud.mpGhost = 1; this.hud._bossGhostP = 1; }
      this.start();
      this.showPrompt('WAVE 1', 0xbfe0ff, 1.2);
    }
  }

  G.Game = Game;
})();

/* DUEL12 EMBEDDED DATA AND MODULE */
G.DuelSkills={"silver_rush":{"key":"1","id":"silver_rush","name":"은빛 관통","mode":"front","beats":[12],"frames":24,"reach":170,"lane":42,"damage":1.22,"motion":{"forward":142,"depth":0,"height":0},"color":12578559,"fx":"streak","texture":"blade","trigger":"free","power":1,"phase":{"prepareFrame":1,"releaseFrames":[12],"followFrame":18,"weight":1}},"iron_wedge":{"key":"2","id":"iron_wedge","name":"철심 쐐기","mode":"front","beats":[18],"frames":29,"reach":340,"lane":29,"damage":1.55,"motion":{"forward":8,"depth":0,"height":0},"color":16760707,"fx":"wedge","texture":"metal","trigger":"free","power":2,"phase":{"prepareFrame":1,"releaseFrames":[18],"followFrame":24,"weight":2}},"crescent_cast":{"key":"3","id":"crescent_cast","name":"초승달 투척","mode":"shot","beats":[6],"frames":31,"reach":590,"lane":40,"damage":1.16,"motion":{"forward":0,"depth":0,"height":0},"color":7588863,"fx":"moon","texture":"air","trigger":"free","power":1,"phase":{"prepareFrame":1,"releaseFrames":[6],"followFrame":12,"weight":1}},"return_moon":{"key":"4","id":"return_moon","name":"돌아오는 반월","mode":"return","beats":[6],"frames":44,"reach":498,"lane":50,"damage":1.08,"motion":{"forward":0,"depth":0,"height":0},"color":12885247,"fx":"echo","texture":"glass","trigger":"free","power":2,"phase":{"prepareFrame":1,"releaseFrames":[6],"followFrame":12,"weight":2}},"fault_seal":{"key":"5","id":"fault_seal","name":"지맥 낙인","mode":"mark","beats":[29],"frames":37,"reach":185,"lane":54,"damage":1.64,"motion":{"forward":0,"depth":0,"height":0},"color":16751701,"fx":"fault","texture":"stone","trigger":"free","power":3,"phase":{"prepareFrame":1,"releaseFrames":[29],"followFrame":35,"weight":3}},"cross_step":{"key":"6","id":"cross_step","name":"사선 섬광","mode":"front","beats":[16],"frames":26,"reach":234,"lane":42,"damage":1.33,"motion":{"forward":96,"depth":68,"height":0},"color":9109460,"fx":"diagonal","texture":"cloth","trigger":"free","power":2,"phase":{"prepareFrame":1,"releaseFrames":[16],"followFrame":22,"weight":2}},"sky_split":{"key":"7","id":"sky_split","name":"하늘 가르기","mode":"rise","beats":[14],"frames":31,"reach":228,"lane":57,"damage":1.42,"motion":{"forward":77,"depth":0,"height":128},"color":10284287,"fx":"rise","texture":"wind","trigger":"free","power":2,"phase":{"prepareFrame":1,"releaseFrames":[14],"followFrame":20,"weight":2}},"falling_star":{"key":"8","id":"falling_star","name":"유성 낙하","mode":"ground","beats":[31],"frames":42,"reach":172,"lane":67,"damage":1.98,"motion":{"forward":136,"depth":0,"height":176},"color":16757343,"fx":"meteor","texture":"stone","trigger":"free","power":3,"phase":{"prepareFrame":1,"releaseFrames":[31],"followFrame":37,"weight":3}},"gate_answer":{"key":"9","id":"gate_answer","name":"수문의 응답","mode":"front","beats":[12],"frames":25,"reach":305,"lane":50,"damage":1.77,"motion":{"forward":108,"depth":0,"height":0},"color":16768397,"fx":"fountain","texture":"metal","trigger":"parry","power":3,"phase":{"prepareFrame":1,"releaseFrames":[12],"followFrame":18,"weight":3}},"afterimage_turn":{"key":"0","id":"afterimage_turn","name":"잔영 역습","mode":"front","beats":[17],"frames":31,"reach":258,"lane":53,"damage":1.49,"motion":{"forward":202,"depth":0,"height":0},"color":7926783,"fx":"afterimage","texture":"cloth","trigger":"perfect_dodge","power":2,"phase":{"prepareFrame":1,"releaseFrames":[17],"followFrame":23,"weight":2}},"chain_lock":{"key":"-","id":"chain_lock","name":"봉쇄 사슬","mode":"pulse","beats":[13,28],"frames":38,"reach":286,"lane":69,"damage":1.07,"motion":{"forward":0,"depth":0,"height":0},"color":13676031,"fx":"chain","texture":"metal","trigger":"free","power":3,"phase":{"prepareFrame":1,"releaseFrames":[13,28],"followFrame":34,"weight":3}},"dawn_break":{"key":"=","id":"dawn_break","name":"새벽 파쇄","mode":"mark","beats":[34],"frames":47,"reach":235,"lane":85,"damage":3.05,"motion":{"forward":32,"depth":0,"height":0},"color":16770211,"fx":"nova","texture":"stone","trigger":"free","power":4,"phase":{"prepareFrame":1,"releaseFrames":[34],"followFrame":40,"weight":4}},"wheel_impact":{"key":"v","id":"wheel_impact","name":"회전 내려찍기","mode":"ground","beats":[29],"frames":43,"reach":164,"lane":65,"damage":1.92,"motion":{"forward":64,"depth":0,"height":128},"color":15972453,"fx":"wheel","texture":"metal","trigger":"free","power":3,"phase":{"prepareFrame":1,"releaseFrames":[29],"weight":3},"poseSource":"Kael Action Pack v1 / kaelSpin. J 3타와 같은 회전 동작의 별도 바로가기이며, 이 슬롯은 29F 타격이다.","audioSource":"기존 공중 회전 내려찍기 콤보 3타의 다층 전·중·후 원음"}};
(function(){
const P=G.Game.prototype;
const ease=p=>p*p*(3-2*p);
P.enableDuelLab=function(){this.kaelRemaster=true;this.duelLab={active:null,log:[],serial:0,queue:null,next:0,finish:false};return this.duelLab;};
P._remasterCue=function(key,phase,x,gain=1){
 if(!this.kaelRemaster||this.kael?.char?.key!=='kael')return false;
 const pan=G.clamp((x/1280-.5)*.68,-.42,.42);
 const id=key+(['guard','parry','dodge','counter'].includes(key)?'_refined':'')+phase;if(!G.CombatCueData[id])return false;
 if(!G.Sfx.combatCue(id,{pan,gain}))return false;
 (this.remasterLog ||= []).push({key,phase,time:+this.time.toFixed(4),x,layers:G.CombatCueData[id].layers.length,gain});
 if(this.remasterLog.length>1500)this.remasterLog.shift();
 return true;
};
P._remasterContact=function(key,x,gain=1,tail=.095){
 if(!this._remasterCue(key,'',x,gain))return false;
 const owner=this.kael;this.after(tail,()=>{
  if(this.kael===owner&&['boss','wave','bossIntro','victory'].includes(this.phase))
    this._remasterCue(key,'_tail',x,gain*.78);
 });
 return true;
};
G.TrialGateCollapse={"schemaVersion":1,"id":"arcanon_gate_nova","label":"성문 붕괴","input":"X (카엘 보스전, 궁극기 재사용 대기 공유)","frames":{"wind":7,"impact":32},"hitbox":{"reach":640,"lane":80,"frontOnly":true},"damageScale":14,"vfx":{"initialColor":"0xb58cff","coreColor":"0xffeee1","groundColor":"0xff844f"}};
G.KaelWaveSkills=Object.freeze(['silver_rush','crescent_cast','sky_split','falling_star','wheel_impact']);
for (const phase of ['_wind','','_tail']) {
  if(G.CombatCueData?.['combo_3'+phase])G.CombatCueData['wheel_impact'+phase]=G.CombatCueData['combo_3'+phase];
}
P._kaelSkillEnemies=function(){
  return this.phase==='wave'?this.enemies.filter(e=>e.alive&&!e.dying):this.boss?.alive&&!this.boss.dying?[this.boss]:[];
};
P.queueKaelSkill=function(id){
 const l=this.duelLab,h=this.kael;
 if(!l||this.paused||!['boss','wave'].includes(this.phase)||h.char?.key!=='kael'||!this._kaelSkillEnemies().length)return false;
 if(this.phase==='wave'&&!G.KaelWaveSkills.includes(id))return false;
 if(l.queue&&l.queue.until>=this.time)return false;
 const s=Object.hasOwn(G.DuelSkills,id)?G.DuelSkills[id]:null;
 if(!s&&id!=='gate_collapse')return false;
 l.queue={id,until:this.time+.34};
 return true;
};
P._kaelFinisherPoll=function(){
 const l=this.duelLab;
 if(l?.queue?.id==='gate_collapse'){
   if(l.queue.until<this.time){l.queue=null;return;}
   if(!this.paused&&this.kael.char?.key==='kael'&&this._gateNova(this.kael,G.TrialGateCollapse))l.queue=null;
 }
};
P._duelStart=function(s,mx,my){
 const h=this.kael,l=this.duelLab;
 const airLink=s && ['wheel_impact','falling_star','sky_split'].includes(s.id);
 if(!s||!l||l.active||this._kaelUltLocked()||this.kaelSkillActive>0||!['boss','wave'].includes(this.phase)||!this._kaelSkillEnemies().length||(l.next||0)>this.time||h.char?.key!=='kael'||h.hp<=0||h.hurtT>.06||
    !['idle','move'].includes(h.state)||(!airLink&&h.z>10)||h._guard)return false;
 const req={parry:'gate_riposte',perfect_dodge:'low_tide'}[s.trigger];
 if(req && !(h._profileWindow?.id===req && h._profileWindow.till>=this.time))return false;
 if(req)h._profileWindow=null;
 const f=Math.abs(mx)>.25?Math.sign(mx):h.facing||1;
 const b=this._kaelSkillEnemies().filter(e=>(e.x-h.x)*f>=0).sort((a,b)=>Math.hypot(a.x-h.x,a.y-h.y)-Math.hypot(b.x-h.x,b.y-h.y))[0];
 h.facing=f;
 const depthMove=Math.abs(my)>.1?Math.sign(my)*s.motion.depth:G.clamp((b?.y??h.y)-h.y,-s.motion.depth,s.motion.depth);
 const markX=G.clamp(h.x+f*Math.min(380,Math.max(105,b?(b.x-h.x)*f:230)),130,1145);
 const markY=G.clamp(h.y+G.clamp((b?.y??h.y)-h.y,-75,75),510,655);
 l.next=this.time+Math.max(s.frames/60, [.0,.62,.78,1.08,1.38][s.power]);
 const a=l.active={s,t:0,x:h.x,y:h.y,z0:Math.max(0,h.z||0),f,depthMove,xMark:markX,yMark:markY,
   seen:new Set(),checked:new Set(),prevX:h.x+38*f,pFx:null,uid:++l.serial};
 h.state='duelSkill';h.stateT=0;h.vx=h.vy=h.vz=0;h.weaponGlow.alpha=.9;
 h._duelPose=s.fx;
 this.showPrompt(s.name,s.color,.68);
 l.log.push({type:'start',id:s.id,uid:a.uid,time:+this.time.toFixed(4),gate:s.trigger,cue:s.id+'_wind',tier:s.power});
 if(['mark','ground','pulse'].includes(s.mode)){
   const x=s.mode==='mark'?markX:s.mode==='pulse'?h.x:G.clamp(h.x+f*s.motion.forward,120,1040);
   const y=s.mode==='mark'?markY:h.y;
   this.fx.rune(x,y-5,s.color, s.mode==='pulse'?83:s.reach*.69,.50);
 }
 const breathPan=(h.x/1280-.5)*.5;
 this._remasterCue(s.id,'_wind',h.x,.86+.055*s.power);
 this.fx.ring(h.x+h.facing*42,h.y-5,s.color,38+s.power*17,Math.max(.12,s.beats[0]/60),s.power>=3?3:2,.42);
 if(s.power>=3)this.fx.ring(h.x+h.facing*42,h.y-5,s.color,56+s.power*17,.28,2,.44);
 return true;
};
P._duelTargets=function(){return [...this.enemies,this.boss].filter(e=>e&&e.alive&&!e.dying);};
P._duelContact=function(a,e,sub,x,y){
 const l=this.duelLab,s=a.s,h=this.kael;
 const key=e===this.boss?'boss':e;
 if(!a.targetsByBeat)a.targetsByBeat=new Map();
 if(!a.targetsByBeat.has(sub))a.targetsByBeat.set(sub,new Set());
 const targets=a.targetsByBeat.get(sub);
 if(targets.has(key))return;
 targets.add(key);
 a.seen.add(sub);
 const hp=e.hp;
 e.takeDamage(Math.round(h.atk*s.damage),{kb:22,knock:78,dir:a.f,color:s.color,crit:s.fx==='nova'});
 const applied=hp-e.hp;
 if(applied<=0)return;
 this.stats.damage+=applied;this.combo++;this.comboT=2.4;
 this.stats.maxCombo=Math.max(this.stats.maxCombo||0,this.combo);
 const tint=s.color;
 this.fx.hitSpark(x,y,tint,1.02,.18);
 switch(s.fx){
   case 'streak':this.fx.speedLines(x,y,a.f,9,1.35);this.fx.slashStreaks(x,y,0,10,1.25,tint);break;
   case 'wedge':this.fx.impactCross(x,y,{color:tint,angle:0,size:164,dur:.22,glow:.55});break;
   case 'moon':this.fx.slash(x,y,{radius:113,spread:1.35,angle:.85,color:tint,color2:0xffffff,width:12,dur:.20,flip:a.f<0});break;
   case 'echo':this.fx.ring(x,y,tint,sub?118:84,.26,5,.8);this.fx.speedLines(x,y,sub?-a.f:a.f,5,.87);break;
   case 'fault':
     for(let k=-1;k<=1;k++)this.fx.pillar(x+k*43,e.y-7,k?tint:0xfff1ce,k?156:335,k?.26:.36,k?29:70);
     this.fx.debris(x,e.y,12,tint,.84);this.fx.shockRing(x,e.y-6,tint,155,.31);break;
   case 'diagonal':this.fx.slashStreaks(x,y,-Math.PI/4,11,1.12,tint);this.fx.impactCross(x,y,{color:tint,angle:-.65,size:130,dur:.18});break;
   case 'rise':this.fx.sparkBurst(x,y,tint,17,510,-Math.PI/2,{tex:'spark',spread:.45});break;
   case 'wheel':
     this.fx.slash(x,y,{radius:132,spread:1.62,angle:1.20,width:17,color:tint,color2:0xe7fbff,dur:.19,flip:a.f<0});
     this.fx.impactCross(x,y,{color:0xffefbf,angle:1.13,size:172,dur:.22,glow:.67});
     this.fx.groundBurst(x,e.y);this.fx.shockRing(x,e.y-5,tint,188,.31);this.fx.debris(x,e.y,9,tint,.92);
     break;
   case 'meteor':this.fx.groundBurst(x,e.y);this.fx.shockRing(x,e.y-6,tint,220,.36);this.fx.debris(x,e.y,12,tint,1.1);break;
   case 'fountain':this.fx.impactCross(x,y,{color:tint,angle:-.70,size:185,dur:.25,glow:.7});this.fx.pillar(x,e.y,tint,320,.35,59);break;
   case 'afterimage':this.fx.slash(x,y,{radius:176,spread:.9,angle:.14,color:tint,color2:0xffffff,width:15,dur:.21,flip:a.f<0});this.fx.speedLines(x,y,-a.f,8,1.25);break;
   case 'chain':
     this.fx.ring(x,y,tint,95+sub*48,.31,7,.56);
     this.fx.sparkBurst(x,y,tint,12,290,sub?0:Math.PI,{tex:'spark',spread:1.4});
     for(let k=0;k<4;k++){
       const ang=(k+.5)*Math.PI/2, dx=Math.cos(ang)*(sub?79:53),dy=Math.sin(ang)*(sub?52:34);
       this.fx.impactCross(x+dx,y+dy,{color:tint,angle:ang,size:57+sub*15,dur:.21+.027*k,glow:.51});
     }break;
   case 'nova':
     this.fx.pillar(x,e.y-8,0xff9e55,640,.59,188);
     this.fx.pillar(x,e.y-8,0xfff4cd,585,.32,56);
     this.fx.ring(x,e.y-8,0xff9870,470,.6,10,.51);
     this.fx.shockRing(x,e.y-8,0xffe7b5,392,.44);
     this.fx.sparkBurst(x,e.y-80,0xffd08f,31,660,-Math.PI/2,{tex:'spark',spread:2.10});
     this.fx.groundBurst(x,e.y);this.fx.debris(x,e.y-6,24,tint,1.4);
     this.fx.impactCross(x,y,{color:0xfff3de,size:240,angle:.52,dur:.34,glow:.75});
     this.scene.contactPush?.(x,y,.12,.39);break;
 }
 const pan=(x/1280-.5)*.52;
 const played=this._remasterCue(s.id,'',x,(.74+.085*s.power)*(sub?.86:1));
 const delay=[0,.043,.066,.096,.125][s.power];
 this.after(delay,()=>{
   if(!['wave','boss','victory','defeat'].includes(this.phase))return;
   this._remasterCue(s.id,'_tail',x,.55+.105*s.power);
   const floor=s.fx==='meteor'||s.fx==='nova'||s.fx==='fault';
   const yy=floor?e.y-5:y+12;
   if(s.power>=2)this.fx.ring(x,yy,tint,36+s.power*22,.15+s.power*.055,2+s.power*.5,floor?.46:.84);
   if(s.power>=3)this.fx.debris(x,yy,3+s.power,tint,.5+s.power*.1);
   if(s.power===4)this.fx.shockRing(x,e.y-6,0xffb987,210,.37);
   l.log.push({type:'tail',id:s.id,uid:a.uid,beat:sub,at:+this.time.toFixed(4),cue:s.id+'_tail',position:[x,yy]});
 });
 this._feel('duel-'+s.id,{stop:s.fx==='nova'?.083:s.fx==='meteor'?.05:.024,shake:s.fx==='nova'?18:7,shakeDur:.19,dir:a.f,dirY:s.fx==='meteor'?.8:.18});
 l.log.push({type:'contact',id:s.id,uid:a.uid,beat:sub,target:e===this.boss?'boss':'mob',t:+this.time.toFixed(4),hpBefore:hp,hpAfter:e.hp,damage:applied,
    hit:[+x.toFixed(2),+y.toFixed(2)],effect:[+x.toFixed(2),+y.toFixed(2)],cue:s.id,cueRouted:!!played});
};
P._duelAdvance=function(dt,mx,my){
 const l=this.duelLab,h=this.kael;if(!l)return;
 if(l.log.length>650)l.log.splice(0,l.log.length-650);
 if(!['boss','wave'].includes(this.phase)||h.state==='dead'){
  l.active?.pFx?.destroy();l.active=null;l.queue=null;
  if(h.state==='duelSkill'){h.z=h.vz=0;h.state='idle';h._duelPose=null;h.weaponGlow.alpha=0;}
  return;
 }
 if(l.queue&&!l.active){if(l.queue.until<this.time){l.queue=null;}
 else if(l.queue.id!=='gate_collapse'&&this._duelStart(G.DuelSkills[l.queue.id],l.queue.aim??mx,my))l.queue=null;}
 const a=l.active;if(!a)return;
 if(h.state!=='duelSkill'||h.hurtT>.17){if(a.pFx){a.pFx.destroy();a.pFx=null;}l.active=null;h._duelPose=null;if(h.state==='duelSkill'){h.state='idle';h.z=h.vz=0;h.weaponGlow.alpha=0;}return;}
 const s=a.s, prev=a.t;a.t+=dt*60;
 h.stateT=a.t/60;const k=G.clamp(a.t/s.frames,0,1);
 const stopAt=s.mode==='ground'?s.beats[0]:s.mode==='front'?s.beats[0]:s.frames;
 const p=ease(G.clamp(a.t/stopAt,0,1));
 let dest=a.x+a.f*s.motion.forward*p;
 // A thrust stops short of the defender; only the dedicated evasive move can pass it.
 if(this.boss?.alive&&(this.boss.x-a.x)*a.f>0&&Math.abs(h.y-this.boss.y)<38) {
   const can=a.f*(this.boss.x-a.x)-76;
   dest=a.x+a.f*Math.min(Math.max(0,can),s.motion.forward*p);
 }
 h.x=G.clamp(dest,120,1040); h.y=G.clamp(a.y+p*a.depthMove,498,660);
 const airP=G.clamp(a.t/(s.mode==='ground'?s.beats[0]:s.frames),0,1);
 h.z=Math.max(s.motion.height*Math.sin(Math.PI*airP),a.z0*(1-airP));if(h.z<.05)h.z=0;
 const release=s.beats[0];
 const poseContact=s.fx==='wheel'?.75:.63;
 h._duelPhase=a.t<release ? poseContact*G.clamp(a.t/release,0,1) : poseContact+(1-poseContact)*G.clamp((a.t-release)/(s.frames-release),0,1);
 if(!a.checked.has('trail')&&a.t>=4){
   a.checked.add('trail');
   if(['streak','diagonal','afterimage','wheel'].includes(s.fx)){h.ghost(s.color,.52,.22);this.fx.speedLines(h.x,h.centerY,a.f,7,1.1);}
 }
 if(s.mode==='shot'||s.mode==='return'){
   if(a.t>=s.beats[0]){
    const q=G.clamp((a.t-s.beats[0])/(s.frames-s.beats[0]-3),0,1);
    const returning=s.mode==='return'&&q>=.5, z=s.mode==='return'?1-Math.abs(1-2*q):q;
    const x=a.x+a.f*(40+s.reach*z), y=a.y-154-Math.sin(z*Math.PI)*42;
    if(!a.pFx){a.pFx=new PIXI.Graphics();this.fx.layer.addChild(a.pFx);}
    a.pFx.clear().moveTo(x-46*a.f,y+19).quadraticCurveTo(x+16*a.f,y-43,x+5*a.f,y+15)
      .stroke({color:s.color,width:9,alpha:.82});
    a.pFx.circle(x,y,5).fill({color:0xffffff,alpha:.96});
    for(const e of this._duelTargets()){
      if(Math.abs(e.y-a.y)<=s.lane&&e.x>=Math.min(x,a.prevX)-32&&e.x<=Math.max(x,a.prevX)+32){
        this._duelContact(a,e,returning?1:0,e.x,G.clamp(y,e.y-(e.baseH||360)*.82,e.y-38));
      }
    }
    a.prevX=x;
   }
 }else for(const [i,beat] of s.beats.entries()){
   if(!(prev<beat&&a.t>=beat))continue;
   let px=s.mode==='mark'?a.xMark:h.x,py=s.mode==='mark'?a.yMark:h.y;
   if(s.mode==='pulse'){
     this.fx.ring(px,py-4,s.color,125+i*145,.28,6,.45);
   }
   if(['front','rise'].includes(s.mode)){
     const fy=h.y-137-h.z*.56;
     this.fx.slash(h.x+a.f*Math.min(s.reach*.47,139),fy,{radius:Math.min(170,s.reach*.75),spread:s.mode==='rise'?1.24:.76,angle:s.mode==='rise'?-1.12:.13,color:s.color,color2:0xffffff,width:13,flip:a.f<0,dur:.15});
   }
   for(const e of this._duelTargets()){
     let r=s.reach;
     if(s.mode==='pulse')r=i? s.reach: s.reach*.64;
     const inside=['ground','mark','pulse'].includes(s.mode)
       ? Math.abs(e.x-px)<=r && Math.abs(e.y-py)<=s.lane
       : G.inFront(px,e.x,a.f,r)&&G.inLane(e.y,py,s.lane);
     if(inside)this._duelContact(a,e,i,e.x,s.mode==='ground'?e.y-48:e.centerY);
   }
 }
 if(k>=1){
   if(a.pFx){a.pFx.destroy();a.pFx=null;}
   if(!a.seen.size)l.log.push({type:'miss',id:s.id,uid:a.uid,time:+this.time.toFixed(4)});
   h.z=h.vz=0;h.state='idle';h.stateT=0;h._duelPose=null;h.weaponGlow.alpha=0;l.active=null;
 }
};
})();

/* 기존 84937 전투 경공 모듈 */
G.ParkourSpec={
  "schemaVersion": 1,
  "mode": "combat",
  "wall": {"left": 120, "right": 1040, "zone": 36, "minHeight": 36, "maxHeight": 260, "duration": 0.23, "horizontalSpeed": 405, "liftVelocity": 810},
  "dash": {"minHeight": 30, "duration": 0.25, "horizontalSpeed": 930, "depthSpeed": 128, "maxUpwardSpeed": 225, "trailGap": 0.051, "minimumClearance": 120},
  "strike": {"wind": 0.07, "hit": 0.175, "end": 0.36, "cancelFrom": 0.235, "reach": 170, "lane": 44, "upperTolerance": 54, "lowerTolerance": 44, "damage": 1.7}
};
(function(P,c){
 const PH=new Set(['wave','boss']);
 const can=g=>g.kaelParkour&&PH.has(g.phase)&&g.kael?.char?.key==='kael';
 const stable=h=>h&&(h.state==='idle'||h.state==='move')&&h.hurtT<=.001&&!h._guard;
 const ease=t=>1-(1-t)*(1-t);
 P._parkRecord=function(action,more={}){
  const h=this.kael;
  (this.parkourLog ||= []).push({action,t:+this.time.toFixed(4),x:+h.x.toFixed(2),y:+h.y.toFixed(2),z:+h.z.toFixed(2),...more});
  if(this.parkourLog.length>100)this.parkourLog.shift();
 };
 P._parkJump=function(mx){
  if(!can(this)||!stable(this.kael)||this.duelLab?.active)return false;
  const h=this.kael,w=c.wall;
  if(h._parkWallUsed||h.z<w.minHeight||h.z>w.maxHeight)return false;
  const side=h.x<=w.left+w.zone?-1:h.x>=w.right-w.zone?1:0;
  if(!side||(Math.abs(mx)>.18&&Math.sign(mx)!==side))return false;
  h._parkWallUsed=true;h.vz=w.liftVelocity;h.vx=h.vy=0;h.facing=-side;
  h._parkFx={kind:'wall',t:0,dir:-side,dy:0,trail:0};
  const y=h.y-h.z-9,x=side<0?w.left-10:w.right+10;
  this.fx.sparkBurst(x,y,0xffc184,12,410,-Math.PI/2,{tex:'spark',spread:.78});
  this.fx.ring(x,y,0xffd5a7,65,.22,3,.52);
  this.fx.slashStreaks(x,y,-Math.PI/2,6,1.0,0xffbd7a);
  this.showPrompt('벽 딛기',0xffcc96,.68);
  G.Sfx.step(.95);this._parkRecord('wall',{side});return true;
 };
 P._parkDash=function(mx,my){
  if(!can(this)||this.duelLab?.active)return false;
  const h=this.kael,d=c.dash;
  if(h.z<d.minHeight)return false;
  if(!stable(h)||h._parkDashUsed)return true;
  const dir=Math.abs(mx)>.12?Math.sign(mx):h.facing||1;
  h._parkDashUsed=true;h.vx=h.vy=0;h.facing=dir;
  h.vz=Math.max(-180,Math.min(d.maxUpwardSpeed,h.vz));
  h._parkFx={kind:'dash',t:0,dir,dy:my,trail:0};
  h.ghost(0xcaf6ff,.56,.21);
  this.fx.ring(h.x,h.centerY-h.z,0xa5edf9,121,.27,3,.67);
  this.showPrompt('공중 질주',0xbdefff,.55);
  G.Sfx.slash(.91);this._parkRecord('dash',{dir});return true;
 };
 P._parkAttack=function(){
  if(!can(this)||!stable(this.kael)||this.duelLab?.active||this._kaelUltLocked()||this.kaelSkillActive>0)return false;
  const h=this.kael,w=c.strike;
  if(!h._parkDashUsed||h._parkStrikeUsed||h.z<40)return false;
  const d=h._parkFx?.dir||h.facing||1;
  if(!h.attack(0))return false;
  h._parkStrikeUsed=true;h._parkStrike={dir:d};
  h._parkFx=null;h.facing=d;h.vz=-Math.min(715,Math.max(128,h.z*1.8));
  h.atkCfg={...h.atkCfg,hit:w.hit,dur:w.end,wind:w.wind,cancelFrom:w.cancelFrom,lunge:0,advance:0};
  this.comboStep=1;this.comboWindow=.94;this.atkCD=w.end*.53;this.attackBuffer=0;
  this.showPrompt('낙성 추격',0xffe4b5,.58);
  this._parkRecord('strike');return true;
 };
 P._parkTick=function(dt){
  const h=this.kael;if(!h)return;
  if(!can(this)||h.state==='dead'||h.hurtT>.001){
   h._parkFx=null;h._parkStrike=null;return;
  }
  if(h.z<=.001&&h.vz<=0){
   if(h._parkDashUsed||h._parkWallUsed){
    this._parkRecord('land');
    this.fx.dust(h.x,h.y,h.facing,1.35);
   }
   h._parkFx=null;h._parkWallUsed=h._parkDashUsed=h._parkStrikeUsed=false;return;
  }
  const a=h._parkFx;if(!a)return;
  const d=a.kind==='wall'?c.wall:c.dash;
  const before=Math.min(1,a.t/d.duration);
  a.t+=dt;
  const after=Math.min(1,a.t/d.duration);
  let step=d.horizontalSpeed*d.duration*(ease(after)-ease(before));
  // Clamp to the physically closest opponent in this lane unless feet actually clear its body.
  for(const e of [...this.enemies,this.boss]){
   if(!e?.alive||e.dying||Math.abs(e.y-h.y)>40||h.z>=Math.max(95,e.y-e.centerY)*1.42)continue;
   const gap=(e.x-h.x)*a.dir, clearance=e===this.boss?c.dash.minimumClearance:60;
   if(gap>=0)step=Math.min(step,Math.max(0,gap-clearance));
  }
  h.x=G.clamp(h.x+a.dir*step,c.wall.left,c.wall.right);
  h.y=G.clamp(h.y+a.dy*(d.depthSpeed||0)*dt,492,664);
  a.trail-=dt;
  if(a.trail<=0){a.trail+=c.dash.trailGap;
   h.ghost(a.kind==='wall'?0xffe0ba:0xb7edff,.42,.23);
   if(a.kind==='dash')this.fx.speedLines(h.x-20*a.dir,h.centerY-h.z,a.dir,5,1.1);
  }
  if(after>=1)h._parkFx=null;
 };
 P._parkHit=function(h){
  const spec=c.strike,f=h._parkStrike.dir;
  h._parkStrike=null;
  const px=h.x+67*f, py=h.centerY-h.z+31;
  this.fx.slash(px,py,{radius:152,spread:1.16,angle:.91,width:17,color:0x83cdff,color2:0xffda9c,edge:0xfff2c5,dur:.22,flip:f<0});
  let hits=0;
  for(const e of [...this.enemies,this.boss]){
   if(!e?.alive||e.dying||!G.inFront(h.x,e.x,f,spec.reach)||!G.inLane(e.y,h.y,spec.lane))continue;
   // A blade crossing the air above the target never applies ground damage.
   const targetH=e.y-e.centerY;
   if(py<e.centerY-targetH*.60-spec.upperTolerance||py>e.y+spec.lowerTolerance)continue;
   const before=e.hp,tx=e.x,ty=G.clamp(py,e.centerY-targetH*.6,e.y-12);
   e.takeDamage(Math.round(h.atk*spec.damage),{kb:19,dir:f,color:0xc5e9ff});
   if(before<=e.hp)continue;
   this.stats.damage+=before-e.hp;this._coopGain(G.COOP.hitGain);hits++;
   this.fx.impactCross(tx,ty,{color:0xd6edff,angle:.78,size:167,dur:.22,glow:.60});
   this.fx.sparkBurst(tx,ty,0xffd69f,18,515,-.15,{tex:'spark',spread:1.2});
   this.fx.burst(tx,ty,{color:0xa1daff,core:0xffffff,rays:11,length:113,width:7,dur:.17});
   this.scene.contactPush?.(tx,ty,.081,.29);
   this._parkRecord('contact',{damage:before-e.hp,hit:[tx,ty],effect:[tx,ty]});
  }
  if(hits){
   this.combo+=hits;this.comboT=2.45;this.stats.maxCombo=Math.max(this.stats.maxCombo,this.combo);
   this._feel('parkour-strike',{stop:.055,shake:8,shakeDur:.14,punch:.023,dir:f,dirY:.50});
   G.Sfx.hit(true);
  }else this._parkRecord('miss');
 };
})(G.Game.prototype,G.ParkourSpec);
