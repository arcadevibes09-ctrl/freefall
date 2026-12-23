export const ANIME_GLSL = /* glsl */ `
float aHash(vec2 p){
  p = floor(p + 0.5) + vec2(17., 31.);
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float aNoise(vec2 p){
  vec2 i = floor(p), f = fract(p), u = f * f * (3. - 2. * f);
  return mix(
    mix(aHash(i), aHash(i + vec2(1., 0.)), u.x),
    mix(aHash(i + vec2(0., 1.)), aHash(i + vec2(1., 1.)), u.x),
    u.y
  );
}
float cloudShadowAt(vec2 xz, float time){
  vec2 p = xz * 0.0115 + vec2(time * 0.022, time * 0.014);
  float c = aNoise(p) * 0.65 + aNoise(p * 2.15 + 3.7) * 0.35;
  return mix(0.68, 1.0, smoothstep(0.42, 0.72, c));
}
vec3 applyAnimeFog(vec3 col, vec3 wp, vec3 cam, vec3 sDir, vec3 fCol, vec3 fSun, float fDens){
  vec3 toF = wp - cam;
  float dist = length(toF);
  float sunAmt = pow(max(dot(toF / max(dist, 0.001), sDir), 0.), 4.);
  vec3 skyF = mix(fCol, fSun, sunAmt * 0.68);
  float dF = 1. - exp(-pow(dist * fDens, 1.65));
  float vD = clamp((cam.y - wp.y - 16.) / 88., 0., 1.);
  return mix(col, skyF, clamp(dF + vD * vD * 0.42, 0., 0.94));
}`;
