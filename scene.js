// The 3D half of the site: a small WebGL2 renderer, the game's own teacher rig, and the three views (class, exam, school).
{
const { sin, cos, max, min, abs, PI, sqrt, exp } = Math;
const clamp = (x, a, b) => min(b, max(a, x)), lerp = (a, b, t) => a + (b - a) * t;

// ---------- matrices, column major ----------
const I = () => [1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1];
const mul = (a, b) => { const r = new Array(16); for (let c = 0; c < 4; c++) for (let i = 0; i < 4; i++) r[c*4+i] = a[i]*b[c*4] + a[4+i]*b[c*4+1] + a[8+i]*b[c*4+2] + a[12+i]*b[c*4+3]; return r; };
const chain = (...m) => m.reduce(mul);
const T = (x, y, z) => [1,0,0,0, 0,1,0,0, 0,0,1,0, x,y,z,1];
const S = s => [s,0,0,0, 0,s,0,0, 0,0,s,0, 0,0,0,1];
const RX = a => { const c = cos(a), s = sin(a); return [1,0,0,0, 0,c,s,0, 0,-s,c,0, 0,0,0,1]; };
const RY = a => { const c = cos(a), s = sin(a); return [c,0,-s,0, 0,1,0,0, s,0,c,0, 0,0,0,1]; };
const RZ = a => { const c = cos(a), s = sin(a); return [c,s,0,0, -s,c,0,0, 0,0,1,0, 0,0,0,1]; };
const sub = (a, b) => a.map((x, i) => x - b[i]), dot = (a, b) => a[0]*b[0] + a[1]*b[1] + a[2]*b[2], mulS = (a, s) => a.map(x => x * s), add = (a, b) => a.map((x, i) => x + b[i]);
const norm = a => mulS(a, 1 / (sqrt(dot(a, a)) || 1)), cross = (a, b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
const persp = (fov, asp, n, f) => { const t = 1 / Math.tan(fov / 2); return [t/asp,0,0,0, 0,t,0,0, 0,0,(f+n)/(n-f),-1, 0,0,2*f*n/(n-f),0]; };
const look = (e, at) => { const f = norm(sub(at, e)), r = norm(cross(f, [0,1,0])), u = cross(r, f); return [r[0],u[0],-f[0],0, r[1],u[1],-f[1],0, r[2],u[2],-f[2],0, -dot(r,e),-dot(u,e),dot(f,e),1]; };

// ---------- shaders ----------
const BEND = `
uniform int uDf; uniform vec4 uD; uniform vec3 uLo, uSz;
void bend(inout vec3 p, inout vec3 n){
  if(uDf==1){ float h=max(-p.y,0.0), a=min(h,0.43), b=max(h-0.43,0.0), k=smoothstep(-0.11,0.11,p.x);
    vec2 L=vec2(sin(uD.x)*a+sin(uD.x-uD.y)*b,cos(uD.x)*a+cos(uD.x-uD.y)*b), R=vec2(sin(uD.z)*a+sin(uD.z-uD.w)*b,cos(uD.z)*a+cos(uD.z-uD.w)*b);
    vec2 q=mix(L,R,k); if(h>0.0) p.y=-q.y; p.z+=q.x; }
  else if(uDf==2){ float w=1.0-smoothstep(-0.03,0.14,p.y), a=-uD.x*w, b=-uD.y*w; mat3 Y=mat3(cos(a),0,-sin(a),0,1,0,sin(a),0,cos(a)), X=mat3(1,0,0,0,cos(b),sin(b),0,-sin(b),cos(b)); p=X*(Y*p); n=X*(Y*n);
    float e=smoothstep(0.0,-0.3,p.y)*uD.z; p.z+=(p.z<0.0?-1.0:0.35)*e*(0.035+0.02*sin(uD.w+p.x*9.0)); }
}`;
const VS = `#version 300 es
layout(location=0) in vec3 aP; layout(location=1) in vec3 aN; layout(location=2) in vec3 aC; layout(location=3) in float aM;
uniform mat4 uVP, uM; out vec3 wp, wn, lp, vc; flat out float mt;${BEND}
void main(){ vec3 p=aP*uSz+uLo, n=aN; lp=p; bend(p,n); vec4 w=uM*vec4(p,1.0); wp=w.xyz; wn=mat3(uM)*n; vc=aC*aC; mt=aM; gl_Position=uVP*w; }`;
const VD = `#version 300 es
layout(location=0) in vec3 aP; uniform mat4 uVP, uM;${BEND}
void main(){ vec3 p=aP*uSz+uLo, n=vec3(0); bend(p,n); gl_Position=uVP*uM*vec4(p,1.0); }`;
const FD = `#version 300 es
precision mediump float; void main(){}`;
const FS = `#version 300 es
precision highp float; precision highp sampler2DShadow;
in vec3 wp, wn, lp, vc; flat in float mt; out vec4 o;
uniform vec3 uEye, uTo, uTd; uniform float uTk, uGlow, uFlat, uRed; uniform mat4 uSh; uniform sampler2DShadow tSh; uniform sampler2D tBoard;
float h2(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float ns(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y); }
float fb(vec2 p){ return ns(p)*0.55+ns(p*2.1+7.0)*0.3+ns(p*4.3+3.0)*0.15; }
void main(){
  int m=int(mt+0.5); vec3 c=vc, n=normalize(wn); float gl=0.05, pw=16.0, chalk=0.0;
  if(uFlat>0.5){ n=normalize(cross(dFdx(wp),dFdy(wp))); if(dot(n,uEye-wp)<0.0) n=-n; }
  if(m==16){ vec2 q=lp.y>0.3?lp.xz:vec2(atan(lp.x,-lp.z)*0.105,lp.y), b=q*78.0; float fw=max(fwidth(b.x),fwidth(b.y)); vec2 f=abs(fract(b)-0.5)*2.0; float d=smoothstep(0.62,0.5,max(f.x,f.y)), l=max(smoothstep(0.78,0.9,f.x)*step(0.5,fract(b.y*2.0)),smoothstep(0.78,0.9,f.y)*step(0.5,fract(b.x*2.0)));
    float s=mix(max(d,l*0.8),0.42,clamp(fw*1.6-0.3,0.0,1.0)); c=mix(c,vec3(0.42,0.018,0.022)*(c.r/0.6),s)*(0.86+0.2*fb(q*vec2(26,5))); }
  else if(m==14){ float a=atan(lp.x,lp.z+0.02), st=ns(vec2(a*110.0+ns(lp.xy*90.0)*2.0,lp.y*110.0)); c*=0.45+1.3*st; gl=0.22; pw=22.0; }
  else if(m==11){ c*=0.88+0.2*fb(vec2(lp.x+lp.z*0.7,lp.y+lp.z*0.4)*70.0); gl=0.14; }
  else if(m==17){ vec2 q=vec2(lp.x+lp.z*0.8,lp.y); c*=0.86+0.2*fb(vec2(q.x*13.0+q.y*2.0,q.y*4.5-q.x*3.0)); gl=0.03; }
  else if(m==15){ gl=0.9; pw=140.0; }
  else if(m==6){ gl=0.7; pw=50.0; }
  else if(m==3){ float r=fb(vec2(lp.x*1.4+lp.z*14.0,lp.y*14.0)); c*=0.65+0.55*r; gl=0.18; pw=30.0; }
  else if(m==21){ vec2 uv=vec2(lp.x/8.0+0.5,1.0-(lp.y-0.75)/2.5); chalk=texture(tBoard,uv).r; float sm=fb(lp.xy*vec2(1.1,2.6)); c*=0.75+0.7*sm; c+=vec3(0.62,0.62,0.56)*chalk; gl=0.08; pw=10.0; }
  else if(m==22){ vec2 f=abs(fract(lp.xz*1.5)-0.5); float e=step(max(f.x,f.y),0.49), k=mod(floor(lp.x*1.5)+floor(lp.z*1.5),2.0); c*=mix(0.35,0.6+0.55*k,e)*(0.8+0.3*fb(lp.xz*4.0)); gl=0.3; pw=26.0; }
  else if(m==23){ c*=0.7+0.45*fb(lp.xy*vec2(1.6,0.7))+0.12*fb(lp.xy*9.0); }
  if(m==10){ vec3 e=pow(min(c*1.6,vec3(1)),vec3(0.4545)); if(uFlat>0.5) e=mix(e,vec3(0.0706,0.102,0.2),smoothstep(0.72,1.0,length((wp.xz-vec2(-6,9))/vec2(84,54)))); o=vec4(e,1); return; }
  vec3 V=normalize(uEye-wp), r;
  if(uFlat>0.5){ // the model of the school on a table, under the moon
    vec3 L=normalize(vec3(-0.45,0.75,0.35)); float w=max(dot(n,L),0.0); r=c*(vec3(0.3,0.42,0.85)*0.3+vec3(0.5,0.66,1.0)*w*0.62); float lamp=pow(max(0.0,1.0-abs(fract(wp.x/22.0)-0.5)*2.4),2.0)*pow(max(0.0,1.0-abs(fract(wp.z/20.0+0.25)-0.5)*2.4),2.0); r+=c*vec3(1.0,0.55,0.2)*lamp*exp(-max(wp.y,0.0)*0.16)*2.2; }
  else {
    vec3 K=normalize(vec3(-0.75,0.5,0.45)); float up=n.y*0.5+0.5;
    r=c*(mix(vec3(0.05,0.045,0.04),vec3(0.1,0.13,0.17),up)*0.8+vec3(0.3,0.42,0.7)*0.3*max(dot(n,K),0.0));
    vec3 l=uTo-wp; float d=length(l); l/=d; float co=dot(-l,uTd), spot=smoothstep(0.88,0.985,co)*0.75+smoothstep(0.975,0.998,co)*0.45, sh=1.0;
    vec4 q=uSh*vec4(wp+n*0.012,1.0); vec3 s=q.xyz/q.w*0.5+0.5; if(q.w>0.0&&all(greaterThan(s.xy,vec2(0)))&&all(lessThan(s.xy,vec2(1)))){ sh=0.0; for(int x=-1;x<=1;x++) for(int y=-1;y<=1;y++) sh+=texture(tSh,vec3(s.xy+vec2(x,y)/900.0,s.z-0.0012)); sh/=9.0; }
    float at=uTk*spot*sh/(1.0+0.12*d*d); vec3 tc=vec3(1.0,0.9,0.7)*at; r+=c*tc*(max(dot(n,l),0.0)*2.6+(m==11?0.12:0.0));
    vec3 H=normalize(l+V); r+=tc*gl*pow(max(dot(n,H),0.0),pw)*1.6;
    float rim=pow(1.0-max(dot(n,V),0.0),3.0); if(m!=21&&m!=22&&m!=23) r+=rim*c*mix(vec3(0.2,0.3,0.5),vec3(1.6,0.08,0.05),uRed)*0.7; r+=c*vec3(0.5,0.02,0.015)*uRed*0.5;
    if(m==15) r+=vc*vec3(2.4,0.5,0.22)*max(uGlow-1.0,0.0);
  }
  r=r*(2.51*r+0.03)/(r*(2.43*r+0.59)+0.14); r=pow(clamp(r,0.0,1.0),vec3(0.4545)); if(uFlat>0.5) r=mix(r,vec3(0.0706,0.102,0.2),smoothstep(0.72,1.0,length((wp.xz-vec2(-6,9))/vec2(84,54)))); r+=(h2(gl_FragCoord.xy)-0.5)*0.012; o=vec4(r,1);
}`;

// ---------- packed models ----------
const bytes = s => { const b = atob(s), a = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return a.buffer; };
const cache = {};
const unpack = name => cache[name] || (cache[name] = (() => { const buf = bytes(window[name]); window[name] = null; const n = new Uint32Array(buf, 0, 1)[0]; return { buf, base: 4 + n, meta: JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n))) }; })());
const loading = {};
const load = (file, name) => loading[file] || (loading[file] = new Promise((ok, no) => { const s = document.createElement('script'); s.src = file; s.onload = () => ok(name); s.onerror = no; document.head.append(s); }));

// Slow phones get fewer pixels, step by step.
let quality = 1;
// ---------- one canvas ----------
class Stage {
  constructor(cv, alpha) {
    this.cv = cv; const gl = this.gl = cv.getContext('webgl2', { antialias: true, alpha: !!alpha, powerPreference: 'low-power' }); if (!gl) throw new Error('no webgl2');
    this.main = this.prog(VS, FS); this.depth = this.prog(VD, FD); this.mesh = {};
    this.white = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, this.white); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); this.board = this.white;
    this.sN = 1024; this.sT = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, this.sT); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, this.sN, this.sN);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE], [gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    this.sF = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, this.sF); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.sT, 0); gl.drawBuffers([gl.NONE]); gl.readBuffer(gl.NONE); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  prog(vs, fs) {
    const gl = this.gl, p = gl.createProgram(); for (const [t, s] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) { const h = gl.createShader(t); gl.shaderSource(h, s); gl.compileShader(h); if (!gl.getShaderParameter(h, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(h)); gl.attachShader(p, h); }
    gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const u = {}; for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) { const n = gl.getActiveUniform(p, i).name; u[n] = gl.getUniformLocation(p, n); } return { p, u };
  }
  vao(sets, idx, count, type, lo, d) {
    const gl = this.gl, a = gl.createVertexArray(); gl.bindVertexArray(a);
    sets.forEach((s, i) => { if (!s) return; gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, s.a, gl.STATIC_DRAW); gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, s.n, s.t, s.z, 0, 0); });
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW); gl.bindVertexArray(null); return { a, count, type, lo, d };
  }
  models(name) {
    const { buf, base, meta } = unpack(name), gl = this.gl;
    for (const k in meta) { const m = meta[k], n3 = m.n * 3;
      this.mesh[k] = this.vao([{ a: new Uint16Array(buf, base + m.p, n3), n: 3, t: gl.UNSIGNED_SHORT, z: true }, m.q === undefined ? null : { a: new Int8Array(buf, base + m.q, n3), n: 3, t: gl.BYTE, z: true }, { a: new Uint8Array(buf, base + m.c, n3), n: 3, t: gl.UNSIGNED_BYTE, z: true }, { a: new Uint8Array(buf, base + m.m, m.n), n: 1, t: gl.UNSIGNED_BYTE, z: false }],
        m.w === 4 ? new Uint32Array(buf, base + m.i, m.t) : new Uint16Array(buf, base + m.i, m.t), m.t, m.w === 4 ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT, m.lo, m.d); }
  }
  // boxes: [x0,y0,z0,x1,y1,z1,[r,g,b],material]
  boxes(name, list) {
    const P = [], N = [], C = [], M = [], X = [], gl = this.gl;
    for (const [x0, y0, z0, x1, y1, z1, c, m] of list) for (let ax = 0; ax < 3; ax++) for (const s of [0, 1]) {
      const lo = [x0, y0, z0], hi = [x1, y1, z1], u = (ax + 1) % 3, v = (ax + 2) % 3, b = P.length / 3, n = [0, 0, 0]; n[ax] = s ? 1 : -1;
      for (const [i, j] of [[0, 0], [1, 0], [1, 1], [0, 1]]) { const p = [0, 0, 0]; p[ax] = s ? hi[ax] : lo[ax]; p[u] = i ? hi[u] : lo[u]; p[v] = j ? hi[v] : lo[v]; P.push(...p); N.push(...n); C.push(...c.map(sqrt)); M.push(m); } X.push(b, b + 1, b + 2, b, b + 2, b + 3); }
    const f = a => new Float32Array(a); this.mesh[name] = this.vao([{ a: f(P), n: 3, t: gl.FLOAT }, { a: f(N), n: 3, t: gl.FLOAT }, { a: f(C), n: 3, t: gl.FLOAT }, { a: f(M), n: 1, t: gl.FLOAT }], new Uint16Array(X), X.length, gl.UNSIGNED_SHORT, [0, 0, 0], [1, 1, 1]);
  }
  chalkboard(src) { const gl = this.gl; if (this.board === this.white) this.board = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, this.board); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src); gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); }
  size() { const r = min(devicePixelRatio || 1, 1.75) * quality, w = max(1, Math.round(this.cv.clientWidth * r)), h = max(1, Math.round(this.cv.clientHeight * r)); if (this.cv.width !== w || this.cv.height !== h) { this.cv.width = w; this.cv.height = h; } return w / h; }
  list(pr, items) { const gl = this.gl, u = pr.u; for (const it of items) { const m = this.mesh[it.m]; if (!m) continue; gl.uniformMatrix4fv(u.uM, false, it.x); gl.uniform1i(u.uDf, it.df || 0); if (it.D) gl.uniform4fv(u.uD, it.D); gl.uniform3fv(u.uLo, m.lo); gl.uniform3fv(u.uSz, m.d); if (u.uGlow) gl.uniform1f(u.uGlow, it.g || 1); gl.bindVertexArray(m.a); gl.drawElements(gl.TRIANGLES, m.count, m.type, 0); } }
  draw(items, o) {
    const gl = this.gl; gl.enable(gl.DEPTH_TEST); let sh = I();
    if (!o.flat) { sh = mul(persp(0.95, 1, 0.35, 14), look(o.to, add(o.to, o.td))); gl.bindFramebuffer(gl.FRAMEBUFFER, this.sF); gl.viewport(0, 0, this.sN, this.sN); gl.clear(gl.DEPTH_BUFFER_BIT); gl.useProgram(this.depth.p); gl.uniformMatrix4fv(this.depth.u.uVP, false, sh); this.list(this.depth, items.filter(i => !i.own)); gl.bindFramebuffer(gl.FRAMEBUFFER, null); }
    gl.viewport(0, 0, this.cv.width, this.cv.height); gl.clearColor(...(o.sky || [0, 0, 0, 1])); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const u = this.main.u; gl.useProgram(this.main.p); gl.uniformMatrix4fv(u.uVP, false, o.vp); gl.uniform3fv(u.uEye, o.eye); gl.uniform3fv(u.uTo, o.to || [0, 0, 0]); gl.uniform3fv(u.uTd, o.td || [0, 0, -1]); gl.uniform1f(u.uTk, o.tk || 0); gl.uniform1f(u.uFlat, o.flat ? 1 : 0); gl.uniform1f(u.uRed, o.red || 0); gl.uniformMatrix4fv(u.uSh, false, sh);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.sT); gl.uniform1i(u.tSh, 0); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.board); gl.uniform1i(u.tBoard, 1); gl.activeTexture(gl.TEXTURE0);
    this.list(this.main, items.filter(i => !i.own)); const own = items.filter(i => i.own); if (own.length) { gl.clear(gl.DEPTH_BUFFER_BIT); this.list(this.main, own); }
  }
}

// ---------- the teacher, moved by the same sums as in the game ----------
const Hip = 0.93, Neck = 1.5, Size = 1.1;
const legOf = (ph, w, r) => { const up = max(0, cos(ph + 0.45)), kn = 0.04 + w * (0.1 + 0.55 * up) + r * (0.2 + 0.8 * up), th = (0.45 * w + 0.22 * r) * sin(ph) + 0.12 * r + 0.02, ft = 0.5 * (kn - th); return { th, kn, ft, d: 0.43 * cos(th) + 0.42 * cos(th - kn) + 0.08 * cos(ft) + max(0.2 * sin(ft), -0.08 * sin(ft)) }; };
function teacher(y) {
  const out = [], put = (m, x, e) => out.push(Object.assign({ m, x }, e));
  const w = y.walk, r = w * clamp(y.lean / 0.16, 0, 1), st = 1 - w, sn = sin(y.phase), hL = st * clamp(1 - y.armL * 3, 0, 1), hR = st * clamp(1 - (y.armR - 0.3) * 4, 0, 1), A = legOf(y.phase, w, r), B = legOf(y.phase + PI, w, r);
  const root = chain(T(y.x, Size * (max(A.d, B.d) - Hip) + 0.05 * r * abs(sn), y.z), RY(y.yaw), S(Size)), twist = -sn * (0.07 * w + 0.13 * r), lean = y.lean + 0.12 * r;
  const up = chain(root, T(0, Hip + 0.004 * st * sin(y.t * 1.7), 0), RX(lean), RZ(0.015 * st * sin(y.t * 0.6) + 0.025 * w * cos(y.phase)), RY(twist), T(0, -Hip, 0));
  put('torso', up); put('buttons', up); put('skirt', mul(root, T(0, Hip, 0)), { df: 1, D: [A.th, A.kn, B.th, B.kn] });
  const hy = y.headYaw - twist, hp = y.headPitch - lean, h = chain(up, T(0, Neck, 0), RY(hy), RX(hp), RZ(0.02 * st * sin(y.t * 0.8) + 0.02 * w * sin(y.phase * 0.5)));
  put('head', h); put('eyes', h, { g: 1 + (y.eyes - 1) * 0.34 }); put('cloth', h, { df: 2, D: [hy, hp, w, y.t * 2 + y.phase] });
  const tap = Math.pow(max(0, sin(y.t * 2.6)), 6) * 0.3;
  const arm = (s, u, f, fwd, side, back, elbow) => { const a = chain(up, T(s * 0.224, 1.43, -0.008), RZ(s * side), RX(-fwd)), b = chain(a, T(0, -0.285, 0), RZ(-s * back), RX(-elbow)); put(u, a); put(f, b); if (s > 0) put('ruler', b); };
  arm(-1, 'armL', 'foreL', lerp(y.armL - 0.42 * w * sn, 0.15 - 0.9 * sn, r) - 0.15 * hL, 0.07 + 0.78 * hL, 1.55 * hL, 0.3 + 0.12 * w + 1.1 * r - 0.1 * hL);
  arm(1, 'armR', 'foreR', lerp(y.armR + 0.25 * w * sn + 0.6 * r, 0.25, hR), 0.07 + 0.13 * hR, 0, lerp(0.3 + 0.1 * w + 0.6 * r, 2.2 - tap, hR));
  for (const [s, l] of [[-1, A], [1, B]]) { let a = chain(root, T(s * 0.09, Hip, 0), RY(s * 0.22 * st), RZ(s * 0.03 * st), RX(-l.th)); put('thigh', a); a = chain(a, T(0, -0.43, 0), RX(l.kn)); put('shin', a); a = chain(a, T(0, -0.42, 0), RX(l.ft - l.kn + l.th)); put('foot', a); }
  return out;
}
const calm = () => ({ x: 0, z: 0, yaw: 0, phase: 0, walk: 0, lean: 0, headYaw: 0, headPitch: 0, armR: 0, armL: 0, eyes: 1, t: 0 });
const ease = (dt, k) => 1 - exp(-dt * k);

// Runs draw(dt) only while the canvas is on the screen. Still pictures when the viewer asked for less motion.
const still = matchMedia('(prefers-reduced-motion: reduce)');
function run(cv, draw) {
  let on = false, last = 0, id = 0, slow = 0; const tick = now => { id = 0; if (!on || document.hidden) return; const gap = now - last, dt = min(0.1, gap / 1000 || 0.016); last = now; slow = clamp(slow + (gap > 34 && gap < 200 ? 1 : -1), 0, 50); if (slow === 50 && quality > 0.5) { quality *= 0.8; slow = 0; } draw(dt); if (!still.matches) id = requestAnimationFrame(tick); };
  const go = () => { if (!id && on) { last = performance.now(); id = requestAnimationFrame(tick); } };
  const io = new IntersectionObserver(e => { on = e[e.length - 1].isIntersecting; go(); }); io.observe(cv); const ro = new ResizeObserver(go); ro.observe(cv); document.addEventListener('visibilitychange', go); still.addEventListener('change', go);
  cv.addEventListener('webglcontextlost', e => { e.preventDefault(); on = false; io.disconnect(); cv.classList.remove('on'); }); return go;
}

const WALL = [0.17, 0.2, 0.17], BOARD = [0.011, 0.024, 0.019], WOOD = [0.2, 0.095, 0.035], TILE = [0.16, 0.16, 0.15];
const room = [[-9, 0, -1.75, 9, 5, -1.6, WALL, 23], [-4, 0.75, -1.6, 4, 3.25, -1.56, BOARD, 21], [-4.09, 0.66, -1.6, 4.09, 0.75, -1.47, WOOD, 3], [-4.09, 3.25, -1.6, 4.09, 3.34, -1.52, WOOD, 3], [-4.09, 0.66, -1.6, -4, 3.34, -1.52, WOOD, 3], [4, 0.66, -1.6, 4.09, 3.34, -1.52, WOOD, 3], [-9, -0.1, -1.6, 9, 0, 5, TILE, 22],
  [-1.9, 0.75, -1.52, -1.8, 0.768, -1.5, [0.7, 0.7, 0.65], 0], [0.6, 0.75, -1.53, 0.86, 0.8, -1.48, [0.06, 0.03, 0.02], 0], [1.3, 0.75, -1.51, 1.38, 0.766, -1.495, [0.6, 0.08, 0.06], 0]];

// ---------- 1. the class: your torch follows the pointer; he comes closer whenever the light is off him ----------
window.ClassRoom = async (cv, opt) => {
  const s = new Stage(cv); await load('assets/models.js', 'YM'); s.models('YM'); s.boxes('room', room); if (opt.board) s.chalkboard(opt.board());
  const y = calm(), a = { x: 0, y: 0 }, b = { x: 0, y: 0 }; let used = false, dark = 0, near = 0, step = 0, told = '', go;
  const move = e => { const r = cv.getBoundingClientRect(); a.x = clamp((e.clientX - r.left) / r.width * 2 - 1, -1, 1); a.y = clamp(1 - (e.clientY - r.top) / r.height * 2, -1, 1); used = true; go && go(); };
  opt.area.addEventListener('pointermove', move, { passive: true }); opt.area.addEventListener('pointerdown', move, { passive: true });
  const frame = dt => {
    const asp = s.size(), tall = asp < 0.95, side = opt.side(), fov = tall ? 0.82 : 0.66; y.t += dt;
    const eye = [0, 1.52, tall ? 3.7 : 3.55], home = tall ? 0 : side * min(0.95, 0.5 * asp * 0.62), pitch = tall ? -0.2 : -0.045, V = chain(RX(-pitch), T(-eye[0], -eye[1], -eye[2])), P = persp(fov, asp, 0.05, 30), vp = mul(P, V);
    const th = Math.tan(fov / 2), cp = cos(pitch), sp = sin(pitch), world = (x, yy, z) => [x, yy * cp - z * sp, yy * sp + z * cp];
    if (!used) { const hx = home, hz = eye[2]; a.x = hx / (th * asp * hz) + 0.05 * sin(y.t * 0.7); a.y = (tall ? 0.42 : 0.14) + 0.05 * sin(y.t * 0.9); }
    b.x += (a.x - b.x) * ease(dt, 9); b.y += (a.y - b.y) * ease(dt, 9); if (still.matches) { b.x = a.x; b.y = a.y; }
    const ray = norm([b.x * th * asp, b.y * th, -1]), aim = norm(world(...ray));
    // Is he in the light?
    const c = norm(sub([y.x, 1.45, y.z], eye)), lit = dot(aim, c) > 0.972; dark = lit ? 0 : dark + dt; const creep = !lit && dark > 0.7 && !still.matches && used;
    if (creep) near = min(1, near + dt * 0.3); else if (lit) near = max(0, near - dt * 0.035);
    y.z = near * (tall ? 1.25 : 1.35); y.x = home * (1 - 0.32 * near); y.walk += ((creep && near < 1 ? 1 : 0) - y.walk) * ease(dt, 8); y.phase += dt * 5.4 * y.walk; step += dt * y.walk; if (step > 0.58) { step = 0; opt.step && opt.step(near); }
    y.yaw = Math.atan2(eye[0] - y.x, eye[2] - y.z) * 0.8; y.headYaw += (clamp(b.x * 0.35 - y.yaw * 0.2, -0.5, 0.5) - y.headYaw) * ease(dt, 4); y.headPitch = -0.04 * near + 0.02 * sin(y.t * 0.5); y.eyes += ((near > 0.55 ? 5 : 1) - y.eyes) * ease(dt, 3);
    const tell = near > 0.55 ? 'close' : creep ? 'dark' : 'calm'; if (tell !== told) opt.tell && opt.tell(told = tell);
    // Your hand: x to the knuckles, z along the torch.
    const hd = norm(add(mulS(ray, 0.75), [0, 0.02, -0.4])), to = [0.9, -0.38, 0.6], hx = norm(mulS(sub(to, mulS(hd, dot(to, hd))), -1)), hy = cross(hd, hx), g = [(tall ? 0.09 : side < 0 ? 0.03 : 0.2) + b.x * 0.03, -0.142 + 0.003 * sin(y.t * 1.6) + b.y * 0.015, -0.46], ivV = chain(T(...eye), RX(pitch)), hand = mul(ivV, [...hx, 0, ...hy, 0, ...hd, 0, ...g, 1]);
    const tp = add(eye, world(...add(g, mulS(hd, 0.14)))), far = add(eye, mulS(aim, 4.4)), td = norm(sub(far, tp));
    const items = [{ m: 'room', x: I() }, ...teacher(y)]; for (const m of ['my_foreR', 'my_handR', 'my_torchM']) items.push({ m, x: hand, own: 1 });
    s.draw(items, { vp, eye, to: tp, td, tk: 1.25 * (1 - 0.35 * max(0, sin(y.t * 31)) * (near > 0.8 ? 1 : 0)), red: near > 0.55 ? (near - 0.55) * 1.3 : 0, sky: [0.03, 0.04, 0.035, 1] });
    if (!cv.classList.contains('on')) cv.classList.add('on');
  };
  go = run(cv, frame); return { redraw: () => { if (opt.board) s.chalkboard(opt.board()); go(); }, state: () => ({ near, dark, told }) };
};

// ---------- 2. the exam: he watches you answer ----------
window.Examiner = async cv => {
  const s = new Stage(cv, true); await load('assets/models.js', 'YM'); s.models('YM'); const y = calm(); let spin = 0.25, want = 0.25, mood = 'stand', until = 0, base = 'stand', red = 0, go, px = null; s.boxes('floor', [[-3, -0.06, -3, 3, 0, 3, [0.07, 0.08, 0.07], 22]]);
  cv.addEventListener('pointerdown', e => { px = e.clientX; cv.setPointerCapture(e.pointerId); }); cv.addEventListener('pointermove', e => { if (px === null) return; want += (e.clientX - px) * 0.012; px = e.clientX; go(); }); for (const n of ['pointerup', 'pointercancel']) cv.addEventListener(n, () => px = null);
  cv.addEventListener('keydown', e => { const d = { ArrowLeft: -0.35, ArrowRight: 0.35 }[e.key]; if (d) { want += d; e.preventDefault(); go(); } });
  const frame = dt => {
    const asp = s.size(), k = still.matches ? 1 : ease(dt, 7); y.t += dt; if (until && y.t > until) { until = 0; mood = base; }
    const m = { stand: [0, 0, 0, 0, 1], walk: [1, 0, 0.5, 0.15, 1], run: [1, 0.16, 1.5, 0.2, 2.5], wrong: [0, 0.14, 2.5, 0.5, 6], right: [0, 0, 0, 0, 1] }[mood];
    y.walk += (m[0] - y.walk) * k; y.lean += (m[1] - y.lean) * k; y.armR += (m[2] + (mood === 'wrong' ? 0.35 * sin(y.t * 11) : 0) - y.armR) * k; y.armL += (m[3] - y.armL) * k; y.eyes += (m[4] - y.eyes) * k; red += ((mood === 'wrong' ? 0.55 : 0) - red) * k; y.phase += dt * (y.lean > 0.1 ? 11 : 6.2) * y.walk;
    y.headPitch = mood === 'right' ? 0.16 * abs(sin(y.t * 5)) : 0; spin += (want - spin) * k; y.yaw = spin; y.headYaw = clamp(-Math.atan2(sin(spin), cos(spin)) * 0.6, -0.7, 0.7);
    const eye = [0, 1.3, max(3.75, 2.75 / min(asp, 1.2))], at = [0, 1.06, 0], vp = mul(persp(0.62, asp, 0.1, 30), look(eye, at)), to = [1.1, 2.3, 3.2];
    s.draw([{ m: 'floor', x: I() }, ...teacher(y)], { vp, eye, to, td: norm(sub([0, 1.1, 0], to)), tk: 0.95, red, sky: [0, 0, 0, 0] }); cv.classList.add('on');
  };
  go = run(cv, frame); return { mood(m, sec) { mood = m; if (sec) until = y.t + sec; else { base = m; until = 0; } go(); } };
};

// ---------- 3. the school as a model you can turn ----------
window.School = async (cv, opt) => {
  const s = new Stage(cv, true); await load('assets/school.js', 'YS'); s.models('YS'); let yaw = 0.5, wy = 0.5, tilt = 0.72, wt = 0.72, at = [-6, 0, 10], wa = at, d = 1, wd = 1, go, p = null, idle = 0;
  cv.addEventListener('pointerdown', e => { p = [e.clientX, e.clientY]; cv.setPointerCapture(e.pointerId); }); cv.addEventListener('pointermove', e => { if (!p) return; wy -= (e.clientX - p[0]) * 0.007; if (e.pointerType === 'mouse') wt = clamp(wt + (e.clientY - p[1]) * 0.004, 0.35, 1.35); p = [e.clientX, e.clientY]; idle = -6; go(); }); for (const n of ['pointerup', 'pointercancel']) cv.addEventListener(n, () => p = null);
  cv.addEventListener('keydown', e => { const k = { ArrowLeft: [-0.2, 0], ArrowRight: [0.2, 0], ArrowUp: [0, 0.12], ArrowDown: [0, -0.12] }[e.key]; if (k) { wy += k[0]; wt = clamp(wt + k[1], 0.35, 1.35); idle = -6; e.preventDefault(); go(); } });
  const frame = dt => {
    const asp = s.size(), k = still.matches ? 1 : ease(dt, 5); idle += dt; if (idle > 0 && !p && !still.matches) wy += dt * 0.045; yaw += (wy - yaw) * k; tilt += (wt - tilt) * k; at = at.map((v, i) => lerp(v, wa[i], k)); d = lerp(d, wd, k);
    const R = 135 * d * max(1, 1.45 / asp), eye = add(at, [sin(yaw) * cos(tilt) * R, sin(tilt) * R, cos(yaw) * cos(tilt) * R]), vp = mul(persp(0.62, asp, 1, 900), look(eye, at));
    s.draw([{ m: 'school', x: I() }], { flat: 1, vp, eye, sky: [0, 0, 0, 0] }); cv.classList.add('on');
    opt.pins(([x, h, z]) => { const v = [0, 1, 3].map(i => vp[i] * x + vp[4 + i] * h + vp[8 + i] * z + vp[12 + i]); return [v[0] / v[2] * 0.5 + 0.5, 0.5 - v[1] / v[2] * 0.5]; });
  };
  go = run(cv, frame); return { focus(q) { wa = q ? [q[0], 0, q[2]] : [-6, 0, 10]; wd = q ? 0.5 : 1; idle = -4; go(); } };
};
}
