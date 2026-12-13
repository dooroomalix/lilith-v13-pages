/* lobby.js : 성문 대기실 로비 — 캐릭터·스킨 선택 · 지원 편성 · 조작 안내 · 출격
 *
 *  v5.7.0-build470 (Step 7)
 *   - 로비에서 고른 캐릭터가 그대로 전투 메인으로 출전한다 (카엘 고정 해제).
 *   - 스킨 3벌(성문 전투복 / 다크 레드 연회복 / 정예 정복)을 고르면 초상·리그 미리보기·
 *     전투 파츠가 통째로 갈아입는다.
 *   - 캐릭터를 직접 출전시키면 그 캐릭터는 지원 편성에서 빠진다(아라·보른·세나).
 *   - 화면 흐름(타이틀 → 로비 → 전투 → 결과 → 로비)과 전투 조작 체계는 그대로 둔다.
 */
(function () {
  const COL = {
    gold: 0xe8c27a,
    goldSoft: 0xffe7b8,
    goldDim: 0x8a6f3e,
    plate: 0x07121e,
    plate2: 0x0c1d2f,
    edge: 0x9fd0ff,
    txt: 0xeef6ff,
    sub: 0x9fc0e0,
    dim: 0x6f8fb0,
    warm: 0xffc247,
    red: 0xff8091,
    green: 0x7fe0a0,
  };

  /* ---------------------------------------------------------------- 5인 전시 데이터
   * 실제 플레이어블 정의(js/chars.js)에서 그대로 가져온다 — 로비와 전투가 같은 표를 본다. */
  const CAST = (G.CHARS ? G.CHARS.order : []).map((k) => {
    const c = G.CHARS[k];
    return {
      key: c.key, name: c.name, role: c.role, en: c.en || '',
      voice: (c.voice && (c.voice.skill || c.voice.ult)) || 'kael_skill',
      color: c.colors.glow, accent: c.colors.slash2,
      lines: c.lines, resultLines: c.resultLines,
      hpMax: c.hpMax, atk: c.atk, skill: c.skill, ult: c.ult,
    };
  });

  /* 지원 편성 — 실제 전투 효과(support.js CARDS)와 같은 내용으로 적는다 */
  const SUPPORT = [
    { key: 'ara', name: '아라', role: '등불지기', portrait: 'portraitAra', color: 0xffc247,
      caption: '체력 18% 회복 · 주변 적 밀쳐내기' },
    { key: 'born', name: '보른', role: '대장장이', portrait: 'portraitBorn', color: 0xff8a3c,
      caption: '전방 강타 · 기절 1.8초 · 적 방어 -25%' },
    { key: 'sena', name: '세나', role: '기록관', portrait: 'portraitSena', color: 0xb98bff,
      caption: '적 이동 -35%(3.5초) · 아군 쿨타임 -2.5초' },
  ];

  /* 조작 안내 — 카엘은 전용 메뉴 대신 상황별 입력을 연계한다. */
  const KEYS = [
    ['← →   /   A D', '좌우 이동'],
    ['W   /   S', '안쪽 · 바깥쪽(깊이) 이동'],
    ['↑   /   Space', '점프'],
    ['J', '3연타 · 카엘 방향 연계'],
    ['K   /   L', '스킬 · 궁극기 (카엘 외)'],
    ['R   /   C', '협동 (성광 협공 · 호응)'],
    ['Shift   /   F', '회피 · 막기 (카엘)'],
    ['Q   /   P', '물약 · 일시정지'],
    ['M', '소리 켜기 · 끄기'],
  ];

  /* ---------------------------------------------------------------- 배치
     가로(1280×720)는 지금까지 그대로. 세로는 화면 픽셀 기준으로 다시 짠다 (Step 9-1). */
  function layoutLandscape() {
    // 스테이지 카드는 개수에 맞춰 폭을 나눈다 — 4장이 되어도 사운드 버튼(1148)을 넘지 않게 (Step 17)
    const nStage = Math.max(1, (G.STAGES || [1]).length);
    const gap = 10;
    const right = 1136;                 // 사운드 버튼 앞 여유
    let sx0 = 424, sw = 224;
    if (sx0 + nStage * sw + (nStage - 1) * gap > right) {
      sx0 = Math.max(346, right - (nStage * 190 + (nStage - 1) * gap));
      sw = Math.floor((right - sx0 - gap * (nStage - 1)) / nStage);
    }
    return {
      mode: 'landscape',
      V: { w: 1280, h: 720 },
      headerH: 56,
      sound: { x: 1148, y: 11, w: 110, h: 38 },
      // 스테이지 카드 (Step 9-3 3장 → Step 17 4장) — 폭·간격은 위에서 계산한다
      stageSel: { x0: sx0, y: 9, w: sw, h: 38, gap, compact: sw < 150, mid: sw < 188 },
      infoX: 20,
      infoW: 390,
      support: { x: 20, y: 60, w: 390, h: 252 },
      keys: { x: 20, y: 324, w: 390, h: 304 },
      keyToggle: { x: 232, y: 332, w: 124, h: 30 },
      stage: { x: 566, y: 58, w: 340, h: 300 },
      name: { x: 566, y: 362, w: 340, h: 54 },
      nameYOffset: 22, roleYOffset: 44, roleFont: 11,
      skins: { x: 566, y: 422, w: 340, h: 34, gap: 5 },
      sdX: 512, sdFoot: 402, sdBody: 238,
      bubble: { x: 466, y: 462, w: 540, h: 74 },
      stageHit: { x: 424, y: 92, w: 622, h: 362 },
      hintY: 548,
      hintX: 730,
      // Step 19 — 출전 요약(스테이지 보스·보상) + 오토 시작 모드 칩
      summary: { x: 466, y: 539, w: 540, h: 25 },
      autoChip: { x: 906, y: 540, w: 94, h: 23 },
      sortie: { x: 570, y: 566, w: 320, h: 86 },
      rail: { x: 1138, y: 62, w: 126, h: 540, cy0: 118, step: 100, r: 38, dir: 'v' },
      supRow: { y0: 46, step: 66 },
      keyRow: { y0: 52, step: 27 },
      tabs: null,
      tab: null,
    };
  }

  /* 세로 — 헤더 → 스테이지 카드 → 동료 레일(가로) → 캐릭터 전시 → 이름·스킨 → 말풍선
     → (지원 편성 / 조작 안내 탭) → 출격. 넘치지 않게 모든 값이 화면 크기에서 나온다. */
  function layoutPortrait(w, h) {
    const m = 8;
    const W1 = w - m * 2;
    const sy = G.clamp(h / 844, 0.72, 1.2);        // 높이 기준 배율 (작은 폰에서도 안 넘치게)
    const px = (v) => Math.round(v * sy);
    const headH = px(76);
    const pillsY = px(54);
    const pillsH = px(32);
    const railY = px(94);
    const railH = px(52);
    const stageY = px(160);
    // 스테이지 카드는 개수에 맞춰 폭을 나눈다 (1/2/3 … 장)
    const nStage = Math.max(1, (G.STAGES || [1]).length);
    const stageCardW = (W1 - 6 * (nStage - 1)) / nStage;
    // 아래에서부터 자리를 잡는다 — 출격 → (탭) 패널 → 힌트 → 말풍선 → 스킨 → 이름
    const sortieH = px(68);
    const sortieY = h - sortieH - px(22);
    const panelH = Math.round(G.clamp(h * 0.22, 118, 200));
    const padY = sortieY - 8 - panelH;
    const tabH = px(26);
    const tabY = padY - tabH - 6;
    const hintY = tabY - px(20);
    const bubbleH = px(62);
    const bubbleY = hintY - 8 - bubbleH;
    const skinH = px(30);
    const skinY = bubbleY - px(4) - skinH;
    // 세로는 이름·직함 두 줄이 이름판 안에 들어가게 판을 높인다 (Stage 9-3 보정)
    const nameH = px(52);
    const nameY = skinY - px(4) - nameH;
    const nameYOffset = px(20);      // 이름 줄
    const roleYOffset = px(40);      // 직함 줄 — 판 높이 안쪽
    const roleFont = 10;
    const stageH = Math.max(px(96), nameY - 6 - stageY);
    return {
      mode: 'portrait',
      V: { w, h },
      headerH: px(52),
      sound: { x: w - m - 92, y: 8, w: 92, h: px(32) },
      stageSel: { x0: m, y: pillsY, w: stageCardW, h: pillsH, gap: 6, compact: stageCardW < 150, mid: false },
      infoX: m,
      infoW: W1,
      support: { x: m, y: padY, w: W1, h: panelH },
      keys: { x: m, y: padY, w: W1, h: panelH },
      keyToggle: { x: w - m - 92, y: padY + 6, w: 84, h: 26 },
      stage: { x: 26, y: stageY, w: w - 52, h: stageH },
      name: { x: 26, y: nameY, w: w - 52, h: nameH },
      nameYOffset, roleYOffset, roleFont,
      skins: { x: 26, y: skinY, w: w - 52, h: skinH, gap: 4 },
      sdX: w / 2, sdFoot: stageY + stageH - 4, sdBody: Math.round(stageH * 0.84),
      bubble: { x: m, y: bubbleY, w: W1, h: bubbleH },
      stageHit: { x: 12, y: stageY - 6, w: w - 24, h: stageH + nameH + 10 },
      hintY,
      hintX: w / 2,
      // Step 19 — 말풍선과 탭 사이 한 줄: 출전 요약 + 오토 시작 모드 칩
      summary: { x: m, y: hintY - 6, w: W1, h: 22 },
      autoChip: { x: m + W1 - 104, y: hintY - 6, w: 104, h: 22 },
      sortie: { x: 24, y: sortieY, w: w - 48, h: sortieH },
      rail: { x: m, y: railY, w: W1, h: railH, cy0: 0, step: Math.min(70, (W1 - 12) / 4), r: Math.max(15, px(21)), dir: 'h' },
      supRow: { y0: px(14), step: Math.round((panelH - px(20)) / 3) },
      keyRow: { y0: px(12), step: Math.round((panelH - px(16)) / 9) },
      tabs: { x: m, y: tabY, w: W1, h: tabH },
      tab: null,
    };
  }

  let P = layoutLandscape();

  /* 판타지 패널 헬퍼 */
  function platePath(g, x, y, w, h, cut) {
    return [x + cut, y, x + w - cut, y, x + w, y + cut, x + w, y + h - cut,
      x + w - cut, y + h, x + cut, y + h, x, y + h - cut, x, y + cut];
  }
  function plate(g, x, y, w, h, cut, fill, alpha) {
    g.poly(platePath(g, x, y, w, h, cut)).fill({ color: fill, alpha });
  }
  function edge(g, x, y, w, h, cut, color, alpha, width) {
    g.poly(platePath(g, x, y, w, h, cut)).stroke({ width: width || 1.5, color, alpha });
  }
  function gem(g, x, y, r, color, alpha) {
    g.poly([x, y - r, x + r * 0.72, y, x, y + r, x - r * 0.72, y]).fill({ color, alpha });
  }

  class Lobby {
    constructor(game) {
      this.game = game;
      this.root = new PIXI.Container();
      this.root.zIndex = 15;
      this.root.visible = false;

      this.sel = 0;
      this.skin = 'basic';
      this.lineIdx = 0;
      this.t = 0;
      this.pressT = 0;         // 캐릭터를 눌렀을 때의 튀는 모션 타이머
      this.portraitFade = 1;   // 캐릭터 전환 페이드
      this.bubbleT = 0;        // 말풍선 등장 애니메이션
      this.controlsOpen = true;
      this.tab = 'support';       // 세로 화면의 지원 편성 / 조작 안내 탭
      this.tips = 0;           // 말풍선 힌트를 몇 번 눌렀는지
      /* Step 19 — 출전 준비 상태
         autoPick: 전투에 들어갈 때의 오토 모드(로비에서 고른다. 기본 manual 은 종전과 같다)
         flash: 선택을 바꿨을 때 그 자리를 잠깐 밝히는 타이머(스테이지·캐릭터·스킨·오토) */
      this.autoPick = (game && game.autoMode) ? game.autoMode : 'counter';
      this.flash = { stage: 0, char: 0, skin: 0, auto: 0 };
      this.summaryFlash = 0;
      this.embers = [];
      this.mists = [];
      this.playLog = [];       // 검증용: 대사·보이스 재생 기록

      // 부팅 시점의 화면 방향으로 바로 짓는다 (세로면 처음부터 세로 배치)
      P = (G.VIEW && G.VIEW.mode === 'portrait')
        ? layoutPortrait(G.VIEW.w, G.VIEW.h) : layoutLandscape();
      this.mode = P.mode;
      this.bw = P.V.w;
      this.bh = P.V.h;

      this._build();
      this.built = true;
      game.root.addChild(this.root);
    }

    /* ================================================================ 빌드 */
    _build() {
      this._buildBackdrop();
      this._buildHeader();
      this._buildStageSelect();
      this._buildSupportPanel();
      this._buildKeyPanel();
      this._buildStage();
      this._buildRail();
      this._buildSortie();
      this._buildSummary();
      this._buildTabs();
      this._applyTab();
    }

    /* ---- 지원 편성 / 조작 안내 탭 (세로 화면) ---- */
    _buildTabs() {
      this.tabBtns = null;
      if (!P.tabs) { this.tabC = null; return; }
      const T = P.tabs;
      const c = new PIXI.Container();
      this.tabC = c;
      this.root.addChild(c);
      const half = (T.w - 6) / 2;
      this.tabBtns = {};
      [['support', '지원 편성'], ['keys', '조작 안내']].forEach(([key, label], i) => {
        const r = { x: T.x + i * (half + 6), y: T.y, w: half, h: T.h };
        const g = new PIXI.Graphics();
        const t = new PIXI.Text({ text: label, style: G.style({ fontSize: 14, fontWeight: '900', fill: 0xdff0ff, letterSpacing: 1 }) });
        t.anchor.set(0.5); t.x = r.x + r.w / 2; t.y = r.y + r.h / 2;
        c.addChild(g, t);
        this.tabBtns[key] = { r, g, t };
      });
      this._drawTabs();
    }

    _drawTabs() {
      if (!this.tabBtns) return;
      Object.keys(this.tabBtns).forEach((k) => {
        const b = this.tabBtns[k];
        const on = (this.tab || 'support') === k;
        b.g.clear();
        b.g.roundRect(b.r.x, b.r.y, b.r.w, b.r.h, 9).fill({ color: on ? 0x241b06 : 0x0c1d2f, alpha: on ? 0.96 : 0.7 });
        b.g.roundRect(b.r.x, b.r.y, b.r.w, b.r.h, 9).stroke({ width: on ? 2 : 1.2, color: on ? COL.gold : 0x5f86ad, alpha: on ? 0.95 : 0.4 });
        b.t.style.fill = on ? 0xfff2c8 : 0x9fb8d0;
      });
    }

    setTab(k) {
      if (!this.tabBtns || (k !== 'support' && k !== 'keys')) return false;
      if (this.tab === k) return false;
      this.tab = k;
      this._drawTabs();
      this._applyTab();
      G.Sfx.ui(true);
      return true;
    }

    /* 탭에 따라 한 패널만 보여 준다 (가로 화면은 둘 다 그대로) */
    _applyTab() {
      if (!this.tabBtns) {
        if (this.supportC) this.supportC.visible = true;
        if (this.keysC) this.keysC.visible = true;
        return;
      }
      const k = this.tab || 'support';
      if (this.supportC) this.supportC.visible = k === 'support';
      if (this.keysC) this.keysC.visible = k === 'keys';
      if (this.supportTitle) this.supportTitle.visible = false;
      if (this.keysTitle) this.keysTitle.visible = false;
    }

    /* ---- 스테이지 선택 (상단 · 1/2/3 스테이지) ---- */
    _buildStageSelect() {
      const c = new PIXI.Container();
      this.stageSelC = c;
      this.root.addChild(c);
      const compact = !!P.stageSel.compact;
      const mid = !compact && !!P.stageSel.mid;      // 폭이 좀 좁은 4장 카드 — 영문·풀네임 대신 짧은 이름
      this.stageCompact = compact;
      this.stagePills = G.STAGES.map((st, i) => {
        const S = {
          x: P.stageSel.x0 + i * (P.stageSel.w + P.stageSel.gap),
          y: P.stageSel.y, w: P.stageSel.w, h: P.stageSel.h,
        };
        const bg = new PIXI.Graphics();
        c.addChild(bg);

        // 번호 배지 — 좁은 카드(세로 3장)에서는 작게
        const badge = compact
          ? { x: S.x + 5, y: S.y + 6, w: 20, h: S.h - 12 }
          : { x: S.x + 9, y: S.y + 7, w: 23, h: 24 };
        const num = new PIXI.Text({ text: String(st.order), style: G.style({ fontSize: compact ? (P.stageSel.w < 88 ? 10 : 11) : 14, fontWeight: '900', fill: 0x1a1206 }) });
        num.anchor.set(0.5);
        num.x = badge.x + badge.w / 2; num.y = badge.y + badge.h / 2;
        c.addChild(num);

        const nameX = badge.x + badge.w + (compact ? 5 : 6);
        const nm = new PIXI.Text({
          text: (compact || mid) ? st.short : st.name,
          style: G.style({ fontSize: compact ? (P.stageSel.w < 88 ? 10.5 : 11.5) : (mid ? 13 : 14),
            fontWeight: '900', fill: 0xeaf4ff, letterSpacing: compact ? 0.2 : 0.8 }),
        });
        nm.x = nameX;
        nm.y = compact ? S.y + (S.h - 15) / 2 : (mid ? S.y + (S.h - 17) / 2 : S.y + 5);
        c.addChild(nm);

        const en = new PIXI.Text({ text: st.en, style: G.style({ fontSize: 8.5, fill: 0x8fb0cc, letterSpacing: 1.1 }) });
        en.x = nameX + (compact ? 0 : 1); en.y = S.y + 23;
        en.visible = !compact && !mid;
        c.addChild(en);

        const zone = new PIXI.Text({ text: st.zones.length + '구역', style: G.style({ fontSize: 11, fontWeight: '800', fill: 0x8fb0cc }) });
        zone.anchor.set(1, 0.5);
        zone.x = S.x + S.w - 13; zone.y = S.y + S.h / 2;
        zone.visible = !compact;
        c.addChild(zone);

        return { r: S, bg, num, nm, en, zone, badge, stage: st };
      });
      this._drawStageSel();
      // 선택 피드백 — 고른 카드 테두리가 은은하게 살아나고, 바꿀 때 한 번 밝게 번진다 (Step 19)
      this.stageGlowG = new PIXI.Graphics();
      c.addChild(this.stageGlowG);
    }

    _drawStageSel() {
      const cur = (this.game.stageIndex | 0);
      (this.stagePills || []).forEach((p, i) => {
        const on = i === cur;
        const R = p.r;
        const g = p.bg;
        const bd = p.badge;
        g.clear();
        plate(g, R.x, R.y, R.w, R.h, 11, on ? 0x241b06 : COL.plate, on ? 0.96 : 0.66);
        edge(g, R.x, R.y, R.w, R.h, 11, on ? COL.gold : 0x6f8fb0, on ? 0.95 : 0.32, on ? 2.2 : 1.2);
        g.roundRect(bd.x, bd.y, bd.w, bd.h, 6).fill({ color: on ? COL.gold : 0x16283c, alpha: on ? 0.95 : 0.9 });
        if (on) gem(g, R.x + R.w - 13, R.y + 9, 4, COL.goldSoft, 0.9);
        p.num.style.fill = on ? 0x1a1206 : 0x9fc0e0;
        p.nm.style.fill = on ? 0xfff2c8 : 0xbcd6ec;
        p.en.style.fill = on ? 0xffd9a0 : 0x7f9bba;
        p.zone.style.fill = on ? 0xffe9a8 : 0x7f9bba;
        p.zone.text = on ? '선택됨' : p.stage.zones.length + '구역';
      });
      const st = G.STAGES[cur] || G.STAGES[0];
      if (this.sortieSub && this.sortieSub.style) {
        this.sortieSub.text = st.order + '스테이지 · ' + st.name;
      }
      this._updateSummary();
      // 대기실 배경도 고른 스테이지의 공기를 먼저 보여 준다 (성채 = 자줏빛, 결전 = 노을)
      if (this.bgSpr) {
        const t = st.bgTint == null ? 0xffffff : st.bgTint;
        const mix = (base, ch) => Math.round(base * (ch / 255));
        const r = mix(0xa8, (t >> 16) & 255), gg = mix(0xb6, (t >> 8) & 255), b = mix(0xcc, t & 255);
        this.bgSpr.tint = (r << 16) | (gg << 8) | b;
        const cit = (st.look || st.key) === 'citadel';
        const sanc = (st.look || st.key) === 'sanctum';
        if (this.beam) this.beam.tint = sanc ? 0x9fe8ff : (cit ? 0xc9a8ff : 0xffe6bd);
        if (this.warmGlow) this.warmGlow.tint = sanc ? 0x4fd6ff : (cit ? 0x8a5cff : 0xffcf8f);
      }
    }

    /* 스테이지 선택 (버튼 · 1/2 키 · __debug.setStage 가 모두 이 함수를 촌다) */
    selectStage(i) {
      if (!G.STAGES[i]) return false;
      const changed = this.game.stageIndex !== i;
      this.game.setStage(i);
      this._drawStageSel();
      if (changed) {
        const st = G.STAGES[i];
        this.flash.stage = 0.75;
        this.summaryFlash = 1.4;
        this._updateSummary();
        if (this.hintText) {
          this.hintText.text = st.tag;
          this.hintText.style.fill = 0xffd9a0;
        }
        this._hintRevert = 3.2;
        G.Sfx.ui(true);
      }
      return true;
    }

    syncStage() {
      this._drawStageSel();
    }

    /* ---- 배경 · 대기 조명 ---- */
    _buildBackdrop() {
      const c = new PIXI.Container();
      this.bgC = c;
      this.root.addChild(c);

      const tex = G.Assets.tex.bg;
      const bg = new PIXI.Sprite(tex);
      bg.anchor.set(0.5);
      const V = P.V;
      const s = Math.max(V.w / bg.width, V.h / bg.height) * 1.04;
      bg.scale.set(s);
      bg.x = V.w / 2; bg.y = V.h / 2;
      bg.tint = 0xa8b6cc;           // 전투보다 한 톤 가라앉힌 조명
      this.bgSpr = bg;
      c.addChild(bg);

      // 화면을 어둡게 눌러 UI 가독성 확보
      const dark = new PIXI.Graphics();
      dark.rect(0, 0, V.w, V.h).fill({ color: 0x03060c, alpha: 0.44 });
      dark.rect(0, 0, V.w, Math.min(120, V.h * 0.17)).fill({ color: 0x02040a, alpha: 0.5 });
      dark.rect(0, V.h - Math.min(120, V.h * 0.17), V.w, Math.min(120, V.h * 0.17)).fill({ color: 0x02040a, alpha: 0.45 });
      c.addChild(dark);

      // 성문에서 흘러내리는 빛줄기 (가운데 = 전시 위치)
      const beam = new PIXI.Sprite(G.Assets.tex.beam);
      beam.anchor.set(0.5, 0);
      beam.x = V.w * 0.5703; beam.y = V.h * 0.0639;
      beam.width = Math.min(V.w * 0.6, V.w * 0.2656); beam.height = V.h * 0.6527;
      beam.alpha = 0.16;
      beam.tint = 0xffe6bd;
      beam.blendMode = 'add';
      this.beam = beam;
      c.addChild(beam);

      // 캐릭터 뒤 따뜻한 조명
      const glow = new PIXI.Sprite(G.Assets.tex.glow);
      glow.anchor.set(0.5);
      glow.x = V.w * 0.5703; glow.y = V.h * 0.3472;
      glow.width = V.w * 0.703; glow.height = V.h * 1.0556;
      glow.tint = 0xffcf8f;
      glow.alpha = 0.2;
      glow.blendMode = 'add';
      this.warmGlow = glow;
      c.addChild(glow);

      // 바닥 안개 띠
      for (let i = 0; i < 4; i++) {
        const m = new PIXI.Sprite(G.Assets.tex.mist);
        m.anchor.set(0.5);
        m.width = V.w * 1.09375 + i * 120;
        m.height = V.h * 0.3056;
        m.x = V.w * 0.2344 + i * 260;
        m.y = V.h * 0.6528 + i * 22;
        m.alpha = 0.16 - i * 0.025;
        m.tint = 0x9fc6ff;
        m.blendMode = 'add';
        m._vx = 6 + i * 3;
        c.addChild(m);
        this.mists.push(m);
      }

      // 떠다니는 잔불(파티클)
      this.emberC = new PIXI.Container();
      c.addChild(this.emberC);
      for (let i = 0; i < 40; i++) this.embers.push(this._makeEmber(true));

      // 좌우 가장자리 비네트 (UI 뒤로 살짝 어둡게)
      const vg = new PIXI.Sprite(G.Assets.tex.vignette);
      vg.width = P.V.w; vg.height = P.V.h;
      vg.alpha = 0.55;
      c.addChild(vg);
    }

    _makeEmber(randomY) {
      const s = new PIXI.Sprite(G.Assets.tex.softDot);
      s.anchor.set(0.5);
      s.x = G.rand(P.V.w + 40, -40);
      s.y = randomY ? G.rand(P.V.h + 30, -30) : P.V.h + G.rand(30, 10);
      const sz = G.rand(11, 3.5);
      s.width = sz; s.height = sz;
      const warm = G.chance(0.72);
      s.tint = warm ? 0xffc98a : 0x9fd0ff;
      s.alpha = G.rand(0.5, 0.14);
      s.blendMode = 'add';
      s._vy = G.rand(26, 8);
      s._vx = G.rand(9, -9);
      s._ph = G.rand(G.TAU, 0);
      this.emberC.addChild(s);
      return s;
    }

    /* ---- 상단 헤더 · 사운드 토글 ---- */
    _buildHeader() {
      const c = new PIXI.Container();
      this.headerC = c;
      this.root.addChild(c);

      const bar = new PIXI.Graphics();
      bar.rect(0, 0, P.V.w, P.headerH).fill({ color: 0x03080f, alpha: 0.62 });
      bar.moveTo(0, P.headerH).lineTo(P.V.w, P.headerH).stroke({ width: 1, color: COL.goldDim, alpha: 0.5 });
      c.addChild(bar);

      const title = new PIXI.Text({
        text: '마지막 성문의 수호자',
        style: G.style({ fontSize: 21, fontWeight: '900', fill: 0xf3e9d2, letterSpacing: 2 }),
      });
      title.x = 26; title.y = 8;
      c.addChild(title);

      const sub = new PIXI.Text({
        text: 'THE LAST GATEKEEPER  ·  성문 대기실  ·  ' + G.VERSION.split('-')[0],
        style: G.style({ fontSize: 10.5, fill: COL.dim, letterSpacing: 1.2 }),
      });
      sub.x = 27; sub.y = 34;
      c.addChild(sub);

      // 사운드 토글 (로비에서도 동작)
      const b = P.sound;
      const g = new PIXI.Graphics();
      g.roundRect(b.x, b.y, b.w, b.h, 19).fill({ color: 0x0a1a2a, alpha: 0.82 });
      g.roundRect(b.x, b.y, b.w, b.h, 19).stroke({ width: 1.4, color: COL.edge, alpha: 0.45 });
      c.addChild(g);
      this.soundBg = g;

      this.soundIcon = new PIXI.Graphics();
      c.addChild(this.soundIcon);

      this.soundText = new PIXI.Text({
        text: '켜짐',
        style: G.style({ fontSize: 14, fontWeight: '800', fill: 0xdff0ff }),
      });
      this.soundText.anchor.set(0, 0.5);
      this.soundText.x = b.x + 52; this.soundText.y = b.y + b.h / 2;
      c.addChild(this.soundText);

      this._drawSound();
    }

    _drawSound() {
      const b = P.sound;
      const g = this.soundIcon;
      const on = !this.game.muted;
      g.clear();
      const cx = b.x + 26, cy = b.y + b.h / 2;
      // 스피커
      g.poly([cx - 10, cy - 5, cx - 5, cy - 5, cx + 1, cy - 11, cx + 1, cy + 11, cx - 5, cy + 5, cx - 10, cy + 5])
        .fill({ color: on ? 0xffffff : 0xa8b8c8, alpha: 0.92 });
      if (on) {
        g.arc(cx + 2, cy, 8, -0.9, 0.9).stroke({ width: 2, color: 0xffffff, alpha: 0.8 });
        g.arc(cx + 2, cy, 12, -0.8, 0.8).stroke({ width: 2, color: 0xffffff, alpha: 0.45 });
      } else {
        g.moveTo(cx + 6, cy - 7).lineTo(cx + 15, cy + 7).stroke({ width: 2.4, color: COL.red, alpha: 0.95 });
        g.moveTo(cx + 15, cy - 7).lineTo(cx + 6, cy + 7).stroke({ width: 2.4, color: COL.red, alpha: 0.95 });
      }
      this.soundText.text = on ? '켜짐' : '꺼짐';
      this.soundText.style.fill = on ? 0xdff0ff : 0xff9aa6;
      // 꺼진 상태를 한눈에: pill 테두리도 붉게
      this.soundBg.clear();
      this.soundBg.roundRect(b.x, b.y, b.w, b.h, 19)
        .fill({ color: on ? 0x0a1a2a : 0x201016, alpha: 0.85 });
      this.soundBg.roundRect(b.x, b.y, b.w, b.h, 19)
        .stroke({ width: 1.4, color: on ? COL.edge : COL.red, alpha: on ? 0.45 : 0.7 });
    }

    /* ---- 지원 편성 ---- */
    _buildSupportPanel() {
      const R = P.support;
      const c = new PIXI.Container();
      this.supportC = c;
      this.root.addChild(c);

      const g = new PIXI.Graphics();
      plate(g, R.x, R.y, R.w, R.h, 14, COL.plate, 0.72);
      edge(g, R.x, R.y, R.w, R.h, 14, COL.gold, 0.4);
      gem(g, R.x + 12, R.y + 24, 5.5, COL.gold, 0.9);
      g.moveTo(R.x + 24, R.y + 40).lineTo(R.x + R.w - 14, R.y + 40).stroke({ width: 1, color: COL.edge, alpha: 0.16 });
      c.addChild(g);

      const t = new PIXI.Text({ text: '지원 편성', style: G.style({ fontSize: 18, fontWeight: '900', fill: COL.goldSoft, letterSpacing: 2 }) });
      t.x = R.x + 26; t.y = R.y + 13;
      c.addChild(t);
      this.supportTitle = t;

      const sub = new PIXI.Text({ text: '지원 · 아라 보른 세나', style: G.style({ fontSize: 10, fill: COL.dim, letterSpacing: 0.3 }) });
      sub.anchor.set(1, 0);
      sub.x = R.x + R.w - 18; sub.y = R.y + 22;
      c.addChild(sub);
      this.supportSub = sub;
      this.supportRows = [];

      SUPPORT.forEach((s, i) => {
        const y = R.y + (P.supRow.y0) + i * P.supRow.step;
        const row = new PIXI.Container();
        c.addChild(row);

        // 초상화 원형
        const ring = new PIXI.Graphics();
        ring.circle(R.x + 48, y + 28, 22).fill({ color: 0x061019, alpha: 0.9 });
        ring.circle(R.x + 48, y + 28, 22).stroke({ width: 1.6, color: s.color, alpha: 0.8 });
        row.addChild(ring);

        const tex = G.Assets.tex[s.portrait];
        if (tex) {
          const spr = new PIXI.Sprite(tex);
          spr.anchor.set(0.5);
          const sc = 40 / Math.min(tex.width, tex.height);
          spr.scale.set(sc);
          spr.x = R.x + 48; spr.y = y + 28;
          const m = new PIXI.Graphics();
          m.circle(R.x + 48, y + 28, 19).fill({ color: 0xffffff });
          row.addChild(m);
          spr.mask = m;
          row.addChild(spr);
        }

        const nm = new PIXI.Text({ text: s.name, style: G.style({ fontSize: 16, fontWeight: '900', fill: COL.txt }) });
        nm.x = R.x + 82; nm.y = y + 6;
        row.addChild(nm);

        const role = new PIXI.Text({ text: s.role, style: G.style({ fontSize: 10, fill: s.color === 0xb98bff ? 0xc9a8ff : s.color, fontWeight: '800', letterSpacing: 1 }) });
        role.x = nm.x + nm.width + 9; role.y = y + 11;
        row.addChild(role);

        const cap = new PIXI.Text({
          text: s.caption,
          style: G.style({ fontSize: 11, fill: 0xa8c2d8, wordWrap: true, wordWrapWidth: R.w - 112, lineHeight: 15 }),
        });
        cap.x = R.x + 82; cap.y = y + 29;
        row.addChild(cap);
        this.supportRows.push({ key: s.key, cap, base: s.caption, role });
      });
    }

    /* ---- 조작 안내 (접기/펼치기) ---- */
    _buildKeyPanel() {
      const R = P.keys;
      const c = new PIXI.Container();
      this.keysC = c;
      this.root.addChild(c);

      // 접기/펼치기에 따라 높이가 바뀌므로 패널 배경은 따로 그린다
      this.keyPanelG = new PIXI.Graphics();
      c.addChild(this.keyPanelG);

      const t = new PIXI.Text({ text: '조작 안내', style: G.style({ fontSize: 18, fontWeight: '900', fill: 0xd8ecff, letterSpacing: 2 }) });
      t.x = R.x + 26; t.y = R.y + 13;
      c.addChild(t);
      this.keysTitle = t;

      // 토글 버튼
      const b = P.keyToggle;
      const tg = new PIXI.Graphics();
      tg.roundRect(b.x, b.y, b.w, b.h, 8).fill({ color: 0x12293d, alpha: 0.9 });
      tg.roundRect(b.x, b.y, b.w, b.h, 8).stroke({ width: 1.2, color: COL.edge, alpha: 0.5 });
      c.addChild(tg);
      this.keyToggleBg = tg;

      this.keyToggleText = new PIXI.Text({
        text: '접기', style: G.style({ fontSize: 12, fontWeight: '800', fill: 0xdff0ff }),
      });
      this.keyToggleText.anchor.set(0.5);
      this.keyToggleText.x = b.x + b.w / 2; this.keyToggleText.y = b.y + b.h / 2;
      c.addChild(this.keyToggleText);

      this.keyRows = new PIXI.Container();
      c.addChild(this.keyRows);
      KEYS.forEach(([key, desc], i) => {
        const y = R.y + (P.keyRow.y0) + i * P.keyRow.step;
        if (i % 2 === 0) {
          const band = new PIXI.Graphics();
          band.roundRect(R.x + 14, y - 3, R.w - 28, 25, 6).fill({ color: 0x0e2033, alpha: 0.4 });
          this.keyRows.addChild(band);
        }
        const kt = new PIXI.Text({
          text: key,
          style: G.style({ fontSize: P.mode === 'portrait' ? 11.5 : 12.5, fontWeight: '900', fill: 0xffe4b0, letterSpacing: 0.4 }),
        });
        kt.x = R.x + 26; kt.y = y;
        this.keyRows.addChild(kt);

        const dt2 = new PIXI.Text({ text: desc, style: G.style({ fontSize: P.mode === 'portrait' ? 11 : 12, fill: 0xbcd6ec }) });
        dt2.anchor.set(1, 0);
        dt2.x = R.x + R.w - 26; dt2.y = y + 0.5;
        this.keyRows.addChild(dt2);
      });

      this.keyHint = new PIXI.Text({
        text: '버튼을 누르면 조작 키가 펼쳐집니다',
        style: G.style({ fontSize: 12, fill: COL.dim }),
      });
      this.keyHint.anchor.set(0.5, 0);
      this.keyHint.x = R.x + R.w / 2; this.keyHint.y = R.y + 96;
      c.addChild(this.keyHint);

      this._applyControls();
    }

    _applyControls() {
      const R = P.keys;
      const tabbed = P.mode === 'portrait';     // 세로는 탭으로 펼침/접기 없이 항상 보여 준다
      const h = tabbed ? R.h : (this.controlsOpen ? R.h : 108);
      const g = this.keyPanelG;
      g.clear();
      plate(g, R.x, R.y, R.w, h, 14, COL.plate, 0.72);
      edge(g, R.x, R.y, R.w, h, 14, COL.edge, 0.3);
      gem(g, R.x + 12, R.y + 24, 5.5, COL.edge, 0.8);
      g.moveTo(R.x + 24, R.y + 40).lineTo(R.x + R.w - 14, R.y + 40).stroke({ width: 1, color: COL.edge, alpha: 0.16 });
      this.keyRows.visible = tabbed ? true : this.controlsOpen;
      this.keyHint.visible = tabbed ? false : !this.controlsOpen;
      this.keyHint.y = R.y + 56;
      this.keyToggleText.text = this.controlsOpen ? '접기' : '펼치기';
      if (this.keyToggleBg) this.keyToggleBg.visible = !tabbed;
      if (this.keyToggleText) this.keyToggleText.visible = !tabbed;
    }

    /* ---- 캐릭터 전시(초상화 + SD) ---- */
    _buildStage() {
      const S = P.stage;
      const c = new PIXI.Container();
      this.root.addChild(c);

      // 전시 프레임
      const g = new PIXI.Graphics();
      plate(g, S.x - 10, S.y - 10, S.w + 20, S.h + 20, 18, 0x050c15, 0.82);
      edge(g, S.x - 10, S.y - 10, S.w + 20, S.h + 20, 18, COL.gold, 0.55, 1.8);
      edge(g, S.x - 5, S.y - 5, S.w + 10, S.h + 10, 15, COL.edge, 0.18, 1);
      gem(g, S.x + S.w / 2, S.y - 10, 7, COL.gold, 0.95);
      gem(g, S.x + S.w / 2, S.y - 4, 3.5, 0xffffff, 0.8);
      c.addChild(g);

      // 초상화 (프레임 안쪽에 꽉 차게 크롭)
      const maskG = new PIXI.Graphics();
      maskG.roundRect(S.x, S.y, S.w, S.h, 12).fill({ color: 0xffffff });
      c.addChild(maskG);

      this.portraitSpr = new PIXI.Sprite(PIXI.Texture.WHITE);
      this.portraitSpr.x = S.x + S.w / 2;
      this.portraitSpr.y = S.y + S.h / 2;
      this.portraitSpr.anchor.set(0.5);
      this.portraitSpr.mask = maskG;
      c.addChild(this.portraitSpr);

      // 초상화 위 은은한 어둡기 + 아래쪽 그라데이션 (이름판 가독성)
      const shade = new PIXI.Graphics();
      shade.rect(S.x, S.y, S.w, S.h).fill({ color: 0x02070f, alpha: 0.16 });
      for (let i = 0; i < 10; i++) {
        shade.rect(S.x, S.y + S.h - 120 + i * 12, S.w, 12).fill({ color: 0x02060e, alpha: 0.05 + i * 0.035 });
      }
      c.addChild(shade);
      this.portraitShade = shade;

      // 이름판
      const N = P.name;
      // 세로 화면: 이판·스킨 칸 뒤에 어두운 띠를 깔아 밝은 초상 위에서도 읽히게
      if (P.mode === 'portrait') {
        const back = new PIXI.Graphics();
        const bx0 = N.x - 12, by0 = N.y - 8;
        const bh0 = (P.skins.y + P.skins.h + 8) - by0;
        back.roundRect(bx0, by0, N.w + 24, bh0, 12).fill({ color: 0x03080f, alpha: 0.84 });
        back.roundRect(bx0, by0, N.w + 24, bh0, 12).stroke({ width: 1, color: COL.gold, alpha: 0.25 });
        c.addChild(back);
      }
      const np = new PIXI.Graphics();
      np.roundRect(N.x, N.y, N.w, N.h, 10).fill({ color: 0x050d16, alpha: 0.86 });
      np.roundRect(N.x, N.y, N.w, N.h, 10).stroke({ width: 1.2, color: COL.gold, alpha: 0.35 });
      c.addChild(np);

      this.nameText = new PIXI.Text({ text: '', style: G.style({ fontSize: 25, fontWeight: '900', fill: 0xf6ecdc, letterSpacing: 3 }) });
      this.nameText.anchor.set(0.5, 0.5);
      this.nameText.x = N.x + N.w / 2; this.nameText.y = N.y + (P.nameYOffset == null ? 22 : P.nameYOffset);
      c.addChild(this.nameText);

      this.roleText = new PIXI.Text({ text: '', style: G.style({ fontSize: P.roleFont || 11, fill: COL.sub, letterSpacing: 1.6 }) });
      this.roleText.anchor.set(0.5, 0.5);
      this.roleText.x = N.x + N.w / 2; this.roleText.y = N.y + (P.roleYOffset == null ? 44 : P.roleYOffset);
      c.addChild(this.roleText);

      // 전신 파츠 리그 미리보기 (보조 연출) — 고른 스킨이 그대로 입혀진다
      const sdC = new PIXI.Container();
      this.sdC = sdC;
      c.addChild(sdC);

      this.rigGlow = new PIXI.Sprite(G.Assets.tex.glow);
      this.rigGlow.anchor.set(0.5);
      this.rigGlow.width = 300; this.rigGlow.height = 300;
      this.rigGlow.x = P.sdX; this.rigGlow.y = P.sdFoot - 110;
      this.rigGlow.alpha = 0.14;
      this.rigGlow.blendMode = 'add';
      sdC.addChild(this.rigGlow);

      this.rigShadow = new PIXI.Sprite(G.Assets.tex.shadow);
      this.rigShadow.anchor.set(0.5);
      this.rigShadow.width = 190; this.rigShadow.height = 58;
      this.rigShadow.x = P.sdX; this.rigShadow.y = P.sdFoot - 2;
      this.rigShadow.alpha = 0.5;
      sdC.addChild(this.rigShadow);

      this.rigLayer = new PIXI.Container();
      sdC.addChild(this.rigLayer);
      this.rig = null;
      this.rigKey = null;

      // 스킨 선택 칩 3개 (이름판 아래)
      const SK = P.skins;
      this.skinBtns = [];
      const skins = G.CHARS ? G.CHARS.skins : ['basic'];
      const bw2 = (SK.w - SK.gap * (skins.length - 1)) / skins.length;
      skins.forEach((sk, i) => {
        const bx = SK.x + i * (bw2 + SK.gap);
        const g = new PIXI.Graphics();
        const t = new PIXI.Text({
          text: (G.CHARS.skinLabel[sk] || {}).tag || sk,
          style: G.style({ fontSize: 12.5, fontWeight: '900', fill: 0xdfeaf7, letterSpacing: 0.6, align: 'center' }),
        });
        t.anchor.set(0.5);
        t.x = bx + bw2 / 2; t.y = SK.y + SK.h / 2;
        c.addChild(g, t);
        this.skinBtns.push({ g, t, x: bx, y: SK.y, w: bw2, h: SK.h, skin: sk });
      });

      // 말풍선
      const B = P.bubble;
      this.bubbleC = new PIXI.Container();
      // pivot 을 가운데로 두고 scale·alpha 로 등장 애니메이션을 준다
      this.bubbleC.pivot.set(B.w / 2, B.h / 2);
      this.bubbleC.position.set(B.x + B.w / 2, B.y + B.h / 2);
      c.addChild(this.bubbleC);

      const bg2 = new PIXI.Graphics();
      plate(bg2, 0, 0, B.w, B.h, 16, 0x061019, 0.88);
      edge(bg2, 0, 0, B.w, B.h, 16, COL.goldSoft, 0.5, 1.5);
      // 꼬리 (왼쪽 위 → 캐릭터 쪽)
      bg2.poly([86, 0, 122, 0, 92, -18]).fill({ color: 0x061019, alpha: 0.88 });
      bg2.moveTo(86, 0).lineTo(92, -18).lineTo(122, 0).stroke({ width: 1.5, color: COL.goldSoft, alpha: 0.5 });
      this.bubbleC.addChild(bg2);

      this.bubbleText = new PIXI.Text({
        text: '',
        style: G.style({ fontSize: P.mode === 'portrait' ? 19 : 20, fill: 0xf2f8ff, wordWrap: true,
          wordWrapWidth: B.w - 64, lineHeight: P.mode === 'portrait' ? 26 : 29, align: 'center' }),
      });
      this.bubbleText.anchor.set(0.5);
      this.bubbleText.x = B.w / 2; this.bubbleText.y = B.h / 2;
      this.bubbleC.addChild(this.bubbleText);

      // 힌트 문구
      this.hintText = new PIXI.Text({
        text: '캐릭터를 누르면 대사가 바뀝니다',
        style: G.style({ fontSize: P.mode === 'portrait' ? 10 : 10.5, fill: COL.dim, letterSpacing: 0.6 }),
      });
      this.hintText.anchor.set(0.5);
      // Step 19 — 세로는 출전 요약 줄이 그 자리를 쓰므로 감춤. 가로는 출격 버튼 왼쪽 빈 자리에 작게 둔다.
      if (P.mode === 'portrait') {
        this.hintText.x = P.hintX;
        this.hintText.y = P.hintY;
        this.hintText.visible = false;
      } else {
        this.hintText.x = 730;
        this.hintText.y = 684;
      }
      c.addChild(this.hintText);

      this.stageC = c;
      // 캐릭터를 바꿀 때 이름판이 잠깐 금빛으로 번지는 피드백 (Step 19)
      this.charFxG = new PIXI.Graphics();
      this.charFxG.alpha = 0;
      const NN = P.name;
      this.charFxG.roundRect(NN.x - 3, NN.y - 3, NN.w + 6, NN.h + 6, 12)
        .stroke({ width: 2.4, color: COL.goldSoft, alpha: 0.95 });
      c.addChild(this.charFxG);
    }

    /* ---- 5인 선택 레일 ---- */
    _buildRail() {
      const R = P.rail;
      const c = new PIXI.Container();
      this.root.addChild(c);

      const g = new PIXI.Graphics();
      plate(g, R.x, R.y, R.w, R.h, 16, COL.plate, 0.6);
      edge(g, R.x, R.y, R.w, R.h, 16, COL.gold, 0.28);
      c.addChild(g);

      const t = new PIXI.Text({ text: '동료', style: G.style({ fontSize: 12, fontWeight: '900', fill: COL.dim, letterSpacing: 3 }) });
      t.anchor.set(0.5, 0);
      t.x = R.x + R.w / 2; t.y = R.y + 12;
      c.addChild(t);
      t.visible = R.dir !== 'h';

      this.thumbs = [];
      const horiz = R.dir === 'h';
      const hx0 = R.x + (R.w - (CAST.length - 1) * R.step) / 2;
      CAST.forEach((cast, i) => {
        const cx = horiz ? (hx0 + i * R.step) : (R.x + R.w / 2);
        const cy = horiz ? (R.y + R.h / 2 - 5) : (R.cy0 + i * R.step + 22);
        const holder = new PIXI.Container();
        c.addChild(holder);

        const ring = new PIXI.Graphics();
        ring.circle(cx, cy, R.r).fill({ color: 0x050d16, alpha: 0.95 });
        ring.circle(cx, cy, R.r).stroke({ width: 1.6, color: cast.color, alpha: 0.55 });
        holder.addChild(ring);

        // 초상은 캐릭터별·스킨별 파일에서 그때그때 받는다 (Step 7)
        const spr = new PIXI.Sprite(PIXI.Texture.WHITE);
        spr.anchor.set(0.5);
        spr.x = cx; spr.y = cy;
        const m = new PIXI.Graphics();
        m.circle(cx, cy, R.r - 2).fill({ color: 0xffffff });
        holder.addChild(m);
        spr.mask = m;
        holder.addChild(spr);
        this._setPortrait(spr, cast.key, 'basic', R.r * 2);

        const selG = new PIXI.Graphics();
        selG.circle(cx, cy, R.r + 5).stroke({ width: 2.6, color: COL.goldSoft, alpha: 0.95 });
        selG.circle(cx, cy, R.r + 10).stroke({ width: 1, color: COL.gold, alpha: 0.4 });
        selG.visible = i === this.sel;
        holder.addChild(selG);

        const nm = new PIXI.Text({ text: cast.name, style: G.style({ fontSize: 11, fontWeight: '800', fill: COL.sub }) });
        nm.anchor.set(0.5, 0);
        nm.x = cx; nm.y = cy + R.r + 3;
        holder.addChild(nm);

        // 고른 캐릭터에만 붙는 '출전' 표찰 (가로 레일 — 동료 위에 떠오른다)
        const tag = new PIXI.Text({
          text: '출전',
          style: G.style({ fontSize: 9, fontWeight: '900', fill: 0x1a1206, letterSpacing: 0.4,
            stroke: { color: COL.goldSoft, width: 3 } }),
        });
        tag.anchor.set(0.5, 0.5);
        tag.x = cx; tag.y = cy - R.r - 12;
        tag.visible = !horiz && i === this.sel;
        holder.addChild(tag);

        this.thumbs.push({ holder, sel: selG, nm, cast, cx, cy, spr, tag });
      });
    }

    /* ---- 출전 요약 + 오토 시작 모드 (Step 19) ----
       가로·세로 모두 "지금 무엇으로 어디에 나가는가"를 한 줄로 보여 준다.
       왼쪽: 고른 스테이지의 보스·구역·보상 / 오른쪽: 전투에 들어갈 오토 모드를 고르는 칩. */
    _buildSummary() {
      const S = P.summary;
      const c = new PIXI.Container();
      this.summaryC = c;
      this.root.addChild(c);

      const g = new PIXI.Graphics();
      plate(g, S.x, S.y, S.w, S.h, 9, 0x050d16, 0.74);
      edge(g, S.x, S.y, S.w, S.h, 9, 0x5f86ad, 0.34, 1.1);
      gem(g, S.x + 9, S.y + S.h / 2, 3.6, COL.gold, 0.8);
      c.addChild(g);
      this.sumBg = g;
      // 선택 피드백 — 요약 줄이 잠깐 금빛으로 물든다
      this.sumFlashG = new PIXI.Graphics();
      this.sumFlashG.alpha = 0;
      this.sumFlashG.roundRect(S.x, S.y, S.w, S.h, 9).fill({ color: 0x3a2a08, alpha: 0.9 });
      this.sumFlashG.roundRect(S.x, S.y, S.w, S.h, 9).stroke({ width: 1.6, color: COL.gold, alpha: 0.85 });
      c.addChild(this.sumFlashG);

      const portrait = P.mode === 'portrait';
      this.sumText = new PIXI.Text({
        text: '',
        style: G.style({ fontSize: portrait ? 9.5 : 11.5, fontWeight: '700',
          fill: 0xc9dcee, letterSpacing: 0.2 }),
      });
      this.sumText.anchor.set(0, 0.5);
      this.sumText.x = S.x + (portrait ? 14 : 18);
      this.sumText.y = S.y + S.h / 2;
      c.addChild(this.sumText);

      // 오토 시작 모드 칩 — 누를 때마다 수동 → 반격 → 완전
      const A = P.autoChip;
      this.autoChipBg = new PIXI.Graphics();
      c.addChild(this.autoChipBg);
      this.autoChipText = new PIXI.Text({
        text: '',
        style: G.style({ fontSize: portrait ? 10 : 11, fontWeight: '900', fill: 0xdff0ff, letterSpacing: 0.2 }),
      });
      this.autoChipText.anchor.set(0.5);
      c.addChild(this.autoChipText);
      this.autoDot = new PIXI.Graphics();
      c.addChild(this.autoDot);
      this._drawAutoChip();
      this._updateSummary();
    }

    autoLabel() { return { manual: '수동', counter: '반격', full: '완전' }[this.autoPick] || '수동'; }
    autoColor() { return { manual: 0xffb0a0, counter: 0x7fd8ff, full: 0x7fe9b0 }[this.autoPick] || 0x7fd8ff; }

    _drawAutoChip() {
      const A = P.autoChip;
      const g = this.autoChipBg;
      const on = this.autoPick !== 'manual';
      const col = this.autoColor();
      const hot = this.flash.auto > 0;
      g.clear();
      g.roundRect(A.x, A.y, A.w, A.h, 11).fill({ color: on ? 0x0f2a1c : 0x0c1d2f, alpha: hot ? 0.98 : 0.82 });
      g.roundRect(A.x, A.y, A.w, A.h, 11).stroke({ width: hot ? 2 : 1.3, color: col, alpha: hot ? 0.98 : 0.55 });
      this.autoDot.clear();
      this.autoDot.circle(A.x + 12, A.y + A.h / 2, 3.4).fill({ color: col, alpha: 0.95 });
      this.autoChipText.text = '오토 · ' + this.autoLabel();
      this.autoChipText.style.fill = col;
      // 글자는 점 오른쪽에 왼쪽 정렬로 둔다 (칩 폭에 맞춰 가운데 정렬하면 점과 겹친다)
      this.autoChipText.anchor.set(0, 0.5);
      this.autoChipText.x = A.x + 21;
      this.autoChipText.y = A.y + A.h / 2;
    }

    cycleAutoPick() {
      const order = ['manual', 'counter', 'full'];
      const i = order.indexOf(this.autoPick);
      this.autoPick = order[(i + 1) % order.length];
      this.flash.auto = 0.7;
      this._drawAutoChip();
      this.summaryFlash = 0.9;
      this._updateSummary();
      G.Sfx.ui(true);
      return this.autoPick;
    }

    _updateSummary() {
      if (!this.sumText || !this.sumText.style) return;   // Step 21 — 다시 만드는 중(파괴된 텍스트) 보호
      const st = G.STAGES[this.game.stageIndex | 0] || G.STAGES[0];
      const rw = st.reward ? st.reward.name + ' ×' + st.reward.count : '';
      const land = P.mode === 'landscape';
      if (this.summaryFlash > 0) {
        this.sumText.text = st.order + '스테이지 · ' + st.short + ' 선택';
        this.sumText.style.fill = 0xffe9b0;
      } else {
        this.sumText.text = land
          ? '보스 ' + G.num(st.bossHp) + ' · ' + st.zones.length + '구역 · 보상 ' + rw
          : '보스 ' + G.num(st.bossHp) + ' · ' + rw;
        this.sumText.style.fill = 0xc9dcee;
      }
      // 오토 칩 자리만큼 비워 두고 그 안에서만 그린다
      this.sumText.style.wordWrapWidth = Math.max(80, P.autoChip.x - this.sumText.x - (land ? 10 : 6));
      this.sumText.style.wordWrap = false;
    }

    /* ---- 출격 버튼 ---- */
    _buildSortie() {
      const B = P.sortie;
      const c = new PIXI.Container();
      this.root.addChild(c);

      const g = new PIXI.Graphics();
      plate(g, B.x - 4, B.y - 4, B.w + 8, B.h + 8, 18, 0x1a1206, 0.9);
      plate(g, B.x, B.y, B.w, B.h, 16, 0x2a2010, 0.96);
      edge(g, B.x, B.y, B.w, B.h, 16, COL.gold, 0.92, 2.4);
      edge(g, B.x + 5, B.y + 5, B.w - 10, B.h - 10, 13, COL.goldSoft, 0.3, 1);
      gem(g, B.x + 14, B.y + B.h / 2, 6, COL.goldSoft, 0.9);
      gem(g, B.x + B.w - 14, B.y + B.h / 2, 6, COL.goldSoft, 0.9);
      c.addChild(g);
      this.sortieBg = g;

      const t = new PIXI.Text({
        text: '전  투  출  격',
        style: G.style({ fontSize: 30, fontWeight: '900', fill: 0xfff4dc, letterSpacing: 2, stroke: { color: 0x3a2408, width: 5 } }),
      });
      t.anchor.set(0.5);
      t.x = B.x + B.w / 2; t.y = B.y + B.h / 2 - 2;
      c.addChild(t);
      this.sortieText = t;

      const s = new PIXI.Text({
        text: '성문 앞 · 아르카논까지',
        style: G.style({ fontSize: 11, fill: 0xcbb489, letterSpacing: 1 }),
      });
      s.anchor.set(0.5, 0);
      s.x = B.x + B.w / 2; s.y = B.y + B.h + 6;
      c.addChild(s);
      this.sortieSub = s;

      // 직전 전투 결과 배지 — 로비 첫 대사·구역 표시와 함께 결과를 상기시킨다
      this.resultBadge = new PIXI.Text({
        text: '',
        style: G.style({ fontSize: 12.5, fontWeight: '800', fill: 0xffd166, letterSpacing: 0.6 }),
      });
      this.resultBadge.anchor.set(1, 0);
      if (P.mode === 'portrait') {
        this.resultBadge.x = P.V.w - 14; this.resultBadge.y = P.hintY - 14;
      } else {
        this.resultBadge.x = 1116; this.resultBadge.y = 552;
      }
      this.resultBadge.visible = false;
      c.addChild(this.resultBadge);
    }

    /* ================================================================ 상태 전환 */
    enter() {
      this.root.visible = true;
      this.t = 0;
      this.pressT = 0;
      this.portraitFade = 1;
      this.bubbleT = 0.001;
      this.tips = 0;
      this.lineIdx = 0;
      this._hintRevert = 0;
      if (this.hintText) {
        this.hintText.text = '캐릭터를 누르면 대사가 바뀝니다';
        this.hintText.style.fill = COL.dim;
      }
      // 직전 출전 캐릭터·스킨을 그대로 이어 받는다 (재도전에도 유지)
      if (this.game && this.game.deployChar) {
        const i = CAST.findIndex((c) => c.key === this.game.deployChar);
        if (i >= 0) this.sel = i;
      }
      if (this.game && this.game.deploySkin && G.CHARS.skins.indexOf(this.game.deploySkin) >= 0) {
        this.skin = this.game.deploySkin;
      }
      // 직전 전투 결과를 로비 첫 대사·배지로 이어 받는다 (Step 4-3)
      this.resultEcho = this.game.lastResult || null;
      // 필요한 리그만 미리 받는다 — 5인 기본복 + 지금 캐릭터의 스킨 3종 + 적·보스
      if (G.Rigs && G.CHARS) {
        G.CHARS.order.forEach((k) => { G.Rigs.load(G.CHARS.rigKey(k, 'basic')).catch(() => {}); });
        const selKey = CAST[this.sel] ? CAST[this.sel].key : 'kael';
        G.CHARS.skins.forEach((sk) => { G.Rigs.load(G.CHARS.rigKey(selKey, sk)).catch(() => {}); });
        ['scout', 'elite', 'arcanon'].forEach((k) => { G.Rigs.load(k).catch(() => {}); });
      }
      this._applyChar(true);
      this._drawSound();
      this._applyControls();
      this._drawStageSel();
      // 직전 전투의 오토 모드를 이어 받아 칩에 보여 준다 (처음에는 게임 기본 counter)
      this.autoPick = (this.game && this.game.autoMode) || this.autoPick || 'counter';
      this.flash.stage = this.flash.char = this.flash.skin = this.flash.auto = 0;
      this.summaryFlash = 0;
      if (this.sumFlashG) this.sumFlashG.alpha = 0;
      this._drawAutoChip();
      this._updateSummary();
      if (this.resultBadge) {
        const win = this.resultEcho === 'victory';
        this.resultBadge.visible = !!this.resultEcho;
        this.resultBadge.text = win ? '직전 전투 · 승리' : '직전 전투 · 패배';
        this.resultBadge.style.fill = win ? 0xffd166 : 0xff8091;
      }
      // 로비는 전투보다 조용하게 — BGM 을 낮춰 깔고, 출격하면 원래대로 올린다
      // Step 16: 뚝 끊지 않고 0.35초 램프로 내린다(더킹·램프는 audio.js 가 한 곳에서 관리)
      if (G.Sfx.setBgmBase) G.Sfx.setBgmBase(G.Sfx.mix.bgmLobby, 0.35);
      else { G.Sfx.bgmVolume = 0.22; if (G.Sfx.bgm && !G.Sfx.muted) G.Sfx.bgm.volume = 0.22; }
    }

    exit() {
      this.root.visible = false;
      if (G.Sfx.setBgmBase) G.Sfx.setBgmBase(G.Sfx.mix.bgm, 0.35);
      else { G.Sfx.bgmVolume = 0.38; if (G.Sfx.bgm && !G.Sfx.muted) G.Sfx.bgm.volume = 0.38; }
    }

    /* ================================================================ 캐릭터 · 스킨 · 대사 */
    /* 초상 텍스처 — 캐릭터·스킨별 파일. size 를 주면 그 크기에 맞춰 스케일한다 */
    _setPortrait(spr, key, skin, size) {
      if (!spr || !G.CHARS) return;
      const path = G.CHARS.portrait(key, skin || 'basic');
      if (spr._path === path) return;
      spr._path = path;
      G.Assets._img(path).then((img) => {
        if (!spr || spr.destroyed) return;
        const t = PIXI.Texture.from(img);
        t.source.scaleMode = 'linear';
        spr.texture = t;
        if (size) {
          const sc = size / Math.min(t.width, t.height);
          spr.scale.set(sc);
        }
      }).catch(() => {});
    }

    _applyChar(resetLine) {
      const cast = CAST[this.sel];
      if (resetLine) this.lineIdx = 0;

      // 초상화 — 프레임을 꽉 채우도록 크롭 (스킨을 따라 바뀐다)
      this._setPortrait(this.portraitSpr, cast.key, this.skin, null);
      this.portraitSpr.alpha = 1;

      // 이름판
      this.nameText.text = cast.name;
      this.nameText.style.fill = cast.accent;
      this.roleText.text = cast.role + '  ·  ' + (G.CHARS ? G.CHARS.skinName(cast.key, this.skin) : '');

      // 레일 선택 표시 — 고른 동료는 금빛 이름 + '출전' 표시, 나머지는 가라앉힌다
      this.thumbs.forEach((th, i) => {
        const on = i === this.sel;
        th.sel.visible = on;
        if (th.nm) {
          th.nm.text = (on && P.rail.dir !== 'h') ? '출전 · ' + th.cast.name : th.cast.name;
          th.nm.style.fill = on ? COL.goldSoft : COL.sub;
          th.nm.alpha = on ? 1 : 0.72;
        }
        if (th.tag) th.tag.visible = false;
      });
      if (this.rigGlow) this.rigGlow.tint = cast.color;

      this._applySkins();
      this._applySupportRows();
      this._showRig();
      this._showLine(false);
      this.bubbleT = 0.001;
      this.portraitFade = 0;
    }

    /* 스킨 칩 3칸 — 고른 스킨이 금테로 표시된다 */
    _applySkins() {
      const cast = CAST[this.sel];
      (this.skinBtns || []).forEach((b) => {
        const on = b.skin === this.skin;
        b.g.clear();
        plate(b.g, b.x, b.y, b.w, b.h, 8, on ? 0x241b06 : COL.plate, on ? 0.96 : 0.62);
        edge(b.g, b.x, b.y, b.w, b.h, 8, on ? COL.gold : 0x5f86ad, on ? 0.95 : 0.34, on ? 2 : 1.1);
        b.t.text = (on ? '✓ ' : '') + (G.CHARS ? G.CHARS.skinName(cast.key, b.skin) : b.skin);
        b.t.style.fill = on ? 0xffe9b0 : 0x9fb8d0;
      });
    }

    /* 지원 편성 — 직접 출전한 캐릭터는 빠진다는 것을 그 자리에서 알린다 */
    _applySupportRows() {
      const me = CAST[this.sel] ? CAST[this.sel].key : 'kael';
      (this.supportRows || []).forEach((r) => {
        const out = r.key === me;
        r.cap.text = out ? '이번 전투엔 직접 출전 · 지원 제외' : r.base;
        r.cap.style.fill = out ? 0x8a6f3e : 0xa8c2d8;
        if (r.role) r.role.alpha = out ? 0.4 : 1;
      });
      // 지원 편성 상태를 헤더에 한 줄로 — 누가 달려오고 누가 빠지는지 바로 보이게 (Step 19)
      if (this.supportSub) {
        const names = SUPPORT.filter((s) => s.key !== me).map((s) => s.name);
        const outName = SUPPORT.filter((s) => s.key === me).map((s) => s.name)[0];
        this.supportSub.text = names.length ? '지원 · ' + names.join(' ') : '지원 없음';
        if (outName) this.supportSub.text += '  (' + outName + ' 출전)';
        this.supportSub.style.fill = names.length ? COL.gold : COL.dim;
        this.supportSub.alpha = names.length ? 0.95 : 0.7;
      }
    }

    /* 리그 미리보기 — 고른 캐릭터·스킨의 파츠로 그 자리에서 갈아입는다 */
    async _showRig() {
      const cast = CAST[this.sel];
      if (!cast || !G.Rigs) return;
      const rigKey = G.CHARS.rigKey(cast.key, this.skin);
      if (this.rigKey === rigKey && this.rig) return;
      // 빠르게 여러 스킨을 오갈 때 늦게 도착한 이전 요청이 지금 선택을 덮지 않게 토큰으로 막는다
      const token = (this._rigToken = (this._rigToken || 0) + 1);
      let def = G.Rigs.get(rigKey);
      if (!def) { try { def = await G.Rigs.load(rigKey); } catch (e) { def = null; } }
      if (token !== this._rigToken) return;
      if (!def) return;
      if (this.rig) { this.rigLayer.removeChild(this.rig.root); this.rig = null; }
      const charDef = G.CHARS.get(cast.key);
      const rig = new G.Rig(def, { artFacing: charDef.artFacing, mainArm: charDef.mainArm });
      rig.setBodyPx(P.sdBody + 6);
      rig.root.x = P.sdX;
      rig.root.y = P.sdFoot;
      rig.setState('idle', 0.4, {});
      rig.update(0.016);
      this.rigLayer.addChild(rig.root);
      this.rig = rig;
      this.rigKey = rigKey;
      this.playLog.push({ t: +this.game.time.toFixed(2), rig: rigKey });
      if (this.playLog.length > 40) this.playLog.shift();
    }

    /* 지금 고른 캐릭터·스킨 (키보드 Enter 출격·검증용) */
    chosen() {
      return { key: CAST[this.sel] ? CAST[this.sel].key : 'kael', skin: this.skin };
    }

    setSkin(skin) {
      const skins = G.CHARS ? G.CHARS.skins : ['basic'];
      if (skins.indexOf(skin) < 0) return false;
      if (this.skin === skin) return false;
      this.skin = skin;
      this.flash.skin = 0.8;
      this._applyChar(false);
      G.Sfx.ui(true);
      return true;
    }

    _showLine(withVoice) {
      const cast = CAST[this.sel];
      let line = cast.lines[this.lineIdx % cast.lines.length];
      // 직전 전투 결과(승/패)에 반응하는 첫 대사 — 한 번 누르면 평소 대사로 돌아간다
      if (this.resultEcho && this.lineIdx === 0 && cast.resultLines) {
        const echo = cast.resultLines[this.resultEcho];
        if (echo) line = echo;
      }
      this.bubbleText.text = line;
      this.bubbleT = 0.001;
      this.playLog.push({ t: +this.game.time.toFixed(2), char: cast.key, line: this.lineIdx, text: line, voice: !!withVoice });
      if (this.playLog.length > 40) this.playLog.shift();
      if (withVoice) {
        // audio/ 에 있는 그 캐릭터의 한국어 보이스. 없으면 UI 효과음으로 대신한다.
        const played = G.Sfx.playVoice(cast.voice, { priority: 2, min: 1400 });
        if (!played) G.Sfx.ui(true);
      }
    }

    tapCharacter() {
      const cast = CAST[this.sel];
      this.lineIdx = (this.lineIdx + 1) % cast.lines.length;
      this.pressT = 0.44;
      this._showLine(true);
      this.tips++;
      G.Sfx.ui(true);
    }

    select(i) {
      if (i < 0 || i >= CAST.length) return;
      if (i === this.sel) { this.tapCharacter(); return; }
      this.sel = i;
      this.flash.char = 0.8;
      this._applyChar(true);
      G.Sfx.ui(true);
    }

    toggleSound() {
      this.game.muted = G.Sfx.toggleMute();
      this._drawSound();
      if (!this.game.muted) G.Sfx.ui(true);
    }

    toggleControls() {
      this.controlsOpen = !this.controlsOpen;
      this._applyControls();
      G.Sfx.ui(true);
    }

    /* ================================================================ 입력 */
    pointerDown(x, y, id) {
      const inRect = (r) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
      for (let i = 0; i < (this.stagePills || []).length; i++) {
        if (inRect(this.stagePills[i].r)) { this.selectStage(i); return true; }
      }
      if (inRect(P.sound)) { this.toggleSound(); return true; }
      if (this.tabBtns) {
        for (const k of Object.keys(this.tabBtns)) {
          if (inRect(this.tabBtns[k].r)) { this.setTab(k); return true; }
        }
      }
      if (inRect(P.keyToggle) && P.mode !== 'portrait') { this.toggleControls(); return true; }
      if (inRect(P.autoChip)) { this.cycleAutoPick(); return true; }
      for (const b of (this.skinBtns || [])) {
        if (inRect(b)) { this.setSkin(b.skin); return true; }
      }
      if (inRect(P.sortie)) {
        // 고른 캐릭터·스킨·오토 시작 모드가 그대로 전투로 넘어간다 (Step 7 · Step 19)
        this.game.autoMode = this.autoPick;
        this.game.deployFromLobby(CAST[this.sel].key, this.skin);
        return true;
      }
      const R = P.rail;
      for (let i = 0; i < this.thumbs.length; i++) {
        const th = this.thumbs[i];
        if (G.dist(x, y, th.cx, th.cy) <= R.r + 4) { this.select(i); return true; }
      }
      if (inRect(P.stageHit)) { this.tapCharacter(); return true; }
      return false;
    }

    /* ================================================================ 프레임 */
    update(dt) {
      this.t += dt;
      const t = this.t;

      /* Step 19 — 선택 피드백 타이머 · 요약 줄/오토 칩 밝기 */
      ['stage', 'char', 'skin', 'auto'].forEach((k) => {
        if (this.flash[k] > 0) this.flash[k] = Math.max(0, this.flash[k] - dt);
      });
      if (this.summaryFlash > 0) {
        this.summaryFlash -= dt;
        if (this.summaryFlash <= 0) { this.summaryFlash = 0; this._updateSummary(); }
      }
      if (this.sumFlashG) this.sumFlashG.alpha = this.summaryFlash > 0 ? Math.min(0.55, this.summaryFlash * 0.5) : 0;
      if (this.stageGlowG && this.stagePills) {
        const p = this.stagePills[this.game.stageIndex | 0];
        const g = this.stageGlowG;
        g.clear();
        if (p) {
          const pulse = 0.5 + 0.5 * Math.sin(t * 2.2);
          const hot = this.flash.stage > 0 ? this.flash.stage / 0.75 : 0;
          g.roundRect(p.r.x - 2, p.r.y - 2, p.r.w + 4, p.r.h + 4, 13)
            .stroke({ width: 2, color: 0xffe9b0, alpha: 0.10 + 0.14 * pulse + 0.55 * hot });
        }
      }
      if (this.charFxG) {
        this.charFxG.alpha = this.flash.char > 0 ? Math.min(1, this.flash.char / 0.8) : 0;
      }
      if (this.autoChipBg) {
        const hot = this.flash.auto > 0;
        this.autoChipText.alpha = hot ? 1 : 0.86;
        if (hot !== this._autoHot) { this._autoHot = hot; this._drawAutoChip(); }
      }

      // 배경 호흡
      if (this.bgSpr) {
        this.bgSpr.x = P.V.w / 2 + Math.sin(t * 0.09) * 7;
        this.bgSpr.y = P.V.h / 2 + Math.sin(t * 0.07 + 1) * 4;
      }
      this.beam.alpha = 0.14 + Math.sin(t * 0.6) * 0.035;
      this.warmGlow.alpha = 0.18 + Math.sin(t * 0.5 + 0.6) * 0.04;

      for (const m of this.mists) {
        m.x += m._vx * dt;
        if (m.x - m.width / 2 > P.V.w + 60) m.x = -m.width / 2 - 60;
      }

      for (const s of this.embers) {
        s.y -= s._vy * dt;
        s.x += Math.sin(t * 0.7 + s._ph) * 9 * dt + s._vx * dt;
        if (s.y < -24) {
          s.y = P.V.h + G.rand(24, 6);
          s.x = G.rand(P.V.w + 40, -40);
        }
      }

      // 캐릭터 전환 페이드 (초상 텍스처가 준비된 뒤에만 크기를 맞춘다)
      const ptex = this.portraitSpr.texture;
      if (ptex && ptex.width > 1) {
        if (this.portraitFade < 1) {
          this.portraitFade = Math.min(1, this.portraitFade + dt * 4.2);
          const f = G.easeOutCubic(this.portraitFade);
          this.portraitSpr.alpha = 0.25 + 0.75 * f;
          const base = Math.max(P.stage.w / ptex.width, P.stage.h / ptex.height);
          this.portraitSpr.scale.set(base * (0.98 + 0.02 * f), base * (1.0 + 0.01 * f));
        } else {
          // 아주 미세한 호흡 (살아 있는 느낌)
          const base = Math.max(P.stage.w / ptex.width, P.stage.h / ptex.height);
          this.portraitSpr.scale.set(base * (1 + Math.sin(t * 0.9) * 0.004), base * (1 + Math.sin(t * 0.9 + 0.6) * 0.004));
        }
      }

      // 리그 미리보기 — 대기 호흡 + 눌렀을 때 팔을 든다
      if (this.pressT > 0) this.pressT = Math.max(0, this.pressT - dt);
      const press = this.pressT > 0 ? this.pressT / 0.44 : 0;
      const hop = press > 0 ? Math.sin((1 - press) * Math.PI) * 26 : 0;
      if (this.rig && this.rig.body && !this.rig.body.destroyed) {
        this.rig.setState(press > 0 ? 'victory' : 'idle', 0.5, {});
        this.rig.root.y = P.sdFoot - hop;
        this.rig.update(dt);
      }
      this.rigShadow.width = 190 - hop * 1.2;
      this.rigShadow.alpha = 0.5 - hop * 0.004;
      this.rigGlow.alpha = 0.12 + Math.sin(t * 2.4) * 0.03 + press * 0.16;

      // 말풍선 등장
      if (this.bubbleT > 0) {
        this.bubbleT = Math.min(1, this.bubbleT + dt * 5.5);
        const p = G.easeOutCubic(this.bubbleT);
        this.bubbleC.alpha = p;
        this.bubbleC.scale.set(0.97 + 0.03 * p, 0.97 + 0.03 * p);
        this.bubbleC.position.set(P.bubble.x + P.bubble.w / 2, P.bubble.y + P.bubble.h / 2 + (1 - p) * 12);
      }

      // 힌트 깜빡임 (스테이지 선택 안내가 떠 있으면 그것을 먼저 보여 준다)
      if (this._hintRevert > 0) {
        this._hintRevert -= dt;
        this.hintText.alpha = 0.92;
        if (this._hintRevert <= 0) {
          this.hintText.text = '캐릭터를 누르면 대사가 바뀝니다';
          this.hintText.style.fill = COL.dim;
        }
      } else if (this.hintText) {
        this.hintText.alpha = 0.5 + Math.sin(t * 2.6) * 0.25;
      }

      // 출격 버튼 숨쉬기
      if (this.sortieText) {
        const p = 1 + Math.sin(t * 2.2) * 0.012;
        this.sortieText.scale.set(p, p);
      }
      // 선택 레일 링 회전감
      this.thumbs.forEach((th, i) => {
        if (!th.sel.visible) return;
        th.sel.alpha = 0.75 + Math.sin(t * 3 + i) * 0.22;
      });
    }

    /* ================================================================ 화면 배치 (Step 9-1) */
    /* 가로↔세로나 화면 크기가 바뀌면 로비를 새 배치로 다시 만든다 (선택·탭 상태는 이어진다) */
    applyLayout(mode, w, h) {
      const same = this.built && this.mode === mode && this.bw === w && this.bh === h;
      this.mode = mode;
      this.bw = w;
      this.bh = h;
      P = (mode === 'portrait') ? layoutPortrait(w, h) : layoutLandscape();
      if (same) return false;
      this._rebuild();
      return true;
    }

    _rebuild() {
      const keep = {
        sel: this.sel, skin: this.skin, controlsOpen: this.controlsOpen,
        tab: this.tab || 'support', lineIdx: this.lineIdx,
        resultEcho: this.resultEcho, tips: this.tips,
      };
      const vis = this.root.visible;
      const kids = this.root.removeChildren();
      kids.forEach((c) => { try { c.destroy({ children: true }); } catch (e) { /* 이미 없어진 것 */ } });
      this.thumbs = [];
      this.skinBtns = [];
      this.supportRows = [];
      this.mists = [];
      this.embers = [];
      this.stagePills = [];
      this.rig = null;
      this.rigKey = null;
      // Step 21 — 화면 크기가 바뀌어 다시 만들 때, 먼저 그리는 단계(_buildStageSelect → _drawStageSel)가
      // 이미 파괴된 텍스트의 style(null)을 건드리지 않도록 이전 위젯 참조를 비운다. 모두 다시 만들어진다.
      this.sumText = null;
      this.sortieSub = null;
      this.hintText = null;
      this.bubbleText = null;
      this.nameText = null;
      this.roleText = null;
      this.autoChipText = null;
      this.tabBtns = null;
      this.resultBadge = null;
      Object.assign(this, keep);
      this.playLog = this.playLog || [];
      this._build();
      this.built = true;
      this.root.visible = vis;
      this._applyChar(false);
      this._drawSound();
      this._applyControls();
      this._drawStageSel();
      this._drawTabs();
      this._applyTab();
      if (this.resultBadge) {
        const win = this.resultEcho === 'victory';
        this.resultBadge.visible = !!this.resultEcho;
        this.resultBadge.text = win ? '직전 전투 · 승리' : '직전 전투 · 패배';
        this.resultBadge.style.fill = win ? 0xffd166 : 0xff8091;
      }
    }

    /* 검증용: 지긌 배치된 로비 요소의 화면 좌표 */
    layoutInfo() {
      const h = this.hits();
      const r = (o) => ({ x: +o.x.toFixed(1), y: +o.y.toFixed(1), w: +o.w.toFixed(1), h: +o.h.toFixed(1) });
      return {
        mode: P.mode, vw: P.V.w, vh: P.V.h,
        sound: r(h.sound), controls: r(h.keyToggle || P.keyToggle), sortie: r(h.sortie), stage: r(h.stage),
        stages: h.stages.map(r),
        stageTexts: h.stageTexts,
        stageCompact: !!this.stageCompact,
        skins: h.skins.map((s) => Object.assign(r(s), { skin: s.skin })),
        chars: h.chars.map((c) => Object.assign(r(c), { key: c.key })),
        tabs: this.tabBtns ? Object.keys(this.tabBtns).map((k) => Object.assign({ key: k }, r(this.tabBtns[k].r))) : [],
        panels: {
          support: r(P.support), keys: r(P.keys),
          supportVisible: !!(this.supportC && this.supportC.visible),
          keysVisible: !!(this.keysC && this.keysC.visible),
        },
        stageFrame: r({ x: P.stage.x - 10, y: P.stage.y - 10, w: P.stage.w + 20, h: P.stage.h + 20 }),
        bubble: r(P.bubble),
        name: r(P.name),
        skinBar: r(P.skins),
        rail: r(P.rail),
        hint: { x: +this.hintText.x.toFixed(1), y: +this.hintText.y.toFixed(1) },
        summary: r(P.summary),
        autoChip: r(P.autoChip),
        sumText: this.sumText ? (() => {
          const b = this.sumText.getBounds();
          return { t: this.sumText.text, x: +b.x.toFixed(1), y: +b.y.toFixed(1), w: +b.width.toFixed(1), h: +b.height.toFixed(1) };
        })() : null,
        tag: (this.thumbs[this.sel] && this.thumbs[this.sel].nm) ? (() => {
          const tb = this.thumbs[this.sel].nm;
          const b = tb.getBounds();
          return { t: tb.text, vis: true, x: +b.x.toFixed(1), y: +b.y.toFixed(1), w: +b.width.toFixed(1), h: +b.height.toFixed(1) };
        })() : null,
        title: { x: 26, y: 8 },
      };
    }

    /* ================================================================ 검증용 */
    state() {
      const cast = CAST[this.sel];
      return {
        active: this.root.visible,
        phase: this.game.phase,
        char: cast.key,
        charName: cast.name,
        role: cast.role,
        voice: cast.voice,
        skin: this.skin,
        skinName: G.CHARS ? G.CHARS.skinName(cast.key, this.skin) : this.skin,
        rigKey: this.rigKey,
        rigParts: this.rig ? this.rig.partNames.length : 0,
        portrait: G.CHARS ? G.CHARS.portrait(cast.key, this.skin) : null,
        skins: G.CHARS ? G.CHARS.skins.slice() : [],
        lineIndex: this.lineIdx,
        lineCount: cast.lines.length,
        line: cast.lines[this.lineIdx % cast.lines.length],
        text: this.bubbleText.text,
        soundOn: !this.game.muted,
        controlsOpen: this.controlsOpen,
        keyRowsVisible: this.keyRows.visible,
        bubbleAlpha: +this.bubbleC.alpha.toFixed(3),
        pressT: +this.pressT.toFixed(2),
        stage: this.game.stage ? this.game.stage.key : null,
        stageIndex: this.game.stageIndex | 0,
        stageName: G.STAGES[this.game.stageIndex | 0].name,
        stageCount: G.STAGES.length,
        resultEcho: this.resultEcho || null,
        resultBadge: this.resultBadge && this.resultBadge.visible ? this.resultBadge.text : null,
        // ---- Step 19 : 선택 상태·요약 ----
        autoPick: this.autoPick,
        autoChip: this.autoChipText ? this.autoChipText.text : null,
        summary: this.sumText ? this.sumText.text : null,
        summaryFlash: +this.summaryFlash.toFixed(2),
        flash: { stage: +this.flash.stage.toFixed(2), char: +this.flash.char.toFixed(2),
          skin: +this.flash.skin.toFixed(2), auto: +this.flash.auto.toFixed(2) },
        selectedTag: (this.thumbs[this.sel] && this.thumbs[this.sel].nm) ? this.thumbs[this.sel].nm.text.indexOf('출전') >= 0 : false,
        selectedName: (this.thumbs[this.sel] && this.thumbs[this.sel].nm) ? this.thumbs[this.sel].nm.text : null,
        skinTags: (this.skinBtns || []).map((b) => b.t.text),
        supportSub: this.supportSub ? this.supportSub.text : null,
        log: this.playLog.slice(-6),
      };
    }

    hits() {
      const R = P.rail;
      return {
        sound: { ...P.sound },
        controls: { ...P.keyToggle },
        sortie: { ...P.sortie },
        stage: { ...P.stageHit },
        stages: (this.stagePills || []).map((p) => ({ ...p.r, key: p.stage.key })),
        stageTexts: (this.stagePills || []).map((p) => {
          const out = [];
          [p.num, p.nm, p.en, p.zone].forEach((t) => {
            if (!t || t.destroyed || !t.visible) return;
            const b = t.getBounds();
            out.push({ t: t.text, x: +b.x.toFixed(1), y: +b.y.toFixed(1), w: +b.width.toFixed(1), h: +b.height.toFixed(1) });
          });
          return out;
        }),
        skins: (this.skinBtns || []).map((b) => ({ x: b.x, y: b.y, w: b.w, h: b.h, skin: b.skin })),
        chars: this.thumbs.map((th) => ({
          key: th.cast.key, x: th.cx - R.r, y: th.cy - R.r, w: R.r * 2, h: R.r * 2,
        })),
      };
    }
  }

  Lobby.CAST = CAST;
  G.Lobby = Lobby;
})();
