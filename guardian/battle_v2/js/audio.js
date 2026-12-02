/* audio.js : BGM(보스전 트랙) + 절차적 효과음(WebAudio) + 한국어 보이스
 *
 * Step 16 믹스 밸런스 정비
 *  - 신호 경로: 개별 SFX → sfxBus → master → limiter → destination
 *    (다단히트로 소리가 겹쳐도 limiter가 찢어짐을 막는다)
 *  - 같은 프레임 중복 방지: 효과음별 최소 재생 간격(gate)
 *  - 보이스 겹침 방지: 동시 1개 + 우선순위(보스 > 지원 > 카엘) + 종료 후 쿨다운
 *  - 보이스가 나오는 동안 BGM을 낮춘다(더킹). 내려가는 0.08초 · 올라오는 0.34초 곡선으로
 *    뚝 끊기지 않게 하고, 로비(0.22)↔전투(0.38) 기저 볼륨도 0.35초 램프로 넘긴다.
 *  - 음소거는 SFX·BGM·보이스 전부에 즉시 적용된다
 *  - 모바일 브라우저 잠금 해제: 첫 제스처에서 AudioContext.resume + 대기 중이던 BGM/보이스 재시도
 *  - 앱 전환·전화 수신(visibilitychange·blur)에서 BGM을 멈추고, 복귀하면 그 자리에서 이어 틀어
 *    뭉개짐/먹통을 막는다
 */
(function () {
  const Sfx = {
    ctx: null,
    master: null,
    limiter: null,
    sfxBus: null,
    muted: false,
    bgm: null,
    bgmStarted: false,
    bgmVolume: 0.38,          // 기저 볼륨의 현재 값(램프 중간값)
    bgmBase: 0.38,            // 기저 볼륨 목표 (로비 0.22 · 전투 0.38)
    _rampRate: 0,             // 기저 볼륨 램프 속도(초당)
    duck: 1,                  // 지금의 더킹 계수 (1 = 원래)
    duckTarget: 1,
    duckHold: 0,              // 더킹을 유지할 남은 시간(초) — 프레임 시간으로 센다
    voiceVolume: 0.66,
    voiceGap: 0.65,          // 보이스와 보이스 사이 최소 간격(초)
    mix: {
      master: 0.9, sfx: 0.95, duck: 0.42,
      bgm: 0.38, bgmLobby: 0.22,
      duckIn: 0.08, duckOut: 0.34, bgmRamp: 0.35, voiceFade: 0.12,
    },
    counts: {
      hit: 0, hitSkip: 0, slash: 0, slashSkip: 0, step: 0, magic: 0, ui: 0, voice: 0, voiceSkip: 0,
      unlock: 0, background: 0, foreground: 0, voiceRetry: 0, reset: 0,
    },
    visible: true,

    init() {
      if (this.ctx) return;
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : this.mix.master;
      // 여러 타격음이 겹칠 때 파형이 찢어지지 않도록 마스터 끝단에 리미터를 둔다
      this.limiter = this.ctx.createDynamicsCompressor();
      this.limiter.threshold.value = -10;
      this.limiter.knee.value = 8;
      this.limiter.ratio.value = 6;
      this.limiter.attack.value = 0.003;
      this.limiter.release.value = 0.18;
      this.master.connect(this.limiter);
      this.limiter.connect(this.ctx.destination);
      this.sfxBus = this.ctx.createGain();
      this.sfxBus.gain.value = this.mix.sfx;
      this.sfxBus.connect(this.master);
      this._noiseBuf = this._makeNoise(1.0);
      this._gate = {};
      this._voices = [];
      this._bindLifecycle();
      // 더킹·기저 볼륨은 게임 프레임(battle.update)에서 mixTick(dt) 으로 움직이고,
      // 로비·일시정지처럼 프레임이 멈춘 화면에서는 40ms 타이머가 대신 굴린다.
      if (!this._mixTimer) this._mixTimer = setInterval(() => this.mixTick(0.04), 40);
    },

    /* 앱 전환·전화 수신·포커스 이동에서 오디오가 뭉개지거나 멈춘 채 돌아오지 않도록 */
    _bindLifecycle() {
      if (this._lifeBound || typeof document === 'undefined') return;
      this._lifeBound = true;
      document.addEventListener('visibilitychange', () => {
        if (document.hidden) this._onBackground('visibility');
        else this._onForeground('visibility');
      });
      window.addEventListener('blur', () => {
        // 브라우저 창 포커스만 잃은 경우에는 소리를 건드리지 않는다(다른 창 클릭 등).
        setTimeout(() => { if (document.hidden) this._onBackground('blur'); }, 120);
      });
      window.addEventListener('focus', () => {
        if (this.visible === false) this._onForeground('focus');
      });
    },

    _onBackground(via) {
      this.visible = false;
      this.counts.background++;
      this._bgmWasPlaying = !!(this.bgm && !this.bgm.paused && this.bgmStarted);
      this._bgStateBefore = this.ctx ? this.ctx.state : null;
      this._lifeLog = { via: via || 'hidden', at: this._nowMs(), bgmPaused: false, ctx: this._bgStateBefore };
      if (this.bgm && !this.bgm.paused) {
        try { this.bgm.pause(); this._lifeLog.bgmPaused = true; } catch (_) {}
      }
      if (this.ctx && this.ctx.state === 'running' && this.ctx.suspend) {
        try { this.ctx.suspend(); } catch (_) {}
      }
      return this._lifeLog;
    },

    _onForeground(via) {
      if (this.visible) return this._lifeLog || null;
      this.visible = true;
      this.counts.foreground++;
      if (this.ctx && this.ctx.state !== 'running' && this.ctx.resume) {
        try { this.ctx.resume(); } catch (_) {}
      }
      if (this._bgmWasPlaying && this.bgmBase > 0.01 && !this.muted && this.bgm) {
        this._resumeBgm();
      }
      this._bgmWasPlaying = false;
      this._applyBgmVolume();
      return { via: via || 'visible', at: this._nowMs(), bgm: !!(this.bgm && !this.bgm.paused) };
    },

    _makeNoise(sec) {
      const ctx = this.ctx;
      const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * sec), ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      return buf;
    },

    /* 첫 제스처 · 복귀 · 디버그에서 부른다. 이미 풀려 있으면 잠금 해제 횟수는 늘리지 않는다. */
    resume(via) {
      this.init();
      if (!this.ctx) return false;
      const wasSuspended = this.ctx.state !== 'running';
      if (wasSuspended) {
        const p = this.ctx.resume();
        if (p && p.catch) p.catch(() => {});
        this.counts.unlock++;
        // 한 제스처 안에서 resume 이 여러 번 불려도 '처음 잡은 경로'를 남긴다
        const nowMs = Date.now();
        if (!this._lastUnlock || nowMs - this._lastUnlock.at > 1200) {
          this._lastUnlock = { at: nowMs, via: via || 'gesture', state: 'resume' };
        }
      } else if (!this._lastUnlock) {
        this._lastUnlock = { at: Date.now(), via: via || 'gesture', state: this.ctx.state };
      }
      // BGM(4.9MB)은 첫 터치 직후에도 바로 받지 않고, 전투가 시작된 뒤 비동기로 받는다
      if (!this.bgm && !this._bgmScheduled) this._scheduleBgm(1500);
      if (this._needGesture && this.bgm) {
        this._needGesture = false;
        this._playBgm();
      }
      this._retryPendingVoice();
      return true;
    },

    _scheduleBgm(delay) {
      this._bgmScheduled = true;
      const go = () => setTimeout(() => this._loadBgm(), delay);
      if (window.requestIdleCallback) window.requestIdleCallback(go, { timeout: 2500 });
      else go();
    },

    _loadBgm() {
      if (this.bgm) return;
      const a = new Audio();
      a.src = 'audio/boss_bgm.mp3';
      a.loop = true;
      a.volume = this.muted ? 0 : this._bgmOut();
      a.preload = 'auto';
      this.bgm = a;
      this._wantPlay = true;
      a.addEventListener('canplay', () => {
        if (this._wantPlay) this._playBgm();
        this._applyBgmVolume();
      });
      a.load();
    },

    _playBgm() {
      if (!this.bgm || this.bgmStarted) return;
      const p = this.bgm.play();
      if (p && p.then) {
        p.then(() => { this.bgmStarted = true; this._applyBgmVolume(); })
          .catch(() => { this._needGesture = true; });
      } else {
        this.bgmStarted = true;
      }
    },

    /* 백그라운드에서 멈춘 BGM을 같은 자리에서 다시 튼다 */
    _resumeBgm() {
      if (!this.bgm) return;
      const p = this.bgm.play();
      if (p && p.then) {
        p.then(() => { this.bgmStarted = true; this._applyBgmVolume(); }).catch(() => { this._needGesture = true; });
      } else {
        this.bgmStarted = true;
      }
    },

    /* 로비(0.22)↔전투(0.38) 기저 볼륨을 뚝 끊지 않고 secs 동안 옮긴다 */
    setBgmBase(v, secs) {
      const to = Math.max(0, Math.min(1, v == null ? this.mix.bgm : v));
      const dur = secs == null ? this.mix.bgmRamp : Math.max(0.02, secs);
      this.bgmBase = to;
      if (dur <= 0.05) {
        this.bgmVolume = to;
        this._rampRate = 0;
      } else {
        this._rampRate = Math.abs(to - this.bgmVolume) / dur;
      }
      this._applyBgmVolume();
      return to;
    },

    toggleMute() {
      this.muted = !this.muted;
      if (this.master) this.master.gain.value = this.muted ? 0 : this.mix.master;
      // 보이스(HTMLAudio)도 함께 음소거한다
      (this._voices || []).forEach((v) => {
        clearInterval(v.fadeT);
        try { v.a.volume = this.muted ? 0 : this.voiceVolume; } catch (_) {}
      });
      this._applyBgmVolume();
      if (!this.muted) this._restoreBgmAfterMute();
      return this.muted;
    },

    _restoreBgmAfterMute() {
      if (!this.bgm || this.bgmBase <= 0.01) return;
      if (this.bgm.paused && this.bgmStarted) this._resumeBgm();
      this._applyBgmVolume();
    },

    /* 효과음 공통 게이트: 같은 소리가 한 프레임에 여러 번 겹치지 않게 한다 */
    _gateOk(key, gap) {
      if (!this.ctx) return false;
      const t = this.ctx.currentTime;
      const last = this._gate[key];
      if (last !== undefined && t - last < gap) return false;
      this._gate[key] = t;
      return true;
    },

    _bus() { return this.sfxBus || this.master; },

    _env(node, t0, a, d, peak) {
      const g = node.gain;
      g.setValueAtTime(0.0001, t0);
      g.exponentialRampToValueAtTime(peak, t0 + a);
      g.exponentialRampToValueAtTime(0.0001, t0 + a + d);
    },

    _nowMs() {
      return (typeof performance !== 'undefined' ? performance.now() : Date.now());
    },

    /* BGM 실제 출력 볼륨 = 기저 × 더킹 × 음소거 */
    _bgmOut() {
      if (this.muted) return 0;
      return Math.max(0, Math.min(1, this.bgmVolume * this.duck));
    },

    _applyBgmVolume() {
      if (!this.bgm) return;
      const v = this._bgmOut();
      if (Math.abs((this.bgm.volume || 0) - v) > 0.003) {
        try { this.bgm.volume = v; } catch (_) {}
      }
    },

    /* 믹스 틱 — 기저 볼륨 램프와 더킹 곡선을 함께 움직인다.
     * 게임 update 가 realDt 로 부르고, 프레임이 없을 때는 40ms 타이머가 0.04 로 부른다. */
    mixTick(dt) {
      dt = Math.max(0, Math.min(0.25, dt || 0.04));
      let changed = false;
      if (this.duckHold > 0) {
        this.duckHold -= dt;
        if (this.duckHold <= 0) { this.duckHold = 0; this.duckTarget = 1; changed = true; }
      }
      if (this.bgmVolume !== this.bgmBase) {
        const d = this.bgmBase - this.bgmVolume;
        const rate = this._rampRate > 0.0001 ? this._rampRate : Math.abs(d) / this.mix.bgmRamp;
        const step = rate * dt;
        this.bgmVolume = Math.abs(d) <= step ? this.bgmBase : this.bgmVolume + Math.sign(d) * step;
        changed = true;
      }
      if (Math.abs(this.duck - this.duckTarget) > 0.001) {
        const d = this.duckTarget - this.duck;
        const secs = d < 0 ? this.mix.duckIn : this.mix.duckOut;
        const step = Math.max(0.004, (1 / Math.max(0.02, secs)) * dt);
        this.duck = Math.abs(d) <= step ? this.duckTarget : this.duck + Math.sign(d) * step;
        changed = true;
      }
      if (changed) this._applyBgmVolume();
    },

    /* BGM 더킹: 보이스·연출음이 나오는 동안 배경음을 잠깐 낮춘다.
     * 유지 시간을 타이머가 아니라 믹스 클록으로 세어, 프레임이 끊겨도 복귀가 어긋나지 않는다. */
    _duck(sec, ratio) {
      if (!this.bgm) return;
      this.duckTarget = ratio === undefined ? this.mix.duck : Math.max(0, Math.min(1, ratio));
      this.duckHold = Math.max(0.12, sec || 0);
    },

    /* 더킹·램프를 즉시 원래대로 — 판을 넘길 때(로비·재도전) 남은 곡선이 다음 화면을 덮지 않게 */
    resetMix(base) {
      this.duckHold = 0;
      this.duck = 1;
      this.duckTarget = 1;
      if (base != null) {
        this.bgmBase = Math.max(0, Math.min(1, base));
        this.bgmVolume = this.bgmBase;
        this._rampRate = 0;
      }
      this.stopVoice();
      this.counts.reset++;
      this._applyBgmVolume();
      return { duck: this.duck, bgm: this._bgmOut(), base: this.bgmBase };
    },

    /* 검기 스윙 */
    slash(pitch = 1) {
      if (!this.ctx || this.muted) return;
      if (!this._gateOk('slash', 0.045)) { this.counts.slashSkip++; return; }
      this.counts.slash++;
      const ctx = this.ctx, t = ctx.currentTime;
      const src = ctx.createBufferSource();
      src.buffer = this._noiseBuf;
      src.playbackRate.value = pitch;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1800 * pitch, t);
      bp.frequency.exponentialRampToValueAtTime(520, t + 0.18);
      bp.Q.value = 1.1;
      const g = ctx.createGain();
      this._env(g, t, 0.012, 0.2, 0.28);
      src.connect(bp).connect(g).connect(this._bus());
      src.start(t);
      src.stop(t + 0.3);
    },

    /* 타격 — light/heavy 두 계열은 서로 다른 게이트를 써서 같이 울릴 수 있게 한다 */
    hit(heavy = false) {
      if (!this.ctx || this.muted) return;
      // 같은 무게의 타격음이 한 프레임에 3~4번 겹쳐 '찢어지는' 현상 방지
      if (!this._gateOk(heavy ? 'hitHeavy' : 'hitLight', heavy ? 0.05 : 0.032)) {
        this.counts.hitSkip++;
        return;
      }
      this.counts.hit++;
      const ctx = this.ctx, t = ctx.currentTime;
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(heavy ? 180 : 260, t);
      osc.frequency.exponentialRampToValueAtTime(heavy ? 46 : 70, t + 0.14);
      const g = ctx.createGain();
      this._env(g, t, 0.005, heavy ? 0.3 : 0.16, heavy ? 0.4 : 0.26);
      osc.connect(g).connect(this._bus());
      osc.start(t);
      osc.stop(t + 0.4);

      const n = ctx.createBufferSource();
      n.buffer = this._noiseBuf;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 900;
      const ng = ctx.createGain();
      this._env(ng, t, 0.003, 0.1, 0.18);
      n.connect(hp).connect(ng).connect(this._bus());
      n.start(t);
      n.stop(t + 0.16);
    },

    /* 마법 / 스킬 */
    magic() {
      if (!this.ctx || this.muted) return;
      if (!this._gateOk('magic', 0.08)) return;
      this.counts.magic++;
      const ctx = this.ctx, t = ctx.currentTime;
      [660, 990, 1320].forEach((f, i) => {
        const o = ctx.createOscillator();
        o.type = 'sine';
        o.frequency.setValueAtTime(f, t);
        o.frequency.exponentialRampToValueAtTime(f * 1.5, t + 0.5);
        const g = ctx.createGain();
        this._env(g, t + i * 0.02, 0.02, 0.5, 0.1);
        o.connect(g).connect(this._bus());
        o.start(t);
        o.stop(t + 0.6);
      });
    },

    /* 퍼펙트 카운터 */
    counter() {
      if (!this.ctx || this.muted) return;
      const ctx = this.ctx, t = ctx.currentTime;
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(120, t);
      o.frequency.exponentialRampToValueAtTime(880, t + 0.25);
      const g = ctx.createGain();
      this._env(g, t, 0.005, 0.45, 0.22);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(1200, t);
      lp.frequency.exponentialRampToValueAtTime(6000, t + 0.3);
      o.connect(lp).connect(g).connect(this._bus());
      o.start(t);
      o.stop(t + 0.55);
      this.hit(true);
    },

    /* 보스 등장 */
    bossRoar() {
      if (!this.ctx || this.muted) return;
      const ctx = this.ctx, t = ctx.currentTime;
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(70, t);
      o.frequency.exponentialRampToValueAtTime(38, t + 0.9);
      const g = ctx.createGain();
      this._env(g, t, 0.06, 1.0, 0.32);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(400, t);
      o.connect(lp).connect(g).connect(this._bus());
      o.start(t);
      o.stop(t + 1.2);
      this._duck(1.1, 0.5);
    },

    /* 발걸음 (달리기/걷기 접지음) */
    step(power = 1) {
      if (!this.ctx || this.muted) return;
      if (!this._gateOk('step', 0.055)) return;
      this.counts.step++;
      const ctx = this.ctx, t = ctx.currentTime;
      const n = ctx.createBufferSource();
      n.buffer = this._noiseBuf;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 420 + 260 * power;
      const ng = ctx.createGain();
      this._env(ng, t, 0.004, 0.075, 0.055 + 0.05 * power);
      n.connect(lp).connect(ng).connect(this._bus());
      n.start(t);
      n.stop(t + 0.14);
    },

    /* UI */
    ui(up = true) {
      if (!this.ctx || this.muted) return;
      if (!this._gateOk('ui', 0.05)) return;
      this.counts.ui++;
      const ctx = this.ctx, t = ctx.currentTime;
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(up ? 880 : 520, t);
      const g = ctx.createGain();
      this._env(g, t, 0.004, 0.07, 0.08);
      o.connect(g).connect(this._bus());
      o.start(t);
      o.stop(t + 0.1);
    },

    /* 검증용 믹싱 상태 */
    mixState() {
      return {
        muted: this.muted,
        ctx: this.ctx ? this.ctx.state : null,
        master: this.master ? +this.master.gain.value.toFixed(3) : null,
        sfx: this.sfxBus ? +this.sfxBus.gain.value.toFixed(3) : null,
        bgm: this.bgm ? +this.bgm.volume.toFixed(3) : null,
        bgmBase: +this.bgmVolume.toFixed(3),
        bgmTarget: +this.bgmBase.toFixed(3),
        bgmStarted: this.bgmStarted,
        bgmPaused: this.bgm ? !!this.bgm.paused : null,
        bgmLoop: this.bgm ? !!this.bgm.loop : null,
        duck: +this.duck.toFixed(3),
        duckTarget: +this.duckTarget.toFixed(3),
        duckHold: +this.duckHold.toFixed(2),
        limiter: this.limiter ? { threshold: this.limiter.threshold.value, ratio: this.limiter.ratio.value } : null,
        mix: Object.assign({}, this.mix),
        voice: this._voice && this._voice.playing ? this._voice.name : null,
        voiceVol: this.voiceVolume,
        activeVoices: (this._voices || []).filter((v) => v.playing).length,
        counts: Object.assign({}, this.counts),
        visible: this.visible,
        suspended: !!(this.ctx && this.ctx.state !== 'running'),
        lastUnlock: this._lastUnlock || null,
        lifeLog: this._lifeLog || null,
        pendingVoice: this._pendingVoice ? this._pendingVoice.name : null,
        gates: Object.keys(this._gate || {}).length,
      };
    },

    audioState() { return this.mixState(); },
  };

  G.Sfx = Sfx;
  Sfx._voiceT = {};
  Sfx._voice = null;
  Sfx._voiceEndAt = -1e9;
  Sfx._voices = [];
  Sfx._gate = {};

  Sfx.stopVoice = function () {
    const v = this._voice;
    if (!v) return;
    clearInterval(v.fadeT);
    try { v.a.pause(); v.a.currentTime = 0; } catch (_) {}
    v.playing = false;
    const i = this._voices.indexOf(v);
    if (i >= 0) this._voices.splice(i, 1);
    this._voice = null;
    this._voiceEndAt = this._nowMs();
  };

  /* 보이스 볼륨 짧은 페이드 — 시작/종료가 딱딱 끊기지 않게(0.12초). 값은 항상 voiceVolume 기준 */
  Sfx._fadeVoice = function (rec, to, secs) {
    if (!rec || !rec.a) return;
    clearInterval(rec.fadeT);
    const from = rec.a.volume;
    const steps = Math.max(1, Math.round((secs || this.mix.voiceFade) / 0.03));
    let n = 0;
    rec.fadeT = setInterval(() => {
      n++;
      const p = Math.min(1, n / steps);
      const v = from + (to - from) * p;
      try { rec.a.volume = this.muted ? 0 : Math.max(0, Math.min(1, v)); } catch (_) {}
      if (p >= 1) { clearInterval(rec.fadeT); rec.fadeT = null; }
    }, 30);
  };

  /* 잠금 때문에 재생에 실패한 보이스를 첫 제스처에서 한 번만 다시 시도한다 */
  Sfx._retryPendingVoice = function () {
    const p = this._pendingVoice;
    if (!p) return false;
    if (this._nowMs() - p.at > 2500) { this._pendingVoice = null; return false; }
    this._pendingVoice = null;
    this.counts.voiceRetry++;
    return this.playVoice(p.name, Object.assign({}, p.opts, { min: 0 }));
  };

  /* 한국어 보이스 — 파일이 없거나 재생이 막혀도 게임은 계속된다.
   * 동시에 하나만 재생하고, 우선순위가 높은 쪽(보스 3 > 지원 2 > 카엘 1 > 잡음성 0)이
   * 들어오면 낮은 쪽을 끊는다. 같은 이름은 min 간격으로 제한한다. */
  Sfx.playVoice = function (name, opts) {
    if (!/^[a-z0-9_]+$/i.test(name)) return false;
    const o = opts || {};
    const now = this._nowMs();
    const min = o.min === undefined ? 900 : o.min;
    if (now - (this._voiceT[name] || -1e9) < min) { this.counts.voiceSkip++; return false; }
    if (o.chance !== undefined && Math.random() > o.chance) { this.counts.voiceSkip++; return false; }
    const prio = o.priority === undefined ? 1 : o.priority;
    const cur = this._voice;
    const curPlaying = !!(cur && cur.playing);
    if (curPlaying) {
      if (cur.priority >= prio) { this.counts.voiceSkip++; return false; }  // 겹치지 않게 건너뛴다
      this.stopVoice();                                                     // 더 센 목소리가 이어받는다
    } else if (now - this._voiceEndAt < this.voiceGap && prio < 3) {
      this.counts.voiceSkip++;
      return false;
    }
    this._voiceT[name] = now;
    this.counts.voice++;
    try {
      const a = new Audio('audio/' + name + '.mp3');
      a.volume = this.muted ? 0 : Math.max(0.02, this.voiceVolume * 0.35);
      const rec = { name, a, playing: true, priority: prio };
      this._voices.push(rec);
      this._voice = rec;
      const done = () => {
        if (!rec.playing) return;
        rec.playing = false;
        if (this._voice === rec) { this._voice = null; this._voiceEndAt = this._nowMs(); }
        const i = this._voices.indexOf(rec);
        if (i >= 0) this._voices.splice(i, 1);
      };
      a.addEventListener('ended', done);
      a.addEventListener('error', done);
      const result = a.play();
      if (result && result.catch) {
        result.catch(() => {
          done();
          this._pendingVoice = { name, opts: o, at: this._nowMs() };
        });
      } else {
        this._fadeVoice(rec, this.voiceVolume, this.mix.voiceFade);
      }
      if (result && result.then) {
        result.then(() => this._fadeVoice(rec, this.voiceVolume, this.mix.voiceFade)).catch(() => {});
      }
      this._duck(1.0, this.mix.duck);
    } catch (_) {
      this._voice = null;
    }
    return true;
  };
  Sfx._voice = null;
})();
