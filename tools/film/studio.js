import * as THREE from "three";
import { createBurn } from "./burn.js";
import { conifer, expeditionCamp } from "./kit.js";

/**
 * The offline film renderer: a photoreal version of the site's mountain, far too heavy to
 * run live. Terrain with real detail, sun-shadowed haze (sun rays), a volumetric sea of
 * clouds, physically based sky, and many samples per frame. Units are metres, y up.
 */
export const M = 4096;
export const SIZE = 511 * 22.93;
const FLOOR = 980;

const NOISE = /* glsl */ `
float hash12(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
vec2 hash22(vec2 p){ vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973)); q+=dot(q,q.yzx+33.33); return fract((q.xx+q.yz)*q.zy)*2.-1.; }
// Gradient noise with its derivatives: (value, d/dx, d/dy)
vec3 gnoise(vec2 p){
  vec2 i=floor(p), f=p-i; vec2 u=f*f*f*(f*(f*6.-15.)+10.), du=30.*f*f*(f*(f-2.)+1.);
  vec2 ga=hash22(i), gb=hash22(i+vec2(1,0)), gc=hash22(i+vec2(0,1)), gd=hash22(i+vec2(1,1));
  float a=dot(ga,f), b=dot(gb,f-vec2(1,0)), c=dot(gc,f-vec2(0,1)), d=dot(gd,f-vec2(1,1));
  return vec3(a+u.x*(b-a)+u.y*(c-a)+u.x*u.y*(a-b-c+d),
    ga+u.x*(gb-ga)+u.y*(gc-ga)+u.x*u.y*(ga-gb-gc+gd)+du*(u.yx*(a-b-c+d)+vec2(b,c)-a));
}
vec3 hash33(vec3 p){ vec3 q=fract(p*vec3(.1031,.1030,.0973)); q+=dot(q,q.yxz+33.33); return fract((q.xxy+q.yxx)*q.zyx)*2.-1.; }
// The same in 3D: (value, gradient)
vec4 noise3(vec3 x){
  vec3 p=floor(x), w=x-p, u=w*w*w*(w*(w*6.-15.)+10.), du=30.*w*w*(w*(w-2.)+1.);
  vec3 ga=hash33(p),gb=hash33(p+vec3(1,0,0)),gc=hash33(p+vec3(0,1,0)),gd=hash33(p+vec3(1,1,0)),ge=hash33(p+vec3(0,0,1)),gf=hash33(p+vec3(1,0,1)),gg=hash33(p+vec3(0,1,1)),gh=hash33(p+1.);
  float va=dot(ga,w),vb=dot(gb,w-vec3(1,0,0)),vc=dot(gc,w-vec3(0,1,0)),vd=dot(gd,w-vec3(1,1,0)),ve=dot(ge,w-vec3(0,0,1)),vf=dot(gf,w-vec3(1,0,1)),vg=dot(gg,w-vec3(0,1,1)),vh=dot(gh,w-1.);
  float v=va+u.x*(vb-va)+u.y*(vc-va)+u.z*(ve-va)+u.x*u.y*(va-vb-vc+vd)+u.y*u.z*(va-vc-ve+vg)+u.z*u.x*(va-vb-ve+vf)+(-va+vb+vc-vd+ve-vf-vg+vh)*u.x*u.y*u.z;
  vec3 d=ga+u.x*(gb-ga)+u.y*(gc-ga)+u.z*(ge-ga)+u.x*u.y*(ga-gb-gc+gd)+u.y*u.z*(ga-gc-ge+gg)+u.z*u.x*(ga-gb-ge+gf)+(-ga+gb+gc-gd+ge-gf-gg+gh)*u.x*u.y*u.z
   +du*(vec3(vb,vc,ve)-va+u.yzx*vec3(va-vb-vc+vd,va-vc-ve+vg,va-vb-ve+vf)+u.zxy*vec3(va-vb-ve+vf,va-vb-vc+vd,va-vc-ve+vg)+u.yzx*u.zxy*(-va+vb+vc-vd+ve-vf-vg+vh));
  return vec4(v,d);
}
// Broken, bedded rock: ridged noise stretched along tilted layers. xyz = gradient, w = height (m).
vec4 crags(vec3 p,float foot,float coarse){
  vec4 sum=vec4(0); float wl=coarse, a=coarse*.17; const vec3 bed=vec3(.21,1.,-.16)*.98;
  for(int i=0;i<8;i++){ float k=1.-smoothstep(.3,.8,foot/wl); if(k<=0.) break; float st=i<3?.45:.2;
    vec3 q=p+bed*dot(p,bed)*st; q=vec3(.8*q.x+.6*q.z,q.y,-.6*q.x+.8*q.z); vec4 n=noise3(q/wl+float(i)*17.1); float r=abs(n.x); vec3 g=-sign(n.x)*n.yzw; g=vec3(.8*g.x-.6*g.z,g.y,.6*g.x+.8*g.z); g+=bed*dot(g,bed)*st;
    sum+=vec4(g/wl,.38-r)*a*k; wl*=.47; a*=.47*1.02; p+=sum.xyz*.12; }
  return sum;
}
`;

// The map repeats beyond its edges, turned and scaled per copy, so real ranges run to the
// horizon. Every edge sits at the valley floor, so the copies meet without a seam.
const FIELD = /* glsl */ `
uniform sampler2D heightMap, normalMap, skyMap, shadeMap, wayMap, nearShade; uniform mat4 nearMatrix; uniform float nearOn, carAlong;
uniform vec3 sunDir;
const float SIZE=${SIZE.toFixed(3)}, FLOOR=${FLOOR.toFixed(1)}, TEX=${(SIZE / (M - 1)).toFixed(6)};
struct Tile{ vec2 uv; vec2 turn; float scale; };
Tile tileAt(vec2 p){
  vec2 q=p/SIZE+.5, id=floor(q); vec2 f=q-id-.5; Tile t; t.scale=1.; t.turn=vec2(1,0);
  if(id!=vec2(0)){
    float r=fract(sin(dot(id,vec2(12.9898,78.233)))*43758.5453); float k=floor(r*4.);
    t.turn = k<1.?vec2(0,1): k<2.?vec2(-1,0): k<3.?vec2(0,-1):vec2(1,0);
    t.scale=.42+.38*fract(r*17.);
    f=vec2(t.turn.x*f.x+t.turn.y*f.y, -t.turn.y*f.x+t.turn.x*f.y);
  }
  t.uv=((f+.5)*float(${M - 1})+.5)/float(${M}); return t;
}
float heightAt(vec2 p){ Tile t=tileAt(p); return FLOOR+(textureLod(heightMap,t.uv,0.).r-FLOOR)*t.scale; }
// Height below which a point is in the mountains' shadow (only kept for the central map).
float shadeAt(vec2 p){ vec2 q=p/SIZE+.5; if(any(lessThan(q,vec2(0)))||any(greaterThan(q,vec2(1)))) return -1e4; return textureLod(shadeMap,q,0.).r; }
// x: metres across from the road's centre line, y: 1 on made ground (road, stop), z: metres along the road, w: 1 on concrete.
vec4 wayAt(vec2 p){ vec2 q=p/SIZE+.5; if(any(lessThan(q,vec2(0)))||any(greaterThan(q,vec2(1)))) return vec4(99,0,0,0); return textureLod(wayMap,(q*float(${M - 1})+.5)/float(${M}),0.); }
float unpackD(vec4 v){ return dot(v,vec4(1.,1./256.,1./65536.,1./16777216.)*(255./256.)); }
float objectShade(vec3 p){ if(nearOn<.5) return 1.; vec4 s=nearMatrix*vec4(p,1.); s.xyz/=s.w; if(any(lessThan(s.xy,vec2(.004)))||any(greaterThan(s.xy,vec2(.996)))||s.z>1.) return 1.;
  float l=0.; for(int j=0;j<2;j++) for(int i=0;i<2;i++) l+=step(s.z-.00025,unpackD(texture2D(nearShade,s.xy+(vec2(i,j)-.5)/4096.))); return l*.25; }
float sunAt(vec3 p,float soft){ return smoothstep(-soft,soft,p.y-shadeAt(p.xz)); }
`;

const ATMOS = /* glsl */ `
uniform vec3 sunTint; uniform float haze, hazeTop;
const float RE=6360e3, RA=6440e3; const vec3 BR=vec3(5.8e-6,13.5e-6,33.1e-6); const float BM=4e-6; const vec3 OZ=vec3(.65e-6,1.88e-6,.085e-6);
float exitAt(vec3 o,vec3 d,float r){ float b=dot(o,d),c=dot(o,o)-r*r,h=b*b-c; return h<0.?-1.:-b+sqrt(h); }
vec3 through(vec3 o,vec3 d){ // sunlight left after crossing the air from o
  float t=exitAt(o,d,RA)/8.; vec3 s=vec3(0);
  for(int i=0;i<8;i++){ float h=max(0.,length(o+d*t*(float(i)+.5))-RE); s+=vec3(exp(-h/8e3),exp(-h/1200.),max(0.,1.-abs(h-25e3)/15e3))*t; }
  return exp(-(BR*s.x+BM*1.1*s.y+OZ*s.z));
}
float hg(float c,float g){ float k=1.+g*g-2.*g*c; return (1.-g*g)/(12.566*k*sqrt(k)); }
vec3 skyAt(vec3 d,vec3 sun,float alt){
  d.y=max(d.y,.004); d=normalize(d); vec3 o=vec3(0,RE+alt,0); float t=exitAt(o,d,RA)/20.; vec3 sr=vec3(0),sm=vec3(0),tau=vec3(0);
  for(int i=0;i<20;i++){ vec3 p=o+d*t*(float(i)+.5); float h=length(p)-RE; float a=exp(-h/8e3)*t,b=exp(-h/1200.)*t; tau+=vec3(a,b,max(0.,1.-abs(h-25e3)/15e3)*t);
    vec3 T=exp(-(BR*tau.x+BM*1.1*tau.y+OZ*tau.z))*through(p,sun); sr+=T*a; sm+=T*b; }
  float c=dot(d,sun); vec3 multi=BR*sr*.055; // light scattered more than once, roughly
  vec3 L=22.*(sr*BR*.0597*(1.+c*c)+sm*BM*(hg(c,.76))+multi); float low=exp(-d.y*7.); return L*mix(vec3(1),vec3(1.10,.90,1.12),low);
}
`;

// Boulders strewn over open slopes, as height above the snow: scattered cells, a few stones in each size.
const STONES = /* glsl */ `
float stones(vec2 p,float foot){ float h=0., lane=abs(wayAt(p).x);
  for(int k=0;k<3;k++){ float c=k==0?31.:k==1?13.:5.; if(foot>c*.05||(k<2&&lane<95.)||lane<9.) continue; vec2 q=p/c+float(k)*9.7, id=floor(q); float field=smoothstep(.0,.4,gnoise(p/110.+float(k)*3.).x);
    for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){ vec2 o=id+vec2(i,j); float r=hash12(o+.5); if(r>.02+.3*field) continue; vec2 at=o+.5+hash22(o)*.3; float R=(.07+.2*pow(hash12(o+7.),2.5))*c; vec2 d=(q-at)*c/R; if(dot(d,d)>3.) continue;
      d+=.16*gnoise(d*1.7+r*70.).yz; float a=hash12(o+3.)*6.28, top=9.;
      for(int e=0;e<6;e++){ float t=a+float(e)*1.047+.7*(hash12(o+float(e)*1.7)-.5); top=min(top,(.72+.45*hash12(o+float(e)*2.9)-dot(d,vec2(cos(t),sin(t))))*(1.1+1.1*hash12(o+float(e)*4.3))); }
      vec2 tilt=hash22(o+11.)*.45; top=min(top,.62+dot(d,tilt)+.10*gnoise(d*2.3+r*9.).x); h=max(h,R*top); } }
  return max(h,0.); }
`;
const NEAR_TREES = 520; // metres within which trees are drawn in full detail
const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
quad.frustumCulled = false;
const quadScene = new THREE.Scene().add(quad);
const quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
const VERT = "varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }";
const pass = (fragmentShader, uniforms, extra = {}) => new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader, uniforms, depthTest: false, depthWrite: false, ...extra });
const target = (w, h, o = {}) => new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, ...o });

/** Tileable cloud density, 96 cubed: billowy cells eroded by smaller ones. */
function cloudNoise() {
  const n = 96, data = new Uint8Array(n ** 3);
  const layer = (cells, seed) => {
    const pts = new Float32Array(cells ** 3 * 3); let s = seed; const r = () => (s = (s * 48271) % 2147483647) / 2147483647;
    for (let i = 0; i < pts.length; i += 1) pts[i] = r();
    return (x, y, z) => {
      const X = Math.floor(x * cells), Y = Math.floor(y * cells), Z = Math.floor(z * cells); let best = 9;
      for (let k = -1; k < 2; k++) for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) {
        const c = (((Z + k + cells) % cells) * cells + ((Y + j + cells) % cells)) * cells + ((X + i + cells) % cells);
        const dx = X + i + pts[c * 3] - x * cells, dy = Y + j + pts[c * 3 + 1] - y * cells, dz = Z + k + pts[c * 3 + 2] - z * cells;
        best = Math.min(best, dx * dx + dy * dy + dz * dz);
      }
      return 1 - Math.min(1, Math.sqrt(best));
    };
  };
  const a = layer(4, 11), b = layer(9, 23), c = layer(19, 37);
  for (let z = 0, i = 0; z < n; z++) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++, i++) data[i] = 255 * Math.min(1, a(x / n, y / n, z / n) * 0.6 + b(x / n, y / n, z / n) * 0.28 + c(x / n, y / n, z / n) * 0.14);
  const t = new THREE.Data3DTexture(data, n, n, n);
  t.format = THREE.RedFormat; t.minFilter = t.magFilter = THREE.LinearFilter; t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping; t.unpackAlignment = 1; t.needsUpdate = true;
  return t;
}

/** A snow-laden conifer, 1 m tall: layered drooping boughs, white above and dark below. */
function treeGeometry(tiers, sides) {
  const pos = [], col = [], nor = [];
  const add = (a, b, c, ca, cb, cc) => { pos.push(...a, ...b, ...c); col.push(...ca, ...cb, ...cc); for (const p of [a, b, c]) { const l = Math.hypot(p[0], 0.12, p[2]) || 1; nor.push(p[0] / l, 0.55, p[2] / l); } };
  let s = 5; const r = () => (s = (s * 48271) % 2147483647) / 2147483647;
  const green = [0.018, 0.03, 0.022], mid = [0.05, 0.075, 0.06], snow = [0.72, 0.77, 0.84];
  for (let t = 0; t < tiers; t++) {
    const f = t / tiers, y = 0.08 + f * 0.86, R = 0.2 * (1 - f) ** 0.85 + 0.012, turn = r() * 6;
    for (let k = 0; k < sides; k++) {
      const a = turn + (k / sides) * 6.283, w = 3.6 / sides, L = R * (0.7 + r() * 0.5), tip = [Math.cos(a) * L, y - L * 0.45, Math.sin(a) * L];
      const top = [0, y + 0.1 * (1 - f * 0.5), 0], l = [Math.cos(a - w) * L * 0.55, y - L * 0.12, Math.sin(a - w) * L * 0.55], q = [Math.cos(a + w) * L * 0.55, y - L * 0.12, Math.sin(a + w) * L * 0.55];
      const white = r() < 0.62 ? snow : mid;
      add(top, q, l, white, mid, mid); add(l, q, tip, mid, green, r() < 0.5 ? snow : green);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3)); g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  return g;
}

/** @param {{ canvas: HTMLCanvasElement, heights: Float32Array, width: number, height: number }} options */
export function createStudio({ canvas, heights, width, height }) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true, powerPreference: "high-performance" });
  renderer.setSize(width, height, false);
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.autoClear = false;
  for (const e of ["EXT_color_buffer_float", "OES_texture_float_linear", "EXT_color_buffer_half_float"]) renderer.getContext().getExtension(e);
  const draw = (material, to) => { quad.material = material; renderer.setRenderTarget(to); renderer.render(quadScene, quadCamera); };

  // ---------- Maps made once from the heights ----------
  const heightMap = new THREE.DataTexture(heights, M, M, THREE.RedFormat, THREE.FloatType);
  heightMap.minFilter = heightMap.magFilter = THREE.LinearFilter; heightMap.needsUpdate = true;
  const normals = target(M, M, { minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: true });
  const sky2 = target(1024, 1024);
  const shadeA = target(2048, 2048, { type: THREE.FloatType, format: THREE.RedFormat }), shadeB = shadeA.clone();
  const way = new THREE.DataTexture(new Uint16Array(M * M * 4), M, M, THREE.RGBAFormat, THREE.HalfFloatType);
  way.minFilter = way.magFilter = THREE.LinearFilter;
  for (let i = 0; i < M * M; i += 1) way.image.data[i * 4] = 0x5640; // 100 m from any road
  way.needsUpdate = true;
  const shared = { wayMap: { value: way }, nearShade: { value: null }, nearMatrix: { value: new THREE.Matrix4() }, nearOn: { value: 0 }, carAlong: { value: 1e6 }, heightMap: { value: heightMap }, normalMap: { value: normals.texture }, skyMap: { value: sky2.texture }, shadeMap: { value: shadeA.texture }, sunDir: { value: new THREE.Vector3(0, 1, 0) }, sunTint: { value: new THREE.Color() }, fireAt: { value: new THREE.Vector3() }, fireLight: { value: new THREE.Color(0, 0, 0) }, haze: { value: 1 }, hazeTop: { value: 2300 }, eye: { value: new THREE.Vector3() }, time: { value: 0 }, seed: { value: 0 }, skyUp: { value: new THREE.Color() }, skySide: { value: new THREE.Color() } };

  // x/z slope, then how hollow (+) or proud (-) the ground is over ~15 m and ~90 m: snow lies in the hollows.
  const normalPass = pass(`varying vec2 vUv; uniform sampler2D h; float H(vec2 o){ return texture2D(h,vUv+o/${M}.).r; }
    void main(){ float t=${(SIZE / (M - 1)).toFixed(5)}; float c=H(vec2(0)); vec2 a=vec2(0),b=vec2(0);
      for(int i=0;i<12;i++){ float q=float(i)*.5236; vec2 d=vec2(cos(q),sin(q)); a.x+=H(d*5.)-c; a.y+=H(d*18.)+H(d*32.)-2.*c; }
      gl_FragColor=vec4((H(vec2(1,0))-H(vec2(-1,0)))/(2.*t),(H(vec2(0,1))-H(vec2(0,-1)))/(2.*t),a.x/12./6.,a.y/24./30.); }`, { h: { value: heightMap } });
  // How much sky each point sees (ambient light).
  const openPass = pass(`varying vec2 vUv; uniform sampler2D h; void main(){ float c=texture2D(h,vUv).r+3., s=0.;
      for(int i=0;i<12;i++){ float q=float(i)*.5236+.2; vec2 d=vec2(cos(q),sin(q)); float m=0.; for(int k=1;k<=18;k++){ float r=12.*pow(1.32,float(k)); m=max(m,(texture2D(h,vUv+d*r/${SIZE.toFixed(1)}).r-c)/r); } s+=1.-m/sqrt(1.+m*m); }
      gl_FragColor=vec4(s/12.); }`, { h: { value: heightMap } });
  function refreshMaps() { heightMap.needsUpdate = true; way.needsUpdate = true; draw(normalPass, normals); draw(openPass, sky2); }
  refreshMaps();

  // Shadow height by doubling: after k passes each point knows the highest shadow line
  // cast from 2^k texels toward the sun. Rebuilt for every sun position.
  const castFirst = pass(`varying vec2 vUv; uniform sampler2D h; void main(){ gl_FragColor=vec4(texture2D(h,(vUv*${M - 1}.+.5)/${M}.).r,0,0,1); }`, { h: { value: heightMap } });
  const castStep = pass(`varying vec2 vUv; uniform sampler2D s; uniform vec2 d; uniform float drop; void main(){ float a=texture2D(s,vUv).r; vec2 q=vUv+d; float b=any(lessThan(q,vec2(0)))||any(greaterThan(q,vec2(1)))?-1e4:texture2D(s,q).r-drop; gl_FragColor=vec4(max(a,b),0,0,1); }`, { s: { value: null }, d: { value: new THREE.Vector2() }, drop: { value: 0 } });
  function castShadows(sun) {
    let from = shadeA, to = shadeB; draw(castFirst, from);
    const flat = Math.hypot(sun.x, sun.z) || 1e-4, tan = sun.y / flat, texel = SIZE / 2048;
    for (let k = 0; k < 11; k++) {
      const run = texel * 2 ** k; castStep.uniforms.s.value = from.texture; castStep.uniforms.d.value.set((sun.x / flat) * run / SIZE, (sun.z / flat) * run / SIZE); castStep.uniforms.drop.value = run * tan;
      draw(castStep, to); [from, to] = [to, from];
    }
    shared.shadeMap.value = from.texture;
  }

  // ---------- Ground ----------
  const scene = new THREE.Scene();
  const groundLight = /* glsl */ `
    uniform vec3 skyUp, skySide, fireAt, fireLight;
    vec3 ambient(vec3 n,float open){ return mix(skySide,skyUp,n.y*.5+.5)*open; }`;
  const ground = new THREE.ShaderMaterial({
    uniforms: shared,
    vertexShader: `${NOISE}${FIELD} uniform vec3 eye; attribute float skirt; varying vec3 vP;
      void main(){ vec4 w=modelMatrix*vec4(position,1.); w.y=heightAt(w.xz); float cell=length(modelMatrix[0].xyz)/128.;
        if(cell<4.){ Tile t=tileAt(w.xz); vec4 g=textureLod(normalMap,t.uv,1.); float steep=length(g.xy)*t.scale; vec4 way=wayAt(w.xz);
          float bare=smoothstep(.55,1.05,steep)*(1.-way.y)*smoothstep(12.,21.,abs(way.x)); if(bare>0.){ vec3 n=normalize(vec3(-g.x*t.scale,1.,-g.y*t.scale)); w.xyz+=n*crags(w.xyz,cell*1.5,13.).w*bare*1.35; }
          w.y+=stones(w.xz,cell)*(1.-way.y)*(1.-smoothstep(.8,1.1,steep)); }
        w.y-=skirt*cell*3.; vP=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`.replace("uniform vec3 eye;", STONES + "uniform vec3 eye;"),
    fragmentShader: `${NOISE}${FIELD}${STONES}${groundLight} uniform vec3 eye, sunTint; varying vec3 vP;
      void main(){
        Tile t=tileAt(vP.xz); float dist=distance(eye,vP); float foot=max(length(dFdx(vP)),length(dFdy(vP))); foot=min(foot,dist*.004+.02);
        vec4 g=textureLod(normalMap,t.uv,clamp(log2(foot/TEX)*.6,0.,7.)), wide=textureLod(normalMap,t.uv,3.6), way=wayAt(vP.xz);
        vec2 s=vec2(t.turn.x*g.x-t.turn.y*g.y,t.turn.y*g.x+t.turn.x*g.y)*t.scale; float steep=length(s), broad=length(wide.xy)*t.scale;
        // Boulders half buried in the snow: part of the surface, so snow settles on them by itself.
        float bs=0.; if(foot<1.2&&way.y<.99){ float e=max(.05,foot); float a=stones(vP.xz,foot); bs=a*(1.-way.y); vec2 d=vec2(stones(vP.xz+vec2(e,0),foot)-a,stones(vP.xz+vec2(0,e),foot)-a)/e*(1.-way.y); s+=d; steep=max(steep,length(d)*.95); }
        vec3 n0=normalize(vec3(-s.x,1.,-s.y));
        vec4 cr=crags(vP,foot,13.); float rh=clamp(cr.w*.8,-1.,1.);
        vec3 dune=gnoise(vP.xz/vec2(150.,64.)+gnoise(vP.xz/420.).x*1.6), dr=gnoise(vP.xz/vec2(46.,19.)+dune.x);
        // Wind-carved snow: long soft waves, small sharp ripples, then grain.
        vec2 sn=dr.yz*.09+dune.yz*.13; float f1=1.-smoothstep(.3,.8,foot/1.2), f2=1.-smoothstep(.3,.8,foot/.4), f3=1.-smoothstep(.3,.8,foot/.09);
        vec3 r1=gnoise(vP.xz/vec2(5.2,1.6)+dr.x*1.5), r2=gnoise(vP.xz/vec2(1.5,.55)+r1.x*2.), r3=gnoise(vP.xz/.13), r4=gnoise(vP.xz/.41+4.);
        sn+=(abs(r1.x)*2.)*r1.yz*.16*f1+r2.yz*.07*f1+r4.yz*.07*f2+r3.yz*.10*f3;
        float crag=gnoise(vP.xz/34.+vP.y/60.).x; float patchy=crag*.22+gnoise(vP.xz/85.).x*.16+gnoise(vP.xz/23.).x*.13+gnoise(vP.xz/5.).x*.1*f1;
        // Snow holds on ledges and in gullies; steep, proud ribs stay bare.
        vec3 nr=normalize(n0-(cr.xyz-n0*dot(cr.xyz,n0))*1.25);
        float hold=1.0+clamp(g.z,-.5,.5)*.5+clamp(g.w,-1.,1.)*1.1+patchy-rh*.35+smoothstep(2200.,3700.,vP.y)*.18+.42*(1.-smoothstep(25.,95.,abs(way.x))), near=1.-smoothstep(1.5,6.,foot);
        float ledge=smoothstep(.62,.9,nr.y+rh*-.12+patchy*.3);
        float w=mix(.1,.04,near); float snow=1.-smoothstep(hold-w,hold+w,steep*.5+max(broad,steep*step(.01,bs))*.5); snow=max(snow,ledge*.92*smoothstep(3.,.6,foot)); 
        float road=way.y*(1.-way.w), lane=abs(way.x); snow=max(snow,way.y*(1.-smoothstep(.75,1.25,steep))); snow*=1.-.9*smoothstep(1.2,2.,max(steep,broad)+.45*rh)*step(foot,3.);
        vec3 ns=normalize(n0+vec3(-sn.x,0.,-sn.y)*mix(1.,.35,way.y));
        // Compacted road: scraped, slightly grey, with tyre tracks behind the car only.
        float rut=0., tread=0.; if(road>.01&&lane<9.){ float k=smoothstep(1.,.0,abs(lane-2.16)/.62); rut=k*step(way.z,carAlong)*road; tread=smoothstep(-.1,.2,gnoise(vP.xz/.16).x); ns=normalize(ns+vec3(gnoise(vP.xz/.7).yz*.05*f2,0.).xzy*rut); }
        float bed=(1.-smoothstep(.25,.8,foot/16.))*gnoise(vec2((vP.y+dot(vP.xz,vec2(.21,-.16)))/38.+crag*1.6+rh*.5,vP.x/170.)).x+.5*gnoise(vec2((vP.y+dot(vP.xz,vec2(.21,-.16)))/9.+crag*2.,vP.z/60.)).x*(1.-smoothstep(.2,.6,foot/5.));
        vec3 stone=mix(vec3(.045,.047,.053),vec3(.145,.139,.137),smoothstep(-.55,.55,bed+rh*.35+crag*.6)); stone*=.72+.6*smoothstep(-.7,.7,rh); 
        float spot=gnoise(vP.xz/.8+vP.y).x*f1+gnoise(vP.xz/.17+vP.y*3.).x*f3; stone*=1.+spot*.35; stone=mix(stone,vec3(.15,.115,.09),.22*smoothstep(.15,.5,gnoise(vP.xy/11.+vP.z/17.).x)*near);
        stone=mix(stone,vec3(.66,.7,.77),.55*smoothstep(.5,.85,nr.y+crag*.35)*(1.-near*.7));
        vec3 white=vec3(.88,.91,.95); white=mix(white,vec3(.74,.77,.82),road*(.5+.3*gnoise(vP.xz/2.2).x)); white*=1.-rut*(.22+.14*tread*f2);
        float grit=smoothstep(.28,.6,gnoise(vP.xz/.23).x+gnoise(vP.xz/3.).x*.5)*road*f2*.5; white=mix(white,vec3(.2,.19,.18),grit*.35);
        white=mix(white,vec3(.33,.33,.33)*(1.+.3*gnoise(vP.xz/.6).x*f2+.25*gnoise(vP.xz/6.).x),way.w*(1.-.55*smoothstep(.05,.4,gnoise(vP.xz/3.7).x)));
        float tree=(1.-smoothstep(1650.,1950.,vP.y+gnoise(vP.xz/240.).x*320.))*(1.-smoothstep(.65,.95,steep))*smoothstep(1010.,1060.,vP.y);
        vec3 V=normalize(eye-vP); float open=textureLod(skyMap,t.uv,0.).r; open*=.75+.25*smoothstep(.5,-.6,g.z);
        float lit=sunAt(vP+vec3(0,2.5,0),5.)*objectShade(vP+n0*.12);
        vec3 E=sunTint*lit; float nls=dot(ns,sunDir), nlr=max(0.,dot(nr,sunDir));
        // Snow lets light bleed a little past the terminator, and glows when lit from behind.
        float soft=max(0.,(nls+.12)/1.12); float fwd=pow(max(0.,dot(-V,sunDir)),5.);
        vec3 snowC=white*(E*soft*(1.+fwd*.5*(1.-ns.y*.5))/3.1416+ambient(ns,open));
        vec3 H=normalize(V+sunDir); snowC+=E*pow(max(0.,dot(ns,H)),60.)*.22*step(0.,nls)*(1.-way.w);
        // Ice crystals catching the sun.
        if(foot<.12){ float z=exp2(ceil(log2(max(foot,.004)*1.1))); vec2 q=vP.xz/z, c=floor(q); vec3 k=normalize(hash33(vec3(c,3.))+vec3(0,.6,0)); snowC+=E*pow(max(0.,dot(k,H)),900.)*1.6*smoothstep(.5,.1,length(fract(q)-.5))*(1.-smoothstep(.05,.12,foot))*(1.-way.w); }
        float cave=.45+.55*smoothstep(-.7,.35,rh);
        vec3 rockC=stone*(E*nlr/3.1416+ambient(nr,open*cave)); rockC+=E*pow(max(0.,dot(nr,H)),24.)*.02*step(0.,nlr);
        if(fireLight.r>1.){ vec3 fl=fireAt-vP; float dd=dot(fl,fl); vec3 F=fireLight/(dd+14.)/3.1416; fl/=sqrt(dd); snowC+=white*F*max(0.,dot(ns,fl)*.85+.15); rockC+=stone*F*max(0.,dot(nr,fl)); }
        vec3 c=mix(rockC,snowC,snow);
        // Light bounced from sunlit snow around.
        c+=mix(stone,white,snow)*sunTint*.035*(1.-open)*max(.2,sunDir.y*2.);
        c=mix(c,c*vec3(.2,.24,.24),tree*smoothstep(1500.,5000.,dist)*.55);
        gl_FragColor=vec4(c,1.);
      }`,
  });
  // One 128-cell patch, drawn at many sizes: patches split until their cells are about two pixels.
  const patch = (() => {
    const n = 128, w = n + 3, p = [], sk = [], ix = [];
    for (let j = 0; j < w; j++) for (let i = 0; i < w; i++) { const e = i === 0 || j === 0 || i === w - 1 || j === w - 1; p.push(Math.min(n, Math.max(0, i - 1)) / n - 0.5, 0, Math.min(n, Math.max(0, j - 1)) / n - 0.5); sk.push(e ? 1 : 0); }
    for (let j = 0; j < w - 1; j++) for (let i = 0; i < w - 1; i++) { const a = j * w + i; ix.push(a, a + w, a + 1, a + 1, a + w, a + w + 1); }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3)); g.setAttribute("skirt", new THREE.Float32BufferAttribute(sk, 1)); g.setIndex(ix); return g;
  })();
  const spans = []; // lowest and highest ground per node, coarsest last
  function measure() {
    spans.length = 0; let n = 512, lo = new Float32Array(n * n).fill(1e9), hi = new Float32Array(n * n).fill(-1e9);
    for (let y = 0; y < M; y++) for (let x = 0; x < M; x++) { const k = Math.min(n - 1, y >> 3) * n + Math.min(n - 1, x >> 3), h = heights[y * M + x]; if (h < lo[k]) lo[k] = h; if (h > hi[k]) hi[k] = h; }
    spans.push([n, lo, hi]);
    while (n > 1) { const m = n >> 1, a = new Float32Array(m * m), b = new Float32Array(m * m); for (let y = 0; y < m; y++) for (let x = 0; x < m; x++) { const q = [(2 * y) * n + 2 * x, (2 * y) * n + 2 * x + 1, (2 * y + 1) * n + 2 * x, (2 * y + 1) * n + 2 * x + 1]; a[y * m + x] = Math.min(...q.map((i) => lo[i])); b[y * m + x] = Math.max(...q.map((i) => hi[i])); } lo = a; hi = b; n = m; spans.push([n, lo, hi]); }
  }
  measure();
  const pool = [], nodeBox = new THREE.Box3(), nodeEye = new THREE.Vector3();
  let cellPixels = 3.2; const tune = (v) => { cellPixels = v; };
  function layPatches(camera, frustum, lens) {
    let used = 0; const eye = camera.position;
    const visit = (x, z, size, level, ix, iz, home) => {
      let lo = 900, hi = 3600; if (home) { const [n, a, b] = spans[Math.max(0, level)], s = level < 0 ? -level : 0; const k = Math.min(n - 1, iz >> s) * n + Math.min(n - 1, ix >> s); lo = a[k] - 8; hi = b[k] + 8; }
      nodeBox.min.set(x - size / 2 - 3, lo, z - size / 2 - 3); nodeBox.max.set(x + size / 2 + 3, hi, z + size / 2 + 3);
      if (!frustum.intersectsBox(nodeBox)) return;
      const d = Math.max(12, nodeBox.distanceToPoint(nodeEye.copy(eye)));
      if (size / 128 / (d * lens) > cellPixels && size > 12) { const h = size / 2; for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) visit(x + (i - 0.5) * h, z + (j - 0.5) * h, h, level - 1, ix * 2 + i, iz * 2 + j, home); return; }
      let m = pool[used]; if (!m) { m = pool[used] = new THREE.Mesh(patch, ground); m.matrixAutoUpdate = false; m.frustumCulled = false; scene.add(m); }
      m.visible = true; m.matrix.makeScale(size, size, size).setPosition(x, 0, z); m.matrixWorld.copy(m.matrix); used += 1;
    };
    for (let b = -4; b <= 4; b++) for (let a = -4; a <= 4; a++) visit(a * SIZE, b * SIZE, SIZE, 9, 0, 0, !a && !b);
    for (let i = used; i < pool.length; i++) pool[i].visible = false;
    return used;
  }
  /** Draws the ground nearest first, a few patches at a time, so no GPU job runs long. */
  let grove = null; const grown = new THREE.Sphere();
  /** Only the far trees in view go to the graphics card. */
  function thin(camera) {
    const far = forest.far, all = (grove ??= far.instanceMatrix.array.slice(0, spots.length * 16)), to = far.instanceMatrix.array; let n = 0;
    for (let i = 0; i < spots.length; i++) { const [x, y, z, h] = spots[i]; grown.center.set(x, y + h / 2, z); grown.radius = h * 1.6 + 2; const dx = x - camera.position.x, dz = z - camera.position.z; if (dx * dx + dz * dz < (NEAR_TREES - 80) ** 2 && Math.hypot(dx, dz, y - camera.position.y) < NEAR_TREES - 40) continue; if (!frustum.intersectsSphere(grown)) continue; to.set(all.subarray(i * 16, i * 16 + 16), n * 16); n++; }
    far.count = n; far.instanceMatrix.clearUpdateRanges(); far.instanceMatrix.addUpdateRange(0, n * 16); far.instanceMatrix.needsUpdate = true;
  }
  function drawGround(camera, used) {
    const far = (m) => Math.hypot(m.matrix.elements[12] - camera.position.x, m.matrix.elements[14] - camera.position.z) - m.matrix.elements[0] * 0.5;
    const order = pool.slice(0, used).sort((a, b) => far(a) - far(b));
    for (const m of order) m.visible = false;
    forest.far.visible = false;
    for (let i = 0; i < order.length; i += 24) { const batch = order.slice(i, i + 24); for (const m of batch) m.visible = true; renderer.render(scene, camera); settle(); for (const m of batch) m.visible = false; }
    const t0 = performance.now(); forest.far.visible = true; renderer.render(scene, camera); settle(); drawGround.forest = performance.now() - t0;
  }

  // ---------- Forest ----------
  const field = (x, z) => { const u = Math.min(M - 1.01, Math.max(0, (x / SIZE + 0.5) * (M - 1))), v = Math.min(M - 1.01, Math.max(0, (z / SIZE + 0.5) * (M - 1))), i = u | 0, j = v | 0, a = u - i, b = v - j, k = j * M + i; return (heights[k] * (1 - a) + heights[k + 1] * a) * (1 - b) + (heights[k + M] * (1 - a) + heights[k + M + 1] * a) * b; };
  const treeMaterial = new THREE.ShaderMaterial({
    uniforms: shared, side: THREE.DoubleSide,
    vertexShader: `${FIELD} uniform vec3 eye; const float NEAR_TREES=${NEAR_TREES.toFixed(1)}; attribute vec3 color; varying vec3 vC,vN,vP; void main(){ vec4 w=modelMatrix*instanceMatrix*vec4(position,1.); vC=color; if(distance(eye,instanceMatrix[3].xyz)<NEAR_TREES){ gl_Position=vec4(2.,2.,2.,1.); return; } vN=normalize(mat3(instanceMatrix)*normal); vP=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`,
    fragmentShader: `${FIELD}${groundLight} uniform vec3 eye, sunTint; varying vec3 vC,vN,vP; void main(){ vec3 n=normalize(vN); float open=textureLod(skyMap,tileAt(vP.xz).uv,0.).r*.7; float lit=sunAt(vP+vec3(0,1,0),6.); float back=pow(max(0.,dot(normalize(vP-eye),sunDir)),6.); gl_FragColor=vec4(vC*(sunTint*lit*(max(0.,dot(n,sunDir))*.8+back*.35+.06)/3.1416+ambient(n,open)),1.); }`,
  });
  const forest = {};
  {
    let s = 77; const r = () => (s = (s * 48271) % 2147483647) / 2147483647; const spots = [];
    const lump = (x, z) => Math.sin(x / 310 + Math.sin(z / 190) * 2) * 0.5 + Math.sin(z / 270 + Math.sin(x / 150) * 1.7) * 0.5;
    for (let i = 0; i < 900000 && spots.length < 260000; i++) {
      const x = (r() - 0.5) * SIZE * 0.99, z = (r() - 0.5) * SIZE * 0.99, y = field(x, z), line = 1820 + lump(x, z) * 130;
      if (y < 1010 || y > line || r() > Math.min(1, (line - y) / 160 + 0.08) * (0.75 + 0.35 * lump(z, x))) continue;
      const g = Math.hypot(field(x + 6, z) - y, field(x, z + 6) - y) / 6; if (g > 0.95) continue;
      spots.push([x, y, z, (11 + r() * 13) * Math.min(1, 0.45 + (line - y) / 350), r() * 6.28]);
    }
    const trees = new THREE.InstancedMesh(treeGeometry(6, 5), treeMaterial, spots.length), m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
    spots.forEach(([x, y, z, h, a], i) => trees.setMatrixAt(i, m.compose(new THREE.Vector3(x, y - 0.4, z), q.setFromAxisAngle(up, a), new THREE.Vector3(h * 0.95, h, h * 0.95))));
    trees.frustumCulled = false; scene.add(trees); Object.assign(forest, { spots, far: trees });
  }

  const spots = forest.spots;
  // ---------- Air: sky, haze with sun rays, sea of clouds ----------
  const depth = new THREE.DepthTexture(width, height, THREE.FloatType);
  const raw = target(width, height, { depthBuffer: true, depthTexture: depth, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  const sum = target(width, height, { type: THREE.FloatType });
  const fx = target(width, height);
  const air = pass(`${NOISE}${FIELD}${ATMOS} varying vec2 vUv; precision highp sampler3D; uniform sampler2D colour, depthMap, smoke; uniform sampler3D puff; uniform mat4 unproject; uniform vec3 eye, skyUp, skySide; uniform vec3 plumeAt, plumeDir; uniform float rays, plume, seed, time, cloudBase, cloudTop, cloudCover, weight; 
    float cloud(vec3 p,bool fine){
      float edge=cloudTop-(cloudTop-cloudBase)*.55*(.5+gnoise(p.xz/2600.+3.).x*1.1)-60.*gnoise(p.xz/700.).x;
      float body=smoothstep(edge+130.,edge-190.,p.y)*smoothstep(cloudBase,cloudBase+90.,p.y);
      if(body<=0.) return 0.;
      vec3 q=p+vec3(time*4.,0,time*2.); float n=texture(puff,q*vec3(1.,1.7,1.)/2300.).r*.65+texture(puff,q*vec3(1.,1.4,1.)/640.).r*.35; if(fine) n-=.16*(1.-texture(puff,q/170.).r);
      return smoothstep(0.,.32,n*1.5-1.+body*(.62+cloudCover)-.18*(1.-body));
    }
    // Sunlight broken up by cloud out of shot: the shafts all run along the sun's direction.
    float shaft(vec3 p){ if(rays<=0.) return 1.; vec3 a=normalize(vec3(-sunDir.z,0.,sunDir.x)), b=cross(sunDir,a); vec2 q=vec2(dot(p,a),dot(p,b)); float n=gnoise(q/900.).x+.5*gnoise(q/380.+7.).x; return mix(1.,smoothstep(.02,.3,n)*4.4,rays*exp(-distance(p,eye)/16000.)); }
    void main(){
      vec4 c=texture2D(colour,vUv); float z=texture2D(depthMap,vUv).r; vec4 h=unproject*vec4(vUv*2.-1.,z*2.-1.,1.); vec3 p=h.xyz/h.w, d=normalize(p-eye); bool isSky=z>=.9999999; float far=isSky?9e4:distance(p,eye);
      float mu=dot(d,sunDir); vec3 col=c.rgb; float j=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715)))+seed*.61803);
      if(isSky){ col=skyAt(d,sunDir,eye.y); float disc=smoothstep(.99994,.99997,mu); col+=sunTint*disc*160.;
        if(d.y>.01){ vec2 q=(eye.xz+d.xz*((9000.-eye.y)/d.y))/vec2(1.,1.); vec3 w=gnoise(q/17000.); q=q+w.yz*5200.; float a=0.,am=.55; mat2 R=mat2(.8,.6,-.6,.8); vec2 k=R*q/vec2(26000.,7000.); for(int i=0;i<6;i++){ a+=am*gnoise(k).x; k=R*k*2.07; am*=.55; }
          float ci=smoothstep(.02,.62,a+.12)*smoothstep(.015,.14,d.y); float lightThrough=.35+3.2*hg(mu,.6)+.9*hg(mu,.15)*4.; col=mix(col,sunTint*.075*lightThrough+skySide*.55,ci*.62); } }
      // Haze: thicker low down, lit only where the sun gets through, so ridges throw visible rays.
      const int N=36; float T=1., tMax=min(far,5e4); vec3 scat=vec3(0), tau=vec3(0); float prev=0.;
      // Clouds first: find the slab along the ray.
      float cT=1., cDist=0.; vec3 cL=vec3(0);
      float ta=(cloudBase-eye.y)/d.y, tb=(cloudTop+130.-eye.y)/d.y; float a=max(0.,min(ta,tb)), b=min(min(max(ta,tb),far),7e4); if(eye.y>cloudBase&&eye.y<cloudTop+130.) a=0.;
      if(cloudCover>-.5&&b>a){ float seg=min((b-a),9000.), st=seg/54.; float t=a+j*st; float W=0.;
        for(int i=0;i<54;i++,t+=st){ if(cT<.02) break; vec3 q=eye+d*t; float n=cloud(q,t<22000.)*mix(1.,smoothstep(700.,5200.,t),smoothstep(cloudTop+900.,cloudTop+150.,eye.y)); if(n<=0.) continue; n*=.011;
          float od=0.; for(int k=1;k<=4;k++){ od+=cloud(q+sunDir*(26.*float(k*k)),false)*26.*float(2*k-1); } od*=.011;
          float sun=sunAt(q,60.); float powder=1.-exp(-n*st*2.-.25); vec3 L=sunTint*sun*(exp(-od)*(hg(mu,.7)*.75+hg(mu,-.15)*.25)+exp(-od*.22)*.055)*1.9*mix(powder,1.,.55)+mix(skySide,skyUp,.6+.4*smoothstep(cloudBase,cloudTop,q.y))*.30;
          float e=exp(-n*st); cL+=cT*(1.-e)*L; W+=cT*(1.-e); cDist+=cT*(1.-e)*t; cT*=e; }
        cDist=W>0.?cDist/W:far; }
      col=col*cT+cL;
      // Snow torn off the summit by the wind.
      if(plume>0.){ vec3 mid=plumeAt+plumeDir*600.; float bb=dot(mid-eye,d), gap=length(eye+d*bb-mid); if(gap<680.){ float half_=sqrt(680.*680.-gap*gap), t0=max(0.,bb-half_), t1=min(far,bb+half_); float st=(t1-t0)/40.; float pT=1.; vec3 pL=vec3(0); vec3 across=normalize(cross(plumeDir,vec3(0,1,0)));
        if(st>0.) for(int i=0;i<40;i++){ vec3 q=eye+d*(t0+st*(float(i)+j))-plumeAt; float l=dot(q,plumeDir), k=clamp(l/1250.,0.,1.); if(l<-25.||l>1250.) continue; float w=20.+l*.16; vec3 u=q; u.y-=l*.04+46.*gnoise(vec2(l/330.-time*.05,3.)).x*k; float n=exp(-(u.y*u.y)/(w*w)-pow(dot(q,across),2.)/(w*w*2.2)); if(n<.02) continue;
          vec3 v=q+plumeDir*(-time*22.); float f=texture(puff,vec3(dot(v,plumeDir)/900.,q.y/260.,dot(q,across)/300.)).r*.6+texture(puff,vec3(dot(v,plumeDir)/310.,q.y/90.,dot(q,across)/110.)).r*.4; float n2=n*smoothstep(.3,.62,f+.25*(1.-k))*(1.-k)*(1.-k)*.03*plume; float e=exp(-n2*st); pL+=pT*(1.-e)*(sunTint*sunAt(q+plumeAt,20.)*(hg(mu,.6)*1.1+.07)+skyUp*.35); pT*=e; }
        col=col*pT+pL; } }
      float hazeEnd=isSky?mix(cDist,tMax,cT):min(tMax,mix(cDist,far,cT)); 
      for(int i=0;i<N;i++){ float u=(float(i)+1.)/float(N); float t1=hazeEnd*u*u, dt=t1-prev, t=prev+dt*j; prev=t1; vec3 q=eye+d*t; float low=exp(-max(0.,q.y-hazeTop+900.)/620.); float mie=haze*(2.0e-5*exp(-q.y/2600.)+6.5e-5*low); vec3 ray=BR*exp(-q.y/8e3)*(isSky?0.:1.);
        vec3 ext=(ray+mie*1.05)*dt; tau+=ext; float sun=sunAt(q,40.)*shaft(q); scat+=exp(-tau)*(sunTint*sun*(ray*.0597*(1.+mu*mu)+mie*(hg(mu,.74)*.8+hg(mu,.1)*.2))+(skySide*.5+skyUp*.5)*(ray+mie)*.32)*dt; }
      col=col*exp(-tau)+scat;
      vec4 fx=texture2D(smoke,vUv); col=col*(1.-fx.a)+fx.rgb;
      gl_FragColor=vec4(min(col,vec3(400.))*weight,1.);
    }`, { ...shared, colour: { value: raw.texture }, smoke: { value: fx.texture }, depthMap: { value: depth }, puff: { value: cloudNoise() }, unproject: { value: new THREE.Matrix4() }, cloudBase: { value: 1050 }, cloudTop: { value: 1650 }, cloudCover: { value: 0.2 }, plume: { value: 0 }, rays: { value: 0 }, plumeAt: { value: new THREE.Vector3(14, 3936, 16) }, plumeDir: { value: new THREE.Vector3(-0.77, 0.06, -0.638).normalize() }, weight: { value: 1 } }, { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, transparent: true });

  const burn = createBurn({ pass, NOISE, FIELD, ATMOS, shared, puff: air.uniforms.puff.value, depth });

  // ---------- Develop: glow, film curve, grade ----------
  const blooms = Array.from({ length: 7 }, (_, i) => target(Math.max(2, width >> (i + 1)), Math.max(2, height >> (i + 1))));
  const down = pass(`varying vec2 vUv; uniform sampler2D s; uniform vec2 px; void main(){ vec3 c=vec3(0); for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){ float w=(2.-abs(float(i)))*(2.-abs(float(j))); c+=min(texture2D(s,vUv+vec2(i,j)*px).rgb,vec3(60.))*w; } gl_FragColor=vec4(c/16.,1.); }`, { s: { value: null }, px: { value: new THREE.Vector2() } });
  const develop = pass(`${NOISE} varying vec2 vUv; uniform sampler2D s; ${blooms.map((_, i) => `uniform sampler2D b${i};`).join("")} uniform float exposure, glow, seed;
    vec3 agx(vec3 v){ const mat3 A=mat3(.842479062253094,.0423282422610123,.0423756549057051,.0784335999999992,.878468636469772,.0784336,.0792237451477643,.0791661274605434,.879142973793104); v=A*v; v=clamp(log2(max(v,1e-10)),-12.47393,4.026069); v=(v+12.47393)/16.5; vec3 x2=v*v,x4=x2*x2; v=15.5*x4*x2-40.14*x4*v+31.96*x4-6.868*x2*v+.4298*x2+.1191*v-.00232;
      float l=dot(v,vec3(.2126,.7152,.0722)); v=pow(max(v,0.),vec3(1.34)); v=l*0.+mix(vec3(dot(v,vec3(.2126,.7152,.0722))),v,1.46);
      const mat3 B=mat3(1.19687900512017,-.0528968517574562,-.0529716355144438,-.0980208811401368,1.15190312990417,-.0980434501171241,-.0990297440797205,-.0989611768448433,1.15107367264116); return clamp(B*v,0.,1.); }
    void main(){ vec3 c=texture2D(s,vUv).rgb, g=vec3(0); ${blooms.map((_, i) => `g+=texture2D(b${i},vUv).rgb*${[0.22, 0.2, 0.17, 0.14, 0.11, 0.09, 0.07][i]};`).join("")}
      c=mix(c,g,glow)*exposure; vec2 q=vUv-.5; c*=1.-dot(q,q)*.38; c=agx(c); c+=(hash12(gl_FragCoord.xy+seed)-.5)/255.; gl_FragColor=vec4(c,1.); }`,
    { s: { value: sum.texture }, exposure: { value: 1 }, glow: { value: 0.09 }, seed: { value: 0 }, ...Object.fromEntries(blooms.map((b, i) => [`b${i}`, { value: b.texture }])) });

  const radical = (i, b) => { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r; };
  const gl = renderer.getContext(), pixel = new Uint8Array(4), frustum = new THREE.Frustum(), pv = new THREE.Matrix4(), eyeGap = new THREE.Vector3();
  const settleBuffer = new Float32Array(4), settle = () => { if (gl.getParameter(gl.FRAMEBUFFER_BINDING)) gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.FLOAT, settleBuffer); else gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel); }; // wait for the GPU, so no batch grows long enough to trip its watchdog

  // Average sky light from above and from the sides, worked out from the same sky the camera sees.
  const probe = target(2, 1, { type: THREE.FloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  const probePass = pass(`${ATMOS} uniform vec3 sunDir; varying vec2 vUv; void main(){ vec3 s=vec3(0); float w=0.; for(int j=0;j<5;j++) for(int i=0;i<12;i++){ float a=float(i)*.5236, e=.05+float(j)*.3; vec3 d=vec3(cos(a)*cos(e),sin(e),sin(a)*cos(e)); float k=cos(e)*(vUv.x<.5?sin(e):cos(e)); s+=skyAt(d,sunDir,2600.)*k; w+=k; } gl_FragColor=vec4(s/w,1.); }`, { sunDir: shared.sunDir, sunTint: shared.sunTint, haze: shared.haze, hazeTop: shared.hazeTop });
  const sunPass = pass(`${ATMOS} uniform vec3 sunDir; void main(){ gl_FragColor=vec4(22.*through(vec3(0,RE+3000.,0),sunDir),1.); }`, probePass.uniforms);

  const sunVector = (elevation, azimuth) => new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(90 - elevation), THREE.MathUtils.degToRad(azimuth)).toArray();
  function setSun({ elevation, azimuth, warmth = 1 }) {
    const sun = new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(90 - elevation), THREE.MathUtils.degToRad(azimuth));
    shared.sunDir.value.copy(sun);
    const out = new Float32Array(8);
    draw(sunPass, probe); renderer.readRenderTargetPixels(probe, 0, 0, 2, 1, out); shared.sunTint.value.setRGB(out[0], out[1], out[2]);
    const l = shared.sunTint.value; const m = (l.r + l.g + l.b) / 3; l.setRGB(m + (l.r - m) * warmth, m + (l.g - m) * warmth, m + (l.b - m) * warmth);
    draw(probePass, probe); renderer.readRenderTargetPixels(probe, 0, 0, 2, 1, out); shared.skyUp.value.setRGB(out[0], out[1], out[2]); shared.skySide.value.setRGB(out[4], out[5], out[6]);
    return sun;
  }

  // ---------- The stage: the site's own world (car, stops, route) lit by this sky ----------
  let stage = null; // { scene, car, ... } once a world is attached
  const fxScene = new THREE.Scene(), lamp = new THREE.DirectionalLight(0xffffff, 1);
  lamp.castShadow = true; lamp.shadow.mapSize.set(4096, 4096); lamp.shadow.radius = 1.5; lamp.shadow.normalBias = 0.04; lamp.shadow.bias = -0.0002;
  const pmrem = new THREE.PMREMGenerator(renderer), skyBall = new THREE.Scene();
  skyBall.add(new THREE.Mesh(new THREE.SphereGeometry(100, 64, 32), new THREE.ShaderMaterial({ side: THREE.BackSide, uniforms: shared, vertexShader: "varying vec3 vD; void main(){ vD=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }", fragmentShader: `${NOISE}${ATMOS} uniform vec3 sunDir, skyUp, skySide; varying vec3 vD; void main(){ vec3 d=normalize(vD); vec3 sky=skyAt(d,sunDir,2600.); float ridge=.10+.13*gnoise(vec2(atan(d.z,d.x)*2.2,1.)).x+.05*gnoise(vec2(atan(d.z,d.x)*9.,4.)).x; vec3 snow=vec3(.8,.84,.9)*(sunTint*max(.12,sunDir.y)*.55/3.1416+skyUp*.8); vec3 c=mix(snow,sky,smoothstep(ridge-.02,ridge+.02,d.y)); gl_FragColor=vec4(min(c,vec3(12.)),1.); }` })));
  let envKey = "", envMap = null;
  function lightStage(look) {
    if (!stage) return;
    const key = `${look.elevation.toFixed(1)}/${look.azimuth.toFixed(0)}`;
    if (key !== envKey) { envKey = key; envMap?.dispose(); envMap = pmrem.fromScene(skyBall, 0, 0.1, 1000); stage.scene.environment = envMap.texture; stage.scene.environmentIntensity = 1; }
    lamp.color.copy(shared.sunTint.value);
  }
  const probeAt = new THREE.Vector3();
  function sunReaches(p, sun) { for (let d = 30; d < 9000; d *= 1.08) { probeAt.copy(p).addScaledVector(sun, d); if (probeAt.y > 4000) return 1; if (Math.abs(probeAt.x) < SIZE / 2 && Math.abs(probeAt.z) < SIZE / 2 && field(probeAt.x, probeAt.z) > probeAt.y) return 0; } return 1; }
  const terrain = { mesh: null, surface: { elevation: field, size: SIZE } };
  const cellSize = SIZE / (M - 1), half = THREE.DataUtils.toHalfFloat;
  const REACH = 30, road = { cells: new Map(), level: new Set(), skirt: new Set() }; let original = null;
  /** Near the route the ground follows the site's own terrain, so the camera angles chosen on it stay clear. */
  function conform(route, sampler) {
    const near = new Map(), FULL = 150, NONE = 420, n = Math.ceil(NONE / cellSize);
    for (let i = 0; i < route.points.length; i += 10) { const p = route.points[i], cx = Math.round((p.x + SIZE / 2) / cellSize), cz = Math.round((p.z + SIZE / 2) / cellSize);
      for (let z = Math.max(0, cz - n); z <= Math.min(M - 1, cz + n); z++) for (let x = Math.max(0, cx - n); x <= Math.min(M - 1, cx + n); x++) { const d = Math.hypot(x * cellSize - SIZE / 2 - p.x, z * cellSize - SIZE / 2 - p.z); if (d > NONE) continue; const k = z * M + x, o = near.get(k); if (o === undefined || d < o) near.set(k, d); } }
    for (const [k, d] of near) { const x = (k % M) * cellSize - SIZE / 2, z = Math.floor(k / M) * cellSize - SIZE / 2; const w = 1 - ramp(FULL, NONE, d); heights[k] += (sampler.elevation(x, z) - heights[k]) * w; if (d < 170) way.image.data[k * 4] = half(50); }
  }
  /** Cuts a level, ploughed road into the mountain along the route, banked snow either side. */
  function carveRoad(route, sampler, stations) {
    conform(route, sampler); original = sampler.elevation;
    // The road runs on a little past its last stop, so the car never parks with its nose over the end.
    const pts = [...route.points], along = [...route.distances], q = pts[pts.length - 1], way0 = q.clone().sub(pts[pts.length - 4]).setY(0).normalize();
    for (let i = 1; i <= 3; i++) { pts.push(q.clone().addScaledVector(way0, i * 0.6)); along.push(route.length + i * 0.6); }
    const raw_ = pts.map((p, i) => (i < route.points.length ? field(p.x, p.z) : field(q.x, q.z)));
    const level = raw_.map((_, i) => { let a = 0, b = 0; for (let k = -7; k <= 7; k++) { const j = Math.min(pts.length - 1, Math.max(0, i + k)), w = Math.exp(-k * k / 18); a += raw_[j] * w; b += w; } return a / b; });
    // Where the car parks, a steep road eases off, and makes the height up over the next stretch.
    const EASY = 0.42, was = level.slice();
    for (const t of stations) { const d0 = t * route.length, at = (d) => { let i = along.findIndex((v) => v >= d); if (i < 1) i = i ? along.length - 1 : 1; const g = (d - along[i - 1]) / (along[i] - along[i - 1] || 1); return was[i - 1] + (was[i] - was[i - 1]) * g; }, h0 = at(d0), run = Math.min(route.length, d0 + 10) - (d0 - 10), rise = at(Math.min(route.length, d0 + 10)) - at(d0 - 10), grade = rise / Math.sqrt(Math.max(1, run * run - rise * rise)); if (Math.abs(grade) <= 0.7) continue; const slope = Math.sign(grade) * EASY / Math.hypot(1, grade);
      for (let i = 0; i < pts.length; i++) { const u = along[i] - d0; if (Math.abs(u) < 90) level[i] += (h0 + slope * u - was[i]) * (1 - ramp(10, 90, Math.abs(u))); } }
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1], dx = b.x - a.x, dz = b.z - a.z, l2 = dx * dx + dz * dz || 1;
      const x0 = Math.floor((Math.min(a.x, b.x) - REACH) / cellSize + (M - 1) / 2), x1 = Math.ceil((Math.max(a.x, b.x) + REACH) / cellSize + (M - 1) / 2), z0 = Math.floor((Math.min(a.z, b.z) - REACH) / cellSize + (M - 1) / 2), z1 = Math.ceil((Math.max(a.z, b.z) + REACH) / cellSize + (M - 1) / 2);
      for (let z = Math.max(0, z0); z <= Math.min(M - 1, z1); z++) for (let x = Math.max(0, x0); x <= Math.min(M - 1, x1); x++) {
        const px = x * cellSize - SIZE / 2, pz = z * cellSize - SIZE / 2, t = Math.min(1, Math.max(0, ((px - a.x) * dx + (pz - a.z) * dz) / l2)), ex = px - a.x - dx * t, ez = pz - a.z - dz * t, d = Math.hypot(ex, ez);
        if (d > REACH) continue; const k = z * M + x, h = level[i] + (level[i + 1] - level[i]) * t, out = Math.max(0, d - 4.8), hi = h + 0.8 * out + 0.09 * out * out, lo = h - 0.6 * out - 0.09 * out * out;
        let c = road.cells.get(k); if (!c) road.cells.set(k, c = [1e9, 1, 0, 0, 1e9, -1e9]);
        c[4] = Math.min(c[4], hi); c[5] = Math.max(c[5], lo); // every bend nearby has its say, so there are no steps between them
        if (d < c[0]) { c[0] = d; c[1] = Math.sign(dx * ez - dz * ex) || 1; c[2] = h; c[3] = along[i] + (along[i + 1] - along[i]) * t; }
      }
    }
    applyRoad();
    for (const p of route.points) p.y = field(p.x, p.z);
  }
  /** Stands a vehicle on its four tyres: sets `quat`, returns its height. A crest may come up under the belly, not through it. */
  const sx = new THREE.Vector3(), sy = new THREE.Vector3(), sz = new THREE.Vector3(), sm = new THREE.Matrix4();
  function seat(x, z, dirX, dirZ, halfWheelbase, halfTrack, quat) {
    const l = Math.hypot(dirX, dirZ) || 1, fx = dirX / l, fz = dirZ / l, rx = fz, rz = -fx; let hw = halfWheelbase, ht = halfTrack, a, b, c, d;
    for (let pass = 0; pass < 3; pass++) { const g = (i, j) => field(x + fx * hw * i + rx * ht * j, z + fz * hw * i + rz * ht * j); a = g(1, 1); b = g(1, -1); c = g(-1, 1); d = g(-1, -1); hw = halfWheelbase / Math.hypot(1, (a + b - c - d) / (4 * hw)); ht = halfTrack / Math.hypot(1, (a + c - b - d) / (4 * ht)); }
    sz.set(fx * 2 * hw, (a + b - c - d) / 2, fz * 2 * hw).normalize(); sx.set(rx * 2 * ht, (a + c - b - d) / 2, rz * 2 * ht).normalize(); sy.crossVectors(sz, sx).normalize(); sx.crossVectors(sy, sz).normalize(); quat.setFromRotationMatrix(sm.makeBasis(sx, sy, sz));
    return Math.max((a + b + c + d) / 4 - 0.05, field(x, z) - 0.4);
  }
  /** Smooth random hills, -1..1, for breaking up made slopes. */
  const hash = (x, z) => { const v = Math.sin(x * 127.1 + z * 311.7) * 43758.5453; return (v - Math.floor(v)) * 2 - 1; };
  const lumps = (x, z) => { const i = Math.floor(x), j = Math.floor(z), u = ramp(0, 1, x - i), v = ramp(0, 1, z - j); return (hash(i, j) * (1 - u) + hash(i + 1, j) * u) * (1 - v) + (hash(i, j + 1) * (1 - u) + hash(i + 1, j + 1) * u) * v; };
  const ramp = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  function applyRoad(touched = null) { // after a stop is levelled, only the cells it moved
    for (const [k, [d, side, h, along, hi, lo]] of road.cells) {
      if (touched && !touched.has(k)) continue;
      const cut = d < 4.8 ? h : hi < lo ? (hi + lo) / 2 : Math.min(hi, Math.max(lo, heights[k])); heights[k] += (cut - heights[k]) * (1 - ramp(11, REACH - 1, d));
      if (d < 9.5) heights[k] = Math.max(heights[k], h - 1.2 * ramp(8, 9.5, d) + 0.75 * Math.exp(-(((d - 7.4) / 1.5) ** 2)) * ramp(4.8, 6.2, d));
      const w = way.image.data; w[k * 4] = half(side * d); w[k * 4 + 1] = Math.max(w[k * 4 + 1], half(1 - ramp(4.6, 6.4, d))); w[k * 4 + 2] = half(along);
    }
  }
  /** Levels a stop into the slope: cut on the uphill side, filled on the downhill side. */
  function base({ centre, axis, halfWidth, halfLength, style = "snow", top: level }) {
    const side = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), axis).normalize(); let lo = Infinity, hi = -Infinity;
    for (let a = -1; a <= 1; a += 0.25) for (let b = -1; b <= 1; b += 0.25) { const h = field(centre.x + side.x * a * halfWidth + axis.x * b * halfLength, centre.z + side.z * a * halfWidth + axis.z * b * halfLength); lo = Math.min(lo, h); hi = Math.max(hi, h); }
    const top = level ?? hi, cx = Math.round((centre.x + SIZE / 2) / cellSize), cz = Math.round((centre.z + SIZE / 2) / cellSize), n = Math.ceil((Math.max(halfWidth, halfLength) + 60) / cellSize), pad = [];
    for (let z = cz - n; z <= cz + n; z++) for (let x = cx - n; x <= cx + n; x++) {
      if (x < 0 || z < 0 || x >= M || z >= M) continue; const px = x * cellSize - SIZE / 2 - centre.x, pz = z * cellSize - SIZE / 2 - centre.z;
      const a = Math.abs(px * side.x + pz * side.z) - halfWidth + 3, b = Math.abs(px * axis.x + pz * axis.z) - halfLength + 3, wob = Math.sin(px * 0.31 + centre.x) * 0.6 + Math.sin(pz * 0.27) * 0.6;
      pad.push([z * M + x, Math.hypot(Math.max(0, a), Math.max(0, b)) - 3 + wob]);
    }
    const touched = new Set();
    for (const [k, d] of pad) { if (d < 0.8) road.level.add(k); else if (d < 26) road.skirt.add(k); if (d < 52) touched.add(k); const out = Math.max(0, d), px = (k % M) * cellSize, pz = Math.floor(k / M) * cellSize, rough = Math.min(1, out / 7) * (3.4 * lumps(px / 17, pz / 17) + 1.9 * lumps(px / 7.5, pz / 7.5)), lean = 0.7 + 0.28 * lumps(px / 31 + 9, pz / 31); heights[k] += (Math.min(top + 0.8 * out + 0.05 * out * out, Math.max(top - lean * out - 0.03 * out * out + rough, heights[k])) - heights[k]) * (1 - ramp(20, 52, d)); const w = way.image.data, m = 1 - ramp(0.2, 2.4, d); if (d < 30 && !road.cells.has(k)) w[k * 4] = half(Math.max(27, 27 + d)); w[k * 4 + 1] = Math.max(w[k * 4 + 1], half(m)); if (style === "pad") w[k * 4 + 3] = Math.max(w[k * 4 + 3], half(1 - ramp(-1.6, -0.6, d))); }
    applyRoad(touched);
    const footprint = Array.from({ length: 24 }, (_, i) => { const q = i / 24 * 6.283, c = Math.cos(q), s = Math.sin(q), x = Math.sign(c) * Math.abs(c) ** 0.5 * (halfWidth + 3), z = Math.sign(s) * Math.abs(s) ** 0.5 * (halfLength + 3); return { x: centre.x + side.x * x + axis.x * z, z: centre.z + side.z * x + axis.z * z }; });
    return { object: new THREE.Group(), top, footprint, trees: [] };
  }
  /** For checking: what the ground is like where a pixel (-1..1) of a camera's picture lands. */
  function inspect(camera, u, v) { const d = new THREE.Vector3(u, v, 0.5).unproject(camera).sub(camera.position).normalize(), p = camera.position.clone(); for (let q = 0; q < 6000; q += 2) { p.addScaledVector(d, 2); if (field(p.x, p.z) > p.y) break; } const x = Math.round((p.x / SIZE + 0.5) * (M - 1)), z = Math.round((p.z / SIZE + 0.5) * (M - 1)), out = { at: p.toArray().map(Math.round), away: Math.round(p.distanceTo(camera.position)), rows: [] }; for (let j = -4; j <= 4; j++) { out.rows.push(Array.from({ length: 9 }, (_, i) => { const k = (z + j) * M + x + i - 4, c = road.cells.get(k); return Math.round(heights[k]) + (c ? "r" + Math.round(c[0]) : "") + "/" + Math.round(original((x + i - 4) * cellSize - SIZE / 2, (z + j) * cellSize - SIZE / 2)); }).join(" ")); } return out; }
  const camps = [];
  const basecamp = (o) => { const c = expeditionCamp(o); camps.push(c.ready); return c; };

  // Two fully detailed shapes close by, two lighter ones out to where the far forest takes over.
  const treeStuff = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide, envMapIntensity: 0.8 });
  const nearTrees = [[101, 30, 6, 150], [115, 30, 6, 150], [101, 15, 3, 700], [115, 15, 3, 700], [122, 15, 3, 700], [131, 15, 3, 700]].map(([seed, tiers, steps, cap]) => { const m = new THREE.InstancedMesh(conifer(seed, tiers, steps), treeStuff, cap); m.userData.cap = cap; m.frustumCulled = false; m.castShadow = m.receiveShadow = true; m.count = 0; return m; });
  const treeM = new THREE.Matrix4(), treeQ = new THREE.Quaternion(), treeUp = new THREE.Vector3(0, 1, 0), treeP = new THREE.Vector3(), treeS = new THREE.Vector3(), treeBall = new THREE.Sphere();
  function plantNear(eye, car, view) {
    const n = nearTrees.map(() => 0);
    for (let i = 0; i < spots.length; i++) {
      const [x, y, z, h, a] = spots[i]; if (Math.abs(x - eye.x) > NEAR_TREES || Math.abs(z - eye.z) > NEAR_TREES) continue; const d = Math.hypot(x - eye.x, y - eye.y, z - eye.z); if (d >= NEAR_TREES) continue;
      if (Math.hypot(x - car.x, z - car.z) > 130 && !view.intersectsSphere(treeBall.set(treeP.set(x, y + h / 2, z), h))) continue;
      let k = d < 170 ? i % 2 : 2 + (i % 4); if (n[k] >= nearTrees[k].userData.cap) k = 2 + (i % 4); if (n[k] >= nearTrees[k].userData.cap) continue;
      nearTrees[k].setMatrixAt(n[k]++, treeM.compose(treeP.set(x, y - 0.3, z), treeQ.setFromAxisAngle(treeUp, a), treeS.set(h * 1.05, h, h * 1.05)));
    }
    nearTrees.forEach((m, k) => { m.count = n[k]; m.visible = n[k] > 0; m.instanceMatrix.needsUpdate = true; });
  }

  /** Takes over a finished world: its objects get film-grade materials and this studio's light. */
  async function attach(world, clearings = []) {
    openViews(clearings); softenBanks(14); openViews(clearings); softenBanks(3);
    await Promise.all([world.cameosReady, ...camps]);
    const { scene: set, thrusters, vents, glow, routeMaterial, ghostMaterial, flightMaterial } = world.internals;
    stage = { scene: set, world, lines: [routeMaterial, ghostMaterial, flightMaterial] };
    set.add(lamp, lamp.target, ...nearTrees, ...burn.lights);
    for (const p of [thrusters, vents]) {
      fxScene.add(p.object); const m = p.object.material; Object.assign(m.uniforms, { depthMap: { value: depth }, lit: { value: new THREE.Color(1, 1, 1) }, screen: { value: new THREE.Vector2(width, height) } });
      m.fragmentShader = m.fragmentShader.replace("uniform sampler2D map;", "uniform sampler2D map, depthMap; uniform vec3 lit; uniform vec2 screen;").replace("#include <fog_fragment>", "gl_FragColor.rgb*=lit; gl_FragColor.a*=.32; if(texture2D(depthMap,gl_FragCoord.xy/screen).r<gl_FragCoord.z) discard;"); m.fog = false; m.needsUpdate = true;
    }
    glow.removeFromParent();
    set.traverse((o) => {
      if (!o.isMesh || nearTrees.includes(o)) return;
      if (o.material?.isLineMaterial) return;
      for (const m of [].concat(o.material)) {
        if (m.map) m.map.anisotropy = 16;
        if (m.isMeshStandardMaterial && m.transparent) m.depthWrite = true;
      }
    });
    routeMaterial.color.multiplyScalar(4); flightMaterial.color.multiplyScalar(4); ghostMaterial.color.setRGB(5, 5, 5);
    for (const m of stage.lines) { m.transparent = true; m.userData.full = m.opacity; }
    // No trees on the road, on a stop, or between the camera and what it films.
    const keep = spots.filter(([x, y, z, h]) => { const k = Math.round((z / SIZE + 0.5) * (M - 1)) * M + Math.round((x / SIZE + 0.5) * (M - 1)), c = road.cells.get(k); if (c && c[0] < 13) return false; if (way.image.data[k * 4 + 1] > half(0.05)) return false; return !clearings.some(({ a, b, r }) => { const dx = b.x - a.x, dz = b.z - a.z, t = Math.min(1, Math.max(0, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1))); return Math.hypot(x - a.x - dx * t, z - a.z - dz * t) < r + h * 0.2 && y + h > Math.min(a.y, b.y) - 4; }); });
    keep.forEach((p) => { p[1] = field(p[0], p[2]); }); spots.length = 0; for (const p of keep) spots.push(p);
    spots.forEach(([x, y, z, h, a], i) => forest.far.setMatrixAt(i, treeM.compose(treeP.set(x, y - 0.4, z), treeQ.setFromAxisAngle(treeUp, a), treeS.set(h * 0.95, h, h * 0.95)))); forest.far.count = spots.length; forest.far.instanceMatrix.needsUpdate = true;
    refreshMaps(); measure();
    // First draws upload a vehicle's geometry and textures: one mesh group at a time, so no GPU job runs long.
    const tiny = target(64, 64), meshes = []; set.traverse((o) => { if (o.isMesh && !nearTrees.includes(o)) meshes.push(o); }); const eye = new THREE.PerspectiveCamera(40, 1, 1, 1e5);
    const parents = meshes.map((m) => m.visible); for (const m of meshes) m.visible = false; const shown = []; set.traverse((o) => { if (!o.isMesh && !o.visible) { shown.push(o); o.visible = true; } });
    for (let i = 0; i < meshes.length; i += 6) { const batch = meshes.slice(i, i + 6).filter((_, k) => parents[i + k]); if (!batch.length) continue; for (const m of batch) { m.visible = true; m.userData.culls = m.frustumCulled; m.frustumCulled = false; } renderer.setRenderTarget(tiny); renderer.render(set, eye); renderer.readRenderTargetPixels(tiny, 0, 0, 1, 1, new Float32Array(4)); for (const m of batch) { m.visible = false; m.frustumCulled = m.userData.culls; } }
    meshes.forEach((m, i) => { m.visible = parents[i]; }); for (const o of shown) o.visible = false; renderer.setRenderTarget(null); tiny.dispose();
  }
  /** Wind smooths the banks beside the road and the stops; the level parts stay level. */
  function softenBanks(passes) {
    const all = new Set(road.skirt); for (const [k, c] of road.cells) if (c[0] > 5) all.add(k); else all.delete(k);
    const cells = [...all].filter((k) => !road.level.has(k) && k > M && k < M * (M - 1)), next = new Float32Array(cells.length);
    for (let pass = 0; pass < passes; pass++) { cells.forEach((k, i) => { const h = heights; next[i] = (h[k] * 4 + (h[k - 1] + h[k + 1] + h[k - M] + h[k + M]) * 2 + h[k - M - 1] + h[k - M + 1] + h[k + M - 1] + h[k + M + 1]) / 16; }); cells.forEach((k, i) => { heights[k] = next[i]; }); }
  }
  /** Shaves the ground that stands between a camera and what it films, never the road or a stop's own level. */
  function openViews(views) {
    for (const { a: eye, b: to, wide = 19 } of views) {
      const dx = to.x - eye.x, dz = to.z - eye.z, L = Math.hypot(dx, dz), pad = 60, x0 = Math.floor((Math.min(eye.x, to.x) - pad + SIZE / 2) / cellSize), x1 = Math.ceil((Math.max(eye.x, to.x) + pad + SIZE / 2) / cellSize), z0 = Math.floor((Math.min(eye.z, to.z) - pad + SIZE / 2) / cellSize), z1 = Math.ceil((Math.max(eye.z, to.z) + pad + SIZE / 2) / cellSize);
      for (let z = Math.max(0, z0); z <= Math.min(M - 1, z1); z++) for (let x = Math.max(0, x0); x <= Math.min(M - 1, x1); x++) {
        const px = x * cellSize - SIZE / 2 - eye.x, pz = z * cellSize - SIZE / 2 - eye.z, t = (px * dx + pz * dz) / (L * L); if (t < -0.05 || t > 1.5) continue;
        const k = z * M + x; if (road.level.has(k)) continue; const c = road.cells.get(k), edge = Math.abs(t - 1) * L < 26 ? 3.3 : 5.2; if (c ? c[0] < edge : way.image.data[k * 4 + 1] > half(0.02)) continue;
        let off = Math.max(0, Math.abs(px * dz - pz * dx) / L - 5 - wide * Math.min(1, t)), past = Math.max(0, (t - 1) * L - 9); let cap = eye.y + (to.y - eye.y) * Math.min(1, t) - 3 + (wide < 10 ? 0.62 : 0.45) * off + 0.03 * off * off + 0.7 * past + 0.04 * past * past;
        if (c) cap = Math.max(cap, c[2] - 0.95 * (c[0] - edge + 0.4)); // the road keeps its shoulders
        if (heights[k] > cap) heights[k] = cap;
      }
    }
  }

  /** Renders one finished frame to the canvas. `step(k)` may move things between samples (motion blur). */
  function render(camera, look, samples, step) {
    const timings = performance.now(); let patches = 0; const spent = {}; let since = performance.now(); const mark = (n) => { const t = performance.now(); spent[n] = Math.round((spent[n] ?? 0) + t - since); since = t; };
    const base = setSun(look); lightStage(look); Object.assign(shared.haze, { value: look.haze ?? 1 }); shared.hazeTop.value = look.hazeTop ?? 2300;
    air.uniforms.cloudBase.value = look.cloudBase ?? 1050; air.uniforms.cloudTop.value = look.cloudTop ?? 1650; air.uniforms.cloudCover.value = look.cloudCover ?? 0.2; air.uniforms.weight.value = 1 / samples; air.uniforms.plume.value = look.plume ?? 1; air.uniforms.rays.value = look.rays ?? 0;
    renderer.setRenderTarget(sum); renderer.setClearColor(0, 0); renderer.clear();
    for (let k = 0; k < samples; k++) {
      const burning = step?.((k + 0.5) / samples) === true;
      camera.clearViewOffset(); camera.setViewOffset(width, height, radical(k + 1, 2) - 0.5, radical(k + 1, 3) - 0.5 + (camera.userData.shift ?? 0) * height, width, height); camera.updateMatrixWorld();
      // The sun is a disc, not a point: shadow edges soften with distance.
      const jitter = base.clone().add(new THREE.Vector3(radical(k + 1, 5) - 0.5, radical(k + 1, 7) - 0.5, radical(k + 1, 11) - 0.5).multiplyScalar(0.014)).normalize();
      mark("other"); castShadows(jitter); settle(); mark("cast"); shared.eye.value.copy(camera.position); shared.seed.value = k;
      frustum.setFromProjectionMatrix(pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      const lens = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * 2 / height;
      patches = layPatches(camera, frustum, lens);
      const car = stage?.world.internals.carPos, away = car ? camera.position.distanceTo(car) : 1e9;
      shared.nearOn.value = 0;
      if (stage) {
        if (k === 0) { plantNear(camera.position, car, frustum); thin(camera); }
        const focus = probeAt.copy(car).lerp(camera.position, 0.12).clone(), reach = Math.min(150, Math.max(48, away * 0.5));
        lamp.target.position.copy(focus); lamp.target.updateMatrixWorld(); lamp.position.copy(focus).addScaledVector(jitter, 400); Object.assign(lamp.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 50, far: 900 }); lamp.shadow.camera.updateProjectionMatrix();
        lamp.intensity = sunReaches(car.clone().setY(car.y + 3), jitter);
        const show = Math.min(1, Math.max(0, (away - 260) / 500)); for (const m of stage.lines) { m.opacity = m.userData.full * show; m.visible = show > 0.01; m.depthWrite = false; }
        shared.carAlong.value = stage.world.shownTrip() * stage.world.internals.route.length;
        renderer.shadowMap.enabled = true; renderer.shadowMap.needsUpdate = true; renderer.setRenderTarget(raw); renderer.render(stage.scene, camera); settle(); mark("shadow");
        if (away < 1500) { shared.nearShade.value = lamp.shadow.map.texture; shared.nearMatrix.value.copy(lamp.shadow.matrix); shared.nearOn.value = 1; }
      }
      renderer.setRenderTarget(raw); renderer.clear(); drawGround(camera, patches); mark("ground"); renderer.setRenderTarget(raw); if (stage) renderer.render(stage.scene, camera); settle(); mark("stage");
      renderer.setRenderTarget(fx); renderer.clear();
      if (stage) { for (const o of fxScene.children) if (o.material.uniforms?.lit) o.material.uniforms.lit.value.copy(shared.sunTint.value).multiplyScalar(0.16 * lamp.intensity).add(shared.skyUp.value); renderer.render(fxScene, camera); }
      if (burning) { burn.material.uniforms.unproject.value.copy(pv).invert(); burn.material.uniforms.lit.value = 1; quad.material = burn.material; renderer.setRenderTarget(fx); fx.scissorTest = true; for (let b = 0; b < 8; b++) { const y0 = Math.floor(height * b / 8); fx.scissor.set(0, y0, width, Math.floor(height * (b + 1) / 8) - y0); renderer.setRenderTarget(fx); renderer.autoClear = false; renderer.render(quadScene, quadCamera); settle(); } fx.scissorTest = false; mark("burn"); }
      air.uniforms.unproject.value.copy(pv).invert(); quad.material = air; renderer.setRenderTarget(sum); sum.scissorTest = true; for (let b = 0; b < 6; b++) { const y0 = Math.floor(height * b / 6); sum.scissor.set(0, y0, width, Math.floor(height * (b + 1) / 6) - y0); renderer.setRenderTarget(sum); renderer.render(quadScene, quadCamera); settle(); mark(`air`); } sum.scissorTest = false; renderer.setRenderTarget(sum);
    }
    let from = sum; for (const b of blooms) { down.uniforms.s.value = from.texture; down.uniforms.px.value.set(1 / from.width, 1 / from.height); draw(down, b); from = b; }
    develop.uniforms.exposure.value = look.exposure ?? 1; develop.uniforms.glow.value = look.glow ?? 0.09; draw(develop, null); settle();
    camera.clearViewOffset();
    return { forest: Math.round(drawGround.forest * samples), patches, spent, trees: nearTrees.map((m) => m.count), ms: Math.round(performance.now() - timings), sun: shared.sunTint.value.toArray(), sky: shared.skyUp.value.toArray() };
  }
  /** Nearest depth in each cell of a coarse grid, for working out how the picture moves. */
  const depthGrid = {}, gridPass = pass("varying vec2 vUv; uniform sampler2D d; uniform vec2 cell; void main(){ float z=1.; for(int j=0;j<5;j++) for(int i=0;i<5;i++) z=min(z,texture2D(d,vUv+(vec2(float(i),float(j))/4.-.5)*cell).r); gl_FragColor=vec4(z,texture2D(d,vUv).r,0.,1.); }", { d: { value: depth }, cell: { value: new THREE.Vector2() } });
  function readDepth(gw, gh) { const to = (depthGrid[gw] ??= target(gw, gh, { type: THREE.FloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter })), out = new Float32Array(gw * gh * 4); gridPass.uniforms.cell.value.set(1 / gw, 1 / gh); draw(gridPass, to); renderer.readRenderTargetPixels(to, 0, 0, gw, gh, out); renderer.setRenderTarget(null); return out; }
  return { readDepth, burn, depth, tune, inspect, seat, openViews, original: (x, z) => original(x, z), sunVector, sunReaches, renderer, scene, render, field, terrain, carveRoad, base, basecamp, attach, spots };
}
