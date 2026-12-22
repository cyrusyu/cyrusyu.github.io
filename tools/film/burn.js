import * as THREE from "three";
import { at, FLIGHT, STEP } from "./track.js";
/**
 * The Miata's rocket flight: two main engines, two landing jets, the smoke they leave, the snow they blow off
 * the ground, and the light they throw. Everything is a function of the time in the shot, so any frame can be drawn alone.
 */
const NODES = 30, clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const MAIN = [[0.4, 0.36, -2.08], [-0.4, 0.36, -2.08]], RETRO = [[0, 0.1, 1.15], [0, 0.1, -1.15]];
const flutter = (t) => 0.5 + 0.5 * Math.sin(t * 97.3) * Math.sin(t * 61.7 + 1.3);
/** Throttles at time t: engines cough, light, hold down, then push; jets catch the car at the end. */
export function throttle(t) {
  const { ignite, land } = FLIGHT, cough = smooth(0.35, 0.5, t) * (1 - smooth(0.62, 0.8, t)) * 0.3 * flutter(t * 0.6);
  const main = Math.max(cough, smooth(0.8, ignite - 0.1, t)) * (1 - 0.34 * smooth(ignite + 2.2, ignite + 3.4, t)) * (1 - smooth(land - 1.9, land - 1.35, t));
  const retro = smooth(land - 1.55, land - 1.15, t) * (1 - smooth(land - 0.06, land + 0.1, t));
  return { main: main * (0.93 + 0.07 * flutter(t)), retro: retro * (0.9 + 0.1 * flutter(t + 3)) };
}

export function createBurn({ pass, NOISE, FIELD, ATMOS, shared, puff, depth }) {
  const nodes = Array.from({ length: NODES }, () => new THREE.Vector4()), flames = Array.from({ length: 4 }, () => new THREE.Vector4()), thrust = Array.from({ length: 4 }, () => new THREE.Vector4()), blasts = [new THREE.Vector4(), new THREE.Vector4()], blastAge = new THREE.Vector4();
  const material = pass(`${NOISE}${FIELD}${ATMOS} varying vec2 vUv; precision highp sampler3D; uniform sampler2D depthMap; uniform sampler3D puff; uniform mat4 unproject; uniform vec3 eye, skyUp, skySide, fireAt, fireLight;
    uniform vec3 carAt; uniform vec4 node[${NODES}], flame[4], thrust[4], blast[2], blastAge; uniform float cut, seed, time, smokeLeft, lit;
    const float PI2=6.28318;
    float wide(float a){ return .9+12.5*(1.-exp(-a*2.1))+1.8*a; }
    float billow(vec3 p){ return texture(puff,p/46.).r*.55+texture(puff,p/17.+.3).r*.3+texture(puff,p/6.5+.7).r*.15; }
    // Nearest the ray comes to the line a-b: distance, and how far along the ray.
    vec2 gap(vec3 d,vec3 a,vec3 b){ vec3 u=b-a, w=eye-a; float uu=dot(u,u), ud=dot(u,d), uw=dot(u,w), dw=dot(d,w), den=uu-ud*ud; float s=den>1e-4?clamp((uw-ud*dw)/den,0.,1.):0.; float t=max(0.,dot(a+u*s-eye,d)); s=clamp(dot(eye+d*t-a,u)/max(uu,1e-6),0.,1.); return vec2(length(eye+d*t-a-u*s),t); }
    void main(){
      float z=texture2D(depthMap,vUv).r; vec4 h=unproject*vec4(vUv*2.-1.,z*2.-1.,1.); vec3 p=h.xyz/h.w, d=normalize(p-eye); float far=z>=.9999999?9e4:distance(p,eye), j=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715)))+seed*.61803), mu=dot(d,sunDir);
      vec3 col=vec3(0); float T=1.; float flameT=1., flameZ=1e9;
      for(int k=0;k<4;k++) if(thrust[k].w>.01) flameZ=min(flameZ,max(0.,dot(flame[k].xyz-eye,d)));
      vec3 sky=skyUp*.55+skySide*.45; float ph=hg(mu,.55)*.7+hg(mu,-.2)*.3+.05;
      // Snow blown outward along the ground.
      for(int b=0;b<2;b++){ float a=b==0?blastAge.x:blastAge.y; if(a<=0.||blast[b].w<=.005) continue; float R=8.+66.*(1.-exp(-a*1.25)); vec3 c=blast[b].xyz; float bb=dot(c-eye,d), g=length(eye+d*bb-c), S=R*1.15; if(g>S) continue; float hh=sqrt(S*S-g*g), t0=max(0.,bb-hh), t1=min(far,bb+hh); if(t1<=t0) continue; float st=(t1-t0)/22.;
        for(int i=0;i<22;i++){ float t=t0+st*(float(i)+j); vec3 q=eye+d*t; vec2 o=q.xz-c.xz; float r=length(o); if(r>R) continue; float up=q.y-heightAt(q.xz); float edge=r/R, tall=1.3+(2.2+7.*(1.-exp(-a*1.1)))*(.35+.65*smoothstep(.15,.85,edge)); if(up<-2.||up>tall*2.4) continue;
          vec3 v=vec3(o.x,q.y-c.y,o.y); vec3 flow=normalize(vec3(o.x,2.,o.y)); float n=billow(q-flow*a*(17.-5.*a)+c*.13); float clearing=b==0?1.-.93*exp(-dot(q-carAt,q-carAt)/210.):1.-.8*exp(-dot(q-carAt,q-carAt)/160.); float body=clearing*smoothstep(1.,.72,edge)*smoothstep(-.1,.45,edge+.25)*exp(-max(0.,up)/tall*1.5); float dens=smoothstep(.0,.4,body*1.25+n*1.1-.78)*blast[b].w*(b==0?.13:.12); if(dens<.0004) continue;
          float sun=lit*exp(-dens*(tall*1.5-up)*1.3)*.8+.2*lit; vec3 fl=fireAt-q; vec3 L=sunTint*sun*ph*1.7+sky*.42+fireLight*.05/(dot(fl,fl)+30.); float e=exp(-dens*st); col+=T*(1.-e)*L; T*=e; if(t<flameZ) flameT=T; if(T<.01) break; } }
      // The smoke trail: whichever stretch of it is nearest decides how old, wide and thick it is here.
      if(smokeLeft>.003){ float t0=1e9,t1=-1.; for(int k=0;k<${NODES - 1};k++){ vec3 a=node[k].xyz,b=node[k+1].xyz; float r=wide(node[k+1].w)*1.12; vec2 g=gap(d,a,b); if(g.x<r){ float u=dot(a-eye,d), v=dot(b-eye,d); t0=min(t0,min(u,v)-r); t1=max(t1,max(u,v)+r); } }
        t0=max(0.,t0); t1=min(far,t1); if(t1>t0){ float st=(t1-t0)/28.; 
          for(int i=0;i<28;i++){ float t=t0+st*(float(i)+j); vec3 q=eye+d*t; float best=1e9, age=0.; vec3 off=vec3(0); float R=1.;
            for(int k=0;k<${NODES - 1};k++){ vec3 a=node[k].xyz,u=node[k+1].xyz-a; float s=clamp(dot(q-a,u)/max(dot(u,u),1e-5),0.,1.); vec3 o=q-a-u*s; float ag=mix(node[k].w,node[k+1].w,s), r=wide(ag), x=dot(o,o)/(r*r); if(x<best){ best=x; age=ag; off=o; R=r; } }
            float x=sqrt(best); if(x>1.12) continue; float n=billow(q+vec3(0,-age*1.5,0)); float dens=smoothstep(.02,.42,1.02-x+(n-.56)*1.75)*smoothstep(.0,.09,age)*(1.-smoothstep(cut-.55,cut,time-age))*.62/(1.+1.25*age)*smokeLeft; if(dens<.0004) continue;
            float c=dot(off,sunDir)/R, reach=max(0.,sqrt(max(0.,1.-best+c*c))-c); float od=dens*R*reach; vec3 L=sunTint*lit*(exp(-od*.9)*ph*2.+exp(-od*.2)*.05)+sky*(.30+.22*clamp(off.y/R,-1.,1.)); vec3 fl=fireAt-q; L+=fireLight*.055/(dot(fl,fl)+20.); L+=vec3(9.,3.1,.7)*exp(-age*15.);
            float e=exp(-dens*st); col+=T*(1.-e)*L; T*=e; if(t<flameZ) flameT=T; if(T<.01) break; } } }
      // Fire: a white-hot core with standing shock diamonds inside a torn orange sheath.
      vec3 fire=vec3(0); for(int k=0;k<4;k++){ float P=thrust[k].w; if(P<.01) continue; float rad=flame[k].w, L=rad*(k<2?44.:24.)*(.35+.65*P); vec3 o=flame[k].xyz,u=thrust[k].xyz; vec2 g=gap(d,o,o+u*L); float B=rad*3.4; if(g.x>B) continue; float a=dot(o-eye,d), b=dot(o+u*L-eye,d); float t0=max(0.,min(a,b)-B), t1=min(far,max(a,b)+B); float mid=g.y, hw=min((t1-t0)*.5,B*1.1/max(.12,length(cross(d,u)))); t0=max(t0,mid-hw); t1=min(t1,mid+hw); if(t1<=t0) continue; float st=(t1-t0)/20.;
        for(int i=0;i<20;i++){ vec3 q=eye+d*(t0+st*(float(i)+j)); float s=dot(q-o,u), zz=s/L; if(zz<-.01||zz>1.) continue; vec3 of=q-o-u*s; float r=length(of)/rad; float n=texture(puff,of/rad*.16+u*(s/rad*.055-time*2.6)+float(k)*.37).r;
          float w=(.8+1.5*zz)*(1.-.55*zz*zz); float tear=(n-.5)*(.3+2.4*zz); float sheath=smoothstep(1.,.15,(r+tear)/(w*1.5))*pow(1.-zz,1.1); float core=exp(-r*r/(w*w*.2))*exp(-zz*4.6); float spacing=rad*4.4; float beat=pow(.5+.5*cos(PI2*s/spacing+.6),5.)*exp(-zz*3.4)*exp(-r*r*3.2);
          vec3 em=vec3(1.,.27,.04)*sheath*15.*mix(1.,.5,zz)+vec3(1.,.58,.22)*sheath*sheath*(1.-zz)*24.+vec3(1.,.86,.72)*core*62.+vec3(.72,.86,1.)*beat*88.+vec3(.25,.42,1.)*exp(-pow((r-.95*w)*3.,2.))*exp(-zz*10.)*6.; fire+=em*P*st/(rad*2.2); } }
      col+=fire*flameT; float a=1.-T; gl_FragColor=vec4(col,a);
    }`, { ...shared, depthMap: { value: depth }, puff: { value: puff }, unproject: { value: new THREE.Matrix4() }, node: { value: nodes }, flame: { value: flames }, thrust: { value: thrust }, blast: { value: blasts }, blastAge: { value: blastAge }, carAt: { value: new THREE.Vector3() }, cut: { value: FLIGHT.land - 1.35 }, time: { value: 0 }, smokeLeft: { value: 0 }, lit: { value: 1 } },
    { transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
  const lights = [new THREE.PointLight(0xffa050, 0, 0, 2), new THREE.PointLight(0xffa050, 0, 0, 2)], v = new THREE.Vector3(), w = new THREE.Vector3(), q = new THREE.Quaternion(), WARM = new THREE.Color(1, 0.55, 0.22);
  const spot = (s, local, out) => out.fromArray(local).multiplyScalar(3).applyQuaternion(s.carQ).add(s.car);
  /** Sets everything for `t` seconds into the flight shot; `steps` is that shot's track. Returns false when nothing burns. */
  function set(steps, t, ground) {
    const { ignite, land } = FLIGHT, on = steps && t > 0.3 && t < 13.4; material.uniforms.smokeLeft.value = 0; shared.fireLight.value.setRGB(0, 0, 0); for (const l of lights) l.intensity = 0; if (!on) return false;
    const now = at(steps, t / STEP), { main, retro } = throttle(t); material.uniforms.time.value = t; material.uniforms.carAt.value.copy(now.car).addScaledVector(shared.eye.value.clone().sub(now.car).normalize(), 9);
    MAIN.forEach((o, k) => { spot(now, o, v); flames[k].set(v.x, v.y, v.z, 0.46); w.set(0, -0.05, -1).normalize().applyQuaternion(now.carQ); thrust[k].set(w.x, w.y, w.z, main); });
    RETRO.forEach((o, k) => { spot(now, o, v); flames[k + 2].set(v.x, v.y, v.z, 0.34); w.set(0, -1, 0).applyQuaternion(now.carQ); thrust[k + 2].set(w.x, w.y, w.z, retro); });
    // Smoke: laid down from the moment the engines light until they stop, close together near the car.
    const born = 0.8, last = land, oldest = Math.max(0.01, t - born), youngest = Math.max(0, t - last);
    for (let k = 0; k < NODES; k++) { const f = k / (NODES - 1), age = youngest + (oldest - youngest) * f * f, when = Math.max(born, t - age), s = at(steps, when / STEP), jets = when > land - 1.45; spot(s, jets ? [0, 0, 0] : [0, 0.3, -2.3], v); if (when < ignite + 0.1) v.addScaledVector(w.set(0, 0, -1).applyQuaternion(s.carQ), 7); v.x += age * 1.6; v.z += age * 1.1; v.y += age * 0.35; nodes[k].set(v.x, v.y, v.z, age); }
    material.uniforms.smokeLeft.value = 1 - smooth(9.8, 13.2, t);
    const pad = steps[0].car, stop = steps[steps.length - 1].car; spot(steps[0], [0, 0, -3.4], v); blasts[0].set(v.x, ground(v.x, v.z), v.z, Math.exp(-Math.max(0, t - ignite) * 0.62) * smooth(0.8, 1.1, t)); blasts[1].set(stop.x, stop.y, stop.z, Math.exp(-Math.max(0, t - land) * 3) * smooth(land - 0.75, land - 0.4, t)); blastAge.set(t - 0.85, t - (land - 0.75), 0, 0); void pad;
    const k = main * 9500 + retro * 7000, from = main > retro ? flames[0] : flames[2], to = main > retro ? thrust[0] : thrust[2]; v.set(from.x, from.y, from.z); if (main > retro) v.add(w.set(flames[1].x, flames[1].y, flames[1].z)).multiplyScalar(0.5); v.addScaledVector(w.set(to.x, to.y, to.z), 3.2); shared.fireAt.value.copy(v);
    shared.fireLight.value.copy(WARM).multiplyScalar(k * (0.86 + 0.14 * flutter(t * 1.7))); lights[0].position.copy(v); lights[0].color.copy(WARM); lights[0].intensity = shared.fireLight.value.r * 0.8; void q;
    return true;
  }
  return { material, set, lights };
}

/** Two small engine bells that slide out from under the bumper as the engines light. */
export function createBells() {
  const g = new THREE.Group(), steel = new THREE.MeshStandardMaterial({ color: 0x8c8f94, metalness: 0.95, roughness: 0.28, side: THREE.DoubleSide }), hot = new THREE.MeshStandardMaterial({ color: 0x33241c, metalness: 0.8, roughness: 0.5, side: THREE.DoubleSide, emissive: 0xff5a18, emissiveIntensity: 0 });
  const curve = Array.from({ length: 14 }, (_, i) => { const f = i / 13; return new THREE.Vector2(0.045 + 0.085 * Math.sqrt(f), -0.24 * f); });
  for (const x of [0.4, -0.4]) { const bell = new THREE.Mesh(new THREE.LatheGeometry(curve, 40), steel), inner = new THREE.Mesh(new THREE.LatheGeometry(curve.map((p) => new THREE.Vector2(p.x * 0.94, p.y)), 40), hot), neck = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.3, 24), steel); neck.position.y = 0.14; const one = new THREE.Group(); one.add(bell, inner, neck); one.rotation.x = Math.PI / 2; one.position.set(x, 0.36, -1.84); for (const m of [bell, neck]) m.castShadow = true; g.add(one); }
  g.userData.set = (t, main) => { const out = t === null ? 0 : smooth(0.05, 0.42, t) * (1 - smooth(FLIGHT.land + 0.2, FLIGHT.land + 0.7, t)); g.visible = out > 0.001; g.position.z = 0.5 * (1 - out); hot.emissiveIntensity = main * 9; };
  g.userData.set(null, 0); return g;
}
