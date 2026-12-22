/* game.js — 《마지막 성문의 수호자》 2D WebGL 포트 (webgl-v0.1 · 1단계 최소 이식)
 *
 * 본편(projects/guardian/battle_v2_sd → 라이브 v5.35.1-build746)의 핵심 전투 루프를
 * 그대로 옮긴다: 2.5D 사각 링 판정 · 3연타(모캡 프레임 데이터) · K 성문의 참격 ·
 * L 성광 폭쇄(도약→강타·줌인·슬로우) · Shift 회피(무적·잔상) · R 리아 성광 협공 ·
 * Q 물약 · P 일시정지 · T 오토 3모드 · 웨이브 4 → 보스 아르카논(P1/P2).
 * 렌더링은 PixiJS 없이 gl.js(WebGL2)로, HUD 는 hud.js 가 캔버스 안에 직접 그린다.
 */
(function () {
  const G = window.G = window.G || {};
  const W = 1280, H = 720, GROUND_Y = 588, TAU = Math.PI * 2;
  G.GROUND_Y = GROUND_Y;
  const clamp = G.clamp, lerp = G.lerp, rand = G.rand, chance = G.chance, choice = G.choice, dist = G.dist;
  const rgb = G.fx_rgb;
  const AUTO_CYCLE = ['manual', 'counter', 'full'];

  /* ============================================================
   * 자산 목록 (GL 텍스처 이름 → 파일)
   * ============================================================ */
  const IMAGES = {
    bg: 'assets/bg_gate.webp',
    hpFrame: 'assets/ui/hp_bar_frame_b.webp',
    bossEmpty1: 'assets/ui/hp-empty-1.webp',
    bossEmpty2: 'assets/ui/hp-empty-2.webp',
    bossEmpty3: 'assets/ui/hp-empty-3.webp',
    bossFillRed: 'assets/ui/boss_hp_bar_fill_red.webp',
    bossWarn: 'assets/ui/boss_hp_bar_warning_slashes.webp',
    btnAttack: 'assets/ui/attack_btn_normal.webp',
    btnSkillReady: 'assets/ui/skill_btn_kail_slash_ready.webp',
    btnSkillCd: 'assets/ui/skill_btn_kail_slash_cooldown.webp',
    btnDodgeReady: 'assets/ui/dodge_btn_ready.webp',
    btnDodgeCd: 'assets/ui/dodge_btn_cooldown.webp',
    btnJump: 'assets/ui/jump_btn_normal.webp',
    btnAutoOn: 'assets/ui/auto_btn_on.webp',
    btnAutoOff: 'assets/ui/auto_btn_off.webp',
    rewardWin: 'assets/ui/reward_window_claim.webp',
    rewardWinDone: 'assets/ui/reward_window_claimed.webp',
    portraitKael: 'assets/rig/portrait/kael_basic.webp',
    portraitLia: 'assets/rig/portrait/lia_basic.webp',
    portraitBoss: 'assets/rig/portrait/arcanon.webp',
  };
  const RIGS = {
    kael_basic: { body: 'assets/rig/kael_basic/body.webp', mesh: 'assets/rig/kael_basic/mesh.json' },
    lia_basic: { body: 'assets/rig/lia_basic/body.webp', mesh: 'assets/rig/lia_basic/mesh.json' },
    scout: { body: 'assets/rig/scout/body.webp', mesh: 'assets/rig/scout/mesh.json', weapon: 'assets/rig/scout/weapon.webp' },
    elite: { body: 'assets/rig/elite/body.webp', mesh: 'assets/rig/elite/mesh.json', weapon: 'assets/rig/elite/weapon.webp' },
    arcanon: { body: 'assets/rig/arcanon/body.webp', mesh: 'assets/rig/arcanon/mesh.json', weapon: 'assets/rig/arcanon/weapon.webp' },
  };
  const A = G.A = { img: {}, tex: {}, rigDef: {}, bodyTex: {}, weaponTex: {}, ready: false };

  function loadImage(url) {
    return new Promise((res, rej) => {
      const im = new Image();
      im.onload = () => res(im);
      im.onerror = () => rej(new Error('image ' + url));
      im.src = url;
    });
  }

  G.loadAssets = async function (glr, onProgress) {
    const entries = Object.entries(IMAGES);
    let done = 0;
    const total = entries.length + Object.keys(RIGS).length + 1;
    const tick = () => { done++; if (onProgress) onProgress(done / total); };
    await Promise.all(entries.map(async ([k, path]) => {
      const im = await loadImage(path);
      A.tex[k] = glr.registerTex(k, glr.makeTex(im));
      A.tex[k].name = k;
      tick();
    }));
    await Promise.all(Object.entries(RIGS).map(async ([k, r]) => {
      const res = await fetch(r.mesh, { cache: 'no-cache' });
      const def = await res.json();
      def.bodyH = def.h; def.name = k;
      const bodyIm = await loadImage(r.body);
      A.bodyTex[k] = glr.registerTex('body_' + k, glr.makeTex(bodyIm));
      if (def.weapon && def.weapon.file) {
        try {
          const wp = await loadImage(r.weapon || def.weapon.file);
          A.weaponTex[k] = glr.registerTex('weapon_' + k, glr.makeTex(wp));
        } catch (e) { A.weaponTex[k] = null; }
      }
      A.rigDef[k] = def;
      tick();
    }));
    tick();
    A.ready = true;
    return A;
  };

  /* ============================================================
   * 프레임 데이터 (본편 actors.js 그대로)
   * ============================================================ */
  const F = (n) => n / 60;
  const COMBO = [
    { anim: 'atk1', label: '찌르기', total: 16, startup: 7, active: [7, 9], recovery: [10, 15], hitstop: 3, hitstun: 12, cancelFrom: 10,
      box: { id: 1, x: 56, y: -300, w: 236, h: 168, lane: 40 },
      wind: F(3), dur: F(16), hit: F(8), reach: 292, dmg: 1.00, radius: 132, spread: 0.34, ang: 0.0, lunge: 40, advance: 18 },
    { anim: 'atk2', label: '올려베기', total: 18, startup: 9, active: [9, 11], recovery: [12, 17], hitstop: 4, hitstun: 14, cancelFrom: 11,
      box: { id: 1, x: 40, y: -340, w: 262, h: 320, lane: 46 },
      wind: F(3), dur: F(18), hit: F(10), reach: 262, dmg: 1.12, radius: 138, spread: 1.24, ang: 0.26, lunge: 42, advance: 20 },
    { anim: 'atk3', label: '내려찍기', total: 26, startup: 13, active: [13, 15], recovery: [16, 25], hitstop: 6, hitstun: 24, cancelFrom: null,
      box: { id: 1, x: 30, y: -360, w: 290, h: 350, lane: 48 },
      wind: F(5), dur: F(26), hit: F(14), reach: 280, dmg: 1.85, radius: 172, spread: 1.52, ang: -0.08, lunge: 62, advance: 30 },
  ];
  const PATTERN = {
    slam: { tele: 1.1, color: 0xff3355, dmg: 50, radius: 230, shape: 'ellipse' },
    line: { tele: 0.9, color: 0xff3355, dmg: 46, radius: 120, shape: 'line' },
    multi: { tele: 1.5, color: 0xff3355, dmg: 32, radius: 140, shape: 'ellipse' },
    combo: { tele: 0.95, color: 0xffcc33, dmg: 34, radius: 230, shape: 'ellipse' },
    perfect: { tele: 1.5, color: 0xffffff, dmg: 105, radius: 230, shape: 'ellipse' },
    summon: { tele: 1.15, color: 0xa855f7, dmg: 0, radius: 0, shape: 'none' },
    stomp: { tele: 1.55, color: 0xffc75a, dmg: 40, radius: 96, shape: 'wave', speed: 1500, reach: 1120 },
  };

  /* ============================================================
   * Hero (카엘)
   * ============================================================ */
  class Hero {
    constructor(game) {
      this.game = game;
      this.char = G.CHARS.kael;
      this.x = 460; this.y = GROUND_Y; this.z = 0; this.vz = 0; this.jumpAttack = false; this.landT = 0;
      this.bodyPx = Math.round(this.char.bodyPx * 0.8);     // 266 — 적(186·250)과 체감 비율 유지
      this.hpMax = this.char.hpMax; this.hp = this.hpMax;
      this.mpMax = 100; this.mp = 100;
      this.atk = this.char.atk;
      this.state = 'idle'; this.stateT = 0; this.bobT = rand(6); this.idleT = 0;
      this.facing = 1; this.lean = 0;
      this.comboStep = 0;
      this.invuln = 0; this.dodgeCD = 0; this.hurtT = 0;
      this.vx = 0; this.vy = 0; this.stride = 0; this.stepPhase = 0; this.moveSpeed = 0;
      this.dodgeDir = 1; this.dodgeFrom = this.x; this.dodgeY = GROUND_Y; this.dodgeYDir = 0; this.dodgeDist = 172; this.dashing = false;
      this.atkIdx = 0; this.atkCfg = null; this.hitDone = false; this.atkAir = false;
      this.ultLunge = null;
      this.ghostIdx = 0; this._ultGhost = 0; this._ultSlamGhost = 0; this._castGhost = 0;
      this.mainArm = this.char.mainArm;
      this.rig = new G.Rig(A.rigDef.kael_basic, { artFacing: 1, mainArm: this.mainArm });
      this.rig.setBodyPx(this.bodyPx);
      this.rig.setState('idle', 0, {});
    }
    get centerY() { return this.y - this.z - this.bodyPx * 0.52; }
    get bodyTop() { return this.y - this.z - this.bodyPx; }

    move(vx, vy, dt) {
      if (this.state === 'dodge' || this.state === 'dead') return;
      const k = (this.state === 'attack' || this.state === 'cast' ? 0.4 : 1) * (this.z > 0 ? 0.8 : 1);
      const accel = 2600 * dt, brake = 3200 * dt;
      this.vx = approach(this.vx, vx, vx === 0 ? brake : accel);
      this.vy = approach(this.vy, vy, vy === 0 ? brake : accel * 0.8);
      this.moveSpeed = Math.abs(this.vx);
      this.x = clamp(this.x + this.vx * k * dt, 120, 1040);
      this.y = clamp(this.y + this.vy * k * dt, 492, 664);
      if (vx !== 0 && Math.abs(vx) > 24 && this.state !== 'cast' && this.state !== 'ult') this.facing = vx >= 0 ? 1 : -1;
      const speed = Math.hypot(this.vx, this.vy * 0.6);
      if (speed > 16) {
        if (this.state !== 'attack' && this.state !== 'cast') this.state = 'move';
        const targetLean = clamp(this.vx / 300, -1, 1) * 0.085 + clamp(this.vy / 300, -1, 1) * 0.02;
        this.lean = lerp(this.lean, targetLean, 1 - Math.pow(0.0015, dt));
      } else {
        this.lean = lerp(this.lean, 0, 1 - Math.pow(0.0005, dt));
        if (this.state === 'move') this.state = 'idle';
      }
    }

    attack(step) {
      if (this.state === 'attack' || this.state === 'dead' || this.state === 'dodge') return false;
      const idx = step === undefined ? this.comboStep % 3 : step % 3;
      this.atkIdx = idx;
      this.comboStep = (idx + 1) % 3;
      this.state = 'attack'; this.stateT = 0; this.hitDone = false;
      const base = COMBO[idx];
      const own = this.char.combo[idx];
      this.atkCfg = Object.assign({}, base, own);
      const col = this.char.colors;
      this.atkCfg.c1 = col.slash; this.atkCfg.c2 = col.slash2; this.atkCfg.edge = col.edge;
      if (this.z > 0) this.jumpAttack = true;
      this.atkAir = this.z > 12;
      const au = G.Audio;
      if (au) { au.play('slash', 1 + idx * 0.09); if (chance(0.5)) au.voice('kael_atk', 0.7); }
      return true;
    }

    cast() {
      if (this.state === 'dead' || this.state === 'dodge') return false;
      this.state = 'cast'; this.stateT = 0; this._castGhost = 0;
      return true;
    }

    dodge() {
      if (this.state === 'dead' || this.dodgeCD > 0) return false;
      this.state = 'dodge'; this.stateT = 0;
      this.dodgeCD = 1.85; this.invuln = 0.40;
      this.dodgeDir = this.facing;
      this.dodgeY = this.y; this.dodgeYDir = Math.sign(this.vy || 0);
      this.dodgeFrom = this.x; this.dodgeDist = 172; this._ghostIdx = 0; this.dashing = true;
      this.game.fx.dust(this.x, this.y, -Math.sign(this.facing), 1.1);
      if (G.Audio) G.Audio.play('slash', 0.72);
      return true;
    }

    jump() {
      if (this.state === 'dead' || this.z > 0 || this.vz > 0) return false;
      this.z = 0.1; this.vz = 980; this.jumpAttack = false;
      this.game.fx.dust(this.x, this.y, this.facing, 1.1);
      return true;
    }

    ghost(tint, alpha, life) {
      const g = this.rig.snapshot();
      return this.game.fx.ghost(g, this.rig, A.bodyTex.kael_basic, this.x, this.y, this.z, { tint: tint == null ? 0x9fd6ff : tint, alpha: alpha == null ? 0.42 : alpha, life: life || 0.26, weaponTex: A.weaponTex.kael_basic || null });
    }

    hurt(amount) {
      if (this.invuln > 0 || this.state === 'dead') return false;
      this.hp = Math.max(0, this.hp - amount);
      this.hurtT = 0.30; this.invuln = 0.5;
      this.game.fx.damage(this.x + rand(20, -20), this.bodyTop + this.bodyPx * 0.35, amount, { color: 0xff6b7a, size: 34 });
      this.game.fx.sparkBurst(this.x, this.centerY, 0xff5566, 10, 320);
      this.game.fx.hitSpark(this.x, this.centerY, 0xff9aa8, 0.8, 0.2);
      this.rig.hitFlash(0xffb3b3);
      if (this.hp <= 0) { this.state = 'dead'; this.stateT = 0; }
      return true;
    }

    update(dt) {
      this.bobT += dt; this.idleT += dt;
      if (this.invuln > 0) this.invuln -= dt;
      if (this.dodgeCD > 0) this.dodgeCD -= dt;
      if (this.hurtT > 0) this.hurtT -= dt;

      if (this.z > 0 || this.vz > 0) {
        this.z = Math.max(0, this.z + this.vz * dt - 1300 * dt * dt);
        this.vz -= 2600 * dt;
        if (this.z === 0) {
          this.vz = 0; this.landT = 0.16;
          this.game.fx.dust(this.x, this.y, this.facing, 1.8);
          if (this.jumpAttack) {
            this.game.fx.shockRing(this.x, this.y - 4, 0x8fd6ff, 180, 0.4);
            this.game.fx.sparkBurst(this.x, this.y - 25, 0xc8e9ff, 22, 400);
            this.jumpAttack = false;
          }
        }
      }
      this.stateT += dt;

      if (this.state === 'attack') {
        const a = this.atkCfg;
        const p = clamp(this.stateT / a.dur, 0, 1);
        if (!this.hitDone && this.stateT >= a.hit) {
          this.hitDone = true;
          this.game.heroStrike(this, a, this.atkIdx || 0);
        }
        if (p >= 1) this.state = 'idle';
      } else if (this.state === 'cast') {
        const p = clamp(this.stateT / 0.62, 0, 1);
        if (this._castGhost === 0 && p >= 0.56) { this._castGhost = 1; this.ghost(0xbfe4ff, 0.34, 0.22); }
        if (this._castGhost === 1 && p >= 0.70) { this._castGhost = 2; this.ghost(0x9fd6ff, 0.22, 0.20); }
        if (p >= 1) this.state = 'idle';
      } else if (this.state === 'ult') {
        const ULT_DUR = 1.35;
        if (this.stateT > ULT_DUR) { this.state = 'idle'; this.ultLunge = null; }
        const up = clamp(this.stateT / ULT_DUR, 0, 1);
        if (this.ultLunge) {
          const L = this.ultLunge;
          const q = clamp((this.stateT - L.t0) / Math.max(0.001, L.t1 - L.t0), 0, 1);
          this.x = clamp(lerp(L.from, L.to, G.easeInOutQuad(q)), 120, 1040);
        }
        const GH = [0.20, 0.29, 0.37, 0.44];
        if (this._ultGhost < GH.length && up >= GH[this._ultGhost]) {
          this._ultGhost++;
          this.ghost(0xd8c8ff, 0.34 - this._ultGhost * 0.05, 0.24);
        }
        if (up >= 0.455 && !this._ultSlamGhost) { this._ultSlamGhost = 1; this.ghost(0xbfe4ff, 0.30, 0.20); }
        if (up < 0.1) { this._ultGhost = 0; this._ultSlamGhost = 0; }
      } else if (this.state === 'dodge') {
        const p = clamp(this.stateT / 0.30, 0, 1);
        const e = G.easeOutCubic(p);
        if (this.dashing) {
          const from = this.dodgeFrom == null ? this.x : this.dodgeFrom;
          this.x = clamp(from - this.dodgeDir * this.dodgeDist * e, 120, 1040);
        }
        this.y = clamp(this.dodgeY + this.dodgeYDir * 95 * e, 492, 664);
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
          if (this.dashing) this.x = clamp(this.dodgeFrom - this.dodgeDir * this.dodgeDist, 120, 1040);
          this.y = clamp(this.dodgeY + this.dodgeYDir * 95, 492, 664);
          this.dashing = false;
        }
      } else if (this.state === 'dead') {
        const p = clamp(this.stateT / 0.9, 0, 1);
        this.facing = this.facing || 1;
      } else if (this.state === 'move') {
        const speed = Math.hypot(this.vx, this.vy * 0.6);
        this.stepPhase = (this.stepPhase + (speed * dt) / 26) % TAU;
        this.lean = this.lean;
        this.stride += speed * dt;
        if (this.stride > 130) {
          this.stride = 0;
          if (chance(0.35)) this.game.fx.dust(this.x - 10 * this.facing, this.y, this.facing, 0.5);
        }
      }
      if (this.landT > 0) this.landT = Math.max(0, this.landT - dt);
      this.mp = Math.min(this.mpMax, this.mp + dt * 7.5);
      this._driveRig(dt);
    }

    _driveRig(dt) {
      const r = this.rig;
      let st = 'idle', p = 0;
      const cfg = { mainArm: this.mainArm };
      if (this.hurtT > 0 && this.state !== 'attack' && this.state !== 'dodge' && this.state !== 'dead') {
        st = 'hurt'; p = 1 - this.hurtT / 0.30;
      } else if (this.state === 'attack') {
        st = this.atkAir ? 'airAtk' : 'atk' + ((this.atkIdx || 0) + 1);
        p = clamp(this.stateT / this.atkCfg.dur, 0, 1);
        cfg.air = !!this.atkAir; cfg.combo = this.atkIdx || 0;
      } else if (this.state === 'cast') {
        st = 'cast'; p = clamp(this.stateT / 0.62, 0, 1);
      } else if (this.state === 'dodge') {
        st = 'dodge'; p = clamp(this.stateT / 0.30, 0, 1);
      } else if (this.state === 'ult') {
        st = 'ult'; p = clamp(this.stateT / 1.35, 0, 1);
      } else if (this.state === 'dead') {
        st = 'dead'; p = clamp(this.stateT / 0.9, 0, 1);
      } else if (this.z > 0 || this.vz > 0) {
        st = 'jump'; p = clamp(this.z / 190, 0, 1);
      } else if (this.landT > 0) {
        st = 'land'; p = 1 - this.landT / 0.16;
      } else if (this.state === 'move') {
        st = 'move';
        const sp = Math.hypot(this.vx, this.vy * 0.6);
        cfg.stepPhase = this.stepPhase; cfg.speed = sp;
      }
      r.setFacing(this.facing);
      r.setState(st, p, cfg);
      r.update(dt);
      if (this.hurtT > 0.1) r.hitFlash(0xffc0c8);
    }
  }

  function approach(cur, target, step) {
    if (cur < target) return Math.min(target, cur + step);
    if (cur > target) return Math.max(target, cur - step);
    return target;
  }

  /* ============================================================
   * Enemy (척후병 / 정예 기사)
   * ============================================================ */
  class Enemy {
    constructor(game, o) {
      this.game = game;
      this.variant = o.variant || 'scout';
      this.cfg = G.CHARS.enemies[this.variant] || G.CHARS.enemies.scout;
      this.hpMax = Math.max(1, Math.round((o.hp || 190) * this.cfg.hpMul));
      this.hp = this.hpMax;
      this.atk = o.atk || 14;
      this.x = o.x; this.y = o.y;
      this.facing = o.facing || -1;
      this.speed = (o.speed || rand(190, 148)) * this.cfg.speedMul;
      this.stopDist = o.stopDist || (this.variant === 'elite' ? 190 : 172);
      this.lv = o.lv || 2;
      this.baseH = this.cfg.bodyPx || 186;
      this.state = 'spawn'; this.stateT = 0; this.bobT = rand(4);
      this.alive = true; this.dying = false; this.dead = false;
      this.kbV = 0; this.kbDir = 1;
      this.windupDur = this.cfg.windup || 0.52;
      this.rest = this.cfg.rest || 0.7;
      this.walkT = 0; this.stunT = 0; this.hitFlash = 0; this.flashT = 0; this.contactPulse = 0;
      this.stepPhase = 0;
      this.atkDir = this.facing; this.atkY = this.y;
      this.rig = new G.Rig(A.rigDef[this.cfg.rig], { artFacing: 1, mainArm: 'far' });
      this.rig.setBodyPx(this.baseH);
      this.rig.setState('spawn', 0, {});
      this.game.fx.ring(this.x, this.y - 10, this.cfg.halo, 90, 0.5, 4, 0.4);
      this.game.fx.sparkBurst(this.x, this.y - 60, this.cfg.halo, 12, 260);
    }
    get centerY() { return this.y - this.baseH * 0.55; }
    knockback(power, dir) { this.kbV = Math.max(this.kbV, power); this.kbDir = dir >= 0 ? 1 : -1; }
    stun(sec) {
      if (this.dying || !this.alive) return;
      this.stunT = Math.max(this.stunT, sec);
      if (this.state === 'windup' || this.state === 'strike') { this.state = 'recover'; this.stateT = 0; }
    }
    takeDamage(amount, opts = {}) {
      if (this.dying || !this.alive) return;
      this.hp -= amount;
      this.hitFlash = 0.18; this.flashT = 0.22;
      this.game.fx.sparkBurst(this.x, this.centerY, opts.color || 0xffd9a0, opts.crit ? 16 : 10, opts.crit ? 460 : 320);
      this.game.fx.hitSpark(this.x + rand(20, -20), this.centerY, opts.crit ? 0xfff0b0 : 0xdff0ff, opts.crit ? 1.1 : 0.75, 0.2);
      this.game.fx.damage(this.x, this.centerY - 30, amount, { crit: opts.crit });
      if (opts.knock) this.knockback(opts.knock * 1.2, opts.dir === undefined ? 1 : opts.dir);
      if (opts.stun) this.stun(opts.stun);
      if (this.hp <= 0) this.die();
    }
    die() {
      if (this.dying) return;
      this.dying = true; this.state = 'dying'; this.stateT = 0;
      this.game.onEnemyKilled(this);
      this.game.fx.sparkBurst(this.x, this.centerY, 0xb98bff, 18, 380);
      this.game.fx.ring(this.x, this.y - 30, 0x8a5bff, 110, 0.45, 3, 0.5);
      this.game.fx.debris(this.x, this.y - 20, 6, 0xb98bff, 0.8);
    }
    update(dt, time, target) {
      if (this.dead) return;
      this.stateT += dt; this.bobT += dt;
      if (this.hitFlash > 0) this.hitFlash -= dt;
      if (this.flashT > 0) this.flashT -= dt;
      this.contactPulse = Math.max(0, this.contactPulse - dt * 3.4);

      if (this.dying) {
        const p = clamp(this.stateT / 0.62, 0, 1);
        if (p >= 1) { this.dead = true; this.alive = false; }
        this._driveRig(dt);
        return;
      }
      if (this.kbV > 0.5) {
        this.x = clamp(this.x + this.kbV * (this.kbDir || 1) * dt, 60, 1240);
        this.kbV *= Math.pow(0.0006, dt);
        if (this.kbV < 2) this.kbV = 0;
      }
      if (this.stunT > 0) {
        this.stunT = Math.max(0, this.stunT - dt);
        this._driveRig(dt);
        return;
      }

      if (this.state === 'spawn') {
        const p = clamp(this.stateT / 0.5, 0, 1);
        if (p >= 1) { this.state = 'walk'; this.stateT = 0; }
      } else if (this.state === 'walk') {
        const dx = target.x - this.x, dy = target.y - this.y;
        this.facing = Math.sign(dx) || this.facing || -1;
        if (Math.abs(dy) > 12) this.y = clamp(this.y + Math.sign(dy) * this.speed * 0.55 * dt, 500, 664);
        if (Math.abs(dx) > this.stopDist) {
          this.x = clamp(this.x + Math.sign(dx) * this.speed * dt, 60, 1240);
          this.stepPhase = (this.stepPhase + dt * (this.speed / 26)) % TAU;
          this.walkT += dt;
          if (this.walkT > 0.42 / (this.speed / 190)) {
            this.walkT = 0; this.contactPulse = 0.8;
            this.game.fx.dust(this.x - 12 * this.facing, this.y, -this.facing, 0.4);
          }
        } else if (Math.abs(dy) <= 16) {
          this.state = 'windup'; this.stateT = 0;
          this.atkDir = this.facing; this.atkY = this.y;
        }
      } else if (this.state === 'windup') {
        const p = clamp(this.stateT / this.windupDur, 0, 1);
        if (p >= 1) {
          this.state = 'strike'; this.stateT = 0;
          let impact = false;
          if (G.inFront(this.x, target.x, this.atkDir || this.facing || -1, 210) &&
              G.inLane(target.y, this.atkY == null ? this.y : this.atkY, G.LANE.enemy)) {
            impact = this.game.damageHero(this.atk, this.x);
          }
          this.game.fx.slash(this.x + 60 * (this.facing || -1), this.centerY, {
            radius: 80, spread: 1.4, angle: (this.facing || -1) > 0 ? Math.PI * 0.15 : Math.PI * 0.85, width: 10,
            color: 0x8a3bff, color2: 0xc9a8ff, edge: 0xe6d6ff, dur: 0.2, flip: (this.facing || -1) > 0,
          });
          if (!impact) this.game.fx.burst(target.x, target.centerY, { color: 0xb45bff, core: 0xf0e0ff, rays: 10, length: 90, width: 6 });
        }
      } else if (this.state === 'strike') {
        if (this.stateT > 0.34) { this.state = 'recover'; this.stateT = 0; }
      } else if (this.state === 'recover') {
        if (this.stateT > this.rest) { this.state = 'walk'; this.stateT = 0; }
      }
      this._driveRig(dt);
    }
    _driveRig(dt) {
      const r = this.rig, S = this.state;
      let st = 'idle', p = 0;
      if (this.stunT > 0 && S !== 'dying') st = 'stumble', p = 0.5;
      else if (S === 'spawn') { st = 'spawn'; p = clamp(this.stateT / 0.5, 0, 1); }
      else if (S === 'walk') { st = 'walk'; }
      else if (S === 'windup') { st = 'windup'; p = clamp(this.stateT / Math.max(0.1, this.windupDur), 0, 1); }
      else if (S === 'strike') { st = 'strike'; p = clamp(this.stateT / 0.34, 0, 1); }
      else if (S === 'recover') { st = 'idle'; p = 0; }
      else if (S === 'dying') { st = 'dead'; p = clamp(this.stateT / 0.62, 0, 1); }
      r.setFacing(this.facing || -1);
      r.setState(st, p, { stepPhase: this.stepPhase || 0 });
      r.update(dt);
      if (this.flashT > 0.1) r.hitFlash(0xffd9d9);
    }
  }

  /* ============================================================
   * Boss — 그림자 군주 아르카논 (P1/P2)
   * ============================================================ */
  class Boss {
    constructor(game, o) {
      this.game = game;
      this.cfg = G.CHARS.boss;
      this.name = o.name || '그림자 군주 아르카논';
      this.hpMax = o.hp || 24000; this.hp = this.hpMax;
      this.x = o.x || 820; this.y = GROUND_Y - 4; this.facing = -1;
      this.baseH = 430;
      this.state = 'enter'; this.stateT = 0; this.bobT = 0;
      this.alive = true; this.dying = false; this.dead = false;
      this.kind = null; this.cfgP = null; this.teleTarget = null; this.teleTargets = [];
      this.atkTimer = 1.8; this.firstAttack = true; this.lineDir = 0;
      this.hitFlash = 0; this.phaseIdx = 0; this.phaseKey = 'P1'; this.phaseCfg = G.BOSS_PHASES[0]; this.phaseLock = 0;
      this.atkLog = []; this.kbV = 0; this.kbDir = 1;
      this.waves = [];
      this.rig = new G.Rig(A.rigDef.arcanon, { artFacing: 1, mainArm: 'far' });
      this.rig.setBodyPx(this.baseH);
      this.rig.setState('spawn', 0, {});
    }
    get centerY() { return this.y - this.baseH * 0.55; }
    insideEllipse(px, py, cx, cy, r) {
      const dx = (px - cx) / r, dy = (py - cy) / (r * 0.62 || 1);
      return dx * dx + dy * dy <= 1;
    }
    startAttack(kind) {
      const game = this.game, h = game.kael;
      this.kind = kind; this.state = 'windup'; this.stateT = 0;
      const cfg = Object.assign({}, PATTERN[kind] || PATTERN.slam);
      const PH = this.phaseCfg;
      if (PH) { cfg.tele = +(cfg.tele * PH.tele).toFixed(3); cfg.dmg = Math.round(cfg.dmg * PH.dmg); cfg.radius = Math.round(cfg.radius * PH.radius); }
      this.cfgP = cfg;
      this.atkLog.push({ t: +game.time.toFixed(2), kind, phase: this.phaseKey, tele: +cfg.tele.toFixed(2), dmg: cfg.dmg, radius: Math.round(cfg.radius) });
      if (this.atkLog.length > 40) this.atkLog.shift();
      const angle = Math.atan2(h.y - this.y, h.x - this.x);
      this.teleTarget = { x: h.x, y: h.y, r: cfg.radius, angle };
      if (kind === 'multi') {
        const rr = 140 * (PH ? PH.radius : 1);
        const hx = clamp(h.x, 150, 1090);
        this.teleTargets = [0, 1, 2].map((i) => ({
          x: i === 1 ? hx : clamp(hx + (i - 1) * 215, 150, 1090),
          y: clamp(h.y + (i - 1) * 52, 520, 660), r: Math.round(rr), at: i * 0.45, dur: 0.6,
        }));
      } else if (kind === 'stomp') {
        this.teleTargets = [{ x: this.x, y: this.y, at: +(cfg.tele - 0.02).toFixed(3), dur: 0, wave: true }];
      } else {
        this.teleTargets = [this.teleTarget];
      }
      this.lineDir = angle;
      if (kind === 'perfect') game.showPrompt('회피 타이밍!', 0xffffff, 1.2);
      if (kind === 'summon') {
        game.fx.ring(this.x, this.y - 10, 0xa855f7, 150, 0.7, 4, 0.4);
        game.spawnAdds(PH ? PH.adds : 2);
      }
      if (G.Audio) G.Audio.play('bossTele', 1);
    }
    takeDamage(amount, opts = {}) {
      if (this.dying || !this.alive) return;
      if (this.phaseLock > 0) return;
      this.hp -= amount;
      this.hitFlash = 0.18;
      this.game.fx.damage(this.x + rand(30, -30), this.centerY - 30, amount, { crit: opts.crit, size: opts.crit ? 36 : 30 });
      if (opts.kb) { this.kbV = Math.max(this.kbV || 0, opts.kb); this.kbDir = (opts.dir === undefined ? 1 : opts.dir); }
      if (this.hp <= 0) { this.hp = 0; this.die(); }
      else this._checkPhase();
    }
    die() {
      this.dying = true; this.state = 'dead'; this.stateT = 0;
      this.game.onBossKilled(this);
    }
    _checkPhase() {
      const ratio = this.hp / this.hpMax;
      const idx = G.bossPhaseAt(ratio, G.BOSS_PHASES);
      if (idx > this.phaseIdx) {
        this.phaseIdx = idx;
        const P = G.BOSS_PHASES[idx];
        this.phaseCfg = P; this.phaseKey = P.key;
        this.phaseLock = 1.7;
        this.state = 'idle'; this.stateT = 0;
        this.teleTargets = []; this.teleTarget = null;
        this.atkTimer = 1.8;
        this.game.onBossPhaseTransition(this, idx);
      }
    }
    update(dt, time, target) {
      if (this.dead) return;
      this.stateT += dt; this.bobT += dt;
      if (this.phaseLock > 0) this.phaseLock = Math.max(0, this.phaseLock - dt);
      if (this.hitFlash > 0) this.hitFlash -= dt;
      if (!this.dying && target) this.facing = Math.sign(target.x - this.x) || this.facing || -1;

      // 발구르기 지진파
      for (let i = this.waves.length - 1; i >= 0; i--) {
        const wv = this.waves[i];
        wv.x += wv.dir * wv.speed * dt;
        if (!wv.hit && Math.abs(target.x - wv.x) < 96 && Math.abs(target.y - this.y) < 90 && target.z <= 40) {
          wv.hit = true;
          this.game.damageHero(this.cfgP ? Math.round(40 * this.phaseCfg.dmg) : 40, wv.x);
        }
        if (wv.x < -120 || wv.x > 1400) this.waves.splice(i, 1);
      }

      if (this.dying) {
        const p = clamp(this.stateT / 1.6, 0, 1);
        if (chance(0.35)) this.game.fx.particle({ x: this.x + rand(120, -120), y: this.y - rand(this.baseH, 40), color: rgb(0xff7a4a), size: rand(26, 10), vx: rand(60, -60), vy: -rand(180, 40), life: 0.8, add: true });
        if (p >= 1) { this.dead = true; this.alive = false; }
        this._driveRig(dt);
        return;
      }
      if (this.kbV > 1) {
        this.x = clamp(this.x + this.kbV * (this.kbDir || 1) * dt, 300, 1180);
        this.kbV *= Math.pow(0.002, dt);
        if (this.kbV < 3) this.kbV = 0;
      }

      if (this.state === 'enter') {
        const p = clamp(this.stateT / 1.4, 0, 1);
        if (p >= 1) { this.state = 'idle'; this.stateT = 0; }
      } else if (this.state === 'idle') {
        this.atkTimer -= dt;
        if (this.x > 725) this.x -= 24 * dt;
        if (this.atkTimer <= 0 && this.phaseLock <= 0) {
          const pool = this.phaseCfg.pool;
          const kind = this.firstAttack ? 'slam' : choice(pool);
          this.firstAttack = false;
          this.startAttack(kind);
          const atk = this.phaseCfg.atk;
          this.atkTimer = rand(atk[0], atk[1]);
        }
      } else if (this.state === 'windup') {
        const p = clamp(this.stateT / this.cfgP.tele, 0, 1);
        if (this.kind === 'multi') {
          this.teleTargets.forEach((q) => {
            if (!q.done && this.stateT >= q.at + q.dur) { q.done = true; this._burstCircle(q, target); }
          });
        }
        if (p >= 1) {
          this.state = 'strike'; this.stateT = 0;
          this._strike(target);
        }
      } else if (this.state === 'strike') {
        if (this.kind === 'line' && this.stateT < 0.34) {
          const sp = 1650 * (1 - this.stateT / 0.34);
          this.x = clamp(this.x + Math.cos(this.lineDir) * sp * dt, 150, 1090);
          this.y = clamp(this.y + Math.sin(this.lineDir) * sp * dt * 0.5, 516, 664);
          if (chance(0.8)) this.game.fx.particle({ x: this.x + rand(40, -40), y: this.y - rand(this.baseH * 0.7, 40), color: rgb(0xff5566), size: rand(22, 8), vx: rand(-40, -160), vy: rand(20, -40), life: 0.4, add: true });
        }
        if (this.stateT > 0.45) {
          this.state = 'idle'; this.stateT = 0;
          if (this.phaseCfg && this.phaseCfg.chain && chance(this.phaseCfg.chain)) this.atkTimer = Math.min(this.atkTimer, 0.42);
        }
      }
      this._driveRig(dt);
    }
    _burstCircle(q, target) {
      const g = this.game;
      g.fx.shockRing(q.x, q.y, this.cfgP.color, q.r * 1.5, 0.4);
      g.fx.sparkBurst(q.x, q.y - 20, 0xff8a7a, 18, 460);
      g.fx.debris(q.x, q.y + 4, 6, 0xffb0a0, 0.9);
      g.shake(9, 0.24);
      if (this.insideEllipse(target.x, target.y, q.x, q.y, q.r) && target.z <= 40) g.damageHero(this.cfgP.dmg, q.x);
    }
    _strike(target) {
      const g = this.game, kind = this.kind, cfg = this.cfgP;
      let hit = false;
      if (kind === 'line') {
        const dx = target.x - this.x, dy = target.y - this.y;
        const dxl = Math.cos(this.lineDir), dyl = Math.sin(this.lineDir) * 0.5;
        const t = dx * dxl + dy * dyl;
        const px = dx - dxl * t, py = dy - dyl * t;
        hit = Math.hypot(px, py * 1.6) < 120 && target.z <= 40;
      } else if (kind === 'multi' || kind === 'summon' || kind === 'stomp') {
        hit = false;
      } else if (this.phaseLock <= 0) {
        const dx = target.x - this.teleTarget.x, dy = (target.y - this.teleTarget.y) / 0.62;
        hit = Math.hypot(dx, dy) < cfg.radius && target.z <= 40;
      }
      // 연출
      if (kind === 'slam' || kind === 'combo' || kind === 'perfect') {
        g.fx.shockRing(this.teleTarget.x, this.teleTarget.y, cfg.color, cfg.radius * 1.5, 0.5);
        g.fx.ring(this.teleTarget.x, this.teleTarget.y, cfg.color, cfg.radius, 0.55, 6, 0.42);
        g.fx.sparkBurst(this.teleTarget.x, this.teleTarget.y - 20, kind === 'perfect' ? 0xffffff : 0xff8a7a, 26, 560);
        g.fx.debris(this.teleTarget.x, this.teleTarget.y, 10, 0xffb0a0, 1.0);
        g.fx.pillar(this.teleTarget.x, this.teleTarget.y, cfg.color, 320, 0.32, 120);
        g.shake(kind === 'perfect' ? 16 : 11, 0.4);
        if (hit) g.damageHero(cfg.dmg, this.x);
      } else if (kind === 'line') {
        g.fx.ring(this.x, this.y, cfg.color, 220, 0.4, 6, 0.42);
        g.fx.sparkBurst(this.x, this.centerY, 0xff5566, 22, 520, this.lineDir);
        g.shake(12, 0.36);
        for (let i = 0; i < 8; i++) g.fx.slash(this.x - Math.cos(this.lineDir) * i * 34, this.centerY, { radius: 120 + i * 5, spread: 1.5, angle: this.lineDir > 0 ? 0 : Math.PI, width: 16, color: 0xff3355, color2: 0xffb0a0, edge: 0xffffff, dur: 0.24, flip: this.lineDir < 0 });
        if (hit) g.damageHero(cfg.dmg, this.x);
      } else if (kind === 'stomp') {
        this.waves.push({ x: this.x, dir: 1, speed: cfg.speed, hit: false }, { x: this.x, dir: -1, speed: cfg.speed, hit: false });
        g.fx.shockRing(this.x, this.y, cfg.color, 300, 0.55);
        g.fx.shockRing(this.x, this.y, 0xffffff, 190, 0.4);
        g.fx.sparkBurst(this.x, this.y - 30, cfg.color, 26, 520, -Math.PI / 2, { spread: 2.4 });
        g.shake(15, 0.5, { dirY: 0.8 });
      } else if (kind === 'combo') {
        const doHit = (delay, mul, scale) => g.after(delay, () => {
          const dx = (target.x - this.teleTarget.x), dy = (target.y - this.teleTarget.y) / 0.62;
          const rr = cfg.radius * scale;
          g.fx.ring(this.teleTarget.x, this.teleTarget.y, cfg.color, rr, 0.42, 6, 0.42);
          g.fx.shockRing(this.teleTarget.x, this.teleTarget.y, 0xffcc33, rr * 1.4, 0.4);
          g.fx.sparkBurst(this.teleTarget.x, this.teleTarget.y - 16, 0xffd166, 16, 420);
          g.shake(9, 0.3);
          if (Math.hypot(dx, dy) < rr && target.z <= 40) g.damageHero(Math.round(cfg.dmg * mul), this.x);
        });
        doHit(0.19, 0.8, 0.82);
        doHit(0.38, 0.8, 0.7);
      } else if (kind === 'summon') {
        g.fx.ring(this.x, this.y - 10, 0xa855f7, 200, 0.6, 5, 0.42);
      }
    }
    _driveRig(dt) {
      const r = this.rig, S = this.state;
      let st = 'idle', p = 0;
      if (S === 'enter') { st = 'spawn'; p = clamp(this.stateT / 1.4, 0, 1); }
      else if (S === 'windup') { st = 'windup'; p = clamp(this.stateT / Math.max(0.15, this.cfgP ? this.cfgP.tele : 1), 0, 1); }
      else if (S === 'strike') { st = 'strike'; p = clamp(this.stateT / 0.45, 0, 1); }
      else if (this.dying) { st = 'dead'; p = clamp(this.stateT / 1.6, 0, 1); }
      r.setFacing(this.facing || -1);
      r.setState(st, p, {});
      r.update(dt);
      if (this.hitFlash > 0.06) r.hitFlash(0xffe0e6);
    }
  }

  /* ============================================================
   * Game
   * ============================================================ */
  class Game {
    constructor(glr) {
      this.gl = glr;
      this.fx = new G.FX(this);
      this.stage = G.STAGES[0];
      this.phase = 'title';
      this.keys = {};
      this.input = newInput();
      this.queued = newInput();
      this.paused = false; this.muted = false;
      this.autoMode = 'counter';
      this.timeReal = 0; this.time = 0;
      this.banner = { text: '', sub: '', t: 0, dur: 0, color: 0xffe9a8 };
      this.prompt = { text: '', t: 0, dur: 0, color: 0xffffff };
      this.cutin = null; this.dialogue = null;
      this.flashFx = { t: 0, dur: 0.06, a: 0, color: [1, 1, 1] };
      this.cam = { zoom: 1, zoomFrom: 1, zoomTo: 1, zoomT: 1, zoomDur: 0.2, zfx: W / 2, zfy: H / 2, panX: 0, panY: 0,
        shake: 0, shakeT: 0, shakeDur: 0.2, kickX: 0, kickY: 0, kickT: 0, kickDur: 0.2, punch: 0, punchT: 0, punchDur: 0.2, punchZ: 1, shakeX: 0, shakeY: 0 };
      this.camOut = { zoom: 1, fx: W / 2, fy: H / 2, panX: 0, panY: 0, shakeX: 0, shakeY: 0 };
      this.embers = [];
      this.motes = [];
      for (let i = 0; i < 34; i++) this.embers.push(this._newEmber(true));
      for (let i = 0; i < 22; i++) this.motes.push(this._newMote(true));
      this.resetRun();
      this.phase = 'title';
      this.log = [];
    }

    _newEmber(init) {
      const warm = chance(0.65);
      return { x: rand(1300, -20), y: init ? rand(680, 120) : rand(720, 620), vx: rand(22, -14), vy: rand(-30, -78), life: rand(6, 3), t: init ? rand(3, 0) : 0,
        baseA: rand(0.85, 0.32), wob: rand(TAU), size: rand(10, 3), color: warm ? (chance(0.5) ? [1, 0.69, 0.4] : [1, 0.48, 0.24]) : [0.53, 0.78, 1] };
    }
    _newMote(init) {
      return { x: rand(1180, 640), y: init ? rand(620, 40) : rand(620, 40), vy: rand(26, 6), vx: rand(10, -10), wob: rand(TAU), size: rand(6, 2),
        a: rand(0.5, 0.15), color: chance(0.6) ? [1, 0.85, 0.66] : [0.75, 0.88, 1] };
    }

    resetRun() {
      this.kael = new Hero(this);
      this.enemies = [];
      this.boss = null;
      this.liaRig = new G.Rig(A.rigDef.lia_basic, { artFacing: 1, mainArm: 'near' });
      this.liaRig.setBodyPx(Math.round(320 * 0.8));
      this.liaRig.setState('idle', 0, {});
      this.liaVis = 0;           // >0 이면 협동 파트너 표시
      this.fx.clearAll();
      const built = G.buildStageWaves(this.stage);
      this.waves = built.waves; this.zones = built.zones;
      this.waveIndex = -1; this.zoneIndex = -1; this.nextWaveDelay = 0.9;
      this.time = 0; this.timeLeft = this.stage.timeLimit;
      this.combo = 0; this.comboT = 0; this.comboStep = 0; this.comboWindow = 0; this.attackBuffer = 0; this._comboPop = 0;
      this.cooldowns = { skill1: 0, skill2: 0 }; this.skillMax = { skill1: 7, skill2: 13 };
      this.stats = { damage: 0, maxCombo: 0, kills: 0 };
      this.potions = 3; this.buffTime = 0;
      this.coopGauge = 40; this.coopActive = 0; this.coopCd = 0; this.coopUses = 0; this.coopLog = []; this._coopFollowT = -9;
      this.hitStop = 0; this.slowT = 0; this._pendingSettle = null;
      this.kaelSkillActive = 0; this.kaelSkillTick = 0; this._skillFeelT = -9;
      this.dodgePerfectT = 0; this.perfectWindow = false; this.dodgeFxCd = 0; this.dodgeLog = [];
      this.timers = [];
      this.bossPhaseLog = [];
      this.cutin = null; this.dialogue = null;
      this.result = null;
      this.feelLog = [];
      this.ultLog = [];
      this.bossSpawned = false;
      this.playerPosLog = [];
      this.cam.zoom = 1; this.cam.zoomTo = 1; this.cam.zoomT = 1; this.cam.panX = 0; this.cam.panY = 0;
      this.cam.shake = 0; this.cam.shakeT = 0; this.cam.kickX = 0; this.cam.kickY = 0; this.cam.kickT = 0;
      this.cam.punch = 0; this.cam.punchT = 0; this.cam.punchZ = 1; this.cam.shakeX = 0; this.cam.shakeY = 0;
      this.flashFx.t = 0; this.flashFx.a = 0;
      this.banner = { text: '', sub: '', t: 0, dur: 0, color: 0xffe9a8 };
      this.prompt = { text: '', t: 0, dur: 0, color: 0xffffff };
    }

    startBattle() {
      this.resetRun();
      this.phase = 'wave';
      this.banner = { text: 'STAGE 1 · ' + this.stage.name, sub: this.stage.area, t: 0, dur: 2.6, color: 0xffe9a8 };
      this.nextWaveDelay = 0.9;
      if (G.Audio) G.Audio.bgm('battle');
    }

    after(delay, fn) { this.timers.push({ t: delay, fn }); }
    get char() { return (this.kael && this.kael.char) || G.CHARS.kael; }
    _processTimers(dt) {
      for (let i = this.timers.length - 1; i >= 0; i--) {
        const tm = this.timers[i];
        tm.t -= dt;
        if (tm.t <= 0) { this.timers.splice(i, 1); try { tm.fn(); } catch (e) { this._err(e); } }
      }
    }
    _err(e) { window.__errors = window.__errors || []; window.__errors.push('timer: ' + (e && e.message ? e.message : e)); }

    showPrompt(msg, color = 0xffffff, dur = 1.6) {
      this.prompt = { text: msg, t: 0, dur, color };
    }

    /* ---------------- feel / camera ---------------- */
    _feel(kind, o = {}) {
      const stop = Math.max(0, Math.min(o.stop === undefined ? 0 : o.stop, G.FEEL.cap));
      const shake = o.shake === undefined ? 0 : o.shake;
      const punch = o.punch === undefined ? 0 : o.punch;
      const dir = o.dir || 0, dirY = o.dirY || 0;
      if (stop > 0) this.hitStop = Math.max(this.hitStop, stop);
      if (shake > 0) this.shake(shake, o.shakeDur || 0.2, { dirX: dir, dirY });
      if (punch > 0) this.punch(punch, o.punchDur || Math.max(0.13, (o.shakeDur || 0.2) * 0.8));
      const rec = { t: +this.time.toFixed(3), kind, stop: +stop.toFixed(3), shake: +shake.toFixed(1), punch: +punch.toFixed(3), dir: +dir.toFixed(0), dirY: +dirY.toFixed(1) };
      this.feelLog.push(rec);
      if (this.feelLog.length > 120) this.feelLog.shift();
      return rec;
    }
    shake(amp, dur = 0.25, opts) {
      const o = opts || {};
      this.cam.shake = Math.max(this.cam.shake, amp);
      this.cam.shakeT = Math.max(this.cam.shakeT, dur);
      this.cam.shakeDur = Math.max(this.cam.shakeDur || 0, dur);
      if (o.dirX || o.dirY) {
        const kDur = Math.max(0.14, dur * 0.9);
        this.cam.kickX = (o.dirX || 0) * amp * G.SHAKE.dir;
        this.cam.kickY = (o.dirY || 0) * amp * G.SHAKE.dirY;
        this.cam.kickT = kDur; this.cam.kickDur = kDur;
      }
    }
    punch(amp = 0.03, dur = 0.16) {
      const a = Math.min(Math.abs(amp), G.SHAKE.maxPunch);
      if (!(a > 0)) return;
      this.cam.punch = Math.max(this.cam.punch, a);
      this.cam.punchT = Math.max(this.cam.punchT, dur);
      this.cam.punchDur = Math.max(this.cam.punchDur || 0, dur);
    }
    zoomTo(z, dur, focus) {
      this.cam.zoomFrom = this.cam.zoom; this.cam.zoomTo = z; this.cam.zoomT = 0; this.cam.zoomDur = Math.max(0.01, dur);
      if (focus) { this.cam.zfx = focus.x; this.cam.zfy = focus.y; } else { this.cam.zfx = W / 2; this.cam.zfy = H / 2; }
    }
    flashImpact(alpha, color = 0xbfe4ff, dur = 0.06) {
      this.flashFx = { t: dur, dur, a: alpha, color: rgb(color) };
    }

    _updateCam(realDt) {
      const c = this.cam;
      if (c.zoomT < 1) {
        c.zoomT = Math.min(1, c.zoomT + realDt / c.zoomDur);
        c.zoom = lerp(c.zoomFrom, c.zoomTo, G.easeOutCubic(c.zoomT));
      }
      let sx = 0, sy = 0;
      if (c.shakeT > 0) {
        c.shakeT = Math.max(0, c.shakeT - realDt);
        const k = c.shakeT / c.shakeDur;
        sx += (Math.random() * 2 - 1) * c.shake * k;
        sy += (Math.random() * 2 - 1) * c.shake * k * G.SHAKE.yFactor;
        if (c.shakeT === 0) c.shake = 0;
      }
      if (c.kickT > 0) {
        c.kickT = Math.max(0, c.kickT - realDt);
        const k = c.kickT / c.kickDur;
        const ph = Math.cos((1 - k) * G.SHAKE.kickFreq * TAU) * Math.pow(1 - k, 1.3);
        sx += c.kickX * k * ph; sy += c.kickY * k * ph;
        if (c.kickT === 0) { c.kickX = 0; c.kickY = 0; }
      }
      c.shakeX = sx; c.shakeY = sy;
      if (c.punchT > 0) { c.punchT = Math.max(0, c.punchT - realDt); c.punchZ = 1 + c.punch * (c.punchT / c.punchDur); if (c.punchT === 0) c.punch = 0; }
      else c.punchZ = 1;
      const z = c.zoom * c.punchZ;
      const focus = c.zoom > 1.0001 ? { x: c.zfx, y: c.zfy } : { x: W / 2, y: H / 2 };
      this.camOut = { zoom: z, fx: focus.x, fy: focus.y, panX: c.panX, panY: c.panY, shakeX: c.shakeX, shakeY: c.shakeY };
    }

    /* ---------------- targets ---------------- */
    _nearestEnemy() {
      const h = this.kael; let best = null, bd = 1e9;
      for (const e of this.enemies) {
        if (!e.alive || e.dying) continue;
        const d = Math.abs(e.x - h.x) + Math.abs(e.y - h.y) * 1.3;
        if (d < bd) { bd = d; best = e; }
      }
      if (this.boss && this.boss.alive && !this.boss.dying) {
        const d = Math.abs(this.boss.x - h.x) + Math.abs(this.boss.y - h.y) * 1.3;
        if (d < bd) { bd = d; best = this.boss; }
      }
      return best;
    }
    _densestTarget(front) {
      const h = this.kael, f = h.facing || 1;
      const cands = [];
      for (const e of this.enemies) if (e.alive && !e.dying && (!front || G.inFront(h.x, e.x, f, 1e9))) cands.push(e);
      if (this.boss && this.boss.alive && !this.boss.dying && (!front || G.inFront(h.x, this.boss.x, f, 1e9))) cands.push(this.boss);
      let best = null, bs = -1;
      for (const c of cands) {
        let n = 0;
        for (const e of this.enemies) if (e.alive && !e.dying && Math.abs(e.x - c.x) < 240 && Math.abs(e.y - c.y) < 180) n++;
        if (c === this.boss) n += 0.5;
        if (n > bs) { bs = n; best = c; }
      }
      return best;
    }
    _autoTarget() {
      const h = this.kael;
      const e = this._nearestEnemy();
      if (!e) return null;
      const dx = e.x - h.x, dy = e.y - h.y;
      const isBoss = e === this.boss;
      const reach = isBoss ? 330 : 236;
      const inRange = Math.abs(dx) <= reach && Math.abs(dy) <= (isBoss ? 40 : 34);
      return { e, isBoss, dx, dy, inRange };
    }

    /* ---------------- hero actions ---------------- */
    _faceForAttack(autoTarget) {
      const h = this.kael;
      const t = autoTarget || ((this.autoMode !== 'manual') ? this._nearestEnemy() : null);
      if (t) { const s = Math.sign(t.x - h.x); if (s) h.facing = s; }
      h.facing = h.facing || 1;
    }
    _cancelAt(a) {
      const CI = G.COMBO_INPUT;
      const base = a && a.cancelFrom != null ? a.cancelFrom : ((a && a.hit) || 0) + CI.cancel;
      return Math.min(base, ((a && a.dur) || 0) * CI.cancelCap);
    }
    _tryAttack(autoTarget) {
      const h = this.kael;
      if (h.state === 'dead') return;
      if (this.kaelSkillActive > 0) return;
      const CI = G.COMBO_INPUT;
      if (h.state === 'attack') {
        const a = h.atkCfg;
        if (this.attackBuffer > 0 && h.hitDone && h.stateT >= this._cancelAt(a)) {
          h.state = 'idle';
          this._tryAttack();
          return;
        }
        if (h.stateT > a.dur * CI.gate) this.attackBuffer = CI.buffer;
        return;
      }
      if (h.state === 'dodge' || h.state === 'cast' || h.state === 'ult') return;
      this._faceForAttack(autoTarget);
      if (h.attack(this.comboStep)) {
        const adv = h.atkCfg.advance;
        const fwd = h.facing || 1;
        const steer = !!this.manualMove;
        if (!steer) h.x = clamp(h.x + adv * fwd, 120, 1040);
        this.comboStep = h.comboStep;
        this.comboWindow = Math.max(0.62, h.atkCfg.dur + 0.56);
        this.atkCD = h.atkCfg.dur * 0.55;
        this.attackBuffer = 0;
      }
    }
    _tryDodge(mx, my) {
      const h = this.kael;
      if (h.state === 'dead') return;
      if (h.state === 'ult') return;
      const wasDodge = h.state === 'dodge';
      if (h.dodgeCD > 0 || h.state === 'attack' || h.state === 'cast') {
        if (h.state !== 'attack') return;
        // 공격 캔슬 회피 (쿨다운은 그대로 검사)
        h.state = 'dodge'; h.stateT = 0;
        h.dodgeDir = h.facing; h.dodgeY = h.y; h.dodgeYDir = Math.sign(h.vy || 0);
        h.dodgeFrom = h.x; h.dodgeDist = 150; h.dashing = true; h._ghostIdx = 0; h.invuln = 0.36;
      } else {
        if (!h.dodge()) return;
      }
      if (wasDodge || h.state !== 'dodge') return;
      if (this.perfectWindow && this.boss && this.boss.state === 'windup' && this.boss.kind === 'perfect') {
        this.perfectWindow = false;
        this.dodgePerfectT = 0.9;
        this.slowT = Math.max(this.slowT || 0, 0.35);
        this.flashImpact(0.28, 0xffe7aa);
        this.fx.ring(this.kael.x, this.kael.y - 8, 0xffe7aa, 300, 0.6, 10, 0.42);
        this.fx.sparkBurst(this.kael.x, this.kael.centerY, 0xffe7aa, 26, 420);
        this.fx.popText(this.kael.x, this.kael.bodyTop - 30, '완벽 회피!', { color: 0xffe7aa, size: 26, dur: 0.8 });
        if (G.Audio) G.Audio.play('counter', 1);
      }
      this.fx.sparkBurst(this.kael.x - 20, this.kael.centerY, 0x9fd6ff, 10, 240, Math.PI);
      this.fx.ring(this.kael.x, this.kael.y - 6, 0x9fd6ff, 90, 0.35, 3, 0.4);
      this.fx.speedLines(this.kael.x + 30, this.kael.centerY, 1, 5, 1.0);
      this.kael.ghost(0x7cc4ff, 0.38, 0.30);
    }

    heroStrike(hero, cfg, idx = 0) {
      const near = this._nearestEnemy();
      const reachDist = near ? clamp(Math.abs(near.x - hero.x) * 0.55, 110, 260) : 170;
      const cx = hero.x + 78 * hero.facing;
      const cy = hero.centerY;
      const heavy = idx === 2;
      const air = hero.z > 40 || hero.atkAir;
      const CF = (!air && G.FEEL.charFeel && G.FEEL.charFeel.kael) ? (G.FEEL.charFeel.kael.combo || {})[idx] : null;
      const FL = air ? G.FEEL.air : (CF || G.FEEL.combo[idx] || G.FEEL.combo[0]);
      const f = hero.facing || 1;
      const BOX = cfg.box || null;
      const reachX = BOX ? BOX.x + BOX.w : cfg.reach + 40;
      const lane = BOX && BOX.lane ? BOX.lane : G.LANE.hero;
      const COL = hero.char.colors;
      const ARC = air ? G.SLASH_ARC.air : G.SLASH_ARC.combo[idx];
      const arcAng = ARC.ang, arcSpread = ARC.spread, arcR = ARC.radius, arcW = ARC.width;
      this.fx.slash(cx, cy, {
        radius: arcR, spread: arcSpread * 0.95, angle: arcAng, width: arcW,
        color: cfg.c1, color2: cfg.c2, edge: cfg.edge, dur: ARC.dur, flip: f < 0,
      });
      this.fx.slash(cx + 10 * f, cy - 4, {
        radius: arcR * 0.76, spread: arcSpread * 0.72, angle: arcAng - 0.07, width: 8,
        color: 0xffffff, color2: 0xffffff, edge: 0xffffff, dur: 0.13, flip: f < 0,
      });
      this.fx.speedLines(cx, cy, f, heavy ? 5 : 3, 0.9);
      const hx = cx + (reachDist - 20) * f;
      this.fx.burst(hx, cy, { color: 0x9fd6ff, core: 0xffffff, rays: heavy ? 22 : 16, length: heavy ? 210 : 155, width: heavy ? 9 : 7, dur: 0.19, angle: arcAng * 0.3 });
      this.fx.sparkBurst(hx, cy, heavy ? 0xffe0a0 : 0xbfe4ff, heavy ? 18 : 10, heavy ? 560 : 390, arcAng, { spread: 0.9 });
      if (heavy) {
        this.fx.shockRing(hero.x + 150 * f, hero.y - 8, 0x9fd6ff, 410, 0.6);
        this.fx.sparkBurst(hx, cy, 0xffd79a, 30, 620, arcAng, { spread: 1.4 });
        this.fx.debris(hero.x + 170 * f, hero.y, 8, 0xbfe4ff, 0.9);
      }
      let hits = 0, critHit = false, bossDidHit = false;
      for (const e of this.enemies) {
        if (!e.alive || e.dying) continue;
        if (G.inFront(hero.x, e.x, f, reachX) && G.inLane(e.y, hero.y, lane)) {
          hits++;
          if (this._hitEnemy(e, hero, cfg.dmg, cfg, idx, air)) critHit = true;
        }
      }
      if (this.boss && this.boss.alive && !this.boss.dying) {
        if (G.inFront(hero.x, this.boss.x, f, reachX + 200) && G.inLane(this.boss.y, hero.y, G.LANE.boss)) {
          hits++; bossDidHit = true;
          if (this._hitBoss(hero, cfg.dmg, cfg, idx, air)) critHit = true;
        }
      }
      this._markStrike(hero, f, reachX);
      if (hits > 0) {
        const multi = idx >= 2 && hits > 1 ? G.FEEL.multiFinisher : { stopScale: 1, shakeScale: 1, punchScale: 1 };
        const sStop = FL.stop * (bossDidHit ? G.FEEL.bossHit.stopScale : critHit ? G.FEEL.crit.stopScale : 1) * multi.stopScale;
        const sShake = FL.shake * (bossDidHit ? G.FEEL.bossHit.shakeScale : critHit ? G.FEEL.crit.shakeScale : 1) * multi.shakeScale;
        const sPunch = (FL.punch || 0) * (bossDidHit ? G.FEEL.bossHit.punchScale : critHit ? G.FEEL.crit.punchScale : 1) * multi.punchScale;
        this._feel((air ? 'air-' : 'combo-') + (idx + 1), { stop: sStop, shake: sShake, shakeDur: FL.shakeDur + (bossDidHit ? 0.04 : 0), punch: sPunch, dir: f, dirY: air ? 0.7 : (heavy ? 0.3 : 0) });
        if (FL.settle) this._pendingSettle = { amp: FL.settle * (bossDidHit ? 1.3 : 1), dur: 0.07, dir: f };
        this.flashImpact(heavy ? 0.4 : air ? 0.2 : (critHit ? 0.17 : 0.11));
        if (heavy) {
          this.fx.shockRing(hx, cy, 0xbfe4ff, 465, 0.5);
          this.fx.sparkBurst(hx, cy, 0xd7baff, 76, 850, cfg.ang, { spread: 1.5 });
        }
        if (critHit || bossDidHit) {
          this.fx.burst(hx, cy, { color: 0xffe08a, core: 0xffffff, rays: 14, length: 120, width: 6, dur: 0.2 });
          if (!heavy) this.flashImpact(0.2, 0xffffff);
        }
        if (G.Audio) G.Audio.play('hit', heavy || critHit ? 1.15 : 1);
        this.combo += hits; this.comboT = 2.4;
        this.stats.maxCombo = Math.max(this.stats.maxCombo, this.combo);
      }
    }
    _markStrike(hero, f, reachX) {
      // 짧은 타점 잔광 (검기 방향)
      const cx = hero.x + Math.min(reachX, 300) * f;
      this.fx.particle({ x: cx, y: hero.centerY, vx: 0, vy: 0, g: 0, drag: 0, size: 140, sizeEnd: 40, color: [0.62, 0.84, 1], alpha: 0.35, life: 0.16, kind: 'streak', add: true, rot: f >= 0 ? 0 : Math.PI });
    }
    _hitEnemy(e, hero, mult, cfg, idx = 0, air = false) {
      const crit = chance(0.24);
      const coopMul = this.coopActive > 0 ? G.COOP.atkMul : 1;
      const dmg = Math.round(hero.atk * (this.buffTime > 0 ? 1.1 : 1) * coopMul * mult * (crit ? 1.95 : 1) * rand(1.08, 0.94));
      this.stats.damage += dmg;
      this._coopGain(G.COOP.hitGain);
      const knock = air ? G.FEEL.air.knock : (G.FEEL.combo[idx] || G.FEEL.combo[0]).knock;
      const dir = Math.sign(e.x - hero.x) || (hero.facing || 1);
      e.takeDamage(dmg, { crit, knock, dir });
      const heavyHit = idx >= 2;
      this.fx.impactCross(e.x, e.centerY, {
        size: crit ? 195 : heavyHit ? 178 : 122, angle: rand(0.9, 0.35),
        color: crit ? 0xffe08a : heavyHit ? 0xffe6b0 : 0xcfe9ff, dur: crit || heavyHit ? 0.2 : 0.15, glow: crit ? 0.6 : 0.4,
      });
      if (air) { this.fx.debris(e.x, e.centerY + e.baseH * 0.3, 5, 0xbfe4ff, 0.9); this.fx.sparkBurst(e.x, e.centerY + 40, 0xcfeaff, 10, 300, Math.PI / 2); }
      if (crit) {
        if (this.time - (this._critPop || -9) > 0.3) { this._critPop = this.time; this.fx.popText(e.x, e.centerY - 146, 'CRITICAL', { color: 0xffd166, size: 18, dur: 0.7, stroke: 0x3a1e04, sw: 3, weight: 900 }); }
        this.fx.debris(e.x, e.centerY, 5, 0xffe0a0, 1.0);
      }
      this._coopFollow(e, hero, false);
      return crit;
    }
    _hitBoss(hero, mult, cfg, idx = 0, air = false) {
      const crit = chance(0.24);
      const coopMul = this.coopActive > 0 ? G.COOP.atkMul : 1;
      const dmg = Math.round(hero.atk * (this.buffTime > 0 ? 1.1 : 1) * coopMul * mult * (crit ? 1.95 : 1) * rand(1.1, 0.92));
      this.stats.damage += dmg;
      this._coopGain(G.COOP.hitGain);
      const kb = air ? 110 : (idx === 2 ? 90 : 45);
      this.boss.takeDamage(dmg, { crit, kb, dir: Math.sign(this.boss.x - hero.x) || 1 });
      const heavyBoss = idx >= 2 || air;
      this.fx.impactCross(this.boss.x, this.boss.centerY, {
        size: crit ? 235 : heavyBoss ? 215 : 150, angle: rand(0.9, 0.35),
        color: crit ? 0xffe08a : 0xffc27a, dur: crit || heavyBoss ? 0.22 : 0.16, glow: crit ? 0.66 : 0.46,
      });
      this.fx.hitSpark(this.boss.x, this.boss.centerY, crit ? 0xffe0a0 : 0xffd9a8, crit ? 1.0 : 0.7, 0.19);
      if (crit) {
        if (this.time - (this._critPop || -9) > 0.3) { this._critPop = this.time; this.fx.popText(this.boss.x - 40, this.boss.centerY - 165, 'CRITICAL', { color: 0xffd166, size: 18, dur: 0.7, stroke: 0x3a1e04, sw: 3, weight: 900 }); }
      }
      this._coopFollow(this.boss, hero, true);
      return crit;
    }
    damageHero(amount, fromX) {
      if (this.phase === 'victory' || this.phase === 'defeat') return false;
      const kael = this.kael;
      const dealt = this.coopActive > 0 ? Math.max(1, Math.round(amount * G.COOP.dmgTakenMul)) : amount;
      if (kael.hurt(dealt)) {
        const heavyHurt = dealt >= G.FEEL.hurt.heavyAt;
        const H = heavyHurt ? G.FEEL.hurt.heavy : G.FEEL.hurt.light;
        this._feel(heavyHurt ? 'hurt-heavy' : 'hurt-light', { stop: H.stop, shake: H.shake, shakeDur: H.shakeDur, punch: H.punch, dir: -(Math.sign((fromX || kael.x + 1) - kael.x) || 1), dirY: heavyHurt ? 0.4 : 0 });
        this.flashImpact(0.16, 0xff1a2a, 0.14);
        if (G.Audio) G.Audio.play('hit', 0.9);
        if (kael.hp <= 0) this._defeat('쓰러졌습니다');
        return true;
      } else if (kael.state === 'dodge' && kael.invuln > 0) {
        const perfect = (this.dodgePerfectT > 0) || (kael.stateT <= 0.18);
        if (this.dodgeLog.length < 40) this.dodgeLog.push({ t: +this.time.toFixed(2), perfect: !!perfect });
        if (this.dodgeFxCd <= 0) {
          this.dodgeFxCd = 0.32;
          this.fx.popText(kael.x, kael.bodyTop - 24, perfect ? '완벽 회피' : '회피 성공', { color: perfect ? 0xffe7aa : 0x9fe8ff, size: 22, dur: 0.7 });
          this.fx.ring(kael.x, kael.y - 6, perfect ? 0xffe7aa : 0x9fe8ff, 130, 0.4, 4, 0.4);
        }
      }
      return false;
    }
    usePotion() {
      if (this.potions <= 0 || this.kael.hp >= this.kael.hpMax || this.kael.state === 'dead') return false;
      this.potions--;
      const heal = Math.min(this.kael.hpMax - this.kael.hp, Math.round(this.kael.hpMax * 0.3));
      this.kael.hp += heal;
      this.buffTime = 8;
      this.fx.popText(this.kael.x, this.kael.y - 140, '+' + heal + ' 회복', { color: 0x8dffc1, size: 28, dur: 0.95 });
      this.fx.sparkBurst(this.kael.x, this.kael.y - 80, 0x85ffc5, 20, 270);
      if (G.Audio) G.Audio.play('ui', 1.05);
      return true;
    }

    /* K — 성문의 참격 (3초 연속 참격) */
    useSkill1() {
      const h = this.kael, sk = this.char.skill;
      if (this.phase !== 'wave' && this.phase !== 'boss') return false;
      if (this.cooldowns.skill1 > 0 || h.mp < sk.mp || h.state === 'dead') return false;
      if (this.kaelSkillActive > 0 || !['idle', 'move'].includes(h.state)) return false;
      this._faceForAttack();
      h.mp -= sk.mp;
      this.skillMax.skill1 = sk.cd; this.cooldowns.skill1 = sk.cd;
      h.cast();
      this.kaelSkillActive = 3; this.kaelSkillTick = 0;
      this.showPrompt(sk.name, this.char.colors.slash2, 1.0);
      if (G.Audio) { G.Audio.play('magic', 1); G.Audio.voice('kael_skill', 0.8); }
      return true;
    }
    _kaelSkillTick(dt) {
      if (this.kaelSkillActive <= 0) return;
      this.kaelSkillActive -= dt;
      this.kaelSkillTick = (this.kaelSkillTick || 0) - dt;
      if (this.kaelSkillTick <= 0) {
        this.kaelSkillTick = 0.11;
        const h = this.kael, hf = h.facing || 1;
        const HC = h.char.colors;
        this.fx.slash(h.x + 150 * hf, h.centerY - 20, { radius: 160, spread: 1.1, angle: rand(-0.15, -0.75), width: 17, color: HC.slash, color2: HC.slash2, edge: HC.edge, dur: 0.24, flip: hf < 0 });
        this.fx.slash(h.x + 175 * hf, h.centerY, { radius: 176, spread: 1.0, angle: rand(0.45, 0.05), width: 7, color: 0xffffff, color2: 0xffffff, edge: 0xffffff, dur: 0.17, flip: hf < 0 });
        this.fx.speedLines(h.x + 120 * hf, h.centerY, hf, 4, 1.1);
        let tickHit = false;
        for (const e of this.enemies) {
          if (e.alive && !e.dying && G.inFront(h.x, e.x, hf, 340) && G.inLane(e.y, h.y, G.LANE.hero + 22)) {
            const dmg = Math.round(h.atk * 1.35 * rand(1.05, 0.95));
            this.stats.damage += dmg;
            e.takeDamage(dmg, { crit: chance(0.3), knock: G.FEEL.skillTick.knock, dir: hf });
            tickHit = true;
          }
        }
        if (this.boss && this.boss.alive && !this.boss.dying && G.inFront(h.x, this.boss.x, hf, 470) && G.inLane(this.boss.y, h.y, G.LANE.boss + 22)) {
          const dmg = Math.round(h.atk * 1.2);
          this.stats.damage += dmg;
          this.boss.takeDamage(dmg, { kb: 30, dir: hf });
          tickHit = true;
        }
        if (G.Audio) G.Audio.play('slash', 1.3);
        if (tickHit) {
          if (this.time - this._skillFeelT >= G.FEEL.skillTick.minGap) {
            this._skillFeelT = this.time;
            this._feel('skill-tick', { stop: G.FEEL.skillTick.stop, shake: G.FEEL.skillTick.shake, shakeDur: G.FEEL.skillTick.shakeDur, punch: G.FEEL.skillTick.punch, dir: hf });
          }
          this.combo += 1; this.comboT = 2.4;
          this.stats.maxCombo = Math.max(this.stats.maxCombo, this.combo);
        }
      }
      if (this.kaelSkillActive < 0) this.kaelSkillActive = 0;
    }

    /* L — 성광 폭쇄 (도약 → 강타 · 줌인 · 1초 슬로우) */
    useSkill2() {
      const h = this.kael, C = this.char, u = C.ult;
      if (this.phase !== 'wave' && this.phase !== 'boss') return false;
      if (this.cooldowns.skill2 > 0 || h.mp < u.mp || h.state === 'dead' || h.state === 'ult') return false;
      if (this.kaelSkillActive > 0 || !['idle', 'move'].includes(h.state)) return false;
      h.mp -= u.mp;
      this.skillMax.skill2 = u.cd; this.cooldowns.skill2 = u.cd;
      h.state = 'ult'; h.stateT = 0;
      this._faceForAttack();
      const f = h.facing || 1;
      const target = this._densestTarget(true);
      const tx = target ? clamp(target.x, 300, 985) : clamp(h.x + 380 * f, 300, 985);
      const ty = target ? target.y : GROUND_Y;
      const dmg = Math.round(h.atk * u.dmg);
      const lock = { facing: f, fromX: h.x };
      const landX = clamp(tx - f * 150, 160, 1040);
      h.ultLunge = { from: h.x, to: landX, t0: 0.18, t1: 0.46 };
      this.ultLog.push({ t: +this.time.toFixed(2), ev: 'cast', tx: Math.round(tx), ty: Math.round(ty), from: Math.round(h.x), landX: Math.round(landX) });
      this.cutin = { kind: 'ult', t: 0, dur: 1.0, name: C.name + ' · ' + u.name, sub: u.en, color: C.colors.ult, portrait: A.tex.portraitKael };
      this.flashImpact(0.11, 0x77bdff);
      this.showPrompt(u.name, C.colors.slash2, 1.2);
      if (G.Audio) { G.Audio.play('ultCharge', 1); G.Audio.voice('kael_skill', 1); }
      this.zoomTo(1.08, 0.24, { x: (h.x + tx) / 2, y: ty - 140 });
      this.after(0.24, () => {
        if (this.phase !== 'wave' && this.phase !== 'boss') return;
        this.fx.rune(tx, ty - 9, 0x7951fe, 170, 0.84);
        this._spawnLia(tx - 150, ty - 2, 1.0);
        this.orbCharge(h);
      });
      this.after(0.62, () => this._ultImpact(tx, ty, C, u, dmg, lock, 'pillar', h));
      return true;
    }
    orbCharge(h) {
      const f = h.facing || 1;
      const cx0 = h.x + f * 46, cy0 = h.centerY - 26;
      this.fx.orb(cx0, cy0, { size: 96, dur: 0.60, color: 0x7ff4ff, core: 0xffffff, alpha: 0.50, grow: 2.0, spin: 3.4 });
      this.fx.disc(cx0, cy0, { color: 0x2f6bff, core: 0xffffff, size: 190, dur: 0.60, grow: 1.7, alpha: 0.20 });
      this.fx.disc(h.x, h.y - 6, { color: 0x3f7bff, size: 340, dur: 0.62, grow: 1.5, alpha: 0.18, squash: 0.34 });
      this.fx.band(h.x, h.y - 6, { color: 0x8ff0ff, radius: 210, dur: 0.58, squash: 0.34, alpha: 0.38, width: 1.1 });
      this.fx.band(h.x, h.y - 6, { color: 0xc3a4ff, radius: 165, dur: 0.58, squash: 0.34, alpha: 0.28, delay: 0.14 });
      for (let i = 0; i < 3; i++) {
        this.after(0.10 + i * 0.14, () => {
          const ax = h.x + f * rand(120, 40), ay = h.centerY - rand(80, 10);
          this.fx.bolt(ax, ay, ax + rand(60, -60), ay + rand(70, -70), { color: 0x9ff0ff, glow: 0x2f6bff, width: 3.0, dur: 0.12, segs: 5, jag: 0.3 });
        });
      }
      [0.24, 0.33, 0.41].forEach((tt, i) => this.after(tt, () => {
        if (h.state !== 'ult') return;
        this.fx.slash(h.x + f * 30, h.centerY - 20, { radius: 250, spread: 1.5, angle: (i - 1) * 0.5 - 0.2 * f, width: 30, dir: f, color: this.char.colors.ult, color2: this.char.colors.ult2, edge: 0xffffff, dur: 0.2, flip: f < 0 });
        this.fx.disc(h.x, h.centerY - 30, { color: this.char.colors.ult, core: 0xffffff, size: 210, dur: 0.34, grow: 2.0, alpha: 0.22 });
        this.fx.band(h.x, h.centerY - 30, { color: this.char.colors.ult2, radius: 175, dur: 0.34, alpha: 0.30, width: 0.95, squash: 1 });
        this.fx.sparkBurst(h.x + f * 20, h.centerY - 30, this.char.colors.ult2, 14, 560);
      }));
    }
    _ultImpact(tx, ty, C, u, dmg, lock, kind, h) {
      if (this.phase !== 'wave' && this.phase !== 'boss') return;
      this.zoomTo(1.42, 0.10, { x: tx, y: ty - 90 });
      this.after(0.05, () => {
        this.zoomTo(1.18, 0.24, { x: (h.x + tx) / 2, y: ty - 140 });
      });
      this.punch(0.055, 0.24);
      this.shake(26, 0.66, { dirY: 0.55 });
      this.flashImpact(0.28, 0xffffff);
      this.slowT = Math.max(this.slowT || 0, 1.0);
      this.ultLog.push({ t: +this.time.toFixed(2), ev: 'impact', zoom: 1.42, slow: 1.0 });
      /* ② 면 중심 이펙트 */
      this.fx.disc(tx, ty - 96, { color: 0x4f9cff, core: 0xd6f2ff, size: 320, dur: 0.60, grow: 2.0, alpha: 0.52 });
      this.fx.disc(tx, ty - 12, { color: 0x2f6bff, size: 440, dur: 0.76, grow: 1.8, alpha: 0.42, squash: 0.32 });
      this.fx.disc(tx, ty - 40, { color: 0x9f7bff, size: 260, dur: 0.80, grow: 2.1, alpha: 0.30, squash: 0.75 });
      this.fx.band(tx, ty - 8, { color: 0x9fe9ff, radius: 330, dur: 0.58, squash: 0.32, alpha: 1.0, width: 2.2 });
      this.fx.band(tx, ty - 8, { color: 0x2fb8ff, radius: 460, dur: 0.74, squash: 0.32, alpha: 0.85, width: 1.9, delay: 0.05 });
      this.fx.band(tx, ty - 8, { color: 0x8a4dff, radius: 600, dur: 0.92, squash: 0.32, alpha: 0.62, width: 1.6, delay: 0.12 });
      this.fx.band(tx, ty - 8, { color: 0xffb03a, radius: 730, dur: 1.08, squash: 0.32, alpha: 0.40, width: 1.3, delay: 0.2 });
      this.fx.dome(tx, ty - 4, { w: 420, h: 250, color: 0x3fc6ff, core: 0xd8f6ff, alpha: 0.42 });
      this.fx.dome(tx, ty - 4, { w: 300, h: 185, color: 0x8f6bff, core: 0xd8c6ff, alpha: 0.32, delay: 0.08 });
      this.fx.orb(tx, ty - 100, { size: 150, dur: 0.64, color: 0xffcf6a, core: 0xfff2cc, grow: 2.0, alpha: 0.34, spin: -3.0 });
      for (let i = 0; i < 7; i++) {
        const a = i * TAU / 7 + 0.3;
        this.fx.disc(tx + Math.cos(a) * 140, ty - 76 + Math.sin(a) * 60, { color: i % 2 ? 0x6fd6ff : 0xa98bff, core: 0xffffff, size: 130, dur: 0.62, grow: 1.7, alpha: 0.22, squash: 0.8, delay: 0.03 * i });
      }
      this.fx.lightning(tx, ty - 6, { count: 5, spread: 110, width: 4.4, dur: 0.26, height: 560, color: 0x8ff0ff, glow: 0x2f6bff });
      this.after(0.05, () => this.fx.lightning(tx - 130, ty - 4, { count: 2, spread: 55, width: 3.0, dur: 0.20, height: 470, color: 0xc3a4ff, glow: 0x7a4bff }));
      this.after(0.11, () => this.fx.lightning(tx + 140, ty - 4, { count: 2, spread: 55, width: 3.0, dur: 0.20, height: 470, color: 0xffe0a0, glow: 0xff9d3d }));
      this.after(0.18, () => this.fx.sparkBurst(tx, ty - 85, C.colors.ult2, 60, 780));
      this.after(0.18, () => this.shake(18, 0.42, { dirY: 0.6 }));
      this.after(1.4, () => { if (this.phase === 'wave' || this.phase === 'boss') this.zoomTo(1.0, 0.4); });
      this.fx.glowFx(tx, ty - 80, 0xffffff, 130, 0.24, { alpha: 0.34 });
      this.fx.glowFx(tx, ty - 80, C.colors.ult2, 340, 0.50, { alpha: 0.22 });
      this.fx.sparkBurst(tx, ty - 90, 0xffffff, 40, 1180, -Math.PI / 2, { spread: 1.5 });
      this.fx.sparkBurst(tx, ty - 20, C.colors.ult2, 34, 820);
      this.fx.pillar(tx, ty - 7, 0x8250ff, 640, 0.60, 145);
      this.fx.pillar(tx, ty - 7, 0xddd2ff, 590, 0.36, 48);
      this.fx.shockRing(tx, ty - 5, 0xbf98ff, 420, 0.53);
      this.fx.ring(tx, ty - 10, C.colors.ult, 400, 0.8, 12, 0.42);
      this.fx.debris(tx, ty - 7, 14, 0xd1b4ff, 1.15);
      if (G.Audio) { G.Audio.play('ultBlast', 1); this.after(0.07, () => G.Audio.play('ultZap', 0.9)); }
      const n = this._skillHit(tx, ty, u.radius || 280, dmg, { crit: true, color: C.colors.ult, knock: G.FEEL.ult.knock, ...lock });
      this.ultLog.push({ t: +this.time.toFixed(2), ev: 'hit', n, dmg });
    }
    _skillHit(cx, cy, radius, dmg, opts = {}) {
      const h = this.kael;
      const hf = opts.facing != null ? opts.facing : ((h && h.facing) || 1);
      const hx = opts.fromX != null ? opts.fromX : (h ? h.x : cx);
      const front = (x) => G.inFront(hx, x, hf, 1e9);
      let n = 0;
      for (const e of this.enemies) {
        if (!e.alive || e.dying || !front(e.x)) continue;
        if (Math.abs(e.x - cx) < radius && Math.abs(e.y - cy) < radius * 0.75) {
          n++;
          this.stats.damage += dmg;
          const dir = Math.sign(e.x - cx) || 1;
          e.takeDamage(dmg, { crit: !!opts.crit, color: opts.color, knock: opts.knock, dir, stun: opts.stun });
          this._coopGain(G.COOP.hitGain);
        }
      }
      if (this.boss && this.boss.alive && !this.boss.dying && front(this.boss.x) &&
          Math.abs(this.boss.x - cx) < radius + 40 && Math.abs(this.boss.y - cy) < radius * 0.75) {
        this.stats.damage += dmg;
        const dir = Math.sign(this.boss.x - cx) || 1;
        this.boss.takeDamage(dmg, { crit: !!opts.crit, kb: opts.knock ? opts.knock * 0.12 : 40, dir });
        n++;
        this._coopGain(G.COOP.hitGain);
      }
      if (n) {
        this.hitStop = Math.max(this.hitStop, 0.05);
        this.shake(11, 0.32, { dirX: hf });
        this.punch(0.026, 0.18);
        this.flashImpact(0.16, opts.color == null ? 0x9fd6ff : opts.color, 0.1);
        this.fx.impactCross(cx, cy - 46, { size: clamp(radius * 0.62, 150, 260), angle: 0.72, color: opts.color == null ? 0x9fd6ff : opts.color, dur: 0.22, glow: 0.5, squash: 0.92 });
        this.combo += n; this.comboT = 2.6;
        this.stats.maxCombo = Math.max(this.stats.maxCombo, this.combo);
        if (G.Audio) G.Audio.play('hit', 1.2);
      }
      return n;
    }

    /* R — 리아 성광 협공 */
    _coopGain(n) { this.coopGauge = Math.min(G.COOP.max, this.coopGauge + n); }
    coopReady() { return this.coopGauge >= G.COOP.max && this.coopCd <= 0 && this.coopActive <= 0; }
    useCoop() {
      if (this.phase !== 'wave' && this.phase !== 'boss') return false;
      if (!this.coopReady() || this.kael.state === 'dead') return false;
      const C = G.COOP, h = this.kael;
      this.coopGauge = 0; this.coopActive = C.dur; this.coopCd = C.cd; this.coopUses++;
      const heal = Math.round(h.hpMax * C.healPct);
      h.hp = Math.min(h.hpMax, h.hp + heal);
      this.fx.popText(h.x, h.y - 150, '+' + heal + ' 회복', { color: 0x8effc0, size: 26, dur: 0.9 });
      this.fx.ring(h.x, h.y - 8, 0xffd166, 360, 0.7, 8, 0.4);
      this.fx.ring(h.x, h.y - 10, 0xffffff, 220, 0.5, 4, 0.4);
      this.fx.sparkBurst(h.x, h.y - 90, 0xffe9a8, 26, 420);
      this.cutin = { kind: 'coop', t: 0, dur: 1.12, name: '리아 · 성광 협공', sub: 'STARLIGHT CO-OP', color: 0xffd166, portrait: A.tex.portraitLia };
      this.flashImpact(0.16, 0xffe7aa);
      this.showPrompt('성광 협공', 0xffd166, 1.2);
      this.coopLog.push({ t: +this.time.toFixed(2), ev: 'use', heal });
      if (G.Audio) { G.Audio.play('magic', 1.12); G.Audio.voice('lia_ult', 0.9); }
      return true;
    }
    _updateCoop(dt) {
      this.coopCd = Math.max(0, this.coopCd - dt);
      if (this.phase === 'wave' || this.phase === 'boss') {
        if (this.coopActive > 0) {
          this.coopActive = Math.max(0, this.coopActive - dt);
          if (this.coopActive === 0) this.fx.ring(this.kael.x, this.kael.y - 8, 0xffd166, 300, 0.6, 6, 0.4);
        }
        if (this.kael && this.kael.state !== 'dead') this._coopGain(G.COOP.fill * dt);
      } else if (this.coopActive > 0) { this.coopActive = 0; }
    }
    _coopFollow(target, hero, isBoss) {
      if (this.coopActive <= 0) return;
      if (this.time - this._coopFollowT < G.COOP.followGap) return;
      this._coopFollowT = this.time;
      this.after(G.COOP.followDelay, () => {
        if (this.coopActive <= 0 || !target.alive || target.dying) return;
        const dmg = Math.round(hero.atk * G.COOP.followMul * rand(1.05, 0.95));
        this.stats.damage += dmg;
        target.takeDamage(dmg, { crit: false, color: 0xffe9a8, knock: isBoss ? 0 : 60, dir: Math.sign(target.x - hero.x) || 1 });
        this.fx.hitSpark(target.x + rand(20, -20), target.centerY, 0xffe9a8, 0.55, 0.16);
        this.fx.star?.(target.x, target.centerY);
      });
    }
    _spawnLia(x, y, dur) {
      // 협동·궁극 연출용 리아 (짧게 등장)
      this.liaSummon = { x, y, t: 0, dur: dur || 1.5, active: true };
      this.fx.ring(x, y - 8, 0xcfb8ff, 170, 0.6, 6, 0.42);
      this.fx.sparkBurst(x, y - 90, 0xd9c8ff, 16, 280);
    }

    /* ---------------- waves / boss ---------------- */
    spawnWave() {
      this.waveIndex++;
      const cfg = this.waves[Math.min(this.waveIndex, this.waves.length - 1)];
      const zi = cfg.zone || 0;
      if (zi !== this.zoneIndex) {
        this.zoneIndex = zi;
        const z = this.zones[zi];
        if (z) {
          this.banner = { text: z.name, sub: '1스테이지 · ' + this.stage.name, t: 0, dur: 2.2, color: 0xffe9a8 };
          this.flashImpact(0.10, 0xffe9a8);
          if (this.kael) {
            this.fx.ring(this.kael.x, this.kael.y - 8, 0xffd166, 260, 0.6, 6, 0.4);
            this.fx.sparkBurst(this.kael.x, this.kael.y - 90, 0xffe9a8, 16, 320);
          }
          if (G.Audio) G.Audio.play('ui', 1.1);
        }
      }
      for (let i = 0; i < cfg.count; i++) {
        const side = i % 2 === 0 ? 'right' : 'left';
        const delay = (cfg.dual && i < 2) ? rand(0.18, 0) : i * rand(0.28, 0.12) + rand(0.2, 0);
        const elite = cfg.elite && i >= cfg.count - cfg.elite ? 'elite' : 'scout';
        this.after(delay, () => {
          if (this.phase !== 'wave') return;
          this._spawnEnemy(cfg, null, elite, side);
        });
      }
      this.log.push({ t: +this.time.toFixed(2), ev: 'wave', i: this.waveIndex, count: cfg.count });
    }
    _spawnEnemy(cfg, x, variant, side) {
      const s = side === 'left' ? 'left' : 'right';
      const e = new Enemy(this, {
        variant: variant || 'scout', hp: cfg.hp + this.waveIndex * 12, atk: cfg.atk,
        x: x == null ? G.spawnX(s) : x,
        y: GROUND_Y - 2 + rand(G.SPAWN.lane, -G.SPAWN.lane),
        facing: s === 'left' ? 1 : -1, lv: 2 + Math.min(3, this.waveIndex),
      });
      this.enemies.push(e);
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
      this.phase = 'bossIntro'; this.phaseT = 0;
      this.banner = { text: 'BOSS · ' + (this.stage.bossTitle || '그림자 군주 아르카논'), sub: this.stage.bossArea, t: 0, dur: 2.6, color: 0xff9aa6 };
      this.zoneIndex = Math.max(0, this.zones.length - 1);
      if (G.Audio) G.Audio.play('bossRoar', 1);
      this.shake(14, 0.9, { dirY: 0.5 });
      this.punch(0.03, 0.3);
      this.zoomTo(1.06, 1.4);
      this.enemies.forEach((e) => { if (e.alive && !e.dying) e.die(); });
      this.after(0.7, () => {
        this.boss = new Boss(this, { hp: this.stage.bossHp || 24000, x: 820 });
        this.bossSpawned = true;
        this.fx.shockRing(820, GROUND_Y - 10, 0xff3355, 300, 0.9);
        this.fx.sparkBurst(820, GROUND_Y - 180, 0xff6b4a, 34, 620);
        this.fx.debris(820, GROUND_Y - 6, 12, 0xff8a6a, 1.3);
      });
      this.after(2.1, () => {
        if (this.phase !== 'bossIntro') return;
        this.phase = 'boss';
        this.timeLeft = this.stage.bossTime || 180;
        this.showPrompt('보스 등장!', 0xff8a99, 1.6);
      });
    }
    onEnemyKilled(e) {
      this.stats.kills++;
      this._coopGain(G.COOP.killGain);
      if (G.Audio) G.Audio.play('kill', 1);
    }
    onBossKilled(b) {
      this.slowT = 1.4; this.hitStop = Math.max(this.hitStop, 0.18);
      this.shake(22, 1.2); this.punch(0.05, 0.3);
      this.flashImpact(0.3, 0xffffff, 0.12);
      this.fx.shockRing(b.x, b.y - 8, 0xffffff, 700, 0.9);
      this.fx.ring(b.x, b.y - 8, 0xff6b4a, 520, 0.9, 12, 0.42);
      this.fx.sparkBurst(b.x, b.centerY, 0xffd0b0, 60, 900);
      this.fx.debris(b.x, b.y - 8, 24, 0xff8a6a, 1.5);
      this.fx.pillar(b.x, b.y - 6, 0xff8a6a, 700, 0.8, 200);
      this.zoomTo(1.0, 0.8);
      if (G.Audio) G.Audio.play('ultBlast', 0.9);
      this.after(1.7, () => this._victory());
    }
    onBossPhaseTransition(boss, idx) {
      const P = G.BOSS_PHASES[idx];
      this.bossPhaseLog.push({ t: +this.time.toFixed(2), idx, key: P.key, hp: Math.round(boss.hp) });
      this.cutin = { kind: 'phase', t: 0, dur: 1.95, name: P.cut ? P.cut.move : P.label, sub: P.cut ? P.cut.en : 'PHASE', color: 0xff5566, portrait: A.tex.portraitBoss };
      this.shake(16, 0.9, { dirY: 0.5 });
      this.punch(0.04, 0.3);
      this.flashImpact(0.2, 0xff3355, 0.14);
      this.fx.shockRing(boss.x, boss.y - 8, 0xff3355, 420, 0.8);
      this.fx.sparkBurst(boss.x, boss.centerY, 0xff6b4a, 40, 700);
      this.showPrompt(P.label + ' 돌입', 0xff8a99, 1.4);
      if (G.Audio) G.Audio.play('bossRoar', 1);
      this.after(1.28, () => {
        if (P.cut) this.dialogue = { name: '아르카논', text: P.cut.line, t: 0, dur: 3.2 };
      });
      this.after(1.7, () => { boss.phaseLock = 0; });
    }
    _victory() {
      if (this.phase === 'victory') return;
      this.phase = 'victory';
      this.result = { win: true, time: Math.round(this.time), maxCombo: this.stats.maxCombo, damage: Math.round(this.stats.damage), kills: this.stats.kills,
        reward: this.stage.reward, hp: Math.round(this.kael.hp) };
      this.cam.zoom = 1; this.cam.zoomTo = 1; this.cam.zoomT = 1; this.cam.punch = 0; this.cam.punchT = 0; this.cam.shake = 0; this.cam.shakeT = 0;
      if (G.Audio) { G.Audio.play('victory', 1); G.Audio.bgm('off'); }
    }
    _defeat(reason) {
      if (this.phase === 'defeat' || this.phase === 'victory') return;
      this.phase = 'defeat';
      this.result = { win: false, reason: reason || '시간 초과', time: Math.round(this.time), maxCombo: this.stats.maxCombo, damage: Math.round(this.stats.damage), kills: this.stats.kills };
      this.cam.zoom = 1; this.cam.zoomTo = 1; this.cam.zoomT = 1; this.cam.punch = 0; this.cam.punchT = 0;
      if (G.Audio) { G.Audio.play('defeat', 1); G.Audio.bgm('off'); }
    }

    /* ---------------- auto play ---------------- */
    _autoBossAvoid(dt) {
      // 보스 예고 위협 회피: 장판 밖으로 걸어가거나(stepX/stepY), 점프, 회피
      const b = this.boss, h = this.kael;
      if (!b || !b.alive || b.dying || b.state !== 'windup' || !b.cfgP) return false;
      const kind = b.kind, cfg = b.cfgP;
      const left = cfg.tele - b.stateT;
      let tx = null, ty = null;
      if (kind === 'slam' || kind === 'perfect' || kind === 'combo') { tx = b.teleTarget.x; ty = b.teleTarget.y; }
      else if (kind === 'multi') { /* 가장 먼저 터지는 장판 */ const q = b.teleTargets.find((q) => !q.done); if (q) { tx = q.x; ty = q.y; } }
      else if (kind === 'line') {
        const dxl = Math.cos(b.lineDir), dyl = Math.sin(b.lineDir);
        // 선에서 벗어나는 방향으로 깊이 이동
        const nx = -dyl, ny = dxl;
        const side = Math.sign((h.x - b.x) * nx + (h.y - b.y) * ny) || 1;
        this.manualMove = true; this.avoiding = true;
        h.move(nx * side * G.AUTO.stepX, ny * side * G.AUTO.stepY * 3.4, dt);
        return true;
      } else if (kind === 'stomp') {
        // 파도가 다가오는 반대 방향 / 점프
        if (left < 0.6) h.jump();
        return true;
      }
      if (tx == null) return false;
      const r = (kind === 'multi' ? b.teleTargets.find((q) => !q.done)?.r || cfg.radius : cfg.radius) + G.AUTO.margin;
      const dx = h.x - tx, dy = (h.y - ty) / 0.62;
      const inside = Math.hypot(dx, dy / 0.62) < r + 14;
      if (!inside) return false;
      this.avoiding = true; this.manualMove = true;
      if (left <= G.AUTO.dodgeIn && h.dodgeCD <= 0 && h.state !== 'attack') { this._tryDodge(0, 0); return true; }
      if (left >= G.AUTO.jumpFrom && left <= G.AUTO.jumpTo && h.z <= 0 && h.vz <= 0) { h.jump(); return true; }
      // 밖으로: 가로 우선, 부족하면 깊이로
      const needX = r + 26 - Math.abs(h.x - tx);
      const dirX = Math.sign(h.x - tx) || 1;
      const dirY = Math.sign(h.y - ty) || 1;
      if (needX > 0) h.move(dirX * G.AUTO.stepX, 0, dt);
      else h.move(0, dirY * G.AUTO.stepY * 2.2, dt);
      return true;
    }
    _autoAI(dt) {
      const t = this._autoTarget(), h = this.kael;
      if (!t || !t.inRange || h.state === 'dead' || h.state === 'attack' || h.state === 'cast' || h.state === 'dodge' || h.state === 'ult') return;
      if (t.dx) h.facing = Math.sign(t.dx);
      if (this.coopReady() && Math.abs(t.dx) < G.COOP.followRange && (h.hp < h.hpMax * 0.7 || t.isBoss || this.enemies.length >= 3)) {
        if (this.useCoop()) return;
      }
      if (this.cooldowns.skill2 <= 0 && h.mp >= 40 && this.kaelSkillActive <= 0 && Math.abs(t.dx) < 420) {
        if (this.useSkill2()) return;
      }
      if (this.cooldowns.skill1 <= 0 && h.mp >= 25 && Math.abs(t.dx) < 330) {
        if (this.useSkill1()) return;
      }
      if (this.atkCD <= 0) this._tryAttack(t.e);
    }
    _autoMoveAI(dt) {
      if (this.avoiding) return;
      const t = this._autoTarget(), h = this.kael;
      if (!t) { if (h.vx || h.vy || h.state === 'move') h.move(0, 0, dt); return; }
      if (h.state === 'ult') return;
      if (t.dx) h.facing = Math.sign(t.dx);
      const absDx = Math.abs(t.dx), maxR = t.isBoss ? 250 : 200, minR = t.isBoss ? 150 : 95;
      let mx = 0, my = 0;
      if (absDx > maxR) mx = Math.sign(t.dx);
      else if (absDx < minR) mx = -Math.sign(t.dx);
      const dy = t.dy;
      if (Math.abs(dy) > 16) my = Math.sign(dy);
      if (mx || my) {
        const len = Math.hypot(mx, my) || 1;
        const sp = 260;
        h.moveSpeed = Math.abs(mx) * sp;
        h.move(mx / len * sp * 0.9, my / len * sp * 0.55, dt);
      } else if (h.vx || h.vy || h.state === 'move') {
        h.move(0, 0, dt);
      }
    }

    togglePause() {
      if (this.phase !== 'wave' && this.phase !== 'boss' && this.phase !== 'bossIntro') return;
      this.paused = !this.paused;
    }
    cycleAuto() {
      const i = AUTO_CYCLE.indexOf(this.autoMode);
      this.autoMode = AUTO_CYCLE[(i + 1) % AUTO_CYCLE.length];
      const msg = { full: 'AUTO · 완전 자동', counter: 'AUTO · 반격만 수동', manual: 'MANUAL · 완전 수동' }[this.autoMode];
      this.showPrompt(msg, this.autoMode === 'manual' ? 0xffb0a0 : 0x9fe8ff, 1.2);
    }

    /* ---------------- main update ---------------- */
    update(realDt) {
      realDt = Math.min(realDt, 0.05);
      this.timeReal += realDt;
      if (this.flashFx.t > 0) this.flashFx.t = Math.max(0, this.flashFx.t - realDt);
      this._updateCam(realDt);
      this._updateAmbient(realDt);
      if (this.banner.t < this.banner.dur) this.banner.t += realDt;
      if (this.prompt.t < this.prompt.dur) this.prompt.t += realDt;
      if (this.cutin) {
        this.cutin.t += realDt;
        if (this.cutin.t > this.cutin.dur) this.cutin = null;
      }
      if (this.dialogue) {
        this.dialogue.t += realDt;
        if (this.dialogue.t > this.dialogue.dur) this.dialogue = null;
      }
      if (this.phase === 'title' || this.phase === 'victory' || this.phase === 'defeat') {
        // 타이틀·결과: fx·카메라만 부드럽게 흐른다
        this.fx.update(realDt);
        if (this.kael) { this.kael.update(realDt); }
        return;
      }
      // 일시정지·소리·오토는 멈춘 동안에도 입력을 받는다
      if (this.input.pause) { this.input.pause = false; this.togglePause(); }
      if (this.input.mute) { this.input.mute = false; this.muted = !this.muted; if (G.Audio) G.Audio.setMuted(this.muted); }
      if (this.input.auto && !this.paused) { this.input.auto = false; this.cycleAuto(); }
      if (this.paused) { this.input = newInput(); return; }

      let dt = realDt;
      if (this.hitStop > 0) {
        this.hitStop = Math.max(0, this.hitStop - realDt);
        dt = 0;
        if (this.hitStop === 0 && this._pendingSettle) {
          const s = this._pendingSettle; this._pendingSettle = null;
          this.shake(s.amp, s.dur, { dirX: s.dir });
        }
      }
      if (this.slowT > 0) { this.slowT -= realDt; dt *= 0.35; }
      if (this.dodgeFxCd > 0) this.dodgeFxCd = Math.max(0, this.dodgeFxCd - realDt);
      if (this.dodgePerfectT > 0) this.dodgePerfectT = Math.max(0, this.dodgePerfectT - realDt);

      this._processTimers(dt);

      // 입력 소비
      const inp = this.input; this.input = newInput();
      const k = this.keys;
      let mx = 0, my = 0;
      const kx = (k['ArrowRight'] || k['d'] ? 1 : 0) - (k['ArrowLeft'] || k['a'] ? 1 : 0);
      const ky = (k['s'] ? 1 : 0) - (k['w'] ? 1 : 0);
      if (kx || ky) { const len = Math.hypot(kx, ky) || 1; mx = kx / len; my = ky / len; }
      if (this.touchHold) {
        if (this.touchHold.left) mx = -1, my = 0;
        if (this.touchHold.right) mx = 1, my = 0;
      }
      const manualMove = Math.abs(mx) > 0.12 || Math.abs(my) > 0.12;
      this.manualMove = manualMove;
      this.avoiding = false;

      if (this.phase === 'wave' || this.phase === 'boss' || this.phase === 'bossIntro') this.timeLeft = Math.max(0, this.timeLeft - dt);
      if (this.phase === 'wave' && this.timeLeft <= 0) this.enterBossPhase();
      if (this.phase === 'boss' && this.timeLeft <= 0) this._defeat('시간 초과');

      if (dt === 0) {
        // 히트스톱 중 입력은 보관
        for (const key of ['attack', 'skill1', 'skill2', 'dodge', 'potion', 'jump', 'coop']) if (inp[key]) this.queued[key] = true;
        return;
      }
      for (const key of ['attack', 'skill1', 'skill2', 'dodge', 'potion', 'jump', 'coop']) {
        if (this.queued[key]) { inp[key] = true; this.queued[key] = false; }
      }

      if (inp.potion) this.usePotion();
      if (inp.jump) this.kael.jump();
      if (inp.attack) this._tryAttack();
      if (this.attackBuffer > 0) {
        this.attackBuffer = Math.max(0, this.attackBuffer - dt);
        if (this.attackBuffer > 0) this._tryAttack();
      }
      if (inp.skill1) this.useSkill1();
      if (inp.skill2) this.useSkill2();
      if (inp.coop) this.useCoop();
      if (inp.dodge) this._tryDodge(mx, my);

      const kaelUlt = this.kael.state === 'ult';
      // 오토 위협 회피
      if (this.autoMode !== 'manual' && !kaelUlt && !manualMove) {
        // 적 예고: 잠근 방향·레인에 있으면 뒤로 빠지거나 회피
        const h = this.kael;
        const danger = this.enemies.find((e) => e.alive && !e.dying && e.state === 'windup' && G.inFront(e.x, h.x, e.atkDir || e.facing || -1, 210 + 26) && G.inLane(h.y, e.atkY == null ? e.y : e.atkY, G.LANE.enemy + 12));
        if (danger) {
          const left = danger.windupDur - danger.stateT;
          this.avoiding = true;
          if (left <= G.AUTO.dodgeIn && h.dodgeCD <= 0 && h.state !== 'attack') this._tryDodge(0, 0);
          else if (left <= 0.62 && left >= 0.06 && h.z <= 0 && h.vz <= 0) h.jump();
          else h.move(-(danger.atkDir || danger.facing || -1) * G.AUTO.stepX * 1.2, h.y < danger.y ? -G.AUTO.stepY * 2 : G.AUTO.stepY * 2, dt);
        } else {
          this._autoBossAvoid(dt);
        }
      }
      if (!inp.attack && !inp.dodge && !inp.jump && this.autoMode !== 'manual' && !kaelUlt && !manualMove && !this.avoiding) {
        if (this.autoMode === 'full') this._autoAI(dt);
        else if (this.autoMode === 'counter') { /* 반격만 수동: 공격은 사용자가 */ }
      }
      if (manualMove && !kaelUlt && this.kael.state !== 'dead') {
        const sp = 260;
        this.kael.moveSpeed = Math.abs(mx) * sp;
        this.kael.move(mx * sp, my * sp, dt);
      } else if (manualMove && kaelUlt) {
        // 궁극 도약 중엔 이동 불가
      } else if (this.autoMode === 'manual' && !kaelUlt && (this.kael.vx || this.kael.vy || this.kael.state === 'move')) {
        this.kael.move(0, 0, dt);
      } else if (this.autoMode !== 'manual' && !this.avoiding && !kaelUlt && !manualMove) {
        this._autoMoveAI(dt);
      }

      this.atkCD -= dt;
      if (this.atkCD <= 0.42) this.atkCD = Math.max(this.atkCD, 0);
      this.buffTime = Math.max(0, this.buffTime - dt);
      this.cooldowns.skill1 = Math.max(0, this.cooldowns.skill1 - dt);
      this.cooldowns.skill2 = Math.max(0, this.cooldowns.skill2 - dt);
      if (this.comboWindow > 0) {
        this.comboWindow -= dt;
        if (this.comboWindow <= 0) this.comboStep = 0;
      }

      this._kaelSkillTick(dt);
      this.kael.update(dt);
      this._updateCoop(dt);
      if (this.liaSummon && this.liaSummon.active) {
        this.liaSummon.t += dt;
        if (this.liaSummon.t >= this.liaSummon.dur) this.liaSummon.active = false;
      }
      if (this.coopActive > 0) {
        // 협동 파트너 리그는 카엘 옆에 선다
        this.liaVis = 1;
        const lx = clamp(this.kael.x - 96 * (this.kael.facing || 1), 120, 1040);
        const ly = clamp(this.kael.y - 6, 492, 664);
        this.liaRig.setFacing(this.kael.facing || 1);
        this.liaRig.setState(this.kael.state === 'ult' ? 'cast' : 'victory', clamp((this.time % 1.6) / 1.6, 0, 1), {});
        this.liaRig.update(dt);
        this.liaRig._drawX = lx; this.liaRig._drawY = ly;
      }
      if (this.liaSummon && this.liaSummon.active) {
        const L = this.liaSummon;
        const p = clamp(L.t / L.dur, 0, 1);
        const enter = clamp(L.t / 0.26, 0, 1), exit = clamp((L.t - (L.dur - 0.34)) / 0.34, 0, 1);
        this.liaRig.setFacing(1);
        this.liaRig.setState('cast', p, {});
        this.liaRig.update(dt);
        this.liaRig._drawX = L.x; this.liaRig._drawY = L.y - (1 - G.easeOutCubic(enter)) * 90 - G.easeInCubic(exit) * 70;
        this.liaRig._alpha = enter * (1 - exit);
        if (exit > 0 && chance(0.6)) this.fx.particle({ x: L.x + rand(60, -60), y: L.y - rand(230, 40), color: rgb(0xd9c8ff), size: rand(16, 6), vx: rand(50, -50), vy: rand(-30, -140), life: 0.5, add: true });
      } else if (this.coopActive <= 0) this.liaRig._alpha = 0;

      this.fx.update(dt);
      for (const e of this.enemies) if (e.alive || e.dying) e.update(dt, this.time, this.kael);
      for (let i = this.enemies.length - 1; i >= 0; i--) if (this.enemies[i].dead) this.enemies.splice(i, 1);
      if (this.boss && (this.boss.alive || this.boss.dying)) this.boss.update(dt, this.time, this.kael);

      if (this.phase === 'bossIntro') {
        this.phaseT = (this.phaseT || 0) + dt;
      }
      // 웨이브 진행
      if (this.phase === 'wave') {
        const alive = this.enemies.filter((e) => e.alive && !e.dying).length;
        if (alive === 0 && this.timers.length === 0) {
          this.nextWaveDelay -= dt;
          if (this.nextWaveDelay <= 0) {
            if (this.waveIndex + 1 >= this.waves.length) this.enterBossPhase();
            else { this.spawnWave(); this.nextWaveDelay = 1.2; }
          }
        }
      }
      // 콤보 타이머
      if (this.comboT > 0) { this.comboT -= dt; if (this.comboT <= 0) this.combo = 0; }
      this.time += dt;
    }

    _updateAmbient(dt) {
      for (const e of this.embers) {
        e.t += dt;
        e.x += (e.vx + Math.sin((this.timeReal + e.wob) * 1.3) * 14) * dt;
        e.y += e.vy * dt;
        if (e.t > e.life) Object.assign(e, this._newEmber(false));
      }
      for (const m of this.motes) {
        m.y -= m.vy * dt; m.x += (m.vx + Math.sin(this.timeReal * 0.8 + m.wob) * 8) * dt;
        if (m.y < 30) { m.y = 640; m.x = rand(1180, 640); }
      }
    }

    /* ============================================================
     * 렌더
     * ============================================================ */
    draw() {
      const gl = this.gl;
      gl.begin();
      gl.setCamera(this.camOut);
      gl.setProj('world');
      this._drawBackdrop(gl);
      this._drawGroundFx(gl);
      // 액터 (y 정렬)
      const actors = [];
      if (this.phase === 'title') {
        actors.push({ kind: 'titleHero', y: this.kael.y });
      } else {
        if (this.kael) actors.push({ kind: 'hero', y: this.kael.y });
        for (const e of this.enemies) if (e.alive || e.dying) actors.push({ kind: 'enemy', e, y: e.y });
        if (this.boss && (this.boss.alive || this.boss.dying)) actors.push({ kind: 'boss', y: this.boss.y });
        if (this.coopActive > 0) actors.push({ kind: 'lia', y: this.kael.y - 3 });
        if (this.liaSummon && this.liaSummon.active) actors.push({ kind: 'liaSummon', y: this.liaSummon.y - 1 });
      }
      actors.sort((a, b) => a.y - b.y);
      for (const a of actors) this._drawActor(gl, a);
      this.fx.drawFx(gl);
      this._drawEmbers(gl);
      this._drawFront(gl);
      // UI
      gl.setProj('ui');
      this._drawFlash(gl);
      G.Hud.draw(gl, this);
      gl.flush();
      return gl.drawCalls;
    }

    _drawBackdrop(gl) {
      const t = this.timeReal;
      // 성문 배경화 (scene.js 와 같은 배율·중심)
      const bgS = Math.max(W / 1672, H / 941) * 1.06;
      const dim = this.phase === 'title' ? 0.72 : 0.86;
      gl.draw('bg', 640, 360, 1672 * bgS, 941 * bgS, { tint: [0.80 * dim / 0.86, 0.86 * dim / 0.86, 1.0 * dim / 0.86], alpha: 1 });
      // 푸른 밤 글레이즈 (위 → 아래 보랏빛)
      gl.draw('gradV', 640, 360, 1280, 720, { tint: [0.05, 0.08, 0.24], alpha: 0.42, add: false });
      gl.draw('gradV', 640, 360, 1280, 720, { tint: [0.35, 0.18, 0.45], alpha: 0.18, add: false, flipY: true });
      // 성문 쪽 따뜻한 발광
      const warm = 0.20 + Math.sin(t * 0.9) * 0.035;
      gl.draw('glow', 880, 350, 1000, 620, { tint: [1, 0.6, 0.35], alpha: warm * dim, add: true });
      // 성문 빛줄기 4개
      const beams = [[760, -60, 300, 760, 0.20, 0.20], [900, -80, 210, 800, 0.10, 0.16], [1006, -60, 170, 720, 0.02, 0.12], [1128, -40, 240, 700, -0.12, 0.14]];
      for (let i = 0; i < beams.length; i++) {
        const [bx, by, bw, bh, rot, a] = beams[i];
        const fl = 0.8 + 0.2 * Math.sin(t * (0.4 + i * 0.07) + i * 1.7);
        gl.draw('beam', bx, by, bw, bh, { ax: 0.5, ay: 0, rot, tint: [1, 0.88, 0.72], alpha: a * fl * dim, add: true });
      }
      // 원경 안개
      gl.draw('mist', 640 + Math.sin(t * 0.06) * 40, 520, 1900, 520, { tint: [0.62, 0.71, 0.91], alpha: 0.20, add: false });
      // 지면 어둡게 (위는 투명 → 아래로 갈수록 짙게)
      gl.draw('gradV', 640, 720 - 170, 1280, 360, { tint: [0.02, 0.03, 0.07], alpha: 0.9, add: false, flipY: true });
      // 전투 영역 바닥 은은한 빛
      gl.draw('glow', 700, 612, 1200, 260, { tint: [0.35, 0.52, 0.85], alpha: 0.16, add: true });
      // 바닥 반사광 (수평 띠)
      gl.draw('glow', 640, 600, 1280, 140, { tint: [0.5, 0.65, 0.95], alpha: 0.12, add: true });
      // 바닥 안개 3겹
      for (let i = 0; i < 3; i++) {
        gl.draw('mist', 620 + i * 60 + Math.sin(t * (0.1 + i * 0.03) + i) * 60, 610 + i * 26, 1500 + i * 220, 260 - i * 40, { tint: i % 2 ? [0.62, 0.71, 0.91] : [0.75, 0.83, 1], alpha: 0.20 - i * 0.045, add: false });
      }
      // 2.5D 사각 링 가이드 (Step 8) — 사다리꼴 링 · 코너 마커 · 깊이선 · 타점 레인
      this._drawRingGuide(gl);
    }

    _drawRingGuide(gl) {
      // 원근: 위(470)가 좁고 아래(690)가 넓다
      const top = 470, bot = 690, laneY = [540, 636];
      const lerpX = (k, y) => { const t = (y - top) / (bot - top); return 104 + (1 - t) * 0; };
      // 외곽 사다리꼴: top 폭 220..1000, bottom 폭 84..1076
      const tx0 = 300, tx1 = 940, bx0 = 84, bx1 = 1076;
      const line = (x0, y0, x1, y1, color, alpha, w) => {
        const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, len = Math.hypot(x1 - x0, y1 - y0), ang = Math.atan2(y1 - y0, x1 - x0);
        gl.draw('white', cx, cy, len, w, { tint: color, alpha, add: true, rot: ang });
      };
      // 외곽 테두리
      line(tx0, top, tx1, top, [0.62, 0.86, 1], 0.55, 2.4);
      line(tx0, top, bx0, bot, [0.62, 0.86, 1], 0.55, 2.4);
      line(tx1, top, bx1, bot, [0.62, 0.86, 1], 0.55, 2.4);
      line(bx0, bot, bx1, bot, [0.62, 0.86, 1], 0.55, 2.4);
      // 안쪽 링
      line(tx0 + 26, top + 14, tx1 - 26, top + 14, [0.5, 0.78, 1], 0.30, 1.6);
      line(tx0 + 26, top + 14, bx0 + 26, bot - 14, [0.5, 0.78, 1], 0.30, 1.6);
      line(tx1 - 26, top + 14, bx1 - 26, bot - 14, [0.5, 0.78, 1], 0.30, 1.6);
      line(bx0 + 26, bot - 14, bx1 - 26, bot - 14, [0.5, 0.78, 1], 0.30, 1.6);
      // 깊이선 (레인 경계)
      for (const y of laneY) {
        const t = (y - top) / (bot - top);
        const x0 = tx0 + (bx0 - tx0) * t, x1 = tx1 + (bx1 - tx1) * t;
        line(x0, y, x1, y, [0.62, 0.86, 1], 0.22, 1.6);
      }
      // 중심선 (점선)
      for (let x = 260; x < 1020; x += 44) { const y = 588; const t = (y - top) / (bot - top); const x0 = tx0 + (bx0 - tx0) * t, x1 = tx1 + (bx1 - tx1) * t; if (x < x0 || x > x1) continue; line(x, y - 1, x + 16, y - 1, [0.8, 0.92, 1], 0.20, 1.4); }
      // 코너 마커
      for (const [cx, cy] of [[tx0, top], [tx1, top], [bx0, bot], [bx1, bot]]) {
        gl.draw('dot', cx, cy, 8, 8, { tint: [0.75, 0.92, 1], alpha: 0.85, add: true });
        gl.draw('ring', cx, cy, 22, 22, { tint: [0.6, 0.85, 1], alpha: 0.6, add: true });
      }
      // 중앙 표식
      gl.draw('ring', 580, 588, 120, 120 * 0.42, { tint: [0.55, 0.8, 1], alpha: 0.35, add: true });
      gl.draw('ring', 580, 588, 60, 60 * 0.42, { tint: [0.55, 0.8, 1], alpha: 0.30, add: true });
    }

    _drawGroundFx(gl) {
      this.fx.drawGround(gl);
      // 보스 예고 (telegraph)
      const b = this.boss;
      if (b && b.alive && !b.dying && b.state === 'windup' && b.cfgP) {
        const cfg = b.cfgP, kind = b.kind;
        const col = rgb(cfg.color);
        const pulse = 0.6 + 0.4 * Math.pow(Math.sin(b.stateT * 16), 2);
        const q = clamp(b.stateT / cfg.tele, 0, 1);
        if (kind === 'multi') {
          for (const tg of b.teleTargets) {
            if (tg.done || b.stateT >= tg.at + tg.dur) continue;
            const k = clamp(b.stateT / tg.at, 0, 1);
            const p2 = 0.5 + 0.5 * Math.pow(Math.sin(b.stateT * (14 + k * 10)), 2);
            gl.draw('dot', tg.x, tg.y, tg.r * 2, tg.r * 2 * 0.62, { tint: col, alpha: 0.10 + 0.16 * k, add: false });
            gl.draw('ring', tg.x, tg.y, tg.r * 2, tg.r * 2 * 0.62, { tint: col, alpha: 0.55 + 0.45 * p2, add: true, rot: b.stateT * 0.6 });
            gl.draw('ring', tg.x, tg.y, tg.r * 2 * k, tg.r * 2 * k * 0.62, { tint: [1, 0.8, 0.8], alpha: 0.5 * k, add: true });
            gl.draw('glow', tg.x, tg.y, tg.r * 2.3, tg.r * 2.3 * 0.62, { tint: col, alpha: 0.25 * p2, add: true });
          }
        } else if (kind === 'line') {
          const len = 640, wid = 124;
          const ang = b.lineDir;
          const cx = b.x + Math.cos(ang) * len / 2, cy = b.y + Math.sin(ang) * len / 2 * 0.5;
          gl.draw('white', cx, cy, len, wid, { tint: col, alpha: 0.18 + 0.16 * q, add: false, rot: Math.atan2(Math.sin(ang) * 0.5, Math.cos(ang)) });
          gl.draw('glow', cx, cy, len, wid * 1.7, { tint: col, alpha: 0.35 * pulse, add: true, rot: Math.atan2(Math.sin(ang) * 0.5, Math.cos(ang)) });
          const c2 = Math.cos(ang), s2 = Math.sin(ang) * 0.5;
          for (const off of [-wid / 2, wid / 2]) {
            const ox = -s2 * off / Math.hypot(c2, s2), oy = c2 * off / Math.hypot(c2, s2);
            gl.draw('streak', cx + ox, cy + oy, len, 16, { tint: col, alpha: 0.9 * pulse, add: true, rot: Math.atan2(s2, c2), ax: 0.5, ay: 0.5 });
          }
          // 화살촉 표시
          gl.draw('star4', b.x + Math.cos(ang) * 200, b.y + Math.sin(ang) * 100, 120, 90, { tint: col, alpha: 0.7 * pulse, add: true, rot: Math.atan2(s2, c2) });
        } else if (kind === 'stomp') {
          gl.draw('ring', b.x, b.y, 380, 380 * 0.42, { tint: col, alpha: 0.85 * pulse, add: true });
          gl.draw('ring', b.x, b.y, 380 * (0.5 + 0.5 * q), 380 * (0.5 + 0.5 * q) * 0.42, { tint: [1, 0.9, 0.7], alpha: 0.5 * q, add: true });
          gl.draw('glow', b.x, b.y, 520, 520 * 0.42, { tint: col, alpha: 0.3 * pulse, add: true });
        } else if (kind === 'slam' || kind === 'perfect' || kind === 'combo') {
          const tg = b.teleTarget, r = tg.r;
          gl.draw('dot', tg.x, tg.y, r * 2, r * 2 * 0.62, { tint: col, alpha: 0.10 + 0.16 * q, add: false });
          gl.draw('ring', tg.x, tg.y, r * 2, r * 2 * 0.62, { tint: col, alpha: 0.55 + 0.45 * pulse, add: true, rot: b.stateT * 0.5 });
          gl.draw('ring', tg.x, tg.y, r * 2 * q, r * 2 * q * 0.62, { tint: [1, 0.85, 0.85], alpha: 0.55 * q, add: true });
          gl.draw('glow', tg.x, tg.y, r * 2.3, r * 2.3 * 0.62, { tint: col, alpha: 0.25 * pulse, add: true });
          if (kind === 'perfect' && q > 0.55) {
            gl.draw('ring', tg.x, tg.y, r * 2 * 0.5, r * 2 * 0.5 * 0.62, { tint: [1, 1, 1], alpha: 0.7 * pulse, add: true });
          }
        }
      }
      // 발구르기 지진파
      if (b) for (const wv of b.waves) {
        gl.draw('ring', wv.x, wv.y, 192, 192 * 0.42 * 1.4, { tint: [1, 0.78, 0.35], alpha: 0.85, add: true });
        gl.draw('glow', wv.x, wv.y, 240, 240 * 0.42, { tint: [1, 0.78, 0.35], alpha: 0.4, add: true });
      }
    }

    _drawShadow(gl, x, y, w, alpha, tint) {
      const k = clamp(1 - (tint || 0) * 0.014, 0.4, 1.25);
      gl.draw('glow', x, y + 2, w * k, w * 0.30 * k, { tint: [0, 0, 0], alpha: (alpha == null ? 0.62 : alpha), add: false });
    }
    _drawFootRing(gl, x, y, w, color, alpha) {
      gl.draw('ring', x, y, w, w * 0.30, { tint: color, alpha: alpha == null ? 0.55 : alpha, add: true });
    }

    _drawActor(gl, a) {
      if (a.kind === 'titleHero') {
        const h = this.kael;
        this._drawShadow(gl, 1040, 620, 260, 0.55);
        this._drawFootRing(gl, 1040, 620, 190, [0.75, 0.92, 1], 0.35);
        h.rig.setFacing(-1);
        h.rig.setState('idle', 0, {});
        h.rig.update(0.016);
        gl.drawRig(h.rig, A.bodyTex.kael_basic, 1040, 620, 0, { weaponTex: A.weaponTex.kael_basic || null });
        return;
      }
      if (a.kind === 'hero') {
        const h = this.kael;
        if (h.state === 'dead' && h.stateT > 0.9) { /* 시체도 그린다 */ }
        this._drawShadow(gl, h.x, h.y, 196, 0.55, h.z * 0.12);
        gl.draw('glow', h.x, h.y - 2, 360 + Math.sin(this.timeReal * 2.2) * 12, 150, { tint: [0.44, 0.72, 1], alpha: 0.18 * (h.state === 'dodge' ? 0.4 : 1), add: true });
        this._drawFootRing(gl, h.x, h.y, 150, [0.75, 0.94, 1], 0.5 * (h.state === 'dodge' ? 0.5 : 1));
        if (this.coopActive > 0) {
          // 성광 결계 반원
          gl.draw('ring', h.x, h.y - 4, 380, 380 * 0.42, { tint: [1, 0.85, 0.5], alpha: 0.6 + 0.2 * Math.sin(this.timeReal * 8), add: true });
          gl.draw('glow', h.x, h.y - 4, 420, 420 * 0.42, { tint: [1, 0.8, 0.4], alpha: 0.16, add: true });
        }
        const alpha = h.state === 'dodge' ? 0.62 + 0.38 * Math.abs(Math.cos(clamp(h.stateT / 0.30, 0, 1) * Math.PI)) : (h.state === 'dead' ? 1 - 0.7 * clamp(h.stateT / 0.9, 0, 1) : 1);
        gl.drawRig(h.rig, A.bodyTex.kael_basic, h.x, h.y, h.z + (h.state === 'dead' ? 6 * clamp(h.stateT / 0.9, 0, 1) : 0), { weaponTex: A.weaponTex.kael_basic || null, alpha });
        // 무기 글로우 (공격 중)
        if (h.state === 'attack' || h.state === 'cast' || h.state === 'ult') {
          const gx = h.x + 60 * (h.facing || 1), gy = h.centerY + 10;
          gl.draw('glow', gx, gy, 150, 150, { tint: [0.62, 0.86, 1], alpha: 0.35, add: true });
        }
        return;
      }
      if (a.kind === 'enemy') {
        const e = a.e;
        const fade = e.dying ? 1 - clamp(e.stateT / 0.62, 0, 1) : (e.state === 'spawn' ? clamp(e.stateT / 0.5, 0, 1) : 1);
        this._drawShadow(gl, e.x, e.y, e.baseH * 1.05, 0.55 * fade);
        const halo = e.cfg.halo;
        gl.draw('glow', e.x, e.y - 2, e.baseH * 1.9, e.baseH * 0.8, { tint: rgb(halo), alpha: 0.16 * fade, add: true });
        this._drawFootRing(gl, e.x, e.y, e.baseH * 0.8, rgb(halo), 0.5 * fade);
        // 기절 별
        if (e.stunT > 0 && !e.dying) {
          for (let i = 0; i < 3; i++) {
            const ang = this.timeReal * 7 + i * TAU / 3;
            gl.draw('dot', e.x + Math.cos(ang) * 22, e.y - e.baseH - 22 + Math.sin(ang) * 7, 8, 8, { tint: [1, 0.91, 0.66], alpha: 0.95, add: true });
          }
          gl.draw('dot', e.x, e.y - e.baseH - 22, 8, 8, { tint: [1, 0.91, 0.66], alpha: 0.9, add: true });
        }
        // 예고 링
        if (e.state === 'windup' && !e.dying) {
          const p = clamp(e.stateT / e.windupDur, 0, 1);
          gl.draw('ring', e.x, e.y - e.baseH * 0.9, 40 + 22 * p, 40 + 22 * p, { tint: rgb(e.cfg.tele), alpha: 0.5 + 0.5 * Math.sin(p * 24), add: true });
          // 예고 공격 방향 표시
          const fx2 = e.x + 120 * (e.atkDir || e.facing || -1);
          gl.draw('streak', e.x, e.y - 4, 210, 26, { tint: rgb(e.cfg.tele), alpha: 0.35 + 0.3 * p, add: true, rot: (e.atkDir || e.facing || -1) > 0 ? 0 : Math.PI, ax: 0.5, ay: 0.5 });
          gl.draw('glow', fx2, e.y - 4, 120, 60, { tint: rgb(e.cfg.tele), alpha: 0.35 * p, add: true });
        }
        gl.drawRig(e.rig, A.bodyTex[e.cfg.rig], e.x, e.y, 0, { weaponTex: A.weaponTex[e.cfg.rig] || null, alpha: fade });
        // 머리 위 HP 바
        if (fade > 0.3) {
          const bx = e.x - 48, by = e.y - e.baseH - 22;
          gl.rect(bx, by, 96, 9, [0.08, 0.04, 0.07], 0.85);
          gl.rect(bx, by, 96, 2, [0.55, 0.36, 1.0], 0.5);
          const w = 92 * clamp(e.hp / e.hpMax, 0, 1);
          if (w > 1) gl.rect(bx + 2, by + 2, w, 5, [1, 0.23, 0.32], 0.95);
          gl.text('Lv.' + e.lv, e.x + 44, by - 8, { size: 11, color: '#ffd6dc', weight: 900, stroke: '#1a0308', sw: 3, align: 'right', alpha: fade });
        }
        return;
      }
      if (a.kind === 'boss') {
        const b = this.boss;
        const fade = b.dying ? 1 - clamp(b.stateT / 1.6, 0, 1) : (b.state === 'enter' ? clamp(b.stateT / 1.4, 0, 1) : 1);
        if (fade <= 0) return;
        this._drawShadow(gl, b.x, b.y, b.baseH * 1.1, 0.6 * fade);
        const auraA = (b.phaseIdx > 0 ? 0.26 : 0.16) + 0.08 * Math.sin(this.timeReal * 3.1);
        gl.draw('glow', b.x, b.y - 10, b.baseH * 2.1, b.baseH * 0.95, { tint: [1, 0.18, 0.22], alpha: auraA * fade, add: true });
        this._drawFootRing(gl, b.x, b.y, b.baseH * 0.9, b.phaseIdx > 0 ? [1, 0.3, 0.35] : [1, 0.45, 0.4], 0.55 * fade);
        // 보스 예고 시 오라 상승
        if (b.state === 'windup' && b.cfgP) {
          const p = clamp(b.stateT / b.cfgP.tele, 0, 1);
          gl.draw('glow', b.x, b.y - 150, b.baseH * 1.8, b.baseH * 1.1, { tint: [1, 0.2, 0.3], alpha: 0.18 + 0.28 * p, add: true });
        }
        gl.drawRig(b.rig, A.bodyTex.arcanon, b.x, b.y, 0, { weaponTex: A.weaponTex.arcanon || null, alpha: fade });
        if (this.phase !== 'title' && !b.dying) {
          // 다가오는 붉은 눈빛
          gl.draw('glow', b.x + 14 * (b.facing || -1), b.centerY - 30, 90, 90, { tint: [1, 0.25, 0.25], alpha: 0.35 + 0.15 * Math.sin(this.timeReal * 4), add: true });
        }
        return;
      }
      if (a.kind === 'lia' || a.kind === 'liaSummon') {
        const r = this.liaRig;
        const lx = r._drawX != null ? r._drawX : this.kael.x, ly = r._drawY != null ? r._drawY : this.kael.y;
        const al = a.kind === 'liaSummon' ? (r._alpha == null ? 1 : r._alpha) : 1;
        if (al <= 0.01) return;
        this._drawShadow(gl, lx, ly, 180, 0.4 * al);
        gl.draw('glow', lx, ly - 4, 280, 120, { tint: [0.85, 0.7, 1], alpha: 0.22 * al, add: true });
        this._drawFootRing(gl, lx, ly, 140, [0.9, 0.8, 1], 0.5 * al);
        gl.drawRig(r, A.bodyTex.lia_basic, lx, ly, 0, { weaponTex: A.weaponTex.lia_basic || null, alpha: al });
      }
    }

    _drawEmbers(gl) {
      for (const e of this.embers) {
        const k = clamp(1 - e.t / e.life, 0, 1);
        gl.draw('glow', e.x + Math.sin(e.t * 2 + e.wob) * 10, e.y, e.size * 2.4, e.size * 2.4, { tint: e.color, alpha: e.baseA * k, add: true });
      }
      for (const m of this.motes) {
        gl.draw('glow', m.x, m.y, m.size * 2, m.size * 2, { tint: m.color, alpha: m.a * (0.7 + 0.3 * Math.sin(this.timeReal * 2 + m.wob)), add: true });
      }
    }
    _drawFront(gl) {
      // 전경 안개 2겹
      gl.draw('mist', 640 + Math.sin(this.timeReal * 0.12) * 30, 705, 1700, 320, { tint: [0.56, 0.66, 0.85], alpha: 0.12, add: false });
      gl.draw('mist', 640 - Math.sin(this.timeReal * 0.1) * 36, 715, 1700, 280, { tint: [0.56, 0.66, 0.85], alpha: 0.08, add: false });
      // 비네트
      gl.draw('vignette', 640, 360, 1280, 720, { tint: [0, 0, 0], alpha: 0.78, add: false });
    }
    _drawFlash(gl) {
      const f = this.flashFx;
      if (f.t > 0) {
        const a = f.a * (f.t / f.dur);
        gl.rect(0, 0, W, H, f.color, a, false);
      }
    }
  }

  function newInput() {
    return { attack: false, skill1: false, skill2: false, dodge: false, potion: false, jump: false, coop: false, pause: false, mute: false, auto: false };
  }

  G.Game = Game;
  G.Hero = Hero;
  G.Enemy = Enemy;
  G.Boss = Boss;
  G.A = A;
  G.COMBO = COMBO;
  G.PATTERN = PATTERN;
})();
