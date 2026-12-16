/* fx.js : 애니/웹툰풍 검기·타격·충격파·먼지·파편·속도선 */
(function () {
  const T = () => G.Assets.tex;

  class Fx {
    constructor(layer, back = null) {
      this.layer = layer;
      /* 캐릭터 뒤 레이어 (build746). 없으면 같은 레이어를 쓴다. */
      this.back = back || layer;
      this.items = [];
      /* 검증 훅 (Step 10-5) — 지금 살아 있는 이펙트 수(count)와 최근 발생 기록(log).
         items 배열은 그대로 두므로 기존 검증(길이·clear)과 호환된다. */
      this.emitted = 0;
      this.log = [];
      /* ParticleFX 시트 재생 기록 — fx.log 와 분리해 기존 검증(로그 창)을 건드리지 않는다 */
      this.sheetLog = [];
      this.sheetCount = 0;
    }

    /* 지금 살아 있는 이펙트 개수 — 파티클 폭주 감시용 */
    get count() { return this.items.length; }

    /* Step 31 — 지금 살아 있는 잔상(고스트) 개수 */
    get ghosts() { return this.items.filter((it) => it.kind === 'ghost').length; }

    /* 오브젝트를 앞/뒤 레이어에 넣는다 — 면·돔은 기본이 '뒤' */
    _add(obj, behind) {
      (behind ? this.back : this.layer).addChild(obj);
      return obj;
    }

    _note(kind) {
      this.emitted++;
      this.kindCount = this.kindCount || {};
      this.kindCount[kind] = (this.kindCount[kind] || 0) + 1;
      this.log.push(kind);
      if (this.log.length > 160) this.log.shift();
    }

    /* ---------- 파티클 ---------- */
    _particle(x, y, opts) {
      const o = Object.assign(
        { color: 0xffffff, size: 10, vx: 0, vy: 0, life: 0.5, grav: 0, drag: 0.9,
          additive: true, tex: 'soft', rot: 0, spin: 0, fade: 1.2 },
        opts
      );
      const s = new PIXI.Sprite(T()[o.tex]);
      s.anchor.set(0.5);
      s.x = x; s.y = y;
      s.tint = o.color;
      s.width = o.size; s.height = o.size;
      s.rotation = o.rot;
      s.alpha = 1;
      if (o.additive) s.blendMode = 'add';
      this.layer.addChild(s);
      const item = {
        obj: s, t: 0, life: o.life, vx: o.vx, vy: o.vy, grav: o.grav, drag: o.drag,
        size: o.size, spin: o.spin, fade: o.fade,
        update: (dt) => {
          item.t += dt;
          const p = item.t / item.life;
          if (p >= 1) return false;
          s.x += item.vx * dt;
          s.y += item.vy * dt;
          item.vy += item.grav * dt;
          const d = Math.pow(item.drag, dt * 60);
          item.vx *= d; item.vy *= d;
          if (item.spin) s.rotation += item.spin * dt;
          const k = 1 - p;
          const sc = item.size * (0.35 + 0.65 * k);
          s.width = sc; s.height = sc;
          s.alpha = Math.pow(k, item.fade);
          return true;
        },
      };
      this.items.push(item);
      return item;
    }

    // The sigil gathers in the sword, travels as light, then leaves space for the impact.
    gateLight(x, y, tx, ty) {
      const g = new PIXI.Graphics();
      this.layer.addChild(g);
      this._note('gateLight');
      const item = { obj:g, t:0, update:(dt)=>{
        item.t += dt;
        const t=item.t, life=.38;
        if (t >= life) return false;
        const a=G.clamp((t-.13)/.25,0,1);
        const u=a*a*(3-2*a);
        const px=x+(tx-x)*u, py=y+(ty-y)*u-Math.sin(u*Math.PI)*54;
        const k=t<.13 ? t/.13 : 1;
        const d=tx>=x?1:-1;
        g.clear();
        if (u<.98) {
          for (let j=7;j>=1;j--) {
            const q=Math.max(0,u-j*.046), fx=x+(tx-x)*q, fy=y+(ty-y)*q-Math.sin(q*Math.PI)*54;
            if(u>.02)g.circle(fx,fy,9+15*k*(1-j/8)).fill({color:j>3?0x2576df:0x63dbff,alpha:(1-j/8)*.23});
          }
          const r=12+21*k;
          g.circle(px,py,r*1.55).fill({color:0x378bff,alpha:.17});
          g.circle(px,py,r).fill({color:0x79d4ff,alpha:.22});
          g.circle(px,py,r*.72).stroke({color:0x76defe,width:3,alpha:.8});
          g.circle(px,py,r*.34).fill({color:0xe4faff,alpha:.92});
          for(let j=0;j<4;j++){
            const w=t*20*d+j*Math.PI/2, ax=Math.cos(w)*r, ay=Math.sin(w)*r*.6;
            g.moveTo(px+ax*.55,py+ay*.55).lineTo(px+ax*1.18,py+ay*1.18)
              .stroke({color:0xc0edff,width:2,alpha:.8});
          }
        }
        return true;
      }};
      this.items.push(item);
    }

    /* ---------- 타격 스파크 (방향성) ----------
       opts.spread : 부채꼴 폭(rad) · opts.tex : 파편 텍스처('spark' 는 길쭉한 불티)
       opts.speed  : 추가 배율 — 3타·스킬에서 밀도를 올린다 */
    sparkBurst(x, y, color = 0xffffff, count = 12, power = 420, dir = null, opts = null) {
      const o = opts || {};
      const spread = o.spread == null ? 1.1 : o.spread;
      const tex = o.tex || 'soft';
      const mul = o.speed == null ? 1 : o.speed;
      for (let i = 0; i < count; i++) {
        const a = dir === null ? G.rand(G.TAU) : dir + G.rand(spread, -spread);
        const sp = power * mul * G.rand(1.25, 0.35);
        this._particle(x, y, {
          color: G.chance(0.35) ? 0xffffff : color,
          size: G.rand(22, 8),
          vx: Math.cos(a) * sp,
          vy: Math.sin(a) * sp * 0.8,
          life: G.rand(0.6, 0.24),
          grav: 620,
          drag: 0.9,
          tex,
          rot: a,
        });
      }
      this.impact(x, y, color, 0.7);
      this._note('spark');
    }

    /* ---------- 네 갈래 별 섬광 (애니 타격의 핵심) ---------- */
    hitSpark(x, y, color = 0xcfeaff, scale = 1, dur = 0.22) {
      const s = new PIXI.Sprite(T().spark);
      s.anchor.set(0.5);
      s.x = x; s.y = y;
      s.tint = color;
      s.blendMode = 'add';
      s.rotation = G.rand(G.TAU);
      s.width = 120 * scale; s.height = 120 * scale;
      this.layer.addChild(s);
      const item = {
        obj: s, t: 0,
        update: (dt) => {
          item.t += dt;
          const p = item.t / dur;
          if (p >= 1) return false;
          const sc = (0.55 + 0.85 * G.easeOutCubic(p)) * scale;
          s.scale.set(sc, sc * (1 - 0.15 * p));
          s.alpha = Math.pow(1 - p, 1.5);
          return true;
        },
      };
      this.items.push(item);
      this.impact(x, y, color, 0.55 * scale);
      this._note('star');
    }

    impact(x, y, color = 0xaad8ff, scale = 1) {
      const s = new PIXI.Sprite(T().glow);
      s.anchor.set(0.5);
      s.x = x; s.y = y;
      s.tint = color;
      s.blendMode = 'add';
      s.width = 30 * scale; s.height = 30 * scale;
      this.layer.addChild(s);
      const item = {
        obj: s, t: 0,
        update: (dt) => {
          item.t += dt;
          const p = item.t / 0.22;
          if (p >= 1) return false;
          const sc = (32 + 106 * G.easeOutCubic(p)) * scale;
          s.width = sc; s.height = sc;
          s.alpha = (1 - p) * 0.66;
          return true;
        },
      };
      this.items.push(item);
    }

    /* ---------- 검기 (2색 크레센트: 시안 코어 + 골드/백색 테두리) ---------- */
    slash(x, y, opts = {}) {
      const o = Object.assign(
        { radius: 150, spread: 1.15, angle: -0.18, width: 22, color: 0x2f6bff,
          color2: 0x8fd0ff, edge: null, dir: 1, dur: 0.17, scale: 1, spiral: 0.16, flare: 1, flip: false },
        opts
      );
      const g = new PIXI.Graphics();
      g.x = x; g.y = y;
      g.blendMode = 'add';
      g.rotation = o.angle;
      const mir = o.flip ? -1 : 1;      // 왼쪽을 보고 벨 때는 검궤적도 좌우로 뒤집는다
      g.scale.set(o.scale * 0.9 * mir, o.scale * 0.9);
      this.layer.addChild(g);

      const a0 = -o.spread / 2;
      const a1 = o.spread / 2;
      const layer = (radius, width, color, alpha, spiral, taperPow, ySquash = 1) => {
        const N = 30;
        const pts = [];
        const edge = (sign, revS) => {
          for (let k = 0; k <= N; k++) {
            const t = revS ? 1 - k / N : k / N;
            const a = a0 + (a1 - a0) * t;
            const th = width * Math.pow(Math.sin(Math.PI * t), taperPow);
            const r = radius * (1 - spiral * t);
            pts.push([Math.cos(a) * (r + sign * th), Math.sin(a) * (r + sign * th) * ySquash]);
          }
        };
        edge(1, false);
        edge(-1, true);
        g.beginPath();
        g.moveTo(pts[0][0], pts[0][1]);
        for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]);
        g.closePath();
        g.fill({ color, alpha });
      };

      // Three translucent echo trails, then violet bloom, blue edge and white core.
      layer(o.radius * 1.18, o.width * 2.2, 0x7553ff, 0.11 * o.flare, o.spiral, 1.6);
      layer(o.radius * 1.12, o.width * 1.8, 0x9a7aff, 0.16 * o.flare, o.spiral, 1.8);
      layer(o.radius * .93, o.width * 1.0, 0x54aaff, 0.18 * o.flare, o.spiral, 2.0);
      // 바깥 잔광 → 골드/2색 테두리 → 시안 → 백색 코어
      layer(o.radius * 1.06, o.width * 1.55, o.color, 0.13 * o.flare, o.spiral, 1.8);
      layer(o.radius * 1.02, o.width * 1.05, o.color2, 0.22 * o.flare, o.spiral * 0.9, 2.0);
      if (o.edge !== null) layer(o.radius * 1.0, o.width * 0.55, o.edge, 0.5 * o.flare, o.spiral * 0.8, 2.2);
      layer(o.radius, o.width * 0.72, o.color2, 0.34 * o.flare, o.spiral, 2.1);
      layer(o.radius * 0.985, o.width * 0.20, 0xffffff, 0.66, o.spiral, 2.5);

      const item = {
        obj: g, t: 0,
        update: (dt) => {
          item.t += dt;
          const p = item.t / o.dur;
          if (p >= 1) return false;
          const e = G.easeOutCubic(p);
          g.scale.set(o.scale * (0.9 + 0.22 * e) * mir, o.scale * (0.95 + 0.1 * e));
          g.rotation = o.angle + 0.14 * o.dir * e;
          g.alpha = Math.pow(1 - p, 1.6);
          return true;
        },
      };
      this.items.push(item);
      this._note('slash');

      // 칼끝을 따라 흩어지는 잔검 파편
      for (let i = 0; i < Math.round(10 * Math.max(1, o.flare)); i++) {
        const t = G.rand(0.95, 0.15);
        const a = o.angle - o.spread / 2 + o.spread * t;
        const rr = o.radius * (1 - 0.18 * t);
        this._particle(x + Math.cos(a) * rr, y + Math.sin(a) * rr, {
          color: G.chance(0.5) ? 0xffffff : o.color2,
          size: G.rand(22, 7),
          vx: Math.cos(a) * G.rand(340, 110) * mir,
          vy: Math.sin(a) * G.rand(340, 110),
          life: G.rand(0.36, 0.14),
          grav: 180,
          tex: 'spark',
          rot: a,
        });
      }
    }

    /* ---------- ParticleFX 스프라이트 시트 이펙트 (2026-12-12) ----------
       particlefx.studio 무료 시트를 격자에서 그대로 잘라 재생한다. 절차적 slash/hitSpark 와
       같은 레이어에 얹히고(하이브리드), 시트가 아직 안 실렸으면 null 을 돌려주므로 호출부는
       기존 그림을 그대로 쓰면 된다.
         fps       : 재생 속도(기본 30 = 원본). 빠르게 읽히도록 40~46 을 준다
         start/end : 재생 구간(프레임). 앞이 비어 있는 시트는 start 로 건너뛰고 끝도 잘라 쓴다
         scale     : 배율 · sx/sy: 가로·세로 따로 · flip: 좌우 반전(왼쪽 보기)
         rot       : 회전(rad) · anchorX/anchorY: 기준점(0.5 = 가운데)
         travel/dir: 재생하는 동안 미끄러지는 거리(px) — 검기가 날아가는 느낌
         fade      : 끝부분에서 서서히 사라지는 시간(초)
       반환값: item(검증용 — obj/t) 또는 null */
    sheet(kind, x, y, opts = {}) {
      const S = G.Assets.fxSheets && G.Assets.fxSheets[kind];
      if (!S || !S.frames || !S.frames.length) return null;
      const o = Object.assign({
        fps: S.fps || 30, start: 0, end: S.frames.length - 1, scale: 1, sx: null, sy: null,
        flip: false, rot: 0, anchorX: 0.5, anchorY: 0.5, alpha: 1,
        travel: 0, dir: 1, fade: 0.12, additive: true, tint: null, behind: false,
      }, opts);
      const frames = S.frames.slice(Math.max(0, o.start), Math.min(S.frames.length - 1, o.end) + 1);
      if (!frames.length) return null;
      const sp = new PIXI.Sprite(frames[0]);
      sp.anchor.set(o.anchorX, o.anchorY);
      sp.x = x; sp.y = y;
      sp.rotation = o.rot;
      sp.scale.set((o.sx == null ? o.scale : o.sx) * (o.flip ? -1 : 1), o.sy == null ? o.scale : o.sy);
      if (o.tint) sp.tint = o.tint;
      if (o.additive) sp.blendMode = 'add';
      sp.alpha = 0;
      this._add(sp, o.behind);
      const step = 1 / Math.max(1, o.fps);
      const dur = frames.length / Math.max(1, o.fps);
      const fadeT = Math.max(0.001, o.fade);
      const item = {
        obj: sp, kind: 'sheet', t: 0,
        update: (dt) => {
          item.t += dt;
          if (item.t >= dur) return false;
          const fi = Math.min(frames.length - 1, Math.floor(item.t / step));
          if (sp.texture !== frames[fi]) sp.texture = frames[fi];
          const inA = Math.min(1, item.t / 0.03);                    // 첫 프레임이 튀지 않게
          const outA = Math.min(1, (dur - item.t) / fadeT);          // 마지막 프레임이 뚝 끊기지 않게
          sp.alpha = o.alpha * inA * outA;
          if (o.travel) sp.x = x + o.dir * o.travel * G.easeOutCubic(Math.min(1, item.t / (dur * 0.8)));
          return true;
        },
      };
      this.items.push(item);
      // fx.log 는 기존 절차적 이펙트 종류만 담는다(기존 QA 창을 흘리지 않게) — 시트는 따로 센다
      this.sheetCount = (this.sheetCount || 0) + 1;
      this.sheetLog.push(kind);
      if (this.sheetLog.length > 80) this.sheetLog.shift();
      return item;
    }

    /* ---------- 임팩트 크로스 (Step 10-5) ----------
       맞은 자리에 X자로 교차하는 예리한 칼날 두 장 + 중심 섬광 + 잔광.
       도형은 한 번만 그리고 scale/alpha 로만 움직여 프레임 비용이 거의 없다.
         size  : 긴 칼날의 반길이(px) — 3타·크리티컬·스킬일수록 크게
         squash: y 를 눌러 2.5D 원근에 맞춘다 · angle: 교차 방향
         glow  : 뒤에 깔리는 잔광(0 이면 생략) */
    impactCross(x, y, opts = {}) {
      const o = Object.assign({
        size: 140, angle: 0.62, color: 0xcfe9ff, core: 0xffffff,
        dur: 0.16, squash: 0.9, glow: 0.24, flare: 1,
      }, opts);
      if (o.glow > 0) {
        const gl = new PIXI.Sprite(T().glow);
        gl.anchor.set(0.5);
        gl.position.set(x, y);
        gl.tint = o.color;
        gl.blendMode = 'add';
        gl.width = o.size * 1.7; gl.height = o.size * 1.7 * o.squash;
        gl.alpha = o.glow;
        this.layer.addChild(gl);
        const gItem = {
          obj: gl, t: 0,
          update: (dt) => {
            gItem.t += dt;
            const p = gItem.t / (o.dur * 2.2);
            if (p >= 1) return false;
            gl.alpha = o.glow * Math.pow(1 - p, 1.5);
            return true;
          },
        };
        this.items.push(gItem);
      }
      const g = new PIXI.Graphics();
      g.blendMode = 'add';
      g.position.set(x, y);
      g.rotation = o.angle;
      g.scale.set(0.72, 0.72 * o.squash);
      this.layer.addChild(g);
      const L = o.size;
      const W = o.size * 0.15;
      const blade = (len, wid, color, alpha) => {
        g.poly([-len, 0, 0, -wid, len, 0, 0, wid]).fill({ color, alpha });
        g.poly([0, -len, wid, 0, 0, len, -wid, 0]).fill({ color, alpha });
      };
      blade(L, W * 1.06, o.color, 0.5 * o.flare);
      blade(L * 0.88, W * 0.42, o.color, 0.48 * o.flare);
      blade(L * 0.62, W * 0.16, o.core, 0.7);
      g.circle(0, 0, W * 0.6).fill({ color: o.core, alpha: 0.85 });
      const item = {
        obj: g, t: 0,
        update: (dt) => {
          item.t += dt;
          const p = item.t / o.dur;
          if (p >= 1) return false;
          const sc = 0.72 + 0.55 * G.easeOutCubic(p);
          g.scale.set(sc, sc * o.squash);
          g.alpha = Math.pow(1 - p, 1.6);
          return true;
        },
      };
      this.items.push(item);
      this._note('cross');
      return item;
    }

    /* ---------- 방향성 검기 파편 (Step 10-5) ----------
       타점에서 칼이 지나간 방향으로 짧게 뻗었다 사라지는 잔광 —
       정지 화면(쇼츠)에서도 "어느 쪽으로 벨었는지"가 한눈에 읽힌다. */
    slashStreaks(x, y, angle, count = 6, power = 1, color = 0xffffff, spread = 1.0) {
      for (let i = 0; i < count; i++) {
        const a = angle + G.rand(spread, -spread) * 0.5;
        const len = G.rand(190, 90) * power;
        const w0 = G.rand(11, 5) * Math.min(1.5, power);
        const s = new PIXI.Sprite(T().streak);
        s.anchor.set(0.5);
        s.x = x; s.y = y;
        s.width = w0; s.height = len;
        s.rotation = a - Math.PI / 2;
        s.tint = G.chance(0.35) ? 0xffffff : color;
        s.blendMode = 'add';
        s.alpha = G.rand(0.72, 0.34);
        this.layer.addChild(s);
        const sp = G.rand(780, 320) * power;
        const vx = Math.cos(a) * sp;
        const vy = Math.sin(a) * sp * 0.8;
        const item = {
          obj: s, t: 0,
          update: (dt) => {
            item.t += dt;
            const p = item.t / 0.18;
            if (p >= 1) return false;
            s.x += vx * dt * (1 - p);
            s.y += vy * dt * (1 - p);
            s.height = len * (1 - 0.55 * p);
            s.width = w0 * (1 - 0.5 * p);
            s.alpha = 0.7 * (1 - p);
            return true;
          },
        };
        this.items.push(item);
      }
      this._note('streaks');
    }

    /* ---------- 타격 버스트 (방사형 섬광) ---------- */
    burst(x, y, opts = {}) {
      const o = Object.assign(
        { color: 0xbfe4ff, core: 0xffffff, rays: 14, length: 140, width: 8, dur: 0.2,
          angle: null, spread: G.TAU, star: true },
        opts
      );
      const g = new PIXI.Graphics();
      g.x = x; g.y = y;
      g.blendMode = 'add';
      this.layer.addChild(g);
      const draw = () => {
        g.clear();
        for (let i = 0; i < o.rays; i++) {
          const base = o.angle === null ? (i / o.rays) * G.TAU : o.angle + G.rand(0.5, -0.5);
          const a = base + G.rand(0.12, -0.12);
          const len = o.length * G.rand(1.0, 0.45);
          const w = o.width * G.rand(1.0, 0.4);
          const dx = Math.cos(a), dy = Math.sin(a) * 0.72;
          g.poly([
            -dy * w * 0.5, dx * w * 0.5,
            dx * len, dy * len,
            dy * w * 0.5, -dx * w * 0.5,
          ]).fill({ color: G.chance(0.45) ? o.core : o.color, alpha: G.rand(0.9, 0.45) });
        }
        g.circle(0, 0, o.length * 0.1).fill({ color: o.core, alpha: 0.6 });
        g.circle(0, 0, o.length * 0.24).fill({ color: o.color, alpha: 0.14 });
      };
      draw();
      const item = {
        obj: g, t: 0,
        update: (dt) => {
          item.t += dt;
          const p = item.t / o.dur;
          if (p >= 1) return false;
          const e = G.easeOutCubic(p);
          g.scale.set(0.55 + 0.85 * e, 0.55 + 0.85 * e);
          g.alpha = Math.pow(1 - p, 1.4);
          return true;
        },
      };
      this.items.push(item);
      this._note('burst');
      if (o.star) this.hitSpark(x, y, o.core, 0.7, 0.24);
      else this.impact(x, y, o.core, 0.32);
    }

    /* 시네마틱 검격: 한 Graphics를 생성하여 수명 동안 재사용 후 파괴. */
    cinematicCross(cx = G.W / 2, cy = G.H / 2, dur = 0.58) {
      const g = new PIXI.Graphics();
      g.blendMode = 'add';
      this.layer.addChild(g);
      const span = Math.hypot(G.W, G.H) * 0.78; // 대각선 전체 길이 약 1.4배
      const draw = (fade) => {
        g.clear();
        for (const sign of [-1, 1]) {
          const ax = cx - span, ay = cy - sign * span * 0.57;
          const bx = cx + span, by = cy + sign * span * 0.57;
          for (const [w, color, alpha] of [[86, 0x7045ff, .13], [48, 0x3d9dff, .29], [22, 0xc4baff, .48], [7, 0xffffff, .98]]) {
            g.moveTo(ax, ay).lineTo(bx, by).stroke({width:w,color,alpha:alpha*fade,cap:'round'});
          }
        }
      };
      draw(1);
      const it={obj:g,t:0,update:(dt)=>{it.t+=dt;const p=it.t/dur;if(p>=1)return false;draw(Math.pow(1-p,1.3));return true;}};
      this.items.push(it);
      this._note('cinematic');
    }

    /* 40ms 실루엣 + 12개 속도선, 매 프레임 Graphics 신규 생성 없음. */
    impactFrame(x, y, target = null) {
      const g=new PIXI.Graphics();g.blendMode='add';this.layer.addChild(g);
      const r=target && (target.bodyPx || target.baseH) ? (target.bodyPx || target.baseH)*0.45 : 75;
      g.ellipse(x,y,r*.63,r).fill({color:0xffffff,alpha:.78});
      for(let i=0;i<12;i++){
        const a=i*Math.PI/6, inner=105+(i%3)*12, outer=inner+G.rand(120,65);
        g.moveTo(x+Math.cos(a)*inner,y+Math.sin(a)*inner).lineTo(x+Math.cos(a)*outer,y+Math.sin(a)*outer)
          .stroke({width:i%3===0?5:2.5,color:0xffffff,alpha:.78});
      }
      const it={obj:g,t:0,update:(dt)=>{it.t+=dt;g.alpha=Math.max(0,1-it.t/.04);return it.t<.04;}};
      this.items.push(it);
      this._note('frame');
    }

    perfectSeal(x=G.W/2,y=G.H-96) {
      const t=new PIXI.Text({text:'PERFECT',style:{fontFamily:G.FONT_NUM,fontSize:57,fontWeight:'900',
        fill:{color:0xffdc72},stroke:{color:0x5c2a0b,width:5},letterSpacing:6,
        dropShadow:{color:0x351c06,alpha:.8,blur:8,distance:3,angle:Math.PI/2}}});
      t.anchor.set(.5);t.position.set(x,y);t.scale.set(1.25);this.layer.addChild(t);
      const it={obj:t,t:0,update:(dt)=>{it.t+=dt;const p=Math.min(1,it.t/.7);
        t.scale.set(1+.25*Math.pow(1-p,3));t.alpha=Math.pow(1-p,1.15);return p<1;}};
      this.items.push(it);
    }

    /* ---------- 데미지 숫자 ---------- */
    damage(x, y, value, opts = {}) {
      const o = Object.assign({ crit: false, color: null, size: 0, rise: 64 }, opts);
      const size = o.size || (o.crit ? 35 : 22);
      const color = o.color || (o.crit ? 0xffd75e : 0xffffff);
      const t = new PIXI.Text({
        text: String(Math.round(value)),
        style: {
          fontFamily: G.FONT_NUM,
          fontSize: size,
          fontWeight: '900',
          fill: o.crit ? {color: 0xffc35b} : color,
          stroke: { color: o.crit ? 0x4a2104 : 0x081a30, width: o.crit ? 2 : 3 },
          letterSpacing: 0.5,
        },
      });
      t.anchor.set(0.5, 1);
      this._dmgIdx = ((this._dmgIdx || 0) + 1) % 4;
      t.x = x + G.rand(96, -96) + (this._dmgIdx - 1.5) * 30;
      t.y = y - this._dmgIdx * 16 + G.rand(14, -14);
      t.scale.set(o.crit ? 1.6 : 1.0);
      this.layer.addChild(t);

      const item = {
        obj: t, t2: 0,
        update: (dt) => {
          item.t2 += dt;
          const p = item.t2 / (o.crit ? 1.1 : 0.95);
          if (p >= 1) return false;
          const e = G.easeOutCubic(Math.min(1, item.t2 / 0.15));
          t.y = y - o.rise * G.easeOutCubic(Math.min(1, item.t2 / 0.55));
          const base = o.crit ? 1.6 : 1.0;
          t.scale.set(o.crit ? base - 0.6 * e : 1.0);
          t.alpha = p < 0.55 ? 1 : 1 - (p - 0.55) / 0.45;
          return true;
        },
      };
      this.items.push(item);
      this._note('dmg');
    }

    /* ---------- 충격파 링 (다중) ---------- */
    ring(x, y, color = 0xffffff, radius = 220, dur = 0.42, width = 6, squash = 1) {
      const s = new PIXI.Sprite(T().ring);
      s.anchor.set(0.5);
      s.x = x; s.y = y;
      s.tint = color;
      s.blendMode = 'add';
      s.width = 40; s.height = 40;
      s.scale.set(1, squash);
      this.layer.addChild(s);
      const item = {
        obj: s, t: 0,
        update: (dt) => {
          item.t += dt;
          const p = item.t / dur;
          if (p >= 1) return false;
          const r = radius * (0.25 + 0.85 * G.easeOutCubic(p));
          s.width = r * 2; s.height = r * 2 * squash;
          s.alpha = (1 - p) * 0.9;
          return true;
        },
      };
      this.items.push(item);
      this._note('ring');
    }

    /* 지면을 따라 퍼지는 충격파 (타원) */
    shockRing(x, y, color = 0x9fd6ff, radius = 240, dur = 0.5) {
      this.ring(x, y, color, radius * 0.86, dur, 5, 0.34);
      this.ring(x, y, 0xffffff, radius * 0.58, dur * 0.8, 2.5, 0.34);
      const s = new PIXI.Sprite(T().halo);
      s.anchor.set(0.5);
      s.x = x; s.y = y;
      s.tint = color;
      s.blendMode = 'add';
      this.layer.addChild(s);
      const item = {
        obj: s, t: 0,
        update: (dt) => {
          item.t += dt;
          const p = item.t / (dur * 0.9);
          if (p >= 1) return false;
          const r = radius * (0.28 + 0.72 * G.easeOutCubic(p));
          s.width = r * 1.5; s.height = r * 0.44;
          s.alpha = (1 - p) * 0.22;
          return true;
        },
      };
      this.items.push(item);
    }

    /* ---------- 룬 원 ---------- */
    rune(x, y, color = 0xa07bff, radius = 90, dur = 0.7) {
      const g = new PIXI.Graphics();
      g.x = x; g.y = y;
      g.blendMode = 'add';
      this.layer.addChild(g);
      const draw = (rot) => {
        g.clear();
        g.circle(0, 0, radius).stroke({ width: 2, color, alpha: 0.75 });
        g.circle(0, 0, radius * 0.72).stroke({ width: 1.2, color, alpha: 0.5 });
        for (let i = 0; i < 8; i++) {
          const a = rot + (i / 8) * G.TAU;
          g.moveTo(Math.cos(a) * radius * 0.72, Math.sin(a) * radius * 0.72);
          g.lineTo(Math.cos(a + 0.16) * radius, Math.sin(a + 0.16) * radius);
        }
        g.stroke({ width: 1.4, color, alpha: 0.6 });
      };
      draw(0);
      const item = {
        obj: g, t: 0,
        update: (dt) => {
          item.t += dt;
          const p = item.t / dur;
          if (p >= 1) return false;
          draw(p * 3.4);
          g.scale.set(0.4 + 0.75 * G.easeOutCubic(p), (0.4 + 0.75 * G.easeOutCubic(p)) * 0.38);
          g.alpha = 1 - p * 0.9;
          return true;
        },
      };
      this.items.push(item);
    }

    /* ---------- 빛 기둥 ---------- */
    pillar(x, y, color = 0xbfe3ff, height = 460, dur = 0.7, width = 130) {
      const s = new PIXI.Sprite(T().streak);
      s.anchor.set(0.5, 1);
      s.x = x; s.y = y;
      s.tint = color;
      s.blendMode = 'add';
      s.width = width; s.height = height;
      this.layer.addChild(s);
      const item = {
        obj: s, t: 0,
        update: (dt) => {
          item.t += dt;
          const p = item.t / dur;
          if (p >= 1) return false;
          s.height = height * (0.5 + 0.75 * G.easeOutCubic(Math.min(1, item.t / 0.16)));
          s.width = width * (1 - 0.35 * p);
          s.alpha = p < 0.25 ? p / 0.25 : 1 - (p - 0.25) / 0.75;
          return true;
        },
      };
      this.items.push(item);
      this._note('pillar');
    }

    /* ---------- 화면 텍스트 (PERFECT 등) ---------- */
    popText(x, y, text, opts = {}) {
      const o = Object.assign({ color: 0xffffff, size: 40, dur: 0.9, stroke: 0x0a1c38, letter: 3 }, opts);
      const t = new PIXI.Text({
        text,
        style: {
          fontFamily: G.FONT,
          fontSize: o.size,
          fontWeight: '900',
          fill: o.color,
          stroke: { color: o.stroke, width: 8 },
          letterSpacing: o.letter,
        },
      });
      t.anchor.set(0.5);
      t.x = x; t.y = y;
      t.scale.set(0.5);
      this.layer.addChild(t);
      const item = {
        obj: t, t2: 0,
        update: (dt) => {
          item.t2 += dt;
          const p = item.t2 / o.dur;
          if (p >= 1) return false;
          t.scale.set(0.5 + 0.5 * G.easeOutBack(Math.min(1, item.t2 / 0.25)));
          t.y = y - 18 * G.easeOutCubic(Math.min(1, item.t2 / 0.6));
          t.alpha = p < 0.6 ? 1 : 1 - (p - 0.6) / 0.4;
          return true;
        },
      };
      this.items.push(item);
    }

    /* ---------- 잔상 (Step 31) — 회피·스킬의 이동 경로에 남는 반투명 몸 ----------
       actors.js 가 Rig.ghost() 로 그 순간의 변형 메쉬를 떠서 넘긴다.
         x,y   : 월드 좌표(고스트 컨테이너를 놓을 자리)
         life  : 사라지는 시간(초) · alpha: 시작 알파 · tint: 실루엣 색
         drift : 남는 동안 미세하게 뒤로 밀리는 양(px) — 잔상이 제자리에 박혀 보이지 않게
       검증용으로 count/목록을 돌려준다(잔상이 실제로 몇 개 생겼는지). */
    afterimage(ghost, x, y, opts = {}) {
      if (!ghost) return null;
      const o = Object.assign({ life: 0.26, alpha: 0.42, drift: 6, squash: 1 }, opts);
      ghost.x = x + ghost.bodyX;
      ghost.y = y + ghost.bodyY;
      ghost.rotation = ghost.bodyRot;
      ghost.scale.set(ghost.bodySX, ghost.bodySY * o.squash);
      ghost.alpha = o.alpha;
      ghost.blendMode = 'add';
      this.layer.addChild(ghost);
      const item = {
        obj: ghost, t: 0, kind: 'ghost',
        update: (dt) => {
          item.t += dt;
          const p = item.t / o.life;
          if (p >= 1) {
            ghost.destroy({ children: true });
            return false;
          }
          ghost.alpha = o.alpha * Math.pow(1 - p, 1.4);
          ghost.x -= o.drift * dt;
          return true;
        },
      };
      this.items.push(item);
      this._note('ghost');
      return item;
    }

    /* ---------- 검기 궤적 (블레이드 트레일) ---------- */
    trail(hero, cfg, idx = 0) {
      const dir = idx === 1 ? -1 : 1;
      const heavy = idx === 2;
      const g = new PIXI.Graphics();
      g.blendMode = 'add';
      g.x = hero.x + 64 * hero.facing;
      g.y = hero.centerY;
      g.scale.x = (hero.facing >= 0 ? 1 : -1);   // 검궤적도 보는 방향을 따른다
      this.layer.addChild(g);
      const r0 = cfg.ang - dir * (heavy ? 0.85 : 0.6);
      const r1 = cfg.ang + dir * (heavy ? 0.95 : 0.65);
      const dur = heavy ? 0.3 : 0.22;
      const span = 0.95;

      const draw = (head, alpha) => {
        g.clear();
        const inner = heavy ? 96 : 82;
        const outer = heavy ? 258 : 206;
        const steps = 22;
        for (let s = 0; s < 4; s++) {
          const w = span * (1 - s * 0.19);
          const a1 = head - dir * w;
          const col = s === 0 ? (heavy ? 0x3f7dff : 0x4f9dff)
            : s === 1 ? 0x8fd0ff : s === 2 ? 0xd8f0ff : 0xffffff;
          const al = (s === 0 ? 0.13 : s === 1 ? 0.24 : s === 2 ? 0.34 : 0.55) * alpha;
          const ri = inner + s * 12;
          const ro = outer - s * 9;
          const pts = [];
          for (let i = 0; i <= steps; i++) {
            const a = a1 + (head - a1) * (i / steps);
            const k = i / steps;
            const rr = ro * (0.86 + 0.14 * k);
            pts.push([Math.cos(a) * rr, Math.sin(a) * rr * 0.86]);
          }
          for (let i = steps; i >= 0; i--) {
            const a = a1 + (head - a1) * (i / steps);
            const k = i / steps;
            const rr = ri + (ro - ri) * 0.25 * k;
            pts.push([Math.cos(a) * rr, Math.sin(a) * rr * 0.86]);
          }
          g.poly(pts).fill({ color: col, alpha: al });
        }
        const hx = Math.cos(head) * outer;
        const hy = Math.sin(head) * outer * 0.86;
        g.circle(hx, hy, heavy ? 24 : 16).fill({ color: 0xffffff, alpha: 0.62 * alpha });
        g.circle(hx, hy, heavy ? 40 : 26).fill({ color: 0x9fd6ff, alpha: 0.16 * alpha });
      };
      draw(r0, 1);

      const item = {
        obj: g, t: 0,
        update: (dt) => {
          item.t += dt;
          const p = item.t / dur;
          if (p >= 1) return false;
          const head = G.lerp(r0, r1, G.easeOutCubic(Math.min(1, p * 1.6)));
          draw(head, Math.pow(1 - p, 1.3));
          g.alpha = Math.pow(1 - p, 1.1);
          g.scale.set((0.94 + 0.12 * p) * (hero.facing >= 0 ? 1 : -1), 0.94 + 0.12 * p);
          return true;
        },
      };
      this.items.push(item);
    }

    /* ---------- 발걸음 먼지 ---------- */
    dust(x, y, dir = 1, power = 1) {
      const n = Math.round(4 + 3 * power);
      for (let i = 0; i < n; i++) {
        this._particle(x + G.rand(14, -14), y - G.rand(8, 0), {
          color: G.chance(0.5) ? 0xb9c8dc : 0x8fa4c0,
          size: G.rand(16, 6) * (0.7 + power * 0.4),
          vx: -dir * G.rand(150, 30) * power + G.rand(30, -30),
          vy: -G.rand(70, 10) * power,
          life: G.rand(0.45, 0.22),
          grav: 120,
          drag: 0.88,
          additive: false,
          fade: 1.6,
        });
      }
      // 발이 땅을 밟는 순간의 작은 빛
      if (G.chance(0.6)) {
        this._particle(x + G.rand(10, -10), y - 2, {
          color: 0x9fd6ff, size: G.rand(10, 4), vx: G.rand(20, -20), vy: -G.rand(40, 10),
          life: 0.24, additive: true,
        });
      }
    }

    /* ---------- 파편 (바닥 충격) ---------- */
    debris(x, y, count = 8, color = 0x9fb8d8, power = 1) {
      for (let i = 0; i < count; i++) {
        const a = -Math.PI / 2 + G.rand(1.15, -1.15);
        const sp = G.rand(420, 160) * power;
        this._particle(x + G.rand(30, -30), y - G.rand(6, 0), {
          color,
          size: G.rand(16, 7),
          vx: Math.cos(a) * sp,
          vy: Math.sin(a) * sp,
          life: G.rand(0.7, 0.35),
          grav: 1250,
          drag: 0.96,
          tex: 'shard',
          rot: G.rand(G.TAU),
          spin: G.rand(9, -9),
          fade: 0.8,
        });
      }
    }

    /* ---------- 지면 충격 (먼지·파편·링) ---------- */
    groundBurst(x, y) {
      this.shockRing(x, y - 4, 0x9fd6ff, 200, 0.45);
      for (let i = 0; i < 18; i++) {
        const a = G.rand(0.35, -0.35) + (G.chance(0.5) ? 0 : Math.PI);
        const sp = G.rand(380, 120);
        this._particle(x + G.rand(40, -40), y - 2, {
          color: G.chance(0.5) ? 0x9fb8d8 : 0x6d86a8,
          size: G.rand(20, 7),
          vx: Math.cos(a) * sp,
          vy: -Math.abs(Math.sin(a)) * sp * 0.75,
          life: G.rand(0.55, 0.25),
          grav: 900,
          drag: 0.9,
          additive: false,
          fade: 1.4,
        });
      }
      this.debris(x, y, 7, 0xc8d8ea, 1.1);
    }

    /* ---------- 속도선 (가속/대시) ---------- */
    speedLines(x, y, dir = 1, count = 5, power = 1) {
      for (let i = 0; i < count; i++) {
        const len = G.rand(150, 60) * power;
        const yy = y + G.rand(160, -150);
        const s = new PIXI.Sprite(T().streak);
        s.anchor.set(0.5);
        s.x = x + G.rand(40, -30);
        s.y = yy;
        s.width = 7;
        s.height = len;
        s.rotation = Math.PI / 2 * dir + G.rand(0.06, -0.06);
        s.tint = G.chance(0.4) ? 0xffffff : 0x9fd6ff;
        s.blendMode = 'add';
        s.alpha = G.rand(0.5, 0.16);
        this.layer.addChild(s);
        const vx = -dir * G.rand(1400, 800);
        const item = {
          obj: s, t: 0,
          update: (dt) => {
            item.t += dt;
            const p = item.t / 0.26;
            if (p >= 1) return false;
            s.x += vx * dt;
            s.width = 7 * (1 - p);
            s.alpha = G.rand(0.5, 0.2) * (1 - p);
            return true;
          },
        };
        this.items.push(item);
      }
    }

    /* ---------- 회피 잔상 (한장 그림·SD 시트용) ----------
       Step 31: 관절 리그 캐릭터는 ghostMesh() 가 관절 그대로의 고스트를 남긴다.
       이 쪽은 리그가 없어 스프라이트로 그리는 캐릭터의 그림자 잔상이다. */
    spriteAfterimage(unit, dur = 0.5, color = 0x7cc4ff) {
      const spawn = () => {
        const spr = (unit.sdSprite && unit.sdSprite.visible) ? unit.sdSprite : unit.sprite;
        if (!spr) return;
        const s = new PIXI.Sprite(spr.texture);
        s.anchor.set(spr.anchor.x, spr.anchor.y);
        s.scale.set(spr.scale.x, spr.scale.y);
        s.x = unit.x + (spr.x || 0);
        s.y = unit.y + (spr.y || 0);
        s.tint = color;
        s.blendMode = 'add';
        s.alpha = 0.34;
        this.layer.addChild(s);
        const ghost = {
          obj: s, t: 0,
          update: (dt) => {
            ghost.t += dt;
            const p = ghost.t / 0.3;
            if (p >= 1) return false;
            s.alpha = 0.34 * (1 - p);
            s.y += 4 * dt;
            return true;
          },
        };
        this.items.push(ghost);
      };
      const item = {
        obj: null, t: 0, tick: 0,
        update: (dt) => {
          item.t += dt;
          if (item.t > dur) return false;
          item.tick -= dt;
          if (item.tick <= 0) {
            item.tick = 0.055;
            spawn();
          }
          return true;
        },
      };
      spawn();
      this.items.push(item);
    }

    /* ================================================================
       궁극기 전기 연출 (build740 · 2026-12-16)
       석중님 지시 "이펙트(화려한 전기 스펙트럼): 다층 번개 아크, 전기 스펙트럼 파동,
       고휘도 글로우·스파크". 절차적으로 그리므로 새 이미지 파일이 필요 없다.
       모두 기존 items 배열에 들어가 fx.count·fx.clear 규칙을 그대로 따른다.
       ================================================================ */

    /* 꺾은선 한 가닥을 만든다 — 중간점 변위(midpoint displacement)로 자연스러운 번개 모양 */
    _boltPoints(x1, y1, x2, y2, jag, segs) {
      let pts = [[x1, y1], [x2, y2]];
      let amp = Math.hypot(x2 - x1, y2 - y1) * jag;
      for (let s = 0; s < segs; s++) {
        const next = [pts[0]];
        for (let i = 0; i < pts.length - 1; i++) {
          const a = pts[i], b = pts[i + 1];
          const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
          /* 진행 방향의 수직으로 흔든다 */
          const dx = b[0] - a[0], dy = b[1] - a[1];
          const len = Math.hypot(dx, dy) || 1;
          const nx = -dy / len, ny = dx / len;
          const off = G.rand(amp, -amp);
          next.push([mx + nx * off, my + ny * off], b);
        }
        pts = next;
        amp *= 0.56;
      }
      return pts;
    }

    /* ---------- 다층 번개 아크 ----------
       opts.color 코어 색 · opts.glow 바깥 번짐 · opts.width 굵기 · opts.jag 흔들림(0~0.4)
       opts.dur 지속 · opts.branches 갈라지는 가지 수 · opts.regen 다시 그리는 간격(초) */
    bolt(x1, y1, x2, y2, opts = {}) {
      const o = Object.assign({
        color: 0x8ff0ff, glow: 0x2f6bff, core: 0xffffff, width: 5, jag: 0.18,
        dur: 0.18, segs: 5, branches: 2, regen: 0.045, alpha: 1, taper: 1,
      }, opts);
      const g = new PIXI.Graphics();
      g.blendMode = 'add';
      this.layer.addChild(g);
      const stroke = (pts, w, color, alpha) => {
        if (alpha <= 0.004) return;
        g.moveTo(pts[0][0], pts[0][1]);
        for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]);
        g.stroke({ width: w, color, alpha, cap: 'round', join: 'round' });
      };
      let regenT = 0;
      const draw = (k) => {
        g.clear();
        const main = this._boltPoints(x1, y1, x2, y2, o.jag, o.segs);
        /* 바깥 번짐 → 중간 → 흰 코어 (다층) */
        stroke(main, o.width * 4.0 * k, o.glow, 0.07 * o.alpha);
        stroke(main, o.width * 1.9 * k, o.glow, 0.16 * o.alpha);
        stroke(main, o.width * 1.05 * k, o.color, 0.50 * o.alpha);
        stroke(main, o.width * 0.34 * k, o.core, 0.62 * o.alpha);
        /* 가지 — 본 줄기에서 갈라져 나가는 잔 아크 */
        for (let b = 0; b < o.branches; b++) {
          const at = main[Math.floor(G.rand(main.length - 2, 1))];
          const ang = G.rand(G.TAU);
          const L = G.rand(96, 34) * (o.width / 5);
          const br = this._boltPoints(at[0], at[1], at[0] + Math.cos(ang) * L, at[1] + Math.sin(ang) * L, o.jag * 1.3, 3);
          stroke(br, o.width * 1.1 * k, o.glow, 0.14 * o.alpha);
          stroke(br, o.width * 0.5 * k, o.color, 0.42 * o.alpha);
        }
      };
      draw(1);
      this._note('bolt');
      const item = {
        obj: g, t: 0,
        update: (dt) => {
          item.t += dt;
          const p = item.t / o.dur;
          if (p >= 1) return false;
          regenT -= dt;
          const k = 1 - 0.55 * p;
          if (regenT <= 0) { regenT = o.regen; draw(k); }
          g.alpha = Math.pow(1 - p, 1.3);
          return true;
        },
      };
      this.items.push(item);
      return item;
    }

    /* ---------- 하늘에서 내리꽂히는 번개 ----------
       x,y 지점으로 위에서 여러 가닥이 떨어진다. opts.count 가닥 · opts.spread 좌우 폭 */
    lightning(x, y, opts = {}) {
      const o = Object.assign({ count: 5, spread: 120, height: 820, color: 0x9ff0ff,
        glow: 0x3f7bff, width: 6, dur: 0.30, delay: 0 }, opts);
      const fire = () => {
        for (let i = 0; i < o.count; i++) {
          const sx = x + G.rand(o.spread, -o.spread);
          const sy = y - o.height - G.rand(160, 0);
          this.bolt(sx, sy, x + G.rand(o.spread * 0.45, -o.spread * 0.45), y, {
            color: o.color, glow: o.glow, width: o.width * G.rand(1.15, 0.6),
            jag: 0.19, dur: o.dur * G.rand(1.25, 0.7), branches: 2, regen: 0.035,
          });
        }
        /* 지면에 닿는 순간의 고휘도 점광 + 튀는 불티 */
        this.glow(x, y - 12, 0xffffff, 260, 0.22);
        this.sparkBurst(x, y - 12, o.color, 26, 900, -Math.PI / 2, { spread: 1.5, tex: 'spark' });
      };
      if (o.delay > 0) this._later(o.delay, fire);
      else fire();
      this._note('lightning');
    }

    /* 지연 실행용 최소 타이머 (battle 의 after 를 쓰지 않는 이펙트 내부 전용) */
    _later(delay, fn) {
      const item = {
        obj: null, t: 0,
        update: (dt) => {
          item.t += dt;
          if (item.t < delay) return true;
          try { fn(); } catch (e) { /* 한 번 실패해도 게임은 계속 */ }
          return false;
        },
      };
      this.items.push(item);
    }

    /* ---------- 전기 스펙트럼 파동 -------------
       톱니처럼 흔들리는 타원 링이 퍼져 나가며 색이 시안 → 보라 → 금빛으로 흐른다.
       build746 — opts.fill 이면 링 사이를 “면”으로도 채워, 선만 보이던 결을 면적으로 바꿈.
       opts.rings 개수 · opts.maxRadius 퍼지는 거리 · opts.dur 지속 */
    spectrum(x, y, opts = {}) {
      const o = Object.assign({
        rings: 3, maxRadius: 460, dur: 0.62, width: 7, squash: 0.42,
        colors: [0x7ff4ff, 0xa98bff, 0xffd27a], stagger: 0.085,
        fill: true, fillAlpha: 0.12,
      }, opts);
      for (let r = 0; r < o.rings; r++) {
        const color = o.colors[r % o.colors.length];
        const g = new PIXI.Graphics();
        g.blendMode = 'add';
        g.x = x; g.y = y;
        this.layer.addChild(g);
        const start = r * o.stagger;
        let jitterT = 0;
        const drawRing = (rad, alpha) => {
          g.clear();
          if (rad < 4) return;
          const N = 46;
          /* 면 채움 — 링 안쪽을 옅게 채워 “파동의 살”을 만든다 (build746) */
          if (o.fill) {
            for (let k = 0; k < 2; k++) {
              const rr = rad * (k === 0 ? 0.94 : 0.62);
              const pts = [];
              for (let i = 0; i <= N; i++) {
                const ang = (i / N) * G.TAU;
                const wob = 1 + Math.sin(ang * 5 + rad * 0.04 + k) * 0.05;
                pts.push(Math.cos(ang) * rr * wob, Math.sin(ang) * rr * wob * o.squash);
              }
              g.poly(pts).fill({ color: k === 0 ? color : 0xffffff, alpha: o.fillAlpha * (k === 0 ? 1 : 0.55) });
            }
          }
          for (let layer = 0; layer < 3; layer++) {
            const w = o.width * (layer === 0 ? 3.0 : layer === 1 ? 1.5 : 0.55);
            const a = alpha * (layer === 0 ? 0.12 : layer === 1 ? 0.46 : 0.92);
            const pts = [];
            for (let i = 0; i <= N; i++) {
              const ang = (i / N) * G.TAU;
              const wob = 1 + Math.sin(ang * 7 + rad * 0.05) * 0.035 + G.rand(0.03, -0.03);
              pts.push([Math.cos(ang) * rad * wob, Math.sin(ang) * rad * wob * o.squash]);
            }
            g.moveTo(pts[0][0], pts[0][1]);
            for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]);
            g.closePath();
            g.stroke({ width: w, color: layer === 2 ? 0xffffff : color, alpha: a });
          }
        };
        this._note('spectrum');
        const item = {
          obj: g, t: 0,
          update: (dt) => {
            item.t += dt;
            const p = G.clamp((item.t - start) / o.dur, 0, 1);
            if (item.t < start) { g.alpha = 0; return true; }
            const e = G.easeOutCubic(p);
            const rad = 26 + (o.maxRadius - 26) * e;
            g.alpha = Math.pow(1 - p, 1.15);
            jitterT -= dt;
            if (jitterT <= 0) { jitterT = 0.05; drawRing(rad, 1); }
            return p < 1;
          },
        };
        this.items.push(item);
      }
    }

    /* ---------- 고휘도 글로우 (임팩트 점광) ---------- */
    glow(x, y, color = 0xffffff, size = 220, dur = 0.26, opts = {}) {
      const o = Object.assign({ grow: 1.7, alpha: 0.85, squash: 1 }, opts);
      const s = new PIXI.Sprite(T().soft || T().glow);
      s.anchor.set(0.5);
      s.x = x; s.y = y;
      s.tint = color;
      s.blendMode = 'add';
      s.width = size; s.height = size * o.squash;
      s.alpha = o.alpha;
      this.layer.addChild(s);
      this._note('glow');
      const item = {
        obj: s, t: 0,
        update: (dt) => {
          item.t += dt;
          const p = item.t / dur;
          if (p >= 1) return false;
          const k = 1 + (o.grow - 1) * G.easeOutCubic(p);
          s.width = size * k; s.height = size * o.squash * k;
          s.alpha = o.alpha * Math.pow(1 - p, 1.7);
          return true;
        },
      };
      this.items.push(item);
      return item;
    }

    /* ================= 면·원 이펙트 (build746) =================
       2026-12-16 11시 지시: "이펙트를 선으로 표현하지 말고 원이나 면으로 표현해야지,
       선으로 자꾸 표현하면 이펙트가 풍성하지 못해."
       아래 네 가지는 전부 '면적'을 키우는 요소다. 선은 이 위에 얹는 보조로만 쓴다. */

    /* ---------- 원판(면) — 가장 기본이 되는 둥근 빛의 판 -------------
       방사형 텍스처를 그대로 키우므로 가장자리에 선이 없다.
       opts: size 최종 지름 · dur · grow 시작 배율 · alpha · squash(지면은 0.3~0.5)
             color 바깥 면 · core 안쪽 고휘도 면 · delay */
    disc(x, y, opts = {}) {
      const o = Object.assign({ color: 0xffffff, core: null, size: 420, dur: 0.5,
        grow: 2.2, alpha: 0.5, squash: 1, delay: 0, rot: 0, behind: true, blend: 'normal' }, opts);
      const fire = () => {
        const c = new PIXI.Container();
        c.x = x; c.y = y;
        c.rotation = o.rot;
        c.blendMode = o.blend;
        const make = (color, k, a) => {
          const s = new PIXI.Sprite(T().soft || T().glow);
          s.anchor.set(0.5);
          s.tint = color;
          s.blendMode = o.blend;
          s.width = o.size * k; s.height = o.size * k * o.squash;
          s.alpha = a;
          c.addChild(s);
          return s;
        };
        const outer = make(o.color, 1.0, o.alpha);
        const inner = o.core != null ? make(o.core, 0.52, o.alpha * 0.9) : null;
        this._add(c, o.behind);
        const item = {
          obj: c, t: 0,
          update: (dt) => {
            item.t += dt;
            const p = item.t / o.dur;
            if (p >= 1) return false;
            const k = (o.grow - 1) * G.easeOutCubic(p);
            outer.width = o.size * (1 + k); outer.height = o.size * o.squash * (1 + k);
            outer.alpha = o.alpha * Math.pow(1 - p, 1.35);
            if (inner) {
              inner.width = o.size * 0.52 * (1 + k * 0.75);
              inner.height = o.size * o.squash * 0.52 * (1 + k * 0.75);
              inner.alpha = o.alpha * 0.9 * Math.pow(1 - p, 2.1);
            }
            return true;
          },
        };
        this.items.push(item);
        this._note('disc');
      };
      if (o.delay > 0) this._later(o.delay, fire); else fire();
    }

    /* ---------- 두께 있는 파동 띠 (면적을 가진 충격파) -------------
       얇은 선 대신 폭이 있는 원환이 퍼진다. 겹쳐 쌓으면 "물결이 면으로 밀려오는" 결이 난다.
       opts: radius 최종 반지름 · dur · width 폭 배율(1=기본) · squash · alpha · delay · color */
    band(x, y, opts = {}) {
      const o = Object.assign({ color: 0xffffff, radius: 420, dur: 0.62, width: 1,
        squash: 1, alpha: 0.55, delay: 0, rot: 0, start: 0.18, behind: true, blend: 'add' }, opts);
      const fire = () => {
        const s = new PIXI.Sprite(T().band);
        s.anchor.set(0.5);
        s.x = x; s.y = y;
        s.rotation = o.rot;
        s.tint = o.color;
        s.blendMode = o.blend;
        s.width = o.radius * 2 * o.start; s.height = o.radius * 2 * o.start * o.squash;
        this._add(s, o.behind);
        const item = {
          obj: s, t: 0,
          update: (dt) => {
            item.t += dt;
            const p = item.t / o.dur;
            if (p >= 1) return false;
            const r = o.radius * (o.start + (1 - o.start) * G.easeOutCubic(p));
            s.width = r * 2 * o.width; s.height = r * 2 * o.width * o.squash;
            s.alpha = o.alpha * Math.pow(1 - p, 1.25) * (p < 0.12 ? p / 0.12 : 1);
            return true;
          },
        };
        this.items.push(item);
        this._note('band');
      };
      if (o.delay > 0) this._later(o.delay, fire); else fire();
    }

    /* ---------- 돔(반구) — 지면에서 부풀어 오르는 면 -------------
       폭발의 '부피'를 보여 준다. 바닥에 붙은 반투명 반구 + 바닥 띠.
       opts: w 폭 · h 높이 · dur · color · core · alpha · delay */
    dome(x, y, opts = {}) {
      const o = Object.assign({ w: 520, h: 300, dur: 0.72, color: 0x8ff0ff, core: 0xffffff,
        alpha: 0.34, delay: 0, band: true, behind: true, blend: 'normal' }, opts);
      const fire = () => {
        const s = new PIXI.Sprite(T().glow);
        s.anchor.set(0.5, 1);
        s.x = x; s.y = y;
        s.tint = o.color;
        s.blendMode = o.blend;
        s.width = o.w * 0.35; s.height = o.h * 0.35;
        this._add(s, o.behind);
        const core = new PIXI.Sprite(T().soft || T().glow);
        core.anchor.set(0.5, 1);
        core.x = x; core.y = y;
        core.tint = o.core;
        core.blendMode = o.blend;
        core.width = o.w * 0.22; core.height = o.h * 0.30;
        this._add(core, o.behind);
        if (o.band) this.band(x, y, { color: o.color, radius: o.w * 0.62, dur: o.dur * 0.9, squash: 0.30, alpha: o.alpha * 0.9 });
        const item = {
          obj: s, extra: core, t: 0,
          update: (dt) => {
            item.t += dt;
            const p = item.t / o.dur;
            if (p >= 1) { core.destroy(); return false; }
            const k = G.easeOutCubic(Math.min(1, p / 0.45));
            s.width = o.w * (0.35 + 0.65 * k); s.height = o.h * (0.35 + 0.65 * k);
            s.alpha = o.alpha * Math.pow(1 - p, 1.3);
            core.width = o.w * 0.22 * (0.35 + 0.65 * k); core.height = o.h * 0.30 * (0.35 + 0.65 * k);
            core.alpha = o.alpha * 1.5 * Math.pow(1 - p, 2.2);
            return true;
          },
        };
        this.items.push(item);
        this._note('dome');
      };
      if (o.delay > 0) this._later(o.delay, fire); else fire();
    }

    /* ---------- 전기 구체(오브) — 모으는 힘의 덩어리 -------------
       충전 구간에서 검·손 주위에 맺히는 공 모양. 면(글로우) 위에 얇은 회전 띠 2겹만 얹는다.
       opts: size · dur · color · core · spin · grow · alpha · delay */
    orb(x, y, opts = {}) {
      const o = Object.assign({ size: 150, dur: 0.5, color: 0x7ff4ff, core: 0xffffff,
        spin: 3.2, grow: 1.5, alpha: 0.6, delay: 0 }, opts);
      const fire = () => {
        const c = new PIXI.Container();
        c.x = x; c.y = y;
        c.blendMode = 'add';
        const halo = new PIXI.Sprite(T().glow);
        halo.anchor.set(0.5); halo.tint = o.color; halo.blendMode = 'add';
        halo.width = o.size * 2.0; halo.height = o.size * 2.0; halo.alpha = o.alpha * 0.55;
        const core = new PIXI.Sprite(T().soft || T().glow);
        core.anchor.set(0.5); core.tint = o.core; core.blendMode = 'add';
        core.width = o.size * 0.95; core.height = o.size * 0.95; core.alpha = o.alpha;
        const rim = new PIXI.Sprite(T().band);
        rim.anchor.set(0.5); rim.tint = o.color; rim.blendMode = 'add';
        rim.width = o.size * 1.5; rim.height = o.size * 1.5; rim.alpha = o.alpha * 0.7;
        const rim2 = new PIXI.Sprite(T().band);
        rim2.anchor.set(0.5); rim2.tint = o.core; rim2.blendMode = 'add';
        rim2.width = o.size * 1.05; rim2.height = o.size * 1.05; rim2.alpha = o.alpha * 0.45;
        c.addChild(halo, rim, rim2, core);
        this.layer.addChild(c);
        const item = {
          obj: c, t: 0,
          update: (dt) => {
            item.t += dt;
            const p = item.t / o.dur;
            if (p >= 1) return false;
            const pulse = 1 + Math.sin(item.t * 26) * 0.06;
            const k = (1 + (o.grow - 1) * G.easeOutCubic(p)) * pulse;
            c.scale.set(k);
            c.rotation += dt * o.spin;
            halo.alpha = o.alpha * 0.55 * Math.pow(1 - p, 1.2);
            core.alpha = o.alpha * Math.pow(1 - p, 1.1);
            return true;
          },
        };
        this.items.push(item);
        this._note('orb');
      };
      if (o.delay > 0) this._later(o.delay, fire); else fire();
    }

    /* ---------- 면 꽃(블룸) — 여러 원판이 방사형으로 퍼진다 -------------
       폭발의 "풍성함"을 만드는 마지막 한 겹. count 개의 둥근 면이 바깥으로 흩어진다.
       opts: count · dist · size · dur · colors · delay · squash */
    bloom(x, y, opts = {}) {
      const o = Object.assign({ count: 8, dist: 260, size: 200, dur: 0.62,
        colors: [0xffffff, 0x8ff0ff, 0xc3a4ff, 0xffe0a0], delay: 0, squash: 1, alpha: 0.42,
        blend: 'normal' }, opts);
      const fire = () => {
        for (let i = 0; i < o.count; i++) {
          const ang = (i / o.count) * G.TAU + G.rand(0.24, -0.24);
          const d = o.dist * G.rand(1.1, 0.62);
          this.disc(x + Math.cos(ang) * d * 0.35, y + Math.sin(ang) * d * 0.35 * o.squash, {
            color: o.colors[i % o.colors.length], core: 0xffffff,
            size: o.size * G.rand(1.15, 0.72), dur: o.dur * G.rand(1.2, 0.8),
            grow: 2.6, alpha: o.alpha, squash: o.squash, blend: o.blend,
            delay: i * 0.012, rot: ang, behind: false,
          });
        }
        this._note('bloom');
      };
      if (o.delay > 0) this._later(o.delay, fire); else fire();
    }

    update(dt) {
      for (let i = this.items.length - 1; i >= 0; i--) {
        const it = this.items[i];
        if (!it.update(dt)) {
          if (it.obj) it.obj.destroy();
          this.items.splice(i, 1);
        }
      }
    }

    clear() {
      this.items.forEach((it) => { if (it.obj) it.obj.destroy(); });
      this.items.length = 0;
      this.log.length = 0;
      this.sheetLog.length = 0;
    }
  }

  G.Fx = Fx;
})();
