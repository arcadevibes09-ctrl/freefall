import * as THREE from 'three';
import { smooth } from '../../core/math';
import { Rng } from '../../core/rng';
import { merge } from '../../gfx/geo';
import { blotchTex } from '../../gfx/tex2d';
import { taperedTube } from '../../gfx/tube';

const VERT = `attribute float aDepth; varying float vD; varying vec3 vP, vN, vV;
void main(){ vD=aDepth; vP=position; vN=normalize(normalMatrix*normal); vec4 mv=modelViewMatrix*vec4(position,1.); vV=-mv.xyz; gl_Position=projectionMatrix*mv; }`;

const FRAG = `uniform sampler2D uN; uniform float uT, uG, uA, uH; varying float vD; varying vec3 vP, vN, vV;
void main(){
  vec3 vd=normalize(vV); vec2 ps=clamp(vd.xy/max(abs(vd.z),0.45), vec2(-1.1), vec2(1.1));
  float isL=smoothstep(0.56,0.80,vD); vec2 uv0=vP.xy*1.45+vP.z*0.75+ps*(0.45*isL), uvD=vP.xy*1.1+ps*(1.05*isL);
  vec2 fl=(texture2D(uN,uv0*0.75+vec2(uT*0.005,-uT*0.004)).rg-0.5)*0.18;
  float n1=texture2D(uN,uv0+fl).r, n2=texture2D(uN,uv0*2.5-fl*0.7).g, nD=texture2D(uN,uvD*1.35+vec2(-uT*0.004,uT*0.006)).r;
  float pu=0.8+0.2*sin(uT*0.55-length(uv0)*3.+n1*4.2);
  vec3 burnt=vec3(0.048,0.036,0.032)*(0.28+0.72*max(dot(vN,normalize(vec3(-0.35,0.55,0.75))),0.))*(0.65+0.6*n2);
  burnt+=vec3(0.46,0.038,0.012)*smoothstep(0.24,0.7,vD)*(1.-isL)*(0.35+0.85*uG*smoothstep(-0.1,0.55,vP.y))*(0.55+0.45*n1)*pu*uH;
  float dg=(1.-smoothstep(0.18,0.82,nD))*pu;
  vec3 lv=mix(vec3(0.28,0.022,0.009),vec3(0.64,0.052,0.014),smoothstep(0.12,0.56,dg));
  lv=mix(lv,vec3(0.96,0.135,0.024),smoothstep(0.56,0.95,dg));
  lv=mix(lv,vec3(0.014,0.007,0.007),smoothstep(0.62,0.76,n1*0.55+n2*0.45)*0.86)*(0.72+0.38*smoothstep(0.74,1.,vD))*uH;
  gl_FragColor=vec4(mix(burnt,lv,isL),uA);
}`;

interface Pack { cav: THREE.BufferGeometry; br: THREE.BufferGeometry; }
let assets: { nTex: THREE.CanvasTexture; fl: Pack; wl: Pack; brM: THREE.MeshStandardMaterial } | null = null;

function buildPack(rx: number, ry: number, zR: number, zF: number, ground: boolean, slope: number, seed: number): Pack {
  const rng = new Rng(seed), segs = 40, str = segs + 1, rings = 10, drop = Math.max(0.01, zR - zF);
  const yS = (t: number) => ground ? t * drop * Math.sin(slope) * 0.92 : 0;
  const pc = Array.from({ length: str }, (_, i) => {
    const a = (i === segs ? 0 : i / segs) * 6.2832, ca = Math.cos(a), sa = Math.sin(a), ex = ground ? 0.54 : 0.8;
    const pn = ground ? 1 : 0.82 + 0.18 * Math.cos(a * 2), wv = Math.sin(a * 5 + 0.4) * 0.034 + Math.cos(a * 9 - 0.7) * 0.02;
    return { x: Math.sign(ca) * Math.pow(Math.abs(ca), ex) * rx * pn + ca * wv, y: Math.sign(sa) * Math.pow(Math.abs(sa), ex) * ry + sa * wv, nx: ca, ny: sa };
  });
  const pos: number[] = [], uv: number[] = [], dep: number[] = [], idx: number[] = [];
  for (let k = 0; k < rings; k++) for (let i = 0; i <= segs; i++) {
    const q = pc[i], a = (i === segs ? 0 : i / segs) * 6.2832, sp = (ground ? 0.24 : 0.22) * (0.76 + 0.24 * Math.sin(a * 6 + 0.7));
    let x = q.x, y = q.y, z = 0, dv = 0;
    if (k === 0) { x += q.nx * sp; y += q.ny * sp; z = 0.004; }
    else if (k === 1) { x += q.nx * sp * 0.45; y += q.ny * sp * 0.45; z = zR * 0.65; dv = 0.12; }
    else if (k === 2) { x += q.nx * 0.02; y += q.ny * 0.02; z = zR; dv = 0.24; }
    else if (k <= 7) { const t = (k - 2) / 5, iw = 1 - 0.18 * t; x = (q.x - q.nx * 0.02) * iw; y = (q.y - q.ny * 0.02) * iw + yS(t); z = THREE.MathUtils.lerp(zR * 0.92, zF + 0.015, Math.pow(t, 0.88)); dv = 0.28 + 0.36 * t; }
    else if (k === 8) { x = (q.x - q.nx * 0.02) * 0.8; y = (q.y - q.ny * 0.02) * 0.8 + yS(1); z = zF; dv = 0.84; }
    else { x *= 0.05; y = y * 0.05 + yS(1); z = zF; dv = 1; }
    pos.push(x, y, z); uv.push((i / segs) * 2, k / 9); dep.push(dv);
  }
  for (let k = 0; k < rings - 1; k++) for (let i = 0; i < segs; i++) { const a = k * str + i, c = a + str; idx.push(a, a + 1, c, a + 1, c + 1, c); }
  const cav = new THREE.BufferGeometry();
  cav.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  cav.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  cav.setAttribute('aDepth', new THREE.Float32BufferAttribute(dep, 1));
  cav.setIndex(idx); cav.computeVertexNormals();

  const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const brs: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 12; i++) {
    const q = pc[Math.floor((i / 12) * segs)], a = Math.atan2(q.ny, q.nx) + rng.range(-0.3, 0.3), ln = rng.range(0.24, 0.44), r = rng.range(0.02, 0.034);
    const p0 = V(q.x - q.nx * 0.02, q.y - q.ny * 0.02, zR * 0.9);
    const p1 = V(p0.x + Math.cos(a) * ln * 0.5, p0.y + Math.sin(a) * ln * 0.5, p0.z * 0.5);
    const p2 = V(p0.x + Math.cos(a) * ln, p0.y + Math.sin(a) * ln, 0.006);
    brs.push(taperedTube([p0, p1, p2], r, r * 0.25, 6, 4, 0.2));
  }
  return { cav, br: merge(brs) };
}

export class Rift {
  readonly group = new THREE.Group();
  readonly center = new THREE.Vector3();
  active = false; glow = 0;
  private mat: THREE.ShaderMaterial;
  private cavM: THREE.Mesh; private brM: THREE.Mesh;
  private ph = Math.random() * 6.283; private isFloor = true;

  constructor(private scene: THREE.Scene, slope: number) {
    if (!assets) {
      const wt = blotchTex(612, '#2d1e15', 'rgba(8,5,4,0.55)', true, 128);
      assets = {
        nTex: blotchTex(62270, '#787878', 'rgba(18,18,18,0.45)', false, 256),
        fl: buildPack(0.75, 0.78, 0.06, -0.68, true, slope, 8842),
        wl: buildPack(0.32, 0.86, 0.16, 0.008, false, slope, 8843),
        brM: new THREE.MeshStandardMaterial({ color: 0x1b130e, map: wt, bumpMap: wt, bumpScale: 0.04, roughness: 0.56, metalness: 0.08 }),
      };
    }
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uN: { value: assets.nTex }, uT: { value: 0 }, uG: { value: 1 }, uA: { value: 1 }, uH: { value: 1 } },
      vertexShader: VERT, fragmentShader: FRAG, transparent: true, side: THREE.DoubleSide,
    });
    this.cavM = new THREE.Mesh(assets.fl.cav, this.mat);
    this.brM = new THREE.Mesh(assets.fl.br, assets.brM);
    this.cavM.frustumCulled = this.brM.frustumCulled = false;
    this.group.add(this.cavM, this.brM); this.group.visible = false; scene.add(this.group);
  }

  private pack(fl: boolean) {
    this.isFloor = fl; const p = fl ? assets!.fl : assets!.wl;
    this.cavM.geometry = p.cav; this.brM.geometry = p.br; this.mat.uniforms.uG.value = fl ? 1 : 0;
  }

  setupFloor(t0: number, len: number, half: number, D: number, R: number, slope: number, sc: number) {
    this.active = true; this.pack(true);
    const yc = -(t0 + (len + 1) / 2) * R, zc = -(t0 + len / 2) * D;
    this.center.set(0, yc + 0.15, zc);
    this.group.position.set(0, yc, zc); this.group.rotation.set(-Math.PI / 2 - slope, 0, 0, 'YXZ');
    this.group.scale.set((half / 0.85) * sc, ((len * D * 0.54) / 0.78) * sc, 1); this.group.visible = true;
  }

  setupCeil(tM: number, half: number, D: number, R: number, H: number, slope: number, sc: number) {
    this.active = true; this.pack(false);
    const yc = -tM * R + H - 0.01, zc = -tM * D;
    this.center.set(0, yc - 0.24, zc);
    this.group.position.set(0, yc, zc); this.group.rotation.set(Math.PI / 2 - slope, 0, 0, 'YXZ');
    this.group.scale.set((half / 0.85) * 1.15 * sc, 0.95 * sc, 1); this.group.visible = true;
  }

  release() { this.active = false; this.glow = 0; this.group.visible = false; }

  update(time: number, cam: THREE.Vector3, far: number) {
    if (!this.active) { this.glow = 0; return; }
    const d = cam.z - this.center.z;
    const vis = (1 - smooth(far * 0.78, far * 1.3, Math.abs(d))) * (d < 0 ? 1 - smooth(2.5, 7.5, -d) : 1);
    this.group.visible = vis > 0.01;
    if (!this.group.visible) { this.glow = 0; return; }
    const th = 0.86 + 0.14 * Math.sin(time * 1.1 + this.ph);
    this.glow = vis * th * (this.isFloor ? 1 : 0.65);
    this.mat.uniforms.uT.value = time; this.mat.uniforms.uA.value = vis; this.mat.uniforms.uH.value = th;
  }

  dispose() { this.scene.remove(this.group); this.mat.dispose(); }
}
