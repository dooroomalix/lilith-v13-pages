/* fx.js — 《마지막 성문의 수호자》 2D WebGL 포트 · 이펙트/파티클
 * 본편 fx.js 의 대표 연출(검기 호 · 타격 섬광 · 충격 링 · 원판/띠/돔/기둥 · 번개 ·
 * 잔상 · 데미지 숫자 · 먼지)을 WebGL 절차 텍스처로 다시 그린다.
 */
(function () {
  const G = window.G = window.G || {};
  const TAU = Math.PI * 2;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const rand = (a = 1, b = 0) => b + Math.random() * (a - b);

  function rgb(hex) {
    if (Array.isArray(hex)) return hex;
    return [((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255];
  }
  function css(hex) {
    if (typeof hex === 'string') return hex;
    return '#' + ('000000' + (hex >>> 0).toString(16)).slice(-6);
  }

  class FX {
    constructor(game) {
      this.game = game;
      this.parts = [];
      this.fx = [];        // timed effects (drawn after actors)
      this.ground = [];    // drawn beneath actors (telegraphs / floor discs)
      this.ghosts = [];    // afterimages
      this.count = 0;
      this.kindCount = {};
      this.log = [];
    }

    _note(kind) {
      this.kindCount[kind] = (this.kindCount[kind] || 0) + 1;
      if (this.log.length < 60) this.log.push(kind);
    }

    add(e) {
      e.t = 0; e.dur = e.dur == null ? 0.3 : e.dur;
      this.fx.push(e);
      this._note(e.kind);
      return e;
    }
    addGround(e) {
      e.t = 0; e.dur = e.dur == null ? 0.3 : e.dur;
      this.ground.push(e);
      return e;
    }

    /* ---------------- particle helpers ---------------- */
    particle(p) {
      const o = Object.assign({ x: 0, y: 0, vx: 0, vy: 0, g: 0, drag: 0, size: 10, sizeEnd: null, color: [1, 1, 1], alpha: 1, t: 0, life: 0.4, kind: 'glow', add: true, rot: 0, rotV: 0, tex: null }, p);
      this.parts.push(o);
      this._note('p_' + o.kind);
      return o;
    }

    sparkBurst(x, y, color, count, speed, dirAngle, opts) {
      opts = opts || {};
      const spread = opts.spread == null ? 1.4 : opts.spread;
      const base = dirAngle == null ? null : dirAngle;
      for (let i = 0; i < count; i++) {
        const a = base == null ? rand(TAU) : base + rand(spread, -spread);
        const sp = speed * rand(1, 0.35);
        this.particle({
          x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp * 0.72, g: opts.g == null ? 360 : opts.g,
          drag: 2.6, size: rand(opts.size || 22, 8), sizeEnd: 0, color: rgb(color), alpha: 1, life: rand(0.42, 0.18),
          kind: 'dot', add: true, tex: null,
        });
        if (i % 2 === 0) {
          this.particle({
            x, y, vx: Math.cos(a) * sp * 0.9, vy: Math.sin(a) * sp * 0.6, g: 200, drag: 3.4,
            size: rand(26, 10), sizeEnd: 0, color: rgb(color), alpha: 0.9, life: rand(0.3, 0.12),
            kind: 'streak', add: true, rot: a,
          });
        }
      }
    }

    debris(x, y, count, color, power) {
      for (let i = 0; i < count; i++) {
        const a = -Math.PI / 2 + rand(1.15, -1.15);
        const sp = 380 * (power || 1) * rand(1, 0.4);
        this.particle({
          x: x + rand(30, -30), y: y - rand(30, 0), vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
          g: 1100, drag: 0.5, size: rand(10, 4), sizeEnd: 2, color: rgb(color), alpha: 1, life: rand(0.75, 0.4),
          kind: 'dot', add: false, rot: rand(TAU), rotV: rand(9, -9),
        });
      }
    }

    dust(x, y, dir, power) {
      const n = Math.round(3 + power * 3);
      for (let i = 0; i < n; i++) {
        this.particle({
          x: x + rand(18, -18), y: y - rand(6, 0), vx: -dir * rand(120, 20) * power + rand(20, -20), vy: rand(-16, -70) * power,
          g: -20, drag: 3.2, size: rand(46, 22) * power, sizeEnd: rand(70, 40) * power, color: [0.62, 0.72, 0.9],
          alpha: rand(0.30, 0.12), life: rand(0.55, 0.3), kind: 'glow', add: false,
        });
      }
    }

    speedLines(x, y, dir, count, power) {
      for (let i = 0; i < (count || 4); i++) {
        this.particle({
          x: x + rand(30, -30), y: y + rand(70, -70), vx: dir * rand(900, 420) * (power || 1), vy: rand(30, -30), g: 0, drag: 2.0,
          size: rand(120, 60) * (power || 1), sizeEnd: 20, color: [0.78, 0.9, 1], alpha: rand(0.6, 0.25), life: rand(0.22, 0.1),
          kind: 'streak', add: true, rot: dir >= 0 ? Math.PI : 0,
        });
      }
    }

    /* ---------------- big effect helpers ---------------- */
    slash(x, y, o) {
      o = o || {};
      return this.add({
        kind: 'slash', x, y,
        radius: o.radius || 170, spread: o.spread == null ? 1.2 : o.spread, angle: o.angle || 0,
        width: o.width || 18, color: rgb(o.color == null ? 0x2f6bff : o.color),
        color2: rgb(o.color2 == null ? 0x9fd6ff : o.color2), edge: rgb(o.edge == null ? 0xffd166 : o.edge),
        dur: o.dur || 0.2, flip: !!o.flip, flare: o.flare || 1, dir: o.dir || 1, blend: o.blend || 'add',
      });
    }
    ring(x, y, color, radius, dur, width, squash) {
      return this.add({ kind: 'ring', x, y, color: rgb(color), radius, dur: dur || 0.6, w: (width || 8) / 30, squash: squash == null ? 0.42 : squash });
    }
    shockRing(x, y, color, radius, dur) {
      return this.add({ kind: 'shockRing', x, y, color: rgb(color), radius, dur: dur || 0.5 });
    }
    disc(x, y, o) {
      o = o || {};
      return this.add({ kind: 'disc', x, y, color: rgb(o.color == null ? 0x4f9cff : o.color), core: o.core == null ? null : rgb(o.core),
        size: o.size || 300, dur: o.dur || 0.6, grow: o.grow || 1.8, alpha: o.alpha == null ? 0.5 : o.alpha, squash: o.squash == null ? 1 : o.squash, delay: o.delay || 0 });
    }
    band(x, y, o) {
      o = o || {};
      return this.add({ kind: 'band', x, y, color: rgb(o.color == null ? 0x9fe9ff : o.color), radius: o.radius || 300, dur: o.dur || 0.6,
        squash: o.squash == null ? 0.32 : o.squash, alpha: o.alpha == null ? 0.8 : o.alpha, width: o.width || 1.4, delay: o.delay || 0 });
    }
    dome(x, y, o) {
      o = o || {};
      return this.add({ kind: 'dome', x, y, w: o.w || 420, h: o.h || 250, color: rgb(o.color == null ? 0x3fc6ff : o.color), core: rgb(o.core == null ? 0xd8f6ff : o.core),
        alpha: o.alpha == null ? 0.4 : o.alpha, dur: o.dur || 0.5, delay: o.delay || 0 });
    }
    orb(x, y, o) {
      o = o || {};
      return this.add({ kind: 'orb', x, y, size: o.size || 110, dur: o.dur || 0.55, color: rgb(o.color == null ? 0x7ff4ff : o.color), core: rgb(o.core == null ? 0xffffff : o.core),
        alpha: o.alpha == null ? 0.5 : o.alpha, grow: o.grow || 1.8, spin: o.spin || 2.5, delay: o.delay || 0 });
    }
    pillar(x, y, color, height, dur, width) {
      return this.add({ kind: 'pillar', x, y, color: rgb(color), height: height || 600, dur: dur || 0.8, width: width || 180 });
    }
    bolt(x1, y1, x2, y2, o) {
      o = o || {};
      const pts = [[x1, y1]];
      const n = o.segs || 5, jag = o.jag || 0.22;
      const dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len, ny = dx / len;
      for (let i = 1; i < n; i++) {
        const t = i / n, off = rand(len * jag, -len * jag) * Math.sin(t * Math.PI);
        pts.push([x1 + dx * t + nx * off, y1 + dy * t + ny * off]);
      }
      pts.push([x2, y2]);
      return this.add({ kind: 'bolt', pts, color: rgb(o.color == null ? 0x9ff0ff : o.color), glow: o.glow == null ? null : rgb(o.glow),
        width: o.width || 3.2, dur: o.dur || 0.14 });
    }
    lightning(x, y, o) {
      o = o || {};
      const count = o.count || 4, spread = o.spread || 100, height = o.height || 540;
      for (let i = 0; i < count; i++) {
        const fromX = x + rand(spread, -spread), fromY = y - height;
        const toX = x + rand(spread * 0.45, -spread * 0.45);
        this.bolt(fromX, fromY, toX, y - rand(10, 0), { color: o.color == null ? 0x8ff0ff : o.color, glow: o.glow == null ? 0x2f6bff : o.glow, width: o.width || 4.2, dur: o.dur || 0.24, segs: 9, jag: 0.12 });
      }
    }
    burst(x, y, o) {
      o = o || {};
      return this.add({ kind: 'burst', x, y, color: rgb(o.color == null ? 0x9fd6ff : o.color), core: rgb(o.core == null ? 0xffffff : o.core),
        length: o.length || 160, width: o.width || 7, rays: o.rays || 16, dur: o.dur || 0.19, angle: o.angle || 0 });
    }
    impactCross(x, y, o) {
      o = o || {};
      return this.add({ kind: 'cross', x, y, size: o.size || 140, angle: o.angle == null ? 0.6 : o.angle, color: rgb(o.color == null ? 0xcfe9ff : o.color),
        dur: o.dur || 0.16, glow: o.glow == null ? 0.4 : o.glow, squash: o.squash || 1 });
    }
    hitSpark(x, y, color, scale, dur) {
      return this.add({ kind: 'star', x, y, color: rgb(color), size: 150 * (scale || 0.7), dur: dur || 0.17 });
    }
    glowFx(x, y, color, size, dur, o) {
      o = o || {};
      return this.add({ kind: 'glow', x, y, color: rgb(color), size, dur: dur || 0.3, alpha: o.alpha == null ? 0.3 : o.alpha });
    }
    popText(x, y, text, o) {
      o = o || {};
      return this.add({ kind: 'text', x, y, text: String(text), color: css(o.color == null ? 0xffffff : o.color),
        size: o.size || 26, dur: o.dur || 0.7, stroke: o.stroke == null ? '#10060a' : css(o.stroke), sw: o.sw == null ? Math.max(3, (o.size || 26) * 0.16) : o.sw,
        vy: o.vy == null ? -70 : o.vy, weight: o.weight || 900, vx: o.vx || 0, pop: o.pop == null ? 1 : o.pop });
    }
    damage(x, y, amount, o) {
      o = o || {};
      const n = Math.round(amount);
      return this.popText(x + rand(20, -20), y, n, Object.assign({ color: 0xffe6a8, size: 30, dur: 0.72 }, o));
    }
    sheet(name, x, y, o) { return null; }   // ParticleFX 시트는 1단계 범위 밖(절차 이펙트로 대체)
    ghost(snap, rig, bodyTex, x, y, z, o) {
      o = o || {};
      this.ghosts.push({ snap, rig, bodyTex, x, y, z: z || 0, t: 0, life: o.life || 0.26,
        tint: rgb(o.tint == null ? 0x9fd6ff : o.tint), alpha: o.alpha == null ? 0.42 : o.alpha, weaponTex: o.weaponTex || null });
      this._note('ghost');
      return this.ghosts[this.ghosts.length - 1];
    }
    afterimage() { return null; }

    /* ---------------- update ---------------- */
    update(dt) {
      const P = this.parts;
      for (let i = P.length - 1; i >= 0; i--) {
        const p = P[i];
        p.t += dt;
        if (p.t >= p.life) { P.splice(i, 1); continue; }
        p.vy += p.g * dt;
        if (p.drag) { const k = Math.exp(-p.drag * dt); p.vx *= k; p.vy *= k; }
        p.x += p.vx * dt; p.y += p.vy * dt;
        if (p.rotV) p.rot += p.rotV * dt;
      }
      for (const arr of [this.fx, this.ground, this.ghosts]) {
        for (let i = arr.length - 1; i >= 0; i--) {
          const e = arr[i];
          e.t += dt;
          if (e.kind === 'text') { e.y += e.vy * dt; e.x += (e.vx || 0) * dt; if (e.t > e.dur * 0.55) e.vy *= Math.exp(-6 * dt); }
          if (e.t >= e.dur) arr.splice(i, 1);
        }
      }
      this.count = this.parts.length + this.fx.length + this.ground.length + this.ghosts.length;
    }

    /* ---------------- draw ---------------- */
    drawGround(gl) {
      for (const e of this.ground) this._drawOne(gl, e);
    }
    drawFx(gl) {
      for (const g of this.ghosts) {
        const k = 1 - g.t / g.life;
        if (k <= 0) continue;
        gl.drawGhost(g.snap, g.rig, g.bodyTex, g.x, g.y, g.z, g.tint, Math.max(0, g.alpha * k * 0.85));
      }
      for (const e of this.fx) this._drawOne(gl, e);
      this._drawParts(gl);
    }

    _drawParts(gl) {
      for (const p of this.parts) {
        const k = clamp(p.t / p.life, 0, 1);
        const a = p.alpha * (1 - k * k);
        const size = p.sizeEnd == null ? p.size : lerp(p.size, p.sizeEnd, k);
        if (p.kind === 'glow') gl.draw('glow', p.x, p.y, size, size, { tint: p.color, alpha: a, add: p.add });
        else if (p.kind === 'dot') gl.draw('dot', p.x, p.y, size, size, { tint: p.color, alpha: a, add: p.add, rot: p.rot });
        else if (p.kind === 'streak') gl.draw('streak', p.x, p.y, size * 1.8, Math.max(4, size * 0.5), { tint: p.color, alpha: a, add: p.add, rot: p.rot, ax: 0.5, ay: 0.5 });
        else if (p.kind === 'star') gl.draw('star4', p.x, p.y, size, size, { tint: p.color, alpha: a, add: p.add, rot: p.rot });
      }
    }

    _drawOne(gl, e) {
      const p = e.t / e.dur;
      const fade = Math.max(0, 1 - p);
      switch (e.kind) {
        case 'slash': {
          const inK = Math.min(1, e.t / 0.035);
          const k = inK * Math.pow(fade, 1.15);
          const rot = e.flip ? -e.angle : e.angle;
          const sp = e.spread;
          const w = e.width;
          const add = e.blend !== 'normal';
          // 바깥 잔광(진한 색) → 본 검기(밝은 색) → 금테 → 백색 코어
          gl.drawArc(e.x, e.y, e.radius * 1.04, sp * 1.08, w * 2.5, rot, e.color, 0.40 * k, e.flip, add);
          gl.drawArc(e.x, e.y, e.radius, sp, w * 1.15, rot, e.color2, 0.50 * k, e.flip, add);
          gl.drawArc(e.x, e.y, e.radius * 0.995, sp * 0.98, w * 0.42, rot, e.edge, 0.42 * k, e.flip, add);
          gl.drawArc(e.x, e.y, e.radius * 0.99, sp * 0.95, w * 0.24, rot, [1, 1, 1], 0.62 * k, e.flip, add);
          break;
        }
        case 'ring': {
          const r = e.radius * (0.15 + 0.85 * (1 - Math.pow(1 - p, 2.4)));
          gl.draw('ring', e.x, e.y, r * 2, r * 2 * e.squash, { tint: e.color, alpha: Math.pow(fade, 1.2) * 0.95, add: true });
          break;
        }
        case 'shockRing': {
          const r = e.radius * (0.08 + 0.92 * (1 - Math.pow(1 - p, 3)));
          gl.draw('ring', e.x, e.y, r * 2, r * 2 * 0.40, { tint: e.color, alpha: Math.pow(fade, 1.4), add: true });
          break;
        }
        case 'disc': {
          if (e.t < e.delay) break;
          const q = clamp((e.t - e.delay) / (e.dur - e.delay), 0, 1);
          const size = e.size * (0.55 + (e.grow - 0.55) * (1 - Math.pow(1 - q, 2.2)));
          const a = e.alpha * Math.pow(1 - q, 1.3);
          gl.draw('dot', e.x, e.y, size, size * e.squash, { tint: e.color, alpha: a, add: false });
          if (e.core) gl.draw('glow', e.x, e.y, size * 0.8, size * 0.8 * e.squash, { tint: e.core, alpha: a * 0.8, add: true });
          break;
        }
        case 'band': {
          if (e.t < e.delay) break;
          const q = clamp((e.t - e.delay) / (e.dur - e.delay), 0, 1);
          const r = e.radius * (0.30 + 0.70 * (1 - Math.pow(1 - q, 2.4)));
          gl.draw('ring', e.x, e.y, r * 2, r * 2 * e.squash, { tint: e.color, alpha: e.alpha * Math.pow(1 - q, 1.2) * e.width, add: true });
          break;
        }
        case 'dome': {
          if (e.t < e.delay) break;
          const q = clamp((e.t - e.delay) / (e.dur - e.delay), 0, 1);
          const k = 0.55 + 0.45 * (1 - Math.pow(1 - q, 2.4));
          const a = e.alpha * Math.pow(1 - q, 1.3);
          gl.draw('dome', e.x, e.y - 2, e.w * k, e.h * k, { tint: e.color, alpha: a, add: false, ay: 1.0 });
          gl.draw('dome', e.x, e.y - 2, e.w * k * 0.72, e.h * k * 0.72, { tint: e.core, alpha: a * 0.6, add: true, ay: 1.0 });
          break;
        }
        case 'orb': {
          if (e.t < e.delay) break;
          const q = clamp((e.t - e.delay) / (e.dur - e.delay), 0, 1);
          const size = e.size * (0.5 + (e.grow - 0.5) * q);
          const a = e.alpha * (1 - q * q);
          gl.draw('glow', e.x, e.y, size * 1.5, size * 1.5, { tint: e.color, alpha: a, add: true, rot: e.spin * e.t });
          gl.draw('dot', e.x, e.y, size * 0.5, size * 0.5, { tint: e.core, alpha: Math.min(1, a * 1.3), add: true });
          for (let i = 0; i < 3; i++) {
            const ang = e.spin * e.t + i * TAU / 3;
            gl.draw('arc', e.x, e.y, size * 2.2, size * 2.2, { rot: ang, tint: e.color, alpha: a * 0.7, add: true });
          }
          break;
        }
        case 'pillar': {
          const inK = Math.min(1, e.t / 0.06);
          const w = e.width * (0.65 + 0.35 * inK);
          gl.draw('pillar', e.x, e.y, w, e.height, { ay: 1.0, tint: e.color, alpha: inK * Math.pow(fade, 1.15), add: true });
          gl.draw('pillar', e.x, e.y, w * 0.42, e.height, { ay: 1.0, tint: [1, 1, 1], alpha: inK * Math.pow(fade, 1.4) * 0.85, add: true });
          break;
        }
        case 'bolt': {
          const a = Math.pow(fade, 1.5);
          const pts = e.pts;
          for (let i = 1; i < pts.length; i++) {
            const ax = pts[i - 1][0], ay = pts[i - 1][1], bx = pts[i][0], by = pts[i][1];
            const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy), ang = Math.atan2(dy, dx);
            if (e.glow) gl.draw('streak', ax, ay, len, e.width * 9, { tint: e.glow, alpha: a * 0.55, add: true, rot: ang, ax: 0, ay: 0.5 });
            gl.draw('streak', ax, ay, len, e.width * 4.5, { tint: e.color, alpha: a, add: true, rot: ang, ax: 0, ay: 0.5 });
            gl.draw('streak', ax, ay, len, e.width * 1.8, { tint: [1, 1, 1], alpha: a, add: true, rot: ang, ax: 0, ay: 0.5 });
          }
          break;
        }
        case 'burst': {
          const k = Math.pow(fade, 1.3), len = e.length * (0.6 + 0.4 * Math.min(1, p * 3.5));
          gl.draw('glow', e.x, e.y, len * 0.9, len * 0.9, { tint: e.color, alpha: k * 0.7, add: true });
          for (let i = 0; i < e.rays; i++) {
            const a = e.angle + i * TAU / e.rays + (i % 2 ? 0.12 : 0);
            const l = len * (i % 2 ? 0.62 : 1.0);
            gl.draw('streak', e.x, e.y, l, e.width * (i % 2 ? 1.0 : 1.6), { rot: a, tint: i % 3 === 0 ? [1, 1, 1] : e.color, alpha: k, add: true, ax: 0, ay: 0.5 });
          }
          gl.draw('star4', e.x, e.y, len * 0.9, len * 0.9, { tint: e.core, alpha: k, add: true, rot: e.angle });
          break;
        }
        case 'cross': {
          const k = Math.pow(fade, 1.1);
          const s = e.size * (0.7 + 0.3 * Math.min(1, p * 4));
          gl.draw('glow', e.x, e.y, s * 1.15, s * 1.15 * e.squash, { tint: e.color, alpha: k * e.glow, add: true });
          gl.draw('star4', e.x, e.y, s, s * e.squash, { tint: e.color, alpha: k * 0.95, add: true, rot: e.angle });
          gl.draw('star4', e.x, e.y, s * 0.78, s * 0.78 * e.squash, { tint: [1, 1, 1], alpha: k * 0.9, add: true, rot: e.angle + Math.PI / 4 });
          break;
        }
        case 'star': {
          const k = Math.pow(fade, 1.2), s = e.size * (0.55 + 0.45 * Math.min(1, p * 4));
          gl.draw('glow', e.x, e.y, s * 1.2, s * 1.2, { tint: e.color, alpha: k * 0.75, add: true });
          gl.draw('star4', e.x, e.y, s, s, { tint: [1, 1, 1], alpha: k, add: true, rot: 0.4 });
          break;
        }
        case 'glow': {
          gl.draw('glow', e.x, e.y, e.size * (0.85 + 0.3 * p), e.size * (0.85 + 0.3 * p), { tint: e.color, alpha: e.alpha * Math.pow(fade, 1.4), add: true });
          break;
        }
        case 'text': {
          const a = p < 0.12 ? p / 0.12 : Math.pow(fade, 0.8);
          const size = e.size * (p < 0.12 ? 1 + (1 - p / 0.12) * 0.35 * e.pop : 1);
          gl.text(e.text, e.x, e.y, { size, color: e.color, weight: e.weight, stroke: e.stroke, sw: e.sw, alpha: a });
          break;
        }
        case 'rune': {
          // 바닥 마법진: 회전하는 링 두 겹
          const a = Math.pow(fade, 1.1) * Math.min(1, e.t / 0.08);
          const r = e.radius;
          gl.draw('ring', e.x, e.y, r * 2, r * 2 * 0.42, { tint: e.color, alpha: a * 0.9, add: true, rot: e.t * 1.6 });
          gl.draw('ring', e.x, e.y, r * 1.5, r * 1.5 * 0.42, { tint: e.color, alpha: a * 0.7, add: true, rot: -e.t * 2.2 });
          gl.draw('glow', e.x, e.y, r * 2.2, r * 2.2 * 0.42, { tint: e.color, alpha: a * 0.35, add: true });
          break;
        }
        case 'telegraph': {
          // 보스 예고: ellipse | line | ring | lane | wave
          const r = e.r, q = clamp(e.t / e.dur, 0, 1);
          const pulse = 0.55 + 0.45 * Math.sin(e.t * 16) ** 2;
          const col = e.color;
          if (e.shape === 'ellipse') {
            gl.draw('ring', e.x, e.y, r * 2, r * 2 * 0.62, { tint: col, alpha: 0.85 * pulse, add: true, rot: e.t * 0.4 });
            gl.draw('dot', e.x, e.y, r * 2, r * 2 * 0.62, { tint: col, alpha: 0.14 + 0.12 * q, add: false });
            gl.draw('glow', e.x, e.y, r * 2.2, r * 2.2 * 0.62, { tint: col, alpha: 0.25 * pulse, add: true });
          } else if (e.shape === 'line') {
            const len = e.len, wid = e.wid;
            const ang = e.ang;
            gl.draw('white', e.x, e.y, len, wid, { tint: col, alpha: 0.20 + 0.16 * q, add: false, rot: ang, ax: 0.5, ay: 0.5 });
            // 띠 테두리
            const c = Math.cos(ang), s = Math.sin(ang);
            for (const off of [-wid / 2, wid / 2]) {
              const ox = -s * off, oy = c * off;
              gl.draw('streak', e.x + ox, e.y + oy, len, 14, { tint: col, alpha: 0.9 * pulse, add: true, rot: ang + Math.PI, ax: 0.5, ay: 0.5 });
            }
          } else if (e.shape === 'ring') {
            gl.draw('ring', e.x, e.y, r * 2, r * 2 * 0.55, { tint: col, alpha: 0.85 * pulse, add: true });
            gl.draw('dot', e.x, e.y, r * 2, r * 2 * 0.55, { tint: col, alpha: 0.10, add: false });
          } else if (e.shape === 'lane') {
            gl.draw('white', e.x, e.y, e.len, e.wid, { tint: col, alpha: 0.22 + 0.16 * q, add: false });
            gl.draw('glow', e.x, e.y, e.len, e.wid * 1.6, { tint: col, alpha: 0.35 * pulse, add: true });
          } else if (e.shape === 'wave') {
            gl.draw('ring', e.x, e.y, e.r * 2, e.r * 2 * 0.42, { tint: col, alpha: 0.9 * pulse, add: true });
          }
          break;
        }
      }
    }

    /* 바닥 마법진(장시간 유지) */
    rune(x, y, color, radius, dur) {
      return this.addGround({ kind: 'rune', x, y, color: rgb(color), radius, dur: dur || 0.9 });
    }
    telegraph(o) {
      return this.addGround(Object.assign({ kind: 'telegraph', dur: 1.0, color: [1, 0.2, 0.3], shape: 'ellipse', r: 200 }, o));
    }

    clearAll() {
      this.parts.length = 0; this.fx.length = 0; this.ground.length = 0; this.ghosts.length = 0;
    }
  }

  G.FX = FX;
  G.fx_rgb = rgb;
  G.fx_css = css;
})();
