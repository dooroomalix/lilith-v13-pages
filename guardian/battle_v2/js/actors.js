/* actors.js : 카엘(거리 동기 스프라이트 애니메이션 + 접지 그림자 + 림라이트) / 리아 / 정찰병 / 보스 */
(function () {
  const GROUND_Y = 588;
  const PERSP = 0.0009;            // y(깊이)에 따른 원근 배율

  function approach(cur, target, step) {
    if (cur < target) return Math.min(target, cur + step);
    if (cur > target) return Math.max(target, cur - step);
    return target;
  }

  class Unit {
    constructor(game) {
      this.game = game;
      this.obj = new PIXI.Container();
      this.alive = true;
      this.hitFlash = 0;
      this.dead = false;
      this.contactPulse = 0;
    }

    /* 바닥 접지 그림자: 캐릭터가 땅에 붙어 있는 느낌의 핵심
       Step 10-2: 지면에 고정된 타원 테두리(footRing)를 함께 깔아
       발밑 기준점과 같은 레인 여부를 눈으로 바로 구분할 수 있게 했다. */
    addShadow(width, alpha = 0.5, ring = 0x9fe8ff) {
      const sh = new PIXI.Sprite(G.Assets.tex.shadow);
      sh.anchor.set(0.5);
      sh.width = width;
      sh.height = width * 0.34;
      sh.y = 0;
      sh.alpha = alpha;
      sh.tint = 0xffffff;
      // 소프트 타원 그라디언트를 어둡게 깔아 접지감을 준다
      // (multiply는 일부 WebGL 환경에서 그려지지 않아 normal로 고정)
      sh.blendMode = 'normal';
      sh.tint = 0x000000;
      this.obj.addChild(sh);
      this.shadow = sh;
      this.shadowBase = { w: width, a: alpha };
      // 지면 고정 타원 — 점프해도 바닥 자리에 남아 레인을 보여 준다
      const fr = new PIXI.Graphics();
      fr.ellipse(0, 0, width * 0.5, width * 0.5 * 0.30).stroke({ width: 2.2, color: 0xffffff, alpha: 0.55 });
      fr.ellipse(0, 0, width * 0.28, width * 0.28 * 0.30).fill({ color: 0xffffff, alpha: 0.10 });
      fr.tint = ring;
      this.obj.addChildAt(fr, this.obj.getChildIndex(sh) + 1);
      this.footRing = fr;
      return sh;
    }

    /* 발밑 환경광: 바닥이 캐릭터의 빛을 받는 느낌 (배경과 이어 붙인다) */
    addHalo(color = 0x6fb8ff, width = 320, alpha = 0.16) {
      const h = new PIXI.Sprite(G.Assets.tex.halo);
      h.anchor.set(0.5);
      h.width = width;
      h.height = width * 0.42;
      h.y = -2;
      h.tint = color;
      h.blendMode = 'add';
      h.alpha = alpha;
      this.obj.addChild(h);
      this.halo = h;
      this.haloBase = { w: width, a: alpha };
      return h;
    }

    updateGroundFx(dt, liftPx, squash = 1, dim = 0) {
      this.contactPulse = Math.max(0, this.contactPulse - dt * 3.4);
      const pulse = 1 + this.contactPulse * 0.16;
      if (this.shadow) {
        const k = G.clamp(1 - liftPx * 0.014, 0.42, 1.25) * squash * pulse;
        this.shadow.width = this.shadowBase.w * k;
        this.shadow.height = this.shadowBase.w * 0.30 * k;
        this.shadow.alpha = G.clamp(Math.min(0.82, this.shadowBase.a * 1.42) * (1 - liftPx * 0.024) * (1 + this.contactPulse * 0.3), 0, 0.85) * (1 - dim);
      }
      if (this.footRing) {
        const kk = G.clamp(1 - liftPx * 0.011, 0.55, 1.15) * squash;
        this.footRing.scale.set(kk, kk);
        this.footRing.alpha = G.clamp(0.58 - liftPx * 0.010, 0.20, 0.62) * (1 - dim);
      }
      if (this.halo) {
        this.halo.width = this.haloBase.w * (1 + 0.04 * Math.sin(this.game.time * 2.2));
        this.halo.alpha = this.haloBase.a * (1 - liftPx * 0.02) * (0.85 + 0.15 * Math.sin(this.game.time * 3.1)) * (1 - dim);
      }
    }

    flash() { this.hitFlash = 0.20; }

    /* 보른의 '강철의 일격' — 방어력 감소(받는 피해 +25%) 표시 */
    applyDefDown(sec) {
      this.defDown = Math.max(this.defDown || 0, sec);
      if (!this.defSpr) {
        const t = new PIXI.Text({
          text: '방어▼',
          style: { fontFamily: G.FONT, fontSize: 12, fontWeight: '900', fill: 0xffb27a, stroke: { color: 0x2a1404, width: 3 } },
        });
        t.anchor.set(0.5, 1);
        t.y = -(this.baseH || 120) - 40;
        this.obj.addChild(t);
        this.defSpr = t;
      }
      this.defSpr.visible = true;
    }

    tickDefDown(dt) {
      if (this.defDown > 0) {
        this.defDown = Math.max(0, this.defDown - dt);
        if (this.defDown <= 0 && this.defSpr) this.defSpr.visible = false;
      }
    }
  }

  /* ============================ 영웅 ============================ */
  /* 히트스톱·셰이크·넉백은 G.FEEL(util.js)에서 한곳에 관리한다 (Step 4-1) */
  /* Step 32 — 모캡 프레임 데이터(FRAMEDATA_DESIGN.md §3.2 형식).
     total/startup/active/recovery 는 60fps 프레임, hit = 그 프레임에 판정 1회.
     boxes 는 캐릭터 발밑 원점·+x 앞 (2.5D 라 적 판정은 x구간 + lane 깊이로 본다).
       · 1타 찌르기 : 앞으로 길고(lane 40 으로 좁힘) 빠르게 뻗는다 — CMU 02_08 리타깃
       · 2타 올려베기 / 3타 내려찍기 : CMU 02_07 리타깃
     dur = total/60, hit = hit/60 로 기존 코드와 호환된다. */
  const F = (n) => n / 60;
  const COMBO = [
    { anim: 'atk1', label: '찌르기',
      total: 16, startup: 7, active: [7, 9], recovery: [10, 15], hitstop: 3, hitstun: 12, cancelFrom: 10,
      box: { id: 1, x: 56, y: -300, w: 236, h: 168, lane: 40 },   // 앞끝 292px = 3D 렌더 검끝(292.1px)
      wind: F(3), dur: F(16), hit: F(8), reach: 292, dmg: 1.00, radius: 132, spread: 0.34, ang: 0.0, lunge: 40, advance: 18 },
    { anim: 'atk2', label: '올려베기',
      total: 18, startup: 9, active: [9, 11], recovery: [12, 17], hitstop: 4, hitstun: 14, cancelFrom: 11,
      box: { id: 1, x: 40, y: -340, w: 262, h: 320, lane: 46 },
      wind: F(3), dur: F(18), hit: F(10), reach: 262, dmg: 1.12, radius: 138, spread: 1.24, ang: 0.26, lunge: 42, advance: 20 },
    { anim: 'atk3', label: '내려찍기',
      total: 26, startup: 13, active: [13, 15], recovery: [16, 25], hitstop: 6, hitstun: 24, cancelFrom: null,
      box: { id: 1, x: 30, y: -360, w: 290, h: 350, lane: 48 },
      wind: F(5), dur: F(26), hit: F(14), reach: 280, dmg: 1.85, radius: 172, spread: 1.52, ang: -0.08, lunge: 62, advance: 30 },
  ];

  class Hero extends Unit {
    constructor(game, opts) {
      super(game);
      Object.assign(this, {
        name: opts.name,
        role: opts.role,
        x: opts.x,
        homeX: opts.x,
        y: GROUND_Y, z: 0, vz: 0, jumpAttack: false, landT: 0, sdBodyPx: 232,
        bodyPx: opts.bodyPx || 330,
        hpMax: opts.hpMax || 780,
        hp: opts.hpMax || 780,
        mpMax: 100,
        mp: 100,
        level: 1,
        state: 'idle',
        stateT: 0,
        bobT: G.rand(6),
        facing: 1,
        lean: 0,
        comboStep: 0,
        comboIdle: 0,
        invuln: 0,
        dodgeCD: 0,
        dodgeDir: 1,        // 첫 회피가 공격 캔슬로 나가도 NaN이 되지 않도록 초기값을 둥다
        dodgeFrom: opts.x,
        dodgeY: GROUND_Y,
        dodgeYDir: 0,
        dodgeDist: 172,
        hurtT: 0,
        alive: true,
        animName: '',
        lockAnim: false,
        vx: 0,
        vy: 0,
        cycle: 0,
        frameIdx: -1,
        prevX: opts.x,
        prevY: GROUND_Y,
        bobPx: 0,
        stride: 0,
        idleT: 0,
      });
      this.addHalo(opts.haloColor || 0x6fb8ff, 360, 0.18);
      this.addShadow(opts.shadowW || 196, 0.58, 0xbff0ff);

      /* Step 7: 파츠 리그 — 로비에서 고른 캐릭터·스킨이 그대로 전투 메인으로 출전한다.
         리그가 있으면 통이미지(SD/시트)는 숨기고 관절로만 움직인다. */
      this.char = opts.char || (G.CHARS && G.CHARS.kael) || null;
      this.skin = opts.skin || 'basic';
      this.mainArm = this.char ? this.char.mainArm : 'far';
      this.rig = null;
      this.stepPhase = 0;
      if (this.char && G.Rigs && G.CHARS) {
        const def = G.Rigs.get(G.CHARS.rigKey(this.char.key, this.skin));
        if (def) {
          this.rig = new G.Rig(def, { artFacing: this.char.artFacing, mainArm: this.char.mainArm });
          // 기존 1:1 SD(232px)와 같은 체감 크기로 — 적(186)·정예(250)와 비율을 맞춘다
          this.rig.setBodyPx(Math.round((opts.bodyPx || this.char.bodyPx || 330) * 0.8));
          this.obj.addChild(this.rig.root);
        }
      }

      const meta = G.Assets.animMeta || { bodyH: 410 };
      this.bodyH = meta.bodyH;
      const idle = G.Assets.anim.idle;
      this.sprite = new PIXI.AnimatedSprite(idle.frames);
      this.sprite.anchor.set(idle.ax, idle.ay);
      this.sprite.animationSpeed = idle.fps / 60;
      this.sprite.play();
      this.animName = 'idle';
      this.anim = idle;

      // 림라이트: 같은 프레임을 살짝 어긋나게 뒤에 깔아 가장자리만 빛나게
      this.rim = new PIXI.AnimatedSprite(idle.frames);
      this.rim.anchor.set(idle.ax, idle.ay);
      this.rim.tint = opts.rimColor || 0x8fd6ff;
      this.rim.blendMode = 'add';
      this.rim.alpha = 0.42;
      this.rim.animationSpeed = 0;
      this.rim.gotoAndStop(0);

      this.obj.addChild(this.rim);
      this.obj.addChild(this.sprite);

      this._applyScale();
      this.sdSprite = new PIXI.Sprite(PIXI.Texture.WHITE);
      this.sdSprite.visible = false;
      this.obj.addChild(this.sdSprite);

      this.obj.x = this.x;
      this.obj.y = this.y;
      this.obj.zIndex = this.y;

      this.weaponGlow = new PIXI.Sprite(G.Assets.tex.glow);
      this.weaponGlow.anchor.set(0.5);
      this.weaponGlow.blendMode = 'add';
      this.weaponGlow.tint = opts.glowColor || 0x66aaff;
      this.weaponGlow.width = 130;
      this.weaponGlow.height = 130;
      this.weaponGlow.alpha = 0.0;
      this.weaponGlow.x = 40;
      this.weaponGlow.y = -this.bodyPx * 0.45;
      this.obj.addChild(this.weaponGlow);
    }

    get centerY() { return this.y - this.bodyPx * 0.52; }
    get bodyTop() { return this.y - this.bodyPx; }
    get persp() { return G.clamp(1 + (this.y - GROUND_Y) * 0.0011, 0.92, 1.08); }

    _applyScale() {
      const a = this.anim;
      const s = (this.bodyPx / (a && a.pxBodyH ? a.pxBodyH : this.bodyH)) * this.persp;
      this.sprite.scale.set(s * this.facing, s);
      this.rim.scale.set(s * this.facing * 1.015, s * 1.015);
      this.rim.x = this.sprite.x - 6 * this.facing;
      this.rim.y = this.sprite.y - 7;
    }

    _syncRim() {
      if (this.rim.currentFrame !== this.sprite.currentFrame) this.rim.gotoAndStop(this.sprite.currentFrame);
      this.rim.x = this.sprite.x - 6 * this.facing;
      this.rim.y = this.sprite.y - 7;
      this.rim.rotation = this.sprite.rotation;
    }

    _useAnim(name) {
      const a = G.Assets.anim[name] || G.Assets.ensureAnim(name);
      if (!a) return null;
      if (this.animName !== name) {
        this.sprite.textures = a.frames;
        this.rim.textures = a.frames;
        this.sprite.anchor.set(a.ax, a.ay);
        this.rim.anchor.set(a.ax, a.ay);
        this.sprite.animationSpeed = a.fps / 60;
        this.animName = name;
        this.anim = a;
        this.frameIdx = -1;
      }
      return a;
    }

    /* 루프 애니메이션 (대기/달리기) */
    _loopAnim(name, speed = 1) {
      const a = this._useAnim(name);
      if (!a) return;
      this.sprite.loop = true;
      this.sprite.animationSpeed = (a.fps / 60) * speed;
      if (!this.sprite.playing) this.sprite.play();
    }

    /* 진행도에 맞춰 프레임 고정 (공격/회피/피격) */
    _frameAnim(name, p) {
      const a = this._useAnim(name);
      if (!a) return;
      this.sprite.loop = false;
      this.sprite.stop();
      const n = a.frames.length;
      const idx = G.clamp(Math.floor(p * n), 0, n - 1);
      if (this.sprite.currentFrame !== idx) this.sprite.gotoAndStop(idx);
    }

    /* 이동 거리로 사이클을 돌려 발이 미끄러지지 않게 한다 */
    _advanceCycle(a, dist, dt) {
      const n = a.frames.length;
      if (!this.cycleDist) this.cycleDist = 170;
      const rawFps = n * (dist / Math.max(dt, 1e-4)) / this.cycleDist;
      const fps = G.clamp(rawFps, 3.4, 24);
      this.cycle += (fps * dt) / n;
      const idx = ((Math.floor(this.cycle) % n) + n) % n;
      this.sprite.loop = false;
      this.sprite.stop();
      if (this.sprite.currentFrame !== idx) this.sprite.gotoAndStop(idx);
      if (idx !== this.frameIdx) {
        const contacts = a.contacts || [];
        if (contacts.indexOf(idx) >= 0) this._footstep(idx);
        this.frameIdx = idx;
      }
      this.bobPx = (a.bob && a.bob[idx] ? a.bob[idx] : 0) * this.bodyPx;
    }

    _footstep(idx) {
      const dir = Math.sign(this.facing) || 1;
      this.contactPulse = 1;
      const power = G.clamp(Math.abs(this.vx) / 260, 0.35, 1.25);
      this.game.fx.dust(this.x - 6 * dir, this.y, dir, power);
      if (G.chance(0.8)) G.Sfx.step(power);
      if (power > 0.75 && G.chance(0.5)) this.game.fx.speedLines(this.x - dir * 40, this.y - 20, dir, 2, 0.7);
    }

    move(vx, vy, dt) {
      if (this.state === 'dodge' || this.state === 'dead') return;
      const k = (this.state === 'attack' || this.state === 'cast' ? 0.4 : 1) * (this.z > 0 ? 0.8 : 1);
      // 가속/감속: 입력이 갑자기 바뀔 때 미끄러지는 느낌을 줄인다
      const accel = 2600 * dt, brake = 3200 * dt;
      this.vx = approach(this.vx, vx, vx === 0 ? brake : accel);
      this.vy = approach(this.vy, vy, vy === 0 ? brake : accel * 0.8);
      const turn = (vx !== 0 && Math.sign(vx) !== Math.sign(this.vx || vx) && Math.abs(this.vx) > 160);
      if (turn) {
        this.game.fx.dust(this.x, this.y, Math.sign(this.vx), 0.9);
      }
      this.moveSpeed = Math.abs(this.vx);
      this.x = G.clamp(this.x + this.vx * k * dt, 120, 1040);
      this.y = G.clamp(this.y + this.vy * k * dt, 492, 664);
      if (vx !== 0 && Math.abs(vx) > 24 && this.state !== 'cast' && this.state !== 'ult') this.facing = Math.sign(vx) >= 0 ? 1 : -1;
      const speed = Math.hypot(this.vx, this.vy * 0.6);
      if (speed > 16) {
        if (this.state !== 'attack' && this.state !== 'cast') this.state = 'move';
        const targetLean = G.clamp(this.vx / 300, -1, 1) * 0.085 + G.clamp(this.vy / 300, -1, 1) * 0.02;
        this.lean = G.lerp(this.lean, targetLean, 1 - Math.pow(0.0015, dt));
      } else {
        this.lean = G.lerp(this.lean, 0, 1 - Math.pow(0.0005, dt));
        if (this.state === 'move') this.state = 'idle';
      }
      this.obj.x = this.x;
      this.obj.y = this.y;
      this.obj.zIndex = this.y;
    }

    /* 3연타 콤보 */
    attack(step) {
      if (this.state === 'attack' || this.state === 'dead' || this.state === 'dodge') return false;
      const idx = step === undefined ? this.comboStep % 3 : step % 3;
      this.atkIdx = idx;
      this.comboStep = (idx + 1) % 3;
      this.state = 'attack';
      this.stateT = 0;
      this.hitDone = false;
      // 캐릭터별 3연타 수치·검기 색 (Step 7)
      const base = COMBO[idx];
      const own = this.char && this.char.combo ? this.char.combo[idx] : null;
      this.atkCfg = own ? Object.assign({}, base, own) : base;
      const col = this.char ? this.char.colors : null;
      if (col) { this.atkCfg.c1 = col.slash; this.atkCfg.c2 = col.slash2; this.atkCfg.edge = col.edge; }
      this.weaponGlow.alpha = 0.9;
      this.weaponGlow.tint = col ? col.slash2 : (idx === 2 ? 0x8fd0ff : 0x66aaff);
      this.facing = this.facing || 1;
      /* Step 33 — 카엘 1타는 시작 프레임부터 3D 렌더 스프라이트로 (리그/스프라이트 1프레임 겹침 없음)
         Step 35 — G.Kael3D.ENABLED 가 꺼져 있으면 이 교체를 하지 않고 기존 2D 리그로 친다. */
      if (idx === 0 && this.rig && G.Kael3D && G.Kael3D.ENABLED !== false && G.Kael3D.ready &&
          this.char && this.char.key === 'kael' && this.z <= 12) {
        G.Kael3D.show(this, 0);
        this.rig.root.visible = false;
        this._k3on = true;
      }
      if (this.z > 0) this.jumpAttack = true;
      /* Step 31 — 공중에서 낸 타인지 시작 시점에 잠근다.
         내려오는 동안 z 가 작아져도 지상 1타 포즈로 돌아가지 않게(모션이 튀지 않게). */
      this.atkAir = this.z > 12;
      const av = this.char && this.char.voice ? this.char.voice.atk : 'kael_atk';
      if (av && G.Sfx.playVoice) G.Sfx.playVoice(av, { min: 3400, chance: 0.5 });
      G.Sfx.slash(1 + idx * 0.09);
      return true;
    }

    cast() {
      if (this.state === 'dead' || this.state === 'dodge') return false;
      const sv = this.char && this.char.voice ? this.char.voice.skill : 'kael_skill';
      if (sv && G.Sfx.playVoice) G.Sfx.playVoice(sv, { min: 2500, chance: 0.75 });
      this.state = 'cast';
      this.stateT = 0;
      this.castDone = false;
      this.weaponGlow.alpha = 1;
      return true;
    }

    dodge() {
      if (this.state === 'dead' || this.dodgeCD > 0) return false;
      this.state = 'dodge';
      this.stateT = 0;
      this.dodgeCD = 1.85;
      this.invuln = 0.40;
      this.dodgeDir = this.facing;
      this.dodgeY = this.y;
      this.dodgeYDir = Math.sign(this.vy || 0);
      this.dodgeFrom = this.x;
      this.dodgeDist = 172;
      this._ghostIdx = 0;
      this.dashing = true;          // Step 31 — 이 회피는 실제 좌표를 따라간다
      G.Sfx.slash(0.72);
      this.game.fx.dust(this.x, this.y, -Math.sign(this.facing), 1.1);
      return true;
    }

    /* Step 31 — 지금 이 순간의 관절 포즈를 잔상으로 남긴다(회피·스킬).
       	리그가 없으면(SD 시트 캐릭터) 아무것도 하지 않는다. */
    ghost(tint, alpha, life) {
      const fx = this.game && this.game.fx;
      if (!fx) return null;
      const col = tint == null ? 0x9fd6ff : tint;
      if (this.rig && fx.afterimage) {
        const g = this.rig.ghost(col);
        if (g) return fx.afterimage(g, this.x, this.y, { alpha: alpha == null ? 0.42 : alpha, life: life || 0.26 });
      }
      // 리그가 없는(SD 시트) 캐릭터 — 그림 자체를 복사하는 잔상
      if (fx.spriteAfterimage) fx.spriteAfterimage(this, 0.14, col);
      return null;
    }

    jump() {
      if (this.state === 'dead' || this.z > 0 || this.vz > 0) return false;
      this.z = 0.1; this.vz = 980; this.jumpAttack = false;
      this.game.fx.dust(this.x, this.y, this.facing, 1.1);
      return true;
    }

    hurt(amount) {
      if (this.invuln > 0 || this.state === 'dead') return false;
      this.hp = Math.max(0, this.hp - amount);
      this.hurtT = 0.30;
      this.invuln = 0.5;
      this.animName = '';
      this.game.fx.damage(this.x + G.rand(20, -20), this.bodyTop + this.bodyPx * 0.35, amount, {
        color: 0xff6b7a,
        size: 34,
      });
      // 피격 셰이크·히트스톱은 game.damageHero()가 G.FEEL 기준으로 한 번만 건다
      this.game.fx.sparkBurst(this.x, this.centerY, 0xff5566, 10, 320);
      this.game.fx.hitSpark(this.x, this.centerY, 0xff9aa8, 0.8, 0.2);
      this.sprite.tint = 0xffb3b3;
      if (this.hp <= 0) {
        this.state = 'dead';
        this.stateT = 0;
      }
      return true;
    }

    update(dt, time) {
      this.bobT += dt;
      this.idleT += dt;
      if (this.invuln > 0) this.invuln -= dt;
      if (this.dodgeCD > 0) this.dodgeCD -= dt;
      if (this.hitFlash > 0) this.hitFlash -= dt;
      if (this.hurtT > 0) {
        this.hurtT -= dt;
        if (this.hurtT <= 0 && this.state !== 'dead') this.sprite.tint = 0xffffff;
      }

      const oldZ = this.z;
      if (this.z > 0 || this.vz > 0) {
        this.z = Math.max(0, this.z + this.vz * dt - 1300 * dt * dt);
        this.vz -= 2600 * dt;
        if (this.z === 0) {
          this.vz = 0;
          this.landT = 0.16;
          this.contactPulse = 1;
          this.game.fx.dust(this.x, this.y, this.facing, 1.8);
          if (this.jumpAttack) {
            this.game.fx.shockRing(this.x, this.y - 4, 0x8fd6ff, 180, 0.4);
            this.game.fx.sparkBurst(this.x, this.y - 25, 0xc8e9ff, 22, 400);
            this.jumpAttack = false;
          }
        }
      }
      this.stateT += dt;
      const prevX = this.obj.x, prevY = this.obj.y;
      let rot = this.lean;
      let dx = 0, dy = 0;
      let bob = 0;
      this.bobPx = G.lerp(this.bobPx, 0, 1 - Math.pow(0.02, dt));

      if (this.hurtT > 0 && this.state !== 'attack' && this.state !== 'dodge' && this.state !== 'dead') {
        this._frameAnim('hurt', 1 - this.hurtT / 0.30);
        this.sprite.tint = this.hurtT > 0.1 ? 0xffb3b3 : 0xffffff;
      } else if (this.state === 'attack') {
        const a = this.atkCfg;
        const hitAt = a.hit;
        const p = G.clamp(this.stateT / a.dur, 0, 1);
        this._frameAnim(a.anim, p);
        const lunge = this.stateT < a.wind
          ? G.easeInQuad(this.stateT / a.wind) * -12
          : this.stateT < hitAt + 0.08
            ? G.lerp(-12, a.lunge, G.easeOutCubic((this.stateT - a.wind) / 0.13))
            : G.lerp(a.lunge, 0, G.easeInOutQuad(G.clamp((this.stateT - hitAt - 0.08) / (a.dur - hitAt - 0.08), 0, 1)));
        dx = lunge * this.facing;
        rot = G.lerp(rot, -0.05 * this.facing + Math.sin(p * Math.PI) * 0.04 * this.facing, 0.35);
        if (!this.hitDone && this.stateT >= hitAt) {
          this.hitDone = true;
          this.game.heroStrike(this, a, this.atkIdx || 0);
        }
        if (p >= 1) {
          this.state = 'idle';
          this.weaponGlow.alpha = 0;
        }
      } else if (this.state === 'cast') {
        const p = G.clamp(this.stateT / 0.62, 0, 1);
        this._frameAnim('atk2', 0.55 + p * 0.45);
        rot = Math.sin(p * Math.PI) * -0.04;
        bob += Math.sin(p * Math.PI) * 4;
        /* Step 31 — 시전 순간의 반동을 잔상 두 장으로 남긴다 */
        if (!this._castGhost && p >= 0.58) { this._castGhost = 1; this.ghost(0xbfe4ff, 0.34, 0.22); }
        if (this._castGhost === 1 && p >= 0.70) { this._castGhost = 2; this.ghost(0x9fd6ff, 0.22, 0.20); }
        if (p < 0.2) this._castGhost = 0;
        if (p >= 1) {
          this.state = 'idle';
          this.weaponGlow.alpha = 0;
        }
      } else if (this.state === 'ult') {
        // 궁극기 자세 — 0.9초 뒤 복귀 (리그는 그동안 ult 포즈)
        if (this.stateT > 0.9) this.state = 'idle';
        bob += Math.sin(G.clamp(this.stateT / 0.9, 0, 1) * Math.PI) * 5;
        /* Step 31 — 궁극기는 잔상을 세 장(더 밝게, 더 오래) */
        const up = G.clamp(this.stateT / 0.9, 0, 1);
        if (!this._ultGhost) this._ultGhost = 0;
        if (this._ultGhost < 3 && up >= 0.55 + this._ultGhost * 0.11) {
          this._ultGhost++;
          this.ghost(0xd8c8ff, 0.46 - this._ultGhost * 0.07, 0.30);
        }
        if (up < 0.2) this._ultGhost = 0;
      } else if (this.state === 'dodge') {
        const p = G.clamp(this.stateT / 0.30, 0, 1);
        const e = G.easeOutCubic(p);
        /* Step 31 — 대시가 실제 좌표를 따라간다.
           예전에는 그림만 옮기고 끝날 때 한 번에 순간이동해 "미끄러지는" 느낌이 없었고
           잔상도 한 자리에 뭉쳤다. 이제 프레임마다 몸이 이동해 경로에 잔상이 남는다. */
        if (this.dashing) {
          const from = this.dodgeFrom == null ? this.x : this.dodgeFrom;
          this.x = G.clamp(from - this.dodgeDir * this.dodgeDist * e, 120, 1040);
          dx = 0;
        } else {
          // 검증·연출용으로 상태만 dodge 로 둔 경우에는 예전처럼 그림만 밀린다
          dx = -this.dodgeDir * this.dodgeDist * e;
        }
        this.y = G.clamp(this.dodgeY + this.dodgeYDir * 95 * e, 492, 664);
        this._frameAnim('dodge', p);
        rot = -0.16 * this.facing * Math.sin(p * Math.PI);
        this.obj.alpha = 0.62 + 0.38 * Math.abs(Math.cos(p * Math.PI));
        /* Step 31 — 대시 경로를 따라 잔상 4장(뒤로 갈수록 옅게) */
        const GHOST_AT = [0.10, 0.26, 0.42, 0.58];
        let gi = this._ghostIdx || 0;
        if (p < 0.06) gi = 0;
        while (gi < GHOST_AT.length && p >= GHOST_AT[gi]) {
          this.ghost(0x9fd6ff, 0.46 - gi * 0.07, 0.24 + gi * 0.02);
          gi++;
        }
        this._ghostIdx = gi;
        if (p >= 1) {
          this.state = 'idle';
          this.obj.alpha = 1;
          if (this.dashing) this.x = G.clamp(this.dodgeFrom - this.dodgeDir * this.dodgeDist, 120, 1040);
          this.y = G.clamp(this.dodgeY + this.dodgeYDir * 95, 492, 664);
          dx = 0;
          this.dashing = false;
        }
      } else if (this.state === 'dead') {
        const p = G.clamp(this.stateT / 0.9, 0, 1);
        this._frameAnim('hurt', 1);
        rot = G.lerp(0, -1.25, G.easeOutCubic(p));
        this.obj.alpha = 1 - 0.7 * p;
        dy = 6 * p;
      } else {
        if (this.weaponGlow.alpha > 0) this.weaponGlow.alpha = Math.max(0, this.weaponGlow.alpha - dt * 4);
        this.obj.alpha = G.lerp(this.obj.alpha || 1, 1, 0.2);
        if (this.state === 'move') {
          const speed = Math.hypot(this.vx, this.vy * 0.6);
          const a = this._useAnim(speed < 150 ? 'walk' : 'run');
          if (a) {
            this.cycleDist = speed < 150 ? 116 : 172;
            this._advanceCycle(a, speed * dt, dt);
            rot = this.lean * 1.15 + (a.contacts && a.contacts.indexOf(this.frameIdx) >= 0 ? 0.01 : 0);
          }
          this.rim.alpha = 0.5;
        } else {
          this.vx = 0; this.vy = 0;
          this._loopAnim('idle');
          this.bobPx = 0;
          bob = Math.sin(this.bobT * 1.5) * 1.6;
          rot = this.lean + Math.sin(this.bobT * 0.9) * 0.006;
          this.rim.alpha = G.lerp(this.rim.alpha, 0.34, 0.1);
        }
      }

      // 스프라이트 배치
      if (this.state !== 'dead') {
        this.sprite.y = bob + this.bobPx;
        this.sprite.rotation = rot;
        this.rim.rotation = rot;
        this.sprite.x = dx;
        this.weaponGlow.y = -this.bodyPx * 0.45 + bob * 0.4 + this.bobPx;
        this.weaponGlow.x = 40 * this.facing;
      } else {
        if (!this.rig) this.obj.rotation = rot;
        this.obj.y = this.y + dy;
      }
      // Counter-rotating squash/stretch and velocity lean preserve foot placement.
      const moving = this.state === 'move';
      const anticipation = this.state === 'attack' && this.stateT < this.atkCfg.wind;
      const strike = this.state === 'attack' && this.stateT >= this.atkCfg.wind && this.stateT < this.atkCfg.hit + .055;
      const stretch = anticipation ? -.075 : strike ? .10 : moving ? Math.sin(this.bobT * 12) * .025 : 0;
      this._applyScale();
      this.sprite.scale.x *= 1 - stretch;
      this.sprite.scale.y *= 1 + stretch;
      this.rim.scale.x *= 1 - stretch;
      this.rim.scale.y *= 1 + stretch;
      if (moving) {
        const lean = G.clamp((this.vx || 0) / 1600, -.12, .12);
        this.sprite.rotation += lean;
        this.rim.rotation += lean;
        this.sprite.y += Math.sin(this.bobT * 15) * 2.8;
      }
      this._syncRim();
      if (this.landT > 0) this.landT = Math.max(0, this.landT - dt);
      const sdName = this.z > 0 ? 'kael_sd_jump' : this.state === 'attack' ? 'kael_sd_atk' : 'kael_sd_idle';
      if (G.Assets.sd && G.Assets.sd[sdName]) {
        const sd = G.Assets.sd[sdName];
        if (this.sdSprite.texture !== sd.texture) this.sdSprite.texture = sd.texture;
        this.sdSprite.anchor.set(sd.ax, sd.ay);
        const k = (this.sdBodyPx / (sd.bodyH || sd.h)) * this.persp;
        // 착지 스쿼시: 가로로 퍼지고 세로로 눌린다
        const sq = this.landT > 0 ? this.landT / 0.16 : 0;
        const sy = k * (1 - 0.16 * sq);
        const sx = k * (1 + 0.12 * sq);
        this.sdSprite.scale.set(this.facing * sx, sy);
        // 공중: 살짝 뜬 자세, 지상: 호흡 바운스
        const air = this.z > 0 ? Math.sin(this.bobT * 7) * 0.02 * this.facing : 0;
        this.sdSprite.y = -this.z + (this.z > 0 ? 0 : Math.sin(this.bobT * 2.4) * 1.8);
        this.sdSprite.rotation = this.sprite.rotation + air;
        this.sdSprite.visible = true; this.sprite.visible = false; this.rim.visible = false;
        // 공중 잔상
        this._airTrail = (this._airTrail || 0) + dt;
      } else { this.sdSprite.visible = false; this.sprite.visible = true; this.rim.visible = true; }
      this.obj.x = this.x;
      this.obj.zIndex = this.y;
      this.obj.y = this.y;
      if (!this.sdSprite.visible) { this.sprite.y -= this.z; this.rim.y -= this.z; }
      // 그림자는 바닥에 남고, 뜬 높이만큼 작고 옅어진다 (호버링처럼 보이지 않게)

      // 이동 거리(초당) → 먼지/그림자
      const moved = Math.hypot(this.x - prevX, this.y - prevY);
      const lift = Math.max(0, -this.bobPx);
      this.updateGroundFx(dt, Math.min(46, Math.max(lift, this.z * 0.12)), 1, this.state === 'dodge' ? 0.4 : 0);
      if (moved > 3.2 && this.state === 'move') {
        this.stride += moved;
        if (this.stride > 130) {
          this.stride = 0;
          if (G.chance(0.35)) this.game.fx.dust(this.x - 10 * this.facing, this.y, this.facing, 0.5);
        }
      }
      this.game.scene.setFocus(this.x);

      this.mp = Math.min(this.mpMax, this.mp + dt * 7.5);
      if (this.rig) this._driveRig(dt);
    }

    /* 파츠 리그 구동 — 상태·진행도·방향을 관절 포즈로 옮긴다 (Step 7) */
    _driveRig(dt) {
      const r = this.rig;
      if (!r || !r.body || r.body.destroyed) return;
      /* Step 33 — 카엘 1타만 3D 렌더 스프라이트로 대체(다른 타격·캐릭터 불변)
         Step 35 — ENABLED=false 면 useK3 는 항상 거짓 → 1·2·3타 모두 2D 리그로 일관되게 나간다. */
      const k3 = (typeof G !== 'undefined') ? G.Kael3D : null;
      const useK3 = !!(k3 && k3.ENABLED !== false && k3.ready && this.char && this.char.key === 'kael' &&
        this.state === 'attack' && !this.atkAir && (this.atkIdx || 0) === 0);
      if (useK3) {
        const p3 = G.clamp(this.stateT / this.atkCfg.dur, 0, 1);
        if (k3.show(this, p3)) {
          r.root.visible = false;
          this._k3on = true;
        }
      } else if (this._k3on) {
        /* Step 34 — 1타 종료 시 한 프레임에 툭 바꾸지 않고 스프라이트를 0.08초에 걸쳐 지운다.
           리그(2D 관절)는 바로 켜 두므로 스프라이트가 사라지는 동안 자세가 자연스럽게 이어진다. */
        if (k3) k3.fadeOut(this, 0.045);
        r.root.visible = true;
        this._k3on = false;
      }
      this.sprite.visible = false;
      this.rim.visible = false;
      this.sdSprite.visible = false;
      let st = 'idle', p = 0;
      const cfg = { mainArm: this.mainArm };
      if (this.hurtT > 0 && this.state !== 'attack' && this.state !== 'dodge' && this.state !== 'dead') {
        st = 'hurt'; p = 1 - this.hurtT / 0.30;
      } else if (this.state === 'attack') {
        st = this.atkAir ? 'airAtk' : 'atk' + ((this.atkIdx || 0) + 1);
        p = G.clamp(this.stateT / this.atkCfg.dur, 0, 1);
        cfg.air = !!this.atkAir; cfg.combo = this.atkIdx || 0;
      } else if (this.state === 'cast') {
        st = 'cast'; p = G.clamp(this.stateT / 0.62, 0, 1);
      } else if (this.state === 'dodge') {
        st = 'dodge'; p = G.clamp(this.stateT / 0.30, 0, 1);
      } else if (this.state === 'ult') {
        st = 'ult'; p = G.clamp(this.stateT / 0.9, 0, 1);
      } else if (this.state === 'dead') {
        st = 'dead'; p = G.clamp(this.stateT / 0.9, 0, 1);
      } else if (this.z > 0 || this.vz > 0) {
        st = 'jump'; p = G.clamp(this.z / 190, 0, 1);
      } else if (this.landT > 0) {
        st = 'land'; p = 1 - this.landT / 0.16;
      } else if (this.state === 'move') {
        st = 'move';
        const sp = Math.hypot(this.vx, this.vy * 0.6);
        this.stepPhase = (this.stepPhase + (sp * dt) / 26) % (Math.PI * 2);
        cfg.stepPhase = this.stepPhase; cfg.speed = sp;
      }
      r.setFacing(this.facing);
      r.setState(st, p, cfg);
      r.root.y = -this.z;
      r.update(dt);
      if (this.hurtT > 0.1) r.hitFlash(0xffc0c8);
    }
  }

  /* ============================ 리아 (소환 연출) ============================ */
  class LiaSummon {
    constructor(game) {
      this.game = game;
      this.mpMax = 100;
      this.mp = 100;
      this.atk = 96;
      this.active = false;
      this.obj = null;
      this.t = 0;
      this.dur = 1.5;
    }

    get centerY() { return (this.y || GROUND_Y) - 150; }

    update(dt) {
      if (!this.active) {
        this.mp = Math.min(this.mpMax, this.mp + dt * 9);
        return;
      }
      this.t += dt;
      const o = this.obj;
      if (!o) return;
      const p = G.clamp(this.t / this.dur, 0, 1);
      const enter = G.clamp(this.t / 0.26, 0, 1);
      const exit = G.clamp((this.t - (this.dur - 0.34)) / 0.34, 0, 1);
      o.alpha = enter * (1 - exit);
      o.y = this.y - (1 - G.easeOutCubic(enter)) * 90 - G.easeInCubic(exit) * 70;
      const spr = this.sprite;
      if (spr) {
        const a = G.Assets.anim.lia;
        if (a) {
          const n = a.frames.length;
          const idx = G.clamp(Math.floor((this.t / 0.34) % n), 0, n - 1);
          if (spr.currentFrame !== idx && spr.gotoAndStop) spr.gotoAndStop(idx);
        }
        spr.rotation = Math.sin(this.t * 9) * 0.03;
      }
      if (this.glow) this.glow.alpha = 0.35 + Math.sin(this.t * 14) * 0.12;
      if (this.rune) {
        this.rune.rotation += dt * 2.4;
        this.rune.alpha = (0.9 - p * 0.5) * enter * (1 - exit);
      }
      if (this.shadow) {
        this.shadow.alpha = 0.34 * enter * (1 - exit);
        this.shadow.width = 160 * enter;
      }
      if (this.t >= this.dur) {
        o.destroy({ children: true });
        this.obj = null;
        this.sprite = null;
        this.active = false;
        return;
      }
      if (exit > 0 && G.chance(0.6)) {
        this.game.fx._particle(this.x + G.rand(60, -60), this.y - G.rand(230, 40), {
          color: 0xd9c8ff, size: G.rand(16, 6), vx: G.rand(50, -50), vy: G.rand(-30, -140),
          life: 0.5, additive: true,
        });
      }
    }
  }

  /* ============================ 잡몹 ============================ */
  class Enemy extends Unit {
    constructor(game, opts = {}) {
      super(game);
      /* Step 7: 적도 3/4 관절 리그 — 척후병(scout) / 정예 기사(elite) */
      const VC = (G.CHARS && G.CHARS.enemies) || {};
      this.variant = opts.variant && VC[opts.variant] ? opts.variant : 'scout';
      this.cfg = VC[this.variant] || { key: 'scout', rig: 'scout', bodyPx: 186, hpMul: 1, atkMul: 1, speedMul: 1, stopMul: 1, halo: 0xa06bff, tele: 0xb45bff, windup: 0.52, rest: 0.7 };
      this.hpMax = Math.max(1, Math.round((opts.hp || 190) * this.cfg.hpMul));
      this.hp = this.hpMax;
      this.lv = opts.lv || this.cfg.lv || 2;
      this.atk = Math.max(1, Math.round((opts.atk || 16) * this.cfg.atkMul));
      this.speed = (opts.speed || G.rand(190, 148)) * this.cfg.speedMul;
      this.x = opts.x || G.rand(1360, 1180);
      this.y = opts.y || GROUND_Y + G.rand(30, -26);
      this.scale = opts.scale || G.rand(0.6, 0.46);
      this.state = 'spawn';
      this.stateT = 0;
      this.bobT = G.rand(6);
      this.alive = true;
      this.dying = false;
      this.attackCD = G.rand(1.4, 0.4);
      this.stopDist = G.rand(225, 150) * this.cfg.stopMul;
      this.dead = false;
      this.kb = 0;
      this.kbV = 0;
      this.kbDir = 1;
      this.flashT = 0;
      this.walkT = G.rand(3);
      this.stunT = 0;      // 보른 — 기절
      this.defDown = 0;    // 보른 — 방어력 감소
      this.defSpr = null;
      this.stunSpr = null;
      this.windupDur = this.cfg.windup || 0.52;
      this.stepPhase = 0;
      this.facing = opts.facing || -1;   // 왼쪽 스폰은 1, 오른쪽 스폰은 -1 (링 안쪽을 본다)
      this.atkDir = this.facing;
      this.atkY = this.y;

      this.addHalo(this.cfg.halo, 240 + (this.cfg.bodyPx - 186) * 1.2, 0.16);
      this.addShadow(132 + (this.cfg.bodyPx - 186) * 0.7, 0.5, 0xff9aa6);
      this.sprite = new PIXI.Sprite(G.Assets.sd?.scout_sd?.texture || G.Assets.tex.scout);
      this.sprite.anchor.set(G.Assets.sd?.scout_sd?.ax ?? 0.5, G.Assets.sd?.scout_sd?.ay ?? 1);
      if (G.Assets.sd?.scout_sd) this.scale = 186 / (G.Assets.sd.scout_sd.bodyH || G.Assets.sd.scout_sd.h);
      this.sprite.scale.set(-this.scale, this.scale);
      this.obj.addChild(this.sprite);
      this.rim = new PIXI.Sprite(G.Assets.sd?.scout_sd?.texture || G.Assets.tex.scout);
      this.rim.anchor.set(0.5, 1);
      this.rim.scale.set(-this.scale * 1.02, this.scale * 1.02);
      this.rim.tint = 0xc79bff;
      this.rim.blendMode = 'add';
      this.rim.alpha = 0.42;
      this.rim.y = -6;
      this.obj.addChildAt(this.rim, this.obj.getChildIndex(this.sprite));
      this.flashSpr = new PIXI.Sprite(G.Assets.tex.scout);
      this.flashSpr.anchor.set(0.5, 1);
      this.flashSpr.scale.set(-this.scale, this.scale);
      this.flashSpr.tint = 0xffffff;
      this.flashSpr.blendMode = 'add';
      this.flashSpr.alpha = 0;
      this.obj.addChild(this.flashSpr);
      this.baseH = this.sprite.height;

      // Step 7: 적 관절 리그 (3/4 측면, 왼쪽을 바라본다)
      this.rig = null;
      if (G.Rigs) {
        const rdef = G.Rigs.get(this.cfg.rig || 'scout');
        if (rdef) {
          this.rig = new G.Rig(rdef, { artFacing: -1, mainArm: 'near' });
          this.rig.setBodyPx(this.cfg.bodyPx || 186);
          this.obj.addChildAt(this.rig.root, this.obj.getChildIndex(this.sprite));
          this.baseH = this.cfg.bodyPx || 186;
          this.sprite.visible = false;
          this.rim.visible = false;
          this.flashSpr.visible = false;
        }
      }

      this.obj.x = this.x;
      this.obj.y = this.y;
      this.obj.zIndex = this.y;
      this.obj.alpha = 0;

      // 체력바 (머리 위)
      this.bar = new PIXI.Container();
      const bg = new PIXI.Graphics();
      bg.roundRect(-48, -6, 96, 9, 4).fill({ color: 0x140a12, alpha: 0.85 });
      bg.roundRect(-48, -6, 96, 9, 4).stroke({ width: 1, color: 0x8a5bff, alpha: 0.5 });
      this.barBg = bg;
      const fill = new PIXI.Graphics();
      this.barFill = fill;
      this.bar.addChild(bg, fill);
      this.bar.y = -this.baseH - 14;
      this.lvText = new PIXI.Text({
        text: 'Lv.' + this.lv,
        style: { fontFamily: G.FONT, fontSize: 11, fontWeight: '900', fill: 0xffd6dc, stroke: { color: 0x1a0308, width: 3 } },
      });
      this.lvText.anchor.set(1, 1);
      this.lvText.x = 44; this.lvText.y = -6;
      this.bar.addChild(this.lvText);
      this.obj.addChild(this.bar);
      this._drawBar();

      this.riftT = 0;
      this.game.fx.ring(this.x, this.y - 10, 0xa06bff, 90, 0.5, 4, 0.4);
      this.game.fx.sparkBurst(this.x, this.y - 60, 0x9a6bff, 12, 260);
    }

    _drawBar() {
      const w = 96 * G.clamp(this.hp / this.hpMax, 0, 1);
      this.barFill.clear();
      if (w > 1) this.barFill.roundRect(-47, -5, w - 2, 7, 3).fill({ color: 0xff3b52, alpha: 0.95 });
    }

    get centerY() { return this.y - this.baseH * 0.55; }

    _setAttackTex(on) {
      // 리그가 있으면 텍스처 교체 없이 관절 몸짓으로 예고한다
      if (this.rig) { if (this._texScale == null) this._texScale = this.scale; return; }
      const atk = G.Assets.anim.scout_atk;
      const tex = on && atk ? atk.frames[0] : G.Assets.tex.scout;
      if (this.sprite.texture === tex) return;
      const k = on && atk ? (atk.atkScale || 1) : 1;
      const sc = (this.baseH / tex.height) * k;
      this.sprite.texture = tex;
      this.sprite.scale.set(-sc, sc);
      this.rim.texture = tex;
      this.rim.scale.set(-sc * 1.02, sc * 1.02);
      this.flashSpr.texture = tex;
      this.flashSpr.scale.set(-sc, sc);
      this._texScale = sc;
    }

    /* dir = 밀려나는 방향(1: 오른쪽, -1: 왼쪽). 때린 쪽 반대 방향을 넘긴다. */
    knockback(power, dir = 1) {
      this.kbV = Math.max(this.kbV, power);
      this.kbDir = dir >= 0 ? 1 : -1;
    }

    /* 기절: 예고·공격을 끊고 1.8초 동안 별이 도는 상태로 멈춘다 */
    stun(sec) {
      if (this.dying || !this.alive) return;
      this.stunT = Math.max(this.stunT, sec);
      if (this.state === 'windup' || this.state === 'strike') {
        this.state = 'recover';
        this.stateT = 0;
      }
      this._setAttackTex(false);
      if (this.teleMark) this.teleMark.alpha = 0;
      if (!this.stunSpr) {
        const c = new PIXI.Container();
        const g = new PIXI.Graphics();
        for (let i = 0; i < 3; i++) {
          const a = (i / 3) * G.TAU;
          g.circle(Math.cos(a) * 20, Math.sin(a) * 7, 3.4).fill({ color: 0xffe9a8, alpha: 0.95 });
        }
        c.addChild(g);
        c.y = -this.baseH - 20;
        this.obj.addChild(c);
        this.stunSpr = c;
        this.stunSpin = g;
      }
      this.stunSpr.visible = true;
    }

    takeDamage(amount, opts = {}) {
      if (this.dying || !this.alive) return;
      if (this.defDown > 0) amount = Math.round(amount * 1.25);   // 보른의 방어력 감소
      this.hp -= amount;
      this.hitFlash = 0.18;
      this.flashT = 0.22;
      this.sprite.tint = 0xffffff;
      this._drawBar();
      this.game.fx.sparkBurst(this.x, this.centerY, opts.color || 0xffd9a0, opts.crit ? 16 : 10, opts.crit ? 460 : 320);
      this.game.fx.hitSpark(this.x + G.rand(20, -20), this.centerY, opts.crit ? 0xfff0b0 : 0xdff0ff, opts.crit ? 1.1 : 0.75, 0.2);
      this.game.fx.damage(this.x, this.centerY - 30, amount, { crit: opts.crit });
      if (opts.knock) this.knockback(opts.knock * 1.2, opts.dir === undefined ? 1 : opts.dir);
      if (this.hp <= 0) this.die();
    }

    die() {
      this.dying = true;
      this.state = 'dying';
      this.stateT = 0;
      this.game.onEnemyKilled(this);
      this.game.fx.sparkBurst(this.x, this.centerY, 0xb98bff, 18, 380);
      this.game.fx.ring(this.x, this.y - 30, 0x8a5bff, 110, 0.45, 3, 0.5);
      this.game.fx.debris(this.x, this.y - 20, 6, 0xb98bff, 0.8);
    }

    update(dt, time, target) {
      if (this.dead) return;
      this._updateCore(dt, time, target);
      if (this.rig && !this.dead && this.rig.body && !this.rig.body.destroyed) this._driveRig(dt, target);
    }

    /* 적 리그 구동 — 상태·방향을 관절 포즈로 (Step 7) */
    _driveRig(dt, target) {
      const r = this.rig;
      this.sprite.visible = false;
      if (this.rim) this.rim.visible = false;
      if (this.flashSpr) this.flashSpr.visible = false;
      let st = 'idle', p = 0;
      const S = this.state;
      if (this.stunT > 0 && S !== 'dying') { st = 'stumble'; p = 0.5; }
      else if (S === 'spawn') { st = 'spawn'; p = G.clamp(this.stateT / 0.5, 0, 1); }
      else if (S === 'walk') { st = 'walk'; this.stepPhase = (this.stepPhase || 0) + dt * 7.4; }
      else if (S === 'windup') { st = 'windup'; p = G.clamp(this.stateT / Math.max(0.1, this.windupDur), 0, 1); }
      else if (S === 'strike') { st = 'strike'; p = G.clamp(this.stateT / 0.34, 0, 1); }
      else if (S === 'recover') { st = 'idle'; p = 0; }
      else if (S === 'dying') { st = 'dead'; p = G.clamp(this.stateT / 0.62, 0, 1); }
      // 예고·타격 중에는 방향을 잠근다 — 휘두르는 순간에만 플레이어 쪽으로 돌면
      // "보고 피하기"가 성립하지 않는다
      const dir = this.facing || (target ? Math.sign(target.x - this.x) || -1 : -1);
      r.setFacing(dir);
      r.setState(st, p, { stepPhase: this.stepPhase || 0 });
      r.update(dt);
      if (this.flashT > 0.1) r.hitFlash(0xffd9d9);
    }

    _updateCore(dt, time, target) {
      this.stateT += dt;
      this.bobT += dt;
      this.tickDefDown(dt);
      if (this.hitFlash > 0) {
        this.hitFlash -= dt;
        this.sprite.tint = 0xffffff;
      } else if (this.sprite.tint !== 0xdddddd) {
        this.sprite.tint = 0xdddddd;
      }

      // 기절 중에는 행동·예고를 멈추고 제자리에서 흔들린다
      if (this.stunT > 0 && this.state !== 'dying') {
        this.stunT = Math.max(0, this.stunT - dt);
        const bobS = Math.sin(this.bobT * 3.4) * 3;
        this.sprite.y = bobS + 4;
        if (this.rim) this.rim.y = bobS - 6;
        this.obj.x = this.x;
        if (this.stunSpin) this.stunSpin.rotation += dt * 7;
        if (this.stunT <= 0 && this.stunSpr) this.stunSpr.visible = false;
        this.updateGroundFx(dt, 0, 1, 0);
        return;
      }

      if (this.kbV > 0.5) {
        // 넉백 방향: 때린 쪽 반대(kbDir). 이전에는 항상 오른쪽으로 밀려 왼쪽에서 맞힌 타격이 어색했다
        this.x = G.clamp(this.x + this.kbV * (this.kbDir || 1) * dt, 60, 1240);
        this.kbV *= Math.pow(0.0006, dt);
        if (this.kbV < 2) this.kbV = 0;
      }

      const bob = Math.sin(this.bobT * 3.4) * 3;
      if (this.flashT > 0) {
        this.flashT -= dt;
        this.flashSpr.alpha = Math.max(0, this.flashT / 0.22) * 0.85;   // 피격 실루엣 플래시 — 누가 맞았는지 선명하게 (Step 10-2)
        this.flashSpr.y = this.sprite.y;
        this.flashSpr.scale.set(this.sprite.scale.x, this.sprite.scale.y);
      } else if (this.flashSpr) this.flashSpr.alpha = 0;

      if (this.state === 'spawn') {
        const p = G.clamp(this.stateT / 0.5, 0, 1);
        this.obj.alpha = p;
        this.sprite.y = bob - 10 + 10 * p;
        this.rim.y = this.sprite.y - 6;
        if (p >= 1) this.state = 'walk';
      } else if (this.state === 'walk') {
        this._setAttackTex(false);
        const dx = target.x - this.x;
        const dy = target.y - this.y;
        const stopDist = this.stopDist || 172;
        this.facing = Math.sign(dx) || this.facing || -1;
        // 2.5D 링 — 어느 쪽에서 왔든 플레이어의 깊이(Y) 레인까지 따라 내려온다
        if (Math.abs(dy) > 12) {
          this.y = G.clamp(this.y + Math.sign(dy) * this.speed * 0.55 * dt, 500, 664);
        }
        if (Math.abs(dx) > stopDist) {
          this.x = G.clamp(this.x + Math.sign(dx) * this.speed * dt, 60, 1240);
          this.sprite.y = bob;
          this.rim.y = bob - 6;
          this.walkT += dt;
          if (this.walkT > 0.42 / (this.speed / 190)) {
            this.walkT = 0;
            this.contactPulse = 0.8;
            this.game.fx.dust(this.x - 12 * this.facing, this.y, -this.facing, 0.4);
          }
        } else if (Math.abs(dy) <= 16) {
          this.state = 'windup';
          this.stateT = 0;
          this.telegraph = true;
          this.atkDir = this.facing;    // 예고 순간의 방향·깊이를 잠근다
          this.atkY = this.y;
        }
        this.obj.x = this.x;
        this.obj.y = this.y;
      } else if (this.state === 'windup') {
        const p = G.clamp(this.stateT / this.windupDur, 0, 1);
        this._setAttackTex(true);
        this.sprite.y = bob + Math.sin(p * Math.PI) * -7;
        this.sprite.tint = G.lerp(0, 1, p) > 0.5 ? 0xffaaaa : 0xdddddd;
        const s = this._texScale || this.scale;
        this.sprite.scale.set(-s * (1 + 0.05 * p), s * (1 - 0.03 * p));
        this.rim.scale.set(-s * 1.02 * (1 + 0.05 * p), s * 1.02 * (1 - 0.03 * p));
        this.rim.y = this.sprite.y - 6;
        if (!this.teleMark) {
          this.teleMark = new PIXI.Sprite(G.Assets.tex.ring);
          this.teleMark.anchor.set(0.5);
          this.teleMark.tint = 0xb45bff;
          this.teleMark.blendMode = 'add';
          this.teleMark.y = -this.baseH * 0.9;
          this.teleMark.width = 46; this.teleMark.height = 46;
          this.obj.addChild(this.teleMark);
        }
        this.teleMark.alpha = 0.5 + 0.5 * Math.sin(p * 24);
        this.teleMark.width = 40 + 22 * p;
        this.teleMark.height = 40 + 22 * p;
        if (p >= 1) {
          this.state = 'strike';
          this.stateT = 0;
          this.sprite.scale.set(-s, s);
          /* 2.5D 판정 (Step 8) — 예고 때 잠근 정면 방향 + 좁은 깊이 레인(±44).
             위아래(W/S)로 레인을 벗어나거나 등 뒤로 돌면 허공만 가른다. */
          if (G.inFront(this.x, target.x, this.atkDir || this.facing || -1, 210)
            && G.inLane(target.y, this.atkY == null ? this.y : this.atkY, G.LANE.enemy)) {
            this.game.damageHero(this.atk, this.x);
          }
          this.game.fx.slash(this.x + 60 * (this.facing || -1), this.centerY, {
            radius: 80, spread: 1.4, angle: (this.facing || -1) > 0 ? Math.PI * 0.15 : Math.PI * 0.85, width: 10,
            color: 0x8a3bff, color2: 0xc9a8ff, dur: 0.2, scale: 0.9,
          });
          this.game.fx.burst(target.x, target.centerY, { color: 0xb45bff, core: 0xf0e0ff, rays: 10, length: 90, width: 6 });
        }
      } else if (this.state === 'strike') {
        this.sprite.y = bob + 8;
        this.rim.y = this.sprite.y - 6;
        if (this.stateT > 0.26) {
          this.state = 'recover';
          this.stateT = 0;
        }
      } else if (this.state === 'recover') {
        if (this.stateT > (this.cfg.rest || 0.7)) {
          this.state = 'walk';
          this.stateT = 0;
          this._setAttackTex(false);
        }
      } else if (this.state === 'dying') {
        const p = G.clamp(this.stateT / 0.62, 0, 1);
        this.obj.alpha = 1 - p;
        this.sprite.y = bob + 14 * p;
        this.sprite.rotation = G.lerp(0, 0.9, p);
        this.sprite.scale.set(-this.scale * (1 - 0.2 * p), this.scale * (1 - 0.45 * p));
        this.rim.alpha = 0.3 * (1 - p);
        this.bar.alpha = 0;
        if (this.teleMark) this.teleMark.alpha = 0;
        if (p >= 1) {
          this.alive = false;
          this.dead = true;
          this.obj.destroy({ children: true });
        }
      }

      if (this.state !== 'dying') {
        this.obj.zIndex = this.y;
        this.obj.y = this.y;
        this.updateGroundFx(dt, 0, 1, 0);
      }
    }
  }

  /* ============================ 보스 ============================ */
  /* 보스 패턴 표 (Step 18에서 4스테이지 전용 3종 추가)
   *   tele   : 예고 시간(초) — 페이즈 표의 tele 배율이 곱해진다
   *   color  : 예고판·충격 색         dmg : 기준 피해(페이즈 dmg 배율)
   *   radius : 타원 장판·고리·사선의 기준 반경
   *   shape  : ellipse(타원 장판) · line(직선 돌진) · ring(고리 파동) · lane(깊이 줄 봉인)
   *   stagger/gap : 여러 개가 시차를 두고 터지는 패턴(rift)의 개수·간격
   *   band   : 고리·사선이 실제로 아픈 두께
   * Step 18 신규
   *   rift : 바닥을 가로지르는 심연 균열 세 곳 — 0.4초 간격으로 갈라진다(깊이 이동·점프로 회피)
   *   seal : 보스를 중심으로 고리 두 개가 0.6초 간격으로 퍼진다(점프로 넘는다)
   *   lane : 내가 서 있는 깊이 줄 전체가 봉인된다(다른 줄로 옮기거나 점프)
   * Step 30 신규
   *   stomp : 바닥을 내리찍어 황동 지진파가 보스좌우로 퍼진다 — 바닥 전체가 위험하므로
   *           파도가 내 발밑을 지나갈 때 점프(z>40)해야 한다. 도달 거리 1120px · 속도 1500px/s · 띠 폭 band.
   */
  const PATTERN = {
    slam: { tele: 1.1, color: 0xff3355, dmg: 50, radius: 230, shape: 'ellipse' },
    line: { tele: 0.9, color: 0xff3355, dmg: 46, radius: 120, shape: 'line' },
    multi: { tele: 1.5, color: 0xff3355, dmg: 32, radius: 140, shape: 'ellipse' },
    combo: { tele: 0.95, color: 0xffcc33, dmg: 34, radius: 230, shape: 'ellipse' },
    perfect: { tele: 1.5, color: 0xffffff, dmg: 105, radius: 230, shape: 'ellipse' },
    summon: { tele: 1.15, color: 0xa855f7, dmg: 0, radius: 0, shape: 'none' },
    rift: { tele: 1.70, color: 0x4fd6ff, dmg: 38, radius: 152, shape: 'ellipse', stagger: 3, gap: 0.40 },
    seal: { tele: 1.75, color: 0x5fe0ff, dmg: 44, radius: 250, shape: 'ring', band: 74, waves: [0.44, 0.78], dur: 0.14, grow: 1.65 },
    lane: { tele: 1.32, color: 0x38b8ff, dmg: 42, radius: 78, shape: 'lane' },
    stomp: { tele: 1.55, color: 0xffc75a, dmg: 40, radius: 96, shape: 'wave', speed: 1500, reach: 1120 },
  };

  class Boss extends Unit {
    constructor(game, opts = {}) {
      super(game);
      this.hpMax = opts.hp || 30000;
      this.hp = this.hpMax;
      this.name = '그림자 군주 · 아르카논';
      this.x = opts.x || 820;
      this.y = GROUND_Y - 4;
      this.scale = 0.64;
      this.state = 'enter';
      this.stateT = 0;
      this.bobT = 0;
      this.atkTimer = 2.0;
      this.firstAttack = true;
      this.stagger = 0;
      this.alive = true;
      this.dead = false;
      this.dying = false;
      this.facing = -1;
      this.lv = 8;
      this.kbV = 0;
      this.kbDir = 1;   // 보스는 맞은 방향으로 살짝 밀린다
      this.flashT = 0;
      this.defDown = 0;
      this.defSpr = null;
      /* Step 9-2: 아르카논 2페이즈 — HP 구간(P1 100~51% · P2 50~0%)에 따라 표를 갈아 끼운다
         Step 18: 4스테이지(성문 최심부)는 전용 3페이즈 표를 쓴다(G.bossPhasesFor). */
      this.phases = (G.bossPhasesFor ? G.bossPhasesFor(game.stage) : G.BOSS_PHASES) || [];
      this.phaseIdx = 0;
      this.phaseCfg = this.phases[0] || null;
      this.phaseKey = this.phaseCfg ? this.phaseCfg.key : 'P1';
      this.phaseLock = 0;       // 전환 직후 공격을 멈추는 시간(초)
      this.atkLog = [];         // 검증용: 공격별 페이즈·예고·피해 기록
      this.ringLog = [];        // 검증용: 고리·사선 파동 판정 기록 (Step 18)
      this.burstLog = [];       // 검증용: 시차 장판(균열) 폭발 기록 (Step 18)
      this.patternCount = {};   // 검증용: 패턴별 시전 횟수 누적 (로그가 밀려도 남는다)
      /* Step 30 — 발구르기 지진파 상태(판정·검증 기록) */
      this.wave = null;
      this.waveArt = null;
      this.stompGlow = null;
      this.glowT = 0;
      this.waveLog = [];

      this.addHalo(0xff5a3c, 620, 0.16);
      this.addShadow(370, 0.56, 0xff7a8a);
      this.sprite = new PIXI.Sprite(G.Assets.sd?.boss_sd?.texture || G.Assets.tex.boss);
      this.sprite.anchor.set(G.Assets.sd?.boss_sd?.ax ?? 0.5, G.Assets.sd?.boss_sd?.ay ?? 1);
      if (G.Assets.sd?.boss_sd) this.scale = 382 / (G.Assets.sd.boss_sd.bodyH || G.Assets.sd.boss_sd.h);
      this.sprite.scale.set(this.scale);
      this.rim = new PIXI.Sprite(G.Assets.sd?.boss_sd?.texture || G.Assets.tex.boss);
      this.rim.anchor.set(0.5, 1);
      this.rim.scale.set(this.scale * 1.015);
      this.rim.tint = 0xff8a6a;
      this.rim.blendMode = 'add';
      this.rim.alpha = 0.34;
      this.rim.y = -8;
      this.obj.addChild(this.rim);
      this.obj.addChild(this.sprite);
      this.baseH = this.sprite.height;
      this.flashSpr = new PIXI.Sprite(G.Assets.tex.boss);
      this.flashSpr.anchor.set(0.5, 1);
      this.flashSpr.scale.set(this.scale);
      this.flashSpr.tint = 0xffffff;
      this.flashSpr.blendMode = 'add';
      this.flashSpr.alpha = 0;
      this.obj.addChild(this.flashSpr);

      /* Step 7: 보스(아르카논)도 3/4 관절 리그 — 정면 통이미지 미끄러짐을 없앤다 */
      this.bossCfg = (G.CHARS && G.CHARS.boss) || null;
      this.rig = null;
      if (this.bossCfg && G.Rigs) {
        const rdef = G.Rigs.get(this.bossCfg.rig || 'arcanon');
        if (rdef) {
          this.rig = new G.Rig(rdef, { artFacing: -1, mainArm: 'near' });
          this.rig.setBodyPx(this.bossCfg.bodyPx || 430);
          this.obj.addChildAt(this.rig.root, this.obj.getChildIndex(this.sprite));
          this.baseH = this.bossCfg.bodyPx || 430;
          this.sprite.visible = false;
          this.rim.visible = false;
          this.flashSpr.visible = false;
        }
      }

      this.obj.x = this.x;
      this.obj.y = this.y;
      this.obj.zIndex = this.y;
      this.obj.alpha = 0;

      this.aura = new PIXI.Sprite(G.Assets.tex.glow);
      this.aura.anchor.set(0.5);
      this.aura.blendMode = 'add';
      this.aura.tint = 0xff2a3c;
      this.aura.width = 460;
      this.aura.height = 460;
      this.aura.y = -this.baseH * 0.45;
      this.aura.alpha = 0.18;
      this.obj.addChildAt(this.aura, 1);

      this.tele = new PIXI.Graphics();
      this.tele.x = 0;
      this.tele.y = 0;
      this.tele.alpha = 0;
      this.game.bossTeleLayer.addChild(this.tele);
      /* Step 27 — 예고 표식 원화(3연속 착탄 3종 · 내려치기/돌진 4종)를 그래픽 위에 얹는다.
         아트는 판정 타원과 같은 크기로 그려 위험 범위를 그대로 보여 준다. */
      this.teleArt = [];
      this.teleArtOn = false;
      /* Step 30 — 발구르기 예고 표식은 바닥 그래픽(tele)에 두면 보스 몸에 가리므로,
         보스 자신의 컨테이너(obj) 마지막 자식으로 얹어 몸 위에 보이게 한다. */
      this.cueArt = new PIXI.Sprite(PIXI.Texture.EMPTY);
      this.cueArt.anchor.set(0.5);
      this.cueArt.visible = false;
      this.obj.addChild(this.cueArt);
    }

    get headY() { return this.y - this.baseH; }

    /* Step 27 — 예고 아트 스프라이트(지연 생성). 부모 그래픽(tele) 위에 그려지므로
       바닥 위험 범위는 그래픽이, 테두리·눈금 그림은 스프라이트가 맡는다. */
    _teleArtAt(i) {
      let s = this.teleArt[i];
      if (!s) {
        s = new PIXI.Sprite(PIXI.Texture.EMPTY);
        s.anchor.set(0.5);
        s.visible = false;
        this.tele.addChild(s);
        this.teleArt[i] = s;
      }
      return s;
    }

    _teleArtClear() {
      for (const s of this.teleArt) if (s.visible) s.visible = false;
    }

    /* Step 30 — 발구르기 지진파·바닥 잔광 스프라이트(지연 생성).
       예고 그래픽(tele)은 타격 뒤 알파가 빠지므로, 파도는 바닥 레이어에 따로 둔다. */
    _waveArt() {
      if (!this.waveArt) {
        this.waveArt = new PIXI.Sprite(PIXI.Texture.EMPTY);
        this.waveArt.anchor.set(0.5, 0.88);
        this.waveArt.visible = false;
        this.game.bossTeleLayer.addChild(this.waveArt);
      }
      return this.waveArt;
    }

    _glowArt() {
      if (!this.stompGlow) {
        this.stompGlow = new PIXI.Sprite(PIXI.Texture.EMPTY);
        this.stompGlow.anchor.set(0.5, 0.5);
        this.stompGlow.visible = false;
        this.game.bossTeleLayer.addChild(this.stompGlow);
      }
      return this.stompGlow;
    }

    /* 예고 단계별 아트 — 진행률 p가 0.62를 넘으면 '임박' 그림으로 바뀐다.
       multi: 1·2·3 깃발이 터지는 순서를 그대로 알려 준다. */
    _drawTeleArt(targets) {
      const T = (G.Assets && G.Assets.tex) || {};
      const kind = this.kind;
      if (this.cueArt) this.cueArt.visible = false;
      const ok = (kind === 'multi' && T.uiMultiRing1 && T.uiMultiRing2 && T.uiMultiRing3)
        || (kind === 'slam' && T.uiBossSlamEarly && T.uiBossSlamImminent)
        || (kind === 'line' && T.uiBossChargeEarly && T.uiBossChargeImminent)
        || (kind === 'stomp' && !!T.uiStompCue);
      this.teleArtOn = !!ok;
      if (!ok) { this._teleArtClear(); return; }
      const tele = this.cfg ? this.cfg.tele : 1;
      if (kind === 'multi') {
        const list = targets || [];
        list.forEach((q, i) => {
          if (!q) return;
          const s = this._teleArtAt(i);
          const tex = [T.uiMultiRing1, T.uiMultiRing2, T.uiMultiRing3][Math.min(2, i)];
          if (s.texture !== tex) s.texture = tex;
          const p = G.clamp((this.stateT - (q.at || 0)) / Math.max(0.12, q.dur || 0.3), 0, 1);
          s.anchor.set(0.5);
          s.visible = true;
          s.x = q.x; s.y = q.y;
          s.width = q.r * 2; s.height = q.r * 0.8;
          s.alpha = 0.34 + 0.66 * p;
        });
        for (let i = list.length; i < this.teleArt.length; i++) this.teleArt[i].visible = false;
      } else if (kind === 'slam') {
        const s = this._teleArtAt(0);
        const q = (targets && targets[0]) || null;
        if (!q) { s.visible = false; return; }
        const p = G.clamp(this.stateT / tele, 0, 1);
        const tex = p >= 0.62 ? T.uiBossSlamImminent : T.uiBossSlamEarly;
        if (s.texture !== tex) s.texture = tex;
        s.anchor.set(0.5);
        s.visible = true;
        s.x = q.x; s.y = q.y;
        s.width = q.r * 2; s.height = q.r * 0.8;
        s.alpha = 0.42 + 0.58 * p;
        for (let i = 1; i < this.teleArt.length; i++) this.teleArt[i].visible = false;
      } else if (kind === 'stomp') {
        /* 발구르기 — 보스 몸 위(가슴 높이)에 "곰 내려찍는다" 표식(장화+아래 화살)을 띄운다.
           바닥에 깔면 보스 몸·조작 버튼에 가리고, 머리 위는 상단 HUD 에 닿아 몸 위를 골랐다.
           남은 시간 0.22초 안에는 깜박인다. */
        const s = this.cueArt;
        if (T.uiStompCue && s.texture !== T.uiStompCue) s.texture = T.uiStompCue;
        const p = G.clamp(this.stateT / tele, 0, 1);
        /* 화면 배율(세로 카메라·띠 축소)과 무관하게 같은 크기로 보이게 나눈다 */
        const root = this.game.scene && this.game.scene.root;
        const sc = Math.max(0.05, (root && root.worldTransform) ? root.worldTransform.a : 1);
        const sz = (120 + 26 * p) / sc;
        s.visible = true;
        s.x = 0; s.y = -(this.baseH || 382) * 0.60;
        s.width = sz; s.height = sz * 0.79;
        const left = tele - this.stateT;
        const blink = left < 0.22 && Math.floor(left * 26) % 2 === 0;
        s.alpha = blink ? 1 : 0.62 + 0.38 * p;
        this._teleArtClear();
      } else {
        const s = this._teleArtAt(0);
        const a = (this.teleTarget && this.teleTarget.angle) || 0;
        const p = G.clamp(this.stateT / tele, 0, 1);
        const tex = p >= 0.62 ? T.uiBossChargeImminent : T.uiBossChargeEarly;
        if (s.texture !== tex) s.texture = tex;
        s.anchor.set(0, 0.5);
        s.visible = true;
        s.x = this.x; s.y = this.y;
        s.rotation = a;
        s.width = 940; s.height = 124;          // 판정 띠와 같은 두께(±62)
        s.alpha = 0.45 + 0.55 * p;
        for (let i = 1; i < this.teleArt.length; i++) this.teleArt[i].visible = false;
      }
    }


    _setAttackTex(on) {
      const atk = G.Assets.anim.boss_atk;
      const tex = on && atk ? atk.frames[0] : G.Assets.tex.boss;
      if (this.sprite.texture === tex) return;
      const k = on && atk ? (atk.atkScale || 1) : 1;
      const sc = (this.baseH / tex.height) * k;
      this.sprite.texture = tex;
      this.sprite.scale.set(sc, sc);
      this.rim.texture = tex;
      this.rim.scale.set(sc * 1.015, sc * 1.015);
      this.flashSpr.texture = tex;
      this.flashSpr.scale.set(sc, sc);
    }

    takeDamage(amount, opts = {}) {
      if (this.dying) return;
      if (this.defDown > 0) amount = Math.round(amount * 1.25);   // 보른의 방어력 감소
      this.hp = Math.max(0, this.hp - amount);
      this.hitFlash = 0.1;
      this.flashT = 0.1;
      this.kbV = Math.max(this.kbV, opts.kb || 60);
      if (opts.dir !== undefined) this.kbDir = opts.dir >= 0 ? 1 : -1;
      this.game.fx.sparkBurst(
        this.x + G.rand(50, -50),
        this.y - G.rand(this.baseH * 0.8, 80),
        0xffc27a, opts.crit ? 20 : 12, opts.crit ? 480 : 300
      );
      this.game.fx.hitSpark(
        this.x + G.rand(40, -40),
        this.y - this.baseH * 0.6,
        opts.crit ? 0xfff0b0 : 0xffd9c0,
        opts.crit ? 1.5 : 1.0, 0.24
      );
      this.game.fx.damage(this.x + G.rand(60, -60), this.y - this.baseH * 0.62, amount, {
        crit: opts.crit,
        size: opts.crit ? 60 : 40,
      });
      if (this.hp <= 0) this.die();
      // 살아 있으면 페이즈 경계를 넘었는지 본다 (Step 9-2)
      else this._checkPhase();
    }

    /* HP 구간을 넘었으면 페이즈를 올리고 연출을 요청한다 (Step 9-2 / 전용 표 Step 18) */
    _checkPhase() {
      if (!this.phases || !this.phases.length || !this.alive || this.dying) return;
      const idx = G.bossPhaseAt(this.hp / this.hpMax, this.phases);
      if (idx <= this.phaseIdx) return;
      this.phaseIdx = idx;
      this.phaseCfg = this.phases[idx];
      this.phaseKey = this.phaseCfg.key;
      // 전환 순간 1.7초 멈춘다 — 컷인·자막을 보는 동안 장판이 먼저 깔리지 않는다
      this.phaseLock = 1.7;
      this.state = 'idle';
      this.stateT = 0;
      this.atkTimer = 1.6;
      this.stagger = 0;
      this.sprite.rotation = 0;
      this.tele.clear();
      this.tele.alpha = 0;
      this.teleTargets = null;
      this.cfg = null;
      // 2페이즈는 오라가 검붉게 타오른다 — 강화를 눈으로도 알린다
      // (4스테이지 전용 표는 페이즈마다 심연빛(aura)이 조금씩 밝아진다)
      if (this.aura) { this.aura.tint = this.phaseCfg.aura || 0xff1030; this.aura.alpha = 0.26; }
      if (this.rim) this.rim.tint = this.phaseCfg.aura ? 0x7fe8ff : 0xff5a4a;
      if (this.game.onBossPhaseTransition) this.game.onBossPhaseTransition(this, idx);
    }

    die() {
      this.dying = true;
      this.state = 'dying';
      this.stateT = 0;
      /* Step 30 — 쓰러지는 순간 지진파·잔광도 같이 걷는다(판 끝까지 남지 않게) */
      this.wave = null;
      if (this.waveArt) this.waveArt.visible = false;
      if (this.stompGlow) this.stompGlow.visible = false;
      if (this.cueArt) this.cueArt.visible = false;
      this.game.onBossKilled();
    }

    get teleX() { return this.teleTarget ? this.teleTarget.x : this.x - 170; }

    _drawTelegraph(progress, color) {
      const g = this.tele; g.clear();
      if (!this.cfg || this.kind === 'summon') return;
      const left = this.cfg.tele - this.stateT;
      const blink = left < 0.22 && Math.floor(left * 26) % 2 === 0;
      const base = blink ? 0xfff0f0 : color;
      /* 바탕색도 예고 색의 계열을 따라간다 — 심연(청록) 패턴이 붉은 바탕 위에 얹혀 보이지 않게 */
      const dark = ((this.cfg.color & 0xff) > ((this.cfg.color >> 16) & 0xff)) ? 0x03141c : 0x3d0006;
      const deep = ((this.cfg.color & 0xff) > ((this.cfg.color >> 16) & 0xff)) ? 0x062734 : 0x3d0006;
      const targets = this.teleTargets || [this.teleTarget];
      const staggered = (this.kind === 'multi' || this.kind === 'rift' || this.kind === 'seal');
      /* Step 27 — 아트 표식이 덮는 패턴은 그래픽 테두리를 비우고 바닥 위험 범위(채움)와 진행 링만 남긴다 */
      const _T = (G.Assets && G.Assets.tex) || {};
      const artOn = (this.kind === 'multi' && !!_T.uiMultiRing1)
        || (this.kind === 'slam' && !!_T.uiBossSlamEarly)
        || (this.kind === 'line' && !!_T.uiBossChargeEarly);
      for (const q of targets) {
        if (!q) continue;
        const p = staggered && q.at !== undefined
          ? G.clamp((this.stateT - q.at) / Math.max(0.12, q.dur || 0.3), 0, 1)
          : G.clamp(this.stateT / this.cfg.tele, 0, 1);
        if (this.kind === 'stomp') {
          /* 발구르기 — 바닥 전체(모든 깊이)가 흔들린다. 점프(z>40)만 피할 수 있으므로
             바닥을 얇게 물들여 "곰 내려찍는다"를 알리고, 실제 타이밍은 머리 위 표식이 맡는다. */
          g.rect(120, 492, 1040, 172).fill({ color: 0x2a1a06, alpha: 0.30 });
          g.rect(120, 492, 1040, 172).fill({ color: base, alpha: 0.05 + 0.13 * p });
          g.moveTo(120, 492).lineTo(1160, 492).stroke({ color: base, width: 2.2, alpha: 0.20 + 0.25 * p });
          g.moveTo(120, 664).lineTo(1160, 664).stroke({ color: base, width: 2.2, alpha: 0.20 + 0.25 * p });
          g.moveTo(this.x, 492).lineTo(this.x, 664).stroke({ color: 0xfff0c8, width: 2.6, alpha: 0.16 + 0.22 * p });
          continue;
        }
        if (q.lane) {
          /* 봉인 사선 — 화면 폭 전체의 깊이 줄이 잠긴다 */
          const x0 = 140, x1 = 1140, hh = q.half;
          g.rect(x0, q.y - hh, x1 - x0, hh * 2).fill({ color: 0x04141f, alpha: 0.62 });
          g.rect(x0, q.y - hh, x1 - x0, hh * 2).fill({ color: base, alpha: 0.24 + 0.30 * p });
          g.rect(x0, q.y - hh * p, x1 - x0, hh * 2 * p).fill({ color: 0xffffff, alpha: 0.04 + 0.12 * p });
          g.moveTo(x0, q.y - hh).lineTo(x1, q.y - hh).stroke({ color: base, width: 4.5, alpha: 0.95 });
          g.moveTo(x0, q.y + hh).lineTo(x1, q.y + hh).stroke({ color: base, width: 4.5, alpha: 0.95 });
          g.moveTo(x0, q.y - hh).lineTo(x1, q.y - hh).stroke({ color: 0xdffaff, width: 1.6, alpha: 0.35 + 0.45 * p });
          g.moveTo(x0, q.y + hh).lineTo(x1, q.y + hh).stroke({ color: 0xdffaff, width: 1.6, alpha: 0.35 + 0.45 * p });
          // 가운데 흐르는 봉인선
          g.moveTo(x0, q.y).lineTo(x1, q.y).stroke({ color: 0xffffff, width: 1.4, alpha: 0.18 + 0.3 * p });
          for (let i = 0; i < 9; i++) {
            const x = x0 + 60 + i * 116;
            g.poly([x, q.y - 14, x + 12, q.y, x, q.y + 14, x - 12, q.y])
              .fill({ color: base, alpha: 0.18 + 0.35 * p });
          }
        } else if (q.ring) {
          /* 연쇄 봉인 파동 — 퍼질 자리에 두께 band 만큼의 고리가 그려진다 */
          const rx = q.r, ry = q.r * 0.4;
          g.ellipse(q.x, q.y, rx, ry).stroke({ color: 0x04141f, width: q.band * 0.55, alpha: 0.34 });
          g.ellipse(q.x, q.y, rx, ry).stroke({ color: base, width: q.band * 0.42, alpha: 0.16 + 0.34 * p });
          g.ellipse(q.x, q.y, rx, ry).stroke({ color: 0xffffff, width: 2.6, alpha: 0.35 + 0.55 * p });
          // 안쪽에서 고리까지 차오르는 물결
          const rr = q.r * (0.22 + 0.78 * p);
          g.ellipse(q.x, q.y, rr, rr * 0.4).stroke({ color: base, width: 5, alpha: 0.22 + 0.5 * p });
        } else if (this.kind === 'line') {
          const a = q.angle || 0, dx = Math.cos(a), dy = Math.sin(a);
          const half = 62, L = 940;
          const nx = -dy * half, ny = dx * half;
          const x = this.x, y = this.y;
          const quad = (l) => [x + nx, y + ny, x + dx * l + nx, y + dy * l + ny,
            x + dx * l - nx, y + dy * l - ny, x - nx, y - ny];
          g.poly(quad(L)).fill({ color: dark, alpha: 0.55 });
          g.poly(quad(L)).fill({ color: base, alpha: 0.10 + 0.22 * p });
          g.poly([x + nx * 0.5, y + ny * 0.5, x + dx * L * p + nx * 0.5, y + dy * L * p + ny * 0.5,
            x + dx * L * p - nx * 0.5, y + dy * L * p - ny * 0.5, x - nx * 0.5, y - ny * 0.5])
            .fill({ color: 0xffffff, alpha: 0.06 + 0.16 * p });
          if (!artOn) {
            g.moveTo(x + nx, y + ny).lineTo(x + dx * L + nx, y + dy * L + ny).stroke({ color: base, width: 3, alpha: 0.9 });
            g.moveTo(x - nx, y - ny).lineTo(x + dx * L - nx, y + dy * L - ny).stroke({ color: base, width: 3, alpha: 0.9 });
          }
          const ex = x + dx * L * p, ey = y + dy * L * p;
          g.poly([ex + dx * 46, ey + dy * 46, ex + nx * 1.15, ey + ny * 1.15, ex - nx * 1.15, ey - ny * 1.15])
            .fill({ color: 0xffffff, alpha: 0.2 + 0.45 * p });
        } else {
          const r = q.r, ry = r * 0.40;
          const strong = (dark === 0x03141c);
          g.ellipse(q.x, q.y, r, ry).fill({ color: deep, alpha: strong ? 0.52 : 0.42 });
          g.ellipse(q.x, q.y, r, ry).fill({ color: base, alpha: (strong ? 0.34 : 0.18) + (strong ? 0.40 : 0.30) * p });
          g.ellipse(q.x, q.y, r * (0.12 + 0.88 * p), ry * (0.12 + 0.88 * p))
            .fill({ color: 0xffffff, alpha: 0.07 + 0.15 * p });
          if (!artOn) {
            g.ellipse(q.x, q.y, r, ry).stroke({ color: base, width: 13, alpha: 0.22 });
            g.ellipse(q.x, q.y, r, ry).stroke({ color: base, width: strong ? 8 : 5.5, alpha: 0.95 });
            if (strong) {
              // 심연 패턴은 속이 빛나는 테두리 한 겹을 더 그려 어두운 바닥에서도 또렷하게 보인다
              g.ellipse(q.x, q.y, r * 0.92, ry * 0.92).stroke({ color: 0xbff6ff, width: 2, alpha: 0.30 + 0.45 * p });
            }
            g.moveTo(q.x - r * 0.16, q.y).lineTo(q.x + r * 0.16, q.y).stroke({ color: 0xffffff, width: 2, alpha: 0.35 });
            g.moveTo(q.x, q.y - ry * 0.46).lineTo(q.x, q.y + ry * 0.46).stroke({ color: 0xffffff, width: 2, alpha: 0.35 });
          }
          if (artOn) {
            /* 아트 테두리 위에 위험 경계 한 줄 — 아트가 석조여도 위험 범위가 한눈에 읽히게 */
            g.ellipse(q.x, q.y, r, ry).stroke({ color: 0xff4d5f, width: 2.5, alpha: 0.55 });
          }
          g.ellipse(q.x, q.y, r * p, ry * p).stroke({ color: 0xffe8e8, width: 5, alpha: 0.45 + 0.45 * p });
        }
      }
      this._drawTeleArt(targets);
      g.alpha = 1;
    }

    startAttack(kind) {
      if (G.Sfx.playVoice && kind === 'perfect') G.Sfx.playVoice('boss_roar', { priority: 3 });
      this.kind = kind;
      this.state = 'windup';
      this.stateT = 0;
      const cfg = Object.assign({}, PATTERN[kind] || PATTERN.slam);
      // 페이즈 강화 — 예고 단축 · 피해·범위 증가 (Step 9-2)
      const PH = this.phaseCfg;
      if (PH) {
        cfg.tele = +(cfg.tele * PH.tele).toFixed(3);
        cfg.dmg = Math.round(cfg.dmg * PH.dmg);
        cfg.radius = Math.round(cfg.radius * PH.radius);
      }
      this.cfg = cfg;
      if (this.patternCount) this.patternCount[kind] = (this.patternCount[kind] || 0) + 1;
      if (this.atkLog) {
        this.atkLog.push({
          t: +this.game.time.toFixed(2), kind, phase: this.phaseKey, shape: cfg.shape,
          tele: +cfg.tele.toFixed(2), dmg: cfg.dmg, radius: Math.round(cfg.radius),
        });
        if (this.atkLog.length > 60) this.atkLog.shift();
      }
      // 강력 기술(장판·3연속·심판)은 스킬 컷인으로 알린다 (게임 쪽에서 쿨다운 관리)
      if (this.game && this.game.onBossSkill) this.game.onBossSkill(kind);
      const h = this.game.kael;
      const angle = Math.atan2(h.y - this.y, h.x - this.x);
      this.teleTarget = { x: h.x, y: h.y, r: cfg.radius, angle };
      if (kind === 'multi') {
        /* Step 28 — 장판 3곳은 히어로 좌우 ±215px 이다. 세로 추적 카메라(창 폭 ≈ 1000px)에서는 대체로 다 보이지만,
           히어로가 빠르게 이동한 직후처럼 카메라가 아직 따라오지 않았을 때 양 끝 장판이 화면 밖으로 나가
           경고를 볼 수 없었다. 지금 보이는 월드 창(카메라가 꺼져 있으면 화면 전체) 안에 들어오게 x 를 죈다.
           판정도 아트도 같은 q.x 를 쓰므로 자리를 옮겨도 둘은 계속 일치한다. */
        const rr = 140 * (PH ? PH.radius : 1);
        const cam = this.game.cam;
        const visL = (cam && cam.active) ? cam.x : 0;
        const visR = (cam && cam.active) ? (cam.x + cam.visW) : G.W;
        const hx = G.clamp(h.x, 150, 1090);              // 가운데 장판은 언제나 히어로 자리
        let lo = Math.max(150, visL + rr + 6);
        let hi = Math.min(1090, visR - rr - 6);
        const pull = (v) => {
          if (lo > hi) return v;                          // 창이 장판보다 종은 극단값 — 그대로 둔다
          if (v < lo) return lo;
          if (v > hi) return hi;
          return v;
        };
        this.teleTargets = [0, 1, 2].map((i) => ({
          x: i === 1 ? hx : pull(hx + (i - 1) * 215),
          y: G.clamp(h.y + (i - 1) * 52, 520, 660), r: Math.round(rr), at: i * 0.45, dur: 0.6,
        }));
      } else if (kind === 'rift') {
        /* 심연 균열 — 내 발밑을 가로지르는 균열 세 곳이 왼쪽부터 0.4초 간격으로 갈라진다.
           가운데가 가장 내 자리이고, 양쪽은 230px 떨어져 있다. 한 번 더 깊이 빠지면(W/S) 전부 벗어난다. */
        const bx = G.clamp(h.x, 240, 1040);
        this.teleTargets = [-1, 0, 1].map((i) => ({
          x: G.clamp(bx + i * 230, 150, 1090), y: G.clamp(h.y, 500, 664),
          r: cfg.radius, at: 0.50 + Math.abs(i) * cfg.gap, dur: 0.30,
        }));
      } else if (kind === 'seal') {
        /* 연쇄 봉인 파동 — 보스를 중심으로 고리 두 개가 차례로 퍼진다(간격은 예고 시간의 비율).
           고리 반지름 250 → 412 — 두 띠가 겹치지 않아 한 자리에는 한 고리만 위협이 된다.
           공중(z>40)이면 고리를 넘어가므로 점프 한 번으로 피한다. */
        this.teleTargets = cfg.waves.map((f, i) => ({
          x: this.x, y: this.y, r: Math.round(cfg.radius * (1 + i * (cfg.grow - 1))),
          band: cfg.band, ring: true, at: +(cfg.tele * f).toFixed(3), dur: cfg.dur,
        }));
      } else if (kind === 'lane') {
        /* 봉인 사선 — 내가 서 있는 깊이 줄 전체가 봉인된다. 다른 줄로 옮기거나 점프한다. */
        this.teleTargets = [{ x: this.x, y: G.clamp(h.y, 492, 664), half: cfg.radius, lane: true, at: cfg.tele - 0.02, dur: 0 }];
      } else if (kind === 'stomp') {
        /* 발구르기 — 보스 발밑에서 좌우로 퍼지는 지진파. 타격 시각은 예고 끝(cfg.tele)이고,
           HUD 점프 안내가 "파도가 내 자리에 닿는 시각"을 계산할 수 있도록 거리·속도를 넘긴다. */
        this.teleTargets = [{ x: this.x, y: this.y, at: +(cfg.tele - 0.02).toFixed(3), dur: 0, wave: true }];
      } else {
        this.teleTargets = [this.teleTarget];
      }
      this.lineDir = this.teleTarget.angle;
      this.dashT = 0;
      if (kind === 'perfect') this.game.showPrompt('회피 타이밍!', 0xffffff);
      if (kind === 'summon') {
        this.game.fx.ring(this.x, this.y - 10, 0xa855f7, 150, 0.7, 4);
        this.game.spawnAdds(PH ? PH.adds : 2);
      }
    }

    update(dt, time, target) {
      if (this.dead) return;
      this._updateCore(dt, time, target);
      if (this.rig && !this.dead && this.rig.body && !this.rig.body.destroyed) this._driveRig(dt, target);
    }

    /* 보스 리그 구동 — 등장/예고/타격/경직/쓰러짐 (Step 7) */
    _driveRig(dt, target) {
      const r = this.rig;
      this.sprite.visible = false;
      if (this.rim) this.rim.visible = false;
      if (this.flashSpr) this.flashSpr.visible = false;
      let st = 'idle', p = 0;
      const S = this.state;
      if (S === 'enter') { st = 'spawn'; p = G.clamp(this.stateT / 1.4, 0, 1); }
      else if (S === 'windup') { st = 'windup'; p = G.clamp(this.stateT / Math.max(0.15, this.cfg ? this.cfg.tele : 1), 0, 1); }
      else if (S === 'strike') { st = 'strike'; p = G.clamp(this.stateT / 0.45, 0, 1); }
      else if (this.stagger > 0) { st = 'stumble'; p = 0.5; }
      else if (this.dying) { st = 'dead'; p = G.clamp(this.stateT / 1.6, 0, 1); }
      const dir = target ? Math.sign(target.x - this.x) || -1 : -1;
      r.setFacing(dir);
      r.setState(st, p, {});
      r.root.y = 0;
      r.update(dt);
      if (this.flashT > 0.06) r.hitFlash(0xffe0e6);
    }

    _updateCore(dt, time, target) {
      this.stateT += dt;
      this.bobT += dt;
      if (this.phaseLock > 0) this.phaseLock = Math.max(0, this.phaseLock - dt);
      this.tickDefDown(dt);
      // 보스도 항상 플레이어를 바라본다 — 등 뒤 판정이 생기지 않는다
      if (!this.dying && target) this.facing = Math.sign(target.x - this.x) || this.facing || -1;
      if (this.hitFlash > 0) this.hitFlash -= dt;
      if (this.flashT > 0) {
        this.flashT -= dt;
        this.flashSpr.alpha = Math.max(0, this.flashT / 0.1) * 0.7;
        this.flashSpr.y = this.sprite.y;
        this.flashSpr.rotation = this.sprite.rotation;
      } else if (this.flashSpr) this.flashSpr.alpha = 0;

      if (this.dying) {
        const p = G.clamp(this.stateT / 1.6, 0, 1);
        this.obj.alpha = 1 - p;
        this.sprite.rotation = G.lerp(0, 0.35, p);
        this.sprite.y = 12 * p;
        this.rim.alpha = 0.34 * (1 - p);
        this.tele.alpha = 0;
        if (G.chance(0.35)) {
          this.game.fx._particle(this.x + G.rand(120, -120), this.y - G.rand(this.baseH, 40), {
            color: 0xff7a4a, size: G.rand(26, 10), vx: G.rand(60, -60), vy: -G.rand(180, 40),
            life: 0.8, additive: true,
          });
        }
        if (p >= 1) {
          this.alive = false;
          this.dead = true;
          this.tele.destroy();
          this.obj.destroy({ children: true });
        }
        return;
      }

      if (this.kbV > 1) {
        this.x = G.clamp(this.x + this.kbV * (this.kbDir || 1) * dt, 300, 1180);
        this.kbV *= Math.pow(0.002, dt);
        if (this.kbV < 3) this.kbV = 0;
      }
      /* Step 30 — 지진파는 보스 상태(예고·타격·대기)와 무관하게 자기 수명대로 나간다 */
      this._updateWave(dt, target);

      const breathe = Math.sin(this.bobT * 1.5) * 3;
      let tintFlash = 0xffffff;
      if (this.hitFlash > 0) tintFlash = 0xffd0d0;

      if (this.state === 'enter') {
        const p = G.clamp(this.stateT / 1.4, 0, 1);
        this.obj.alpha = p;
        this.obj.y = this.y + 40 * (1 - p);
        this.sprite.y = breathe;
        this.rim.y = breathe - 8;
        if (p >= 1) {
          this.state = 'idle';
          this.stateT = 0;
        }
        this.updateGroundFx(dt, 0, 1, 1 - p);
        return;
      }

      if (this.stagger > 0) {
        this.stagger -= dt;
        this.sprite.rotation = Math.sin(time * 22) * 0.05;
        this.sprite.y = breathe + 8;
        this.rim.y = this.sprite.y - 8;
        this.rim.alpha = 0.5;
        this.sprite.tint = 0x9fb8ff;
        this.tele.alpha = Math.max(0, this.tele.alpha - dt * 6);
        if (this.stagger <= 0) {
          this.sprite.tint = 0xffffff;
          this.sprite.rotation = 0;
          this.rim.alpha = 0.34;
        }
        this.updateGroundFx(dt, 0, 1.05);
        return;
      }

      this.sprite.tint = tintFlash;

      if (this.state === 'idle') {
        this._setAttackTex(false);
        this.sprite.y = breathe;
        this.rim.y = breathe - 8;
        this.rim.rotation = 0;
        this.obj.y = this.y;
        this.atkTimer -= dt;
        const want = 715;
        if (this.x > want + 10) this.x -= 24 * dt;
        this.obj.x = this.x;
        if (this.atkTimer <= 0 && this.phaseLock <= 0) {
          // 페이즈 표가 고른 패턴만 쓴다 (P1 = v5.9.0 까지의 4패턴, P2 = combo·summon 추가)
          const pool = this.phaseCfg ? this.phaseCfg.pool
            : (this.hp / this.hpMax < 0.55 ? ['slam', 'line', 'multi', 'perfect', 'summon'] : ['slam', 'line', 'multi', 'perfect']);
          // 첫 공격은 항상 장판(slam) — 등장 직후 보스 컷인이 확실히 한 번 뜬다
          const kind = this.firstAttack ? 'slam' : G.choice(pool);
          this.firstAttack = false;
          this.startAttack(kind);
          const atk = this.phaseCfg ? this.phaseCfg.atk : [2.3, 1.55];
          this.atkTimer = G.rand(atk[0], atk[1]);
        }
      } else if (this.state === 'windup') {
        this._setAttackTex(true);
        const p = G.clamp(this.stateT / this.cfg.tele, 0, 1);
        // Last 0.6s: the boss crouches, raises the weapon and fills the danger ring.
        const warnP = G.clamp((this.stateT - Math.max(0, this.cfg.tele - 0.6)) / 0.6, 0, 1);
      /* 시차를 두고 터지는 패턴(multi·rift)은 예고 도중 각자 시각에 터진다 */
      const staggerOn = (this.kind === 'multi' || this.kind === 'rift');
      if (staggerOn) {
        (this.teleTargets || []).forEach((q) => {
          if (!q.done && this.stateT >= q.at + q.dur) { q.done = true; this._burstCircle(q, target); }
        });
      }
      /* 연쇄 봉인 파동(seal)은 고리 두 개가 각자 시각에 퍼진다 */
      if (this.kind === 'seal') {
        (this.teleTargets || []).forEach((q) => {
          if (!q.done && this.stateT >= q.at + q.dur) { q.done = true; this._burstRing(q, target); }
        });
      }
      /* 봉인 사선(lane)은 예고가 끝나는 순간 줄 전체가 한 번에 잠긴다 */
      if (this.kind === 'lane') {
        (this.teleTargets || []).forEach((q) => {
          if (!q.done && this.stateT >= q.at) { q.done = true; this._burstLane(q, target); }
        });
      }
        this._drawTelegraph(warnP, 0xff3851);
        this.sprite.rotation = -0.05 - 0.16 * warnP;
        this.sprite.y = breathe + 11 * warnP - 8 * Math.sin(p * Math.PI);
        this.rim.y = this.sprite.y - 8;
        this.rim.rotation = this.sprite.rotation;
        this.aura.alpha = 0.18 + 0.25 * p;
        if (p >= 1) {
          this.state = 'strike';
          this.stateT = 0;
          this._strike(target);
        }
      } else if (this.state === 'strike') {
        this.tele.alpha = Math.max(0, this.tele.alpha - dt * 5);
        if (this.kind === 'line' && this.stateT < 0.34) {
          const sp = 1650 * (1 - this.stateT / 0.34);
          this.x = G.clamp(this.x + Math.cos(this.lineDir) * sp * dt, 150, 1090);
          this.y = G.clamp(this.y + Math.sin(this.lineDir) * sp * dt * 0.5, 516, 664);
          this.obj.x = this.x; this.obj.y = this.y; this.obj.zIndex = this.y;
          if (G.chance(0.8)) {
            this.game.fx._particle(this.x + G.rand(40, -40), this.y - G.rand(this.baseH * 0.7, 40), {
              color: 0xff5566, size: G.rand(22, 8), vx: G.rand(-40, -160), vy: G.rand(20, -40),
              life: 0.4, additive: true,
            });
          }
        }
        this.sprite.rotation = G.lerp(this.sprite.rotation, 0.06, 0.3);
        this.sprite.y = breathe + 10;
        this.rim.y = this.sprite.y - 8;
        this.rim.rotation = this.sprite.rotation;
        if (this.stateT > 0.45) {
          this.state = 'idle';
          this.aura.alpha = 0.18;
          this.sprite.rotation = 0;
          this._setAttackTex(false);
          // 2페이즈는 일정 확률로 곧바로 이어 친다 (연속 패턴)
          if (this.phaseCfg && this.phaseCfg.chain && G.chance(this.phaseCfg.chain)) {
            this.atkTimer = Math.min(this.atkTimer, 0.42);
          }
        }
      }
      this.obj.x = this.x;
      this.obj.zIndex = this.y;
      const bsd = (!this.rig && G.Assets.sd && G.Assets.sd.boss_sd) ? G.Assets.sd.boss_sd : null;
      if (bsd) {
        this.sprite.texture = bsd.texture;
        this.sprite.anchor.set(bsd.ax, bsd.ay);
        this.sprite.scale.set(382 / (bsd.bodyH || bsd.h));
        this.rim.visible = false;
        this.flashSpr.visible = false;
      }
      this.updateGroundFx(dt, 0, 1, 0);
    }

    /* multi 패턴: 원 하나가 예고를 마치면 그 자리에서 터진다 */
    _burstCircle(q, target) {
      const g = this.game;
      g.fx.shockRing(q.x, q.y, this.cfg.color, q.r * 1.5, 0.4);
      g.fx.sparkBurst(q.x, q.y - 20, this.kind === 'rift' ? 0x9fe8ff : 0xff8a7a, 18, 460);
      g.fx.debris(q.x, q.y + 4, 6, this.kind === 'rift' ? 0x7fd0e8 : 0xffb0a0, 0.9);
      g.scene.shake(9, 0.24);
      G.Sfx.hit(true);
      const on = Boss.insideEllipse(target.x, target.y, q.x, q.y, q.r) && target.z <= 40;
      if (this.burstLog) {
        this.burstLog.push({ kind: this.kind, x: Math.round(q.x), y: Math.round(q.y), r: q.r,
          hit: !!on, z: +target.z.toFixed(1), t: +this.game.time.toFixed(2) });
        if (this.burstLog.length > 40) this.burstLog.shift();
      }
      if (on) g.damageHero(this.cfg.dmg, q.x);
    }

    /* 연쇄 봉인 파동 — 보스를 중심으로 퍼지는 타원 고리. 고리 두께(band) 안에 있으면 맞고,
       공중(z>40)이면 고리 위를 넘어간다. 그린 고리와 판정 반경이 같다(가로 r · 세로 0.4r). */
    _burstRing(q, target) {
      const g = this.game;
      const d = Math.hypot(target.x - q.x, (target.y - q.y) / 0.4);
      const on = Math.abs(d - q.r) <= q.band && target.z <= 40;
      g.fx.ring(q.x, q.y - 6, this.cfg.color, q.r, 0.5, Math.max(9, q.band * 0.34), 0.4);
      g.fx.shockRing(q.x, q.y - 6, this.cfg.color, q.r * 0.98, 0.55);
      g.fx.sparkBurst(q.x, q.y - 14, 0x9fe8ff, 20, 520);
      g.scene.shake(11, 0.3);
      G.Sfx.magic();
      if (this.ringLog) {
        this.ringLog.push({ kind: 'seal', r: q.r, band: q.band, d: +d.toFixed(1), hit: !!on,
          z: +target.z.toFixed(1), t: +this.game.time.toFixed(2) });
        if (this.ringLog.length > 40) this.ringLog.shift();
      }
      if (on) g.damageHero(this.cfg.dmg, q.x);
    }

    /* 봉인 사선 — 내가 서 있는 깊이 줄 전체가 한 번에 잠긴다. 다른 줄(W/S)이나 공중이면 안전하다. */
    _burstLane(q, target) {
      const g = this.game;
      const on = Math.abs(target.y - q.y) <= q.half && target.z <= 40;
      g.fx.shockRing(q.x, q.y, this.cfg.color, 380, 0.45);
      g.fx.speedLines(q.x, q.y - 40, 1, 8, 1.6);
      g.fx.speedLines(q.x, q.y - 40, -1, 8, 1.6);
      g.fx.sparkBurst(q.x, q.y - 10, 0x9fe8ff, 22, 560);
      g.scene.shake(13, 0.34, { dirY: 0.4 });
      G.Sfx.hit(true);
      if (this.ringLog) {
        this.ringLog.push({ kind: 'lane', lane: Math.round(q.y), half: q.half,
          dy: +Math.abs(target.y - q.y).toFixed(1), hit: !!on,
          z: +target.z.toFixed(1), t: +this.game.time.toFixed(2) });
        if (this.ringLog.length > 40) this.ringLog.shift();
      }
      if (on) g.damageHero(this.cfg.dmg, q.x);
    }

    /* 바닥 장판은 타원이다: 가로 r, 세로 0.4r — 그린 모양과 판정이 같아야 한다 */
    static insideEllipse(px, py, qx, qy, r) {
      return Math.hypot(px - qx, (py - qy) / 0.4) < r;
    }

    /* ================= Step 30 — 발구르기 지진파 =================
     * 내리찍는 순간 보스 발밑에서 시작해 좌우로 동시에 퍼진다(속도 1500px/s, 도달 1120px).
     *  · 판정: 앞머리에서 ±band(≈96px · 페이즈 배율) 안 + 땅위(z<=40). 공중(z>40)이면 넘어간다.
     *  · 파도 아트는 앞머리 위치의 두 배 폭으로 그려 양 끝 봉우리가 실제 피해 위치와 맞는다.
     */
    _startWave(target) {
      const g = this.game, cfg = this.cfg || {};
      const speed = cfg.speed || 1500;
      const reach = cfg.reach || 1120;
      this.wave = {
        x0: this.x, y0: this.y, t: 0, R: 0, hit: false,
        speed, reach, band: Math.max(44, cfg.radius * 0.9),
        dmg: cfg.dmg || 40, life: +(reach / speed + 0.10).toFixed(3),
      };
      const s = this._waveArt();
      const tex = G.Assets.tex ? G.Assets.tex.uiStompWave : null;
      if (tex) s.texture = tex;
      s.visible = true;
      s.x = this.x; s.y = this.y + 8;
      s.width = 220; s.height = 220 * 0.245;
      s.alpha = 1;
      g.scene.shake(18, 0.5, { dirY: 0.55 });
      g.fx.debris(this.x, this.y, 14, 0xffc98a, 1.4);
      g.fx.sparkBurst(this.x, this.y - 8, 0xffd27a, 26, 640, Math.PI);
      G.Sfx.hit(true);
      if (this.waveLog) {
        this.waveLog.push({ kind: 'stomp', x0: Math.round(this.x), y0: Math.round(this.y),
          band: Math.round(this.wave.band), dmg: this.wave.dmg,
          t: +g.time.toFixed(2), start: true });
        if (this.waveLog.length > 40) this.waveLog.shift();
      }
    }

    _updateWave(dt, target) {
      const g = this.game, w = this.wave;
      // 파도가 끝난 뒤 바닥 잔광은 서서히 사라진다
      if (!w) {
        if (this.stompGlow && this.stompGlow.visible) {
          this.glowT -= dt;
          this.stompGlow.alpha = Math.max(0, this.glowT / 0.7) * 0.85;
          if (this.glowT <= 0) this.stompGlow.visible = false;
        }
        return;
      }
      w.t += dt;
      w.R = Math.min(w.reach, w.t * w.speed);
      const s = this.waveArt;
      if (s) {
        const wid = Math.max(180, w.R * 2 + 160);
        s.width = wid;
        s.height = wid * 0.245;
        s.x = w.x0; s.y = w.y0 + 8;
        s.alpha = Math.min(1, 0.55 + w.t * 3);
      }
      if (target) {
        /* 검증용 — 앞머리가 내 x 를 지나간 순간의 높이(z)를 남긴다(점프 회피 확인) */
        const dxp = Math.abs(target.x - w.x0);
        if (!w.passed && w.R >= dxp) {
          w.passed = true;
          if (this.waveLog) {
            this.waveLog.push({ kind: 'stomp', pass: true, R: Math.round(w.R), x0: Math.round(w.x0),
              dx: Math.round(dxp), z: +target.z.toFixed(1), t: +g.time.toFixed(2) });
            if (this.waveLog.length > 40) this.waveLog.shift();
          }
        }
      }
      if (!w.hit && target && target.z <= 40) {
        const dx = Math.abs(target.x - w.x0);
        if (dx >= w.R - w.band && dx <= w.R + w.band) {
          w.hit = true;
          if (this.waveLog) {
            this.waveLog.push({ kind: 'stomp', R: Math.round(w.R), x0: Math.round(w.x0), dx: Math.round(dx),
              dy: Math.round(Math.abs(target.y - w.y0)), z: +target.z.toFixed(1), hit: true, t: +g.time.toFixed(2) });
            if (this.waveLog.length > 40) this.waveLog.shift();
          }
          g.damageHero(w.dmg, w.x0 + (target.x >= w.x0 ? 1 : -1) * w.R);
        }
      }
      if (w.t >= w.life) {
        this.wave = null;
        if (s) s.visible = false;
        if (this.waveLog) {
          this.waveLog.push({ kind: 'stomp', end: true, R: Math.round(w.reach),
            hitDone: !!w.hit,
            t: +g.time.toFixed(2) });
          if (this.waveLog.length > 40) this.waveLog.shift();
        }
        const gl = this._glowArt();
        const gtex = G.Assets.tex ? G.Assets.tex.uiStompGlow : null;
        if (gtex) {
          gl.texture = gtex;
          gl.x = w.x0; gl.y = w.y0 + 8;
          gl.width = 1280; gl.height = 1280 * 0.10;
          gl.alpha = 0.85; gl.visible = true;
          this.glowT = 0.7;
        }
      }
    }

    _strike(target) {
      const kind = this.kind;
      if (this.cueArt) this.cueArt.visible = false;
      /* 4스테이지 전용 패턴은 예고 도중 각자 시각에 이미 터졌다 — 마지막 순간에 한 번 더 때리지 않는다 */
      if (kind === 'rift' || kind === 'seal' || kind === 'lane') return;
      /* 발구르기 — 내리찍는 순간부터 지진파가 퍼진다(판정은 _updateWave 가 프레임마다 본다) */
      if (kind === 'stomp') { this._startWave(target); return; }
      const q0 = this.teleTarget || { x: this.teleX, y: this.y, r: this.cfg.radius };
      const dist = Boss.insideEllipse(target.x, target.y, q0.x, q0.y, this.cfg.radius) ? 0 : 1e9;
      const airborne = target.z > 40;
      const lineHit = this.kind === 'line' && this.teleTarget && (() => {
        const a = this.teleTarget.angle, dx = target.x-this.x, dy=target.y-this.y;
        const along=dx*Math.cos(a)+dy*Math.sin(a), across=Math.abs(-dx*Math.sin(a)+dy*Math.cos(a));
        return along>=0 && along<=900 && across<=60;
      })();
      const multiHit = this.kind === 'multi' && this.teleTargets.some((q) => Boss.insideEllipse(target.x, target.y, q.x, q.y, q.r));
      const groundHit = this.kind === 'multi' ? false : this.kind === 'line' ? lineHit : dist < this.cfg.radius;
      if (kind !== 'summon') {
        if (kind !== 'multi' || !this._multiFxFired) {
          this.game.fx.shockRing(this.kind === 'line' ? this.x : this.x - 40, this.y - 6, this.cfg.color, this.cfg.radius, 0.55);
          this.game.scene.shake(kind === 'perfect' ? 16 : 12, 0.4);
        }
        this.game.fx.sparkBurst(this.x - 120, this.y - 20, this.cfg.color, 26, 620, Math.PI);
        this.game.fx.debris(this.x - 60, this.y, 8, 0xff9a7a, 1.1);
        G.Sfx.hit(true);
        if (groundHit && !airborne && kind !== 'perfect') this.game.damageHero(this.cfg.dmg, this.x);
        if (kind === 'perfect') {
          if (this.game.perfectCounter) {
            this.stagger = 2.2;
            this.game.onPerfectCounter(this);
          } else if (dist < this.cfg.radius
            && G.inFront(this.x, target.x, this.facing || -1, this.cfg.radius * 1.4, 36)
            && G.inLane(target.y, this.y, G.LANE.enemy + 6)) {
            // 암흑의 심판도 정면·깊이 레인 안에서만 꽂힌다 (뒤로 돌면 벗어난다)
            this.game.damageHero(this.cfg.dmg, this.x);
          }
        }
        this.game.perfectCounter = false;
        if (kind === 'combo') {
          for (let i = 1; i <= 2; i++) {
            this.game.after(i * 0.19, () => {
              // Step 31 — 예약 콜백이 늦게 돌 때 보스가 이미 상태를 비웠으면(cfg null) 조용히 끝낸다
              if (this.dying || !this.cfg) return;
              this.game.fx.slash(this.x - 120, this.y - 160 + i * 30, {
                radius: 220, spread: 2.2, angle: Math.PI + 0.4 * i, width: 16,
                color: 0xffb03a, color2: 0xffd166, edge: 0xfff3c4, dur: 0.24,
              });
              // 이어 치는 두 번째·세 번째 타격도 정면·깊이 레인 안에서만 꽂힌다 (2.5D 사각 링 규칙)
              if (G.inFront(this.x, target.x, this.facing || -1, this.cfg.radius, 36)
                && G.inLane(target.y, this.y, G.LANE.enemy + 6)
                && Math.hypot(target.x - this.x, target.y - this.y) < this.cfg.radius
                && target.z <= 40) {
                this.game.damageHero(this.cfg.dmg * 0.6, this.x);
              }
              this.game.scene.shake(8, 0.2);
            });
          }
        }
      }
    }
  }

  G.Hero = Hero;
  G.Enemy = Enemy;
  G.Boss = Boss;
  G.LiaSummon = LiaSummon;
  G.GROUND_Y = GROUND_Y;
})();
