/* Step 33 — 카엘 1타를 3D 제작→2D 렌더 스프라이트로 교체.
   Blender 4.2(Cycles)에서 셀 셰이딩+외곽선으로 렌더한 9프레임(0·2·4·6·8·10·12·14·16F)을
   atk1 구간에서만 관절 리그 위에 겹쳐 재생한다. 다른 타격·다른 캐릭터는 건드리지 않는다.
   스프라이트는 assets/kael3d/atk1_00..08.png, 캐릭터 키 332px 기준.

   Step 35 — 라이브에서 내림(비활성). 회색 점토 임시본이 2D 카엘 사이에 튀어나와 어색해서,
     K.ENABLED = false 로 두면 스프라이트를 아예 로드하지 않고(네트워크 0) 1타는 기존 2D 관절 리그로 나간다.
     파이프라인(9장 PNG·Blender 스크립트·아래 코드)은 그대로 남겨 두고, 새 3D 카엘이 준비되면
     이 값만 true 로 바꿔 다시 연결한다. Step 34 의 히트스톱·셰이크·여운은 이 파일과 무관하게 유지된다.

   Step 34 — 손맛 다듬기 3가지
     ① 타격 구간(F6~F10, index 3~5)에서 프레임이 넘어갈 때 이전 프레임을 짧게 남겨
        찌르기의 '잔상'을 만든다(0.09초, 알파 0.22). 9장뿐인 스프라이트의 끊김을 가린다.
     ② 1타가 끝나 리그(2D 관절)로 돌아갈 때 스프라이트를 0.08초 동안 서서히 지운다.
        한 프레임에 툭 바뀌던 이음새가 사라진다(K.fadeOut → K.update).
     ③ 히트스톱 중에는 stateT 가 멈추므로 스프라이트도 타격 프레임에 그대로 멈춰 선다
        (히트스톱을 화면으로 보여 주는 역할). */
(function () {
  const G = window.G;
  if (!G) return;

  const BASE = 'assets/kael3d/';
  const N = 9;
  const ANCHOR = [0.4758, 0.8115];      // 발밑 앵커(스프라이트 px 276.9 / 351.4)
  const K = {
    ENABLED: false,                     // Step 35 — 회색 3D 임시본 비활성(2D 복구). 새 3D 카엘 완성 시 true
    frames: [],
    ready: false,
    index: -1,
    spr: null,
    failed: 0,
    ghosts: [],
    fadeT: 0,
    fadeDur: 0,
  };

  function tex(i) {
    return PIXI.Texture.from(BASE + 'atk1_0' + i + '.png');
  }

  K.load = function () {
    /* Step 35 — 꺼져 있으면 9장을 받지 않는다(모바일 트래픽·메모리 0). */
    if (!K.ENABLED) return K;
    let pending = N;
    for (let i = 0; i < N; i++) {
      const img = new Image();
      img.onload = function () {
        K.frames[i] = PIXI.Texture.from(img);
        pending--;
        if (pending === 0) { K.ready = true; K.index = -1; }
      };
      img.onerror = function () { K.failed++; };
      img.src = BASE + 'atk1_0' + i + '.png';
      K.frames[i] = null;
    }
    return K;
  };

  K.attach = function (hero) {
    if (K.spr && K.spr.parent) return K.spr;
    const s = new PIXI.Sprite(K.frames[0]);
    s.anchor.set(ANCHOR[0], ANCHOR[1]);
    s.visible = false;
    s.zIndex = 6;
    hero.obj.addChild(s);
    K.spr = s;
    return s;
  };

  /* 잔상 한 장 — 지금 프레임의 복사본을 살짝 뒤에 남기고 K.update 가 지운다 */
  K._ghost = function (hero) {
    const t = K.frames[K.index];
    if (!t || !K.spr || !K.spr.parent) return;
    const g = new PIXI.Sprite(t);
    g.anchor.set(K.spr.anchor.x, K.spr.anchor.y);
    g.x = K.spr.x - 16 * (hero.facing >= 0 ? 1 : -1);
    g.y = K.spr.y;
    g.scale.set(K.spr.scale.x, K.spr.scale.y);
    g.alpha = 0.22;
    g.tint = 0x9fd6ff;
    g.zIndex = 5;
    K.spr.parent.addChild(g);
    K.ghosts.push({ spr: g, t: 0, dur: 0.09, a0: 0.22 });
    while (K.ghosts.length > 3) {
      const o = K.ghosts.shift();
      if (o.spr && !o.spr.destroyed) o.spr.destroy();
    }
  };

  /* atk1 진행도 p(0~1) 로 프레임 선택 후 배치 */
  K.show = function (hero, p) {
    if (!K.ENABLED || !K.ready) return false;
    const s = K.attach(hero);
    const idx = Math.max(0, Math.min(N - 1, Math.round(p * (N - 1))));
    if (idx !== K.index) {
      if (idx >= 4 && idx <= 5 && K.index >= 3 && s.visible) K._ghost(hero);   // 타격 순간 잔상
      s.texture = K.frames[idx];
      K.index = idx;
    }
    // 리그와 같은 좌표 규칙 — obj 원점(발밑) 기준, x 는 돌진 오프셋
    s.x = hero.sprite ? hero.sprite.x : 0;
    s.y = hero.sprite ? hero.sprite.y : 0;
    s.scale.set(hero.facing >= 0 ? 1 : -1, 1);
    s.alpha = 1;
    s.visible = true;
    K.fadeT = 0;
    return true;
  };

  /* 1타 종료 → 2D 리그로 복귀할 때: 한 프레임에 끊지 않고 짧게 겹쳐 지운다 */
  K.fadeOut = function (hero, dur) {
    if (!K.spr || !K.spr.visible) return false;
    K.fadeDur = dur || 0.045;
    K.fadeT = K.fadeDur;
    return true;
  };

  /* 매 프레임(실시간) 페이드·잔상 정리 — battle.js 가 realDt 로 부른다 */
  K.update = function (realDt) {
    if (K.fadeT > 0) {
      K.fadeT = Math.max(0, K.fadeT - realDt);
      if (K.spr) K.spr.alpha = K.fadeDur > 0 ? (K.fadeT / K.fadeDur) : 0;
      if (K.fadeT === 0) K.hide();
    }
    for (let i = K.ghosts.length - 1; i >= 0; i--) {
      const g = K.ghosts[i];
      g.t += realDt;
      const p = g.t / g.dur;
      if (p >= 1) {
        if (g.spr && !g.spr.destroyed) g.spr.destroy();
        K.ghosts.splice(i, 1);
        continue;
      }
      if (g.spr) g.spr.alpha = g.a0 * Math.pow(1 - p, 1.6);
    }
  };

  K.hide = function () {
    if (K.spr) { K.spr.visible = false; K.spr.alpha = 1; }
    K.index = -1;
    K.fadeT = 0;
    for (const g of K.ghosts) if (g.spr && !g.spr.destroyed) g.spr.destroy();
    K.ghosts.length = 0;
  };

  K.info = function () {
    return {
      enabled: K.ENABLED, ready: K.ready, index: K.index, frames: K.frames.length,
      visible: !!(K.spr && K.spr.visible),
      alpha: K.spr ? +K.spr.alpha.toFixed(2) : null,
      fading: K.fadeT > 0, ghosts: K.ghosts.length,
    };
  };

  G.Kael3D = K;
  // util.js 뒤, actors.js 앞에서 로드되므로 여기서 바로 시작한다.
  K.load();
})();
