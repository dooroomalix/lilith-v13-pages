/* hud.js — WebGL2 캔버스 안에 직접 그리는 HUD
 * DOM 요소 없음: 체력바 틀(hp_bar_frame_b) · 초상 · 보스 바(3층: 틀/붉은 필/경고 사선) ·
 * 타이머 · 미니맵 · 콤보 · 스킬/이동 버튼 · 자동전투 · 배너 · 컷인 · 결과판 · 타이틀까지
 * 전부 gl.draw / gl.text (WebGL 텍스처 배치) 로 그린다.
 */
(function () {
  const G = window.G = window.G || {};
  const W = 1280, H = 720;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const easeOut = (t) => 1 - Math.pow(1 - t, 3);
  const easeIn = (t) => t * t * t;
  const css = (hex) => (typeof hex === 'string' ? hex : '#' + ('000000' + (hex >>> 0).toString(16)).slice(-6));

  /* 버튼 배치 (UI 1280×720) */
  const BTN = {
    attack: { x: 1196, y: 620, r: 58, key: 'J', label: '공격' },
    skill1: { x: 1086, y: 658, r: 42, key: 'K', label: '참격' },
    skill2: { x: 1020, y: 606, r: 40, key: 'L', label: '폭쇄' },
    dodge: { x: 1128, y: 538, r: 34, key: 'Shift', label: '회피' },
    jump: { x: 1030, y: 508, r: 32, key: 'Space', label: '점프' },
    coop: { x: 918, y: 452, r: 36, key: 'R', label: '협공' },
    potion: { x: 920, y: 598, r: 28, key: 'Q', label: '물약' },
    auto: { x: 1130, y: 300, r: 0, rect: [1038, 262, 184, 80] },
    pause: { x: 1214, y: 28, r: 18 },
    mute: { x: 1250, y: 28, r: 18 },
    left: { x: 86, y: 660, r: 34, key: 'A' },
    right: { x: 170, y: 660, r: 34, key: 'D' },
  };
  const RESULT_BTNS = { retry: [470, 544, 210, 56], title: [700, 544, 160, 56] };

  function inRect(x, y, r) { return x >= r[0] && x <= r[0] + r[2] && y >= r[1] && y <= r[1] + r[3]; }

  function hit(x, y, g) {
    if (g.phase === 'title') return 'start';
    if (g.phase === 'victory' || g.phase === 'defeat') {
      if (inRect(x, y, RESULT_BTNS.retry)) return 'retry';
      if (inRect(x, y, RESULT_BTNS.title)) return 'title';
      return null;
    }
    if (g.paused) return 'resume';
    for (const name of ['attack', 'skill1', 'skill2', 'dodge', 'jump', 'coop', 'potion']) {
      const b = BTN[name];
      if (Math.hypot(x - b.x, y - b.y) <= b.r + 6) return name;
    }
    if (inRect(x, y, BTN.auto.rect)) return 'auto';
    if (Math.hypot(x - BTN.pause.x, y - BTN.pause.y) <= 22) return 'pause';
    if (Math.hypot(x - BTN.mute.x, y - BTN.mute.y) <= 22) return 'mute';
    if (Math.hypot(x - BTN.left.x, y - BTN.left.y) <= BTN.left.r + 6) return 'left';
    if (Math.hypot(x - BTN.right.x, y - BTN.right.y) <= BTN.right.r + 6) return 'right';
    return null;
  }

  function plate(gl, x, y, w, h, fill, alpha, edge, edgeA) {
    gl.rect(x, y, w, h, fill || [0.04, 0.08, 0.14], alpha == null ? 0.72 : alpha);
    if (edge) {
      const e = edge, ea = edgeA == null ? 0.6 : edgeA;
      gl.rect(x, y, w, 1.6, e, ea); gl.rect(x, y + h - 1.6, w, 1.6, e, ea);
      gl.rect(x, y, 1.6, h, e, ea); gl.rect(x + w - 1.6, y, 1.6, h, e, ea);
    }
  }
  function keyPill(gl, text, x, y) {
    const w = Math.max(22, 10 + text.length * 8.5);
    gl.rect(x - w / 2, y - 10, w, 20, [0.03, 0.05, 0.1], 0.8);
    gl.rect(x - w / 2, y - 10, w, 1.4, [0.91, 0.76, 0.48], 0.55);
    gl.rect(x - w / 2, y + 8.6, w, 1.4, [0.91, 0.76, 0.48], 0.55);
    gl.text(text, x, y + 0.5, { size: 11.5, weight: 900, color: '#ffe9c0', stroke: '#0a0612', sw: 3 });
  }
  function cdNum(gl, sec, x, y) {
    gl.text(sec >= 1 ? String(Math.ceil(sec)) : sec.toFixed(1), x, y, { size: 20, weight: 900, color: '#ffffff', stroke: '#0a0612', sw: 4 });
  }
  function circlePlate(gl, x, y, r, fill, rgba, edge) {
    gl.draw('dot', x, y, r * 2.15, r * 2.15, { tint: fill, alpha: rgba == null ? 0.9 : rgba, add: false });
    gl.draw('ring', x, y, r * 2.25, r * 2.25, { tint: edge || [0.91, 0.76, 0.48], alpha: 0.9, add: true });
  }

  function drawTitle(gl, g) {
    gl.rect(0, 0, W, H, [0.01, 0.02, 0.05], 0.5);
    // 제목
    gl.text('마지막 성문의 수호자', 640, 146, { size: 62, weight: 900, color: '#f6d98a', stroke: '#160b02', sw: 10 });
    gl.text('L A S T   G U A R D I A N   O F   T H E   G A T E', 640, 204, { size: 15, weight: 700, color: '#cfd8ff', stroke: '#0a1026', sw: 4, alpha: 0.9 });
    const badge = '2D WebGL PORT  ·  webgl-v0.1';
    const bw = 300;
    plate(gl, 640 - bw / 2, 228, bw, 34, [0.05, 0.12, 0.22], 0.82, [0.55, 0.85, 1], 0.8);
    gl.text(badge, 640, 245.5, { size: 15, weight: 900, color: '#9fe8ff', stroke: '#04121e', sw: 3 });
    // 출격 안내 (깜빡임)
    const pulse = 0.65 + 0.35 * Math.sin(g.timeReal * 3.4);
    gl.text('Enter · 클릭으로 출격', 640, 432, { size: 26, weight: 900, color: '#ffe9a8', stroke: '#1a0f04', sw: 6, alpha: pulse });
    // 조작 안내
    const lines = [
      '←/→ · A/D 이동      W/S 깊이      ↑ / Space 점프      J 공격(3연타)',
      'K 성문의 참격      L 성광 폭쇄(줌인·슬로우)      Shift 회피(무적)      R 리아 성광 협공',
      'Q 물약(3)      T 오토(수동→반격→완전 자동)      M 소리      P / Esc 일시정지',
    ];
    for (let i = 0; i < lines.length; i++) gl.text(lines[i], 640, 584 + i * 28, { size: 15.5, weight: 700, color: '#dbe9ff', stroke: '#060b16', sw: 4, alpha: 0.92 });
    gl.text('HUD · 캐릭터 · 이펙트 · 글자까지 전부 WebGL 캔버스 안에 직접 그립니다 — HTML UI 0개 · PixiJS 0개', 640, 676, { size: 12.5, weight: 700, color: '#8fb4d8', stroke: '#04070d', sw: 3, alpha: 0.8 });
  }

  function drawHeroHud(gl, g) {
    const h = g.kael;
    const kael = h.char;
    const hpW = 400, hpH = hpW * 724 / 2172;
    const hx = 8, hy = 4;
    // 초상
    gl.draw('glow', 58, 64, 130, 130, { tint: [0.45, 0.72, 1], alpha: 0.30 + 0.06 * Math.sin(g.timeReal * 2), add: true });
    gl.draw('dot', 58, 64, 84, 84, { tint: [0.06, 0.1, 0.18], alpha: 0.95 });
    gl.draw('portraitKael', 58, 64, 78, 78, { tint: [1, 1, 1], alpha: h.state === 'dead' ? 0.5 : 1 });
    gl.draw('ringFrame', 58, 64, 92, 92, { tint: [0.91, 0.76, 0.48], alpha: 0.95, add: true });
    // 이름
    gl.text('Lv.1 ' + kael.name, 108, 24, { size: 16, weight: 900, color: '#fff8e0', stroke: '#0a1424', sw: 4, align: 'left' });
    gl.text(kael.role + ' · GUARDIAN', 108, 43, { size: 10.5, weight: 700, color: '#9fc0e0', stroke: '#0a1424', sw: 3, align: 'left' });
    // 체력바 틀
    gl.draw('hpFrame', hx, hy, hpW, hpH, { ax: 0, ay: 0 });
    const hole = { x: hx + 0.2086 * hpW, y: hy + 0.4793 * hpH, w: (0.9223 - 0.2086) * hpW, h: (0.6561 - 0.4793) * hpH };
    // HP 필
    gl.rect(hole.x - 2, hole.y - 1, hole.w + 4, hole.h + 2, [0.02, 0.04, 0.07], 0.88);
    const hr = clamp(h.hp / h.hpMax, 0, 1);
    if (hr > 0.002) {
      gl.draw('barfill', hole.x, hole.y, hole.w * hr, hole.h, { ax: 0, ay: 0, tint: hr < 0.3 ? [0.95, 0.35, 0.32] : [0.27, 0.86, 0.48], alpha: 1, uv: [0, 0, Math.max(0.002, hr), 1] });
      gl.rect(hole.x + 4, hole.y + 2, Math.max(0, hole.w * hr - 8), 2.5, [1, 1, 1], 0.35);
    }
    gl.text(Math.ceil(h.hp) + ' / ' + h.hpMax, hole.x + hole.w - 8, hole.y + hole.h / 2 + 0.5, { size: 12.5, weight: 900, color: '#eaffe8', stroke: '#08251a', sw: 3.5, align: 'right' });
    // MP 필 (체력바 아래)
    const mpY = hole.y + hole.h + 2;
    gl.rect(hole.x - 2, mpY - 1, hole.w + 4, 10, [0.01, 0.03, 0.07], 0.88);
    const mr = clamp(h.mp / h.mpMax, 0, 1);
    if (mr > 0.002) gl.draw('barfill', hole.x, mpY, hole.w * mr, 8, { ax: 0, ay: 0, tint: [0.27, 0.66, 1], alpha: 1, uv: [0, 0, Math.max(0.002, mr), 1] });
    gl.text(Math.floor(h.mp) + ' / 100', hole.x + hole.w - 8, mpY + 5, { size: 10, weight: 900, color: '#d6ecff', stroke: '#081c33', sw: 3, align: 'right' });
    // 성광 협공 게이지
    const cy = mpY + 16;
    gl.text('성광 협공 [R]', hole.x, cy + 5, { size: 10, weight: 900, color: g.coopReady() ? '#ffe08a' : '#a8976a', stroke: '#1a1204', sw: 3, align: 'left' });
    gl.rect(hole.x + 78, cy, 168, 9, [0.03, 0.05, 0.08], 0.85);
    const cg = clamp(g.coopGauge / G.COOP.max, 0, 1);
    if (cg > 0.01) gl.draw('barfill', hole.x + 78, cy, 168 * cg, 9, { ax: 0, ay: 0, tint: g.coopActive > 0 ? [1, 0.92, 0.6] : [1, 0.8, 0.36], alpha: 1, uv: [0, 0, Math.max(0.002, cg), 1] });
    const pct = g.coopActive > 0 ? ('결계 ' + g.coopActive.toFixed(1) + 's') : (cg >= 1 && g.coopCd <= 0 ? '준비!' : Math.floor(cg * 100) + '%');
    gl.text(pct, hole.x + 252, cy + 5, { size: 10, weight: 900, color: g.coopReady() ? '#ffe08a' : '#c9b88a', stroke: '#1a1204', sw: 3, align: 'left' });
  }

  function drawTopRight(gl, g) {
    // 타이머
    const tl = g.timeLeft;
    const mm = Math.floor(Math.max(0, Math.ceil(tl)) / 60), ss = Math.max(0, Math.ceil(tl)) % 60;
    const timeStr = String(mm).padStart(2, '0') + ':' + String(ss).padStart(2, '0');
    plate(gl, 1082, 8, 112, 40, [0.04, 0.07, 0.13], 0.78, [0.91, 0.76, 0.48], 0.6);
    gl.draw('ring', 1100, 28, 20, 20, { tint: [1, 0.85, 0.55], alpha: 0.9, add: true });
    gl.rect(1099, 21, 2, 7, [1, 0.85, 0.55], 0.95); gl.rect(1099, 27, 6, 2, [1, 0.85, 0.55], 0.95);
    gl.text(timeStr, 1168, 28.5, { size: 23, weight: 900, color: g.phase === 'boss' && tl < 30 ? '#ff9aa6' : '#ffe9a8', stroke: '#1a0f04', sw: 5, align: 'right' });
    // 일시정지 / 소리
    circlePlate(gl, BTN.pause.x, BTN.pause.y, 16, [0.07, 0.11, 0.2], 0.9, [0.75, 0.85, 1]);
    gl.rect(BTN.pause.x - 6, BTN.pause.y - 7, 4.5, 14, [0.92, 0.96, 1], 0.95);
    gl.rect(BTN.pause.x + 1.5, BTN.pause.y - 7, 4.5, 14, [0.92, 0.96, 1], 0.95);
    circlePlate(gl, BTN.mute.x, BTN.mute.y, 16, [0.07, 0.11, 0.2], 0.9, [0.75, 0.85, 1]);
    gl.text(g.muted ? '×' : '♪', BTN.mute.x, BTN.mute.y + 0.5, { size: 15, weight: 900, color: g.muted ? '#ff8a99' : '#cfe8ff' });
    // 미니맵
    const mx = 1072, my = 54, mw = 196, mh = 96;
    plate(gl, mx, my, mw, mh, [0.03, 0.06, 0.11], 0.66, [0.45, 0.62, 0.85], 0.55);
    plate(gl, mx + 8, my + 5, 40, 18, [0.07, 0.11, 0.2], 0.85, [0.91, 0.76, 0.48], 0.5);
    gl.text('폐허의 거리', mx + 28, my + 14.5, { size: 9.5, weight: 900, color: '#ffe9c0' });
    const mapX = (wx) => mx + 14 + (wx / W) * (mw - 28);
    const mapY = (wy) => my + 42 + ((wy - 470) / 220) * 24;
    // 링 외곽
    gl.rect(mapX(84), mapY(470) - 1, mapX(1076) - mapX(84), 2, [0.5, 0.75, 1], 0.35);
    gl.rect(mapX(84), mapY(690), mapX(1076) - mapX(84), 2, [0.5, 0.75, 1], 0.35);
    for (const e of g.enemies) {
      if (!e.alive || e.dying) continue;
      gl.draw('dot', mapX(e.x), mapY(e.y), e.variant === 'elite' ? 8 : 6, e.variant === 'elite' ? 8 : 6, { tint: [1, 0.32, 0.42], alpha: 0.95 });
    }
    if (g.boss && g.boss.alive && !g.boss.dying) {
      gl.draw('dot', mapX(g.boss.x), mapY(g.boss.y), 13, 13, { tint: [1, 0.25, 0.3], alpha: 1 });
      gl.draw('ring', mapX(g.boss.x), mapY(g.boss.y), 20, 20, { tint: [1, 0.5, 0.5], alpha: 0.8 + 0.2 * Math.sin(g.timeReal * 7), add: true });
    }
    if (g.kael) {
      gl.draw('dot', mapX(g.kael.x), mapY(g.kael.y), 8, 8, { tint: [1, 0.9, 0.5], alpha: 1 });
      gl.draw('ring', mapX(g.kael.x), mapY(g.kael.y), 14, 14, { tint: [0.62, 0.86, 1], alpha: 0.85, add: true });
    }
    const zone = g.zones && g.zones[Math.max(0, g.zoneIndex)];
    const zlabel = g.phase === 'boss' || g.phase === 'bossIntro' || g.phase === 'victory' ? '1스테이지 · 결전' : ('1스테이지 · ' + (zone ? zone.short : '1구역'));
    gl.text(zlabel, mx + 14, my + 80, { size: 11, weight: 900, color: '#dbe9ff', stroke: '#060b16', sw: 3, align: 'left' });
    // 웨이브 진행 바
    const wtot = g.waves ? g.waves.length + 1 : 5;
    const prog = clamp((g.phase === 'boss' || g.phase === 'bossIntro' || g.phase === 'victory' ? wtot : g.waveIndex + 1) / wtot, 0, 1);
    gl.rect(mx + 102, my + 76, 82, 7, [0.05, 0.08, 0.14], 0.9);
    gl.draw('barfill', mx + 102, my + 76, 82 * prog, 7, { ax: 0, ay: 0, tint: [1, 0.8, 0.36], uv: [0, 0, Math.max(0.002, prog), 1] });
  }

  function drawBossBar(gl, g) {
    const b = g.boss;
    if (!b || (!b.alive && !b.dying)) return;
    if (b.state === 'enter' && b.stateT < 0.5) return;
    const frameTex = b.phaseIdx === 0 ? 'bossEmpty1' : (b.phaseIdx === 1 ? 'bossEmpty2' : 'bossEmpty3');
    const fw = 520, fh = fw * 462 / 2142;
    const x0 = 640 - fw / 2 + 20, y0 = 6;
    gl.draw(frameTex, x0, y0, fw, fh, { ax: 0, ay: 0, alpha: 1 });
    const tx = x0 + 370 / 2142 * fw, ty = y0 + 199 / 462 * fh;
    const tw = (2005 - 370) / 2142 * fw, th = (339 - 199) / 462 * fh;
    const ratio = clamp(b.hp / b.hpMax, 0, 1);
    gl.rect(tx - 2, ty - 1, tw + 4, th + 2, [0.03, 0.02, 0.03], 0.92);
    if (ratio > 0.002) {
      gl.draw('barfill', tx, ty, tw * ratio, th, { ax: 0, ay: 0, tint: b.phaseIdx > 0 ? [0.95, 0.2, 0.26] : [0.85, 0.17, 0.22], uv: [0, 0, Math.max(0.002, ratio), 1] });
      gl.rect(tx + 4, ty + 2, Math.max(0, tw * ratio - 8), th * 0.28, [1, 0.72, 0.72], 0.28);
    }
    if (ratio < 0.35 && ratio > 0) {
      const p = 0.5 + 0.5 * Math.sin(g.timeReal * 10);
      gl.draw('bossWarn', tx + tw / 2, ty + th / 2, tw, th, { tint: [1, 0.85, 0.7], alpha: 0.35 + 0.45 * p, add: true });
    }
    gl.text(b.name, tx + tw / 2, y0 + 24, { size: 17, weight: 900, color: '#ffe6ea', stroke: '#1a0308', sw: 4.5 });
    gl.text(Math.round(b.hp).toLocaleString('en-US') + ' / ' + b.hpMax.toLocaleString('en-US'), tx + tw - 8, ty + th / 2 + 0.5, { size: 12.5, weight: 900, color: '#fff0f0', stroke: '#2a0308', sw: 3.5, align: 'right' });
    // 페이즈 배지
    gl.text(b.phaseKey, tx + tw + 12, ty + th / 2 + 0.5, { size: 15, weight: 900, color: b.phaseIdx > 0 ? '#ff8a99' : '#ffe9a8', stroke: '#1a0308', sw: 4 });
  }

  function drawAutoButton(gl, g) {
    const r = BTN.auto.rect;
    const on = g.autoMode !== 'manual';
    gl.draw(on ? 'btnAutoOn' : 'btnAutoOff', r[0] + r[2] / 2, r[1] + 30, 170, 57, { alpha: 1 });
    const sub = { full: '완전 자동', counter: '반격만 수동', manual: '완전 수동' }[g.autoMode];
    gl.text(sub, r[0] + r[2] / 2, r[1] + 68, { size: 13, weight: 900, color: g.autoMode === 'manual' ? '#ffb0a0' : '#ffe08a', stroke: '#1a0f04', sw: 3.5 });
    keyPill(gl, 'T', r[0] + r[2] - 2, r[1] + 10);
  }

  function drawButtons(gl, g) {
    const h = g.kael;
    // 공격 (J)
    gl.draw('btnAttack', BTN.attack.x, BTN.attack.y, 126, 126, { alpha: 1 });
    gl.draw('glow', BTN.attack.x, BTN.attack.y, 150, 150, { tint: [1, 0.4, 0.3], alpha: 0.12 + 0.05 * Math.sin(g.timeReal * 4), add: true });
    keyPill(gl, 'J', BTN.attack.x, 698);
    // K — 성문의 참격
    const s1 = BTN.skill1;
    const s1ready = g.cooldowns.skill1 <= 0 && h.mp >= 25 && g.kaelSkillActive <= 0;
    gl.draw(s1ready ? 'btnSkillReady' : 'btnSkillCd', s1.x, s1.y, 88, 88, { alpha: s1ready ? 1 : 0.85 });
    if (!s1ready) {
      if (g.cooldowns.skill1 > 0) cdNum(gl, g.cooldowns.skill1, s1.x, s1.y);
      else if (h.mp < 25) gl.text('MP', s1.x, s1.y, { size: 15, weight: 900, color: '#8fb4d8', stroke: '#06101e', sw: 3 });
    }
    if (g.kaelSkillActive > 0) gl.draw('ring', s1.x, s1.y, 96, 96, { tint: [0.62, 0.86, 1], alpha: 0.9, add: true });
    keyPill(gl, 'K', s1.x, 707);
    // L — 성광 폭쇄
    const s2 = BTN.skill2;
    const s2ready = g.cooldowns.skill2 <= 0 && h.mp >= 40 && g.kaelSkillActive <= 0;
    circlePlate(gl, s2.x, s2.y, 40, s2ready ? [0.14, 0.1, 0.3] : [0.06, 0.06, 0.12], 0.92, s2ready ? [0.75, 0.58, 1] : [0.4, 0.38, 0.55]);
    gl.draw('star4', s2.x, s2.y - 4, s2ready ? 52 : 40, s2ready ? 52 : 40, { tint: s2ready ? [0.87, 0.78, 1] : [0.42, 0.4, 0.55], alpha: s2ready ? 1 : 0.7, add: true, rot: g.timeReal * 0.6 });
    gl.draw('glow', s2.x, s2.y, s2ready ? 86 : 40, s2ready ? 86 : 40, { tint: [0.73, 0.55, 1], alpha: s2ready ? 0.35 + 0.1 * Math.sin(g.timeReal * 5) : 0, add: true });
    if (s2ready) gl.text('L', s2.x, s2.y + 22, { size: 14, weight: 900, color: '#efe6ff', stroke: '#120a26', sw: 3.5 });
    if (!s2ready && g.cooldowns.skill2 > 0) cdNum(gl, g.cooldowns.skill2, s2.x, s2.y + 2);
    else if (!s2ready && h.mp < 40) gl.text('MP', s2.x, s2.y + 2, { size: 14, weight: 900, color: '#8fb4d8', stroke: '#06101e', sw: 3 });
    keyPill(gl, 'L', s2.x, 652);
    // Shift — 회피
    const dg = BTN.dodge;
    const dready = h.dodgeCD <= 0;
    gl.draw(dready ? 'btnDodgeReady' : 'btnDodgeCd', dg.x, dg.y, 76, 76, { alpha: dready ? 1 : 0.82 });
    if (!dready) cdNum(gl, h.dodgeCD, dg.x, dg.y);
    keyPill(gl, 'Shift', 1120, 580);
    // Space — 점프
    const jp = BTN.jump;
    gl.draw('btnJump', jp.x, jp.y, 68, 68, { alpha: 1 });
    keyPill(gl, 'Space', jp.x, 550);
    // R — 리아 성광 협공
    const cp = BTN.coop;
    circlePlate(gl, cp.x, cp.y, 36, g.coopReady() ? [0.22, 0.16, 0.05] : [0.07, 0.08, 0.13], 0.92, g.coopReady() ? [1, 0.85, 0.5] : [0.5, 0.48, 0.42]);
    gl.text('R', cp.x, cp.y + 1, { size: 26, weight: 900, color: g.coopReady() ? '#ffe08a' : '#c8b890', stroke: '#1a1204', sw: 4 });
    if (g.coopReady()) gl.draw('glow', cp.x, cp.y, 120, 120, { tint: [1, 0.82, 0.4], alpha: 0.3 + 0.12 * Math.sin(g.timeReal * 6), add: true });
    const cg = clamp(g.coopGauge / G.COOP.max, 0, 1);
    gl.draw('ring', cp.x, cp.y, 88, 88, { tint: [1, 0.8, 0.36], alpha: 0.55 + 0.35 * (g.coopReady() ? 1 : cg), add: true });
    gl.text(g.coopActive > 0 ? g.coopActive.toFixed(1) + 's' : Math.floor(cg * 100) + '%', cp.x, cp.y + 48, { size: 12, weight: 900, color: '#ffe08a', stroke: '#1a1204', sw: 3.5 });
    keyPill(gl, 'R', cp.x, cp.y - 50);
    // Q — 물약
    const pt = BTN.potion;
    circlePlate(gl, pt.x, pt.y, 26, g.potions > 0 ? [0.22, 0.06, 0.08] : [0.07, 0.07, 0.09], 0.92, [0.9, 0.5, 0.5]);
    if (g.potions > 0) {
      gl.draw('dot', pt.x, pt.y + 6, 16, 18, { tint: [0.9, 0.22, 0.26], alpha: 1 });
      gl.draw('dot', pt.x, pt.y - 4, 7, 8, { tint: [0.9, 0.22, 0.26], alpha: 1 });
      gl.rect(pt.x - 2, pt.y - 13, 4, 6, [0.82, 0.7, 0.45], 1);
      gl.draw('glow', pt.x, pt.y + 4, 22, 22, { tint: [1, 0.6, 0.5], alpha: 0.4, add: true });
    }
    gl.text('×' + g.potions, pt.x + 22, pt.y + 18, { size: 15, weight: 900, color: '#ffe6e6', stroke: '#2a0308', sw: 4, align: 'left' });
    keyPill(gl, 'Q', pt.x - 34, pt.y - 18);
    // 좌우 이동 버튼 (터치)
    for (const [name] of [['left'], ['right']]) {
      const b = BTN[name];
      circlePlate(gl, b.x, b.y, b.r, [0.07, 0.1, 0.17], 0.82, [0.6, 0.75, 0.95]);
      gl.text(b.key, b.x, b.y + 1, { size: 24, weight: 900, color: '#dbe9ff', stroke: '#06101e', sw: 4 });
    }
    gl.text('A / D', 128, 704, { size: 11, weight: 900, color: '#9fc0e0', stroke: '#06101e', sw: 3 });
  }

  function drawBanners(gl, g) {
    // STAGE · ZONE · BOSS 배너
    const b = g.banner;
    if (b && b.t < b.dur && b.text) {
      const tin = clamp(b.t / 0.25, 0, 1);
      const tout = clamp((b.t - (b.dur - 0.45)) / 0.45, 0, 1);
      const a = Math.min(tin, 1 - tout);
      const sc = 1 + 0.12 * (1 - easeOut(tin));
      gl.text(b.text, 640, 196, { size: 42 * sc, weight: 900, color: css(b.color), stroke: '#150a03', sw: 9, alpha: a });
      if (b.sub) gl.text(b.sub, 640, 238, { size: 15, weight: 700, color: '#ffe6c0', stroke: '#150a03', sw: 4, alpha: a * 0.9 });
      gl.rect(640 - 190 * a, 170, 130 * a, 2, [0.91, 0.76, 0.48], a * 0.7); gl.rect(640 + 60 * a, 170, 130 * a, 2, [0.91, 0.76, 0.48], a * 0.7);
      gl.rect(640 - 190 * a, 250, 380 * a, 2, [0.91, 0.76, 0.48], a * 0.55);
    }
    // 프롬프트 (스킬 이름 · 오토 모드 · 보스 등장)
    const p = g.prompt;
    if (p && p.t < p.dur && p.text) {
      const a = Math.min(1, p.t / 0.12, (p.dur - p.t) / 0.25);
      gl.text(p.text, 640, 300, { size: 27, weight: 900, color: css(p.color), stroke: '#0a0812', sw: 6.5, alpha: clamp(a, 0, 1) });
    }
    // 콤보
    if (g.combo >= 2 && g.comboT > 0) {
      const pop = clamp(g.comboT / 2.4, 0, 1);
      const sz = 46 + Math.max(0, 0.3 - (2.4 - g.comboT)) * 60;
      const a = clamp(g.comboT / 0.35, 0, 1);
      gl.text(String(g.combo), 66, 470, { size: Math.min(64, sz), weight: 900, color: '#ffd166', stroke: '#2a1404', sw: 7, alpha: a, align: 'center' });
      gl.text('H I T', 66, 514, { size: 15, weight: 900, color: '#ffe9a8', stroke: '#2a1404', sw: 4, alpha: a, align: 'center' });
      gl.draw('glow', 66, 480, 150, 110, { tint: [1, 0.7, 0.3], alpha: 0.12 * a, add: true });
    }
  }

  function drawCutin(gl, g) {
    const c = g.cutin;
    if (!c) return;
    const t = c.t, dur = c.dur;
    const fromRight = c.kind === 'phase';
    const tin = clamp(t / 0.18, 0, 1);
    const tout = clamp((t - (dur - 0.28)) / 0.28, 0, 1);
    const off = fromRight ? (760 * (1 - easeOut(tin)) + 540 * easeIn(tout)) : (-640 * (1 - easeOut(tin)) - 320 * easeIn(tout));
    const a = t < dur - 0.28 ? clamp(t / 0.12, 0, 1) : 1 - tout;
    const y = 260, h = 148;
    const col = c.kind === 'phase' ? [1, 0.24, 0.34] : c.kind === 'coop' ? [1, 0.82, 0.4] : [0.72, 0.55, 1];
    // 띠 (화면 전체 폭)
    gl.rect(0, y, W, h, [0.02, 0.03, 0.07], 0.82 * a);
    gl.draw('gradV', 640, y + h / 2, W, h, { tint: col, alpha: 0.22 * a, flipY: true });
    gl.rect(0, y, W, 3, col, 0.95 * a); gl.rect(0, y + h - 3, W, 3, col, 0.95 * a);
    gl.rect(0, y + 8, W, 1.4, [1, 1, 1], 0.35 * a); gl.rect(0, y + h - 9, W, 1.4, [1, 1, 1], 0.35 * a);
    // 사선 강조
    gl.draw('streak', 640 + off * 0.5, y + h / 2, 900, h * 0.9, { tint: col, alpha: 0.18 * a, add: true, rot: -0.06 });
    // 초상
    const px = fromRight ? 1040 + off : 200 + off;
    if (c.portrait) {
      gl.draw('glow', px, y + h / 2, 220, 220, { tint: col, alpha: 0.35 * a, add: true });
      gl.draw('dot', px, y + h / 2, 122, 122, { tint: [0.05, 0.07, 0.14], alpha: 0.92 * a });
      gl.draw(c.portrait, px, y + h / 2, 116, 116, { alpha: a });
      gl.draw('ringFrame', px, y + h / 2, 132, 132, { tint: col, alpha: a, add: true });
    }
    const tx = fromRight ? 420 + off : 640 + off;
    gl.text(c.name, tx, y + 60, { size: 40, weight: 900, color: css(c.kind === 'phase' ? 0xffd6da : c.kind === 'coop' ? 0xffe9a8 : 0xe8dcff), stroke: '#0a0612', sw: 8, alpha: a });
    gl.text(c.sub || '', tx, y + 106, { size: 15, weight: 700, color: css(c.kind === 'phase' ? 0xff8a99 : c.kind === 'coop' ? 0xffd166 : 0xb9a6ff), stroke: '#0a0612', sw: 4, alpha: a * 0.95 });
  }

  function drawDialogue(gl, g) {
    const d = g.dialogue;
    if (!d) return;
    const a = Math.min(1, d.t / 0.2, (d.dur - d.t) / 0.3);
    plate(gl, 240, 636, 800, 46, [0.03, 0.04, 0.08], 0.72 * a, [0.9, 0.4, 0.45], 0.5 * a);
    gl.text(d.name + ':  ' + d.text, 640, 659.5, { size: 18, weight: 700, color: '#f2f7ff', stroke: '#06070d', sw: 4.5, alpha: a });
  }

  function drawResult(gl, g) {
    const r = g.result;
    if (!r) return;
    const win = r.win;
    gl.rect(0, 0, W, H, [0.01, 0.02, 0.04], 0.66);
    const py = 118, ph = 420;
    plate(gl, 330, py, 620, ph, [0.04, 0.06, 0.12], 0.86, win ? [0.91, 0.76, 0.48] : [0.75, 0.35, 0.4], 0.8);
    const col = win ? '#ffe08a' : '#ff9aa6';
    gl.text(win ? 'V I C T O R Y' : 'D E F E A T', 640, py + 58, { size: 54, weight: 900, color: col, stroke: '#140a02', sw: 9 });
    gl.text(win ? '1스테이지 · ' + g.stage.name + ' — 승리' : '1스테이지 · ' + g.stage.name + ' — 패배 (' + r.reason + ')', 640, py + 104, { size: 18, weight: 700, color: '#e6eefc', stroke: '#060b16', sw: 4 });
    gl.rect(400, py + 124, 480, 2, [0.91, 0.76, 0.48], 0.6);
    const stats = [
      ['전투 시간', r.time + '초'],
      ['최대 콤보', r.maxCombo + ' HIT'],
      ['누적 피해', Math.round(r.damage).toLocaleString('en-US')],
      ['처치한 적', r.kills + '기'],
    ];
    for (let i = 0; i < stats.length; i++) {
      const yy = py + 158 + i * 36;
      gl.text(stats[i][0], 420, yy, { size: 18, weight: 700, color: '#9fc0e0', stroke: '#060b16', sw: 3.5, align: 'left' });
      gl.text(stats[i][1], 860, yy, { size: 20, weight: 900, color: '#f6f9ff', stroke: '#060b16', sw: 3.5, align: 'right' });
    }
    if (win && r.reward) gl.text('1스테이지 보상 · ' + r.reward.name + ' ×' + r.reward.count, 640, py + 318, { size: 18, weight: 900, color: '#ffe08a', stroke: '#1a0f04', sw: 4 });
    // 버튼
    const btns = [['retry', '다시 도전  (Enter)', RESULT_BTNS.retry, [0.35, 0.16, 0.2], [1, 0.8, 0.55]], ['title', '타이틀  (Esc)', RESULT_BTNS.title, [0.1, 0.16, 0.28], [0.6, 0.8, 1]]];
    for (const [name, label, rect, fill, edge] of btns) {
      plate(gl, rect[0], rect[1], rect[2], rect[3], fill, 0.92, edge, 0.9);
      gl.text(label, rect[0] + rect[2] / 2, rect[1] + rect[3] / 2 + 1, { size: 19, weight: 900, color: '#fff3d9', stroke: '#0a0612', sw: 4 });
    }
  }

  function drawPause(gl, g) {
    gl.rect(0, 0, W, H, [0.01, 0.02, 0.05], 0.6);
    plate(gl, 400, 200, 480, 320, [0.04, 0.07, 0.13], 0.9, [0.91, 0.76, 0.48], 0.8);
    gl.text('일 시 정 지', 640, 250, { size: 40, weight: 900, color: '#ffe9a8', stroke: '#140a02', sw: 8 });
    gl.text('P / Esc — 계속하기 · 클릭도 계속', 640, 300, { size: 16, weight: 700, color: '#dbe9ff', stroke: '#060b16', sw: 4 });
    const lines = ['J 3연타 · K 성문의 참격 · L 성광 폭쇄', 'Shift 회피(무적) · R 리아 성광 협공', 'Q 물약 · T 오토 전환 · M 소리', 'W/S 깊이 이동 · Space 점프'];
    for (let i = 0; i < lines.length; i++) gl.text(lines[i], 640, 352 + i * 32, { size: 16, weight: 700, color: '#cfe2ff', stroke: '#060b16', sw: 3.5 });
  }

  function draw(gl, g) {
    if (g.phase === 'title') {
      drawTitle(gl, g);
      gl.text('2D WebGL · webgl-v0.1', 640, 708, { size: 11, weight: 700, color: '#8fb4d8', stroke: '#04070d', sw: 3, alpha: 0.7 });
      return;
    }
    drawHeroHud(gl, g);
    drawTopRight(gl, g);
    drawBossBar(gl, g);
    drawAutoButton(gl, g);
    drawButtons(gl, g);
    drawBanners(gl, g);
    drawCutin(gl, g);
    drawDialogue(gl, g);
    gl.text('2D WebGL · webgl-v0.1', 640, 708, { size: 11, weight: 700, color: '#8fb4d8', stroke: '#04070d', sw: 3, alpha: 0.6 });
    if (g.phase === 'victory' || g.phase === 'defeat') drawResult(gl, g);
    if (g.paused) drawPause(gl, g);
  }

  G.Hud = { draw, hit, BTN, RESULT_BTNS };
})();
