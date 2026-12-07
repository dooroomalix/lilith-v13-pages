/* stages.js : 스테이지 · 구역 · 보스 페이즈 정의 (Step 4-3 → Step 20, v5.22.0-build620)
 *
 * 성문 앞 전장을 **구역(zone)** 으로 나눠 횡스크롤 웨이브를 이어 붙인다.
 *   1구역 척후대 돌파  →  2구역 정예 웨이브  →  보스 아르카논 결전
 *
 * 3스테이지(Step 9-3)는 같은 성문 전장을 '그림자 성채'로 옮긴 심층전이다.
 *   배경 tint·전용 오버레이(look: 'citadel')로 자줏빛 어둠을 깔고, 웨이브·보스
 *   체력·제한 시간·보상을 한 단계 더 올린다. 조작·판정 체계는 그대로다.
 *
 * 4스테이지(Step 17)는 성문의 가장 안쪽 '성문 최심부'다. 성채 아래로 이어지는
 *   심연의 계단을 내려가 마지막 봉인이 맥동하는 심장부에서 아르카논의 심연 형상과
 *   맞선다. 전용 오버레이(look: 'sanctum')는 3스테이지의 자줏빛과 구분되는
 *   청록빛 심연(차가운 빛의 성문·봉인진)으로 깔린다. 적 30기 · 정예 17기 ·
 *   웨이브 누적 체력 22,380 · 보스 50,000 — 3스테이지보다 한 단계 더 무겁다.
 *
 * Step 18 — 4스테이지 보스만 3페이즈 전용 표(SANCTUM_PHASES)를 쓴다.
 *   공통 표(P1/P2 · 6패턴)에 더해 청록 심연 전용 예고 패턴 세 가지를 얹는다.
 *     · rift(심연 균열)  : 바닥을 가로지르는 균열 세 곳이 0.4초 간격으로 갈라진다 → 깊이(W/S)로 비켜선다
 *     · seal(연쇄 봉인 파동): 보스를 중심으로 고리 두 개가 차례로 퍼진다 → 점프(↑/Space)로 넘는다
 *     · lane(봉인 사선)   : 내가 서 있는 깊이 줄 전체가 봉인된다 → 다른 줄(W/S)로 옮기거나 점프
 *   세 패턴 모두 예고가 1.3~1.9초라 보고 피할 수 있고, 오토도 같은 표를 읽어 회피한다.
 *   1~3스테이지는 종전 공통 표를 그대로 써서 손대지 않는다.
 *
 * 설계 원칙
 *  - 스테이지 1(기본)의 웨이브 표는 v5.5.0 까지 쓰던 값 그대로다
 *    (4 · 240/14 → 5 · 280/16 → 6 · 320/18 → 6 · 360/20). 그래서 기본 출격 흐름
 *    "바로 적 스폰 → 4웨이브 → 보스 조우"는 회귀 테스트에서 한 톨도 달라지지 않는다.
 *  - v5.8.0(2.5D): 스폰은 좌·우 양방향을 번갈아 쓰고, 각 구역의 마지막 웨이브는
 *    `dual: true` 로 좌·우에서 동시에 들어온다(수치는 그대로).
 *  - 구역은 그 4웨이브를 2+2로 나눠 이름만 붙인 것이므로 판정·수치는 그대로다.
 *  - 스테이지 2는 같은 전장을 더 강한 정예 웨이브로 다시 도는 결전 모드다.
 *    (새 배경을 만들지 않고 배경 색온도·지역명·보스 체력으로 결전의 공기를 낸다)
 */
(function () {
  const STAGES = [
    {
      key: 'gate',
      order: 1,
      name: '성문 외곽 수비전',
      short: '성문 외곽',
      en: 'GATE OUTSKIRTS',
      tag: '척후대를 밀어내고 성문 앞을 지켜라',
      area: '폐허의 거리',
      bossArea: '폐허의 왕좌',
      bossName: '그림자 군주 아르카논',
      bossTitle: '그림자 군주 아르카논',
      bossHp: 24000,
      timeLimit: 60,
      bossTime: 180,
      bgTint: 0xffffff,            // 기본(푸른 밤) 그대로
      accent: 0x9fd0ff,
      look: 'gate',
      reward: { name: '성문의 파편', count: 1 },
      zones: [
        {
          name: '1구역 · 척후대 돌파',
          short: '1구역',
          waves: [
            { count: 4, hp: 240, atk: 14 },
            { count: 5, hp: 280, atk: 16, dual: true },   // 구역 마지막 웨이브는 좌·우 동시 진입
          ],
        },
        {
          name: '2구역 · 정예 웨이브',
          short: '2구역',
          waves: [
            { count: 6, hp: 320, atk: 18, elite: 1 },
            { count: 6, hp: 360, atk: 20, elite: 2, dual: true },
          ],
        },
      ],
    },
    {
      key: 'frontline',
      order: 2,
      name: '최전선 결전',
      short: '최전선',
      en: 'THE FRONTLINE',
      tag: '아르카논이 직접 나선다. 정예만 남았다',
      area: '최전선 황야',
      bossArea: '아르카논의 진지',
      bossName: '그림자 군주 아르카논 · 결전',
      bossTitle: '그림자 군주 아르카논 · 결전',
      bossHp: 32000,
      timeLimit: 70,
      bossTime: 210,
      bgTint: 0xffb08a,            // 노을·핏빛으로 물든 결전의 전장
      accent: 0xffc247,
      look: 'frontline',
      reward: { name: '결전의 증표', count: 2 },
      zones: [
        {
          name: '1구역 · 정예 선봉',
          short: '1구역',
          waves: [
            { count: 5, hp: 330, atk: 20, elite: 1 },
            { count: 6, hp: 380, atk: 22, elite: 2, dual: true },
          ],
        },
        {
          name: '2구역 · 결전의 문턱',
          short: '2구역',
          waves: [
            { count: 7, hp: 430, atk: 24, elite: 3 },
            { count: 6, hp: 470, atk: 26, elite: 3, dual: true },
          ],
        },
      ],
    },
    {
      key: 'citadel',
      order: 3,
      name: '그림자 성채',
      short: '성채',
      en: 'SHADOW CITADEL',
      tag: '성채 가장 깊은 곳. 아르카논의 본체가 기다린다',
      area: '성채 회랑',
      bossArea: '어둠의 왕좌',
      bossName: '그림자 군주 아르카논 · 본체',
      bossTitle: '아르카논 · 어둠의 본체',
      bossHp: 40000,
      timeLimit: 78,
      bossTime: 240,
      bgTint: 0x8f7dff,            // 자줏빛 어둠 — 성채의 공기
      accent: 0xc9a8ff,
      look: 'citadel',
      reward: { name: '성채의 봉인 조각', count: 3 },
      zones: [
        {
          name: '1구역 · 성채 외벽',
          short: '1구역',
          waves: [
            { count: 6, hp: 470, atk: 27, elite: 2 },
            { count: 7, hp: 520, atk: 29, elite: 3, dual: true },
          ],
        },
        {
          name: '2구역 · 어둠의 회랑',
          short: '2구역',
          waves: [
            { count: 7, hp: 580, atk: 31, elite: 4 },
            { count: 8, hp: 640, atk: 34, elite: 4, dual: true },
          ],
        },
      ],
    },
    {
      key: 'sanctum',
      order: 4,
      name: '성문 최심부',
      short: '최심부',
      en: 'INNER SANCTUM',
      tag: '성문의 심장. 마지막 봉인이 여기서 뛰고 있다',
      area: '심연의 계단',
      bossArea: '봉인의 심장부',
      bossName: '그림자 군주 아르카논 · 심연',
      bossTitle: '아르카논 · 심연의 형상',
      bossHp: 50000,
      timeLimit: 94,
      bossTime: 270,
      bgTint: 0x86e8ff,            // 차가운 심연빛 — 성채의 자줏빛과 구분되는 최심부의 공기
      accent: 0xa8f6ff,
      look: 'sanctum',
      reward: { name: '심연의 성문 인장', count: 4 },
      bossPhases: null,            // 아래 SANCTUM_PHASES — 정의 뒤에서 붙인다
      ending: {
        key: 'sanctum-clear',
        stamp: '최종 클리어 · 성문의 수호자',
        title: 'EPILOGUE · 성문은 다시 빛난다',
        sub: '4스테이지 · 성문 최심부',
        footer: '성문 최심부의 봉인이 다시 뛰기 시작했습니다 · 대기실에서 동료를 만나 보세요',
        lines: [
          { who: '아르카논', text: '…여기까지인가. 성문은 끝내 무너지지 않는군.' },
          { who: '카엘', text: '무너뜨리려면 내 검부터 넘어야 해. 이번엔 넘지 못했잖아.' },
          { who: '리아', text: '카엘, 끝났어. 문도, 우리도 무사해. 이제 돌아가자. 오늘 일은 내가 적어 둘게.' },
        ],
      },
      zones: [
        {
          name: '1구역 · 심연의 계단',
          short: '1구역',
          waves: [
            { count: 8, hp: 660, atk: 35, elite: 4 },
            { count: 8, hp: 720, atk: 37, elite: 5, dual: true },
          ],
        },
        {
          name: '2구역 · 봉인의 심장',
          short: '2구역',
          waves: [
            { count: 7, hp: 780, atk: 40, elite: 4 },
            { count: 7, hp: 840, atk: 43, elite: 4, dual: true },
          ],
        },
      ],
    },
  ];

  /* 스테이지 하나를 전투가 쓰는 평평한 웨이브 목록 + 구역 경계로 펼친다.
     waves[i] = { count, hp, atk, zone }   zones[z] = { name, short, from, to } */
  G.buildStageWaves = function (stage) {
    const st = stage || STAGES[0];
    const waves = [];
    const zones = [];
    (st.zones || []).forEach((z, zi) => {
      const from = waves.length;
      (z.waves || []).forEach((w) => waves.push({
        count: w.count, hp: w.hp, atk: w.atk, elite: w.elite || 0, dual: !!w.dual, zone: zi,
      }));
      zones.push({ name: z.name, short: z.short, from, to: waves.length });
    });
    return { waves, zones };
  };

  /* ---- 보스 아르카논 2페이즈 (Step 9-2) ----------------------------------
   * HP 비율이 `min` 이상이면 그 페이즈. 1스테이지(24000)·2스테이지(32000) 보스가
   * 같은 표를 쓴다 — 스테이지별 체력·피해·시간은 STAGES 쪽에서 이미 다르다.
   *   atk   : 다음 공격까지 대기(최소, 최대) — 낮을수록 자주 친다
   *   tele  : 바닥 예고 시간 배율 (낮을수록 회피가 빡빡하다)
   *   dmg   : 피해 배율       radius: 장판·충격파 범위 배율
   *   pool  : 쓰는 패턴        adds: 'summon' 소환수 수    chain: 이어 치기 확률
   * 1페이즈는 v5.9.0 까지의 보스 리듬(예고 배율 1.0 · 간격 1.55~2.3초 · 4패턴)을
   * 그대로 두고, 2페이즈에서 간격·예고·피해를 조이고 연속(chain)과 combo 를 더한다.
   * 즉사 방지는 피해 배율 1.12 로 묶어 두고, 예고는 0.86배까지만 줄인다.
   * Step 30 — 2페이즈에 발구르기(stomp) 지진파를 더한다(황동 파도가 좌우로 퍼지고, 점프로 넘는다).
   * ---------------------------------------------------------------------- */
  const BOSS_PHASES = [
    {
      key: 'P1', label: '1페이즈', min: 0.51,
      atk: [2.30, 1.55], tele: 1.0, dmg: 1.0, radius: 1.0,
      pool: ['slam', 'line', 'multi', 'perfect'], adds: 2, chain: 0,
      cut: null,
    },
    {
      key: 'P2', label: '2페이즈', min: 0.0,
      atk: [1.80, 1.15], tele: 0.86, dmg: 1.12, radius: 1.06,
      pool: ['slam', 'line', 'multi', 'stomp', 'combo', 'perfect', 'summon'], adds: 3, chain: 0.28,
      cut: {
        move: '2페이즈 · 어둠의 침식',
        en: 'PHASE 2',
        line: '제법 버티는군. 그럼 이제 성문의 빛부터 꺼 볼까.',
      },
    },
  ];

  /* ---- 4스테이지(성문 최심부) 전용 3페이즈 (Step 18) ----------------------
   * 공통 표와 같은 형식이라 전투·HUD·검증이 같은 방식으로 읽는다.
   *   · P1 100~57% : 심연 균열(rift)이 처음 등장하는 견제 구간
   *   · P2  56~23% : 봉인 파동(seal)·봉인 사선(lane)이 더해지고 간격이 조여든다
   *   · P3  22~ 0% : 심연이 완전히 열린 최후 구간 — 예고는 그대로 두고 연격·소환만 늘린다
   * 피해는 1.0 → 1.08 → 1.14, 예고는 1.0 → 0.94 → 0.90 배까지만 줄인다(즉사 방지).
   * 보스 체력 50,000 기준 한 페이즈가 15~30초 남짓이라 세 번의 전환을 다 볼 수 있다.
   * ---------------------------------------------------------------------- */
  const SANCTUM_PHASES = [
    {
      key: 'P1', label: '1페이즈', min: 0.57,
      atk: [2.15, 1.50], tele: 1.0, dmg: 1.0, radius: 1.0,
      pool: ['slam', 'rift', 'line', 'lane', 'multi'], adds: 2, chain: 0,
      cut: null, aura: 0x2fe0ff,
    },
    {
      key: 'P2', label: '2페이즈', min: 0.23,
      atk: [1.80, 1.18], tele: 0.94, dmg: 1.08, radius: 1.04,
      pool: ['rift', 'seal', 'lane', 'slam', 'multi', 'combo', 'perfect', 'summon'], adds: 3, chain: 0.22,
      cut: {
        move: '2페이즈 · 심연 개안',
        en: 'PHASE 2',
        tone: 'abyss',
        line: '성문을 지킨다고? 좋아. 네가 뭘 지키고 있는지, 직접 보여 주지.',
      },
      aura: 0x35e8ff,
    },
    {
      key: 'P3', label: '3페이즈', min: 0.0,
      atk: [1.50, 0.98], tele: 0.90, dmg: 1.14, radius: 1.08,
      pool: ['rift', 'seal', 'lane', 'multi', 'combo', 'perfect', 'summon'], adds: 4, chain: 0.30,
      cut: {
        move: '3페이즈 · 최후의 봉인',
        en: 'PHASE 3',
        tone: 'abyss',
        line: '더는 물러서지 않는다. 이 심연이 나를 삼켜도, 이 문은 오늘 내 것이 된다.',
      },
      aura: 0x7df6ff,
    },
  ];

  /* 스테이지에 전용 페이즈 표가 있으면 그것을, 없으면 공통 표를 쓴다 */
  G.bossPhasesFor = function (stage) {
    return (stage && stage.bossPhases) || BOSS_PHASES;
  };

  /* HP 비율 → 페이즈 번호 (phases 를 주면 그 표 기준) */
  G.bossPhaseAt = function (ratio, phases) {
    const P = phases || BOSS_PHASES;
    let idx = 0;
    for (let i = 1; i < P.length; i++) if (ratio < P[i - 1].min) idx = i;
    return idx;
  };

  G.BOSS_PHASES = BOSS_PHASES;
  G.SANCTUM_PHASES = SANCTUM_PHASES;
  STAGES[3].bossPhases = SANCTUM_PHASES;

  G.stageByKey = function (key) {
    for (let i = 0; i < STAGES.length; i++) if (STAGES[i].key === key) return STAGES[i];
    return STAGES[0];
  };

  /* 스테이지 난이도 요약 — 로비 카드·검증이 같은 숫자를 본다 */
  G.stageLoad = function (stage) {
    const st = stage || STAGES[0];
    const built = G.buildStageWaves(st);
    let enemies = 0, hp = 0, elite = 0;
    built.waves.forEach((w) => { enemies += w.count; hp += w.hp * w.count; elite += w.elite; });
    return {
      key: st.key, order: st.order, zones: built.zones.length, waves: built.waves.length,
      enemies, hp, elite, eliteRatio: enemies ? +(elite / enemies).toFixed(4) : 0,
      bossHp: st.bossHp, bossTime: st.bossTime, timeLimit: st.timeLimit,
      reward: st.reward || null,
    };
  };

  G.STAGES = STAGES;
})();
