import * as THREE from 'three';
import { SUN } from '../../../gfx/sun';
import { ANIME_GLSL } from '../../../gfx/fx/anime';
import { W, type BiomeDef } from '../config';
import { getWildTex } from '../tex';

export function mkTerrainMat(b: BiomeDef): THREE.ShaderMaterial {
  const tx = getWildTex();
  return new THREE.ShaderMaterial({
    uniforms: {
      uTrailT: { value: tx.gravel }, uGrassT: { value: tx.grass }, uCliffT: { value: tx.cliff },
      uTrail: { value: new THREE.Color(b.trail) }, uGrass: { value: new THREE.Color(b.grass) },
      uGrassD: { value: new THREE.Color(b.grassDeep) }, uCliff: { value: new THREE.Color(b.cliff) },
      uDeep: { value: new THREE.Color(b.deep) }, uShad: { value: new THREE.Color(b.shadow) },
      uWatS: { value: new THREE.Color(b.waterS) }, uWatD: { value: new THREE.Color(b.waterD) },
      uSky: { value: new THREE.Color(b.skyHor) }, uTrailHW: { value: W.trailHW },
      uSunDir: SUN.dir, uSunCol: SUN.col, uFogCol: SUN.fog, uFogSun: SUN.fogS, uFogD: SUN.fogD, uTime: SUN.time,
    },
    vertexShader: /* glsl */ `
      attribute float aTrailDist, aSlope, aDip, aRidge, aRiverDist, aRiverHalfW, aPitDepth;
      varying vec3 vWP, vN;
      varying float vTD, vSl, vDip, vRd, vRvD, vRvW, vPit;
      void main(){
        vec4 wp = modelMatrix * vec4(position, 1.);
        vWP = wp.xyz; vN = normalize(mat3(modelMatrix) * normal);
        vTD = aTrailDist; vSl = aSlope; vDip = aDip; vRd = aRidge;
        vRvD = aRiverDist; vRvW = aRiverHalfW; vPit = aPitDepth;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uTrailT, uGrassT, uCliffT;
      uniform vec3 uTrail, uGrass, uGrassD, uCliff, uDeep, uShad, uWatS, uWatD, uSky, uSunDir, uSunCol, uFogCol, uFogSun;
      uniform float uFogD, uTrailHW, uTime;
      varying vec3 vWP, vN;
      varying float vTD, vSl, vDip, vRd, vRvD, vRvW, vPit;
      ${ANIME_GLSL}
      vec3 triRock(vec3 wp, vec3 N){
        vec3 w = pow(abs(N), vec3(3.)); w /= max(w.x + w.y + w.z, 0.001);
        return texture2D(uCliffT, wp.zy * 0.085).rgb * w.x
             + texture2D(uCliffT, wp.xz * 0.085).rgb * w.y
             + texture2D(uCliffT, wp.xy * 0.085).rgb * w.z;
      }
      void main(){
        vec3 N = normalize(vN), V = normalize(cameraPosition - vWP);
        vec3 tGr = texture2D(uTrailT, vWP.xz * 0.34).rgb;
        vec3 tGs = texture2D(uGrassT, vWP.xz * 0.14).rgb;
        vec3 tCl = triRock(vWP, N);
        float mm = aNoise(vWP.xz * 0.035), md = aNoise(vWP.xz * 0.16);
        vec3 gCol = mix(uGrassD, uGrass, clamp(mm * 0.72 + vRd * 0.42, 0., 1.)) * mix(vec3(0.92), tGs * 1.16, 0.65) * (0.94 + 0.12 * md);
        float sb = aNoise(vec2(vWP.y * 0.22, (vWP.x + vWP.z) * 0.02));
        vec3 rCol = mix(uCliff, uDeep, clamp((vSl - 0.85) * 0.48 + (1. - sb) * 0.28, 0., 0.62)) * tCl * 1.22 * (0.9 + 0.14 * sin(vWP.y * 0.72 + sb * 4.5));
        float rMask = smoothstep(0.66, 0.98, vSl + (mm - 0.5) * 0.18);
        vec3 tCol = mix(gCol, rCol, rMask);
        float en = (aNoise(vWP.xz * 1.05) - 0.5) * 0.34 + (aNoise(vWP.xz * 2.85) - 0.5) * 0.12;
        float td = vTD + en;
        float tMask = 1. - smoothstep(uTrailHW - 0.24, uTrailHW + 0.26, td);
        float ao = 1. - 0.18 * exp(-pow((td - uTrailHW) * 2.3, 2.));
        vec3 pCol = uTrail * tGr * 1.2 * (1.09 - 0.14 * clamp(vTD / max(0.1, uTrailHW), 0., 1.));
        if (vDip > 0.08) pCol = mix(pCol, uDeep * 0.92, clamp(vDip * 0.55, 0., 0.72));
        vec3 alb = mix(tCol * ao, pCol, tMask * mix(0.96, 0.76, rMask));
        if (vPit > 0.02) alb = mix(alb, mix(uDeep * 0.72, uCliff * 0.76, 0.35) * tGr, smoothstep(0.05, 0.55, vPit));
        float rEdge = vRvD - vRvW + en * 0.55;
        float wet = 1. - smoothstep(0., 1.65, rEdge), body = 1. - smoothstep(-0.35, 0.22, rEdge);
        if (wet > 0.01) alb = mix(alb, mix(uDeep, uCliff, 0.42) * tGr * 0.8, wet * 0.85);
        float cs = cloudShadowAt(vWP.xz, uTime);
        vec3 lit = mix(alb * mix(vec3(0.45), uShad * 1.12, 0.65), alb * uSunCol * 1.18, smoothstep(-0.18, 0.65, dot(N, uSunDir)) * cs) * mix(0.88, 1.08, vRd);
        if (body > 0.01) {
          float fA = aNoise(vec2(vWP.x * 1.6, vWP.z * 0.85 - uTime * 3.4));
          float fB = aNoise(vec2(vWP.x * 3.2 + fA, vWP.z * 1.75 - uTime * 4.8));
          float ca = pow(1. - abs(fB * 2. - 1.), 2.8);
          float cm = clamp(1. - vRvD / max(0.2, vRvW), 0., 1.);
          vec3 wt = mix(uWatS, uWatD, cm * 0.65) + vec3(0.85, 0.96, 1.) * ca * 0.34;
          wt = mix(wt, uSky * 1.08, pow(1. - max(dot(N, V), 0.), 2.5) * 0.46);
          wt = mix(wt, vec3(0.95, 0.99, 1.), smoothstep(0.55, 0.92, (1. - cm) + (fB - 0.5) * 0.35) * 0.55);
          lit = mix(lit, wt * mix(0.75, 1.12, cs), body * 0.82);
        }
        gl_FragColor = vec4(applyAnimeFog(lit, vWP, cameraPosition, uSunDir, uFogCol, uFogSun, uFogD), 1.);
      }`,
  });
}

export function syncTerrainMat(m: THREE.ShaderMaterial, b: BiomeDef) {
  const u = m.uniforms;
  u.uTrail.value.setHex(b.trail); u.uGrass.value.setHex(b.grass); u.uGrassD.value.setHex(b.grassDeep);
  u.uCliff.value.setHex(b.cliff); u.uDeep.value.setHex(b.deep); u.uShad.value.setHex(b.shadow);
  u.uWatS.value.setHex(b.waterS); u.uWatD.value.setHex(b.waterD); u.uSky.value.setHex(b.skyHor);
}
