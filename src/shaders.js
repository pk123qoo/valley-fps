/** Small fill added to every lightmap lookup: keeps interiors and deep forest shade readable. */
export const AMBIENT = 'vec3(.055, .062, .068)';
const TAIL = `
  #include <tonemapping_fragment>
  #include <colorspace_fragment>`;
const FOG = `
  uniform vec3 uFogColor; uniform float uFog;
  vec3 fogged(vec3 c, float d){ float f = d * uFog; return mix(uFogColor, c, exp(-f * f)); }`;
const HASH = `
  float hash(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }`;
// Interleaved gradient noise, for dithered LOD cross-fades
const IGN = `float ign(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }`;
// People: bones move the vertices (three sets USE_SKINNING for skinned meshes)
const SKIN = `
  #include <skinning_pars_vertex>`, SKINNED = `
      vec3 transformed = position, objectNormal = normal;
      #include <skinbase_vertex>
      #include <skinnormal_vertex>
      #include <skinning_vertex>
`;
const HEIGHT = `
  uniform highp sampler2D uHeight; uniform float uSize;
  float heightAt(vec2 xz){
    vec2 f = clamp(xz + uSize * .5, 0., uSize - .001); ivec2 i = ivec2(f); f -= vec2(i);
    float a = texelFetch(uHeight, i, 0).r, b = texelFetch(uHeight, i + ivec2(1, 0), 0).r, c = texelFetch(uHeight, i + ivec2(0, 1), 0).r, d = texelFetch(uHeight, i + ivec2(1), 0).r;
    return f.x >= f.y ? a + (b - a) * f.x + (d - b) * f.y : a + (d - c) * f.x + (c - a) * f.y;
  }`;

// Rings and trails on the water (src/ripples.js). uRippleAt: middle x, z and width of the map in metres.
const RIPPLE = `
  uniform sampler2D uRipple; uniform vec3 uRippleAt;
  vec4 rippleAt(vec2 p){ vec2 q = (p - uRippleAt.xy) / uRippleAt.z + .5; return any(greaterThan(abs(q - .5), vec2(.5))) ? vec4(0.) : texture2D(uRipple, q); }`;

export const terrain = {
  vertexShader: `
    varying vec3 vP; varying float vD;
    void main(){ vP = position; vec4 mv = viewMatrix * vec4(position, 1.); vD = length(mv.xyz); gl_Position = projectionMatrix * mv; }`,
  fragmentShader: `
    uniform sampler2D uMacro, uLight, uSplat, uGrass, uForest, uRock, uDirt, uNoise; uniform float uSize, uTime;
    varying vec3 vP; varying float vD; ${FOG} ${RIPPLE}
    void main(){
      vec2 uv = vec2(vP.x, -vP.z) / uSize + .5;
      vec3 s = texture2D(uSplat, uv).rgb, m = texture2D(uMacro, uv).rgb, l = texture2D(uLight, uv).rgb * 2. + ${AMBIENT};
      vec2 p = vP.xz; vec3 n = texture2D(uNoise, p / 23.).rgb - .5;
      // Tiles are divided by their mean colour, so they add detail on top of the baked macro colour
      vec3 g = texture2D(uGrass, p / 2.3).rgb / vec3(.118, .148, .045);
      vec3 f = texture2D(uForest, p / 2.6).rgb / vec3(.105, .075, .042);
      vec3 r = texture2D(uRock, p / 4.7).rgb / vec3(.215, .205, .185);
      vec3 d = texture2D(uDirt, p / 2.9).rgb / vec3(.20, .155, .108);
      vec3 w = clamp((s - .5 + n * .55 + (vec3(f.g, r.g, d.g) - 1.) * .16) * 3.2 + .5, 0., 1.);
      vec3 t = mix(mix(mix(g, f, w.x), d, w.z), r, w.y);
      // Large-scale resample breaks up visible tiling in the distance
      t *= mix(1., texture2D(uRock, p / 31.).g / .205, .35);
      vec3 c = m * t * (1. + n.x * .35);
      float wet = smoothstep(.55, .05, vP.y); c *= 1. - .5 * wet;
      if (vP.y < 0.) {      // the river bed: stones stand out, and the surface above gathers the sun into a moving net
        c *= mix(vec3(1.), clamp(r * r, 0., 2.6), .55) * 1.35; vec2 k = p * .42 + n.xy * .25; float a = texture2D(uNoise, k + vec2(uTime * .021, uTime * .013)).r, b = texture2D(uNoise, k * 1.27 - vec2(uTime * .017, -uTime * .019)).g;
        float net = pow(1. - min(1., abs(a - b) * 5.), 5.), e = .14, h = rippleAt(p).r, ring = (4. * h - rippleAt(p + vec2(e, 0.)).r - rippleAt(p - vec2(e, 0.)).r - rippleAt(p + vec2(0., e)).r - rippleAt(p - vec2(0., e)).r) * 60.;
        c *= 1. + (net * 1.1 + clamp(ring, -.35, 1.2)) * smoothstep(.25, .7, l.g) * smoothstep(0., -.25, vP.y) * exp(vP.y * .3);
      }
      gl_FragColor = vec4(fogged(c * l, vD), 1.); ${TAIL}
    }`,
};

export const road = {
  vertexShader: `
    varying vec3 vP; varying vec2 vUv; varying float vD;
    void main(){ vP = position; vUv = uv; vec4 mv = viewMatrix * vec4(position, 1.); vD = length(mv.xyz); gl_Position = projectionMatrix * mv; }`,
  fragmentShader: `
    uniform sampler2D uAsphalt, uLight, uNoise; uniform float uSize, uHalf; varying vec3 vP; varying vec2 vUv; varying float vD; ${FOG}
    float line(float x, float c, float w){ float a = fwidth(x) * .7; return 1. - smoothstep(w - a, w + a, abs(x - c)); }
    void main(){
      vec3 c = texture2D(uAsphalt, vP.xz / 4.).rgb * 1.15; float n = texture2D(uNoise, vP.xz / 5.).r, x = vUv.x;
      float paint = max(line(abs(x), uHalf - .35, .06), line(x, 0., .065) * step(fract(vUv.y / 9.), .45)) * smoothstep(.33, .52, n);
      c = mix(c, vec3(.52, .50, .45), paint * .8);
      c = mix(c, vec3(.17, .135, .095), smoothstep(uHalf - .5, uHalf + .05, abs(x) + (n - .5) * .9) * .85);
      vec3 l = texture2D(uLight, vec2(vP.x, -vP.z) / uSize + .5).rgb * 2. + ${AMBIENT};
      gl_FragColor = vec4(fogged(c * l, vD), 1.); ${TAIL}
    }`,
};

const PLANT_LIGHT = `
  uniform vec3 uSun, uSunColor, uSkyColor, uGroundColor;
  vec3 plantLight(vec3 n, float ao, float wrap){
    float d = max((dot(n, uSun) + wrap) / (1. + wrap), 0.);
    return mix(uGroundColor, uSkyColor, n.y * .5 + .5) * ao + uSunColor * d * smoothstep(.15, .85, ao);
  }`;

export const plant = {
  vertexShader: `
    attribute vec4 iPos; attribute float iYaw; attribute vec2 uv1;
    uniform float uTime, uWrap, uSway, uTrans; varying vec2 vUv; varying vec3 vL; varying vec3 vT; varying float vD; ${PLANT_LIGHT} ${HASH}
    void main(){
      float c = cos(iYaw), s = sin(iYaw); mat3 R = mat3(c, 0., -s, 0., 1., 0., s, 0., c);
      vec3 p = R * position * iPos.w; vec3 n = normalize(R * normal);
      #ifdef ROCK
        float ao = .45 + .55 * smoothstep(-.5, .5, position.y);
      #else
        float ao = mix(.34, 1., uv1.x), w = (1. - uv1.y) * uSway, ph = uTime * 1.5 + iPos.x * .3 + iPos.z * .2;
        p.xz += vec2(sin(ph + position.y), cos(ph * .83 + position.x)) * .07 * w; p.y += sin(ph * 2.3 + position.x * 3.) * .03 * w;
      #endif
      p += iPos.xyz; vUv = uv; vL = plantLight(n, ao, uWrap); vT = vec3(0.);
      #ifdef CUTOUT
        // Each tree gets its own hue; leaves between the viewer and the sun glow yellow-green
        float h = hash(floor(iPos.xz * 7.)); vL *= mix(vec3(.86, .94, .84), vec3(1.16, 1.06, .92), h) * mix(.88, 1.1, fract(h * 7.3));
        float back = max(dot(normalize(p - cameraPosition), uSun), 0.); vT = uSunColor * vec3(1.05, 1.15, .42) * pow(back, 3.) * smoothstep(.3, .9, ao) * uTrans;
      #endif
      vec4 mv = viewMatrix * vec4(p, 1.); vD = length(mv.xyz); gl_Position = projectionMatrix * mv;
    }`,
  fragmentShader: `
    uniform sampler2D uMap; uniform vec2 uFade; varying vec2 vUv; varying vec3 vL, vT; varying float vD; ${FOG} ${IGN}
    void main(){
      vec4 t = texture2D(uMap, vUv);
      #ifdef CUTOUT
        vec2 px = vUv * vec2(textureSize(uMap, 0)); float lod = max(0., .5 * log2(max(dot(dFdx(px), dFdx(px)), dot(dFdy(px), dFdy(px)))));
        if (t.a * (1. + lod * .17) < .42) discard;
        if (ign(gl_FragCoord.xy) > smoothstep(.5, 1.6, vD)) discard;   // foliage dissolves right at the lens
      #endif
      if (ign(gl_FragCoord.xy) < smoothstep(uFade.x, uFade.y, vD)) discard;
      gl_FragColor = vec4(fogged(t.rgb * (vL + vT), vD), 1.); ${TAIL}
    }`,
};

export const impostor = {
  vertexShader: `
    attribute vec4 iPos; attribute float iKind; uniform vec3 uSun; varying vec2 vUv; varying float vD, vK;
    void main(){
      vec2 to = normalize(cameraPosition.xz - iPos.xz); vec3 r = vec3(to.y, 0., -to.x);
      vec3 p = iPos.xyz + r * position.x * 8. * iPos.w + vec3(0., position.y * 16. * iPos.w, 0.);
      vUv = vec2((iKind + position.x + .5) / 4., position.y); vK = mix(.85, 1.35, dot(to, normalize(uSun.xz)) * .5 + .5);
      vec4 mv = viewMatrix * vec4(p, 1.); vD = length(mv.xyz); gl_Position = projectionMatrix * mv;
    }`,
  fragmentShader: `
    uniform sampler2D uMap; uniform vec2 uFade; varying vec2 vUv; varying float vD, vK; ${FOG} ${IGN}
    void main(){
      vec4 t = texture2D(uMap, vUv); if (t.a < .38 || ign(gl_FragCoord.xy) >= smoothstep(uFade.x, uFade.y, vD)) discard;
      gl_FragColor = vec4(fogged(t.rgb * vK * vec3(1.04, 1., .92), vD), 1.); ${TAIL}
    }`,
};

export const grass = {
  vertexShader: `
    attribute vec2 iCell; uniform sampler2D uSplat, uLight, uMask; uniform vec3 uEye; uniform float uGrid, uStep, uTime, uRadius;
    varying vec2 vUv; varying vec3 vL; varying float vD; ${HEIGHT} ${HASH}
    void main(){
      // A fixed patch of cells that wraps around the camera, so clumps stay put in the world
      vec2 c = iCell + uGrid * floor((uEye.xz / uStep - iCell) / uGrid + .5);
      float h1 = hash(c), h2 = hash(c + 17.3), h3 = hash(c + 41.7); vec2 xz = (c + vec2(h1, h2)) * uStep;
      vec2 uv0 = vec2(xz.x, -xz.y) / uSize + .5; vec3 s = textureLod(uSplat, uv0, 0.).rgb;
      float dens = (1. - s.r * .78) * (1. - smoothstep(.12, .5, s.g)) * (1. - smoothstep(.1, .45, s.b)) * (1. - textureLod(uMask, xz / uSize + .5, 0.).r);
      float dist = distance(xz, uEye.xz), k = step(h3, dens) * (1. - smoothstep(uRadius * .62, uRadius, dist)) * mix(.38, .82, h2) * mix(1., .7, s.r);
      float a = h1 * 6.283, ca = cos(a), sa = sin(a); vec3 p = vec3(position.x * ca, position.y, position.x * sa);
      if (abs(position.z) > .5) p.xz = vec2(-p.z, p.x);
      p *= vec3(1.6, 1., 1.6) * k; float g = uTime * 1.7 + xz.x * .35 + xz.y * .22;
      p.xz += vec2(sin(g), cos(g * .8)) * .1 * position.y * position.y * k; p += vec3(xz.x, heightAt(xz) - .04, xz.y);
      vUv = vec2(uv.x * .5 + step(.72, h2) * .5, uv.y); vL = (textureLod(uLight, uv0, 1.).rgb * 2. + ${AMBIENT}) * mix(.5, 1.2, position.y) * mix(vec3(.85, .95, .8), vec3(1.15, 1.05, .9), h3 / max(dens, .01));
      vec4 mv = viewMatrix * vec4(p, 1.); vD = length(mv.xyz); gl_Position = k < .01 ? vec4(2., 2., 2., 1.) : projectionMatrix * mv;
    }`,
  fragmentShader: `
    uniform sampler2D uMap; varying vec2 vUv; varying vec3 vL; varying float vD; ${FOG}
    void main(){ vec4 t = texture2D(uMap, vUv); if (t.a < .35) discard; gl_FragColor = vec4(fogged(t.rgb * vL, vD), 1.); ${TAIL} }`,
};

const SKY_LOOKUP = `
  uniform sampler2D uSky;
  vec3 skyAt(vec3 d){ return texture2D(uSky, vec2(.5 + atan(d.x, -d.z) / 6.2831853, .5 + asin(clamp(d.y, -1., 1.)) / 3.14159265)).rgb * 1.25; }`;

/** Water: height of the ripples (lower = clearer reflection), share of light reflected when looking straight down, how fast that rises towards a flat view (higher = later), and how fast the water hides its bed, per metre. */
const CALM = '.040', SHINE = '.03', RISE = '4.', MURK = '.36';
export const water = {
  vertexShader: `
    attribute vec2 flow; varying vec3 vP; varying vec2 vF; varying float vD;
    void main(){ vP = position; vF = flow; vec4 mv = viewMatrix * vec4(position, 1.); vD = length(mv.xyz); gl_Position = projectionMatrix * mv; }`,
  fragmentShader: `
    uniform sampler2D uNoise, uLight, uMirror; uniform mat4 uMirrorMatrix; uniform float uTime, uMirrorFar; uniform vec3 uSun; varying vec3 vP; varying vec2 vF; varying float vD; ${FOG} ${HEIGHT} ${SKY_LOOKUP} ${RIPPLE}
    float wave(vec2 p){ vec2 f = normalize(vF) * uTime; return texture2D(uNoise, (p - f * .9) / 5.).r + .55 * texture2D(uNoise, (p - f * 1.5) / 2.1).g + .22 * texture2D(uNoise, (p - f * .6) / .8).b; }
    void main(){
      float depth = vP.y - heightAt(vP.xz); if (depth < 0.) discard;
      float e = .06 + vD * .004, h = wave(vP.xz); float amp = ${CALM} / (1. + vD * .02);
      vec3 n = normalize(vec3((h - wave(vP.xz + vec2(e, 0.))) * amp / e, 1., (h - wave(vP.xz + vec2(0., e))) * amp / e));
      // Rings from bodies in the water; their trail breaks the surface up
      vec4 w = rippleAt(vP.xz); float g = .11; vec2 tilt = vec2(rippleAt(vP.xz + vec2(g, 0.)).r - rippleAt(vP.xz - vec2(g, 0.)).r, rippleAt(vP.xz + vec2(0., g)).r - rippleAt(vP.xz - vec2(0., g)).r) / (2. * g) * 1.6, rough = texture2D(uNoise, vP.xz * .9 + uTime * .05).rg - .5;
      tilt /= 1. + length(tilt) * 3.5; n = normalize(n - vec3(tilt.x, 0., tilt.y) + vec3(rough.x, 0., rough.y) * w.b * .35);
      vec3 v = normalize(cameraPosition - vP), r = reflect(-v, n); r.y = abs(r.y);
      float nv = max(dot(n, v), 0.), F = min(${SHINE} + (1. - ${SHINE}) * pow(1. - nv, ${RISE}), .96);      // Fresnel: clear from above, a mirror when looked at flat (real water: .02 and 5)
      vec3 lit = texture2D(uLight, vec2(vP.x, -vP.z) / uSize + .5).rgb * 2.;
      // Mirror image, looked up where the rippled ray would be some metres on; sky (alpha 0) comes from the sky picture. Far off, a cheap stand-in for the tree line
      vec4 q = uMirrorMatrix * vec4(vP + r * 9., 1.); vec4 m = texture2D(uMirror, clamp(q.xy / q.w, .002, .998));
      vec3 refl = mix(vec3(.045, .065, .03), skyAt(r), smoothstep(.10, .42, r.y + (h - .85) * .12)); refl = mix(m.rgb + skyAt(r) * (1. - m.a), refl, smoothstep(uMirrorFar * .7, uMirrorFar * .95, vD));
      float sp = pow(max(dot(r, uSun), 0.), 420.) * 14.; refl += vec3(1., .92, .78) * sp * smoothstep(.3, .7, lit.g) * (1. - m.a);
      float a = 1. - exp(-depth * ${MURK} / sqrt(1. - (1. - nv * nv) * .565)); vec3 body = vec3(.030, .072, .060) * (.45 + lit * .9);      // light bends on its way in, so even a flat view goes down steeply
      float foam = smoothstep(.16, .0, depth - (h - .8) * .12) * .28; float al = a + F * (1. - a);
      float froth = w.b * smoothstep(.95, .35, texture2D(uNoise, vP.xz * .55 + uTime * .02).g + texture2D(uNoise, vP.xz * 1.7 - uTime * .03).r * .6 - w.b * .6) * .62; foam = max(foam, froth);
      vec3 c = (body * a * (1. - F) + refl * F) / max(al, .001); c = mix(c, mix(vec3(.55, .58, .56), vec3(.95, 1., 1.), smoothstep(.0, .3, w.b)) * lit, foam); al = max(al, foam) * smoothstep(0., .05, depth);
      gl_FragColor = vec4(fogged(c, vD), al); ${TAIL}
    }`,
};

/** Car paint, chrome and window glass: baked diffuse light plus a reflection of the baked sky. */
export const glossy = {
  vertexShader: `
    attribute vec2 uv1; varying vec3 vP, vN; varying vec2 vUv1; varying float vD;
    void main(){ vP = position; vN = normal; vUv1 = uv1; vec4 mv = viewMatrix * vec4(position, 1.); vD = length(mv.xyz); gl_Position = projectionMatrix * mv; }`,
  fragmentShader: `
    uniform vec3 uColor, uSun; uniform float uF0; uniform sampler2D uLightMap; varying vec3 vP, vN; varying vec2 vUv1; varying float vD; ${FOG} ${SKY_LOOKUP}
    void main(){
      vec3 v = normalize(cameraPosition - vP), n = normalize(vN); if (dot(n, v) < 0.) n = -n; vec3 r = reflect(-v, n);
      float F = uF0 + (1. - uF0) * pow(1. - max(dot(n, v), 0.), 5.) * step(.001, uF0);
      vec3 env = mix(vec3(.15, .14, .10), mix(vec3(.05, .07, .035), skyAt(normalize(vec3(r.x, max(r.y, .03), r.z))), smoothstep(.08, .30, r.y)), smoothstep(-.06, .04, r.y));
      #ifdef PANE
        gl_FragColor = vec4(fogged(mix(uColor, env, F), vD), mix(.30, 1., F)); ${TAIL}
      #else
        vec3 l = texture2D(uLightMap, vUv1).rgb * 2. + ${AMBIENT}; float open = smoothstep(.02, .35, l.g);
        env *= mix(.18, 1., open); env += vec3(1., .92, .78) * pow(max(dot(r, uSun), 0.), 260.) * 9. * smoothstep(.45, .8, l.g);
        gl_FragColor = vec4(fogged(uColor * l * (1. - F) + env * F, vD), 1.); ${TAIL}
      #endif
    }`,
};

export const sky = {
  vertexShader: `varying vec3 vDir; void main(){ vDir = position; vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.); gl_Position = p.xyww; }`,
  fragmentShader: `
    uniform vec3 uSun; varying vec3 vDir; ${SKY_LOOKUP}
    void main(){ vec3 d = normalize(vDir), c = skyAt(d); float s = max(dot(d, uSun), 0.); c += vec3(1., .9, .72) * (smoothstep(.99965, .99985, s) * 6. + pow(s, 900.) * .9); gl_FragColor = vec4(c, 1.); ${TAIL} }`,
};

// Vehicles: one shadow map tile each, seen from the sun. uToSun takes a place in the world to its place in the map.
const SHADE = `
  uniform highp sampler2D uShade; uniform float uTexel;
  float sunlit(vec3 s, float bias){
    float a = 0.; for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) a += step(s.z - bias, texture2D(uShade, s.xy + vec2(float(i), float(j)) * uTexel).r);
    return a / 9.; }`;
// Splits baked light into sky and sun. uOpen = 1 stands on a built floor, where the terrain's baked light does not apply.
const BAKED = `
  uniform sampler2D uLight; uniform float uOpen; const vec3 SKY = vec3(.30, .37, .46);
  vec3 bakedAt(vec2 p){ return texture2D(uLight, vec2(p.x, -p.y) / uSize + .5).rgb * 2.; }`;

export const sunDepth = {
  vertexShader: `uniform mat4 uToSun; ${SKIN}
    void main(){ ${SKINNED} gl_Position = vec4((uToSun * modelMatrix * vec4(transformed, 1.)).xyz * 2. - 1., 1.); }`,
  fragmentShader: `void main(){ gl_FragColor = vec4(1.); }`,
};

/**
 * A car that has been hit, and what came off it. aCol: colour and reflectance; aHurt: how far the paint is gone. LOOSE: lies about somewhere; otherwise it belongs to a car that stands on the shade baked under it, so the light is read from the ground beside it, towards the sun.
 */
export const wreck = {
  vertexShader: `
    attribute vec4 aCol; attribute float aHurt; varying vec3 vP, vN, vO; varying float vD, vHurt; varying vec4 vCol;
    void main(){
      vec4 p = vec4(position, 1.); vec3 n = normal; vO = position; vCol = aCol; vHurt = aHurt;
      #ifdef USE_INSTANCING
        p = instanceMatrix * p; n = mat3(instanceMatrix) * n;
      #endif
      vec4 w = modelMatrix * p; vP = w.xyz; vN = mat3(modelMatrix) * n; vec4 mv = viewMatrix * w; vD = length(mv.xyz); gl_Position = projectionMatrix * mv; }`,
  fragmentShader: `
    uniform vec3 uSun, uSunColor, uSkyColor, uGroundColor; uniform sampler2D uNoise, uLight; varying vec3 vP, vN, vO; varying float vD, vHurt; varying vec4 vCol; ${FOG} ${HEIGHT} ${SKY_LOOKUP}
    void main(){
      vec3 v = normalize(cameraPosition - vP), n = normalize(vN); vec3 base = vCol.rgb; float f0 = vCol.a; if (dot(n, v) < 0.) n = -n;
      float grain = texture2D(uNoise, vO.xy * 1.9 + vO.z * .7).r * .6 + texture2D(uNoise, vO.zy * 7.3 + vO.x * 2.1).r * .4, bare = smoothstep(.42, .62, vHurt * 1.25 - grain * .55 + .12), rub = smoothstep(.02, .45, vHurt) * (1. - bare);
      base = mix(base * (1. - .45 * rub), vec3(.125, .12, .115) * (.45 + grain), bare); f0 = mix(f0 * (1. - .6 * rub), .09, bare);
      vec3 r = reflect(-v, n), l; float F = (f0 + (1. - f0) * pow(1. - max(dot(n, v), 0.), 5.) * step(.001, f0)) * (1. - bare * .5), open, glint;
      {
        #ifdef LOOSE
          float h = max(vP.y - heightAt(vP.xz), 0.), low = 1.; vec2 q = vP.xz - uSun.xz / uSun.y * h;
        #else
          float low = mix(.42, 1., smoothstep(0., .6, vO.y)); vec2 q = vP.xz + normalize(uSun.xz) * 2.6;
        #endif
        vec3 b = texture2D(uLight, vec2(q.x, -q.y) / uSize + .5).rgb * 2.; float sky = clamp(b.g / .37, .3, 1.), lit = smoothstep(.38, .75, b.g); 
        l = (mix(uGroundColor, uSkyColor, n.y * .5 + .5) * sky + ${AMBIENT}) * low + uSunColor * max(dot(n, uSun), 0.) * lit; open = sky; glint = lit;
      }
      vec3 env = mix(vec3(.15, .14, .10), mix(vec3(.05, .07, .035), skyAt(normalize(vec3(r.x, max(r.y, .03), r.z))), smoothstep(.08, .30, r.y)), smoothstep(-.06, .04, r.y)) * mix(.18, 1., open);
      env += vec3(1., .92, .78) * pow(max(dot(r, uSun), 0.), mix(260., 40., bare)) * mix(9., 2., bare) * glint;
      vec3 tint = mix(vec3(1.), base / max(max(base.r, max(base.g, base.b)), .02), smoothstep(.10, .22, f0) * .75);      // metal colours what it mirrors
      gl_FragColor = vec4(fogged(base * l * (1. - F) + env * F * tint, vD), 1.); ${TAIL}
    }`,
};

/** Smoke and dust (src/smoke.js). iPlace: middle, size; iLook: turn, age 0 to 1, seed, how much it hides; iTone: colour, height of the ground. */
export const smoke = {
  vertexShader: `
    attribute vec4 iPlace, iLook, iTone; varying vec2 vQ, vT; varying vec4 vLook; varying vec3 vTone, vSide; varying float vD, vUp;
    void main(){
      vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]), up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]); vec3 p = iPlace.xyz + (right * position.x + up * position.y) * iPlace.w;
      float c = cos(iLook.x), s = sin(iLook.x); vQ = position.xy * 2.; vT = mat2(c, s, -s, c) * position.xy; vLook = iLook; vTone = iTone.rgb; vUp = p.y - iTone.w; vSide = (right * position.x + up * position.y) * 2.;
      vec4 mv = viewMatrix * vec4(p, 1.); vD = length(mv.xyz); gl_Position = projectionMatrix * mv; }`,
  fragmentShader: `
    uniform sampler2D uNoise; uniform vec3 uSun, uSunColor, uSkyColor; varying vec2 vQ, vT; varying vec4 vLook; varying vec3 vTone, vSide; varying float vD, vUp; ${FOG}
    void main(){
      float r = length(vQ); if (r > 1.) discard;
      float a = texture2D(uNoise, vT * .42 + vLook.z * 7. + vLook.y * .05).r, b = texture2D(uNoise, vT * 1.15 - vLook.z * 3. - vLook.y * .09).r, n = a * .65 + b * .35;
      float body = smoothstep(1., .15, r + (n - .5) * 1.1), alpha = body * smoothstep(vLook.y * .42, vLook.y * .42 + .4, n + (1. - r) * .5) * min(vLook.w * 1.25, .96); alpha *= smoothstep(-.02, .32, vUp) * smoothstep(.35, 1.6, vD); if (alpha < .004) discard;
      if (vTone.r > 1.5) {
        float heat = clamp(body * 1.25 - vLook.y * 1.05 + (n - .5) * 1.9 + .08, 0., 1.); vec3 c = mix(vec3(.03, .02, .015), mix(vec3(1.15, .16, .008), vec3(2.6, 1.05, .16), smoothstep(.45, .95, heat)), smoothstep(.04, .36, heat));
        gl_FragColor = vec4(c, min(1., alpha * .8 + smoothstep(.03, .4, heat) * body * vLook.w)); ${TAIL} return;
      }
      vec3 round = normalize(vSide + vec3(0., .25, 0.) + (n - .5) * .6); float lit = clamp(dot(round, uSun) * .5 + .5, 0., 1.);
      gl_FragColor = vec4(fogged(vTone * (uSkyColor * 1.1 + uSunColor * lit * .75), vD), alpha); ${TAIL}
    }`,
};

/** Flash of an explosion: light that is only added. */
export const flash = {
  vertexShader: `varying vec2 vQ; void main(){ vQ = position.xy * 2.; vec4 mv = modelViewMatrix * vec4(0., 0., 0., 1.); mv.xy += position.xy * length(modelMatrix[0].xyz); gl_Position = projectionMatrix * mv; }`,
  fragmentShader: `uniform float uPower; varying vec2 vQ; void main(){ float r = length(vQ), g = pow(max(0., 1. - r), 2.6); gl_FragColor = vec4(vec3(1., .72, .38) * g * uPower + vec3(1., .95, .85) * pow(max(0., 1. - r * 2.2), 2.) * uPower, 1.); }`,
};

/** Soft dark spot under a loose part. */
export const spot = {
  vertexShader: `attribute float aDark; varying vec2 vQ; varying float vA; void main(){ vQ = position.xz * 2.; vA = aDark; gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.); }`,
  fragmentShader: `varying vec2 vQ; varying float vA; void main(){ float r = max(abs(vQ.x), abs(vQ.y)) * .5 + length(vQ) * .5; gl_FragColor = vec4(0., 0., 0., smoothstep(1., .1, r) * vA); }`,
};

/** CUTOUT: hair, by the picture's alpha. GLASS: clear panes. PAINTED: vertex colours instead of textures (hands). */
export const vehicle = {
  vertexShader: `
    uniform mat4 uToSun; varying vec3 vP, vN, vS; varying vec2 vUv; varying float vD; ${SKIN}
    #ifdef PAINTED
      varying vec3 vC;
    #endif
    void main(){
      #ifdef PAINTED
        vC = color.rgb;
      #endif
      ${SKINNED}
      vec4 w = modelMatrix * vec4(transformed, 1.); vP = w.xyz; vN = normalize(mat3(modelMatrix) * objectNormal); vUv = uv; vS = (uToSun * w).xyz; vec4 mv = viewMatrix * w; vD = length(mv.xyz); gl_Position = projectionMatrix * mv; }`,
  fragmentShader: `
    uniform sampler2D uMap, uNormal, uOrm; uniform vec3 uSun, uSunColor, uSkyColor, uGroundColor; uniform float uBias;
    varying vec3 vP, vN, vS; varying vec2 vUv; varying float vD; ${FOG} ${HEIGHT} ${SKY_LOOKUP} ${SHADE} ${BAKED}
    #ifdef PAINTED
      varying vec3 vC;
    #endif
    void main(){
      vec3 v = normalize(cameraPosition - vP), g = normalize(vN); if (dot(g, v) < 0.) g = -g;
      #ifdef GLASS
        vec3 q = reflect(-v, g); float e = .06 + .94 * pow(1. - max(dot(g, v), 0.), 5.); vec3 l0 = mix(clamp(bakedAt(vP.xz) / SKY, .3, 1.), vec3(1.), uOpen);
        gl_FragColor = vec4(fogged(mix(vec3(.02), skyAt(normalize(vec3(q.x, max(q.y, .03), q.z))) * l0, e), vD), mix(.12, 1., e)); ${TAIL} return;
      #endif
      #ifdef CUTOUT
        if (texture2D(uMap, vUv).a < .4) discard;
      #endif
      #ifdef PAINTED
        vec3 base = vC, orm = vec3(1., .8, 0.), n = g;
      #else
        vec3 base = texture2D(uMap, vUv).rgb, orm = texture2D(uOrm, vUv).rgb, t = texture2D(uNormal, vUv).xyz * 2. - 1.;
        vec3 dp1 = dFdx(vP), dp2 = dFdy(vP), a = cross(dp2, g), b = cross(g, dp1); vec2 d1 = dFdx(vUv), d2 = dFdy(vUv);
        vec3 T = a * d1.x + b * d2.x, B = a * d1.y + b * d2.y; float k = inversesqrt(max(max(dot(T, T), dot(B, B)), 1e-20));
        vec3 n = normalize(T * k * t.x + B * k * t.y + g * max(t.z, .2));
      #endif
      // Shade of houses and trees: follow the sun's ray down to the ground and read the baked light there
      float h = max(vP.y - heightAt(vP.xz), 0.); vec3 l = bakedAt(vP.xz - uSun.xz / uSun.y * h);
      float open = mix(smoothstep(.38, .75, l.g), 1., uOpen), sky = mix(clamp(l.g / SKY.g, .3, 1.), 1., uOpen), vis = sunlit(vS, uBias) * open;
      float ao = orm.r * mix(.45, 1., smoothstep(0., .5, h + uOpen)), rough = max(orm.g, .08), nl = max(dot(n, uSun), 0.) * smoothstep(-.05, .12, dot(g, uSun));
      vec3 f0 = mix(vec3(.04), base, orm.b), r = reflect(-v, n), F = f0 + (max(vec3(1. - rough), f0) - f0) * pow(1. - max(dot(n, v), 0.), 5.);
      vec3 amb = mix(uGroundColor, uSkyColor, n.y * .5 + .5) * sky * ao + ${AMBIENT} * ao, sharp = r.y > 0. ? skyAt(normalize(vec3(r.x, max(r.y, .03), r.z))) : vec3(.12, .12, .085);
      vec3 env = mix(sharp, mix(uGroundColor, uSkyColor, r.y * .5 + .5), smoothstep(.1, .7, rough)) * sky * ao;
      float p = min(2. / pow(rough, 4.) - 1., 900.), spec = pow(max(dot(n, normalize(v + uSun)), 0.), max(p, 1.)) * (p + 2.) * .125;
      vec3 c = base * (1. - orm.b) * (amb + uSunColor * nl * vis) + env * F + uSunColor * F * min(spec, 12.) * nl * vis;
      gl_FragColor = vec4(fogged(c, vD), 1.); ${TAIL}
    }`,
};

/** Shadow on the ground, on a patch of the terrain's own 1 m triangles that follows the vehicle. Multiplies the finished colour, so it only takes away sunlight that the baked light says is there. */
export const vehicleShadow = {
  vertexShader: `
    uniform mat4 uToSun; uniform vec2 uOrigin; uniform float uFloor; uniform vec4 uFoot; varying vec3 vS; varying vec2 vXz, vF; varying float vD; ${HEIGHT}
    void main(){
      vec3 p = vec3(position.x + uOrigin.x, 0., position.z + uOrigin.y); p.y = (uFloor > -900. ? uFloor : heightAt(p.xz)) + .045; vec2 d = p.xz - uFoot.xy; vF = vec2(d.x * uFoot.z - d.y * uFoot.w, d.x * uFoot.w + d.y * uFoot.z);
      vS = (uToSun * vec4(p, 1.)).xyz; vXz = p.xz; vec4 mv = viewMatrix * vec4(p, 1.); vD = length(mv.xyz); gl_Position = projectionMatrix * mv; }`,
  fragmentShader: `
    uniform float uFog, uSize; uniform vec3 uTile; uniform vec2 uHalf, uEdge; varying vec3 vS; varying vec2 vXz, vF; varying float vD; ${SHADE} ${BAKED}
    void main(){
      if (vXz.x < uEdge.x || vXz.x > uEdge.y) discard;      // past the side of the bridge there is no floor to darken
      vec2 q = (vS.xy - uTile.xy) / uTile.z; float inside = step(.01, min(min(q.x, q.y), min(1. - q.x, 1. - q.y))), vis = mix(1., sunlit(vec3(vS.xy, min(vS.z, .995)), .002), inside);
      vec3 l = mix(bakedAt(vXz), vec3(1.), uOpen), sky = min(l, SKY); vec2 e = max(abs(vF) - uHalf, 0.); float ao = mix(.62, 1., smoothstep(0., .3, length(e)));
      vec3 k = (sky * ao + (l - sky) * vis + ${AMBIENT}) / (l + ${AMBIENT}); float f = vD * uFog;
      gl_FragColor = vec4(mix(vec3(1.), pow(k, vec3(1. / 2.2)), exp(-f * f)), 1.);
    }`,
};
