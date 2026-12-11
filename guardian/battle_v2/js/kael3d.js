/* Step 33 — 카엘 1타를 3D 제작→2D 렌더 스프라이트로 교체.
   Blender 4.2(Cycles)에서 셀 셰이딩+외곽선으로 렌더한 9프레임(0·2·4·6·8·10·12·14·16F)을
   atk1 구간에서만 관절 리그 위에 겹쳐 재생한다. 다른 타격·다른 캐릭터는 건드리지 않는다.
   스프라이트는 assets/kael3d/atk1_00..08.png, 캐릭터 키 332px 기준. */
(function () {
  const G = window.G;
  if (!G) return;

  const BASE = 'assets/kael3d/';
  const N = 9;
  const ANCHOR = [0.4691, 0.8187];      // 발밑 앵커(스프라이트 px 241.1 / 338.1)
  const K = {
    frames: [],
    ready: false,
    index: -1,
    spr: null,
    failed: 0,
  };

  function tex(i) {
    return PIXI.Texture.from(BASE + 'atk1_0' + i + '.png');
  }

  K.load = function () {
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

  /* atk1 진행도 p(0~1) 로 프레임 선택 후 배치 */
  K.show = function (hero, p) {
    if (!K.ready) return false;
    const s = K.attach(hero);
    const idx = Math.max(0, Math.min(N - 1, Math.round(p * (N - 1))));
    if (idx !== K.index) {
      s.texture = K.frames[idx];
      K.index = idx;
    }
    // 리그와 같은 좌표 규칙 — obj 원점(발밑) 기준, x 는 돌진 오프셋
    s.x = hero.sprite ? hero.sprite.x : 0;
    s.y = hero.sprite ? hero.sprite.y : 0;
    s.scale.set(hero.facing >= 0 ? 1 : -1, 1);
    s.alpha = 1;
    s.visible = true;
    return true;
  };

  K.hide = function () {
    if (K.spr) K.spr.visible = false;
    K.index = -1;
  };

  K.info = function () {
    return { ready: K.ready, index: K.index, frames: K.frames.length, visible: !!(K.spr && K.spr.visible) };
  };

  G.Kael3D = K;
  // util.js 뒤, actors.js 앞에서 로드되므로 여기서 바로 시작한다.
  K.load();
})();
