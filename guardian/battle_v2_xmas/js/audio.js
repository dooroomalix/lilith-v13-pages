/* audio.js : BGM(보스전·각성 트랙) + 절차적 효과음(WebAudio) + 한국어 보이스
 *
 * Step 16 믹스 밸런스 정비 (본편 audio.js 와 같은 신호 경로)
 *  - 개별 SFX → sfxBus → master → limiter → destination
 *    (다단히트·다수 적이 겹쳐도 limiter 가 찢어짐을 막는다)
 *  - 효과음별 최소 재생 간격(gate) — 같은 소리가 한 프레임에 겹치지 않는다
 *  - 보이스는 최대 2채널(우선순위·쿨다운), 재생 중 BGM 더킹은 내려가는 0.08초·올라오는 0.34초 곡선
 *  - 로비↔전투·각성 크로스페이드·엔딩 페이드를 한 곳(_applyBgmVolumes)에서 계산한다
 *  - 모바일 첫 제스처에서 AudioContext.resume + 대기 중이던 BGM/보이스 재시도
 *  - 앱 전환·전화 수신(visibilitychange·blur)에서 BGM 을 멈추고 복귀 시 같은 자리에서 이어 튼다
 */
(function () {
  const Sfx = {
    ctx: null,
    master: null,
    limiter: null,
    sfxBus: null,
    muted: false,
    bgm: null,               // 기준(전투) 트랙 Audio — 호환용
    bgmStarted: false,
    bgmVolume: 0.38,
    /* Step 11-4 — 두 트랙(전투·각성) 크로스페이드 BGM */
    bgmMode: 'battle',       // 'battle' | 'awakening'
    bgmTracks: {},           // kind -> { kind, a, fade, want, ready, playing }
    bgmBase: null,           // 지금의 기준 볼륨(엔딩 페이드가 줄인다)
    /* Step 16 — 더킹 곡선(1 = 원래, voiceDuck/bgmVolume = 보이스 중) */
    duck: 1,
    duckTarget: 1,
    duckHold: 0,
    duckIn: 0.08,
    duckOut: 0.34,
    voiceDuck: 0.16,         // 보이스 재생 중 BGM 볼륨(절대값)
    voiceMax: 2,             // 동시 채널 상한
    visible: true,
    counts: { unlock: 0, background: 0, foreground: 0, voiceRetry: 0, hit: 0, hitSkip: 0, slash: 0, slashSkip: 0, step: 0, magic: 0, ui: 0 },

    init() {
      if (this.ctx) return;
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.9;
      // 겹치는 타격음이 찢어지지 않도록 마스터 끝단에 리미터
      this.limiter = this.ctx.createDynamicsCompressor();
      this.limiter.threshold.value = -10;
      this.limiter.knee.value = 8;
      this.limiter.ratio.value = 6;
      this.limiter.attack.value = 0.003;
      this.limiter.release.value = 0.18;
      this.master.connect(this.limiter);
      this.limiter.connect(this.ctx.destination);
      this.sfxBus = this.ctx.createGain();
      this.sfxBus.gain.value = 0.95;
      this.sfxBus.connect(this.master);
      if (this.bgmBase == null) this.bgmBase = this.bgmVolume;
      this._noiseBuf = this._makeNoise(1.0);
      this._gate = {};
      this._bindLifecycle();
      if (!this._mixTimer) this._mixTimer = setInterval(() => this.mixTick(0.04), 40);
    },

    _bindLifecycle() {
      if (this._lifeBound || typeof document === 'undefined') return;
      this._lifeBound = true;
      document.addEventListener('visibilitychange', () => {
        if (document.hidden) this._onBackground('visibility');
        else this._onForeground('visibility');
      });
      window.addEventListener('blur', () => {
        setTimeout(() => { if (document.hidden) this._onBackground('blur'); }, 120);
      });
      window.addEventListener('focus', () => {
        if (this.visible === false) this._onForeground('focus');
      });
    },

    _onBackground(via) {
      this.visible = false;
      this.counts.background++;
      const playing = [];
      Object.keys(this.bgmTracks).forEach((k) => {
        const t = this.bgmTracks[k];
        if (t && t.a && !t.a.paused) { playing.push(k); try { t.a.pause(); } catch (_) {} }
      });
      this._bgTracks = playing;
      if (this.ctx && this.ctx.state === 'running' && this.ctx.suspend) {
        try { this.ctx.suspend(); } catch (_) {}
      }
      this._lifeLog = { via: via || 'hidden', at: (typeof performance !== 'undefined' ? performance.now() : Date.now()), bgmPaused: playing, ctx: this.ctx ? this.ctx.state : null };
      return this._lifeLog;
    },

    _onForeground(via) {
      if (this.visible) return this._lifeLog || null;
      this.visible = true;
      this.counts.foreground++;
      if (this.ctx && this.ctx.state !== 'running' && this.ctx.resume) {
        try { this.ctx.resume(); } catch (_) {}
      }
      (this._bgTracks || []).forEach((k) => {
        const t = this.bgmTracks[k];
        if (t && t.want && t.a && t.a.paused) this._playTrack(k);
      });
      this._bgTracks = [];
      this._applyBgmVolumes();
      return { via: via || 'visible', at: (typeof performance !== 'undefined' ? performance.now() : Date.now()) };
    },

    _makeNoise(sec) {
      const ctx = this.ctx;
      const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * sec), ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      return buf;
    },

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
      if (this._needGesture) {
        this._needGesture = false;
        const t = this.bgmTracks[this.bgmMode];
        if (t) this._playTrack(this.bgmMode);
        else this._loadBgm();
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

    /* 트랙 하나를 만들고 재생 준비만 해 둔다 (loop · 자동재생 금지) */
    _makeTrack(kind, src) {
      if (this.bgmTracks[kind]) return this.bgmTracks[kind];
      let a = null;
      try { a = new Audio(src); } catch (_) { return null; }
      a.loop = true;
      a.preload = 'auto';
      a.volume = 0;
      const rec = { kind, a, src, fade: kind === this.bgmMode ? 1 : 0, want: false, ready: false, playing: false, failed: false };
      a.addEventListener('canplay', () => {
        rec.ready = true;
        if (rec.want) this._playTrack(kind);
        this._applyBgmVolumes();
      });
      a.addEventListener('error', () => { rec.failed = true; });
      a.load();
      this.bgmTracks[kind] = rec;
      if (kind === 'battle') this.bgm = a;
      return rec;
    },

    _playTrack(kind) {
      const t = this.bgmTracks[kind];
      if (!t || !t.a) return false;
      t.want = true;
      if (!t.a.paused) { t.playing = true; return true; }
      const p = t.a.play();
      if (p && p.then) {
        p.then(() => {
          t.playing = true;
          if (kind === this.bgmMode) this.bgmStarted = true;
          this._applyBgmVolumes();
        }).catch(() => { this._needGesture = true; });
      } else {
        t.playing = true;
        if (kind === this.bgmMode) this.bgmStarted = true;
      }
      return true;
    },

    _pauseTrack(kind) {
      const t = this.bgmTracks[kind];
      if (!t || !t.a) return;
      t.want = false;
      t.playing = false;
      try { t.a.pause(); } catch (_) {}
    },

    _loadBgm() {
      if (this.bgmTracks.battle) return;
      const t = this._makeTrack('battle', 'audio/boss_bgm.mp3');
      if (!t) return;
      t.want = true;
      if (t.ready) this._playTrack('battle');
      this._applyBgmVolumes();
    },

    /* 각성 전용 트랙을 미리 받아 둔다 — 각성 순간에 로딩 지연이 없도록 */
    preloadAwakenBgm() {
      const t = this._makeTrack('awakening', 'audio/bgm_xmas_awakening.mp3');
      if (!t) return null;
      return { ready: t.ready, src: t.src };
    },

    /* 지금 모드·더킹·엔딩 페이드를 모두 반영해 트랙 볼륨을 다시 계산한다 */
    _applyBgmVolumes() {
      const base = this.bgmBase != null ? this.bgmBase : this.bgmVolume;
      const duckF = this.muted ? 1 : (this.duck == null ? 1 : this.duck);
      Object.keys(this.bgmTracks).forEach((k) => {
        const t = this.bgmTracks[k];
        if (!t || !t.a) return;
        const g = t.fade == null ? (k === this.bgmMode ? 1 : 0) : t.fade;
        let v = this.muted ? 0 : base * duckF * g;
        v = Math.max(0, Math.min(1, v));
        try { t.a.volume = v; } catch (_) {}
      });
    },

    _duckRatio() {
      return Math.max(0.05, Math.min(1, this.voiceDuck / (this.bgmVolume || 0.38)));
    },

    _setDuck(target, hold) {
      this.duckTarget = Math.max(0, Math.min(1, target));
      if (hold != null) this.duckHold = Math.max(0, hold);
    },

    /* 믹스 틱 — 게임 update 가 realDt 로 부르고, 프레임이 없을 때는 40ms 타이머가 0.04 로 부른다 */
    mixTick(dt) {
      dt = Math.max(0, Math.min(0.25, dt || 0.04));
      if (this.duckHold > 0) {
        this.duckHold -= dt;
        if (this.duckHold <= 0) { this.duckHold = 0; this.duckTarget = 1; }
      }
      if (Math.abs(this.duck - this.duckTarget) > 0.001) {
        const d = this.duckTarget - this.duck;
        const secs = d < 0 ? this.duckIn : this.duckOut;
        const step = Math.max(0.004, (1 / Math.max(0.02, secs)) * dt);
        this.duck = Math.abs(d) <= step ? this.duckTarget : this.duck + Math.sign(d) * step;
        this._applyBgmVolumes();
      }
    },

    /**
     * Step 11-4 — BGM 모드 전환
     *   'battle'    : 기존 크리스마스 전투 트랙
     *   'awakening' : 각성 전용 빠른 BPM(166.8) 캐롤 배틀 트랙
     * dur 초 동안 두 트랙을 크로스페이드한다. 광폭화에서도 유지되고,
     * 엔딩·재도전·로비 복귀에서는 resetBgm() 이 기준 트랙으로 되돌린다.
     */
    setBgmMode(mode, dur) {
      const m = mode === 'awakening' ? 'awakening' : 'battle';
      const secs = dur == null ? 1.4 : Math.max(0, dur);
      this.bgmMode = m;
      if (m === 'awakening') {
        const t = this._makeTrack('awakening', 'audio/bgm_xmas_awakening.mp3');
        if (t && t.a && t.a.paused && !t.ready) this._playTrack('awakening');
        else if (t && t.a && t.a.paused && (!t.fade || t.fade < 0.02)) {
          try { t.a.currentTime = 0; } catch (_) {}
        }
      }
      const kinds = ['battle', 'awakening'];
      kinds.forEach((k) => {
        const t = this.bgmTracks[k];
        if (!t) return;
        t.from = t.fade || 0;
        t.to = k === m ? 1 : 0;
      });
      if (this._bgmXFadeT) { clearInterval(this._bgmXFadeT); this._bgmXFadeT = null; }
      const active = this.bgmTracks[m];
      if (active) { active.want = true; this._playTrack(m); }
      const settle = () => {
        kinds.forEach((k) => {
          const t = this.bgmTracks[k];
          if (t && t.to === 0) this._pauseTrack(k);
        });
      };
      if (secs <= 0.02) {
        kinds.forEach((k) => { const t = this.bgmTracks[k]; if (t) t.fade = t.to; });
        settle();
        this._applyBgmVolumes();
        return m;
      }
      const t0 = (typeof performance !== 'undefined' ? performance.now() : Date.now());
      this._applyBgmVolumes();
      const tick = () => {
        const now = (typeof performance !== 'undefined' ? performance.now() : Date.now());
        const p = G.clamp((now - t0) / (secs * 1000), 0, 1);
        kinds.forEach((k) => {
          const t = this.bgmTracks[k];
          if (!t) return;
          const from = t.from || 0;
          t.fade = from + (t.to - from) * p;
        });
        this._applyBgmVolumes();
        if (p >= 1) {
          clearInterval(this._bgmXFadeT);
          this._bgmXFadeT = null;
          settle();
          this._applyBgmVolumes();
        }
      };
      this._bgmXFadeT = setInterval(tick, 33);
      return m;
    },

    /* 검증용 BGM 상태 */
    bgmInfo() {
      const out = {
        mode: this.bgmMode, base: +(this.bgmBase || 0).toFixed(3), hold: this.bgmHold,
        muted: this.muted, started: this.bgmStarted, bursting: false,
        duck: +this.duck.toFixed(3), duckTarget: +this.duckTarget.toFixed(3), duckHold: +this.duckHold.toFixed(2),
        ctx: this.ctx ? this.ctx.state : null,
        limiter: !!this.limiter, tracks: {},
      };
      Object.keys(this.bgmTracks).forEach((k) => {
        const t = this.bgmTracks[k];
        out.tracks[k] = {
          src: t.src, volume: +((t.a && t.a.volume) || 0).toFixed(3),
          fade: +((t.fade || 0)).toFixed(2), paused: !!(t.a && t.a.paused),
          t: +((t.a && t.a.currentTime) || 0).toFixed(2), ready: t.ready, error: !!t.failed,
        };
      });
      return out;
    },

    /* Step 16 — 전체 오디오 상태 점검 훅 */
    audioState() {
      return {
        muted: this.muted,
        ctx: this.ctx ? this.ctx.state : null,
        master: this.master ? +this.master.gain.value.toFixed(3) : null,
        sfx: this.sfxBus ? +this.sfxBus.gain.value.toFixed(3) : null,
        limiter: this.limiter ? { threshold: this.limiter.threshold.value, ratio: this.limiter.ratio.value } : null,
        bgm: this.bgmInfo(),
        voice: this.voiceInfo(),
        voiceMax: this.voiceMax,
        voiceDuck: this.voiceDuck,
        duck: +this.duck.toFixed(3),
        duckTarget: +this.duckTarget.toFixed(3),
        visible: this.visible,
        suspended: !!(this.ctx && this.ctx.state !== 'running'),
        lastUnlock: this._lastUnlock || null,
        lifeLog: this._lifeLog || null,
        pendingVoice: this._pendingVoice ? this._pendingVoice.name : null,
        counts: Object.assign({}, this.counts),
      };
    },

    _bus() { return this.sfxBus || this.master; },

    _gateOk(key, gap) {
      if (!this.ctx) return false;
      const t = this.ctx.currentTime;
      const last = this._gate[key];
      if (last !== undefined && t - last < gap) return false;
      this._gate[key] = t;
      return true;
    },

    toggleMute() {
      this.muted = !this.muted;
      if (this.master) this.master.gain.value = this.muted ? 0 : 0.9;
      this._applyBgmVolumes();
      if (!this.muted) {
        Object.keys(this.bgmTracks).forEach((k) => {
          const t = this.bgmTracks[k];
          if (t && t.want && t.a && t.a.paused) this._playTrack(k);
        });
        this._applyBgmVolumes();
      }
      return this.muted;
    },

    _env(node, t0, a, d, peak) {
      const g = node.gain;
      g.setValueAtTime(0.0001, t0);
      g.exponentialRampToValueAtTime(peak, t0 + a);
      g.exponentialRampToValueAtTime(0.0001, t0 + a + d);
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

    /* 타격 */
    hit(heavy = false) {
      if (!this.ctx || this.muted) return;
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
      this._setDuck(Math.min(this.duckTarget, 0.5));
      this.duckHold = 1.1;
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
  };

  G.Sfx = Sfx;

  /* ------------------------------------------------------------------ */
  /*  보이스 채널 (Step 11-1 · Step 16 믹스 정비)                        */
  /*  · 파일 1개당 1채널, 최대 2채널 동시 재생 — 몬스터가 여럿 겹쳐도    */
  /*    대사가 뒤엉키지 않는다. 자리가 없으면 우선순위가 낮은 쪽을 끊는다.*/
  /*  · 이름별 쿨다운(기본 900ms) + 같은 이름 연타 방지.                 */
  /*  · 재생 중에는 BGM 을 곡선으로 낮춘다(더킹).                        */
  /*  · 음소거(M)면 즉시 멈추고, 해제 전에는 새 보이스를 재생하지 않는다. */
  /* ------------------------------------------------------------------ */
  const VOICE = {
    noel_intro: { pri: 5, cool: 9000, vol: 0.86 },
    noel_skill1: { pri: 4, cool: 7000, vol: 0.82 },
    noel_skill2: { pri: 4, cool: 7000, vol: 0.82 },
    noel_skill3: { pri: 5, cool: 9000, vol: 0.84 },
    noel_hit: { pri: 3, cool: 9000, vol: 0.72 },
    // Step 11-2 — 중파·각성·광폭화 보이스
    noel_damaged: { pri: 5, cool: 8000, vol: 0.86 },
    noel_damaged2: { pri: 4, cool: 8000, vol: 0.84 },
    noel_damaged_hit: { pri: 3, cool: 8000, vol: 0.72 },
    noel_awake: { pri: 6, cool: 15000, vol: 0.92 },
    noel_berserk: { pri: 6, cool: 15000, vol: 0.92 },
    // Step 11-3 — 최종 격파 시네마틱(비명·외침·마지막 속삭임)
    noel_scream: { pri: 8, cool: 20000, vol: 0.95 },
    noel_plea1: { pri: 8, cool: 20000, vol: 0.92 },
    noel_plea2: { pri: 8, cool: 20000, vol: 0.94 },
    noel_plea3: { pri: 8, cool: 20000, vol: 0.94 },
    noel_farewell: { pri: 8, cool: 20000, vol: 0.86 },
    snowball_atk: { pri: 2, cool: 3600, vol: 0.6 },
    snowball_hit: { pri: 1, cool: 4200, vol: 0.52 },
    mimic_atk: { pri: 2, cool: 3800, vol: 0.6 },
    mimic_hit: { pri: 1, cool: 4200, vol: 0.52 },
    rudolph_atk: { pri: 2, cool: 4200, vol: 0.62 },
    rudolph_hit: { pri: 1, cool: 4600, vol: 0.52 },
    boss_roar: { pri: 3, cool: 6000, vol: 0.7 },
    kael_atk: { pri: 1, cool: 3400, vol: 0.6 },
    kael_skill: { pri: 2, cool: 2500, vol: 0.68 },
    lia_ult: { pri: 2, cool: 2500, vol: 0.7 },
    ara_support: { pri: 2, cool: 2500, vol: 0.68 },
    born_support: { pri: 2, cool: 2500, vol: 0.68 },
    sena_support: { pri: 2, cool: 2500, vol: 0.68 },
  };
  Sfx.VOICE = VOICE;
  Sfx._vAct = [];          // 재생 중인 채널 [{ name, audio, pri }]
  Sfx._vLast = {};         // 이름별 마지막 재생 시각(ms)
  Sfx._vCount = {};        // 이름별 재생 횟수(검증용)
  Sfx._vLog = [];          // 최근 재생 기록(검증용, 최대 40개)

  Sfx._voiceClean = function () {
    this._vAct = this._vAct.filter((v) => v && !v.done);
    return this._vAct.length;
  };

  Sfx._stopVoice = function (v) {
    if (!v || v.done) return;
    v.done = true;
    try { v.audio.pause(); } catch (_) {}
    try { v.audio.currentTime = 0; } catch (_) {}
  };

  Sfx._unduck = function () {
    this._voiceClean();
    if (this._vAct.length) return;
    this._setDuck(1);
  };

  /* Step 11-3 — 엔딩에서 BGM 을 서서히 잠재운다(0 이면 완전 정지) */
  Sfx.bgmHold = null;
  Sfx.fadeBgmTo = function (to, dur) {
    const secs = Math.max(0.15, dur || 1.2);
    if (this._bgmFadeT) { clearInterval(this._bgmFadeT); this._bgmFadeT = null; }
    const from = this.bgmBase != null ? this.bgmBase : this.bgmVolume;
    this.bgmHold = to;
    if (!this.bgmTracks || !Object.keys(this.bgmTracks).length) { this.bgmBase = to; return; }
    const t0 = (typeof performance !== 'undefined' ? performance.now() : Date.now());
    this._bgmFadeT = setInterval(() => {
      const now = (typeof performance !== 'undefined' ? performance.now() : Date.now());
      const p = Math.min(1, (now - t0) / (secs * 1000));
      this.bgmBase = from + (to - from) * p;
      this._applyBgmVolumes();
      if (p >= 1) {
        clearInterval(this._bgmFadeT);
        this._bgmFadeT = null;
        this.bgmBase = to;
        this._applyBgmVolumes();
        if (to <= 0.001) {
          Object.keys(this.bgmTracks).forEach((k) => this._pauseTrack(k));
          this.bgmStarted = false;
        }
      }
    }, 50);
  };

  /* Step 11-3 — 엔딩에서 잠재운 BGM 을 원래대로 되돌린다(재도전·로비 복귀) */
  Sfx.resetBgm = function () {
    if (this._bgmFadeT) { clearInterval(this._bgmFadeT); this._bgmFadeT = null; }
    if (this._bgmXFadeT) { clearInterval(this._bgmXFadeT); this._bgmXFadeT = null; }
    this.bgmHold = null;
    this.bgmBase = this.bgmVolume;
    this.duckHold = 0;
    this._setDuck(1);
    this.duck = 1;
    // 각성 트랙은 처음으로 되돌리고 멈춘다 — 다음 각성에서 머리부터 다시 시작
    const aw = this.bgmTracks && this.bgmTracks.awakening;
    if (aw) {
      try { aw.a.currentTime = 0; } catch (_) {}
      aw.fade = 0;
      this._pauseTrack('awakening');
    }
    this.bgmMode = 'battle';
    const t = this.bgmTracks && this.bgmTracks.battle;
    if (t) {
      t.fade = 1;
      t.want = true;
      if (t.a.paused) this._playTrack('battle');
    }
    this._applyBgmVolumes();
    return this.bgmInfo();
  };

  /* Step 11-3 — 바람 소리(모래가 흩날리는 구간) */
  Sfx.wind = function (power) {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const pw = Math.max(0.2, Math.min(1.6, power == null ? 1 : power));
    const n = ctx.createBufferSource();
    n.buffer = this._noiseBuf;
    n.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(380, t);
    bp.frequency.exponentialRampToValueAtTime(1350, t + 1.3);
    bp.frequency.exponentialRampToValueAtTime(620, t + 3.0);
    bp.Q.value = 0.7;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.15 * pw, t + 0.85);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 3.1);
    n.connect(bp).connect(g).connect(this._bus());
    n.start(t);
    n.stop(t + 3.2);
  };

  Sfx.stopAllVoices = function () {
    this._vAct.forEach((v) => this._stopVoice(v));
    this._vAct.length = 0;
    this._unduck();
    this._applyBgmVolumes();
  };

  Sfx.voiceInfo = function () {
    return {
      muted: this.muted, max: this.voiceMax, active: this._voiceClean(),
      activeNames: this._vAct.map((v) => v.name),
      count: Object.assign({}, this._vCount),
      last: Object.assign({}, this._vLast),
      log: this._vLog.slice(-16),
    };
  };

  /* 끝난 대사를 붙잡지 않도록 — 재생 중에만 채널 목록을 정리한다 */
  Sfx._vCleanupTimer = setInterval(() => {
    if (!Sfx._vAct) return;
    const before = Sfx._vAct.length;
    Sfx._vAct = Sfx._vAct.filter((v) => {
      if (!v || v.done) return false;
      const a = v.audio;
      if (a && a.ended) return false;
      return true;
    });
    if (Sfx._vAct.length !== before) Sfx._unduck();
  }, 250);

  /* 음소거 토글 — 켜는 순간 재생 중인 보이스도 함께 멈춘다 */
  const _toggleMute = Sfx.toggleMute.bind(Sfx);
  Sfx.toggleMute = function () {
    const m = _toggleMute();
    if (m) this.stopAllVoices();
    return m;
  };

  /* 이름별 오디오 1개를 재사용한다 — 매 재생마다 새 Audio 를 만들면 해제가 늦어져 무거워진다 */
  Sfx._voiceAudio = function (name) {
    if (!this._pool) this._pool = {};
    let a = this._pool[name];
    if (!a) {
      try { a = new Audio('audio/' + name + '.mp3'); } catch (_) { return null; }
      a.preload = 'auto';
      this._pool[name] = a;
    }
    return a;
  };

  /* 보이스 파일 길이(초) — 자막이 음성보다 먼저 사라지지 않게 맞춘다.
   * 메타데이터가 아직 안 읽힌 첫 재생에서도 같은 값을 쓰도록 실측 표를 함께 둔다. */
  const VOICE_LEN = {
    noel_scream: 2.64, noel_plea1: 3.84, noel_plea2: 2.74, noel_plea3: 4.18, noel_farewell: 4.73,
    noel_awake: 3.84, noel_berserk: 4.52, noel_intro: 2.56, noel_damaged: 4.10, noel_damaged2: 3.00,
    noel_damaged_hit: 3.40, noel_skill1: 1.25, noel_skill2: 1.62, noel_skill3: 1.80,
  };
  Sfx.VOICE_LEN = VOICE_LEN;
  Sfx.voiceDuration = function (name) {
    const a = this._voiceAudio(name);
    if (a) {
      const d = a.duration;
      if (isFinite(d) && d > 0) return d;
    }
    return VOICE_LEN[name] || 0;
  };

  /* 잠금 때문에 재생하지 못한 보이스를 첫 제스처에서 한 번만 다시 시도한다 */
  Sfx._retryPendingVoice = function () {
    const p = this._pendingVoice;
    if (!p) return false;
    if ((typeof performance !== 'undefined' ? performance.now() : Date.now()) - p.at > 2500) {
      this._pendingVoice = null;
      return false;
    }
    this._pendingVoice = null;
    this.counts.voiceRetry++;
    return this.playVoice(p.name, Object.assign({}, p.opts, { min: 0 }));
  };

  /* 보이스 재생 — 파일이 없거나 재생에 실패해도 게임은 멈추지 않는다 */
  Sfx.playVoice = function (name, opts) {
    if (!name || !/^[a-z0-9_]+$/i.test(name)) return false;
    if (this.muted) return false;
    const o = opts || {};
    const spec = VOICE[name] || {};
    const now = (typeof performance !== 'undefined' ? performance.now() : Date.now());
    const last = this._vLast[name] || -1e9;
    if (now - last < (o.min != null ? o.min : (spec.cool || 900))) return false;
    if (o.chance !== undefined && Math.random() > o.chance) return false;
    const pri = o.pri != null ? o.pri : (spec.pri || 1);

    this._voiceClean();
    const max = o.maxCh || this.voiceMax;
    if (this._vAct.length >= max) {
      let low = null;
      this._vAct.forEach((v) => { if (!low || v.pri < low.pri) low = v; });
      if (!low || low.pri >= pri) { this._vLog.push({ name, skip: 'full' }); return false; }
      this._stopVoice(low);
      this._voiceClean();
    }

    const audio = this._voiceAudio(name);
    if (!audio) return false;
    try { audio.currentTime = 0; } catch (_) {}
    audio.volume = o.vol != null ? o.vol : (spec.vol || 0.72);
    if (o.rate) audio.playbackRate = o.rate;
    const ch = { name, audio, pri, done: false };
    audio._ch = ch;
    this._vAct.push(ch);
    this._vLast[name] = now;
    this._vCount[name] = (this._vCount[name] || 0) + 1;
    if (this._vLog.length > 60) this._vLog.shift();
    this._vLog.push({ name, pri, t: +(now / 1000).toFixed(2) });
    const p = audio.play();
    if (p && p.catch) {
      p.catch(() => {
        ch.done = true;
        this._pendingVoice = { name, opts: o, at: now };
        this._unduck();
      });
    }
    // 캐시된 오디오는 ended/error 리스너를 한 번만 단다
    if (!audio._bound) {
      audio._bound = true;
      audio.addEventListener('ended', () => {
        if (audio._ch) audio._ch.done = true;
        if (audio._ch === ch) audio._ch = null;
        Sfx._unduck();
      });
      audio.addEventListener('error', () => {
        if (audio._ch) audio._ch.done = true;
        Sfx._unduck();
      });
    }
    this._setDuck(this._duckRatio(), 1.0);
    this._applyBgmVolumes();
    return true;
  };
})();
