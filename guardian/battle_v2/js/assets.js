/* assets.js : 이미지 로딩 + 스프라이트 시트 애니메이션 + 절차적 텍스처(그림자/할로/안개/빛줄기 등) */
(function () {
  // Original GateUI B assets. Missing optional art must never delay or prevent game boot.
  const GATE_UI = {
    uiGateAttack: 'assets/ui/gateui-b/attack-ready.svg',
    uiGateAttackPressed: 'assets/ui/gateui-b/attack-pressed.svg',
    uiGateDodge: 'assets/ui/gateui-b/dodge-ready.svg',
    uiGateDodgePressed: 'assets/ui/gateui-b/dodge-pressed.svg',
    uiGateDodgeCool: 'assets/ui/gateui-b/dodge-cooldown.svg',
    uiGateJump: 'assets/ui/gateui-b/jump-ready.svg',
    uiGateJumpPressed: 'assets/ui/gateui-b/jump-pressed.svg',
  };
  const IMAGES = {
    bg: 'assets/bg_gate.webp',
    portraitKael: 'assets/portrait_kael.webp',
    portraitLia: 'assets/portrait_lia.webp',
    portraitBoss: 'assets/portrait_boss.webp',
    portraitAra: 'assets/portrait_ara.webp',
    portraitBorn: 'assets/portrait_born.webp',
    portraitSena: 'assets/portrait_sena.webp',
    scout: 'assets/mon_scout.webp',
    boss: 'assets/boss.webp',
    /* Step 23 — 성문 석조·황동 톤 UI 자산 (원본 PNG 무수정, 배포용 WebP 사본)
       전부 RGBA 투명 배경이고 본체 알파는 255로 정규화해 두었다(비침 방지). */
    uiHpFrame: 'assets/ui/hp_bar_frame_b.webp',            // 플레이어 체력바 틀 (낡은 성문 문양 B안)
    uiSkillReady: 'assets/ui/skill_btn_kail_slash_ready.webp',      // 카엘 대검 내려찍기 — 사용 가능
    uiSkillCool: 'assets/ui/skill_btn_kail_slash_cooldown.webp',    // 같은 버튼 — 재사용 대기
    uiRewardWindow: 'assets/ui/reward_window.webp',        // 전투 보상창
    uiRewardSlot: 'assets/ui/reward_item_slot.webp',       // 보상 아이템 슬롯
    uiRewardCoin: 'assets/ui/reward_coin_icon.webp',       // 성문 문양 금화 아이콘
    uiRewardClaim: 'assets/ui/reward_btn_claim.webp',      // "보상 받기" (문구 박힘)
    uiRewardClaimed: 'assets/ui/reward_btn_claimed.webp',  // "수령 완료" + 체크 배지
    uiAutoOn: 'assets/ui/auto_btn_on.webp',                // "자동 켜짐"
    uiAutoOff: 'assets/ui/auto_btn_off.webp',              // "자동 꺼짐"
    /* Step 24 — 전투·이동 버튼 (기본 ↔ 눌림/대기 상태 그림). 원본 PNG 무수정, 배포용 WebP 사본 */
    uiAttackNormal: 'assets/ui/attack_btn_normal.webp',    // 기본 공격 (대각 대검)
    uiAttackPressed: 'assets/ui/attack_btn_pressed.webp',  // 기본 공격 — 눌림 (금빛 베기 궤적)
    uiJumpNormal: 'assets/ui/jump_btn_normal.webp',        // 점프 (위 화살표)
    uiJumpPressed: 'assets/ui/jump_btn_pressed.webp',      // 점프 — 눌림 (청록 잔상)
    uiDodgeReady: 'assets/ui/dodge_btn_ready.webp',        // 회피 — 사용 가능
    uiDodgeCool: 'assets/ui/dodge_btn_cooldown.webp',      // 회피 — 재사용 대기 (모래시계)
    uiMoveLeftNormal: 'assets/ui/move_btn_left_normal.webp',   // 좌 이동 — 기본 (석조 아치)
    uiMoveLeftPressed: 'assets/ui/move_btn_left_pressed.webp', // 왼쪽 이동 — 눌림 (음각 화살표)
    uiMoveRightNormal: 'assets/ui/move_btn_right_normal.webp',
    uiMoveRightPressed: 'assets/ui/move_btn_right_pressed.webp',
    /* Step 25 — 물약 버튼 그림(가득/소진)·수량 배지, 스킬 준비/대기 배지, 정밀 회피 타이밍 표식 */
    uiPotionFull: 'assets/ui/reward_potion_full.webp',      // 물약 남음 — 가득 찬 병
    uiPotionEmpty: 'assets/ui/reward_potion_empty.webp',    // 물약 0 — 빈 병
    uiPotionBadge: 'assets/ui/reward_potion_count_badge.webp', // 수량 배지 판 (석조·황동)
    uiSkillBadgeReady: 'assets/ui/skill_badge_ready_sparkle.webp',       // 스킬 준비 — 섬광 배지
    uiSkillBadgeCool: 'assets/ui/skill_badge_cooldown_hourglass.webp',   // 스킬 대기 — 모래시계 배지
    uiCueDodge: 'assets/ui/dodge_now_cue.webp',             // 회피 입력 타이밍 — 장화 양옆 황동 괄호
    /* Step 26 — 보스 체력바 3층 분리(B안): 빈 틀 → 붉은 잔량 필 → 저체력 사선
       · 세로형 승리 보상창(F안): "보상 받기"/"수령 완료" 그림이 판에 박혀 있다. */
    uiBossEmpty: 'assets/ui/boss_hp_bar_empty_frame.webp',  // 보스 체력바 빈 틀 (왼쪽 뿔기사 투구·붉은 깃발)
    uiBossFill: 'assets/ui/boss_hp_bar_fill_red.webp',      // 붉은 잔량 필 (가로 크롭해 HP% 1:1)
    uiBossSlash: 'assets/ui/boss_hp_bar_warning_slashes.webp', // 저체력 경고 사선 2줄
    /* Step 31 — 보스 체력바 단계별 빈 틀(Ⅰ·Ⅱ·Ⅲ 붉은 깃발·황동 숫자). 단계가 바뀌면 그림만 갈아 끼운다(글자 배지 대체). */
    uiBossEmpty1: 'assets/ui/hp-empty-1.webp',
    uiBossEmpty2: 'assets/ui/hp-empty-2.webp',
    uiBossEmpty3: 'assets/ui/hp-empty-3.webp',
    uiRewardWinClaim: 'assets/ui/reward_window_claim.webp',     // 세로 보상창 — "보상 받기"
    uiRewardWinClaimed: 'assets/ui/reward_window_claimed.webp', // 같은 창 — "수령 완료"
    /* Step 27 — 보스 예고·착탄 표식·회피 성공 표식 (원본 PNG 무수정, 배포용 WebP 사본)
       · multi 1/2/3 : 3연속 착탄(삼중 그림자 파동)이 0.45초 간격으로 터지는 자리 — 깃발 숫자가 순서다
       · slam        : 내려치기 예고(석조 링·황동 화살촉) → 임박(붉은 수정 가시)
       · charge      : 돌진 예고(가로 띠·황동 화살촉) → 임박(붉은 화살) */
    uiMultiRing1: 'assets/ui/multi-1-short.webp',
    uiMultiRing2: 'assets/ui/multi-2-short.webp',
    uiMultiRing3: 'assets/ui/multi-3-short.webp',
    uiBossSlamEarly: 'assets/ui/boss-slam-early.webp',
    uiBossSlamImminent: 'assets/ui/boss-slam-imminent.webp',
    uiBossChargeEarly: 'assets/ui/boss-charge-early.webp',
    uiBossChargeImminent: 'assets/ui/boss-charge-imminent.webp',
    uiDodgePerfect: 'assets/ui/dodge_success_perfect.webp',   // 완벽 회피 — 황동 잔상 두 줄·네 갈래 별빛
    uiDodgeNormal: 'assets/ui/dodge_success_normal.webp',     // 일반 회피 — 짧은 잔상 한 줄
    /* Step 28 — 회피 재사용 대기 표식(모래시계) · 보상 수량판(석조·황동) */
    uiDodgeCoolMark: 'assets/ui/dodge-cooldown-mark.webp',    // 대기 중 준비 그림 위에 올리는 모래시계
    uiRewardCount: 'assets/ui/reward-count.webp',             // 보상 수량판 (숫자 없음 — ×N 을 위에 그린다)
    /* Step 29 — 점프로 피하는 패턴 안내(위 화살표·장화) · 보스 피격 잔상(황동 띠) */
    uiCueJump: 'assets/ui/jump_cue.webp',                     // 심연 균열·봉인 파동·봉인 사선 — 점프 입력 타이밍
    uiBossTrail: 'assets/ui/boss-damage-trail.webp',          // 보스 바에서 방금 잃은 체력 자리에 남는 황동 띠
    /* Step 30 — 발구르기(지진파): 발밑 예고 표식 · 좌우로 퍼지는 파도 · 바닥 잔광 */
    uiStompCue: 'assets/ui/stomp_cue.webp',                   // 보스 발밑 — 내려찍는 장화와 아래 화살
    uiStompWave: 'assets/ui/stomp_shockwave.webp',            // 좌우로 퍼지는 황동 지진파 (가운데가 낮고 양 끝이 솟는다)
    uiStompGlow: 'assets/ui/stomp_afterglow.webp',            // 파도가 지나간 바닥에 남는 잔광
  };

  // 첫 화면에 바로 필요한 것만 먼저 받는다 (대기·걷기·달리기·1타·리아)
  const ANIM_CRITICAL = ['idle', 'walk', 'run', 'atk1', 'lia'];
  // 나머지는 인트로가 뜬 뒤 백그라운드로 (모바일 첫 로딩 경량화)
  const ANIM_LAZY = ['atk2', 'atk3', 'dodge', 'hurt', 'scout_atk', 'boss_atk'];

  const A = {
    tex: {},
    anim: {},
    animMeta: null,
    sd: {},
    seq: {},
    fxSheets: {},        // ParticleFX 시트 이펙트 (assets/fx_particlefx/MANIFEST.json)
    total: 0,
    loaded: 0,
    _imgCache: {},
    _pending: {},

    async load(onProgress) {
      const prog = onProgress || (() => {});
      this.total = Object.keys(IMAGES).length + 6 + ANIM_CRITICAL.length + 1;
      const jobs = Object.entries(IMAGES).map(([key, path]) => this._loadOne(key, path, prog));
      this.total += Object.keys(GATE_UI).length;
      for (const [key, path] of Object.entries(GATE_UI)) {
        jobs.push(this._loadOne(key, path, prog).catch(() => { this.loaded++; prog(this.loaded / this.total); }));
      }
      jobs.push(this._loadMeta(prog));
      await Promise.all(jobs);
      await Promise.all(ANIM_CRITICAL.map((k) => this._loadAnim(k, prog)));
      try {
        const meta = await (await fetch('assets/sd/meta.json')).json();
        await Promise.all(Object.entries(meta).map(async ([key, info]) => {
          try {
            const img = await this._img(info.file);
            const base = PIXI.Texture.from(img);
            base.source.scaleMode = 'linear';
            if (info.frames) {
              // 가로 N칸 시퀀스 시트 → 프레임별 서브 텍스처
              const frames = [];
              for (let i = 0; i < info.frames; i++) {
                frames.push(new PIXI.Texture({
                  source: base.source,
                  frame: new PIXI.Rectangle(i * info.frameW, 0, info.frameW, info.frameH),
                }));
              }
              const short = key.replace(/_sd_seq$/, '');
              this.seq[short] = {
                key, frames, ax: info.anchorX, ay: info.anchorY,
                w: info.frameW, h: info.frameH, bodyH: info.bodyH || info.frameH,
                fps: info.fps || 7, strike: info.strike || 3,
              };
              this.sd[key] = { texture: frames[0], ax: info.anchorX, ay: info.anchorY,
                h: info.frameH, w: info.frameW, bodyH: info.bodyH || info.frameH };
            } else {
              this.sd[key] = {texture: base, ax:info.anchorX, ay:info.anchorY, h:info.h, w:info.w, bodyH:info.bodyH || info.h};
            }
          } catch (_) { /* optional SD art: keep original sprites/Graphics fallback */ }
        }));
      } catch (_) { /* optional SD metadata */ }

      const gen = {
        glow: () => this._glowTex(),
        soft: () => this._softDotTex(),
        fog: () => this._fogTex(),
        vignette: () => this._vignetteTex(),
        streak: () => this._streakTex(),
        ring: () => this._ringTex(),
        shadow: () => this._shadowTex(),
        halo: () => this._haloTex(),
        /* build746 — 궁극기 "면" 이펙트용 두께 있는 띠(테두리가 아니라 폭을 가진 원환).
           선(stroke) 대신 이 텍스처를 키워 퍼뜨려 파동을 면적으로 보여 준다. */
        band: () => this._bandTex(),
        mist: () => this._mistTex(),
        spark: () => this._sparkTex(),
        shard: () => this._shardTex(),
        beam: () => this._beamTex(),
      };
      for (const [key, fn] of Object.entries(gen)) {
        this.tex[key] = fn();
        this.loaded++;
        prog(this.loaded / this.total);
      }
      return this.tex;
    },

    /* 보스/몬스터 추가 프레임은 첫 화면이 뜬 뒤 비동기로 */
    async loadLazy() {
      // ParticleFX 시트는 같은 시점에 병렬로 — 첫 화면·로딩 바를 붙잡지 않는다
      this.loadFxSheets();
      for (const k of ANIM_LAZY) {
        try { await this._loadAnim(k, () => {}); } catch (e) { console.warn('lazy anim', k, e.message); }
      }
    },

    /* ParticleFX 스프라이트 시트 로드 (2026-12-12)
       particlefx.studio 무료 계정에서 받은 평범한 격자 시트(PNG SHEET)를 칸 단위로 잘라 둔다.
       · 칸 크기·프레임 수·순서(row-major)는 MANIFEST.json 이 정답 — Roblox 8x8 안내는
         로블록스 전용 파일 이야기라 이 시트에는 해당하지 않는다.
       · 아직 없으면 fx.js 의 sheet() 가 null 을 돌려주고, 호출부는 기존 절차적 검기를 그대로 쓴다. */
    async loadFxSheets() {
      if (this._fxLoading) return this.fxSheets;
      this._fxLoading = true;
      try {
        const res = await fetch('assets/fx_particlefx/MANIFEST.json', { cache: 'no-cache' });
        const man = await res.json();
        const list = Object.entries(man.sheets || {});
        await Promise.all(list.map(async ([key, info]) => {
          const img = await this._img('assets/fx_particlefx/' + (info.webp || info.file));
          const base = PIXI.Texture.from(img);
          base.source.scaleMode = 'linear';
          const frames = [];
          for (let i = 0; i < info.frames; i++) {
            const c = i % info.cols;
            const r = Math.floor(i / info.cols);
            frames.push(new PIXI.Texture({
              source: base.source,
              frame: new PIXI.Rectangle(c * info.frame_w, r * info.frame_h, info.frame_w, info.frame_h),
            }));
          }
          this.fxSheets[key] = {
            key, frames, cols: info.cols, rows: info.rows,
            fw: info.frame_w, fh: info.frame_h,
            fps: info.fps || 30, count: info.frames, duration: info.duration_s,
            contentFrames: info.content_frames || info.frames,
            firstVisible: info.first_visible_frame || 0,
            title: info.title || key, page: info.page || '',
          };
        }));
      } catch (e) {
        console.warn('fx sheets', e.message);
      }
      this._fxLoading = false;
      return this.fxSheets;
    },

    /* 아직 안 받은 동작을 쓰려 할 때: 지금 있는 프레임으로 버티고 뒤에서 받는다 */
    ensureAnim(key) {
      if (this.anim[key] || !this.animMeta || this._pending[key]) return null;
      this._pending[key] = true;
      this._loadAnim(key, () => {}).catch(() => {}).then(() => { this._pending[key] = false; });
      return null;
    },

    async _loadMeta(prog) {
      const res = await fetch('assets/anim/meta.json', { cache: 'no-cache' });
      this.animMeta = await res.json();
      this.loaded++;
      prog(this.loaded / this.total);
    },

    /* 버전 쿼리: 배포 후 CDN/브라우저에 옛 이미지가 남지 않게 */
    _v(path) {
      const v = (window.G && (G.ASSET_V || G.VERSION)) || 'v0';
      return path + (path.indexOf('?') >= 0 ? '&' : '?') + 'v=' + encodeURIComponent(v);
    },

    /* build747 — 모바일 회선의 순간 끊김(1회 5xx·timeout)으로 임계 이미지 한 장이 실패하면
       부팅 전체가 멈추던 문제를 막기 위해 이미지 한 장을 최대 3번까지 다시 받는다. */
    _img(path) {
      path = this._v(path);
      if (this._imgCache[path]) return this._imgCache[path];
      const load = (attempt) => new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error('image load failed: ' + path));
        img.src = path + (attempt > 0 ? '&retry=' + attempt : '');
      });
      const p = (async () => {
        let lastErr = null;
        for (let attempt = 0; attempt < 3; attempt++) {
          try {
            return await load(attempt);
          } catch (e) {
            lastErr = e;
            if (attempt < 2) await new Promise((r) => setTimeout(r, 200 * (attempt + 1)));
          }
        }
        throw lastErr;
      })();
      this._imgCache[path] = p;
      return p;
    },

    async _loadAnim(key, prog) {
      if (this.anim[key]) return this.anim[key];
      const m = this.animMeta.anims[key];
      if (!m) return null;
      const img = await this._img(m.file);
      const base = PIXI.Texture.from(img);
      base.source.scaleMode = 'linear';
      const entry = {
        key, fps: m.fps, loop: m.loop, file: m.file,
        frames: [], ax: m.anchorX, ay: m.anchorY,
        fw: m.frameW, fh: m.frameH, count: m.frames,
        pxBodyH: m.pxBodyH || this.animMeta.bodyH,
        bob: m.bob || null, contacts: m.contacts || null, atkScale: m.atkScale || 1,
      };
      if (m.frames > 1) {
        for (let i = 0; i < m.frames; i++) {
          entry.frames.push(new PIXI.Texture({
            source: base.source,
            frame: new PIXI.Rectangle(i * m.frameW, 0, m.frameW, m.frameH),
          }));
        }
      } else {
        entry.frames.push(base);
        entry.fw = m.w; entry.fh = m.h;
        entry.pxBodyH = m.h;
      }
      this.anim[key] = entry;
      this.loaded++;
      if (prog) prog(this.loaded / this.total);
      return entry;
    },

    _loadOne(key, path, onProgress) {
      return this._img(path).then((img) => {
        const t = PIXI.Texture.from(img);
        t.source.scaleMode = 'linear';
        this.tex[key] = t;
        this.loaded++;
        if (onProgress) onProgress(this.loaded / this.total);
        return t;
      });
    },

    _canvas(w, h) {
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      return c;
    },

    _glowTex() {
      const s = 256;
      const c = this._canvas(s, s);
      const x = c.getContext('2d');
      const g = x.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
      g.addColorStop(0, 'rgba(255,255,255,1)');
      g.addColorStop(0.25, 'rgba(255,255,255,0.6)');
      g.addColorStop(0.55, 'rgba(255,255,255,0.16)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      x.fillStyle = g;
      x.fillRect(0, 0, s, s);
      return PIXI.Texture.from(c);
    },

    _softDotTex() {
      const s = 64;
      const c = this._canvas(s, s);
      const x = c.getContext('2d');
      const g = x.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
      g.addColorStop(0, 'rgba(255,255,255,1)');
      g.addColorStop(0.5, 'rgba(255,255,255,0.5)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      x.fillStyle = g;
      x.fillRect(0, 0, s, s);
      return PIXI.Texture.from(c);
    },

    _fogTex() {
      const s = 512;
      const c = this._canvas(s, s);
      const x = c.getContext('2d');
      for (let i = 0; i < 26; i++) {
        const px = G.rand(s * 0.9, s * 0.1);
        const py = s * 0.5 + G.rand(s * 0.28, -s * 0.28);
        const r = G.rand(150, 50);
        const g = x.createRadialGradient(px, py, 0, px, py, r);
        const a = G.rand(0.13, 0.04);
        g.addColorStop(0, `rgba(255,255,255,${a})`);
        g.addColorStop(1, 'rgba(255,255,255,0)');
        x.fillStyle = g;
        x.beginPath();
        x.arc(px, py, r, 0, G.TAU);
        x.fill();
      }
      return PIXI.Texture.from(c);
    },

    /* 캐릭터 발밑 접지 그림자 — 타원 소프트 (중심 진하게, 가장자리 0) */
    _shadowTex() {
      const w = 256, h = 128;
      const c = this._canvas(w, h);
      const x = c.getContext('2d');
      const g = x.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
      g.addColorStop(0, 'rgba(0,0,0,0.95)');
      g.addColorStop(0.35, 'rgba(0,0,0,0.72)');
      g.addColorStop(0.62, 'rgba(0,0,0,0.30)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      x.setTransform(1, 0, 0, h / w, 0, (h - h) / 2);
      x.fillStyle = g;
      x.fillRect(0, 0, w, w);
      return PIXI.Texture.from(c);
    },

    /* 발밑 환경광 — 바닥이 캐릭터 빛을 받는 느낌 */
    _haloTex() {
      const w = 256, h = 128;
      const c = this._canvas(w, h);
      const x = c.getContext('2d');
      const g = x.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
      g.addColorStop(0, 'rgba(255,255,255,0.55)');
      g.addColorStop(0.42, 'rgba(255,255,255,0.22)');
      g.addColorStop(0.78, 'rgba(255,255,255,0.05)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      x.setTransform(1, 0, 0, h / w, 0, 0);
      x.fillStyle = g;
      x.fillRect(0, 0, w, w);
      return PIXI.Texture.from(c);
    },

    /* 두께를 가진 원환(도넛) — 가운데는 비고, 띠 구간만 부드럽게 밝다.
       궁극기 폭발 파동을 '선'이 아닌 '면'으로 키울 때 쓴다. */
    _bandTex() {
      const s = 256;
      const c = this._canvas(s, s);
      const x = c.getContext('2d');
      const g = x.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
      g.addColorStop(0.00, 'rgba(255,255,255,0)');
      g.addColorStop(0.46, 'rgba(255,255,255,0.02)');
      g.addColorStop(0.62, 'rgba(255,255,255,0.30)');
      g.addColorStop(0.76, 'rgba(255,255,255,0.85)');
      g.addColorStop(0.86, 'rgba(255,255,255,0.42)');
      g.addColorStop(0.95, 'rgba(255,255,255,0.08)');
      g.addColorStop(1.00, 'rgba(255,255,255,0)');
      x.fillStyle = g;
      x.fillRect(0, 0, s, s);
      return PIXI.Texture.from(c);
    },

    /* 낮게 깔리는 안개 띠 */
    _mistTex() {
      const w = 768, h = 256;
      const c = this._canvas(w, h);
      const x = c.getContext('2d');
      for (let i = 0; i < 44; i++) {
        const px = G.rand(w * 1.0, 0);
        const py = h * 0.55 + G.rand(h * 0.3, -h * 0.3);
        const rx = G.rand(230, 70);
        const ry = rx * G.rand(0.22, 0.09);
        const a = G.rand(0.10, 0.025);
        const g = x.createRadialGradient(px, py, 0, px, py, rx);
        g.addColorStop(0, `rgba(255,255,255,${a})`);
        g.addColorStop(1, 'rgba(255,255,255,0)');
        x.save();
        x.translate(px, py);
        x.scale(1, ry / rx);
        x.translate(-px, -py);
        x.fillStyle = g;
        x.beginPath();
        x.arc(px, py, rx, 0, G.TAU);
        x.fill();
        x.restore();
      }
      return PIXI.Texture.from(c);
    },

    /* 네 갈래 스파크 (타격 섬광) */
    _sparkTex() {
      const s = 128;
      const c = this._canvas(s, s);
      const x = c.getContext('2d');
      x.translate(s / 2, s / 2);
      const star = (r1, r2, w, a) => {
        x.beginPath();
        for (let i = 0; i < 4; i++) {
          const ang = (i / 4) * G.TAU;
          const nx = Math.cos(ang + Math.PI / 4), ny = Math.sin(ang + Math.PI / 4);
          x.moveTo(0, 0);
          x.lineTo(nx * w, ny * w);
          x.lineTo(Math.cos(ang) * r1, Math.sin(ang) * r1);
          x.lineTo(-nx * w, -ny * w);
          x.closePath();
        }
        x.fillStyle = `rgba(255,255,255,${a})`;
        x.fill();
        x.beginPath();
        x.arc(0, 0, r2, 0, G.TAU);
        x.fill();
      };
      star(s * 0.48, s * 0.16, s * 0.045, 0.95);
      star(s * 0.30, s * 0.10, s * 0.02, 0.8);
      return PIXI.Texture.from(c);
    },

    /* 파편 조각 */
    _shardTex() {
      const s = 32;
      const c = this._canvas(s, s);
      const x = c.getContext('2d');
      x.beginPath();
      x.moveTo(s * 0.5, 0);
      x.lineTo(s * 0.92, s * 0.62);
      x.lineTo(s * 0.42, s);
      x.lineTo(s * 0.08, s * 0.55);
      x.closePath();
      const g = x.createLinearGradient(0, 0, s, s);
      g.addColorStop(0, 'rgba(255,255,255,0.95)');
      g.addColorStop(1, 'rgba(255,255,255,0.35)');
      x.fillStyle = g;
      x.fill();
      return PIXI.Texture.from(c);
    },

    /* 성문에서 내려오는 빛줄기 (부드러운 사다리꼴) */
    _beamTex() {
      const w = 256, h = 512;
      const c = this._canvas(w, h);
      const x = c.getContext('2d');
      const g = x.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, 'rgba(255,255,255,0.55)');
      g.addColorStop(0.35, 'rgba(255,255,255,0.26)');
      g.addColorStop(0.75, 'rgba(255,255,255,0.08)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      x.fillStyle = g;
      x.beginPath();
      x.moveTo(w * 0.34, 0);
      x.lineTo(w * 0.66, 0);
      x.lineTo(w * 1.0, h);
      x.lineTo(w * 0.0, h);
      x.closePath();
      x.fill();
      // 좌우 페더
      const side = x.createLinearGradient(0, 0, w, 0);
      side.addColorStop(0, 'rgba(0,0,0,0)');
      side.addColorStop(0.5, 'rgba(255,255,255,0.10)');
      side.addColorStop(1, 'rgba(0,0,0,0)');
      x.globalCompositeOperation = 'lighter';
      x.fillStyle = side;
      x.fillRect(0, 0, w, h);
      return PIXI.Texture.from(c);
    },

    _vignetteTex() {
      const w = 1280, h = 720;
      const c = this._canvas(w, h);
      const x = c.getContext('2d');
      const g = x.createRadialGradient(w / 2, h * 0.52, h * 0.22, w / 2, h * 0.52, h * 0.92);
      g.addColorStop(0, 'rgba(0,0,0,0)');
      g.addColorStop(0.6, 'rgba(2,4,12,0.28)');
      g.addColorStop(1, 'rgba(2,4,12,0.82)');
      x.fillStyle = g;
      x.fillRect(0, 0, w, h);
      return PIXI.Texture.from(c);
    },

    _streakTex() {
      const w = 128, h = 512;
      const c = this._canvas(w, h);
      const x = c.getContext('2d');
      const g = x.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, 'rgba(180,220,255,0.55)');
      g.addColorStop(0.45, 'rgba(150,200,255,0.20)');
      g.addColorStop(1, 'rgba(120,180,255,0)');
      x.fillStyle = g;
      x.beginPath();
      x.moveTo(w * 0.5, 0);
      x.lineTo(w * 0.92, h);
      x.lineTo(w * 0.6, h);
      x.lineTo(w * 0.34, 0);
      x.closePath();
      x.fill();
      const blur = x.createRadialGradient(w / 2, h * 0.5, 0, w / 2, h * 0.5, w * 0.5);
      blur.addColorStop(0, 'rgba(255,255,255,0.35)');
      blur.addColorStop(1, 'rgba(255,255,255,0)');
      x.globalCompositeOperation = 'lighter';
      x.fillStyle = blur;
      x.fillRect(0, 0, w, h);
      return PIXI.Texture.from(c);
    },

    _ringTex() {
      const s = 256;
      const c = this._canvas(s, s);
      const x = c.getContext('2d');
      const cx = s / 2;
      x.strokeStyle = 'rgba(255,255,255,0.95)';
      x.lineWidth = 7;
      x.beginPath();
      x.arc(cx, cx, s / 2 - 12, 0, G.TAU);
      x.stroke();
      x.strokeStyle = 'rgba(255,255,255,0.28)';
      x.lineWidth = 22;
      x.beginPath();
      x.arc(cx, cx, s / 2 - 16, 0, G.TAU);
      x.stroke();
      return PIXI.Texture.from(c);
    },
  };

  G.Assets = A;
})();
