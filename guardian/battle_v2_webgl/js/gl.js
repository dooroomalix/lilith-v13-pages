/* gl.js — 《마지막 성문의 수호자》 2D WebGL 포트 · 렌더러
 *
 * PixiJS 없이 WebGL2 로 직접 그린다. DOM UI 없음 — HUD·텍스트·컷인·결과판까지
 * 모두 이 캔버스(WebGL) 안에서 그린다.
 *   · 스프라이트 배치 (텍스처 아틀라스 없이 텍스처별 배치, normal/add 합성)
 *   · 가중치 메쉬(리그) 그리기 — 정점(pos)을 매 프레임 VBO 로 올려 GPU 가 그림
 *   · 절차 텍스처(글로우·링·검기 호·빔·돔·안개·바) + 캔버스 → 텍스처 글리프(Text2D)
 */
(function () {
  const G = window.G = window.G || {};
  const W = 1280, H = 720;

  /* ---------------- 3x3 affine helpers (column-major arrays for WebGL) ---------------- */
  function mulAff(m, n) { // returns m ∘ n  (apply n first, then m)
    // m = [a,b,0, c,d,0, e,f,1] (col-major: m[0]=a,m[1]=b,m[3]=c,m[4]=d,m[6]=e,m[7]=f)
    const a = m[0] * n[0] + m[3] * n[1];
    const b = m[1] * n[0] + m[4] * n[1];
    const c = m[0] * n[3] + m[3] * n[4];
    const d = m[1] * n[3] + m[4] * n[4];
    const e = m[0] * n[6] + m[3] * n[7] + m[6];
    const f = m[1] * n[6] + m[4] * n[7] + m[7];
    return [a, b, 0, c, d, 0, e, f, 1];
  }

  class GL2 {
    constructor(canvas, opts = {}) {
      this.canvas = canvas;
      const attrs = {
        alpha: false, antialias: true, depth: false, stencil: false,
        premultipliedAlpha: false, preserveDrawingBuffer: !!opts.preserve,
        powerPreference: 'high-performance',
      };
      const gl = canvas.getContext('webgl2', attrs);
      if (!gl) throw new Error('WebGL2 unavailable');
      this.gl = gl;
      this.tex = {};          // name -> {tex, w, h, img}
      this.projUI = null;
      this.projWorld = null;
      this.curProj = null;
      this.curProjName = '';
      this.curTex = null;
      this.curAdd = false;
      this.quadCount = 0;
      this.batchQuads = 0;
      this.drawCalls = 0;
      this.verts = new Float32Array(10 * 4 * 2048);   // 2048 quads per batch (10 floats/vertex)
      this.MAXQ = 2048;
      this._n = 0;

      this._initPrograms();
      this._initBuffers();
      this._initProcedural();
      this._initMeshQuad();
      this.textRenderer = new Text2D(this);
    }

    _initPrograms() {
      const gl = this.gl;
      const compile = (type, src) => {
        const s = gl.createShader(type);
        gl.shaderSource(s, src); gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('shader: ' + gl.getShaderInfoLog(s) + '\n' + src);
        return s;
      };
      const link = (vs, fs) => {
        const p = gl.createProgram();
        gl.attachShader(p, compile(gl.VERTEX_SHADER, vs));
        gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fs));
        gl.linkProgram(p);
        if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('link: ' + gl.getProgramInfoLog(p));
        return p;
      };

      /* --- sprite batch --- */
      const sprVS = `#version 300 es
precision highp float;
layout(location=0) in vec2 aPos;
layout(location=1) in vec2 aUV;
layout(location=2) in vec4 aColor;
layout(location=3) in float aFlash;
uniform mat3 uProj;
out vec2 vUV; out vec4 vColor; out float vFlash;
void main() {
  vec3 p = uProj * vec3(aPos, 1.0);
  gl_Position = vec4(p.xy, 0.0, 1.0);
  vUV = aUV; vColor = aColor; vFlash = aFlash;
}`;
      const sprFS = `#version 300 es
precision highp float;
uniform sampler2D uTex;
in vec2 vUV; in vec4 vColor; in float vFlash;
out vec4 outColor;
void main() {
  vec4 t = texture(uTex, vUV);
  float a = t.a * vColor.a;
  if (a < 0.003) discard;
  vec3 c = t.rgb * vColor.rgb;
  c = mix(c, vec3(1.0), clamp(vFlash, 0.0, 1.0));
  outColor = vec4(c * a, a);
}`;
      this.pSpr = link(sprVS, sprFS);
      this.uSpr = {
        proj: gl.getUniformLocation(this.pSpr, 'uProj'),
        tex: gl.getUniformLocation(this.pSpr, 'uTex'),
      };

      /* --- skinned mesh --- */
      const meshVS = `#version 300 es
precision highp float;
layout(location=0) in vec2 aPos;
layout(location=1) in vec2 aUV;
uniform mat3 uProj;
uniform mat3 uModel;
out vec2 vUV;
void main() {
  vec3 m = uModel * vec3(aPos, 1.0);
  vec3 p = uProj * vec3(m.xy, 1.0);
  gl_Position = vec4(p.xy, 0.0, 1.0);
  vUV = aUV;
}`;
      const meshFS = `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform vec4 uTint;
uniform vec3 uFlashCol;
uniform float uFlash;
in vec2 vUV;
out vec4 outColor;
void main() {
  vec4 t = texture(uTex, vUV);
  float a = t.a * uTint.a;
  if (a < 0.004) discard;
  vec3 c = t.rgb * uTint.rgb;
  c = mix(c, uFlashCol, clamp(uFlash, 0.0, 1.0) * 0.82);
  outColor = vec4(c * a, a);
}`;
      this.pMesh = link(meshVS, meshFS);

      /* --- slash arc (검기 호: 각도 벌림·두께를 유니폼으로 정확히) --- */
      const arcVS = `#version 300 es
precision highp float;
layout(location=0) in vec2 aPos;
layout(location=1) in vec2 aUV;
uniform mat3 uProj;
uniform mat3 uQuad;
out vec2 vP;
void main() {
  vec3 w = uQuad * vec3(aPos, 1.0);
  vec3 p = uProj * vec3(w.xy, 1.0);
  gl_Position = vec4(p.xy, 0.0, 1.0);
  vP = (aUV - 0.5) * 2.0;
}`;
      const arcFS = `#version 300 es
precision highp float;
uniform float uSpread;
uniform float uThick;
uniform float uFlip;
uniform vec4 uColor;
in vec2 vP;
out vec4 outColor;
void main() {
  vec2 p = vP; p.y *= uFlip;
  float r = length(p);
  float th = atan(p.y, p.x);
  float tt = clamp(th / max(uSpread, 0.02), -1.0, 1.0);
  float taper = pow(max(0.0, cos(tt * 1.5707963)), 0.75) * step(abs(th), uSpread + 0.05);
  float rr = r - 0.70;
  float a = exp(-pow(rr / uThick, 2.0)) * taper;
  a = min(1.0, a) * uColor.a;
  if (a < 0.004) discard;
  outColor = vec4(uColor.rgb * a, a);
}`;
      this.pArc = link(arcVS, arcFS);
      this.uArc = {
        proj: gl.getUniformLocation(this.pArc, 'uProj'),
        quad: gl.getUniformLocation(this.pArc, 'uQuad'),
        spread: gl.getUniformLocation(this.pArc, 'uSpread'),
        thick: gl.getUniformLocation(this.pArc, 'uThick'),
        flip: gl.getUniformLocation(this.pArc, 'uFlip'),
        color: gl.getUniformLocation(this.pArc, 'uColor'),
      };

      this.uMesh = {
        proj: gl.getUniformLocation(this.pMesh, 'uProj'),
        model: gl.getUniformLocation(this.pMesh, 'uModel'),
        tex: gl.getUniformLocation(this.pMesh, 'uTex'),
        tint: gl.getUniformLocation(this.pMesh, 'uTint'),
        flashCol: gl.getUniformLocation(this.pMesh, 'uFlashCol'),
        flash: gl.getUniformLocation(this.pMesh, 'uFlash'),
      };
    }

    _initBuffers() {
      const gl = this.gl;
      const idx = new Uint16Array(this.MAXQ * 6);
      for (let i = 0; i < this.MAXQ; i++) {
        const o = i * 6, v = i * 4;
        idx[o] = v; idx[o + 1] = v + 1; idx[o + 2] = v + 2;
        idx[o + 3] = v + 2; idx[o + 4] = v + 1; idx[o + 5] = v + 3;
      }
      this.quadIBO = gl.createBuffer();
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.quadIBO);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
      this.quadVBO = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, this.quadVBO);
      gl.bufferData(gl.ARRAY_BUFFER, this.verts.byteLength, gl.DYNAMIC_DRAW);
      this.unitQuadVBO = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, this.unitQuadVBO);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([
        0, 0, 0, 0, 1, 0, 1, 0, 0, 1, 0, 1, 1, 1, 1, 1,
      ]), gl.STATIC_DRAW); // [x,y,u,v] per vertex
      gl.bindBuffer(gl.ARRAY_BUFFER, null);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, null);
    }

    /* ---------------- textures ---------------- */
    makeTex(source, opts = {}) {
      const gl = this.gl;
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      if (opts.mip) {
        gl.generateMipmap(gl.TEXTURE_2D);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      }
      const w = source.width || source.videoWidth || 0;
      const h = source.height || source.videoHeight || 0;
      return { tex: t, w, h };
    }

    registerTex(name, gltex) { this.tex[name] = gltex; return gltex; }
    getTex(name) { return this.tex[name]; }

    _procCanvas(w, h) {
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      return c;
    }

    _initProcedural() {
      const def = (this.tex = {});
      const add = (name, canvas, opts) => { def[name] = this.makeTex(canvas, opts || {}); def[name].name = name; };

      // white
      { const c = this._procCanvas(4, 4); const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 4, 4); add('white', c); }
      // glow (soft radial)
      {
        const c = this._procCanvas(128, 128), x = c.getContext('2d');
        const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
        g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.25, 'rgba(255,255,255,0.72)');
        g.addColorStop(0.55, 'rgba(255,255,255,0.26)'); g.addColorStop(1, 'rgba(255,255,255,0)');
        x.fillStyle = g; x.fillRect(0, 0, 128, 128); add('glow', c);
      }
      // dot (solid circle, AA)
      {
        const c = this._procCanvas(64, 64), x = c.getContext('2d');
        x.fillStyle = '#fff'; x.beginPath(); x.arc(32, 32, 30, 0, Math.PI * 2); x.fill(); add('dot', c);
      }
      // ring (soft band at r=0.88)
      {
        const n = 256, c = this._procCanvas(n, n), x = c.getContext('2d');
        const img = x.createImageData(n, n), d = img.data;
        for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
          const dx = (i + 0.5) / n * 2 - 1, dy = (j + 0.5) / n * 2 - 1;
          const r = Math.hypot(dx, dy);
          const band = Math.exp(-Math.pow((r - 0.88) / 0.035, 2));
          const a = Math.min(1, band) * (r < 0.97 ? 1 : 0);
          const o = (j * n + i) * 4; d[o] = d[o + 1] = d[o + 2] = 255; d[o + 3] = Math.round(a * 255);
        }
        x.putImageData(img, 0, 0); add('ring', c);
      }
      // arc (검기 호) — +X 방향 중심, ±SPREAD/2, 반지름 0.70(반폭 기준), 두께 가우시안
      {
        const n = 512, SPREAD = 2.05, R0 = 0.70, TH = 0.085;
        const c = this._procCanvas(n, n), x = c.getContext('2d');
        const img = x.createImageData(n, n), d = img.data;
        for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
          const dx = (i + 0.5) / n * 2 - 1, dy = (j + 0.5) / n * 2 - 1;
          const r = Math.hypot(dx, dy), th = Math.atan2(dy, dx);
          let a = 0;
          if (Math.abs(th) < SPREAD / 2 + 0.05) {
            const tt = Math.max(-1, Math.min(1, th / (SPREAD / 2)));
            const taper = Math.pow(Math.cos(tt * Math.PI / 2), 0.75);
            // 끝으로 갈수록 살짝 얇고, 바깥 가장자리가 더 날카롭다
            const rr = r - (R0 + 0.035 * tt);
            const sig = TH * (0.75 + 0.25 * (1 - Math.abs(tt)));
            const prof = Math.exp(-Math.pow(rr / sig, 2));
            a = prof * taper;
          }
          const o = (j * n + i) * 4; d[o] = d[o + 1] = d[o + 2] = 255; d[o + 3] = Math.round(Math.min(1, a) * 255);
        }
        x.putImageData(img, 0, 0); add('arc', c);
      }
      // vertical gradient (white top alpha 1 → bottom 0)
      {
        const c = this._procCanvas(8, 256), x = c.getContext('2d');
        const g = x.createLinearGradient(0, 0, 0, 256);
        g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(1, 'rgba(255,255,255,0)');
        x.fillStyle = g; x.fillRect(0, 0, 8, 256); add('gradV', c);
      }
      // beam (수직 광선: 가로 가우시안 × 세로 페이드)
      {
        const n = 128, m = 256, c = this._procCanvas(n, m), x = c.getContext('2d');
        const img = x.createImageData(n, m), d = img.data;
        for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) {
          const u = (i + 0.5) / n * 2 - 1, v = (j + 0.5) / m;
          const hz = Math.exp(-Math.pow(u / 0.42, 2));
          const vt = Math.pow(1 - v, 1.1) * Math.min(1, v * 14);
          const o = (j * n + i) * 4; d[o] = d[o + 1] = d[o + 2] = 255; d[o + 3] = Math.round(Math.min(1, hz * vt) * 255);
        }
        x.putImageData(img, 0, 0); add('beam', c);
      }
      // pillar (궁극 빛기둥: 세로로 밝은 기둥, 위·아래 페이드)
      {
        const n = 64, m = 256, c = this._procCanvas(n, m), x = c.getContext('2d');
        const img = x.createImageData(n, m), d = img.data;
        for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) {
          const u = (i + 0.5) / n * 2 - 1, v = (j + 0.5) / m;
          const hz = Math.exp(-Math.pow(u / 0.55, 2)) * (1 - Math.pow(Math.abs(u), 2.2));
          const vt = Math.pow(1 - v, 0.6) * Math.min(1, v * 10);
          const o = (j * n + i) * 4; d[o] = d[o + 1] = d[o + 2] = 255; d[o + 3] = Math.round(Math.min(1, hz * vt) * 255);
        }
        x.putImageData(img, 0, 0); add('pillar', c);
      }
      // dome (반구: 위쪽 반원, 림 강조)
      {
        const n = 256, c = this._procCanvas(n, n), x = c.getContext('2d');
        const img = x.createImageData(n, n), d = img.data;
        for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
          const dx = (i + 0.5) / n * 2 - 1;
          const dy = ((j + 0.5) / n * 2 - 1); // -1 top .. +1 bottom ; 반구는 위쪽 절반 (dy<=0)
          const r = Math.hypot(dx, dy);
          let a = 0;
          if (dy <= 0.02 && r < 1) {
            const inside = Math.min(1, Math.max(0, (1 - r) / 0.08));
            const rim = Math.exp(-Math.pow((r - 0.94) / 0.05, 2));
            const core = Math.max(0, 1 - r) * 0.35;
            a = Math.min(1, inside * (0.30 + 0.7 * core) + rim * 0.9) * Math.min(1, Math.max(0, (0.02 - dy) / 0.05 + 0.4));
            // 바닥(y=0) 근처는 페이드
            a *= Math.min(1, Math.max(0, (0.03 - dy) / 0.12));
          }
          const o = (j * n + i) * 4; d[o] = d[o + 1] = d[o + 2] = 255; d[o + 3] = Math.round(Math.min(1, a) * 255);
        }
        x.putImageData(img, 0, 0); add('dome', c);
      }
      // mist (안개: 부드러운 얼룩)
      {
        const n = 256, c = this._procCanvas(n, n), x = c.getContext('2d');
        x.fillStyle = 'rgba(0,0,0,0)'; x.fillRect(0, 0, n, n);
        for (let k = 0; k < 26; k++) {
          const px = 40 + Math.random() * (n - 80), py = 70 + Math.random() * (n - 140);
          const rad = 26 + Math.random() * 46;
          const g = x.createRadialGradient(px, py, 0, px, py, rad);
          g.addColorStop(0, 'rgba(255,255,255,0.20)'); g.addColorStop(1, 'rgba(255,255,255,0)');
          x.fillStyle = g; x.fillRect(px - rad, py - rad, rad * 2, rad * 2);
        }
        // 가장자리 페이드
        const img = x.getImageData(0, 0, n, n), d = img.data;
        for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
          const u = (i + 0.5) / n * 2 - 1, v = (j + 0.5) / n * 2 - 1;
          const f = Math.max(0, 1 - Math.max(Math.abs(u), Math.abs(v)));
          const o = (j * n + i) * 4; d[o + 3] = Math.round(d[o + 3] * Math.min(1, f * 3.2));
        }
        x.putImageData(img, 0, 0); add('mist', c);
      }
      // vignette
      {
        const n = 256, c = this._procCanvas(n, n), x = c.getContext('2d');
        const img = x.createImageData(n, n), d = img.data;
        for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
          const u = (i + 0.5) / n * 2 - 1, v = (j + 0.5) / n * 2 - 1;
          const r = Math.hypot(u * 0.92, v * 0.92);
          const a = Math.min(1, Math.max(0, (r - 0.62) / 0.5)) * 0.82;
          const o = (j * n + i) * 4; d[o] = d[o + 1] = d[o + 2] = 255; d[o + 3] = Math.round(a * 255);
        }
        x.putImageData(img, 0, 0); add('vignette', c);
      }
      // bar fill (둥근 막대, 하이라이트 포함)
      {
        const w = 128, h = 32, c = this._procCanvas(w, h), x = c.getContext('2d');
        const r = 14;
        x.beginPath(); x.moveTo(r, 0); x.lineTo(w - r, 0); x.arc(w - r, r, r, -Math.PI / 2, Math.PI / 2);
        x.lineTo(r, h); x.arc(r, r, r, Math.PI / 2, Math.PI * 1.5); x.closePath();
        const g = x.createLinearGradient(0, 0, 0, h);
        g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.45, 'rgba(230,230,230,1)'); g.addColorStop(1, 'rgba(175,175,175,1)');
        x.fillStyle = g; x.fill(); add('barfill', c);
      }
      // portrait ring frame (원형 테두리)
      {
        const n = 128, c = this._procCanvas(n, n), x = c.getContext('2d');
        x.strokeStyle = '#fff'; x.lineWidth = 6; x.beginPath(); x.arc(64, 64, 56, 0, Math.PI * 2); x.stroke();
        x.lineWidth = 2; x.beginPath(); x.arc(64, 64, 49, 0, Math.PI * 2); x.stroke(); add('ringFrame', c);
      }
      // 4-point star (타격 섬광)
      {
        const n = 128, c = this._procCanvas(n, n), x = c.getContext('2d');
        const img = x.createImageData(n, n), d = img.data;
        for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
          const u = Math.abs((i + 0.5) / n * 2 - 1), v = Math.abs((j + 0.5) / n * 2 - 1);
          const a = Math.max(Math.exp(-Math.pow(u * 7, 2)) * Math.pow(1 - v, 1.5), Math.exp(-Math.pow(v * 7, 2)) * Math.pow(1 - u, 1.5))
            + Math.exp(-Math.pow(u * 1.8, 2) - Math.pow(v * 1.8, 2)) * 0.9;
          const o = (j * n + i) * 4; d[o] = d[o + 1] = d[o + 2] = 255; d[o + 3] = Math.round(Math.min(1, a) * 255);
        }
        x.putImageData(img, 0, 0); add('star4', c);
      }
      // slash streak (길게 뻗는 잔광)
      {
        const w = 128, h = 32, c = this._procCanvas(w, h), x = c.getContext('2d');
        const img = x.createImageData(w, h), d = img.data;
        for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
          const u = (i + 0.5) / w, v = (j + 0.5) / h * 2 - 1;
          const a = Math.exp(-Math.pow(v * 3.0, 2)) * Math.pow(1 - u, 1.4) * Math.min(1, u * 8);
          const o = (j * w + i) * 4; d[o] = d[o + 1] = d[o + 2] = 255; d[o + 3] = Math.round(Math.min(1, a) * 255);
        }
        x.putImageData(img, 0, 0); add('streak', c);
      }
    }

    /* ---------------- frame / projection ---------------- */
    resize(cssW, cssH, dpr) {
      const c = this.canvas;
      const w = Math.max(2, Math.round(cssW * dpr)), h = Math.max(2, Math.round(cssH * dpr));
      if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
      this.Wc = w; this.Hc = h;
      const s = Math.min(w / W, h / H);
      this.fit = { s, ox: (w - W * s) / 2, oy: (h - H * s) / 2 };
      const f = this.fit;
      // UI projection: x' = (ox + x*s) → clip
      const ax = 2 * s / w, bx = 2 * f.ox / w - 1;
      const ay = -2 * s / h, by = 1 - 2 * f.oy / h;
      this.projUI = [ax, 0, 0, 0, ay, 0, bx, by, 1];
      this.cam = { zoom: 1, fx: W / 2, fy: H / 2, panX: 0, panY: 0, shakeX: 0, shakeY: 0 };
      this._updateWorldProj();
      this.curProjName = '';
    }

    setCamera(cam) {
      Object.assign(this.cam, cam);
      this._updateWorldProj();
    }

    _updateWorldProj() {
      const f = this.fit || { s: 1, ox: 0, oy: 0, };
      const w = this.Wc || W, h = this.Hc || H;
      const s = f.s, cam = this.cam || { zoom: 1, fx: W / 2, fy: H / 2, panX: 0, panY: 0, shakeX: 0, shakeY: 0 };
      // world → logical screen: qx = zoom*(x - fx) + fx + panX + shakeX
      const z = cam.zoom;
      const tx = cam.fx * (1 - z) + cam.panX + cam.shakeX;
      const ty = cam.fy * (1 - z) + cam.panY + cam.shakeY;
      // logical screen → clip: X = ax*(z*x + tx) + bx ...
      const ax = 2 * s / w, bx = 2 * f.ox / w - 1;
      const ay = -2 * s / h, by = 1 - 2 * f.oy / h;
      this.projWorld = [ax * z, 0, 0, 0, ay * z, 0, ax * tx + bx, ay * ty + by, 1];
    }

    worldToScreen(x, y) { // logical 1280x720 screen coords (for debug)
      const c = this.cam, z = c.zoom;
      return [(x - c.fx) * z + c.fx + c.panX + c.shakeX, (y - c.fy) * z + c.fy + c.panY + c.shakeY];
    }

    /* ---------------- batch ---------------- */
    setProj(name) {
      if (this.curProjName === name) return;
      this.flush();
      this.curProjName = name;
      this.curProj = name === 'ui' ? this.projUI : this.projWorld;
    }

    _use(texName, add) {
      const t = typeof texName === 'string' ? this.tex[texName] : texName;
      if (!t) return null;
      const a = !!add;
      if (this.curTex !== t || this.curAdd !== a) { this.flush(); this.curTex = t; this.curAdd = a; }
      return t;
    }

    /* draw textured quad. (x,y) = anchor point in current projection's space.
     * o: {ax,ay,rot,w,h,flipX,flipY,tint:[r,g,b],alpha,add,flash,uv:[u0,v0,u1,v1]} */
    draw(texName, x, y, w, h, o) {
      o = o || {};
      const t = this._use(texName, o.add);
      if (!t) return;
      if (this._n >= this.MAXQ * 4) this.flush();
      const ax = o.ax == null ? 0.5 : o.ax, ay = o.ay == null ? 0.5 : o.ay;
      const rot = o.rot || 0;
      const fx = o.flipX ? -1 : 1, fy = o.flipY ? -1 : 1;
      const lx0 = -w * ax * fx, lx1 = w * (1 - ax) * fx;
      const ly0 = -h * ay * fy, ly1 = h * (1 - ay) * fy;
      const c = Math.cos(rot), s = Math.sin(rot);
      const uv = o.uv || [0, 0, 1, 1];
      const u0 = uv[0], v0 = uv[1], u1 = uv[2], v1 = uv[3];
      const tn = o.tint || [1, 1, 1];
      const al = o.alpha == null ? 1 : o.alpha;
      const fl = o.flash || 0;
      const V = this.verts; let n = this._n;
      const px = [lx0, lx1, lx0, lx1], py = [ly0, ly0, ly1, ly1];
      const uu = [u0, u1, u0, u1], vv = [v0, v0, v1, v1];
      for (let i = 0; i < 4; i++) {
        V[n++] = x + px[i] * c - py[i] * s;
        V[n++] = y + px[i] * s + py[i] * c;
        V[n++] = uu[i]; V[n++] = vv[i];
        V[n++] = tn[0]; V[n++] = tn[1]; V[n++] = tn[2]; V[n++] = al;
        V[n++] = fl; V[n++] = 0;
      }
      this._n = n;
      this.batchQuads++;
    }

    flush() {
      if (this._n === 0 || !this.curTex) { this._n = 0; return; }
      const gl = this.gl;
      gl.useProgram(this.pSpr);
      gl.uniformMatrix3fv(this.uSpr.proj, false, this.curProj || this.projUI);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.curTex.tex);
      gl.uniform1i(this.uSpr.tex, 0);
      if (this.curAdd) gl.blendFunc(gl.ONE, gl.ONE); else gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.quadVBO);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.verts.subarray(0, this._n));
      const stride = 10 * 4;
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, stride, 0);
      gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, stride, 8);
      gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.FLOAT, false, stride, 16);
      gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 1, gl.FLOAT, false, stride, 32);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.quadIBO);
      gl.drawElements(gl.TRIANGLES, (this._n / 40) * 6, gl.UNSIGNED_SHORT, 0);
      this.drawCalls++;
      this.quadCount += this._n / 40;
      this._n = 0;
    }

    /* convenience wrappers */
    rect(x, y, w, h, color, alpha, add) {
      this.draw('white', x, y, w, h, { ax: 0, ay: 0, tint: color, alpha: alpha == null ? 1 : alpha, add: !!add });
    }
    glow(cx, cy, w, h, color, alpha, add) {
      this.draw('glow', cx, cy, w, h, { tint: color, alpha: alpha == null ? 1 : alpha, add: add !== false });
    }
    ring(cx, cy, size, color, alpha, add, squashY) {
      this.draw('ring', cx, cy, size, size * (squashY || 1), { tint: color, alpha: alpha == null ? 1 : alpha, add: add !== false });
    }
    dot(cx, cy, w, h, color, alpha, add) {
      this.draw('dot', cx, cy, w, h, { tint: color, alpha: alpha == null ? 1 : alpha, add: !!add });
    }

    /* 검기 호 — (x,y) 중심, radius(px) · spread(rad 전체 벌림) · width(px 두께) · rot(rad) · flip */
    drawArc(x, y, radius, spread, width, rot, color, alpha, flip, add) {
      const gl = this.gl;
      if (!(alpha > 0.003)) return;
      this.flush();
      const half = radius / 0.70;
      const c = Math.cos(rot), s = Math.sin(rot);
      const kx = 2 * half, ky = 2 * half;
      const tx = x - (c * kx * 0.5 - s * ky * 0.5), ty = y - (s * kx * 0.5 + c * ky * 0.5);
      const quad = [c * kx, s * kx, 0, -s * ky, c * ky, 0, tx, ty, 1];
      gl.useProgram(this.pArc);
      gl.uniformMatrix3fv(this.uArc.proj, false, this.curProj || this.projWorld);
      gl.uniformMatrix3fv(this.uArc.quad, false, quad);
      gl.uniform1f(this.uArc.spread, Math.max(0.02, spread * 0.5));
      gl.uniform1f(this.uArc.thick, Math.max(0.010, (width * 0.5) / half));
      gl.uniform1f(this.uArc.flip, flip ? -1 : 1);
      gl.uniform4f(this.uArc.color, color[0], color[1], color[2], alpha);
      if (add === false) gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); else gl.blendFunc(gl.ONE, gl.ONE);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.unitQuadVBO);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 16, 0);
      gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 16, 8);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      this.drawCalls++;
      this.curTex = null;   // 다음 sprite 배치가 처음부터 다시 그리도록
    }

    /* ---------------- text (via 2D canvas → texture) ---------------- */
    text(str, x, y, st) {
      st = st || {};
      const ent = this.textRenderer.make(String(str), st);
      this.draw(ent.tex, x, y, ent.w, ent.h, {
        ax: st.align === 'left' ? 0 : st.align === 'right' ? 1 : 0.5, ay: 0.5,
        alpha: st.alpha == null ? 1 : st.alpha, add: !!st.add, rot: st.rot || 0,
      });
    }

    /* ---------------- mesh (rig) drawing ---------------- */
    _initMeshQuad() { /* unit quad VBO created in _initBuffers */ }

    ensureRig(rig) {
      if (rig._gl) return rig._gl;
      const gl = this.gl;
      const g = { posVBO: gl.createBuffer(), uvVBO: gl.createBuffer(), ibo: gl.createBuffer() };
      gl.bindBuffer(gl.ARRAY_BUFFER, g.posVBO);
      gl.bufferData(gl.ARRAY_BUFFER, rig.pos.byteLength, gl.DYNAMIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, g.uvVBO);
      gl.bufferData(gl.ARRAY_BUFFER, rig.uvs, gl.STATIC_DRAW);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, g.ibo);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, rig.indices, gl.STATIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, null);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, null);
      rig._gl = g;
      return g;
    }

    /* body matrix: root(x, y - z) + body{x,y,rot,sx,sy} */
    _bodyMat(ox, oy, b) {
      const c = Math.cos(b.rot), s = Math.sin(b.rot);
      const tx = ox + b.x, ty = oy + b.y;
      return [c * b.sx, s * b.sx, 0, -s * b.sy, c * b.sy, 0, tx, ty, 1];
    }

    /* draw skinned rig body (mesh) at world (x, y - z) */
    drawRig(rig, bodyTex, x, y, z, o) {
      o = o || {};
      const gl = this.gl;
      const g = this.ensureRig(rig);
      this.flush();
      gl.useProgram(this.pMesh);
      gl.uniformMatrix3fv(this.uMesh.proj, false, this.curProj || this.projWorld);
      const ox = x + (o.dx || 0), oy = y - (z || 0) + (o.dy || 0);
      const mat = this._bodyMat(ox, oy, rig.body);
      gl.uniformMatrix3fv(this.uMesh.model, false, mat);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, bodyTex.tex);
      gl.uniform1i(this.uMesh.tex, 0);
      const alpha = o.alpha == null ? 1 : o.alpha;
      gl.uniform4f(this.uMesh.tint, 1, 1, 1, alpha);
      const fc = rig.flash > 0 ? rig.flashColor : [1, 1, 1];
      gl.uniform3f(this.uMesh.flashCol, fc[0], fc[1], fc[2]);
      const fl = o.flash != null ? o.flash : (rig.flash > 0 ? Math.min(1, rig.flash) : 0);
      gl.uniform1f(this.uMesh.flash, fl);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.bindBuffer(gl.ARRAY_BUFFER, g.posVBO);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, rig.pos);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 8, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, g.uvVBO);
      gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 8, 0);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, g.ibo);
      gl.drawElements(gl.TRIANGLES, rig.indices.length, gl.UNSIGNED_SHORT, 0);
      this.drawCalls++;
      this.curProjName = this.curProjName || 'world';
      // weapon as sprite quad
      if (rig.weapon && o.weaponTex) {
        const wp = rig.weaponPos, w = rig.weapon;
        const bx = Math.cos(rig.body.rot), sx = Math.sin(rig.body.rot);
        const wx = wp.x * rig.body.sx, wy = wp.y * rig.body.sy;
        const px = ox + rig.body.x + (wx * bx - wy * sx);
        const py = oy + rig.body.y + (wx * sx + wy * bx);
        const dirSign = rig.body.sx < 0 ? -1 : 1;
        this.draw(o.weaponTex, px, py, w.w * Math.abs(rig.body.sx), w.h * Math.abs(rig.body.sy), {
          ax: w.pivot[0] / w.w, ay: w.pivot[1] / w.h,
          rot: rig.body.rot + dirSign * wp.rot, flipX: dirSign < 0,
          alpha, flash: fl,
        });
      }
    }

    /* draw a ghost (정점 스냅샷) — 가산 합성으로 잔상 */
    drawGhost(snap, rig, bodyTex, x, y, z, tint, alpha) {
      const gl = this.gl;
      const g = this.ensureRig(rig);
      if (!this._ghostVBO) {
        this._ghostVBO = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, this._ghostVBO);
        gl.bufferData(gl.ARRAY_BUFFER, 65536 * 2, gl.DYNAMIC_DRAW);
      }
      this.flush();
      gl.useProgram(this.pMesh);
      gl.uniformMatrix3fv(this.uMesh.proj, false, this.curProj || this.projWorld);
      const mat = this._bodyMat(x, y - (z || 0), snap.body);
      gl.uniformMatrix3fv(this.uMesh.model, false, mat);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, bodyTex.tex);
      gl.uniform1i(this.uMesh.tex, 0);
      gl.uniform4f(this.uMesh.tint, tint[0], tint[1], tint[2], alpha);
      gl.uniform3f(this.uMesh.flashCol, tint[0], tint[1], tint[2]);
      gl.uniform1f(this.uMesh.flash, 1.0);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.bindBuffer(gl.ARRAY_BUFFER, this._ghostVBO);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, snap.pos);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 8, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, g.uvVBO);
      gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 8, 0);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, g.ibo);
      gl.drawElements(gl.TRIANGLES, rig.indices.length, gl.UNSIGNED_SHORT, 0);
      this.drawCalls++;
      this.curAdd = true; // batch blend state now additive
    }

    begin() {
      const gl = this.gl;
      this.drawCalls = 0; this.quadCount = 0;
      gl.viewport(0, 0, this.Wc, this.Hc);
      gl.clearColor(0.02, 0.027, 0.05, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.enable(gl.BLEND);
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.CULL_FACE);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      this.curTex = null; this.curAdd = false; this._n = 0; this.curProjName = '';
      this.curProj = null;
    }
  }

  /* ============================= Text2D ============================= */
  class Text2D {
    constructor(glr) {
      this.glr = glr;
      this.cache = new Map();
      this.order = [];
      this.max = 700;
      this.scale = 2;
      this.measure = document.createElement('canvas').getContext('2d');
    }
    make(text, st) {
      const size = st.size || 20;
      const weight = st.weight || 700;
      const color = st.color || '#ffffff';
      const stroke = st.stroke || '';
      const sw = st.sw || 0;
      const family = st.family || G.FONT || 'sans-serif';
      const sc = this.scale;
      const key = text + '|' + size + '|' + weight + '|' + color + '|' + stroke + '|' + sw + '|' + family;
      let ent = this.cache.get(key);
      if (ent) return ent;
      const font = weight + ' ' + (size * sc) + 'px ' + family;
      const m = this.measure;
      m.font = font;
      const tw = Math.ceil(m.measureText(text).width);
      const pad = Math.ceil(sw * sc) + 6;
      const cw = Math.max(4, tw + pad * 2);
      const ch = Math.ceil(size * sc * 1.32) + pad * 2;
      const c = document.createElement('canvas');
      c.width = Math.min(4096, cw); c.height = Math.min(4096, ch);
      const x = c.getContext('2d');
      x.font = font;
      x.textBaseline = 'middle';
      x.textAlign = 'left';
      if (sw > 0) {
        x.lineJoin = 'round'; x.lineWidth = sw * sc; x.strokeStyle = stroke || '#000';
        x.strokeText(text, pad, c.height / 2);
      }
      x.fillStyle = color;
      x.fillText(text, pad, c.height / 2);
      const gltex = this.glr.makeTex(c);
      ent = { tex: gltex, w: c.width / sc, h: c.height / sc, key };
      this.cache.set(key, ent);
      this.order.push(key);
      if (this.order.length > this.max) {
        const k0 = this.order.shift();
        const old = this.cache.get(k0);
        if (old) { this.glr.gl.deleteTexture(old.tex.tex); this.cache.delete(k0); }
      }
      return ent;
    }
  }

  G.GL2 = GL2;
  G.GL_W = W; G.GL_H = H;
})();
