/* hud.js : 모바일 가로 HUD — 애니 판타지 프레임 (초상화/HP·MP, 지역·타이머·미니맵, 스킬 버튼, AUTO)
 * Step 23 — 성문 석조·황동 톤 UI 자산을 실제 HUD 에 물렸다.
 *   · 플레이어 체력바 틀(hp_bar_frame_b) · 보스 체력바는 Step 31 대에 단계별 빈 틀(boss_empty_1/2/3)로 간다
 *     (통짜 틀 uiBossFrame 키는 쓰는 곳이 없어 Step 31 에서 걷어냈다)
 *   · 카엘 스킬 버튼(사용 가능/재사용 대기) · 자동전투 토글(켜짐/꺼짐)
 * Step 24 — 전투·이동 버튼 그림 10종(5쌍)을 물렸다.
 *   · 기본 공격(J)·점프(Space) — 실제 입력 동안 눌림 그림, 떼면 기본 그림
 *   · 회피(Shift) — 실제 쿨타임과 연동 (사용 가능 ↔ 재사용 대기)
 *   · 좌우 이동(◀/▶ · A/D) — 아치형 석조 버튼, 누르고 있는 동안 눌림 그림 + 실제 이동
 * Step 25 — 물약 버튼 그림(가득/소진)+수량 배지, 스킬2 준비/대기 배지, 정밀 회피 타이밍 표식.
 *   · 물약(Q) — 보유 수량이 0이면 빈 병, 남아 있으면 가득 찬 병 (수치는 배지 판 위에)
 *   · 스킬2(L) — 쿨타임 0 = 섬광 배지, 쿨타임 중 = 모래시계 배지 (모서리에 작게)
 *   · 정밀 회피 — 보스 '암흑의 심판' 반격 창(perfectWindow)에 장화 위에 괄호 표식
 * 원본 PNG 는 tools_sd/prep_ui_assets.py 가 WebP 사본으로 만들어 두고, 게임은 사본만 읽는다. */
(function () {
  const C = {
    plate: 0x0a1424,
    plate2: 0x102238,
    edge: 0x9fd0ff,
    gold: 0xe8c27a,
    goldDim: 0x8a6f3e,
    txt: 0xeaf4ff,
    sub: 0x9fc0e0,
    hp: 0x46e07a,
    hpTop: 0xc8ffe0,
    hpDark: 0x08251a,
    mp: 0x46a8ff,
    mpDark: 0x081c33,
    red: 0xe23a4a,
  };

  /* Step 23 — 원본 PNG 픽셀 기준 정규화 좌표 (assets/ui/*.png)
     hp_bar_frame_b.png   2172×724 · 안쪽 트랙 = x 453..2003, y 347..475
     보스 틀은 세로 화면에서 투구 장식을 덜어내고 바 트랙만 남긴다(0.36 아래 크롭).
     Step 26 — 보스 체력바를 A안(틀+코드 채움)에서 B안 3층(빈 틀·붉은 잔량 필·저체력 사선)으로 교체.
       빈 틀 원본 2172×724 의 실제 그림 영역 = x 24..2166, y 99..610 · 안쪽 트랙 = x 373..2095, y 321..414
       붉은 필 원본 1774×887 의 실제 붉은 영역 = x 24..1749, y 409..477 (가로만 크롭해 HP% 1:1) */
  const UI = {
    hpHole: { x: 453 / 2172, w: (2003 - 453) / 2172, y: 347 / 724, h: (475 - 347) / 724 },
    bossSrc: { x0: 24, y0: 99, x1: 2166, y1: 610 },
    bossTrack: { x0: 373, y0: 321, x1: 2095, y1: 414 },
    bossFill: { x0: 24, y0: 409, x1: 1749, y1: 477 },
    hpFrameW: 400,          // 플레이어 체력바 틀 (3:1 고정비)
    bossFrameW: 520,        // 보스 체력바 틀 (빈 틀 그림 영역 기준)
    /* Step 28 — 세로 화면 보스 바: 뿔기사 투구·붉은 깃발 장식을 덜고 바 트랙만 쓴다.
       세로에서는 월드 띠 아래 여백이 43px 뿐이라, 장식까지 있는 511px 높이 틀은 띠 아래끝(지면)에 걸친다.
       원본 2172×724 기준 크롭: 왼쪽 기둥 끝(320)부터 오른쪽 성벽 끝(2166), 위 테두리(300)~아래 테두리(470). */
    bossPortrait: { x0: 320, y0: 300, x1: 2166, y1: 470 },
    /* Step 31 — 단계별 빈 틀(Ⅰ·Ⅱ·Ⅲ)은 공통 크롭(2142×462)으로 정규화해 두었다.
       세 장의 게이지 홈이 같은 좌표(370..2005 × 199..339)라 단계가 바뀌면 그림만 갈아 끼우면 된다.
       세로 화면은 성문 탑·깃발을 덜고 바 트랙만 남긴다. */
    bossSrcStaged: { x0: 0, y0: 0, x1: 2142, y1: 462 },
    bossTrackStaged: { x0: 370, y0: 199, x1: 2005, y1: 339 },
    bossPortraitStaged: { x0: 352, y0: 186, x1: 2016, y1: 362 },
    skillArt: 88,           // 스킬 버튼 그림 지름 (버튼 반지름 41 × 2 + 테두리 여유)
    /* Step 24 — 전투·이동 버튼 그림 지름 (버튼 지름의 약 2.1배 — 금테가 링 밖으로 살짝 나온다) */
    attackArt: 126, jumpArt: 70, dodgeArt: 80, moveArt: 86,
    autoW: 170, autoH: 70,  // 자동전투 토글 — 그림(170×57) + 모드 이름 줄
    /* Step 25 — 물약 물건 그림·배지, 스킬 배지, 정밀 회피 표식 */
    potionArt: 68, potionBadgeW: 42, skillBadge: 32, cueSize: 92,
    /* Step 27 — 회피 성공 표식(640×320 아트) 화면 폭 */
    dodgeFxW: 250,
    /* Step 29 — 점프 회피 안내 표식 화면 크기(가로 315 : 세로 320 아트) */
    cueJumpSize: 104,
  };

  /* 모서리가 잘린 판타지 패널 경로 */
  function plate(g, x, y, w, h, cut = 10, fill = C.plate, alpha = 0.72) {
    const p = [
      x + cut, y, x + w - cut, y, x + w, y + cut, x + w, y + h - cut,
      x + w - cut, y + h, x + cut, y + h, x, y + h - cut, x, y + cut,
    ];
    g.poly(p).fill({ color: fill, alpha });
    return p;
  }

  function outline(g, x, y, w, h, cut, color, alpha, width = 1.4) {
    const p = [
      x + cut, y, x + w - cut, y, x + w, y + cut, x + w, y + h - cut,
      x + w - cut, y + h, x + cut, y + h, x, y + h - cut, x, y + cut,
    ];
    g.poly(p).stroke({ width, color, alpha });
  }

  function diamond(g, x, y, r, color, alpha = 1) {
    g.poly([x, y - r, x + r * 0.72, y, x, y + r, x - r * 0.72, y]).fill({ color, alpha });
  }

  class Hud {
    constructor(app, game) {
      this.app = app;
      this.game = game;
      this.root = new PIXI.Container();
      this.root.zIndex = 100;
      this._textCache = {};
      this.buttons = {
        attack: { x: 1178, y: 602, r: 58, press: 0 },
        skill1: { x: 1070, y: 636, r: 41, press: 0 },
        skill2: { x: 1112, y: 520, r: 41, press: 0 },
        dodge: { x: 990, y: 612, r: 37, press: 0 },
        auto: { x: 1148, y: 440, w: UI.autoW, h: UI.autoH, press: 0 },
        judge: { x: 1000, y: 74, w: 96, h: 30, press: 0 },   // Step 10-2 : 판정 표시 토글
        pause: { x: 1204, y: 30, r: 20, press: 0 },
        mute: { x: 1248, y: 30, r: 20, press: 0 },
        potion: { x: 916, y: 630, r: 32, press: 0 },
        jump: { x: 850, y: 602, r: 32, press: 0 },
        coop: { x: 826, y: 512, r: 40, press: 0 },
        /* Step 24 — 좌우 이동 아치 버튼 (터치로 누르고 있는 동안 그 방향으로 걷는다) */
        moveLeft: { x: 318, y: 648, r: 40, press: 0 },
        moveRight: { x: 410, y: 648, r: 40, press: 0 },
      };
      this.hold = { left: null, right: null };   // 좌우 이동 버튼을 잡고 있는 포인터 id
      this.joy = { active: false, id: null, bx: 150, by: 600, r: 80, kx: 150, ky: 600, vx: 0, vy: 0 };
      this.input = { moveX: 0, moveY: 0, attack: false, skill1: false, skill2: false, dodge: false, auto: false, potion: false, jump: false, coop: false, judge: false };

      /* ---- 좌표계 그룹 (Step 9-1) ----
         가로(1280×720)에서는 모두 항등 변환이라 지금까지와 픽셀 단윈로 같고,
         세로 화면에서는 그룹마다 자리·배율을 따로 주어 화면 픽셀 좌표로 다시 배치한다. */
      this.gStatus = new PIXI.Container();   // 초상·HP/MP 판
      this.gArea = new PIXI.Container();     // 지역명·타이머·일시정지/음소거
      this.gMap = new PIXI.Container();      // 미니맵·구역 진행
      this.gBoss = new PIXI.Container();     // 보스 HP
      this.gJoy = new PIXI.Container();      // 조이스틱
      this.gCombo = new PIXI.Container();
      this.gPrompt = new PIXI.Container();   // 스킬명·구역 배너
      this.gBuff = new PIXI.Container();
      this.gBtn = {};                        // 버튼 하나당 한 그룹 (세로에서 자유롭게 배치)
      this.btnGfx = {};
      this.btnFxGfx = {};
      [this.gStatus, this.gArea, this.gMap, this.gBoss, this.gJoy, this.gCombo, this.gPrompt, this.gBuff]
        .forEach((g) => this.root.addChild(g));
      ['attack', 'skill1', 'skill2', 'dodge', 'jump', 'potion', 'coop', 'auto', 'judge', 'moveLeft', 'moveRight'].forEach((k) => {
        const c = new PIXI.Container();
        this.gBtn[k] = c;
        this.btnFxGfx[k] = new PIXI.Graphics();
        this.btnGfx[k] = new PIXI.Graphics();
        c.addChild(this.btnFxGfx[k], this.btnGfx[k]);
        this.root.addChild(c);
      });
      this.muteG = new PIXI.Graphics();      // 음소거 아이콘 (지역·타이머 그룹에 속한다)
      this.gArea.addChild(this.muteG);

      this.potionLabel = new PIXI.Text({ text: '3', style: G.style({ fontSize: 15, fill: 0xffffff, fontWeight: '900' }) });
      this.potionLabel.anchor.set(0.5);
      this.potionLabel.zIndex = 8;
      this.gBuff.addChild(this.buffG = new PIXI.Graphics());
      this.hpGhost = 1;
      this.mpGhost = 1;
      this.build();
      this._groupify();
      this.mode = 'landscape';
      this.vw = G.W; this.vh = G.H;
      this.relayout('landscape', G.W, G.H);
    }

    /* build() 가 root 에 만든 것들을 좌표계 그룹으로 옮긴다 */
    _groupify() {
      const put = (g, list) => list.forEach((o) => { if (o && o.parent !== g) g.addChild(o); });
      put(this.gStatus, [this.panelG, this.hpFrame, this.bars, this.portraitMask, this.portrait,
        this.nameText, this.classText, this.hpNum, this.mpNum]);
      put(this.gArea, [this.rightG, this.areaText, this.timerText]);
      put(this.gMap, [this.minimapG, this.minimapDots, this.mapLabel]);
      put(this.gBoss, [this.bossFrame, this.bossGhostG, this.bossTrail, this.bossTrailMask, this.bossFill, this.bossSlash, this.bossTicks, this.bossG,
        this.bossName, this.bossHpText, this.bossPhaseText, this.bossPips]);
      put(this.gJoy, [this.joyG]);
      put(this.gPrompt, [this.promptText, this.phaseText]);
      put(this.gCombo, [this.comboText, this.comboSub]);
      put(this.gBtn.potion, [this.potionLabel]);
      put(this.gBtn.coop, [this.coopGlyph, this.coopLabel]);
      put(this.gBtn.auto, [this.autoText, this.autoModeText]);
      const jg = this._textCache['jumpGlyph'];
      if (jg) this.gBtn.jump.addChild(jg);
      Object.keys(this.cdTexts || {}).forEach((k) => {
        if (this.gBtn[k]) this.gBtn[k].addChild(this.cdTexts[k]);
      });
      Object.keys(this.keyTexts || {}).forEach((k) => {
        if (this.gBtn[k]) this.gBtn[k].addChild(this.keyTexts[k]);
      });
      Object.keys(this.readyTexts || {}).forEach((k) => {
        if (this.gBtn[k]) this.gBtn[k].addChild(this.readyTexts[k]);
      });
    }

    _text(key, str, style, parent) {      if (!this._textCache[key]) {
        const t = new PIXI.Text({ text: str, style });
        this._textCache[key] = t;
        parent.addChild(t);
      }
      let t = this._textCache[key];
      if (t.text !== str) t.text = str;
      return t;
    }

    /* Step 23 — 체력바 틀 안쪽 트랙(채움 영역) 좌표. 틀 그림의 구멍 위치를 그대로 쓴다. */
    _hpHole() {
      return {
        x: this.hpFrameX + UI.hpHole.x * UI.hpFrameW,
        y: this.hpFrameY + UI.hpHole.y * this.hpFrameH,
        w: UI.hpHole.w * UI.hpFrameW,
        h: UI.hpHole.h * this.hpFrameH,
      };
    }

    build() {
      const root = this.root;

      // ---- 상·하단 가독성 그라데이션 (화면 크기가 바뀌면 다시 그린다) ----
      this.topGrad = new PIXI.Graphics();
      this.botGrad = new PIXI.Graphics();
      root.addChild(this.topGrad, this.botGrad);
      this._drawGradients(G.W, G.H);

      // ---- 좌상단 상태 패널 ----
      this.panelG = new PIXI.Graphics();
      root.addChild(this.panelG);
      // Step 23 — 낡은 성문 문양 체력바 틀 (원본 3:1 비율 유지, 좌표는 틀 안쪽 트랙으로 잡는다)
      this.hpFrameH = UI.hpFrameW * 724 / 2172;
      this.hpFrameX = 8; this.hpFrameY = 4;
      this.hpFrame = new PIXI.Sprite(G.Assets.tex.uiHpFrame);
      this.hpFrame.width = UI.hpFrameW;
      this.hpFrame.height = this.hpFrameH;
      this.hpFrame.position.set(this.hpFrameX, this.hpFrameY);
      root.addChild(this.hpFrame);
      this.bars = new PIXI.Graphics();
      root.addChild(this.bars);

      this.portraitW = 44; this.portraitH = 52;
      this.portraitX = 26; this.portraitY = 58;
      this.portrait = new PIXI.Sprite(G.Assets.tex.portraitKael);
      this.portrait.width = this.portraitW; this.portrait.height = this.portraitH;
      this.portrait.x = this.portraitX; this.portrait.y = this.portraitY;
      this.portrait.mask = (() => {
        const m = new PIXI.Graphics();
        m.roundRect(this.portraitX, this.portraitY, this.portraitW, this.portraitH, 6).fill({ color: 0xffffff });
        root.addChild(m);
        this.portraitMask = m;
        return m;
      })();
      root.addChild(this.portrait);

      this.nameText = this._text('name', 'Lv.1 카엘', G.style({ fontSize: 17, fill: 0xf2f8ff, fontWeight: '900' }), root);
      this.nameText.x = 96; this.nameText.y = 10;
      this.classText = this._text('class', '성문기사 · GUARDIAN', G.style({ fontSize: 10, fill: 0x9fc0e0, fontWeight: '800', letterSpacing: 1 }), root);
      this.classText.x = 96; this.classText.y = 32;

      this.hpNum = this._text('hpnum', '520/520', G.style({ fontSize: 13, fill: 0xffffff, fontWeight: '900', stroke: { color: 0x073a1c, width: 3.5 } }), root);
      this.mpNum = this._text('mpnum', '100/100', G.style({ fontSize: 10, fill: 0xffffff, fontWeight: '900', stroke: { color: 0x06264a, width: 3 } }), root);

      // ---- 우상단 : 지역명 / 타이머 / 미니맵 ----
      this.rightG = new PIXI.Graphics();
      root.addChild(this.rightG);

      this.areaText = this._text('area', '폐허의 거리', G.style({ fontSize: 17, fill: 0xf2f8ff, fontWeight: '900', letterSpacing: 1 }), root);
      this.areaText.anchor.set(0.5, 0.5);
      this.areaText.x = 966; this.areaText.y = 30;

      this.timerText = this._text('timer', '01:00', G.style({ fontSize: 30, fill: 0xffffff, fontWeight: '900', stroke: { color: 0x061428, width: 5 } }), root);
      this.timerText.anchor.set(0.5, 0.5);
      this.timerText.x = 1108; this.timerText.y = 29;

      this.mapLabel = this._text('maplabel', '폐허 · 1구역', G.style({ fontSize: 11, fill: 0x9fc0e0, fontWeight: '700' }), root);
      this.mapLabel.anchor.set(0, 1);
      this.mapLabel.x = 1094; this.mapLabel.y = 158;

      this.minimapG = new PIXI.Graphics();
      root.addChild(this.minimapG);
      this.minimapDots = new PIXI.Graphics();
      root.addChild(this.minimapDots);

      // ---- 보스 HP ----
      // Step 26 — B안 3층: ① 빈 틀(석조·뿔기사 투구·붉은 깃발) ② 붉은 잔량 필(HP% 1:1 가로 크롭)
      //                        ③ 저체력 경고 사선(HP 35% 아래에서 천천히 깜박)
      this.bossFrame = new PIXI.Sprite(this._bossFrameTex());
      this.bossFrame.visible = false;
      root.addChild(this.bossFrame);
      this.bossGhostG = new PIXI.Graphics();     // 잔상(방금 잃은 체력)
      root.addChild(this.bossGhostG);
      /* Step 29 — 방금 잃은 체력 자리[p..ghost]에만 황동 띠 아트를 남긴다. 붉은 잔량 필 뒤에 깔린다. */
      this.bossTrail = new PIXI.Sprite(G.Assets.tex.uiBossTrail);
      this.bossTrail.visible = false;
      root.addChild(this.bossTrail);
      this.bossTrailMask = new PIXI.Graphics();
      this.bossTrailMask.rect(0, 0, 1, 1).fill({ color: 0xffffff });
      root.addChild(this.bossTrailMask);
      this.bossTrail.mask = this.bossTrailMask;
      this.bossFill = new PIXI.Sprite(G.Assets.tex.uiBossFill);
      this.bossFill.visible = false;
      root.addChild(this.bossFill);
      this.bossMask = new PIXI.Graphics();       // 잔량 필의 오른쪽을 HP% 만큼 잘라낸다
      this.bossMask.rect(0, 0, 1, 1).fill({ color: 0xffffff });
      root.addChild(this.bossMask);
      this.bossFill.mask = this.bossMask;
      this.bossSlash = new PIXI.Sprite(G.Assets.tex.uiBossSlash);  // 저체력 경고 사선 (바 안으로만 보이게 마스크)
      this.bossSlash.visible = false;
      root.addChild(this.bossSlash);
      this.bossSlashMask = new PIXI.Graphics();
      this.bossSlashMask.rect(0, 0, 1, 1).fill({ color: 0xffffff });
      root.addChild(this.bossSlashMask);
      this.bossSlash.mask = this.bossSlashMask;
      this.bossTicks = new PIXI.Graphics();      // 10% 눈금
      root.addChild(this.bossTicks);
      this.bossG = new PIXI.Graphics();
      root.addChild(this.bossG);
      this.bossName = this._text('bossname', '', G.style({ fontSize: 16, fill: 0xffe9ec, fontWeight: '900', letterSpacing: 2, stroke: { color: 0x2a0408, width: 5 } }), root);
      this.bossName.anchor.set(0.5, 0);
      this.bossName.x = 640; this.bossName.y = 138;
      this.bossHpText = this._text('bosshp', '', G.style({ fontSize: 11, fill: 0xffd7dc, fontWeight: '800', stroke: { color: 0x2a0408, width: 3 } }), root);
      this.bossHpText.anchor.set(1, 0.5);
      this.bossHpText.x = 838; this.bossHpText.y = 112;
      // Step 9-2: 보스 페이즈 배지 (P1 / P2 / P3) — 보스 바 왼쪽 위에 단계 점과 함께 붙는다 (Step 19 보강)
      this.bossPhaseText = this._text('bossphase', 'P1', G.style({ fontSize: 18, fill: 0xffe9a8, fontWeight: '900', letterSpacing: 1, stroke: { color: 0x2a0408, width: 4 } }), root);
      this.bossPhaseText.anchor.set(0.5);
      this.bossPhaseText.x = 418;
      this.bossPhaseText.y = 83;
      this.bossPhaseText.alpha = 0;

      // ---- 조이스틱 ----
      this.joyG = new PIXI.Graphics();
      root.addChild(this.joyG);

      // ---- 우하단 버튼 ----
      this.btnG = new PIXI.Graphics();
      root.addChild(this.btnG);
      this.btnFx = new PIXI.Graphics();
      root.addChild(this.btnFx);
      this.cdTexts = {};
      ['skill1', 'skill2', 'dodge'].forEach((k) => {
        this.cdTexts[k] = this._text('cd_' + k, '', G.style({ fontSize: 17, fill: 0xffffff, fontWeight: '900', stroke: { color: 0x001018, width: 4.5 } }), root);
        this.cdTexts[k].anchor.set(0.5);
        this.cdTexts[k].visible = false;
      });
      /* Step 19 — 버튼마다 키 표시판과 '준비' 표시
         쿨타임 중에는 남은 초(카운트 숫자)가, 다 되면 '준비'가 버튼 아래에 뜬다. */
      this.keyTexts = {};
      [['attack', 'J', 0, 38, 14], ['skill1', 'K', 0, 27, 13], ['skill2', 'L', 0, 27, 13],
        ['dodge', 'Shift', 0, 24, 9.5], ['potion', 'Q', 0, 21, 11.5], ['jump', 'Space', 0, 19, 8.5],
        ['moveLeft', 'A', 0, 52, 11], ['moveRight', 'D', 0, 52, 11]]
        .forEach(([key, label, dx, dy, sz]) => {
          const b = this.buttons[key];
          const t = this._text('key_' + key, label, G.style({ fontSize: sz, fontWeight: '900', fill: 0xbfe0ff,
            stroke: { color: 0x001018, width: 3 }, letterSpacing: 0.2 }), root);
          t.anchor.set(0.5);
          t.x = b.x + dx; t.y = b.y + dy;
          t.alpha = 0.86;
          this.keyTexts[key] = t;
        });
      this.readyTexts = {};
      ['skill1', 'skill2', 'dodge'].forEach((k) => {
        const b = this.buttons[k];
        const t = this._text('ready_' + k, '준비', G.style({ fontSize: 10, fontWeight: '900', fill: 0x9fffc0,
          stroke: { color: 0x022a14, width: 3 }, letterSpacing: 0.4 }), root);
        t.anchor.set(0.5);
        t.x = b.x; t.y = b.y + b.r + 9;
        t.visible = false;
        this.readyTexts[k] = t;
      });
      this.autoText = this._text('auto', 'AUTO', G.style({ fontSize: 20, fill: 0xeaf6ff, fontWeight: '900', letterSpacing: 1 }), root);
      this.autoText.anchor.set(0.5);
      this.autoText.visible = false;      // Step 23 — 그림에 "자동 켜짐/꺼짐" 문구가 박혀 있다
      this.autoModeText = this._text('automode', '반격만 수동', G.style({ fontSize: 12.5, fill: 0xa9c9e8, fontWeight: '900', stroke: { color: 0x001018, width: 3 } }), root);
      this.autoModeText.anchor.set(0.5);
      /* Step 23 — 스킬·자동전투 버튼 그림
         스킬: 쿨타임 0 → 사용 가능(검이 빛나는 그림) / 쿨타임 중 → 재사용 대기(모래시계 그림)
         자동: 수동이 아니면 "자동 켜짐" / 수동이면 "자동 꺼짐" */
      this.skillArt = new PIXI.Sprite(G.Assets.tex.uiSkillReady);
      this.skillArt.anchor.set(0.5);
      this.skillArt.visible = false;
      this.gBtn.skill1.addChildAt(this.skillArt, 0);
      this.skillArtKey = '';
      this.skillArtPulse = 0;
      this.autoArt = new PIXI.Sprite(G.Assets.tex.uiAutoOn);
      this.autoArt.anchor.set(0.5);
      this.gBtn.auto.addChildAt(this.autoArt, 0);

      /* Step 24 — 공격·점프·회피·좌우 이동 버튼 그림
         상태 그림(기본/눌림/대기)을 미리 만들어 두고 매 프레임 텍스처만 바꾼다. */
      this.artBtns = {};
      const mkArt = (key, tex, size) => {
        const sp = new PIXI.Sprite(tex);
        sp.anchor.set(0.5);
        sp.visible = false;
        this.gBtn[key].addChildAt(sp, 0);
        this.artBtns[key] = { sprite: sp, size, pulse: 0 };
      };
      mkArt('attack', G.Assets.tex.uiAttackNormal, UI.attackArt);
      mkArt('jump', G.Assets.tex.uiJumpNormal, UI.jumpArt);
      mkArt('dodge', G.Assets.tex.uiDodgeReady, UI.dodgeArt);
      mkArt('moveLeft', G.Assets.tex.uiMoveLeftNormal, UI.moveArt);
      mkArt('moveRight', G.Assets.tex.uiMoveRightNormal, UI.moveArt);
      /* Step 28 — 회피 재사용 대기 표식: 준비 그림(장화)을 어둡게 깔고 그 위에 모래시계만 올린다.
         기존 dodge_btn_cooldown 그림과 겹쳐 그리면 모래시계가 두 개로 보여, 대기 상태는 이 한 가지로 통일했다. */
      this.dodgeMark = new PIXI.Sprite(G.Assets.tex.uiDodgeCoolMark);
      this.dodgeMark.anchor.set(0.5);
      this.dodgeMark.visible = false;
      this.gBtn.dodge.addChild(this.dodgeMark);
      const _dm = G.Assets.tex.uiDodgeCoolMark;
      this._dodgeMarkAspect = (_dm && _dm.width && _dm.height) ? (_dm.width / _dm.height) : 0.74;
      /* Step 25 — 물약 버튼 그림(가득/소진)과 수량 배지 판
         고리(btnFx)는 그대로 두고 그 안쪽에 물건 그림을 넣는다. 수치는 배지 판 가운데. */
      this.potionArt = new PIXI.Sprite(G.Assets.tex.uiPotionFull);
      this.potionArt.anchor.set(0.5);
      this.potionArt.visible = false;
      this.gBtn.potion.addChildAt(this.potionArt, 0);
      this.potionBadge = new PIXI.Sprite(G.Assets.tex.uiPotionBadge);
      this.potionBadge.anchor.set(0.5);
      this.potionBadge.visible = false;
      this.gBtn.potion.addChildAt(this.potionBadge, 1);
      this.potionArtKey = '';
      /* 스킬2(L) 모서리의 준비/대기 배지 */
      this.skillBadge = new PIXI.Sprite(G.Assets.tex.uiSkillBadgeReady);
      this.skillBadge.anchor.set(0.5);
      this.skillBadge.visible = false;
      this.gBtn.skill2.addChildAt(this.skillBadge, 1);
      this.skillBadgeKey = '';
      /* 정밀 회피 타이밍 표식 — 카엘 머리 위 */
      this.cue = new PIXI.Sprite(G.Assets.tex.uiCueDodge);
      this.cue.anchor.set(0.5, 1);
      this.cue.visible = false;
      root.addChild(this.cue);
      /* Step 29 — 점프 회피 안내 표식 — 같은 자리(발밑)에, 점프로 피하는 패턴일 때만 */
      this.cueJump = new PIXI.Sprite(G.Assets.tex.uiCueJump);
      this.cueJump.anchor.set(0.5, 1);
      this.cueJump.visible = false;
      root.addChild(this.cueJump);
      /* Step 27 — 회피 성공 표식(일반·완벽) 풀. 회피가 실제로 타격을 막아낸 순간 발밑에 잠깐 남는다. */
      this.dodgeFx = [];
      // Step 19 — 페이즈 배지 뒤 판·단계 점(● ○ ○)
      this.bossPips = new PIXI.Graphics();
      root.addChild(this.bossPips);

      // ---- 리아 협동 버튼 (R / C · 터치) — 게이지 링 ----
      this.coopGlyph = this._text('coopglyph', 'R', G.style({ fontSize: 20, fill: 0xfff2c8, fontWeight: '900', stroke: { color: 0x3a2404, width: 4 } }), root);
      this.coopGlyph.anchor.set(0.5);
      this.coopGlyph.x = this.buttons.coop.x;
      this.coopGlyph.y = this.buttons.coop.y - 3;
      this.coopLabel = this._text('cooplabel', '협동', G.style({ fontSize: 12, fill: 0xa9c9e8, fontWeight: '900', letterSpacing: 0.5, stroke: { color: 0x001018, width: 3 } }), root);
      this.coopLabel.anchor.set(0.5, 0);
      this.coopLabel.x = this.buttons.coop.x;
      this.coopLabel.y = this.buttons.coop.y + this.buttons.coop.r + 2;

      // ---- 콤보 / 프롬프트 / 페이즈 ----
      this.comboText = this._text('combo', '', G.style({ fontSize: 40, fill: 0xffe9a8, fontWeight: '900', stroke: { color: 0x2a1a04, width: 7 } }), root);
      this.comboText.anchor.set(0, 0.5);
      this.comboText.x = 40; this.comboText.y = 462;
      this.comboSub = this._text('combosub', 'HIT', G.style({ fontSize: 17, fill: 0xffd166, fontWeight: '900', letterSpacing: 2 }), root);
      this.comboSub.anchor.set(0, 0.5);
      this.comboSub.x = 40; this.comboSub.y = 496;
      this.comboText.alpha = 0;
      this.comboSub.alpha = 0;

      this.promptText = this._text('prompt', '', G.style({ fontSize: 42, fill: 0xffffff, fontWeight: '900', stroke: { color: 0x0a1428, width: 8 }, letterSpacing: 2 }), root);
      this.promptText.anchor.set(0.5);
      this.promptText.x = 640; this.promptText.y = 208;
      this.promptText.alpha = 0;

      this.phaseText = this._text('phase', '', G.style({ fontSize: 27, fill: 0xffe9a8, fontWeight: '900', stroke: { color: 0x2a1a08, width: 6 }, letterSpacing: 5 }), root);
      this.phaseText.anchor.set(0.5);
      this.phaseText.x = 640; this.phaseText.y = 196;
      this.phaseText.alpha = 0;

      this._drawStatic();
      this._drawButtons();
      this._drawJoystick();
    }

    /* 매 프레임 다시 그리지 않는 정적 프레임 */
    _drawStatic() {
      const g = this.panelG;
      g.clear();
      // 상태 패널 — Step 23 성문 문양 체력바 틀이 판 역할을 한다. 틀의 투명한 트랙 뒤로 월드가 비치지 않게만 받쳐 준다.
      const hole = this._hpHole();
      g.roundRect(hole.x - 3, hole.y - 3, hole.w + 6, hole.h + 6, 7).fill({ color: 0x04101c, alpha: 0.80 });
      g.roundRect(hole.x - 3, hole.y - 3, hole.w + 6, hole.h + 6, 7).stroke({ width: 1, color: 0x9fd0ff, alpha: 0.16 });
      // 초상화 받침 (성문 아치 문 안쪽)
      g.roundRect(this.portraitX - 3, this.portraitY - 3, this.portraitW + 6, this.portraitH + 6, 7).fill({ color: 0x0b2036, alpha: 0.94 });
      g.roundRect(this.portraitX - 3, this.portraitY - 3, this.portraitW + 6, this.portraitH + 6, 7).stroke({ width: 1.6, color: C.edge, alpha: 0.5 });

      const r = this.rightG;
      r.clear();
      // 지역명 판
      plate(r, 892, 10, 148, 40, 10, C.plate, 0.62);
      outline(r, 892, 10, 148, 40, 10, C.edge, 0.35, 1.2);
      // 타이머 판
      plate(r, 1046, 8, 124, 44, 12, C.plate2, 0.78);
      outline(r, 1046, 8, 124, 44, 12, C.gold, 0.5, 1.4);
      r.circle(1066, 30, 9).stroke({ width: 1.8, color: 0xbfe0ff, alpha: 0.9 });
      r.moveTo(1066, 25).lineTo(1066, 30).lineTo(1070, 32).stroke({ width: 1.6, color: 0xbfe0ff, alpha: 0.9 });
      // 일시정지 / 음소거
      const b = this.buttons;
      [b.pause, b.mute].forEach((btn) => {
        r.circle(btn.x, btn.y, btn.r).fill({ color: 0x08131f, alpha: 0.66 });
        r.circle(btn.x, btn.y, btn.r).stroke({ width: 1.4, color: 0xa8ccef, alpha: 0.5 });
      });
      r.roundRect(b.pause.x - 6.5, b.pause.y - 9, 5, 18, 2).fill({ color: 0xffffff, alpha: 0.92 });
      r.roundRect(b.pause.x + 1.5, b.pause.y - 9, 5, 18, 2).fill({ color: 0xffffff, alpha: 0.92 });
      this._drawMuteIcon();

      // 미니맵
      const m = this.minimapG;
      m.clear();
      plate(m, 1086, 56, 178, 108, 10, C.plate, 0.66);
      outline(m, 1086, 56, 178, 108, 10, C.gold, 0.45, 1.3);
      for (let i = 1; i < 4; i++) {
        m.moveTo(1086 + (178 / 4) * i, 58).lineTo(1086 + (178 / 4) * i, 162).stroke({ width: 0.6, color: 0x5b8fc0, alpha: 0.20 });
        m.moveTo(1088, 56 + (108 / 4) * i).lineTo(1262, 56 + (108 / 4) * i).stroke({ width: 0.6, color: 0x5b8fc0, alpha: 0.20 });
      }
      m.circle(1175, 110, 46).stroke({ width: 1, color: 0x74b6ff, alpha: 0.14 });
      diamond(m, 1175, 56, 4, C.gold, 0.7);
    }

    _drawMuteIcon() {
      const b = this.buttons.mute;
      const g = this.btnFx;
      // 아이콘은 버튼 다시 그릴 때 함께 그린다
      this._muteAt = { x: b.x, y: b.y };
    }

    /* ================================================================ 화면 배치 (Step 9-1) */
    /* 전체 화면 그라데이션 — 화면 크기가 바뀌면 다시 그린다 */
    _drawGradients(w, h) {
      const tg = this.topGrad, bg = this.botGrad;
      if (!tg || !bg) return;
      tg.clear(); bg.clear();
      const topH = Math.min(h * 0.24, Math.max(140, h * 0.22));
      for (let i = 0; i < 16; i++) {
        tg.rect(0, (i * topH) / 16, w, topH / 16 + 1).fill({ color: 0x03070f, alpha: 0.34 * (1 - i / 16) });
      }
      const botH = Math.min(h * 0.34, 180 * (w / G.W) + 120);
      for (let i = 0; i < 14; i++) {
        bg.rect(0, h - botH + (i * botH) / 14, w, botH / 14 + 1).fill({ color: 0x03070f, alpha: 0.30 * (i / 14) });
      }
    }

    /* 내용 좌표(px,py)가 화면 좌표(vx,vy)에 오도록 그룹 변환을 만든다 */
    _at(vx, vy, s, px, py) { return { x: vx - (px || 0) * s, y: vy - (py || 0) * s, s }; }

    _landscapeLayout() {
      const id = { x: 0, y: 0, s: 1 };
      const out = {
        viewW: G.W, viewH: G.H,
        band: { x: 0, y: 0, w: G.W, h: G.H, scale: 1 },
        status: id, area: id, map: id, boss: id, joy: id, combo: id, prompt: id, buff: id,
        btn: {},
      };
      Object.keys(this.gBtn).forEach((k) => { out.btn[k] = id; });
      return out;
    }

    /* 세로 화면(예: 390×844) — 월드는 폭에 맞춰 위로, HUD 는 화면 픽셀 좌표로 다시 배치 */
    _portraitLayout(w, h) {
      const k = G.clamp(w / 390, 0.8, 1.3);      // 폭 기준 배율
      const ky = G.clamp(h / 844, 0.85, 1.2);    // 높이 기준 배율
      const padY = 10;
      let st = G.clamp((w * 0.96) / (UI.hpFrameW + 8), 0.6, 1.3);    // 상태 판 (성문 체력바 틀 400 폭)
      let st2 = G.clamp((w * 0.96) / 376, 0.6, 1.3);   // 지역명·타이머
      let sm = G.clamp((w * 0.36) / 178, 0.5, 1.05);   // 미니맵
      const bandScale = w / G.W;
      const bandH = G.H * bandScale;
      let sb = G.clamp((w - 24) / UI.bossFrameW, 0.4, 1.1);      // 보스 HP (빈 틀 그림 영역)
      const bossViewH = UI.bossFrameW * (this.bossAspect || 0.2386) * sb;
      const deckMin = 300 * ky;
      /* Step 28 — 보스 줄을 띠 아래끝 아래로 완전히 내렸으므로, 상단 블록 + 월드 띠 + 보스 줄이
         자동전투 토글 그림 위 끝(deckTop)을 넘지 않게 맞춘다. 자리가 모자라면 상단 블록을 조금씩 줄인다. */
      const deckTop = h - 334 * ky;
      const bandYof = () => Math.round(padY + 133 * st + 6 + 44 * st2 + 10 + 118 * sm + 6);
      for (let guard = 0; guard < 24; guard++) {
        if (bandYof() + bandH + 6 + bossViewH <= deckTop) break;
        st *= 0.97; st2 *= 0.97; sm *= 0.97;
      }
      // 상단: 상태 판 → 지역·타이머 → 미니맵
      const statusTop = padY;
      const status = this._at(4, statusTop, st, 14, 12);
      const areaX0 = w - 4 - 376 * st2;
      const areaY0 = statusTop + 133 * st + 6;
      const area = this._at(areaX0, areaY0, st2, 892, 8);
      const mapX0 = w - 4 - 178 * sm;
      const mapY0 = areaY0 + 44 * st2 + 10;
      const map = this._at(mapX0, mapY0, sm, 1086, 56);
      // 월드 띠
      const bandY = Math.round(mapY0 + 118 * sm + 6);
      const band = { x: 0, y: bandY, w, h: bandH, scale: bandScale };
      // 보스 HP — 월드 띠 바로 아래 (세로에서는 투구·깃발을 덜고 바 트랙만)
      // Step 28 — 줄 전체(이름·바·배지)를 띠 아래끝 아래로 내려 지면과 겹치지 않게 한다.
      const bossX0 = (w - UI.bossFrameW * sb) / 2;
      const bossY0 = Math.round(bandY + bandH + 2);
      // 트랙(붉은 잔량이 차는 부분)의 가운데를 화면 가운데에 맞춘다 — 투구가 왼쪽에 달려 비대칭이므로
      const trk = this.bossUI ? this.bossUI.track : null;
      const centerLocal = trk ? trk.x + trk.w / 2 : 640;
      const spriteL = this.bossUI ? this.bossUI.x : 0;
      const spriteR = spriteL + UI.bossFrameW;
      // 트랙 가운데를 화면 가운데에 맞추되, 틀 그림(왼쪽 투구·오른쪽 성벽 끝)이 화면 밖으로 잘리지 않게 죈다
      const gx0 = G.clamp(w / 2 - centerLocal * sb, 2 - spriteL * sb, w - 2 - spriteR * sb);
      const boss = { x: gx0, y: bossY0, s: sb };
      // 중앙 안내(스킬명·구역 배너) — 월드 띠 안쪽 아래에 자막처럼 걸어 둔다
      // Step 28 — 보스 줄이 띠 바로 아래로 내려와서 배너가 바 위끝을 스치지 않게 조금 위로 올렸다
      const sp = G.clamp(w / 620, 0.58, 1);
      const promptY = bandY + bandH - 20;
      const prompt = this._at(w / 2, promptY, sp, 640, 208);
      // 콤보 — 왼쪽 위(조이스틱 위)
      const sc = G.clamp(w / 560, 0.62, 1);
      const combo = this._at(10, h - 234 * ky, sc, 40, 462);
      // 물약 버프 게이지 바
      const buff = this._at(16, h - 300 * ky, G.clamp(k, 0.8, 1.2), 862, 671);
      // 조이스틱 — 왼쪽 아래 (세로에서는 좌우 이동 버튼 왼쪽 여백)
      const sj = 46 * k / 80;
      const joy = this._at(58 * k, h - 74 * ky, sj, 150, 600);
      // 액션 버튼 — 손이 닿는 자리마다 개별 배치
      // Step 24 — 좌우 이동 아치 버튼은 하단 한 줄(조이스틱 옆)에 나란히, 누르는 손길이 겹치지 않게
      const btn = {};
      const place = (key, vx, vy, rView, rContent) => { btn[key] = this._at(vx, vy, rView / rContent, this.buttons[key].x, this.buttons[key].y); };
      place('moveLeft', 158 * k, h - 72 * ky, 40 * k, 40);
      place('moveRight', 246 * k, h - 72 * ky, 40 * k, 40);
      place('attack', w - 64 * k, h - 158 * ky, 46 * k, 58);
      place('skill1', w - 68 * k, h - 60 * ky, 32 * k, 41);
      place('dodge', w - 242 * k, h - 160 * ky, 31 * k, 37);
      place('jump', w - 152 * k, h - 160 * ky, 28 * k, 32);
      place('potion', w - 28 * k, h - 248 * ky, 24 * k, 32);
      place('skill2', w - 166 * k, h - 244 * ky, 34 * k, 41);
      place('coop', w - 84 * k, h - 288 * ky, 32 * k, 40);
      // 자동전투 토글 — 세로에서는 왼쪽 빈 줄(판정 토글 아래)에 내려 붙인다
      place('auto', 76, h - 306 * ky, 0.8 * k, 1);
      // 판정 토글은 세로에서 보스 바·미니맵과 부딪치지 않는 왼쪽 빈 줄에 따로 둔다 (Step 19)
      const judgeY = areaY0 + 44 * st2 + 36;
      place('judge', 58 * (w / 390), judgeY, Math.min(1, k * 1.02), 1);
      return { viewW: w, viewH: h, band, status, area, map, boss, joy, combo, prompt, buff, btn, box: { st, st2, sm, sb, k, ky } };
    }

    /* Step 26 — 보스 체력바 B안(3층) 배치
       빈 틀 그림은 왼쪽 뿔기사 투구가 달려 있어 좌우 비대칭이다. 그래서 스프라이트를 화면 가운데가 아니라
       "바 트랙의 가운데"가 640 에 오도록 앉히고, 트랙 사각형을 px 단위로 같이 내려 준다.
       가로·세로 모두 같은 트랙을 쓰고(세로는 그룹 배율로 줄어든다) 투구 크롭이 필요 없다. */
    /* Step 28 — 저체력 경고 사선 알파. 세로는 바가 얇아(≈18px) 같은 알파로는 옅게 보인다 → 상한을 소폭 올린다. */
    _slashAlpha(t) {
      const lo = this.bossPortrait ? 0.40 : 0.34;
      const hi = this.bossPortrait ? 0.68 : 0.54;
      return lo + (hi - lo) * (0.5 + 0.5 * Math.sin(t * 4.2));
    }

    /* Step 31 — 단계별 빈 틀. P1·P2·P3 에 맞는 그림을 고르고, 없으면 종전 단일 틀로 돌아간다. */
    _stagedTex(phase) {
      const t = G.Assets.tex || {};
      const k = phase === 'P3' ? 'uiBossEmpty3' : (phase === 'P2' ? 'uiBossEmpty2' : 'uiBossEmpty1');
      return t[k] || null;
    }

    _bossPhaseKey() {
      const g = this.game;
      return (g && g.boss && g.boss.phaseKey) ? g.boss.phaseKey : 'P1';
    }

    _bossFrameTex(portrait, phase) {
      const phaseKey = phase || this._bossPhaseKey();
      const staged = this._stagedTex(phaseKey);
      const tex = staged || G.Assets.tex.uiBossEmpty;
      if (!tex || !tex.source) return tex;
      /* 단계별 그림은 가로에서 크롭이 없다 — 텍스처를 그대로 쓴다(공통 크롭에 이미 맞춰 두었다). */
      if (staged && !portrait) return tex;
      const key = '_bossTexCached_' + (portrait ? 'P' : 'L') + (staged ? 'S' : 'O');
      if (this[key]) return this[key];
      const src = tex.source;
      const k = src.width / (staged ? 2142 : 2172);      // 배포용 WebP 는 절반 크기(1086 / 1071)
      const g = staged ? UI.bossPortraitStaged : (portrait ? UI.bossPortrait : UI.bossSrc);
      const r = new PIXI.Rectangle(
        Math.round(g.x0 * k), Math.round(g.y0 * k),
        Math.round((g.x1 - g.x0) * k), Math.round((g.y1 - g.y0) * k));
      this[key] = new PIXI.Texture({ source: src, frame: r });
      return this[key];
    }

    _layoutBossUI(portrait) {
      this.bossPortrait = !!portrait;
      const staged = !!this._stagedTex(this._bossPhaseKey());
      const gsrc = staged ? (portrait ? UI.bossPortraitStaged : UI.bossSrcStaged)
        : (portrait ? UI.bossPortrait : UI.bossSrc);
      const tsrc = staged ? UI.bossTrackStaged : UI.bossTrack;
      const W = UI.bossFrameW;
      const sw = gsrc.x1 - gsrc.x0;                      // 2142 (스텐서 가로) · 1846/1664 (세로)
      const sh = gsrc.y1 - gsrc.y0;                      // 462 (스텐서 가로) · 170/188 (세로)
      const s = W / sw;
      const H = sh * s;
      const tx = (tsrc.x0 - gsrc.x0) * s;
      const tw = (tsrc.x1 - tsrc.x0) * s;
      const ty = (tsrc.y0 - gsrc.y0) * s;
      const th = (tsrc.y1 - tsrc.y0) * s;
      const X = 640 - (tx + tw / 2);                     // 트랙 가운데 = 화면 가운데
      const Y = 0;
      const track = { x: X + tx, y: Y + ty, w: tw, h: th };
      this.bossAspect = H / W;                          // 화면 폭 → 틀 높이 비 (세로 배치가 쓴다)
      /* Step 28 — 세로는 바 트랙만 남은 얇은 틀이라 이름·배지를 바 안쪽 한 줄에 넣는다.
         (지면과 겹치지 않게 띠 아래 여백에 완전히 내려놓았기 때문에 위쪽에 글자를 둘 자리가 없다) */
      this.bossUI = {
        x: X, y: Y, w: W, h: H, track, portrait: !!portrait, staged, phase: this._bossPhaseKey(),
        name: portrait ? { x: track.x + 44, y: track.y + track.h / 2 } : { x: 640, y: track.y - 25 },
        badge: portrait ? { x: track.x + 5, y: track.y + (track.h - 16) / 2, w: 32, h: 16 }
          : { x: track.x + track.w - 46, y: track.y - 27, w: 52, h: 22 },
      };
      if (this.bossFrame) {
        this._framePhase = this.bossUI.phase;
        this.bossFrame.texture = this._bossFrameTex(portrait, this.bossUI.phase);
        this.bossFrame.width = W;
        this.bossFrame.height = H;
        this.bossFrame.position.set(X, Y);
      }
      if (this.bossName) {
        this.bossName.anchor.set(portrait ? 0 : 0.5, portrait ? 0.5 : 0);
        this.bossName.style = G.style(portrait
          ? { fontSize: 11, fill: 0xffe9ec, fontWeight: '900', letterSpacing: 0.4, stroke: { color: 0x2a0408, width: 3.5 } }
          : { fontSize: 16, fill: 0xffe9ec, fontWeight: '900', letterSpacing: 2, stroke: { color: 0x2a0408, width: 5 } });
        this.bossName.x = this.bossUI.name.x; this.bossName.y = this.bossUI.name.y;
      }
      if (this.bossHpText) {
        this.bossHpText.style = G.style(portrait
          ? { fontSize: 9.5, fill: 0xffd7dc, fontWeight: '800', stroke: { color: 0x2a0408, width: 2.5 } }
          : { fontSize: 11, fill: 0xffd7dc, fontWeight: '800', stroke: { color: 0x2a0408, width: 3 } });
        this.bossHpText.x = track.x + track.w - 6;
      }
      if (this.bossPhaseText) {
        this.bossPhaseText.style = G.style(portrait
          ? { fontSize: 9.5, fill: 0xffe9a8, fontWeight: '900', letterSpacing: 0.5, stroke: { color: 0x2a0408, width: 2.5 } }
          : { fontSize: 18, fill: 0xffe9a8, fontWeight: '900', letterSpacing: 1, stroke: { color: 0x2a0408, width: 4 } });
        this.bossPhaseText.x = this.bossUI.badge.x + this.bossUI.badge.w / 2;
        this.bossPhaseText.y = this.bossUI.badge.y + this.bossUI.badge.h / 2;
        /* Step 31 — 가로에서는 깃발에 박힌 황동 숫자가 단계를 알려 주므로 글자 배지는 숨긴다(단계 점은 남긴다). */
        this.bossPhaseText.visible = !(staged && !portrait);
      }
    }

    /* 가로/세로 배치 적용 — 월드 띠 사각형을 돌려준다 (Battle.applyLayout 이 쓴다) */
    relayout(mode, w, h) {
      this.mode = mode;
      this.vw = w; this.vh = h;
      this._layoutBossUI(mode === 'portrait');
      const L = (mode === 'portrait') ? this._portraitLayout(w, h) : this._landscapeLayout(w, h);
      this.L = L;
      const put = (g, t) => {
        if (!g || !t) return;
        g.position.set(t.x, t.y);
        g.scale.set(t.s, t.s);
      };
      put(this.gStatus, L.status);
      put(this.gArea, L.area);
      put(this.gMap, L.map);
      put(this.gBoss, L.boss);
      put(this.gJoy, L.joy);
      put(this.gCombo, L.combo);
      put(this.gPrompt, L.prompt);
      put(this.gBuff, L.buff);
      Object.keys(this.gBtn).forEach((key) => put(this.gBtn[key], L.btn[key]));
      this._drawGradients(L.viewW, L.viewH);
      this._drawStatic();
      this._drawButtons();
      this._drawJoystick();
      return L.band;
    }

    /* 화면 좌표 → 그룹 내용 좌표 */
    _local(group, x, y) {
      const s = (group && group.scale.x) || 1;
      return { x: (x - (group ? group.x : 0)) / s, y: (y - (group ? group.y : 0)) / s };
    }

    _hitCircle(key, x, y, pad) {
      const b = this.buttons[key];
      const g = this.gBtn[key];
      if (!b || !g || ((key === 'skill1' || key === 'skill2') && this._usesComboControls())) return false;
      const p = this._local(g, x, y);
      return G.dist(p.x, p.y, b.x, b.y) <= b.r + (pad || 0);
    }

    /* 검증용: 지금 배치된 버튼·판의 화면 좌표 */
    layoutInfo() {
      const L = this.L || this._landscapeLayout();
      const toView = (key) => {
        const b = this.buttons[key];
        const t = L.btn[key];
        if (!b || !t) return null;
        const cx = t.x + b.x * t.s;
        const cy = t.y + b.y * t.s;
        const out = { x: +cx.toFixed(1), y: +cy.toFixed(1), s: +t.s.toFixed(3) };
        if (b.r) {
          out.r = +(b.r * t.s).toFixed(1);
        } else {
          // 사각 버튼(AUTO)은 화면 좌상단 기준으로 돌려준다 — 검증이 겹침을 재기 좋게
          out.w = +(b.w * t.s).toFixed(1);
          out.h = +(b.h * t.s).toFixed(1);
          out.x = +(cx - out.w / 2).toFixed(1);
          out.y = +(cy - out.h / 2).toFixed(1);
        }
        return out;
      };
      const out = { mode: this.mode, vw: this.vw, vh: this.vh, band: L.band, buttons: {}, joy: {} };
      Object.keys(this.gBtn).forEach((key) => { out.buttons[key] = toView(key) || null; });
      const j = this.joy, jt = L.joy;
      out.joy = {
        x: +(jt.x + (j.bx) * jt.s).toFixed(1), y: +(jt.y + (j.by) * jt.s).toFixed(1),
        r: +(j.r * jt.s).toFixed(1), scale: +jt.s.toFixed(3),
      };
      const pa = this.buttons.pause, ma = this.buttons.mute, at = L.area;
      out.pause = { x: +(at.x + pa.x * at.s).toFixed(1), y: +(at.y + pa.y * at.s).toFixed(1), r: +(pa.r * at.s).toFixed(1) };
      out.mute = { x: +(at.x + ma.x * at.s).toFixed(1), y: +(at.y + ma.y * at.s).toFixed(1), r: +(ma.r * at.s).toFixed(1) };
      return out;
    }

    _drawJoystick() {
      const g = this.joyG;
      g.clear();
      const j = this.joy;
      const t = performance.now() / 1000;
      g.circle(j.bx, j.by, j.r).fill({ color: 0x08182c, alpha: j.active ? 0.34 : 0.20 });
      g.circle(j.bx, j.by, j.r).stroke({ width: 1.6, color: 0x9fd0ff, alpha: j.active ? 0.55 : 0.28 });
      g.circle(j.bx, j.by, j.r * 0.74).stroke({ width: 1, color: 0x9fd0ff, alpha: 0.14 });
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * G.TAU;
        const r1 = j.r - 5, r2 = j.r - (i % 2 ? 9 : 14);
        g.moveTo(j.bx + Math.cos(a) * r1, j.by + Math.sin(a) * r1);
        g.lineTo(j.bx + Math.cos(a) * r2, j.by + Math.sin(a) * r2);
        g.stroke({ width: 1.8, color: 0x9fd0ff, alpha: 0.22 });
      }
      const kr = j.r * 0.44;
      g.circle(j.kx, j.ky, kr).fill({ color: 0x9fd0ff, alpha: j.active ? 0.26 : 0.14 });
      g.circle(j.kx, j.ky, kr).stroke({ width: 1.8, color: 0xe6f4ff, alpha: j.active ? 0.85 : 0.45 });
      g.circle(j.kx, j.ky - kr * 0.3, kr * 0.62).fill({ color: 0xffffff, alpha: j.active ? 0.16 : 0.07 });
      if (j.active) {
        g.circle(j.bx, j.by, j.r + 4 + Math.sin(t * 6) * 2).stroke({ width: 1.4, color: 0x9fd0ff, alpha: 0.25 });
      }
    }

    /* 카엘 전용 스킬 그림을 쓸지 — 대검 내려찍기 그림은 카엘 스킬에만 맞는다 */
    _kaelSkillArt() {
      const gm = this.game;
      const ch = gm && gm.kael && gm.kael.char;
      return !!(ch && ch.key === 'kael' && G.Assets.tex.uiSkillReady);
    }

    _usesComboControls() { return this.game?.kael?.char?.key === 'kael'; }

    _drawButtons() {
      const b = this.buttons;
      const legacySkills = !this._usesComboControls();
      this.gBtn.skill1.visible = this.gBtn.skill2.visible = legacySkills;
      const t = performance.now() / 1000;
      Object.keys(this.btnGfx || {}).forEach((k) => this.btnGfx[k].clear());

      // Step 23 — 스킬 버튼 그림 : 쿨타임 0 = 사용 가능 / 쿨타임 중 = 재사용 대기. 상태가 바뀌면 톡 튄다.
      if (this.skillArt) {
        const useArt = this._kaelSkillArt();
        this.skillArt.visible = !!useArt;
        if (!useArt) this.skillArtKey = '';
        if (useArt) {
          const cd1 = (this.game && this.game.cooldowns && this.game.cooldowns.skill1) || 0;
          const key = cd1 > 0 ? 'cool' : 'ready';
          if (this.skillArtKey !== key) {
            this.skillArtKey = key;
            const tex = key === 'cool' ? G.Assets.tex.uiSkillCool : G.Assets.tex.uiSkillReady;
            if (tex) this.skillArt.texture = tex;
            this.skillArtPulse = 0.3;
          }
          if (this.skillArtPulse > 0) this.skillArtPulse = Math.max(0, this.skillArtPulse - 1 / 60);
          const press = b.skill1.press > 0 ? 1 - b.skill1.press / 0.16 : 0;
          const pop = 1 + 0.12 * (this.skillArtPulse / 0.3);
          const d = UI.skillArt * pop * (1 - press * 0.06);
          this.skillArt.x = b.skill1.x;
          this.skillArt.y = b.skill1.y;
          this.skillArt.width = d;
          this.skillArt.height = d;
        }
      }

      /* Step 24 — 그림 상태 계산 (실제 입력·쿨타임·이동에 그대로 따라간다)
         입력이 0.16초 짧게 돌아오므로 키를 눌러도 그림이 눈에 보이도록 press 타이머를 쓴다.
         좌우 이동은 '누르고 있는 동안'이라 키 상태·조이스틱 기울기로 판단한다. */
      const tex = G.Assets.tex || {};
      const kaelC = (this.game && this.game.kael) || null;
      const keysDown = (this.game && this.game.keys) || {};
      const jvx = this.joy ? this.joy.vx : 0;
      const moveL = !!(this.hold && this.hold.left) || !!keysDown.a || !!keysDown.ArrowLeft || jvx < -0.25;
      const moveR = !!(this.hold && this.hold.right) || !!keysDown.d || !!keysDown.ArrowRight || jvx > 0.25;
      const art = (key, normal, pressed, isPressed) => {
        const A2 = this.artBtns && this.artBtns[key];
        if (!A2) return false;
        const b2 = this.buttons[key];
        const t2 = isPressed ? pressed : normal;
        if (!t2) { A2.sprite.visible = false; return false; }
        A2.sprite.visible = true;
        if (A2.sprite.texture !== t2) { A2.sprite.texture = t2; A2.pulse = 0.16; }
        if (A2.pulse > 0) A2.pulse = Math.max(0, A2.pulse - 1 / 60);
        const pop = 1 + 0.09 * (A2.pulse / 0.16);
        const pr = b2.press > 0 ? 1 - b2.press / 0.16 : 0;
        const d = A2.size * pop * (1 - pr * 0.05);
        A2.sprite.x = b2.x;
        A2.sprite.y = b2.y + (isPressed ? 2 : 0);
        A2.sprite.width = d;
        A2.sprite.height = d;
        return true;
      };
      const hasAttack = art('attack', tex.uiGateAttack || tex.uiAttackNormal, tex.uiGateAttackPressed || tex.uiAttackPressed || tex.uiGateAttack || tex.uiAttackNormal, b.attack.press > 0.02);
      const hasJump = art('jump', tex.uiGateJump || tex.uiJumpNormal, tex.uiGateJumpPressed || tex.uiJumpPressed || tex.uiGateJump || tex.uiJumpNormal, b.jump.press > 0.02);
      const dodgeCdOn = ((kaelC && kaelC.dodgeCD) || 0) > 0;
      const dodgeState = (dodgeCdOn && tex.uiGateDodgeCool) || tex.uiGateDodge || tex.uiDodgeReady;
      const hasDodge = art('dodge', dodgeState, dodgeCdOn ? dodgeState : tex.uiGateDodgePressed || dodgeState, b.dodge.press > 0.02);
      // The original cooldown tile already darkens the frame; overlay the single existing time mark.
      const dArt = this.artBtns && this.artBtns.dodge;
      if (dArt && dArt.sprite && dArt.sprite.texture) dArt.sprite.tint = dodgeCdOn && !tex.uiGateDodgeCool ? 0x707880 : 0xffffff;
      if (this.dodgeMark) {
        const showMark = dodgeCdOn && dArt && dArt.sprite.visible && !!this.dodgeMark.texture;
        this.dodgeMark.visible = !!showMark;
        if (showMark) {
          const dh = dArt.sprite.height * 0.46;
          this.dodgeMark.height = dh;
          this.dodgeMark.width = dh * (this._dodgeMarkAspect || 0.74);
          this.dodgeMark.x = dArt.sprite.x;
          this.dodgeMark.y = dArt.sprite.y;
          this.dodgeMark.alpha = 1;
        }
      }
      const hasMoveL = art('moveLeft', tex.uiMoveLeftNormal, tex.uiMoveLeftPressed, moveL);
      const hasMoveR = art('moveRight', tex.uiMoveRightNormal, tex.uiMoveRightPressed, moveR);
      this._dodgeArtShown = hasDodge;

      /* Step 25 — 물약 그림(가득/소진) · 수량 배지 · 스킬2 준비/대기 배지 */
      const potions = (this.game && this.game.potions) || 0;
      const potionTex = potions > 0 ? tex.uiPotionFull : tex.uiPotionEmpty;
      if (this.potionArt) {
        this.potionArt.visible = !!potionTex;
        if (potionTex) {
          if (this.potionArt.texture !== potionTex) this.potionArt.texture = potionTex;
          const pb0 = b.potion;
          const pr0 = pb0.press > 0 ? 1 - pb0.press / 0.16 : 0;
          const d0 = UI.potionArt * (1 - pr0 * 0.06);
          this.potionArt.x = pb0.x;
          this.potionArt.y = pb0.y + (pb0.press > 0 ? 1 : 0);
          this.potionArt.width = d0;
          this.potionArt.height = d0;
        }
      }
      const hasPotionArt = !!(this.potionArt && this.potionArt.visible);
      if (this.potionBadge) {
        const pb1 = b.potion;
        const bw = UI.potionBadgeW, bh = bw * 122 / 220;
        this.potionBadge.visible = !!tex.uiPotionBadge;
        this.potionBadge.width = bw;
        this.potionBadge.height = bh;
        this.potionBadge.x = pb1.x + pb1.r * 0.40;
        this.potionBadge.y = pb1.y + pb1.r * 0.72;
      }
      if (this.skillBadge) {
        const cd2 = (this.game && this.game.cooldowns && this.game.cooldowns.skill2) || 0;
        const key2 = cd2 > 0 ? 'cool' : 'ready';
        const sTex = key2 === 'cool' ? tex.uiSkillBadgeCool : tex.uiSkillBadgeReady;
        this.skillBadge.visible = !!sTex;
        if (sTex) {
          if (this.skillBadgeKey !== key2) { this.skillBadgeKey = key2; this.skillBadge.texture = sTex; }
          const sb = b.skill2;
          const d2 = UI.skillBadge * (cd2 > 0 ? 1 : 1 + 0.05 * Math.sin(t * 6));
          this.skillBadge.width = d2;
          this.skillBadge.height = d2;
          this.skillBadge.x = sb.x + sb.r * 0.62;
          this.skillBadge.y = sb.y - sb.r * 0.62;
          this.skillBadge.alpha = cd2 > 0 ? 0.88 : 0.96;
        }
      }

      const ring = (btn, key, color, icon, plain) => {
        const g = this.btnGfx[key];
        const press = btn.press > 0 ? 1 - btn.press / 0.16 : 0;
        const r = btn.r * (1 - press * 0.06);
        if (!plain) {
          g.circle(btn.x, btn.y, r + 7).fill({ color, alpha: 0.10 });
          g.circle(btn.x, btn.y, r + 3).stroke({ width: 1.2, color, alpha: 0.35 });
          g.circle(btn.x, btn.y, r).fill({ color: 0x061424, alpha: 0.82 });
          g.circle(btn.x, btn.y, r * .74).fill({ color, alpha: press * .22 });
          g.circle(btn.x, btn.y, r).stroke({ width: 2.4, color, alpha: 0.9 });
          g.circle(btn.x, btn.y, r * 0.84).stroke({ width: 1, color, alpha: 0.22 });
          g.circle(btn.x, btn.y - r * 0.42, r * 0.72).fill({ color, alpha: 0.06 + press * 0.08 });
          icon(btn, r, g);
        }
        // 그림 버튼은 그림의 금테가 그대로 테두리 역할을 하므로 링·도형 아이콘을 그리지 않는다
      };

      ring(b.attack, 'attack', 0xbfe0ff, (btn, r, g) => {
        const x = btn.x, y = btn.y, s = r / 58;
        g.moveTo(x-19*s,y-16*s).lineTo(x+18*s,y+18*s).stroke({width:5*s,color:0x8ed6ff,alpha:.8});
        g.poly([
          x - 16 * s, y + 20 * s, x + 12 * s, y - 8 * s, x + 22 * s, y - 18 * s,
          x + 24 * s, y - 24 * s, x + 18 * s, y - 22 * s, x + 8 * s, y - 12 * s,
          x - 20 * s, y + 16 * s,
        ]).fill({ color: 0xffffff, alpha: 0.96 });
        g.moveTo(x - 22 * s, y + 8 * s).lineTo(x - 8 * s, y + 22 * s).stroke({ width: 4 * s, color: 0xffffff, alpha: 0.96 });
        g.circle(x - 20 * s, y + 22 * s, 3.2 * s).fill({ color: 0xffffff, alpha: 0.9 });
      }, hasAttack);
      ring(b.skill1, 'skill1', 0x5fb6ff, (btn, r, g) => {
        const x = btn.x, y = btn.y, s = r / 41;
        for (let i = 0; i < 3; i++) {
          const off = (i - 1) * 9 * s;
          g.moveTo(x - 15 * s, y + 10 * s + off).lineTo(x + 15 * s, y - 6 * s + off)
            .stroke({ width: 3.4 * s, color: 0xdff0ff, alpha: 0.95 });
        }
        g.moveTo(x + 10 * s, y - 14 * s).lineTo(x + 17 * s, y - 7 * s).stroke({ width: 2 * s, color: 0x9fd0ff, alpha: 0.75 });
      }, this._kaelSkillArt());
      // 카엘 스킬 그림 버튼 — 쿨타임이 다 되면 금빛 테두리가 숨쉰다
      if (this._kaelSkillArt()) {
        const g1 = this.btnGfx.skill1;
        const cd1 = (this.game && this.game.cooldowns && this.game.cooldowns.skill1) || 0;
        const sb1 = b.skill1;
        const pr = sb1.press > 0 ? 1 - sb1.press / 0.16 : 0;
        const r1 = sb1.r * (1 - pr * 0.06);
        if (cd1 <= 0) {
          const pulse = 0.5 + 0.5 * Math.sin(t * 5);
          g1.circle(sb1.x, sb1.y, r1 + 5 + pulse * 3).stroke({ width: 2.2, color: 0xffd166, alpha: 0.30 + 0.35 * pulse });
        }
      }

      ring(b.skill2, 'skill2', 0xb98bff, (btn, r, g) => {
        const x = btn.x, y = btn.y, s = r / 41;
        const pts = [];
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * G.TAU - Math.PI / 2;
          const rad = (i % 2 === 0 ? 15 : 6) * s;
          pts.push(x + Math.cos(a) * rad, y + Math.sin(a) * rad);
        }
        g.poly(pts).fill({ color: 0xe6d6ff, alpha: 0.96 });
        g.circle(x, y, 3 * s).fill({ color: 0xffffff, alpha: 0.95 });
        g.moveTo(x-20*s,y+8*s).lineTo(x-20*s,y-10*s).lineTo(x-8*s,y-20*s).stroke({width:2.3*s,color:0xd8baff,alpha:.8});
        g.moveTo(x+20*s,y+8*s).lineTo(x+20*s,y-10*s).lineTo(x+8*s,y-20*s).stroke({width:2.3*s,color:0xd8baff,alpha:.8});
      });
      const priorJumpGlyph = this._textCache.jumpGlyph;
      if (priorJumpGlyph) priorJumpGlyph.visible = !hasJump;
      ring(b.jump, 'jump', 0x91caff, (btn, r, g) => {
        this._text('jumpGlyph', '↑', G.style({fontSize:32,fill:0xe2f2ff,fontWeight:'900'}), this.gBtn.jump).position.set(btn.x-12,btn.y-23);
      }, hasJump);
      ring(b.potion, 'potion', 0x7df1aa, (btn, r, g) => {
        g.roundRect(btn.x - 10, btn.y - 12, 20, 25, 5).fill({color:0x9fffe0,alpha:.85});
        g.roundRect(btn.x - 8, btn.y - 3, 16, 13, 3).fill({color:0x19b987,alpha:.95});
        g.rect(btn.x - 6, btn.y - 18, 12, 7).fill({color:0xd9fff1});
        g.moveTo(btn.x - 5,btn.y - 8).lineTo(btn.x - 5,btn.y + 6).stroke({width:2,color:0xffffff,alpha:.75});
      }, hasPotionArt);
      ring(b.dodge, 'dodge', 0xffffff, (btn, r, g) => {
        const x = btn.x, y = btn.y, s = r / 37;
        const a0 = Math.PI * 0.25, a1 = Math.PI * 1.55;
        g.beginPath();
        g.moveTo(x + Math.cos(a0) * 11 * s, y + 2 * s + Math.sin(a0) * 11 * s);
        g.arc(x, y + 2 * s, 11 * s, a0, a1);
        g.stroke({ width: 3.2 * s, color: 0xffffff, alpha: 0.92 });
        g.poly([x + 9 * s, y - 12 * s, x + 16 * s, y - 6 * s, x + 6 * s, y - 3 * s])
          .fill({ color: 0xffffff, alpha: 0.92 });
      }, hasDodge);

      // 협동(리아 · 성광 협공) — 게이지 링은 btnFx 에서 매 프레임 그린다
      const g = this.btnGfx.coop;
      const cb = b.coop;
      const cpress = cb.press > 0 ? 1 - cb.press / 0.16 : 0;
      g.circle(cb.x, cb.y, cb.r + 8).fill({ color: 0xffd166, alpha: 0.08 });
      g.circle(cb.x, cb.y, cb.r).fill({ color: 0x140f04, alpha: 0.86 });
      g.circle(cb.x, cb.y, cb.r).stroke({ width: 2.4, color: 0xc9a86a, alpha: 0.85 });
      g.circle(cb.x, cb.y, cb.r * 0.84).stroke({ width: 1, color: 0xffe9a8, alpha: 0.2 });
      g.circle(cb.x, cb.y - cb.r * 0.42, cb.r * 0.7).fill({ color: 0xffe9a8, alpha: 0.05 + cpress * 0.12 });
      g.poly([cb.x, cb.y - cb.r - 6, cb.x + 4, cb.y - cb.r - 12, cb.x, cb.y - cb.r - 18, cb.x - 4, cb.y - cb.r - 12])
        .fill({ color: 0xffd166, alpha: 0.85 });

      // AUTO 토글 — Step 23 : "자동 켜짐"/"자동 꺼짐" 그림 (모드 이름은 그림 아래 한 줄)
      const ag = this.btnGfx.auto;
      const a = b.auto;
      const on = this.game && this.game.autoMode !== 'manual';
      const artW = a.w, artH = a.w / 3;
      const artTop = a.y - a.h / 2 + 2;
      if (this.autoArt) {
        const tex = on ? G.Assets.tex.uiAutoOn : G.Assets.tex.uiAutoOff;
        if (tex && this.autoArt.texture !== tex) this.autoArt.texture = tex;
        this.autoArt.visible = !!tex;
        this.autoArt.width = artW;
        this.autoArt.height = artH;
        this.autoArt.x = a.x;
        this.autoArt.y = (artTop + artH / 2) + (a.press > 0 ? 1.5 : 0);
      }
      // 켜짐 상태는 그림 자체가 말해 준다 — 버튼 뒤에 옅은 빛만 깔아 준다
      if (on) {
        ag.roundRect(a.x - a.w / 2 + 6, artTop + 4, a.w - 12, artH - 8, 12)
          .fill({ color: 0x7fd8ff, alpha: 0.05 });
      }
      this.autoModeText.x = a.x;
      this.autoModeText.y = artTop + artH + 5;

      // 판정 표시 토글 (Step 10-2) — 2.5D 히트박스·피격 박스를 화면에 그린다. H 키와 같은 상태
      const jg = this.btnGfx.judge;
      const jj = b.judge;
      const jOn = !!(this.game && this.game.debugBoxes);
      const jpress = jj.press > 0 ? 1 - jj.press / 0.16 : 0;
      const jw = jj.w * (1 - jpress * 0.05);
      const jh = jj.h * (1 - jpress * 0.05);
      jg.roundRect(jj.x - jw / 2, jj.y - jh / 2, jw, jh, 11)
        .fill({ color: jOn ? 0x0f3a2a : 0x0a1626, alpha: jOn ? 0.92 : 0.62 });
      jg.roundRect(jj.x - jw / 2, jj.y - jh / 2, jw, jh, 11)
        .stroke({ width: 1.6, color: jOn ? 0x54ffa8 : 0x8aa6c0, alpha: jOn ? 0.95 : 0.55 });
      jg.circle(jj.x - jw / 2 + 15, jj.y, 4.2).fill({ color: jOn ? 0x54ffa8 : 0x5a708a, alpha: 0.95 });
      const jt = this._text('judge', '판정', G.style({ fontSize: 13, fontWeight: '900', fill: 0xd8ffe8 }), this.gBtn.judge);
      jt.anchor.set(0.5); jt.x = jj.x - 2; jt.y = jj.y;
      jt.style.fill = jOn ? 0xd8ffe8 : 0xc2d4e6;
      const jsb = this._text('judgeSub', 'ON', G.style({ fontSize: 9, fontWeight: '800', fill: 0x9fe8b8 }), this.gBtn.judge);
      jsb.anchor.set(0.5); jsb.x = jj.x + jw / 2 - 14; jsb.y = jj.y + 1;
      if (jsb.text !== (jOn ? 'ON' : 'OFF')) jsb.text = jOn ? 'ON' : 'OFF';
      jsb.style.fill = jOn ? 0x9fe8b8 : 0x7d93ab;

      // 음소거 아이콘 (지역·타이머 그룹 위)
      const mg = this.muteG;
      if (mg) mg.clear();
      const mx = b.mute.x, my = b.mute.y;
      if (mg) {
        mg.poly([mx - 9, my - 4, mx - 4, my - 4, mx + 1, my - 9, mx + 1, my + 9, mx - 4, my + 4, mx - 9, my + 4])
          .fill({ color: 0xffffff, alpha: 0.85 });
        if (this.game && this.game.muted) {
          mg.moveTo(mx + 5, my - 6).lineTo(mx + 13, my + 6).stroke({ width: 2, color: 0xff7a8a, alpha: 0.95 });
          mg.moveTo(mx + 13, my - 6).lineTo(mx + 5, my + 6).stroke({ width: 2, color: 0xff7a8a, alpha: 0.95 });
        } else {
          mg.arc(mx + 2, my, 7, -0.9, 0.9).stroke({ width: 2, color: 0xffffff, alpha: 0.75 });
          mg.arc(mx + 2, my, 11, -0.8, 0.8).stroke({ width: 2, color: 0xffffff, alpha: 0.45 });
        }
      }
      // 퍼펙트 회피 창: 회피 버튼 발광 (그림 버튼이라도 사용 가능할 때는 은은한 빛깔을 깐다)
      if (this.game && this.game.perfectWindow) {
        const pulse = 0.5 + 0.5 * Math.sin(t * 18);
        const db = b.dodge;
        const dg = this.btnFxGfx.dodge;
        dg.circle(db.x, db.y, db.r + 10 + pulse * 8).stroke({ width: 3, color: 0xffffff, alpha: 0.35 + 0.45 * pulse });
        dg.circle(db.x, db.y, db.r + 2).fill({ color: 0xffffff, alpha: 0.08 + 0.12 * pulse });
      }
      /* Step 24 — 그림 버튼 용검: 좌우 이동 아치 버튼 위 은은한 빛깔 (눌린 쪽만 진하게) */
      const mv = this.artBtns && { left: this.artBtns.moveLeft, right: this.artBtns.moveRight };
      if (mv && mv.left && mv.right) {
        const lg = this.btnFxGfx.moveLeft, rg = this.btnFxGfx.moveRight;
        lg.circle(b.moveLeft.x, b.moveLeft.y, b.moveLeft.r + 2).fill({ color: 0xffd166, alpha: moveL ? 0.14 : 0.04 });
        rg.circle(b.moveRight.x, b.moveRight.y, b.moveRight.r + 2).fill({ color: 0xffd166, alpha: moveR ? 0.14 : 0.04 });
      }
    }

    /* ---------- 입력 ---------- */
    pointerDown(x, y, id) {
      const b = this.buttons;
      const hit = (key, pad = 0) => this._hitCircle(key, x, y, pad);
      const pa = this._local(this.gArea, x, y);
      if (G.dist(pa.x, pa.y, b.pause.x, b.pause.y) <= b.pause.r + 6) { this.input.pause = true; b.pause.press = 0.16; return; }
      if (G.dist(pa.x, pa.y, b.mute.x, b.mute.y) <= b.mute.r + 6) { this.input.mute = true; b.mute.press = 0.16; return; }
      // 판정 표시 토글 (Step 10-2) — 일시정지·사운드 옆 상단 HUD
      const jd = this.buttons.judge;
      const ju = this._local(this.gBtn.judge, x, y);
      if (Math.abs(ju.x - jd.x) < jd.w / 2 + 6 && Math.abs(ju.y - jd.y) < jd.h / 2 + 8) {
        this.input.judge = true; jd.press = 0.16; return;
      }
      const ax = b.auto;
      const au = this._local(this.gBtn.auto, x, y);
      if (Math.abs(au.x - ax.x) < ax.w / 2 + 4 && Math.abs(au.y - ax.y) < ax.h / 2 + 4) {
        this.input.auto = true; ax.press = 0.16; return;
      }
      if (hit('attack', 10)) { this.input.attack = true; b.attack.press = 0.16; return; }
      if (hit('coop', 10)) { this.input.coop = true; b.coop.press = 0.16; return; }
      if (hit('jump', 8)) { this.input.jump = true; b.jump.press = 0.16; return; }
      if (hit('potion', 8)) { this.input.potion = true; b.potion.press = 0.16; return; }
      if (hit('skill1', 8)) { this.input.skill1 = true; b.skill1.press = 0.16; return; }
      if (hit('skill2', 8)) { this.input.skill2 = true; b.skill2.press = 0.16; return; }
      if (hit('dodge', 8)) { this.input.dodge = true; b.dodge.press = 0.16; return; }
      /* Step 24 — 좌우 이동 아치 버튼: 누르고 있는 동안 그 방향으로 걷는다.
         조이스틱 영역보다 먼저 판정해야 손가락이 조이스틱으로 빠지지 않는다. */
      if (hit('moveLeft', 12)) { this.hold.left = id; b.moveLeft.press = 0.16; return; }
      if (hit('moveRight', 12)) { this.hold.right = id; b.moveRight.press = 0.16; return; }
      // 조이스틱 — 가로: 왼쪽 아래, 세로: 좌우 이동 아치 왼쪽 여백
      const band = (this.L && this.L.band) || { y: 0, h: G.H };
      const reg = this.mode === 'portrait'
        ? { x0: 0, x1: Math.min(this.vw * 0.34, 170 * (this.vw / 390)), y0: band.y + band.h + 16, y1: this.vh }
        : { x0: 0, x1: G.W * 0.52, y0: G.H * 0.35, y1: G.H };
      if (x >= reg.x0 && x <= reg.x1 && y >= reg.y0 && y <= reg.y1) {
        const p = this._local(this.gJoy, x, y);
        const j = this.joy;
        j.active = true; j.id = id;
        j.bx = G.clamp(p.x, 70, 300);
        j.by = G.clamp(p.y, 430, 660);
        j.kx = j.bx; j.ky = j.by;
        this._drawJoystick();
      }
    }

    pointerMove(x, y, id) {
      /* Step 24 — 이동 버튼을 잡은 손가락이 버튼 밖으로 슬라이드하면 방향을 갈아탄다 */
      if (this.hold.left === id && !this._hitCircle('moveLeft', x, y, 12)) this.hold.left = null;
      if (this.hold.right === id && !this._hitCircle('moveRight', x, y, 12)) this.hold.right = null;
      const j = this.joy;
      if (j.active && j.id !== id) return;
      const p = this._local(this.gJoy, x, y);
      const dx = p.x - j.bx, dy = p.y - j.by;
      const d = Math.hypot(dx, dy);
      const max = j.r * 0.72;
      const k = d > max ? max / d : 1;
      j.kx = j.bx + dx * k;
      j.ky = j.by + dy * k;
      j.vx = d > 6 ? (dx * k) / max : 0;
      j.vy = d > 6 ? (dy * k) / max : 0;
      this._drawJoystick();
    }

    pointerUp(x, y, id) {
      /* Step 24 — 이동 버튼을 잡은 손가락이 떨어지면 걷기를 멈춘다 */
      if (this.hold.left === id) this.hold.left = null;
      if (this.hold.right === id) this.hold.right = null;
      const j = this.joy;
      if (j.active && j.id === id) {
        j.active = false; j.id = null;
        j.kx = j.bx; j.ky = j.by;
        j.vx = 0; j.vy = 0;
        this._drawJoystick();
      }
    }

    releaseMovement() {
      this.hold.left = this.hold.right = null;
      const j = this.joy;
      const refresh = j.active || j.vx || j.vy;
      j.active = false; j.id = null; j.vx = 0; j.vy = 0;
      j.kx = j.bx; j.ky = j.by;
      if (refresh) this._drawJoystick();
    }

    consume() {
      const i = this.input;
      /* Step 24 — 좌우 이동 아치 버튼·키보드 A/D·조이스틱을 한 값으로 합친다 */
      const holdX = (this.hold.right ? 1 : 0) - (this.hold.left ? 1 : 0);
      const keys = (this.game && this.game.keys) || {};
      const keyX = (keys.ArrowRight || keys.d ? 1 : 0) - (keys.ArrowLeft || keys.a ? 1 : 0);
      const moveX = Math.abs(this.joy.vx) > 0.12 ? this.joy.vx : (holdX || keyX);
      const out = {
        attack: i.attack, skill1: i.skill1, skill2: i.skill2, dodge: i.dodge,
        auto: i.auto, pause: i.pause, mute: i.mute, potion: i.potion, jump: i.jump, coop: i.coop, judge: i.judge,
        moveX: moveX, moveY: this.joy.vy,
      };
      i.attack = i.skill1 = i.skill2 = i.dodge = i.auto = i.pause = i.mute = i.potion = i.jump = i.coop = i.judge = false;
      return out;
    }

    /* 출전 캐릭터·스킨을 HUD 이름판·초상에 반영한다 (Step 7) */
    setHero(C, skin) {
      if (!C) return;
      if (this.nameText) this.nameText.text = 'Lv.1 ' + C.name;
      if (this.classText) this.classText.text = C.role + ' · GUARDIAN';
      const path = (G.CHARS && G.CHARS.portrait) ? G.CHARS.portrait(C.key, skin || 'basic') : null;
      if (!path) return;
      G.Assets._img(path).then((img) => {
        const t = PIXI.Texture.from(img);
        t.source.scaleMode = 'linear';
        this.portrait.texture = t;
        this.portrait.width = this.portraitW;
        this.portrait.height = this.portraitH;
      }).catch(() => {});
    }

    /* ---------- 갱신 ---------- */
    update(dt, game) {
      const b = this.buttons;
      ['attack', 'skill1', 'skill2', 'dodge', 'auto', 'pause', 'mute', 'potion', 'jump', 'coop', 'judge', 'moveLeft', 'moveRight'].forEach((k) => {
        if (b[k].press > 0) b[k].press = Math.max(0, b[k].press - dt);
      });
      /* Step 24 — 조이스틱이 아니라 좌우 이동 버튼으로 걷고 있으면 커널을 버튼 쪽으로 끌어다 준다
         (조이스틱 커널이 제자리에 남아 보이는 현상 방지) */
      if (this.hold && (this.hold.left || this.hold.right)) {
        const which = this.hold.right ? this.buttons.moveRight : this.buttons.moveLeft;
        const j2 = this.joy;
        if (j2 && !j2.active) { j2.kx = which.x; j2.ky = which.y; }
      }

      const kael = game.kael;
      const g = this.bars;
      g.clear();
      // Step 23 — 채움 영역은 성문 체력바 틀의 안쪽 트랙(구멍)을 그대로 따른다
      const hole = this._hpHole();
      const bx = hole.x + 2, bw = hole.w - 4;
      const by = hole.y + 2, bh = hole.h - 4;

      // HP: 늦게 따라오는 잔상(피해량) 위에 실제 HP
      const hpP = G.clamp(kael.hp / kael.hpMax, 0, 1);
      this.hpGhost = Math.max(hpP, this.hpGhost - dt * 0.55);
      g.roundRect(bx, by, bw, bh, 5).fill({ color: C.hpDark, alpha: 0.95 });
      g.roundRect(bx + 1, by + 1, (bw - 2) * this.hpGhost, bh - 2, 4).fill({ color: 0xff8fa0, alpha: 0.55 });
      g.roundRect(bx + 1, by + 1, (bw - 2) * hpP, bh - 2, 4).fill({ color: C.hp, alpha: 0.98 });
      g.roundRect(bx + 1, by + 1, (bw - 2) * hpP, (bh - 2) * 0.46, 3).fill({ color: C.hpTop, alpha: 0.45 });
      g.roundRect(bx + 1, by + bh - 5, (bw - 2) * hpP, 3, 2).fill({ color: 0x0a5b2c, alpha: 0.5 });
      g.roundRect(bx, by, bw, bh, 5).stroke({ width: 1.2, color: 0x9fe8b8, alpha: 0.55 });
      this._hpTrack = { x: bx, y: by, w: bw, h: bh };
      this._hpFill = { x: bx, y: by, w: bw * hpP, h: bh };
      for (let i = 1; i < 6; i++) {
        g.rect(bx + (bw / 6) * i, by + 1, 1, bh - 2).fill({ color: 0x03140b, alpha: 0.5 });
      }
      // 저체력 경고
      if (hpP < 0.3) {
        const pulse = 0.5 + 0.5 * Math.sin(game.time * 9);
        g.roundRect(bx - 1, by - 1, bw + 2, bh + 2, 6).stroke({ width: 2, color: 0xff5b6e, alpha: 0.25 + 0.5 * pulse });
      }

      // MP
      const my = hole.y + hole.h + 8, mh = 8;
      const mpP = G.clamp(kael.mp / kael.mpMax, 0, 1);
      this.mpGhost = G.lerp(this.mpGhost, mpP, 1 - Math.pow(0.002, dt));
      g.roundRect(bx, my, bw, mh, 4).fill({ color: C.mpDark, alpha: 0.95 });
      g.roundRect(bx + 1, my + 1, (bw - 2) * mpP, mh - 2, 3).fill({ color: C.mp, alpha: 0.95 });
      g.roundRect(bx + 1, my + 1, (bw - 2) * mpP, (mh - 2) * 0.45, 2).fill({ color: 0xbfe3ff, alpha: 0.5 });
      g.roundRect(bx, my, bw, mh, 4).stroke({ width: 1, color: 0x9fd0ff, alpha: 0.5 });
      // 흐르는 빛
      const sweep = ((game.time * 0.35) % 1) * bw;
      g.rect(bx + sweep, my + 1, 12, mh - 2).fill({ color: 0xffffff, alpha: 0.10 });

      if (this.hpNum.text !== `${Math.ceil(kael.hp)}/${kael.hpMax}`) this.hpNum.text = `${Math.ceil(kael.hp)}/${kael.hpMax}`;
      this.hpNum.x = bx + bw - this.hpNum.width - 6; this.hpNum.y = by - 1;
      if (this.mpNum.text !== `${Math.floor(kael.mp)}/${kael.mpMax}`) this.mpNum.text = `${Math.floor(kael.mp)}/${kael.mpMax}`;
      this.mpNum.x = bx + bw - this.mpNum.width - 6; this.mpNum.y = my - 2;

      // 타이머
      const tStr = G.fmtTime(game.timeLeft);
      if (this.timerText.text !== tStr) this.timerText.text = tStr;
      this.timerText.style.fill = game.phase === 'boss' ? 0xffc2ca : (game.timeLeft < 11 ? 0xffd166 : 0xffffff);

      // 지역명
      const zi = game.zoneInfo ? game.zoneInfo() : null;
      const area = zi ? zi.area : ((game.phase === 'boss' || game.phase === 'bossIntro' || game.phase === 'victory') ? '폐허의 왕좌' : '폐허의 거리');
      if (this.areaText.text !== area) this.areaText.text = area;
      if (zi) {
        const lbl = zi.order + '스테이지 · ' + zi.zoneName;
        if (this.mapLabel.text !== lbl) this.mapLabel.text = lbl;
      }

      // 보스 HP — Step 26 : B안 3층 (빈 틀 → 붉은 잔량 필 → 저체력 사선)
      this.bossG.clear();
      this.bossGhostG.clear();
      this.bossTicks.clear();
      if (game.boss && game.boss.alive) {
        const p = G.clamp(game.boss.hp / game.boss.hpMax, 0, 1);
        const B = this.bossUI || { track: { x: 330, y: 54, w: 418, h: 23 }, name: { x: 640, y: 29 }, badge: { x: 626, y: 26 } };
        const T = B.track;
        if (this.bossFrame) this.bossFrame.visible = true;
        /* Step 31 — 단계가 바뀌면 빈 틀 그림만 갈아 끼운다(같은 게이지 홈 좌표). */
        const phKeyNow = game.boss.phaseKey || 'P1';
        if (this.bossFrame && this._framePhase !== phKeyNow) {
          this._framePhase = phKeyNow;
          this.bossFrame.texture = this._bossFrameTex(this.bossPortrait, phKeyNow);
          if (this.bossUI) this.bossUI.phase = phKeyNow;
        }
        // ① 안쪽을 살짝 어둡게 — 석조 틀 자체의 어두운 홈을 한 번 더 눌러 붉은 잔량이 뜨게 한다
        this.bossGhostG.roundRect(T.x, T.y, T.w, T.h, 3).fill({ color: 0x14060a, alpha: 0.55 });
        // ② 잔상(방금 잃은 체력) — 붉은 필 뒤에 살색으로 남는다
        const ghostP = this.bossGhost();
        this.bossGhostG.roundRect(T.x, T.y, T.w * ghostP, T.h, 3).fill({ color: 0xffb0b8, alpha: 0.20 });
        /* Step 29 — 방금 잃은 구간[지금 HP..잔상 HP]에 황동 띠 아트를 남긴다 */
        this._drawBossTrail(T, p, ghostP);
        // ③ 붉은 잔량 필 — 원본을 늘리지 않고 마스크로 오른쪽만 HP% 만큼 잘라 낸다
        const ft = G.Assets.tex.uiBossFill;
        if (this.bossFill && ft && ft.source) {
          const fs = ft.source.width / 1774;                    // 배포용 WebP 배율
          const fx = UI.bossFill.x0 * fs, fy = UI.bossFill.y0 * fs;
          const fw = (UI.bossFill.x1 - UI.bossFill.x0) * fs, fh = (UI.bossFill.y1 - UI.bossFill.y0) * fs;
          if (!this.bossFill.__cropped) {
            this.bossFill.texture = new PIXI.Texture({ source: ft.source, frame: new PIXI.Rectangle(fx, fy, fw, fh) });
            this.bossFill.__cropped = true;
          }
          const kx = Math.max(T.w / fw, (T.h * 0.92) / fh);   // Step 31 — 홈 높이에도 맞춘다(가로는 마스크가 자른다)
          this.bossFill.visible = true;
          this.bossFill.width = fw * kx;
          this.bossFill.height = fh * kx;
          this.bossFill.position.set(T.x, T.y + (T.h - fh * kx) / 2);
          this.bossMask.position.set(T.x - 1, T.y - 1);
          this.bossMask.width = T.w * p + 1;
          this.bossMask.height = T.h + 2;
        }
        // ④ 저체력 경고 사선 — HP 35% 아래에서 천천히 깜박. 원운 그대로 쓰되 바 안으로만 보이게 잘라 낸다
        if (this.bossSlash) {
          if (p < 0.35) {
            const st = G.Assets.tex.uiBossSlash;
            const ss = st && st.source ? st.source.width / 1536 : 1;
            const bx = 292 * ss, by = 168 * ss, bwid = (1214 - 292) * ss, bhei = (881 - 168) * ss;
            if (!this.bossSlash.__cropped) {
              if (st && st.source) this.bossSlash.texture = new PIXI.Texture({ source: st.source, frame: new PIXI.Rectangle(bx, by, bwid, bhei) });
              this.bossSlash.__cropped = true;
            }
            // 사선 각도를 지키려면 높이를 크게 두고 바 높이만큼만 보여야 한다
            const ksy = T.w / bwid;
            this.bossSlash.visible = true;
            this.bossSlash.width = T.w;
            this.bossSlash.height = bhei * ksy;
            this.bossSlash.position.set(T.x, T.y + T.h / 2 - (bhei * ksy) / 2);
            this.bossSlash.alpha = this._slashAlpha(game.time || 0);
            this.bossSlashMask.position.set(T.x - 1, T.y - 1);
            this.bossSlashMask.width = T.w + 2;
            this.bossSlashMask.height = T.h + 2;
          } else {
            this.bossSlash.visible = false;
          }
        }
        this._bossTrack = { x: T.x, y: T.y, w: T.w, h: T.h };
        this._bossFill = { x: T.x, y: T.y, w: T.w * p, h: T.h };
        for (let i = 1; i < 10; i++) {
          this.bossTicks.rect(T.x + (T.w / 10) * i, T.y, 1, T.h).fill({ color: 0x1a0408, alpha: 0.38 });
        }
        this.bossName.text = game.boss.name;
        this.bossName.alpha = 1;
        this.bossHpText.text = `${G.num(game.boss.hp)} / ${G.num(game.boss.hpMax)}`;
        this.bossHpText.alpha = 1;
        this.bossHpText.y = T.y + T.h / 2;
        // 페이즈 배지 — P1/P2/P3 색·단계 점·전환 시 한 번 튀는 피드백 (Step 19)
        const ph = game.boss.phaseKey || 'P1';
        if (this.bossPhaseText.text !== ph) this.bossPhaseText.text = ph;
        const col = ph === 'P3' ? 0x8fe8ff : ph === 'P2' ? 0xff8a99 : 0xffe9a8;
        this.bossPhaseText.style.fill = col;
        this.bossPhaseText.alpha = 1;
        const bdShow = !(B.staged && !B.portrait);      // Step 31 — 가로는 깃발 숫자가 단계를 알린다
        if (this._badgeKey !== ph) { this._badgeKey = ph; this._badgeT = 0.55; }
        if (this._badgeT > 0) this._badgeT = Math.max(0, this._badgeT - dt);
        const bs = 1 + 0.45 * (this._badgeT / 0.55);
        this.bossPhaseText.scale.set(bs, bs);
        // 배지 판·단계 점은 보스 바를 그리는 이 그래픽에 함께 그림
        const bd = B.badge;
        const bw = bd.w || 52, bh = bd.h || 22;
        if (bdShow) {
          this.bossG.roundRect(bd.x, bd.y, bw, bh, bw > 40 ? 7 : 5).fill({ color: 0x140a06, alpha: 0.92 });
          this.bossG.roundRect(bd.x, bd.y, bw, bh, bw > 40 ? 7 : 5).stroke({ width: 1.6, color: col, alpha: 0.95 });
        }
        // 단계 점은 배지 왼쪽으로 — 세로는 바 안쪽 한 줄이라 자리가 없어 배지 색으로만 알린다
        if (!B.portrait) {
          const total = (game.boss.phases && game.boss.phases.length) || 2;
          const idx = game.boss.phaseIdx | 0;
          for (let i = 0; i < total; i++) {
            const px2 = bdShow ? bd.x - 8 - i * 11 : T.x + T.w - 10 - i * 11;      // 단계 점은 배지 왼쪽으로 (배지가 없으면 바 오른 끝)
            diamond(this.bossG, px2, bd.y + 11, 3.6, i <= idx ? col : 0x33455a, i <= idx ? 0.95 : 0.55);
          }
        }
        this.bossPips.visible = false;      // 판은 bossG 에 그린다 (한 그룹으로 정렬) 
      } else {
        if (this.bossFrame) this.bossFrame.visible = false;
        if (this.bossFill) this.bossFill.visible = false;
        if (this.bossSlash) this.bossSlash.visible = false;
        if (this.bossTrail) this.bossTrail.visible = false;
        if (this.bossTrailMask) this.bossTrailMask.clear();
        this._bossTrail = null;
        this._bossFill = null;
        this._bossTrack = null;
        this.bossName.alpha = 0;
        this.bossHpText.alpha = 0;
        this.bossPhaseText.alpha = 0;
        this._bossGhostP = 1;
        this._badgeKey = null;
      }

      // 콤보
      const combo = game.combo;
      if (combo >= 2) {
        this.comboText.text = String(combo);
        const a = Math.min(1, (game.comboT || 1) * 1.6);
        this.comboText.alpha = a;
        this.comboSub.alpha = a * 0.9;
        this.comboSub.x = 42 + this.comboText.width;
        this.comboText.style.fontSize = 34 + Math.min(20, combo * 1.2);
        this.comboText.style.fill = combo >= 20 ? 0xfff2b0 : 0xffe9a8;
      } else {
        this.comboText.alpha = 0;
        this.comboSub.alpha = 0;
      }

      // 프롬프트
      if (game.promptT > 0) {
        game.promptT -= dt;
        this.promptText.text = game.promptMsg;
        const p = 1 - game.promptT / game.promptMax;
        this.promptText.alpha = p < 0.15 ? p / 0.15 : p > 0.7 ? (1 - p) / 0.3 : 1;
        this.promptText.scale.set(1 + 0.1 * Math.sin(p * Math.PI * 3));
      } else {
        this.promptText.alpha = 0;
      }

      // 페이즈 배너
      if (game.phaseBanner > 0) {
        game.phaseBanner -= dt;
        this.phaseText.text = game.phaseMsg;
        this.phaseText.alpha = Math.min(1, game.phaseBanner);
      } else this.phaseText.alpha = 0;

      // 쿨다운 (부채꼴 스윕)
      const cd = game.cooldowns;
      Object.keys(this.btnFxGfx || {}).forEach((k) => this.btnFxGfx[k].clear());
      const sweepCd = (key, btn, cur, max) => {
        const t2 = this.cdTexts[key];
        const fx = this.btnFxGfx[key];
        // 그림 버튼(카엘 스킬·회피)은 부채꼴로 덮지 않고 테두리 진행 호로 남은 시간을 보여 준다
        const ringStyle = (key === 'skill1' && this._kaelSkillArt())
          || (key === 'dodge' && this.artBtns && this.artBtns.dodge && this.artBtns.dodge.sprite.visible);
        if (cur > 0) {
          const p = G.clamp(cur / max, 0, 1);
          t2.visible = cur >= 0.1;
          t2.text = cur.toFixed(1) + "s";
          t2.x = btn.x; t2.y = btn.y;
          if (ringStyle) {
            fx.arc(btn.x, btn.y, btn.r - 1, -Math.PI / 2, -Math.PI / 2 + G.TAU * p)
              .stroke({ width: 4.5, color: 0x8fc4ff, alpha: 0.95 });
            t2.y = btn.y + (key === 'dodge' ? 22 : 21);      // 그림 속 모래시계를 가리지 않게 아래쪽에 남은 초를 둔다
          } else {
            fx.moveTo(btn.x, btn.y);
            fx.arc(btn.x, btn.y, btn.r * 0.98, -Math.PI / 2, -Math.PI / 2 + G.TAU * p);
            fx.closePath();
            fx.fill({ color: 0x02060c, alpha: 0.55 });
          }
        } else t2.visible = false;
        // 준비 여부 — 다 되면 버튼 아래에 초록 '준비', 키 표시도 밝아진다 (Step 19)
        const rt = this.readyTexts[key];
        if (rt) {
          const ready = cur <= 0;
          rt.visible = ready;
          if (ready) rt.alpha = 0.86 + 0.14 * Math.sin(game.time * 4 + (key === 'skill2' ? 1.4 : 0));
        }
        const kt = this.keyTexts[key];
        if (kt) {
          kt.style.fill = cur > 0 ? 0x88a4c0 : 0xdff2ff;
          kt.alpha = cur > 0 ? 0.62 : 0.95;
        }
      };
      sweepCd('skill1', b.skill1, cd.skill1, game.skillMax.skill1);
      sweepCd('skill2', b.skill2, cd.skill2, game.skillMax.skill2);
      sweepCd('dodge', b.dodge, kael.dodgeCD, 2.4);
      this._drawCoop(game);

      // 물약 수량 및 버프 잔여시간 게이지
      this.potionLabel.text = String(game.potions);
      this.potionLabel.x = b.potion.x + b.potion.r * 0.40;
      this.potionLabel.y = b.potion.y + b.potion.r * 0.72 - 0.5;
      this.buffG.clear();
      if (game.buffTime > 0) {
        this.buffG.roundRect(862, 671, 104, 5, 2).fill({ color: 0x17452c, alpha: 0.9 });
        this.buffG.roundRect(862, 671, 104 * game.buffTime / 8, 5, 2).fill({ color: 0x71ffac });
      }
      this._drawAuto(game);
      this._drawButtons();
      this._drawJoystick();
      this._drawCue(game);
      this._drawDodgeFx(dt, game);

      // 미니맵 점
      const m = this.minimapDots;
      m.clear();
      const mx = 1086, my2 = 56, mw = 178, mh2 = 108;
      const toMap = (wx, wy) => [mx + G.clamp((wx - 100) / 1250, 0, 1) * (mw - 16) + 8, my2 + G.clamp((wy - 480) / 190, 0, 1) * (mh2 - 26) + 16];
      game.enemies.forEach((e) => {
        if (!e.alive) return;
        const [px, py] = toMap(e.x, e.y);
        m.circle(px, py, 3).fill({ color: 0xff5566, alpha: 0.95 });
      });
      if (game.boss && game.boss.alive) {
        const [px, py] = toMap(game.boss.x, game.boss.y);
        m.circle(px, py, 5.5).fill({ color: 0xffb03a, alpha: 1 });
        m.circle(px, py, 9).stroke({ width: 1.5, color: 0xffb03a, alpha: 0.6 });
      }
      const dots = [[game.kael, 0x6fdcff]];
      if (game.lia && game.lia.active && game.lia.obj) dots.push([game.lia.obj, 0xcf9bff]);
      dots.forEach(([h, col]) => {
        const [px, py] = toMap(h.x, h.y);
        m.circle(px, py, 3.6).fill({ color: col, alpha: 1 });
        m.circle(px, py, 6.5).stroke({ width: 1.2, color: col, alpha: 0.5 });
      });
      const [kx, ky] = toMap(game.kael.x, game.kael.y);
      m.moveTo(kx, ky).lineTo(kx + 22, ky - 10).lineTo(kx + 22, ky + 10).closePath().fill({ color: 0x9fe0ff, alpha: 0.18 });

      // 구역 진행 바 — 몇 구역 · 몇 웨이브를 지나고 있는지 한눈에
      if (zi) {
        const px = 1090, py = 168, pw = 170, ph = 6;
        m.roundRect(px, py, pw, ph, 3).fill({ color: 0x0a1626, alpha: 0.9 });
        const done = zi.waveCount ? G.clamp((zi.waveIndex + 1) / zi.waveCount, 0, 1) : 0;
        if (done > 0) m.roundRect(px, py, Math.max(5, pw * done), ph, 3).fill({ color: 0xffd166, alpha: 0.9 });
        (game.zones || []).forEach((z) => {
          if (!z.from || !zi.waveCount) return;
          const tx = px + pw * (z.from / zi.waveCount);
          m.rect(tx - 0.7, py - 2, 1.4, ph + 4).fill({ color: 0xdfeaff, alpha: 0.55 });
        });
        m.roundRect(px, py, pw, ph, 3).stroke({ width: 1, color: 0x9fc0e0, alpha: 0.35 });
      }
    }

    bossGhost() {
      const game = this.game;
      if (!game || !game.boss) return 1;
      const p = G.clamp(game.boss.hp / game.boss.hpMax, 0, 1);
      this._bossGhostP = Math.max(p, (this._bossGhostP === undefined ? p : this._bossGhostP) - 0.006);
      return this._bossGhostP;
    }

    /* Step 29 — 보스 체력바 피격 잔상(황동 띠).
       원본 2172×724 에서 황동 띠만 잘라(2140×80 → 배포 WebP 1000×37) 보스 바 폭에 놓고,
       붉은 잔량 필과 잔상 사이(방금 잃은 구간)만 마스크로 남긴다.
       바 높이가 얇은 세로 화면에서도 띠가 바 밖으로 나가지 않게 높이를 92%로 제한한다. */
    _drawBossTrail(T, p, ghostP) {
      const tr = this.bossTrail;
      const tex = G.Assets.tex ? G.Assets.tex.uiBossTrail : null;
      const lost = ghostP - p;
      if (!tr || !tex || !tex.source) return;
      if (lost <= 0.004) {
        tr.visible = false;
        this._bossTrail = null;
        return;
      }
      const k = T.w / tex.source.width;
      tr.visible = true;
      tr.width = T.w;
      tr.height = tex.source.height * k;
      /* Step 31 — 단계별 틀은 게이지 홈이 140/462 로 두꺼워져, 그림 비율대로만 두면
         잔상 띠가 바 높이의 43%밖에 안 됐다(묻혀 보인다). 트랙 높이의 60~85%로 맞춘다. */
      const hMin = T.h * 0.60, hMax = T.h * 0.85;
      if (tr.height < hMin) tr.height = hMin;
      if (tr.height > hMax) tr.height = hMax;
      tr.position.set(T.x, T.y + (T.h - tr.height) / 2);
      const mx = T.x + T.w * p;
      const mw = T.w * lost;
      if (this.bossTrailMask) {
        this.bossTrailMask.clear();
        this.bossTrailMask.rect(mx, T.y - 1, mw, T.h + 2).fill({ color: 0xffffff });
      }
      tr.alpha = 0.30 + 0.30 * G.clamp(lost / 0.06, 0, 1);   // 막 잃은 순간이 가장 밝고, 잔상이 따라오면 옅어진다
      this._bossTrail = { x: +mx.toFixed(1), y: +tr.y.toFixed(1), w: +mw.toFixed(1), h: +tr.height.toFixed(1),
        lost: +lost.toFixed(4), alpha: +tr.alpha.toFixed(3), bar: Math.round(T.w * 1000) / 1000 };
    }

    /* 협동 게이지 링 · 준비/지속/대기 상태 (매 프레임) */
    _drawCoop(game) {
      const b = this.buttons.coop;
      const g = this.btnFxGfx.coop;
      const max = game.coopMax || G.COOP.max;
      const p = G.clamp((game.coopGauge || 0) / max, 0, 1);
      const active = (game.coopActive || 0) > 0;
      const cooling = (game.coopCd || 0) > 0;
      const ready = p >= 0.999 && !active && !cooling;
      const t = performance.now() / 1000;
      const col = active ? 0xffe9a8 : ready ? 0xffd166 : 0x94a8c4;

      // 테두리 링(게이지) — 지속 중에는 남은 시간을 보여 준다
      const pp = active ? G.clamp(game.coopActive / G.COOP.dur, 0, 1) : p;
      if (pp > 0.002) {
        g.arc(b.x, b.y, b.r + 4, -Math.PI / 2, -Math.PI / 2 + G.TAU * pp)
          .stroke({ width: 5, color: col, alpha: ready || active ? 0.95 : 0.7 });
      }
      if (ready) {
        const pulse = 0.5 + 0.5 * Math.sin(t * 7);
        g.circle(b.x, b.y, b.r + 9 + pulse * 7).stroke({ width: 2.4, color: 0xffe9a8, alpha: 0.2 + 0.4 * pulse });
        g.circle(b.x, b.y, b.r).fill({ color: 0xffd166, alpha: 0.08 + 0.1 * pulse });
      }
      if (active) {
        g.circle(b.x, b.y, b.r + 7).stroke({ width: 2, color: 0xffe9a8, alpha: 0.55 });
      }

      const label = active ? String(Math.ceil(game.coopActive))
        : ready ? 'R'
          : (cooling ? String(Math.ceil(game.coopCd)) : 'R');
      if (this.coopGlyph.text !== label) this.coopGlyph.text = label;
      this.coopGlyph.style.fill = active ? 0xfff6e0 : ready ? 0xfff2c8 : 0xbcd0e8;
      const sub = active ? '협동 중' : ready ? '준비' : (cooling ? '대기' : Math.round(p * 95) + '%');
      if (this.coopLabel.text !== sub) this.coopLabel.text = sub;
      this.coopLabel.style.fill = active ? 0xffe9a8 : ready ? 0xffe9a8 : 0x9fb8d0;
      this.coopLabel.alpha = active || ready ? 1 : 0.9;
    }

    /* 정밀 회피 타이밍 표식 (Step 25) — 보스 '암흑의 심판' 반격 창(perfectWindow)에만
       카엘 머리 위에 회피 표식을 띄운다. 창이 닫히면 바로 사라진다.
       위치는 카엘 그림의 실제 화면 경계에서 계산한다 — 가로·세로·줌이 달라도 머리 위에 붙는다. */
    /* Step 27 — 회피 성공 표식. 발밑(월드 좌표)에 그리되 화면 픽셀 크기는 일정하게 유지한다.
       완벽 회피는 황동 잔상 두 줄·별빛 그림, 일반 회피는 짧은 잔상 한 줄 그림. */
    showDodgeSuccess(wx, wy, dir, perfect) {
      const T = (G.Assets && G.Assets.tex) || {};
      const tex = perfect ? T.uiDodgePerfect : T.uiDodgeNormal;
      if (!tex) return null;
      let e = this.dodgeFx.find((s) => !s.visible);
      if (!e) {
        if (this.dodgeFx.length >= 3) e = this.dodgeFx[0];
        else {
          e = new PIXI.Sprite(tex);
          this.root.addChild(e);
          this.dodgeFx.push(e);
        }
      }
      e.texture = tex;
      e.anchor.set(0, 0.5);
      e.visible = true;
      e.life = e.maxLife = perfect ? 0.62 : 0.5;
      e.wx = wx;
      e.wy = wy;
      e.dir = (dir || 1) >= 0 ? 1 : -1;
      e.perfect = !!perfect;
      this._dodgeFxLast = e;
      return e;
    }

    _drawDodgeFx(dt, game) {
      if (!this.dodgeFx || !this.dodgeFx.length) return;
      const world = game && game.scene ? game.scene.world : null;
      const sc = Math.max(0.0001, this.root.worldTransform.a);
      for (const e of this.dodgeFx) {
        if (!e.visible) continue;
        e.life -= dt;
        if (e.life <= 0) { e.visible = false; continue; }
        const age = 1 - e.life / e.maxLife;
        if (world && e.wx != null) {
          try {
            const gp = world.toGlobal(new PIXI.Point(e.wx, e.wy));
            const lp = this.root.toLocal(gp);
            e.x = lp.x;
            e.y = lp.y - 8 / sc;
          } catch (err) { /* 변환 실패 시 마지막 자리 유지 */ }
        }
        /* 좁은 세로 화면에서는 화면 폭의 1/3을 넘지 않게 줄인다 */
        const vw = (this.app && this.app.screen && this.app.screen.width) || G.W;
        const base = (Math.min(UI.dodgeFxW, vw * 0.34) / sc) * (e.perfect ? 1.08 : 1);
        const k = base / 640;
        e.scale.set(e.dir * k, k);
        /* 빠르게 나타나 천천히 사라진다 (알파는 항상 0~1) */
        e.alpha = Math.min(1, age / 0.10) * Math.min(1, Math.max(0, (1 - age) / 0.35));
      }
    }

    /* Step 29 — 점프로 피하는 패턴(심연 균열·봉인 파동·봉인 사선)의 점프 입력 타이밍.
       각 장판이 실제로 터지는 시각(at+dur)을 기준으로, 남은 장판 중 가장 이른 폭발까지 0.62초 이내면 켠다.
       점프 한 번의 공중 시간이 약 0.94초라 연속 장판도 한 번에 넘어간다.
       (회피 표식이 떠 있는 반격 창(perfectWindow) 중에는 회피 표식이 우선이다) */
    _jumpCueWindow(game) {
      const b = game && game.boss;
      if (!b || !b.alive) return null;
      const k = game.kael;
      /* Step 30 — 발구르기 지진파: 예고 중에는 "남은 예고 + 내 자리까지 걸리는 시간",
         파도가 나간 뒤에는 "내 x에 닿기까지 남은 시간"을 본다. 이미 공중이면 띄우지 않는다. */
      if (b.kind === 'stomp' && (b.state === 'windup' || b.wave)) {
        if (k && k.z > 40) return null;
        const speed = (b.cfg && b.cfg.speed) || 1500;
        const hx = k ? k.x : b.x;
        let left;
        if (b.wave) left = Math.max(0, (Math.abs(hx - b.wave.x0) - b.wave.band) / b.wave.speed);
        else left = Math.max(0, b.cfg.tele - b.stateT) + Math.max(0, Math.abs(hx - b.x) - 40) / speed;
        if (!(left <= 0.62)) return null;
        return { left: +left.toFixed(3), kind: 'stomp' };
      }
      if (b.state !== 'windup') return null;
      if (b.kind !== 'rift' && b.kind !== 'seal' && b.kind !== 'lane') return null;
      const qs = b.teleTargets || [];
      let left = Infinity;
      for (const q of qs) {
        if (!q || q.done) continue;
        const d = ((q.at || 0) + (q.dur || 0)) - (b.stateT || 0);
        if (d < left) left = d;
      }
      if (!(left <= 0.62)) return null;
      return { left: +left.toFixed(3), kind: b.kind };
    }

    _drawCue(game) {
      const dodgeTex = G.Assets.tex ? G.Assets.tex.uiCueDodge : null;
      const jumpTex = G.Assets.tex ? G.Assets.tex.uiCueJump : null;
      const k = game && game.kael;
      const alive = !!(k && k.state !== 'dead' && k.obj && k.obj.getBounds);
      const dodgeOn = !!(dodgeTex && game && game.perfectWindow && alive);
      const jw = (!dodgeOn && jumpTex && alive) ? this._jumpCueWindow(game) : null;
      const c = this.cue, jc = this.cueJump;
      if (c) { c.visible = dodgeOn; if (dodgeOn && c.texture !== dodgeTex) c.texture = dodgeTex; }
      if (jc) { jc.visible = !!jw; if (jw && jc.texture !== jumpTex) jc.texture = jumpTex; }
      this._jumpCue = jw;
      const on = dodgeOn ? c : (jw ? jc : null);
      if (!on) return;
      let bx = null;
      try { bx = k.obj.getBounds(); } catch (e) { bx = null; }
      if (!bx || !bx.width) { on.visible = false; if (on === jc) this._jumpCue = null; return; }
      const par = on.parent || this.root;
      const lp = par.toLocal(new PIXI.Point(bx.x + bx.width / 2, bx.y));
      const sc = Math.max(0.0001, (par.worldTransform ? par.worldTransform.a : 1));
      const t = game.time || 0;
      const pulse = 1 + 0.06 * Math.sin(t * 12);
      const size = (on === jc ? UI.cueJumpSize : UI.cueSize) / sc;
      on.width = size * pulse;
      on.height = size * pulse;
      on.x = lp.x;
      on.y = lp.y - 2 / sc;
      if (on === jc) {
        /* 나타날 때 부드럽게 — 폭발이 가까울수록 진해진다 */
        const fade = G.clamp((0.62 - (jw ? jw.left : 0)) / 0.14, 0, 1);
        on.alpha = (0.66 + 0.34 * (0.5 + 0.5 * Math.sin(t * 14))) * (0.35 + 0.65 * fade);
      } else {
        on.alpha = 0.78 + 0.22 * (0.5 + 0.5 * Math.sin(t * 10));
      }
    }

    _drawAuto(game) {
      const label = { full: '완전 오토', counter: '반격만 수동', manual: '완전 수동' }[game.autoMode];
      if (this.autoModeText.text !== label) this.autoModeText.text = label;
      const color = { full: 0x7fe9b0, counter: 0x7fd8ff, manual: 0xffb0a0 }[game.autoMode];
      this.autoText.style.fill = color;
      this.autoModeText.style.fill = color;
    }
  }

  G.Hud = Hud;
})();
