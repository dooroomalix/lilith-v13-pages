# 《마지막 성문의 수호자》 2D WebGL 포트 — 1단계 최소 이식 (`webgl-v0.1`)

2026-12-22 B안(현 《마지막 성문의 수호자》 핵심 루프 **2D WebGL 최소 이식**) 1단계 빌드.
라이브 본편(`projects/guardian/battle_v2_sd/` → `/guardian/battle_v2/`, `v5.35.1-build746`)은 **그대로 두고**
새 경로 `/guardian/battle_v2_webgl/` 로 병행 배포한다.

- 로컬: `cd projects/guardian/battle_v2_webgl && python3 -m http.server 8800` → `http://127.0.0.1:8800/`
- 라이브: `https://dooroomalix.github.io/lilith-v13-pages/guardian/battle_v2_webgl/`
- 버전 표기: 화면 좌하단 `2D WebGL · webgl-v0.1`, 타이틀 배지, `G.VERSION`

## 무엇이 다른가 (vs v5.35.1-build746)

| | 라이브 build746 | webgl-v0.1 (이 빌드) |
|---|---|---|
| 렌더러 | PixiJS 7 (WebGL) + HTML DOM UI | **PixiJS 0개 · 순수 WebGL2** (`js/gl.js` 자체 배치 렌더러) |
| HUD | DOM/CSS 패널 + 스프라이트 | **전부 캔버스 안**(`js/hud.js`, 체력바 틀·초상·보스 바·타이머·미니맵·버튼·배너·컷인·결과판·글자까지) |
| `index.html` | 로딩/오류/컨트롤 안내 DOM | **`<canvas id="game">` 하나 + script 태그** (안내·오류도 캔버스) |
| 검기 | 텍스처 스프라이트 | **호 셰이더**(`uSpread`·`uThick` 유니폼) — 벌림·두께를 수치로 |
| 그림자 | 스프라이트 | 프로시저 `glow` 타원, 점프 높이에 따라 축소 |
| 타격감 | feel 테이블 + 히트스톱/셰이크/펀치 | 같은 `G.FEEL` 값을 그대로 이식 + 검기·잔상·충격선·파편 |

캐릭터는 라이브와 **같은 정본 자산**을 쓴다: `assets/rig/{kael_basic,lia_basic,scout,elite,arcanon}` 의 `body.webp`·`mesh.json`·`rig.json`·`weapon.webp`,
`js/rig.js` 의 포즈 라이브러리·웨이트 메시 스키닝·발 IK·늘어남 제한, `js/mocap.js`(1·2·3타 모캡), `assets/bg_gate.webp`, `assets/ui/*`(체력바 틀·보스 바 3층·버튼·초상), `audio/*`(본편 효과음·보이스·보스 BGM).

## 조작 (불변)

`←/→·A/D` 이동 · `W/S` 깊이 · `↑·Space` 점프 · `J` 공격(3연타, 모캡 프레임) · `K` 성문의 참격(3초 연속 참격) ·
`L` 성광 폭쇄(도약→강타 · 줌인 · 1초 슬로우) · `Shift` 회피(무적·잔상) · `R` 리아 성광 협공 · `Q` 물약(3) ·
`T` 오토(수동→반격만→완전 자동) · `M` 소리 · `P/Esc` 일시정지.
포인터: 타이틀 아무 곳/Enter 출격, 오른쪽 버튼 클릭·터치, 결과판 `다시 도전(Enter)` / `타이틀(Esc)`.
기본 오토 = **반격만 수동**(라이브와 동일): 보스·적 예고를 자동으로 피하고(걷기·점프·회피) 공격은 직접.

## 구성

```
index.html          — 캔버스 1개 + 스크립트 10개
js/util.js          — G.VERSION='webgl-v0.1', 링/LANE/FEEL/COMBO_INPUT/COOP/SLASH_ARC/SHAKE/PUSHBOX 상수
js/chars.js         — 카엘·척후병·정예·보스 아르카논 수치 (본편 그대로)
js/stages.js        — 1스테이지(폐허의 거리) 4웨이브 + 보스(24,000) + 보상 '성문의 파편'
js/mocap.js         — 1·2·3타 모캡 트랙
js/rig.js           — 포즈 라이브러리 + CPU 스키닝 Rig (본편 rig.js의 포즈/스키닝 수식 이식, Pixi 의존 제거)
js/gl.js            — GL2: 스프라이트 배치(10float 정점), 메시 스키닝 프로그램, 호 셰이더, 프로시저 텍스처 20여 종, 2D 캔버스 글자 → 텍스처 LRU
js/fx.js            — FX: slash·ring·shockRing·disc·band·dome·orb·pillar·bolt·lightning·burst·impactCross·hitSpark·popText·damage·ghost·rune·telegraph·sparkBurst·debris·dust·speedLines
js/game.js          — Hero / Enemy / Boss / Game (전투 로직·카메라·오토·웨이브·보스 P1/P2·결과)
js/hud.js           — 캔버스 HUD 전부 + 터치 hit-test
js/main.js          — 부팅·입력(키보드/포인터)·오디오·루프·window.__debug 훅
assets/  audio/     — 본편 정본 자산 중 이 빌드에 필요한 부분 (bg_gate, rig 5종, 초상 5, UI 20, sfx 9·보이스·보스 BGM)
tools/verify_webgl_step1.py — Playwright 검증(64항목) + 증빙 캡처
tools/probe1.py             — 프레임 단위 연출 탐침(개발용)
tools/capture_before_live.py — 전날 라이브(build746) 비교 캡처
```

## 검증

```
LD_LIBRARY_PATH=/workspace/tools/syslibs/lib:... python3 projects/guardian/battle_v2_webgl/tools/verify_webgl_step1.py          # 로컬
LD_LIBRARY_PATH=... python3 projects/guardian/battle_v2_webgl/tools/verify_webgl_step1.py --live                                   # 라이브
```
- 결과: `projects/guardian/evidence/webgl_step1_20261222/webgl_step1_local.json` · `webgl_step1_live.json`
- 증빙: 같은 폴더 `after_01_title.png` … `after_23_auto_full.png`, `webgl_step1_qa.png`, `webgl_vs_live_before_after.png`
- 2026-12-22 로컬 **64/64 PASS** · 콘솔/페이지/HTTP/`window.__errors` **0건** · 오토(full) **4웨이브+보스 P1→P2(24,000→1,917)를 무입력으로 62초** · 1프레임 드로우콜 ~155

## 2단계 제안 (다음에 할 일)

1. **스토리·연출 확장**: 1스테이지 2구역(보스 후) · 승리 후 쇼츠용 "다음 스테이지 예고" 컷 · 컷인 연출 강화(카메라 패럴랙스·디졸브) — 쇼츠에서 매일 다른 장면을 뽑을 수 있게.
2. **캐릭터 확장**: 리아를 플레이어블(현재 협공 파트너)·스킬 2종 추가, `chars.js`의 나머지 캐릭터(아라·보른·세나) rig 이식 + 스킨.
3. **세이브·진행**: 웨이브별 최고 기록·보상 '성문의 파편' 누적(로컬 저장) → 결과판에 누적 표시.
4. **모바일 최적화**: 세로 화면 안내 캔버스 오버레이, 터치 드래그 조이스틱(현재 A/D·버튼 hold), DPR 상한 3.
5. **본편 전환 판단**: 2·3단계 완료 후 쇼츠 2주치 검증을 거쳐 `battle_v2_sd/` 라이브를 이 빌드로 교체할지 사용자 확인.
