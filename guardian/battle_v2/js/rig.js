/* rig.js : 2D 본(뼈대) + 가중치 메쉬 스킨 (Step 8, v5.8.0)
 *
 * Step 7 까지의 "한 장 그림을 보로노이로 잘라 파츠 컨테이너를 각자 돌리는" 방식은 폐기했다.
 * 파츠가 따로 놀고(무기가 손에서 떨어짐) 어깨·허리 이음새가 벌어지는 한계가 있었다.
 *
 * 지금 방식
 *  · body.webp — 잘라 붙이지 않은 **한 장 그대로의 몸 이미지**를 PixiJS v8 Mesh 로 그린다.
 *    이음새가 생길 수 있는 절단선 자체가 없다.
 *  · mesh.json — 뼈대(18본) 계층 + 격자 정점 + 정점별 가중치(최대 3본).
 *    정점은 인접 본에 가중치로 묶여 있어 관절에서 부드럽게 휘어진다(가중치 메쉬 변형).
 *  · 무기 — 손 본(hand bone) 소켓에 붙는 별도 스프라이트(weapon.webp). 손목과 1:1로 움직인다.
 *  · 2본 IK — 발이 땅을 파고들지 않도록 다리 체인을 목표 지점으로 푼다.
 *  · 2차 물리 — 머리(머리카락)·허리 천이 스프링으로 살짝 뒤처진다.
 *  · 방향 전환 — scaleX 즉시 반전 + 0.11초 발 디딤(stepTurn) 자세 (Step 8 2.5D 지시).
 */
(function () {
  const R = { meta: null, cache: {}, texCache: {}, ready: {} };

  const lerp = (a, b, t) => a + (b - a) * t;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const easeOut = (t) => 1 - Math.pow(1 - t, 3);
  const easeIn = (t) => t * t * t;

  function texFor(path) {
    if (R.texCache[path]) return R.texCache[path];
    const p = new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        const t = PIXI.Texture.from(img);
        t.source.scaleMode = 'linear';
        t.source.autoGarbageCollect = false;
        resolve(t);
      };
      img.onerror = () => resolve(null);
      img.src = path + (path.indexOf('?') >= 0 ? '&' : '?') + 'v=' + encodeURIComponent((G && (G.ASSET_V || G.VERSION)) || 'v0');
    });
    R.texCache[path] = p;
    return p;
  }

  R.loadMeta = async function (url) {
    const res = await fetch(url + '?v=' + encodeURIComponent((G && (G.ASSET_V || G.VERSION)) || 'v0'), { cache: 'no-cache' });
    R.meta = await res.json();
    return R.meta;
  };

  /* 메쉬 정의 + 텍스처 한 벌 */
  R.load = function (key) {
    if (R.ready[key]) return R.ready[key];
    R.ready[key] = (async () => {
      const info = R.meta && R.meta.rigs && R.meta.rigs[key];
      if (!info) return null;
      const meshPath = info.mesh || info.json.replace(/rig\.json$/, 'mesh.json');
      const res = await fetch(meshPath + '?v=' + encodeURIComponent((G && (G.ASSET_V || G.VERSION)) || 'v0'));
      const def = await res.json();
      def.meta = info;
      def.name = def.name || key;
      def.bodyH = def.h;
      def.cx = def.cx;
      def.bodyTex = await texFor(def.body || info.body);
      def.weaponTex = def.weapon ? await texFor(def.weapon.file) : null;
      R.cache[key] = def;
      return def;
    })();
    return R.ready[key];
  };

  R.get = function (key) { return R.cache[key] || null; };
  R.has = function (key) { return !!(R.meta && R.meta.rigs && R.meta.rigs[key]); };

  /* ------------------------------------------------------------------ */
  /*  포즈 라이브러리 (Step 6/7 그대로 — 뼈 회전으로 옮겨 쓴다)          */
  /* ------------------------------------------------------------------ */
  const P0 = () => ({
    rootY: 0, rootRot: 0, rootSX: 1, rootSY: 1, rootX: 0,
    torso: { rot: 0, x: 0, y: 0, sx: 1, sy: 1 },
    head: { rot: 0, x: 0, y: 0 },
    shNear: 0, elNear: 0, shFar: 0, elFar: 0, wrNear: 0, wrFar: 0,
    hipNear: 0, kneeNear: 0, hipFar: 0, kneeFar: 0,
    armSwing: 0,
  });

  /* Step 14: 늘어남 상한 — 실제로 그려지는 변이 휴지 길이의 1.30배를 넘지 않게 PBD 로 당긴다.
   * Step 12 는 1.55배/2회였고, 그때 p99 가 1.5배대에 머물렀다. 관절 가중치를 평활해
   * 원래 늘어남 자체를 줄인 뒤 상한을 1.30 으로 조이고 반복을 4회로 늘려 고르게 편다. */
  const STRETCH_MAX = 1.27;
  const LIMIT_PASS = 8;

  /* 사람 관절의 실제 가동 범위(rad) — 12프레임/초 SD 리그에서 넘으면 살이 늘어난다 */
  const LIMIT = {
    sh: [-1.45, 1.35], el: [0, 1.70], wr: [-0.55, 0.55],
    hip: [-0.85, 0.85], knee: [0, 1.75], neck: [-0.55, 0.55], torso: [-0.40, 0.40],
  };
  const lim = (v, k) => (v < LIMIT[k][0] ? LIMIT[k][0] : v > LIMIT[k][1] ? LIMIT[k][1] : v);

  /* Step 31 — 키프레임 트랙.
     콤보는 "몇 px 움직였나"보다 "언제 빨라지고 언제 멈추나"가 손맛을 만든다.
     [진행도, 값] 목록을 잇고, 구간마다 가속(ACC)·감속(DEC)·완만(SM)을 고른다.
     첫 키 앞과 마지막 키 뒤는 그 값으로 고정한다(포즈가 끝에서 튀지 않게). */
  function track(q, keys, ease) {
    if (q <= keys[0][0]) return keys[0][1];
    for (let i = 1; i < keys.length; i++) {
      if (q <= keys[i][0]) {
        const a = keys[i - 1][0], b = keys[i][0];
        const t = b > a ? (q - a) / (b - a) : 1;
        return lerp(keys[i - 1][1], keys[i][1], ease ? ease(t, i) : t);
      }
    }
    return keys[keys.length - 1][1];
  }
  /* ------------------------------------------------------------------ */
  /*  모캡 트랙 (Step 32) — CMU Graphics Lab 검술 리타깃                    */
  /* ------------------------------------------------------------------ */
  /*  js/mocap.js 가 G.MOCAP 을 채운다(카엘 18본, 60fps 정수 프레임).        */
  /*  pose() 가 만든 절차 각도를 **본 회전 단위에서 통째로 덮어쓴다** —        */
  /*  팔·몸통 각도를 손으로 짜지 않고 사람 동작을 그대로 쓴다.                 */
  /*  몸통 스쿼시(pd.torso.sx/sy)와 컨테이너 변환만 pose() 것을 얹는다.        */
  const KAEL_FRONT_TRACKS = {"streak":[[0,0.18,0.26,0,-0.17,0.17,0,-0.1,0.15,0.08,0.13,0],[0.26,0.48,1.27,0.1,-0.39,0.49,-0.08,-0.22,0.39,0.27,0.33,8],[0.47,-0.27,0.7,-0.15,-0.68,0.45,0.12,-0.43,0.41,0.37,0.28,6],[0.63,-1.49,0.13,-0.19,-0.57,0.25,0.38,-0.77,0.19,0.39,0.22,-5],[0.81,-1.25,0.24,-0.11,-0.4,0.21,0.25,-0.51,0.24,0.25,0.27,-1],[1,0.04,0.16,0,0,0.16,0,0,0.12,0,0.12,0]],"wedge":[[0,0.24,0.54,0.07,-0.35,0.52,-0.03,-0.12,0.25,0.12,0.3,2],[0.35,1.18,1.42,-0.08,-0.68,1.05,-0.2,-0.39,0.81,0.13,0.62,22],[0.5,1.04,1.13,-0.27,-0.73,1.1,-0.1,-0.44,0.73,0.18,0.59,15],[0.63,-1.2,0.55,-0.58,-0.53,0.86,0.26,-0.3,0.76,0.2,0.43,18],[0.82,-0.67,0.79,-0.39,-0.36,0.58,0.26,-0.21,0.62,0.15,0.39,13],[1,0,0.18,0,0,0.17,0,0,0.12,0,0.12,0]],"diagonal":[[0,0.03,0.29,0,0.39,0.27,-0.12,-0.08,0.22,0.07,0.21,1],[0.21,-0.47,0.96,0.34,0.65,0.55,-0.31,-0.56,0.75,-0.3,0.54,10],[0.44,-0.72,1.23,0.49,0.6,0.64,-0.19,-0.7,0.62,-0.28,0.43,7],[0.63,-1.3,0.6,-0.44,-0.52,0.49,0.44,-0.24,0.41,-0.57,0.9,4],[0.86,0.39,0.93,-0.32,-0.64,0.66,0.31,-0.1,0.39,-0.25,0.63,6],[1,0,0.18,0,0,0.17,0,0,0.12,0,0.12,0]],"fountain":[[0,-0.59,0.91,0.17,-0.45,0.72,0.07,-0.3,0.45,0.22,0.31,8],[0.22,-0.56,1.36,0.23,-0.59,1.06,-0.18,-0.37,0.57,0.19,0.42,15],[0.48,-0.07,1.41,0.35,-0.34,0.66,-0.23,-0.3,0.47,0.26,0.4,10],[0.63,-1.29,0.26,0.26,0.29,0.24,0.17,-0.42,0.25,0.44,0.39,-4],[0.79,-1.49,0.46,0.51,0.51,0.41,0.14,-0.33,0.35,0.34,0.34,-1],[1,0,0.18,0,0,0.17,0,0,0.12,0,0.12,0]],"afterimage":[[0,0.05,0.25,0,-0.1,0.21,-0.03,-0.11,0.42,0.17,0.34,7],[0.23,0.32,0.58,0.12,-0.58,0.62,-0.29,-0.6,1.02,-0.15,0.76,29],[0.46,0.63,0.8,0.29,-0.8,0.8,-0.36,-0.77,1.18,-0.17,0.86,31],[0.63,-1.45,0.24,-0.28,-0.79,0.41,0.35,-0.83,0.94,-0.43,0.63,25],[0.86,-0.72,0.32,-0.31,-0.56,0.41,0.21,-0.3,0.58,-0.15,0.49,16],[1,0,0.18,0,0,0.17,0,0,0.12,0,0.12,0]]};
  const KAEL_FRONT_CHANNELS=Object.fromEntries(Object.entries(KAEL_FRONT_TRACKS).map(([key,rows]) => [key,Array.from({length:12},(_,col)=>rows.map(row=>[row[0],row[col]]))]));
  const MOCAP_STATES = { atk1: 1, atk2: 1, atk3: 1 };

  function mocapMove(key, state) {
    if (!MOCAP_STATES[state]) return null;
    const M = (typeof G !== 'undefined' && G.MOCAP) ? G.MOCAP.moves : null;
    if (!M || !M[state]) return null;
    // 리그 구조가 같은 카엘 계열 스킨에만 적용한다(다른 캐릭터는 절차 포즈 유지)
    if (!key || key.indexOf('kael') !== 0) return null;
    return M[state];
  }

  /*  진행도 p(0~1) → 두 프레임 사이 보간. 각도는 ±π 를 넘나들 수 있어 wrap 보간. */
  function mocapAt(M, p) {
    const n = M.total;
    /* 게임은 frame = floor(p * total) 로 진행한다. 같은 눈금을 써야 타격 프레임의 자세가 맞는다 */
    const f = clamp(p, 0, 1) * n;
    let i = Math.floor(f);
    if (i >= n - 1) return { a: M.frames[n - 1], bb: M.frames[n - 1], t: 0, M: M };
    const t = f - i;
    if (i >= n - 1) return { a: M.frames[n - 1], bb: M.frames[n - 1], t: 0, M: M };
    return { a: M.frames[i], bb: M.frames[i + 1], t: t, M: M };
  }

  function angLerp(a, b, t) {
    let d = b - a;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    return a + d * t;
  }

  const ACC = (t) => t * t;                              // 가속 — 타격 직전이 가장 빠르다
  const DEC = (t) => 1 - (1 - t) * (1 - t);              // 감속 — 팔로우 스루가 잦아든다
  const SM = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

  function pose(state, t, p, cfg) {
    const o = P0();
    const K = cfg || {};
    const br = Math.sin(t * 2.1);
    const step = K.stepPhase || 0;

    switch (state) {
      case 'idle': {
        o.torso.sy = 1 + br * 0.012;
        o.torso.rot = br * 0.012;
        o.head.rot = -br * 0.02 + Math.sin(t * 0.7) * 0.02;
        o.head.y = br * 0.8;
        o.shNear = 0.05 + br * 0.03;
        o.shFar = -0.03 - br * 0.02;
        o.elNear = 0.10;
        o.elFar = 0.08;
        o.rootY = br * 1.2;
        break;
      }
      case 'move': {
        const s = Math.sin(step), c = Math.cos(step);
        const sp = clamp((K.speed || 200) / 240, 0.55, 1.35);
        o.hipNear = s * 0.62 * sp;
        o.hipFar = -s * 0.62 * sp;
        o.kneeNear = Math.max(0, -s) * 0.95 * sp + 0.08;
        o.kneeFar = Math.max(0, s) * 0.95 * sp + 0.08;
        o.shNear = -s * 0.5 * sp;
        o.shFar = s * 0.5 * sp;
        o.elNear = 0.22 + Math.max(0, s) * 0.35;
        o.elFar = 0.22 + Math.max(0, -s) * 0.35;
        o.torso.rot = 0.05 + c * 0.02;
        o.torso.y = -Math.abs(s) * 2.4 * sp;
        o.head.rot = -0.03 - c * 0.02;
        o.rootY = -Math.abs(s) * 3.0 * sp;
        if (K.kaelStride) {
          const drive = clamp(((K.speed||0)-100)/160,0,1);
          o.rootRot=.15*drive;
          o.torso.rot=.27*drive + .04*c;
          o.head.rot=-.18*drive;
          o.shNear-=.29*drive; o.shFar-=.34*drive;
          o.hipNear=lim(o.hipNear*1.18,'hip');o.hipFar=lim(o.hipFar*1.18,'hip');
          o.rootY+=3.2*drive+2.6*c*c*drive;
        }
        break;
      }
      case 'jump': {
        const up = clamp(K.jumpP != null ? K.jumpP : 0.5, 0, 1);
        o.hipNear = -0.55; o.kneeNear = 1.05;
        o.hipFar = -0.25; o.kneeFar = 0.75;
        o.shNear = -0.9; o.shFar = -0.4;
        o.elNear = 0.5;
        o.torso.rot = -0.06;
        o.rootRot = -0.05 * up;
        o.torso.sy = 1 + 0.05 * up;
        break;
      }
      case 'land': {
        const q = clamp(p, 0, 1);
        o.torso.sy = 1 - 0.14 * (1 - q);
        o.torso.sx = 1 + 0.08 * (1 - q);
        o.hipNear = -0.35 * (1 - q); o.kneeNear = 0.7 * (1 - q);
        o.hipFar = -0.3 * (1 - q); o.kneeFar = 0.6 * (1 - q);
        o.rootY = 6 * (1 - q);
        break;
      }
      /* ---------------- Step 31 · 3연타는 서로 다른 동작이다 ----------------
         Step 32 — 화면은 이 절차 포즈가 아니라 G.MOCAP 트랙(모캡)이 만든다(MOCAP_STATES).
                   아래 atk1~3 은 카엘 계열이 아닌 캐릭터의 포즈로 남아 있다.
         1타 찌르기   : (Step 32 에서 횡베기를 대신했다) 앞발을 딛고 검을 앞으로 세워 뻗는다.
                         임팩트는 hit 8/16 = 0.5프레임 지점 — 검끝이 가장 앞에 있을 때.
         2타 올려베기 : 1타가 끝난 자리(검은 몸 앞 아래)에서 그대로 이어, 무게중심을
                         낮추며(스쿼시) 아래에서 위로 퍼올리는 역수. 임팩트 ≈ 0.38.
         3타 내려찍기 : 힘을 모아 웅크린 뒤(0.26) 몸이 떠오르고(0.42 정점) 전신을 실어
                         내려찍는다. 임팩트 ≈ 0.53, 뒤이어 착지 스쿼시(0.66).
         주무기(mainArm) 팔이 검을 들고, 반대팔은 무게중심을 잡는 쪽으로 따라간다. */
      case 'atk1': {
        const q = clamp(p, 0, 1);
        const main = K.mainArm === 'near' ? 'Near' : 'Far';
        const off = main === 'Near' ? 'Far' : 'Near';
        const E = (t, i) => (i === 3 ? ACC(t) : i === 4 ? DEC(t) : SM(t));
        // 어깨(검을 든 팔): 준비는 뒤(+), 타격은 앞(-). 앞(+)은 등 뒤·위, 뒤(-)는 몸 앞·아래.
        o['sh' + main] = lim(track(q, [[0, 0], [0.20, 0.98], [0.30, -0.30], [0.38, -1.32],
          [0.58, -0.60], [0.88, 0], [1, 0]], E), 'sh');
        o['el' + main] = lim(track(q, [[0, 0.16], [0.20, 0.66], [0.30, 0.30], [0.38, 0.10],
          [0.58, 0.26], [0.88, 0.10], [1, 0.10]], E), 'el');
        o['wr' + main] = lim(track(q, [[0, 0], [0.20, 0.34], [0.30, 0.10], [0.38, -0.34],
          [0.58, -0.12], [0.88, 0], [1, 0]], E), 'wr');
        o['sh' + off] = lim(track(q, [[0, 0], [0.20, -0.32], [0.38, 0.36], [0.58, 0.16],
          [0.88, 0], [1, 0]], E), 'sh');
        o['el' + off] = lim(track(q, [[0, 0.12], [0.20, 0.26], [0.38, 0.34], [0.58, 0.24], [1, 0.12]], E), 'el');
        o['wr' + off] = -track(q, [[0, 0], [0.38, 0.12], [0.88, 0], [1, 0]], E);
        o.torso.rot = lim(track(q, [[0, 0], [0.20, -0.16], [0.30, -0.02], [0.38, 0.26],
          [0.58, 0.14], [0.88, 0], [1, 0]], E), 'torso');
        o.head.rot = lim(track(q, [[0, 0], [0.20, 0.07], [0.38, -0.10], [0.58, -0.05],
          [0.88, 0], [1, 0]], E), 'neck');
        // 전진 스텝 — 준비에서 뒤로 실었다가 발을 딛고 앞으로 가속한다
        o.rootX = track(q, [[0, 0], [0.20, -5], [0.30, 2], [0.38, 11], [0.58, 13], [0.88, 0], [1, 0]], E);
        o.rootY = track(q, [[0, 0], [0.20, 2.5], [0.30, 1.5], [0.38, -1], [0.58, 0], [1, 0]], E);
        o.rootRot = track(q, [[0, 0], [0.20, -0.03], [0.38, 0.05], [0.58, 0.02], [0.88, 0], [1, 0]], E);
        o.torso.sy = track(q, [[0, 1], [0.20, 1.02], [0.38, 0.97], [0.58, 1.0], [1, 1]], E);
        o.torso.sx = track(q, [[0, 1], [0.20, 0.99], [0.38, 1.03], [0.58, 1.0], [1, 1]], E);
        o.hipNear = lim(track(q, [[0, 0], [0.20, -0.14], [0.38, -0.42], [0.58, -0.32],
          [0.88, -0.06], [1, 0]], E), 'hip');
        o.kneeNear = lim(track(q, [[0, 0.06], [0.20, 0.36], [0.38, 0.26], [0.58, 0.32],
          [0.88, 0.10], [1, 0.06]], E), 'knee');
        o.hipFar = lim(track(q, [[0, 0], [0.20, 0.18], [0.38, 0.30], [0.58, 0.18],
          [0.88, 0], [1, 0]], E), 'hip');
        o.kneeFar = lim(track(q, [[0, 0.06], [0.20, 0.14], [0.38, 0.10], [0.58, 0.20],
          [0.88, 0.08], [1, 0.06]], E), 'knee');
        break;
      }
      case 'atk2': {
        const q = clamp(p, 0, 1);
        const main = K.mainArm === 'near' ? 'Near' : 'Far';
        const off = main === 'Near' ? 'Far' : 'Near';
        const E = (t, i) => (i === 4 ? ACC(t) : i === 5 ? DEC(t) : SM(t));
        // 앞 아래(1타 끝자리)에서 시작 → 더 깊이 앉으며 검을 뒤로 감았다가 위로 퍼올린다
        //  팔꿈치를 같이 접어야 검이 몸 앞에서 위로 선다(폄은 아래로 늘어뜨린다).
        o['sh' + main] = lim(track(q, [[0, -0.55], [0.22, -0.95], [0.30, -0.30], [0.38, 0.25],
          [0.56, 1.05], [0.78, 0.55], [1, 0]], E), 'sh');
        o['el' + main] = lim(track(q, [[0, 0.30], [0.22, 0.55], [0.30, 0.55], [0.38, 0.75],
          [0.56, 1.20], [0.78, 0.55], [1, 0.10]], E), 'el');
        o['wr' + main] = lim(track(q, [[0, -0.12], [0.22, -0.38], [0.38, 0.10], [0.56, 0.30],
          [0.78, 0.10], [1, 0]], E), 'wr');
        o['sh' + off] = lim(track(q, [[0, 0.12], [0.22, 0.40], [0.42, -0.46], [0.56, -0.22],
          [0.78, 0], [1, 0]], E), 'sh');
        o['el' + off] = lim(track(q, [[0, 0.14], [0.22, 0.30], [0.42, 0.40], [0.56, 0.26], [1, 0.12]], E), 'el');
        o['wr' + off] = track(q, [[0, 0], [0.42, -0.10], [1, 0]], E);
        o.torso.rot = lim(track(q, [[0, -0.05], [0.22, 0.20], [0.32, 0.06], [0.42, -0.20],
          [0.56, -0.12], [0.78, 0], [1, 0]], E), 'torso');
        o.head.rot = lim(track(q, [[0, 0], [0.22, 0.10], [0.42, -0.15], [0.56, -0.08], [1, 0]], E), 'neck');
        o.rootX = track(q, [[0, 0], [0.22, -3], [0.34, 3], [0.42, 9], [0.58, 11], [0.86, 0], [1, 0]], E);
        o.rootY = track(q, [[0, 0], [0.22, 7], [0.32, 5], [0.42, -3], [0.56, -5], [0.78, 0], [1, 0]], E);
        o.rootRot = track(q, [[0, 0], [0.22, 0.02], [0.42, -0.04], [0.58, -0.02], [1, 0]], E);
        // 스쿼시(앉았다가) → 스트레치(퍼올리며 일어선다)
        o.torso.sy = track(q, [[0, 1], [0.22, 0.92], [0.42, 1.03], [0.56, 1.05], [0.78, 0.99], [1, 1]], E);
        o.torso.sx = track(q, [[0, 1], [0.22, 1.05], [0.42, 0.98], [0.56, 0.97], [0.78, 1.0], [1, 1]], E);
        o.hipNear = lim(track(q, [[0, -0.05], [0.22, -0.34], [0.42, 0.02], [0.58, 0.08],
          [0.86, 0], [1, 0]], E), 'hip');
        o.kneeNear = lim(track(q, [[0, 0.10], [0.22, 0.88], [0.42, 0.16], [0.58, 0.08],
          [0.86, 0.10], [1, 0.06]], E), 'knee');
        o.hipFar = lim(track(q, [[0, 0.02], [0.22, -0.18], [0.42, 0.12], [0.58, 0.18],
          [0.86, 0], [1, 0]], E), 'hip');
        o.kneeFar = lim(track(q, [[0, 0.08], [0.22, 0.76], [0.42, 0.14], [0.58, 0.10],
          [0.86, 0.08], [1, 0.06]], E), 'knee');
        break;
      }
      case 'atk3': {
        const q = clamp(p, 0, 1);
        const main = K.mainArm === 'near' ? 'Near' : 'Far';
        const off = main === 'Near' ? 'Far' : 'Near';
        const E = (t, i) => (i === 5 ? ACC(t) : i === 6 ? DEC(t) : SM(t));
        // (0.26) 힘 모으기 → (0.42) 도약 정점 → (0.56) 내려찍기 → (0.66) 착지 스쿼시
        //  머리 위로 검을 세우려면 어깨뿐 아니라 팔꿈치도 접어야 한다(검끝이 위로 선다).
        o['sh' + main] = lim(track(q, [[0, 0.20], [0.26, 1.10], [0.42, 1.30], [0.50, -0.30],
          [0.56, -1.10], [0.72, -0.72], [1, 0]], E), 'sh');
        o['el' + main] = lim(track(q, [[0, 0.45], [0.26, 1.15], [0.42, 1.30], [0.50, 0.30],
          [0.56, 0.08], [0.66, 0.55], [0.72, 0.35], [1, 0.10]], E), 'el');
        o['wr' + main] = lim(track(q, [[0, 0.10], [0.26, 0.30], [0.42, 0.34], [0.56, -0.30],
          [0.72, -0.10], [1, 0]], E), 'wr');
        o['sh' + off] = lim(track(q, [[0, 0.10], [0.26, 0.55], [0.42, 0.62], [0.56, -0.15],
          [0.72, 0.10], [1, 0]], E), 'sh');
        o['el' + off] = lim(track(q, [[0, 0.16], [0.26, 0.40], [0.42, 0.44], [0.56, 0.20], [1, 0.12]], E), 'el');
        o.torso.rot = lim(track(q, [[0, -0.05], [0.26, -0.20], [0.42, -0.16], [0.50, 0.20],
          [0.56, 0.36], [0.72, 0.24], [1, 0]], E), 'torso');
        o.head.rot = lim(track(q, [[0, 0], [0.26, 0.10], [0.42, 0.12], [0.56, -0.12],
          [0.72, -0.05], [1, 0]], E), 'neck');
        o.rootX = track(q, [[0, 0], [0.26, -4], [0.42, 6], [0.50, 14], [0.56, 18], [0.72, 16],
          [0.90, 0], [1, 0]], E);
        o.rootY = track(q, [[0, 0], [0.26, 10], [0.36, -16], [0.42, -30], [0.50, -12], [0.56, 6],
          [0.72, 8], [0.90, 0], [1, 0]], E);
        o.rootRot = track(q, [[0, 0], [0.26, 0.02], [0.42, -0.04], [0.56, 0.06], [0.72, 0.03], [1, 0]], E);
        o.torso.sy = track(q, [[0, 1], [0.26, 0.90], [0.42, 1.07], [0.50, 1.03], [0.56, 0.98],
          [0.66, 0.86], [0.72, 0.89], [0.90, 1], [1, 1]], E);
        o.torso.sx = track(q, [[0, 1], [0.26, 1.04], [0.42, 0.97], [0.56, 1.01], [0.66, 1.12],
          [0.72, 1.10], [0.90, 1], [1, 1]], E);
        o.hipNear = lim(track(q, [[0, -0.06], [0.26, -0.30], [0.40, -0.62], [0.50, -0.30],
          [0.56, 0.04], [0.66, -0.34], [0.80, -0.20], [1, 0]], E), 'hip');
        o.kneeNear = lim(track(q, [[0, 0.10], [0.26, 0.85], [0.40, 1.25], [0.50, 0.60],
          [0.56, 0.10], [0.66, 0.80], [0.80, 0.24], [1, 0.06]], E), 'knee');
        o.hipFar = lim(track(q, [[0, 0], [0.26, -0.14], [0.40, -0.40], [0.50, -0.16],
          [0.56, 0.10], [0.66, -0.26], [0.80, -0.12], [1, 0]], E), 'hip');
        o.kneeFar = lim(track(q, [[0, 0.06], [0.26, 0.62], [0.40, 1.00], [0.50, 0.42],
          [0.56, 0.14], [0.66, 0.66], [0.80, 0.20], [1, 0.06]], E), 'knee');
        break;
      }
      /* 공중 공격 — 지상 1타를 그대로 쓰지 않는다.
         몸을 말아 검을 위로 감고(0.20) → 내리치며 다리를 뻗는다(0.36 임팩트) →
         착지 전 자세로 풀린다. 체공 중이라 다리는 접힌 채 시작한다. */
      case 'airAtk': {
        const q = clamp(p, 0, 1);
        const main = K.mainArm === 'near' ? 'Near' : 'Far';
        const off = main === 'Near' ? 'Far' : 'Near';
        const E = (t, i) => (i === 4 ? ACC(t) : i === 5 ? DEC(t) : SM(t));
        o['sh' + main] = lim(track(q, [[0, 0.85], [0.20, 1.15], [0.30, 0.20], [0.36, -1.10],
          [0.52, -0.85], [0.75, -0.45], [1, -0.25]], E), 'sh');
        o['el' + main] = lim(track(q, [[0, 0.55], [0.20, 0.40], [0.30, 0.14], [0.36, 0.06],
          [0.52, 0.16], [1, 0.30]], E), 'el');
        o['wr' + main] = lim(track(q, [[0, 0.12], [0.20, 0.20], [0.36, -0.30], [0.52, -0.15], [1, 0]], E), 'wr');
        o['sh' + off] = lim(track(q, [[0, 0.35], [0.20, 0.45], [0.36, -0.20], [0.52, 0.05], [1, 0.10]], E), 'sh');
        o['el' + off] = lim(track(q, [[0, 0.30], [0.20, 0.36], [0.36, 0.22], [1, 0.20]], E), 'el');
        o.torso.rot = lim(track(q, [[0, 0.10], [0.20, 0.28], [0.30, 0.34], [0.36, 0.42],
          [0.52, 0.30], [0.75, 0.16], [1, 0.10]], E), 'torso');
        o.head.rot = lim(track(q, [[0, 0.06], [0.20, 0.12], [0.36, -0.10], [1, 0]], E), 'neck');
        o.rootY = track(q, [[0, -2], [0.20, -4], [0.36, 5], [0.52, 3], [1, 1]], E);
        o.rootX = track(q, [[0, 0], [0.20, -2], [0.36, 6], [0.52, 7], [1, 0]], E);
        o.rootRot = track(q, [[0, -0.05], [0.20, -0.02], [0.36, 0.12], [0.52, 0.08], [1, 0.02]], E);
        o.torso.sy = track(q, [[0, 0.95], [0.20, 0.93], [0.30, 1.02], [0.36, 1.06],
          [0.52, 1.00], [1, 0.98]], E);
        o.torso.sx = track(q, [[0, 1.03], [0.20, 1.04], [0.36, 0.97], [1, 1]], E);
        o.hipNear = lim(track(q, [[0, -0.50], [0.20, -0.70], [0.36, -0.10], [0.52, -0.20], [1, -0.35]], E), 'hip');
        o.kneeNear = lim(track(q, [[0, 1.05], [0.20, 1.30], [0.36, 0.20], [0.52, 0.45], [1, 0.75]], E), 'knee');
        o.hipFar = lim(track(q, [[0, -0.30], [0.20, -0.45], [0.36, 0.02], [0.52, -0.08], [1, -0.20]], E), 'hip');
        o.kneeFar = lim(track(q, [[0, 0.85], [0.20, 1.05], [0.36, 0.16], [0.52, 0.35], [1, 0.60]], E), 'knee');
        break;
      }
      /* 스킬 — 힘을 모아(0.35) 뒤로 실었다가 시전 순간(0.58) 양팔을 내지르고 반동한다 */
      case 'cast': {
        const q = clamp(p, 0, 1);
        const E = (t, i) => (i === 4 ? ACC(t) : i === 5 ? DEC(t) : SM(t));
        o.shNear = lim(track(q, [[0, 0.05], [0.35, 0.45], [0.50, 0.35], [0.58, -1.20],
          [0.72, -0.60], [1, 0]], E), 'sh');
        o.shFar = lim(track(q, [[0, -0.05], [0.35, 0.25], [0.50, 0.20], [0.58, -1.05],
          [0.72, -0.50], [1, 0]], E), 'sh');
        o.elNear = lim(track(q, [[0, 0.15], [0.35, 0.55], [0.50, 0.60], [0.58, 0.12],
          [0.72, 0.30], [1, 0.10]], E), 'el');
        o.elFar = lim(track(q, [[0, 0.12], [0.35, 0.45], [0.58, 0.10], [0.72, 0.26], [1, 0.08]], E), 'el');
        o.wrNear = lim(track(q, [[0, 0], [0.35, 0.25], [0.58, -0.30], [0.72, -0.10], [1, 0]], E), 'wr');
        o.wrFar = track(q, [[0, 0], [0.35, 0.18], [0.58, -0.20], [1, 0]], E);
        o.torso.rot = lim(track(q, [[0, 0], [0.35, -0.16], [0.50, -0.20], [0.58, 0.26],
          [0.72, 0.10], [1, 0]], E), 'torso');
        o.head.rot = lim(track(q, [[0, 0], [0.35, -0.06], [0.58, 0.04], [0.72, 0.02], [1, 0]], E), 'neck');
        o.rootX = track(q, [[0, 0], [0.35, -4], [0.58, 5], [0.75, 2], [1, 0]], E);
        o.rootY = track(q, [[0, 0], [0.35, 3], [0.58, -3], [0.75, -1], [1, 0]], E);
        o.torso.sy = track(q, [[0, 1], [0.35, 0.95], [0.58, 1.05], [0.75, 1.01], [1, 1]], E);
        o.hipNear = lim(track(q, [[0, 0], [0.35, -0.20], [0.58, -0.30], [0.75, -0.12], [1, 0]], E), 'hip');
        o.kneeNear = lim(track(q, [[0, 0.06], [0.35, 0.42], [0.58, 0.32], [1, 0.06]], E), 'knee');
        o.hipFar = lim(track(q, [[0, 0], [0.35, -0.14], [0.58, -0.22], [0.75, -0.08], [1, 0]], E), 'hip');
        o.kneeFar = lim(track(q, [[0, 0.06], [0.35, 0.30], [0.58, 0.22], [1, 0.06]], E), 'knee');
        break;
      }
      /* 궁극기 — 크게 모아 붙잡았다가(0.55) 터뜨리고, 남은 힘이 몸을 떨게 한다 */
      /* 궁극기 (build740 · 2026-12-16) — "도약 → 회전 → 강타" 3단으로 다시 짰다.
         이전에는 제자리에서 팔만 치켜드는 자세라 도약·강타가 읽히지 않았다.
         클립 길이 1.35초(actors.js 의 stateT / 1.35), 타격 순간은 p≈0.46(0.62초)이다.
           0.00~0.18  웅크려 검을 뒤로 빼며 힘을 모은다 (예비동작)
           0.18~0.30  지면을 차고 도약 — 다리를 펴고 팔을 들어올린다
           0.30~0.42  정점 — 허리를 비틀어(회전) 검을 머리 위로
           0.42~0.46  내려꽂기 — 상체를 숙이고 팔을 아래로 내리친다
           0.46~0.60  착지 충격 — 무릎을 굽히고 스쿼시
           0.60~0.85  여운 — 검을 땅에 박은 채 어깨로 숨을 몰아쉰다
           0.85~1.00  일어나며 복귀 */
      case 'ult': {
        const q = clamp(p, 0, 1);
        const E = (t, i) => (i === 4 ? ACC(t) : i === 7 ? DEC(t) : SM(t));
        const trem = q > 0.46 ? Math.sin(t * 31) * 0.028 * clamp((q - 0.46) / 0.1, 0, 1) * clamp((0.82 - q) / 0.2, 0, 1) : 0;
        o.shNear = lim(track(q, [[0, 0.10], [0.18, 0.46], [0.30, -0.86], [0.42, -1.22],
          [0.46, -0.10], [0.54, 0.30], [0.70, 0.24], [0.85, 0.16], [1, 0.0]], E) + trem, 'sh');
        o.shFar = lim(track(q, [[0, 0.05], [0.18, 0.36], [0.30, -0.72], [0.42, -1.10],
          [0.46, -0.02], [0.54, 0.22], [0.70, 0.18], [0.85, 0.10], [1, 0.0]], E) - trem, 'sh');
        /* 팔꿈치 — 도약에서 펴지고(0.05), 내려치며 굽히지 않는다(0.06). 여운에서 조금 굽힌다 */
        o.elNear = lim(track(q, [[0, 0.20], [0.18, 0.66], [0.30, 0.18], [0.42, 0.20],
          [0.46, 0.14], [0.54, 0.55], [0.70, 0.42], [1, 0.10]], E), 'el');
        o.elFar = lim(track(q, [[0, 0.16], [0.18, 0.58], [0.30, 0.16], [0.42, 0.18],
          [0.46, 0.12], [0.54, 0.46], [0.70, 0.34], [1, 0.08]], E), 'el');
        o.wrNear = lim(track(q, [[0, 0], [0.30, -0.30], [0.42, -0.42], [0.46, 0.18], [1, 0]], E), 'wr');
        o.wrFar = lim(track(q, [[0, 0], [0.30, -0.24], [0.42, -0.34], [0.46, 0.14], [1, 0]], E), 'wr');
        /* 허리 — 예비에서 젖히고(-0.34), 정점에서 비틀고, 내려치며 크게 숙인다(+0.40) */
        o.torso.rot = lim(track(q, [[0, 0], [0.18, -0.30], [0.30, -0.34], [0.42, -0.20],
          [0.46, 0.34], [0.54, 0.36], [0.70, 0.26], [0.85, 0.11], [1, 0]], E), 'torso');
        o.head.rot = lim(track(q, [[0, 0], [0.18, -0.20], [0.42, -0.12], [0.46, 0.30],
          [0.70, 0.18], [0.85, 0.06], [1, 0]], E), 'neck');
        /* 발이 지면을 차고 떠오르는 높이(px, 위가 음수) — 정점 -150px */
        o.rootY = track(q, [[0, 0], [0.18, 12], [0.30, -96], [0.38, -150], [0.44, -96],
          [0.46, 2], [0.54, 0], [0.70, 0], [0.85, 0], [1, 0]], E);
        /* 몸 전체 회전 — 도약에서 앞으로 한 바퀴 틀듯 돌았다가 내려꽂기에서 바로 선다 */
        o.rootRot = track(q, [[0, 0], [0.18, 0.10], [0.30, -0.34], [0.38, -0.46], [0.44, -0.12],
          [0.46, 0.06], [0.70, 0.03], [1, 0]], E);
        o.rootX = track(q, [[0, 0], [0.18, -5], [0.30, 9], [0.42, 12], [0.46, 5], [0.70, 2], [1, 0]], E);
        /* 착지 스쿼시 — 기존 1.06 보다 세게, 그리고 풀리는 결까지 */
        o.torso.sy = track(q, [[0, 1], [0.18, 1.06], [0.30, 0.96], [0.42, 1.02],
          [0.46, 0.86], [0.54, 1.05], [0.70, 0.99], [1, 1]], E);
        o.torso.sx = track(q, [[0, 1], [0.18, 0.96], [0.30, 1.03], [0.42, 0.99],
          [0.46, 1.06], [0.54, 0.98], [0.70, 1.01], [1, 1]], E);
        o.hipNear = lim(track(q, [[0, 0], [0.18, -0.30], [0.30, -0.12], [0.42, 0.10],
          [0.46, -0.36], [0.70, -0.28], [1, 0]], E), 'hip');
        o.kneeNear = lim(track(q, [[0, 0.06], [0.18, 0.56], [0.30, 0.08], [0.42, 0.16],
          [0.46, 0.70], [0.70, 0.50], [1, 0.06]], E), 'knee');
        o.hipFar = lim(track(q, [[0, 0], [0.18, 0.26], [0.30, 0.18], [0.42, -0.30],
          [0.46, 0.30], [0.70, 0.22], [1, 0]], E), 'hip');
        o.kneeFar = lim(track(q, [[0, 0.06], [0.18, 0.52], [0.30, 0.24], [0.42, 0.62],
          [0.46, 0.34], [0.70, 0.30], [1, 0.06]], E), 'knee');
        break;
      }
      /* 회피 — 상체를 낮춰 미끄러지듯 대시한다. 밀어내는 순간(0.12) 가장 낮고,
         지나가는 동안(0.45) 다리가 갈라진 낮은 자세, 끝에서 일어나며 정리한다.
         이동 경로의 잔상은 actors.js 가 이 포즈를 그 순간 그대로 떠서 남긴다. */
      case 'duelPose': {
        const k=K.style||'streak';
        const cols=KAEL_FRONT_CHANNELS[k];
        if(cols){
          const q=clamp(p,0,1), arm=K.mainArm==='near'?'Near':'Far', off=arm==='Near'?'Far':'Near';
          const v=i=>track(q,cols[i],SM);
          o['sh'+arm]=lim(v(1),'sh'); o['el'+arm]=lim(v(2),'el'); o['wr'+arm]=lim(v(3),'wr');
          o['sh'+off]=lim(v(4),'sh'); o['el'+off]=lim(v(5),'el'); o.torso.rot=lim(v(6),'torso');
          o.hipNear=lim(v(7),'hip'); o.kneeNear=lim(v(8),'knee');
          o.hipFar=lim(v(9),'hip'); o.kneeFar=lim(v(10),'knee'); o.rootY=v(11);
          break;
        }
        const A={
          streak:[.68,-1.36,.44,.44],wedge:[1.01,-1.53,.23,.37],
          moon:[.61,-.92,-.14,.26],echo:[.99,-.78,.12,.17],
          fault:[1.25,-1.12,.27,.48],diagonal:[.6,-1.42,.55,.52],
          rise:[.45,-1.48,-.29,.68],meteor:[1.55,-1.55,.61,.97],
          fountain:[.83,-1.40,-.25,.54],afterimage:[.79,-1.37,.57,1.0],
          chain:[.61,-.92,.19,.15],nova:[1.55,-1.57,.55,.87]
        }[k]||[.68,-1.36,.44,.44];
        const q=clamp(p,0,1), arm=K.mainArm==='near'?'Near':'Far',off=arm==='Near'?'Far':'Near';
        const W=.43;
        const cut=track(q,[[0,.1],[W,A[0]],[W+.20,A[1]],[.93,-.21],[1,0]],SM);
        const load=Math.sin(Math.PI*q);
        o['sh'+arm]=cut;o['el'+arm]=track(q,[[0,.33],[W,1.22],[W+.19,.16],[1,.22]],SM);
        o['sh'+off]=-.39*load;o['el'+off]=.35+.63*load;o.torso.rot=A[2]*load;
        o.hipNear=-.56*load;o.hipFar=.22*load;o.kneeNear=.08+A[3]*load;o.kneeFar=.08+.31*load;
        o.rootY=12*A[3]*load;
        break;
      }
      case 'dataPose': {
        const weapon=K.mainArm==='near'?'Near':'Far', free=weapon==='Near'?'Far':'Near';
        for (const [role, keys] of Object.entries(K.actionTracks || {})) {
          const slot = G.KaelActions.map[role].replace('{weapon}',weapon).replace('{free}',free);
          const v = track(clamp(p,0,1),keys,SM);
          if (slot === 'torso.rot') o.torso.rot = v;
          else if (slot === 'rootY') o.rootY = v*(K.heightPx||330);
          else o[slot] = v;
        }
        break;
      }
      case 'kaelSpin': {
        const q=clamp(p,0,1), main=K.mainArm==='near'?'Near':'Far', off=main==='Near'?'Far':'Near';
        const tr=a=>track(q,a,SM);
        o['sh'+main]=tr([[0,.20],[.15,.95],[.38,1.21],[.55,.82],[.70,-.48],[.75,-1.36],[.86,-.98],[1,.05]]);
        o['el'+main]=tr([[0,.35],[.18,1.22],[.42,1.44],[.61,.82],[.75,.07],[.92,.50],[1,.12]]);
        o['wr'+main]=tr([[0,0],[.42,.24],[.64,.14],[.75,-.33],[1,0]]);
        o['sh'+off]=tr([[0,.1],[.22,-.38],[.44,-.73],[.63,.22],[.75,-.61],[1,0]]);
        o['el'+off]=tr([[0,.26],[.41,1.10],[.69,.35],[.83,.52],[1,.15]]);
        o.hipNear=tr([[0,0],[.13,-.42],[.4,-.82],[.58,-.65],[.74,-.16],[.84,-.53],[1,0]]);
        o.hipFar=tr([[0,.06],[.13,-.27],[.4,-.54],[.58,-.49],[.74,.29],[.84,-.28],[1,0]]);
        o.kneeNear=tr([[0,.07],[.15,1.03],[.4,1.52],[.60,1.17],[.75,.16],[.84,1.02],[1,.07]]);
        o.kneeFar=tr([[0,.10],[.15,.80],[.42,1.36],[.61,.94],[.75,.12],[.84,.82],[1,.07]]);
        o.torso.rot=tr([[0,0],[.17,-.24],[.42,-.28],[.62,.16],[.75,.34],[.9,.16],[1,0]]);
        o.rootY=tr([[0,0],[.14,22],[.23,0],[.66,0],[.74,4],[.84,22],[1,0]]);
        o.torso.sy=tr([[0,1],[.14,.86],[.26,1.03],[.49,.92],[.74,1.02],[.84,.84],[1,1]]);
        break;
      }
      case 'kaelLift':
      case 'kaelDrop':
      case 'kaelDown': {
        const q = clamp(p,0,1);
        const fold = state === 'kaelLift' ? q : state === 'kaelDrop' ? 1 : 1-q;
        o.torso.rot = -.28 * fold; o.head.rot = -.21 * fold;
        o.hipNear = -.57 * fold; o.hipFar = .27 * fold;
        o.kneeNear = .9 * fold; o.kneeFar = .52 * fold;
        o.shNear = .64 * fold; o.shFar = -.50 * fold;
        o.elNear = .69 * fold; o.elFar = .42 * fold;
        break;
      }
      case 'kaelGuard': {
        const kick = clamp(p,0,1);
        const main=K.mainArm==='near'?'Near':'Far', other=main==='Near'?'Far':'Near';
        o.rootY=8+5*kick; o.rootX=-11*kick;
        o.torso.rot=-.09-.16*kick; o.head.rot=.08;
        o.hipNear=-.30;o.hipFar=.27;o.kneeNear=.60;o.kneeFar=.28;
        o['sh'+main]=-1.00+(K.parry?-.40:.16)*kick;
        o['el'+main]=1.02-(K.parry?.68:.12)*kick;
        o['wr'+main]=-.32-.25*kick;
        o['sh'+other]=-.43;o['el'+other]=.79;
        break;
      }
      case 'kaelSlip': {
        const q=clamp(p,0,1), d=K.dodgeForward ? 1 : -1, tr=a=>track(q,a,SM);
        const dip=tr([[0,0],[.12,.54],[.32,1],[.62,.94],[.8,.46],[1,0]]);
        o.rootY=25*dip; o.rootRot=d*.36*dip;o.rootX=-d*9*dip;o.torso.rot=d*.38*dip;
        o.head.rot=-d*.25*dip;o.torso.sy=1-.17*dip;o.torso.sx=1+.08*dip;
        o.hipNear=-.63*dip; o.hipFar=.33*dip;
        o.kneeNear=.08+1.10*dip;o.kneeFar=.10+.46*dip;
        o.shNear=.64*dip;o.shFar=-.46*dip;o.elNear=.14+.53*dip;o.elFar=.12+.44*dip;
        break;
      }
      case 'dodge': {
        const q = clamp(p, 0, 1);
        const E = (t, i) => (i === 2 ? ACC(t) : i === 4 ? DEC(t) : SM(t));
        o.torso.rot = lim(track(q, [[0, 0.04], [0.12, 0.20], [0.45, 0.30], [0.70, 0.16], [1, 0.02]], E), 'torso');
        o.rootRot = -track(q, [[0, 0], [0.12, 0.14], [0.45, 0.20], [0.70, 0.10], [1, 0]], E);
        o.rootY = track(q, [[0, 0], [0.12, 4], [0.45, 3], [0.70, 1], [1, 0]], E);
        o.rootX = track(q, [[0, 0], [0.12, -3], [0.35, 2], [0.60, 6], [1, 0]], E);
        o.torso.sy = track(q, [[0, 1], [0.10, 0.90], [0.35, 0.97], [0.70, 1.0], [1, 1]], E);
        o.torso.sx = track(q, [[0, 1], [0.10, 1.07], [0.35, 1.01], [1, 1]], E);
        o.hipNear = lim(track(q, [[0, -0.12], [0.12, -0.52], [0.45, -0.46], [0.70, -0.20], [1, 0]], E), 'hip');
        o.kneeNear = lim(track(q, [[0, 0.34], [0.12, 0.86], [0.45, 0.60], [0.70, 0.30], [1, 0.06]], E), 'knee');
        o.hipFar = lim(track(q, [[0, 0.10], [0.12, 0.42], [0.45, 0.52], [0.70, 0.20], [1, 0]], E), 'hip');
        o.kneeFar = lim(track(q, [[0, 0.12], [0.12, 0.14], [0.45, 0.10], [0.70, 0.16], [1, 0.06]], E), 'knee');
        o.shNear = lim(track(q, [[0, 0.20], [0.12, 0.62], [0.45, 0.55], [0.70, 0.25], [1, 0]], E), 'sh');
        o.shFar = lim(track(q, [[0, -0.10], [0.12, -0.45], [0.45, -0.40], [0.70, -0.15], [1, 0]], E), 'sh');
        o.elNear = lim(track(q, [[0, 0.15], [0.12, 0.35], [0.45, 0.40], [1, 0.10]], E), 'el');
        o.elFar = lim(track(q, [[0, 0.12], [0.12, 0.28], [0.45, 0.32], [1, 0.08]], E), 'el');
        o.head.rot = lim(track(q, [[0, 0.02], [0.12, 0.14], [0.45, 0.10], [1, 0]], E), 'neck');
        break;
      }
      case 'hurt': {
        const q = clamp(p, 0, 1);
        const hit = Math.sin(q * Math.PI);
        o.torso.rot = -0.26 * hit;
        o.head.rot = -0.3 * hit;
        o.shNear = 0.5 * hit; o.shFar = 0.35 * hit;
        o.hipNear = 0.2 * hit;
        o.rootX = -5 * hit;
        o.torso.sy = 1 - 0.04 * hit;
        break;
      }
      case 'dead': {
        const q = clamp(p, 0, 1);
        o.rootRot = -1.15 * easeOut(q);
        o.rootY = -2 * q;
        o.head.rot = -0.4 * q;
        o.shNear = 0.8 * q; o.shFar = 0.6 * q;
        o.hipNear = -0.5 * q; o.kneeNear = 0.8 * q;
        o.hipFar = -0.3 * q; o.kneeFar = 0.5 * q;
        break;
      }
      case 'victory': {
        const q = Math.sin(t * 2.4);
        o.shNear = lim(-1.30 + q * 0.05, 'sh');
        o.elNear = 0.28;
        o.shFar = 0.20;
        o.wrNear = -0.25;
        o.head.rot = -0.09 + q * 0.03;
        o.torso.rot = -0.04;
        o.rootY = q * 1.5;
        break;
      }
      case 'walk': {
        const s = Math.sin(step);
        o.hipNear = s * 0.55; o.hipFar = -s * 0.55;
        o.kneeNear = Math.max(0, -s) * 0.8 + 0.06;
        o.kneeFar = Math.max(0, s) * 0.8 + 0.06;
        o.shNear = -s * 0.45; o.shFar = s * 0.45;
        o.elNear = 0.2; o.elFar = 0.2;
        o.torso.rot = 0.06;
        o.rootY = -Math.abs(s) * 3;
        break;
      }
      case 'windup': {
        const q = clamp(p, 0, 1);
        o.torso.rot = -0.2 - 0.16 * q;
        o.head.rot = -0.12 * q;
        o.shNear = -0.9 * q; o.shFar = -0.5 * q;
        o.elNear = 0.5 * q;
        o.hipNear = -0.2 * q; o.kneeNear = 0.3 * q;
        o.rootY = 3 * q;
        o.torso.sy = 1 + 0.04 * q;
        break;
      }
      case 'strike': {
        const q = clamp(p, 0, 1);
        const sw = q < 0.35 ? lerp(-1, 1.2, easeIn(q / 0.35)) : lerp(1.2, 0.55, (q - 0.35) / 0.65);
        o.shNear = lim(sw * 1.1, 'sh');
        o.elNear = lim(0.30 + Math.max(0, sw) * 0.2, 'el');
        o.wrNear = sw * 0.2;
        o.shFar = lim(-sw * 0.25, 'sh');
        o.torso.rot = lim(sw * 0.18, 'torso');
        o.head.rot = sw * 0.07;
        o.rootX = sw * 4;
        break;
      }
      case 'stumble': {
        const s = Math.sin(t * 16);
        o.torso.rot = s * 0.12;
        o.head.rot = -s * 0.16;
        o.shNear = 0.4 + s * 0.2;
        o.shFar = -0.3 - s * 0.2;
        o.rootY = 2 + Math.abs(s) * 1.5;
        o.hipNear = -0.1; o.kneeNear = 0.25;
        break;
      }
      case 'spawn': {
        const q = clamp(p, 0, 1);
        o.rootY = (1 - q) * -14;
        o.torso.sy = 0.9 + 0.1 * q;
        o.shNear = -0.4 * (1 - q);
        break;
      }
      default: {
        o.torso.sy = 1 + br * 0.01;
        break;
      }
    }
    return o;
  }

  /* ------------------------------------------------------------------ */
  /*  Rig — 본 + 가중치 메쉬                                            */
  /* ------------------------------------------------------------------ */
  class Rig {
    constructor(def, opts = {}) {
      this.def = def;
      this.key = def.name;
      this.opts = opts;
      this.artFacing = opts.artFacing || 1;
      this.mainArm = opts.mainArm || 'far';

      this.yaw = 1;
      this.yawTarget = 1;
      this.turnT = 1;
      this.turnDur = opts.turnDur || 0.11;
      this.turnFrom = 1;
      this.stepTurn = 0;
      this.turnLog = [];
      this.t = 0;
      this.state = 'idle';
      this.stateT = 0;
      this.stepPhase = 0;
      this.poseData = P0();
      this.flash = 0;
      this.flashColor = 0xffffff;
      this.scale = 1;

      // ---- 본 준비 (부모 → 자식 순서 보장)
      const src = def.bones || [];
      this.bones = src.slice().sort((a, b) => a.idx - b.idx).map((b) => ({
        name: b.name, parent: b.parentIdx, x: b.x, y: b.y,
        px: b.pa[0], py: b.pa[1], len: b.len, ang: b.ang, kind: b.kind,
        rest: b.ang, idx: b.idx,
        rot: 0, wx: 0, wy: 0, wrot: 0,
      }));
      this.boneByName = {};
      this.bones.forEach((b) => { this.boneByName[b.name] = b; });
      this.nodes = {};
      this.bones.forEach((b) => {
        this.nodes[b.name] = { rotation: 0, x: b.x, y: b.y, z: b.idx };
      });
      this.partNames = this.bones.map((b) => b.name);
      this.order = this.bones;

      // ---- 메쉬 정점/가중치
      const g = def.grid;
      this.cols = g[0]; this.rows = g[1];
      this.rest = Float32Array.from(def.positions);
      this.uvs = Float32Array.from(def.uvs);
      this.weights = def.weights;                  // [ [boneIdx, w], ... ] per influence
      this.vertCount = this.rest.length / 2;
      this.vmask = def.vmask || null;
      this.cmask = def.cmask || null;
      this.edges = def.edges ? Uint32Array.from(def.edges) : null;   // 그려지는 삼각형의 변 목록(Step 12)
      // Step 12: 머리 강체 코어 — 신장 상한이 얼굴을 당기지 못하게 잠근다
      this.vlock = new Uint8Array(this.rest.length / 2);
      const _hi = this.boneByName['head'] ? this.boneByName['head'].idx : -1;
      if (_hi >= 0) {
        for (let v = 0; v < this.vlock.length; v++) {
          const inf = this.weights[v];
          let wh = 0;
          for (let k = 0; k < inf.length; k++) if (inf[k][0] === _hi) wh = inf[k][1];
          if (wh >= 0.98) this.vlock[v] = 1;
        }
      }
      this.pos = new Float32Array(this.rest.length);
      this.pos.set(this.rest);

      const geo = new PIXI.MeshGeometry({
        positions: this.pos,
        uvs: this.uvs,
        indices: new Uint32Array(def.indices),
      });
      this.indices = def.indices;          // Step 31: 잔상(고스트 메쉬) 복제용
      this.geo = geo;
      this.mesh = new PIXI.Mesh({ geometry: geo, texture: def.bodyTex || PIXI.Texture.WHITE });
      this.mesh.texture = def.bodyTex;
      this.mesh.roundPixels = false;

      this.body = new PIXI.Container();     // 턴/스쿼시 전용 래퍼 (scale.x = ±scale)
      this.body.sortableChildren = true;
      this.root = new PIXI.Container();
      this.root.sortableChildren = true;
      this.root.addChild(this.body);
      this.body.addChild(this.mesh);

      // ---- 무기 손 소켓
      this.weapon = null;
      if (def.weapon && def.weaponTex) {
        const w = def.weapon;
        this.weapon = new PIXI.Sprite(def.weaponTex);
        this.weapon.anchor.set(w.pivot[0] / w.w, w.pivot[1] / w.h);
        this.weaponSocket = 'hand_' + (w.side || 'near');
        this.body.addChild(this.weapon);
      }

      // ---- 2차 물리(머리카락·천) 스프링
      this.spr = { head: 0, headV: 0, cloth: 0, clothV: 0 };
      this.groundY = def.groundY != null ? def.groundY : 0;

      this.setBodyPx(opts.bodyPx || def.h * 0.5);
    }

    setBodyPx(px) {
      this.scale = px / (this.def.bodyH || this.def.h || 1);
      this.applyScale();
    }

    applyScale() {
      const s = this.scale;
      this.body.scale.set(s * (this.yawTarget >= 0 ? 1 : -1), s);
    }

    /* 방향 전환 — 즉시 반전 + 0.11초 발 디딤 */
    setFacing(worldDir) {
      const target = (worldDir >= 0 ? 1 : -1) * (this.artFacing >= 0 ? 1 : -1);
      if (target === this.yawTarget) return;
      this.turnFrom = this.yaw;
      this.yaw = target;
      this.yawTarget = target;
      this.turnT = 0;
      this.turnLog.push({ t: +this.t.toFixed(3), from: this.turnFrom, to: target, snap: true });
      if (this.turnLog.length > 40) this.turnLog.shift();
    }

    get turning() { return this.turnT < 1; }

    setState(name, p, cfg) {
      this.state = name;
      this.stateP = p;
      this.stateCfg = cfg;
    }

    /* 본 회전 → 정점 스키닝 */
    update(dt) {
      if (!this.body || this.body.destroyed) return;
      this.t += dt;
      this.stateT += dt;
      if (this.turnT < 1) this.turnT = Math.min(1, this.turnT + dt / this.turnDur);
      const stepTurn = this.turnT < 1 ? Math.sin(this.turnT * Math.PI) : 0;
      this.stepTurn = stepTurn;
      this.yaw = this.yawTarget;

      const cfg = Object.assign({ stepPhase: this.stepPhase, mainArm: this.mainArm }, this.stateCfg || {});
      const pd = pose(this.state, this.stateT, this.stateP == null ? 0 : this.stateP, cfg);
      this.poseData = pd;
      // Step 32 — 모캡 트랙이 있는 기술(1타 찌르기·2타·3타)은 관절 회전을 트랙에서 받는다
      const moM = mocapMove(this.key, this.state);
      const mo = moM ? mocapAt(moM, cfg.mocapP ?? this.stateP ?? 0) : null;

      // 2차 물리 — 머리카락/천이 반 박자 늦게 따라온다
      const tgtHead = pd.head.rot + stepTurn * 0.10;
      this.spr.headV += (tgtHead - this.spr.head) * 26 * dt - this.spr.headV * 9 * dt;
      this.spr.head += this.spr.headV * dt;
      const tgtCloth = pd.torso.rot * 0.5 + stepTurn * 0.16;
      this.spr.clothV += (tgtCloth - this.spr.cloth) * 18 * dt - this.spr.clothV * 7 * dt;
      this.spr.cloth += this.spr.clothV * dt;

      // ---- 포즈 → 본 로컬 회전
      // Step 12: 팔 회전을 쇄골(어깨) → 상완 → 손목으로 나눠 인체 관절처럼 움직인다.
      //  한 본에 90° 이상 몰아 주면 그 뿌리의 살점이 고무처럼 늘어난다.
      const tr = pd.torso.rot;
      const CLAV = 0.16;
      const set = (name, rot) => { const b = this.boneByName[name]; if (b) b.rot = rot; };
      set('hips', tr * 0.0);
      set('spine', lim(tr * 0.45, 'torso'));
      set('chest', lim(tr * 0.55, 'torso'));
      set('head', lim(pd.head.rot - 0.75 * tr + this.spr.head * 0.35, 'neck'));
      set('shoulder_near', lim(pd.shNear * CLAV, 'sh'));
      set('shoulder_far', lim(pd.shFar * CLAV, 'sh'));
      set('upperarm_near', lim(pd.shNear * (1 - CLAV), 'sh'));
      set('upperarm_far', lim(pd.shFar * (1 - CLAV), 'sh'));
      set('forearm_near', lim(pd.elNear, 'el'));
      set('forearm_far', lim(pd.elFar, 'el'));
      set('hand_near', lim(pd.wrNear || 0, 'wr'));
      set('hand_far', lim(pd.wrFar || 0, 'wr'));
      set('thigh_near', lim(pd.hipNear, 'hip'));
      set('thigh_far', lim(pd.hipFar, 'hip'));
      set('shin_near', lim(pd.kneeNear, 'knee'));
      set('shin_far', lim(pd.kneeFar, 'knee'));
      /* 모캡 — 16본 회전을 트랙 값으로 덮어쓴다(쇄골·골반은 0).
         리타깃이 이미 '휴지 각도 차이'로 계산해 둔 로컬 회전이라 그대로 넣어도 된다. */
      if (mo) {
        const B = mo.M.bones;
        for (let i = 0; i < B.length; i++) {
          const b = this.boneByName[B[i]];
          if (b) b.rot = angLerp(mo.a.r[i], mo.bb.r[i], mo.t);
        }
        set('shoulder_near', 0);
        set('shoulder_far', 0);
        set('hips', 0);
      }
      // 발 디딤 — 앞다리를 살짝 딛고 상체가 먼저 돈다
      if (stepTurn > 0.001) {
        const th = this.boneByName.thigh_near, sh = this.boneByName.shin_near;
        if (th) th.rot = lim(th.rot - 0.20 * stepTurn, 'hip');
        if (sh) sh.rot = lim(sh.rot + 0.26 * stepTurn, 'knee');
      }

      this._solveWorld();
      if (!cfg.airborne) this._footIK();
      this._skin();
      this._limitStretch(STRETCH_MAX);   // Step 12/14: 남은 사슬 경계·긴장 변이 고무줄처럼 늘어나지 않게 상한

      // 몸 전체 변환
      const dirNow = this.yawTarget;
      /* 모캡은 루트 이동도 트랙에서 — rx(전진) / ry(무릎 굽힘만큼 몸을 내림) + hop(3타 도약)
         rx·ry 는 718px 리그 공간 값이라 이 리그의 배율(this.scale)을 곱해야 발이 미끄러지지 않는다.
         (몸이 앞으로 간 만큼 다리 IK 목표가 뒤로 가 있으므로, 둘을 같은 단위로 쓰면 디딘 발이 제자리다)
         hop 은 pose 시절의 world px 곡선이라 그대로 더한다. */
      const moRX = mo ? lerp(mo.a.rx, mo.bb.rx, mo.t) * this.scale : pd.rootX;
      const moRY = mo ? lerp(mo.a.ry, mo.bb.ry, mo.t) * this.scale + (cfg.worldTakesHop ? 0 : lerp(mo.a.hop, mo.bb.hop, mo.t)) : pd.rootY;
      this.body.x = (moRX - 3.5 * stepTurn) * dirNow;
      this.body.y = moRY + 2.2 * stepTurn;
      this.body.rotation = pd.rootRot * dirNow;
      // Step 31: 스쿼시/스트레치를 가슴이 아니라 몸 전체에 건다(torso.sx·sy).
      //  sx 는 좌우로 퍼지고 sy 는 눌리는 부피 보존 — 착지·도약의 무게가 읽힌다.
      this.body.scale.set(this.scale * dirNow * (pd.torso.sx || 1), this.scale * pd.torso.sy);

      // 무기 — 손 소켓의 월드 변환을 그대로 따른다
      if (this.weapon) {
        const hb = this.boneByName[this.weaponSocket];
        if (hb) {
          this.weapon.x = hb.wx;
          this.weapon.y = hb.wy;
          this.weapon.rotation = hb.wrot;
        }
      }

      // 피격 플래시
      if (this.flash > 0) this.flash = Math.max(0, this.flash - dt * 4.2);
      const tint = this.flash > 0 ? this.flashColor : 0xffffff;
      if (this.mesh) this.mesh.tint = tint;
      if (this.weapon) this.weapon.tint = tint;
    }

    /* 본 월드 변환 — 부모 회전을 이어받아 자기 시작점을 축으로 돈다 */
    _solveWorld() {
      const bs = this.order;
      for (let i = 0; i < bs.length; i++) {
        const b = bs[i];
        if (b.parent == null) {
          b.wx = b.px; b.wy = b.py; b.wrot = b.rot;
        } else {
          const p = bs[b.parent];
          const c = Math.cos(p.wrot), s = Math.sin(p.wrot);
          const dx = b.px - p.px, dy = b.py - p.py;
          b.wx = p.wx + dx * c - dy * s;
          b.wy = p.wy + dx * s + dy * c;
          b.wrot = p.wrot + b.rot;
        }
      }
    }

    /* 2본 IK — 발이 땅(로컬 y=groundY)을 파고들면 무릎으로 풀어 세운다 */
    _footIK() {
      const gy = this.groundY;
      for (const side of ['near', 'far']) {
        const th = this.boneByName['thigh_' + side];
        const sh = this.boneByName['shin_' + side];
        if (!th || !sh) continue;
        const c = Math.cos(sh.wrot);
        const footX = sh.wx + Math.cos(sh.wrot) * sh.len;
        const footY = sh.wy + Math.sin(sh.wrot) * sh.len;
        if (footY <= gy + 0.5) continue;                 // 땅 위면 손대지 않는다
        const L1 = th.len, L2 = sh.len;
        const tx = footX, ty = gy;
        let dx = tx - th.wx, dy = ty - th.wy;
        let d = Math.hypot(dx, dy);
        const dmin = Math.abs(L1 - L2) + 1, dmax = L1 + L2 - 1;
        if (d > dmax) d = dmax;
        if (d < dmin) d = dmin;
        const a = Math.atan2(dy, dx);
        const cosA = clamp((L1 * L1 + d * d - L2 * L2) / (2 * L1 * d), -1, 1);
        const A = Math.acos(cosA);
        // 무릎이 꺾이는 방향은 rest 자세에서 정한다
        const bendSign = this._bendSign(th, sh);
        const ta = a - bendSign * A;
        const kx = th.wx + Math.cos(ta) * L1, ky = th.wy + Math.sin(ta) * L1;
        const sa = Math.atan2(ty - ky, tx - kx);
        const thDelta = ta - th.rest;
        th.rot = thDelta - (th.parent != null ? this.order[th.parent].wrot : 0);
        const shDelta = sa - sh.rest;
        sh.rot = shDelta - ta;
        // 바뀐 각으로 다시 월드 계산
        this._solveWorld();
      }
    }

    _bendSign(th, sh) {
      const cross = Math.cos(th.rest) * Math.sin(sh.rest) - Math.sin(th.rest) * Math.cos(sh.rest);
      return cross >= 0 ? 1 : -1;
    }

    /* 가중치 메쉬 스키닝 — 정점마다 최대 3본을 섞어 변형 */
    _skin() {
      const pos = this.pos, rest = this.rest, wts = this.weights, bs = this.bones;
      const cache = [];
      for (let i = 0; i < bs.length; i++) {
        const b = bs[i];
        cache.push([b.wx, b.wy, Math.cos(b.wrot), Math.sin(b.wrot), b.px, b.py]);
      }
      const n = this.vertCount;
      for (let v = 0; v < n; v++) {
        const rx = rest[v * 2], ry = rest[v * 2 + 1];
        const inf = wts[v];
        let ox = 0, oy = 0;
        for (let k = 0; k < inf.length; k++) {
          const bi = inf[k][0], w = inf[k][1];
          const c = cache[bi];
          const dx = rx - c[4], dy = ry - c[5];
          ox += w * (c[0] + dx * c[2] - dy * c[3]);
          oy += w * (c[1] + dx * c[3] + dy * c[2]);
        }
        pos[v * 2] = ox;
        pos[v * 2 + 1] = oy;
      }
      const buf = this.geo.getBuffer('aPosition');
      if (buf) buf.update();
    }

    /* 신장 상한 — 실제로 그려지는 변이 휴지 길이의 maxRatio 배를 넘으면
     * 양 끝 정점을 서로 당겨 되돌린다(PBD 한 걸음). 가중치 메쉬는 관절에서
     * 자연스럽게 휘지만, 사슬이 다른 두 정점이 한 변으로 묶인 곳은 팔을 들면
     * 8~30배까지 늘어난다(Step 12 실측). 그런 소수 변만 잡는다. */
    _limitStretch(maxRatio) {
      const E = this.edges;
      if (!E || !E.length) return;
      const pos = this.pos, rest = this.rest;
      let touched = false;
      for (let it = 0; it < LIMIT_PASS; it++) {
        let any = false;
        for (let e = 0; e < E.length; e += 2) {
          const i = E[e], j = E[e + 1];
          const r0 = Math.hypot(rest[j * 2] - rest[i * 2], rest[j * 2 + 1] - rest[i * 2 + 1]);
          if (r0 < 3) continue;
          const dx = pos[j * 2] - pos[i * 2], dy = pos[j * 2 + 1] - pos[i * 2 + 1];
          const d = Math.hypot(dx, dy);
          const mx = r0 * maxRatio;
          if (d <= mx || d < 1e-4) continue;
          const k = (d - mx) / d;
          const wi = this.vlock[i] ? 0 : 1, wj = this.vlock[j] ? 0 : 1;
          const sw = wi + wj;
          if (!sw) continue;                       // 둘 다 머리 코어면 건드리지 않는다
          const ki = k * (wi / sw), kj = k * (wj / sw);
          pos[i * 2] += dx * ki; pos[i * 2 + 1] += dy * ki;
          pos[j * 2] -= dx * kj; pos[j * 2 + 1] -= dy * kj;
          any = true; touched = true;
        }
        if (!any) break;
      }
      if (touched) {
        const buf = this.geo.getBuffer('aPosition');
        if (buf) buf.update();
      }
    }

    hitFlash(color) { this.flash = 1; this.flashColor = color || 0xffb3b3; }

    /* ---------------- Step 31 — 잔상(고스트) ----------------
       회피·스킬 순간의 몸을 그대로 복제해 남긴다. 지금 변형된 정점을 복사해
       같은 그림으로 메쉬를 하나 더 만들기 때문에, 원본이 움직여도
       떠 둔 자리에는 그 순간의 실루엣이 그대로 남는다(파츠 복제·렌더텍스처 불필요).
       씹힌 몸을 fx 레이어에 넣고 위치·회전·크기를 body 에 맞춰 준다. */
    ghost(tint) {
      if (!this.mesh || !this.indices) return null;
      let geo;
      try {
        geo = new PIXI.MeshGeometry({
          positions: this.pos.slice(),
          uvs: this.uvs,
          indices: new Uint32Array(this.indices),
        });
      } catch (e) { return null; }
      const mesh = new PIXI.Mesh({ geometry: geo, texture: this.mesh.texture });
      mesh.tint = tint == null ? 0x9fd6ff : tint;
      const c = new PIXI.Container();
      c.addChild(mesh);
      if (this.weapon && this.weapon.texture) {
        const w = new PIXI.Sprite(this.weapon.texture);
        w.anchor.set(this.weapon.anchor.x, this.weapon.anchor.y);
        w.tint = mesh.tint;
        w.x = this.weapon.x; w.y = this.weapon.y; w.rotation = this.weapon.rotation;
        c.addChild(w);
      }
      c.bodyX = this.body.x;
      c.bodyY = this.body.y;
      c.bodyRot = this.body.rotation;
      c.bodySX = this.body.scale.x;
      c.bodySY = this.body.scale.y;
      return c;
    }

    /* 검증용 */
    debug() {
      const out = { state: this.state, yaw: +this.yaw.toFixed(3), turnT: +this.turnT.toFixed(3),
        stepTurn: +this.stepTurn.toFixed(3), parts: {}, bones: {}, weapon: null };
      for (const b of this.bones) {
        out.bones[b.name] = { rot: +b.rot.toFixed(4), wx: +b.wx.toFixed(2), wy: +b.wy.toFixed(2) };
        if (this.nodes[b.name]) this.nodes[b.name].rotation = b.rot;
      }
      // 이음새/늘어남 — 실제로 그려지는 삼각형의 변만 본다(Step 12: 사슬 분리 후 변 목록)
      let maxStretch = 0, worst = null;
      const ratios = [];
      if (this.edges && this.edges.length) {
        const E = this.edges, rest = this.rest, pos = this.pos;
        for (let e = 0; e < E.length; e += 2) {
          const i = E[e], j = E[e + 1];
          const d0 = Math.hypot(rest[j * 2] - rest[i * 2], rest[j * 2 + 1] - rest[i * 2 + 1]);
          if (d0 < 4) continue;
          const d1 = Math.hypot(pos[j * 2] - pos[i * 2], pos[j * 2 + 1] - pos[i * 2 + 1]);
          const ratio = d1 / d0;
          ratios.push(ratio);
          if (ratio > maxStretch) { maxStretch = ratio; worst = [i, j, +ratio.toFixed(2)]; }
        }
      } else {
        const cols = this.cols, cm = this.cmask, vm = this.vmask;
        let cell = 0;
        for (let r = 0; r < this.rows - 1; r++) {
          for (let c = 0; c < cols - 1; c++, cell++) {
            const visible = cm ? cm[cell] === 1 : true;
            if (!visible) continue;
            const a = r * cols + c, b2 = a + 1, d = a + cols, e = d + 1;
            if (vm && !(vm[a] && vm[b2] && vm[d] && vm[e])) continue;
            const cells = [[a, b2], [a, d], [b2, e], [d, e]];
            for (const [i, j] of cells) {
              const d0 = Math.hypot(this.rest[j * 2] - this.rest[i * 2], this.rest[j * 2 + 1] - this.rest[i * 2 + 1]);
              if (d0 < 4) continue;
              const d1 = Math.hypot(this.pos[j * 2] - this.pos[i * 2], this.pos[j * 2 + 1] - this.pos[i * 2 + 1]);
              const ratio = d1 / d0;
              ratios.push(ratio);
              if (ratio > maxStretch) { maxStretch = ratio; worst = [i, j, +ratio.toFixed(2)]; }
            }
          }
        }
      }
      ratios.sort((x, y) => x - y);
      const pct = (q) => (ratios.length ? +ratios[Math.min(ratios.length - 1, Math.floor(ratios.length * q))].toFixed(2) : 0);
      let moved = 0;
      for (let v = 0; v < this.vertCount; v++) {
        moved = Math.max(moved, Math.hypot(this.pos[v * 2] - this.rest[v * 2], this.pos[v * 2 + 1] - this.rest[v * 2 + 1]));
      }
      out.body = { x: +this.body.x.toFixed(2), sx: +this.body.scale.x.toFixed(4), sy: +this.body.scale.y.toFixed(4),
        rot: +this.body.rotation.toFixed(4), y: +this.body.y.toFixed(2) };
      // Step 31 — 검증이 포즈 값 자체를 읽는다(1·2·3타가 서로 다른 동작인지 정량 비교용)
      const pd = this.poseData || {};
      out.pose = { rootX: +(pd.rootX || 0).toFixed(2), rootY: +(pd.rootY || 0).toFixed(2),
        rootRot: +(pd.rootRot || 0).toFixed(4), shNear: +(pd.shNear || 0).toFixed(3),
        shFar: +(pd.shFar || 0).toFixed(3), elNear: +(pd.elNear || 0).toFixed(3), elFar: +(pd.elFar || 0).toFixed(3),
        wrNear: +(pd.wrNear || 0).toFixed(3), wrFar: +(pd.wrFar || 0).toFixed(3),
        hipNear: +(pd.hipNear || 0).toFixed(3), kneeNear: +(pd.kneeNear || 0).toFixed(3),
        hipFar: +(pd.hipFar || 0).toFixed(3), kneeFar: +(pd.kneeFar || 0).toFixed(3),
        torsoRot: +((pd.torso && pd.torso.rot) || 0).toFixed(3), sy: +((pd.torso && pd.torso.sy) || 1).toFixed(3),
        sx: +((pd.torso && pd.torso.sx) || 1).toFixed(3), head: +((pd.head && pd.head.rot) || 0).toFixed(3) };
      const hf = this.boneByName['hand_far'], hn = this.boneByName['hand_near'];
      out.hands = { near: hn ? [+hn.wx.toFixed(1), +hn.wy.toFixed(1)] : null,
        far: hf ? [+hf.wx.toFixed(1), +hf.wy.toFixed(1)] : null };
      out.maxStretch = +maxStretch.toFixed(3);
      out.worstEdge = worst;
      out.stretchP95 = pct(0.95);
      out.stretchP99 = pct(0.99);
      out.maxMove = +moved.toFixed(2);
      out.turnLog = this.turnLog.slice(-4);
      if (this.weapon) {
        const hb = this.boneByName[this.weaponSocket];
        out.weapon = { x: +this.weapon.x.toFixed(2), y: +this.weapon.y.toFixed(2),
          rot: +this.weapon.rotation.toFixed(4), socket: this.weaponSocket,
          hand: hb ? { wx: +hb.wx.toFixed(2), wy: +hb.wy.toFixed(2), wrot: +hb.wrot.toFixed(4) } : null };
      }
      return out;
    }
  }

  R.Rig = Rig;
  R.pose = pose;
  G.Rig = Rig;
  G.Rigs = R;
})();
