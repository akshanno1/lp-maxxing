'use strict';
/* Œil du Ministère de l'Elo, rendu en 3D réaliste (WebGL).
   Rien n'est dessiné à la main : un globe oculaire est éclairé pixel par pixel (sclère humide injectée de sang,
   iris fibreux sous une cornée bombée, reflet de fenêtre, ombre des paupières, cils, peau dans la pénombre).
   Usage : <div data-oeil style="width:160px"></div> puis <script src="oeil.js" defer></script>.
   Options : data-pupille="noire" (par défaut rouge sang), data-iris="rouge" (par défaut gris glacé).
   Comportement : saccades vers le curseur, pupille qui se contracte et paupières qui s'écarquillent quand on
   s'approche, clignements irréguliers ; sans souris, l'œil finit par fixer le visiteur. */
(function () {
  const CANVAS_ASPECT = 1.6;          // largeur / hauteur
  const RENDER_SCALE = 2;             // rendu en 2x pour lisser (sur-échantillonnage)
  const MAX_DEVICE_SCALE = 3;
  const CURSOR_NEAR_DISTANCE_PX = 260;
  const IDLE_BEFORE_WANDERING_MS = 3500;
  const SACCADE_THRESHOLD = 0.05;
  const FALLBACK_IMAGE_URL = 'oeil.png';

  // État de repos et état d'alerte (curseur proche).
  const RELAXED = { pupil: 0.26, upper: 0.37, lower: 0.36, blood: 0.85 };
  const ALERT = { pupil: 0.15, upper: 0.72, lower: 0.47, blood: 1.0 };
  const STARING = { pupil: 0.20, upper: 0.55, lower: 0.43, blood: 0.95 };

  const VERTEX_SHADER = 'attribute vec2 aPosition;void main(){gl_Position=vec4(aPosition,0.0,1.0);}';

  const FRAGMENT_SHADER = `
precision highp float;
uniform vec2 uResolution;
uniform vec2 uGaze;
uniform float uPupil;
uniform float uUpper;
uniform float uLower;
uniform float uBlink;
uniform float uBlood;
uniform float uTime;
uniform float uRedPupil;
uniform float uRedIris;

const float EYE_RADIUS = 1.32;
const float IRIS_SIZE = 0.40;
const float HALF_WIDTH = 1.28;
const vec2 EYE_CENTER = vec2(0.0, -0.04);
const float PI = 3.14159265;

float pixelSize;

vec3 hash33(vec3 p) {
  p = vec3(dot(p, vec3(127.1, 311.7, 74.7)), dot(p, vec3(269.5, 183.3, 246.1)), dot(p, vec3(113.5, 271.9, 124.6)));
  return -1.0 + 2.0 * fract(sin(p) * 43758.5453123);
}
float hash12(vec2 p) {
  return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
}
float noise3(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  vec3 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float n000 = dot(hash33(i), f);
  float n100 = dot(hash33(i + vec3(1.0, 0.0, 0.0)), f - vec3(1.0, 0.0, 0.0));
  float n010 = dot(hash33(i + vec3(0.0, 1.0, 0.0)), f - vec3(0.0, 1.0, 0.0));
  float n110 = dot(hash33(i + vec3(1.0, 1.0, 0.0)), f - vec3(1.0, 1.0, 0.0));
  float n001 = dot(hash33(i + vec3(0.0, 0.0, 1.0)), f - vec3(0.0, 0.0, 1.0));
  float n101 = dot(hash33(i + vec3(1.0, 0.0, 1.0)), f - vec3(1.0, 0.0, 1.0));
  float n011 = dot(hash33(i + vec3(0.0, 1.0, 1.0)), f - vec3(0.0, 1.0, 1.0));
  float n111 = dot(hash33(i + vec3(1.0, 1.0, 1.0)), f - vec3(1.0, 1.0, 1.0));
  return mix(mix(mix(n000, n100, u.x), mix(n010, n110, u.x), u.y),
             mix(mix(n001, n101, u.x), mix(n011, n111, u.x), u.y), u.z);
}
float fbm3(vec3 p) {
  float total = 0.0;
  float amplitude = 0.5;
  for (int octave = 0; octave < 4; octave++) {
    total += amplitude * noise3(p);
    p = p * 2.03 + vec3(1.7, 9.2, 3.1);
    amplitude *= 0.5;
  }
  return total;
}
float fadeOut(float edgeStart, float edgeEnd, float value) {
  return 1.0 - smoothstep(edgeStart, edgeEnd, value);
}

/* ---------- Forme de l'ouverture (paupières) ---------- */
float upperLidY(float x, float openness) {
  float s = clamp(x / HALF_WIDTH, -1.0, 1.0);
  float arch = pow(max(1.0 - s * s, 0.0), mix(0.55, 0.85, s * 0.5 + 0.5)) * (1.0 - 0.18 * s);
  return EYE_CENTER.y + openness * arch + 0.06 * s;
}
float lowerLidY(float x, float openness) {
  float s = clamp(x / HALF_WIDTH, -1.0, 1.0);
  float arch = pow(max(1.0 - s * s, 0.0), mix(0.9, 1.25, s * 0.5 + 0.5)) * (1.0 + 0.15 * s);
  return EYE_CENTER.y - openness * arch + 0.06 * s;
}

/* ---------- Cils ---------- */
float upperLashes(vec2 uv, float openness) {
  const float LASH_COUNT = 130.0;
  float spacing = 2.0 * HALF_WIDTH / LASH_COUNT;
  float baseIndex = floor((uv.x + HALF_WIDTH) / spacing);
  float transparency = 1.0;
  for (int offset = -9; offset <= 9; offset++) {
    float lashIndex = baseIndex + float(offset);
    if (lashIndex < 1.0 || lashIndex >= LASH_COUNT - 1.0) continue;
    float jitter = hash12(vec2(lashIndex, 7.3));
    float lengthJitter = hash12(vec2(lashIndex, 19.1));
    float clump = noise3(vec3(lashIndex * 0.35, 2.0, 0.0));
    float baseX = -HALF_WIDTH + (lashIndex + 0.5 + (jitter - 0.5) * 1.2) * spacing;
    float s = baseX / HALF_WIDTH;
    float baseY = upperLidY(baseX, openness) - 0.004;
    float lashLength = (0.08 + 0.12 * lengthJitter) * (1.0 - 0.6 * s * s) * (1.0 + 0.25 * s) * (0.85 + 0.3 * clump);
    float height = uv.y - baseY;
    float along = height / lashLength;
    if (along < 0.0 || along > 1.0) continue;
    float lean = sign(s) * pow(abs(s), 1.3) * 1.05 + clump * 0.45 + (jitter - 0.5) * 0.35;
    float lashX = baseX + lean * height * (1.0 + 0.9 * along);
    float halfWidth = mix(0.0055, 0.0008, pow(along, 0.8));
    float coverage = fadeOut(halfWidth - pixelSize * 0.5, halfWidth + pixelSize, abs(uv.x - lashX)) * (1.0 - 0.45 * along);
    transparency *= 1.0 - coverage;
  }
  return 1.0 - transparency;
}
float lowerLashes(vec2 uv, float openness) {
  const float LASH_COUNT = 60.0;
  float spacing = 2.0 * HALF_WIDTH / LASH_COUNT;
  float baseIndex = floor((uv.x + HALF_WIDTH) / spacing);
  float transparency = 1.0;
  for (int offset = -3; offset <= 3; offset++) {
    float lashIndex = baseIndex + float(offset);
    if (lashIndex < 4.0 || lashIndex >= LASH_COUNT - 2.0) continue;
    float jitter = hash12(vec2(lashIndex, 3.7));
    if (hash12(vec2(lashIndex, 8.8)) < 0.35) continue;
    float baseX = -HALF_WIDTH + (lashIndex + 0.5 + (jitter - 0.5) * 1.2) * spacing;
    float s = baseX / HALF_WIDTH;
    float baseY = lowerLidY(baseX, openness) - 0.022;
    float lashLength = (0.025 + 0.035 * hash12(vec2(lashIndex, 5.1))) * (1.0 - 0.5 * s * s);
    float depth = baseY - uv.y;
    float along = depth / lashLength;
    if (along < 0.0 || along > 1.0) continue;
    float lashX = baseX + (s * 0.7 + (jitter - 0.5) * 0.5) * depth;
    float halfWidth = mix(0.0028, 0.0006, along);
    transparency *= 1.0 - fadeOut(halfWidth - pixelSize * 0.5, halfWidth + pixelSize, abs(uv.x - lashX)) * 0.55 * (1.0 - along);
  }
  return 1.0 - transparency;
}

/* ---------- Relief de la peau (pour l'ombrage) ---------- */
float skinHeight(vec2 uv, float restUpper) {
  float s = clamp(uv.x / HALF_WIDTH, -1.2, 1.2);
  float lateralFade = fadeOut(0.85, 1.35, abs(s));
  float lidEdge = upperLidY(uv.x, restUpper);
  float creaseY = EYE_CENTER.y + (restUpper + 0.24) * pow(max(1.0 - s * s * 0.7, 0.0), 0.6) + 0.05 * s;
  float lidSpan = max(creaseY - lidEdge, 0.05);
  float onUpperLid = clamp((uv.y - lidEdge) / lidSpan, 0.0, 1.0);
  float upperLid = 0.08 * sin(onUpperLid * PI) * step(lidEdge, uv.y);
  float crease = -0.05 * exp(-pow((uv.y - creaseY) / 0.07, 2.0));
  float brow = 0.30 * smoothstep(creaseY, creaseY + 0.55, uv.y);
  float lowerEdge = lowerLidY(uv.x, 0.40);
  float belowLower = lowerEdge - uv.y;
  float lowerLid = 0.02 * sin(clamp(belowLower / 0.12, 0.0, 1.0) * PI) * step(0.0, belowLower);
  float hollow = -0.06 * exp(-pow((belowLower - 0.24) / 0.10, 2.0)) * step(0.0, belowLower);
  float cheek = 0.22 * smoothstep(0.30, 0.85, belowLower);
  float pores = 0.006 * fbm3(vec3(uv * 38.0, 2.0)) + 0.0025 * noise3(vec3(uv * 140.0, 7.0));
  vec2 outerCorner = vec2(HALF_WIDTH + 0.05, EYE_CENTER.y + 0.06);
  vec2 toCorner = uv - outerCorner;
  float crowsFeet = 0.006 * sin(atan(toCorner.y, toCorner.x) * 34.0 + noise3(vec3(uv * 6.0, 1.0)) * 3.0)
                  * smoothstep(0.05, 0.15, length(toCorner)) * fadeOut(0.25, 0.5, length(toCorner)) * step(0.0, toCorner.x + 0.05);
  return (upperLid + crease + lowerLid + hollow) * lateralFade + brow + cheek + pores + crowsFeet;
}

void main() {
  vec2 uv = (2.0 * gl_FragCoord.xy - uResolution) / uResolution.y;
  pixelSize = 2.0 / uResolution.y;
  float aspect = uResolution.x / uResolution.y;

  vec3 viewDir = vec3(0.0, 0.0, 1.0);
  vec3 keyDir = normalize(vec3(-0.35, 0.50, 0.80));
  vec3 keyColor = vec3(1.0, 0.95, 0.90) * 1.35;
  vec3 rimDir = normalize(vec3(0.60, -0.55, 0.58));
  vec3 rimColor = vec3(1.0, 0.09, 0.06) * 0.65;
  vec3 ambient = vec3(0.07, 0.022, 0.02);
  // bande de lumière horizontale sur les yeux, le reste du visage dans l'ombre (éclairage de film)
  float lightBand = exp(-pow((uv.y - EYE_CENTER.y - 0.02) / 0.50, 2.0));

  float upperOpen = mix(uUpper, -uLower * 0.9, uBlink);
  float upperY = upperLidY(uv.x, upperOpen);
  float lowerY = lowerLidY(uv.x, uLower);
  float s = uv.x / HALF_WIDTH;
  float distUpper = upperY - uv.y;
  float distLower = uv.y - lowerY;
  float opening = min(distUpper, distLower);
  float eyeMask = smoothstep(-pixelSize, pixelSize, opening) * fadeOut(0.985, 1.0, abs(s));

  /* ---------- Globe oculaire ---------- */
  vec2 fromCenter = uv - EYE_CENTER;
  float depth = sqrt(max(EYE_RADIUS * EYE_RADIUS - dot(fromCenter, fromCenter), 0.0));
  vec3 normal = vec3(fromCenter, depth) / EYE_RADIUS;
  float yaw = uGaze.x * 0.45;
  float pitch = uGaze.y * 0.30;
  vec3 axis = normalize(vec3(sin(yaw) * cos(pitch), sin(pitch), cos(yaw) * cos(pitch)));
  vec3 rightAxis = normalize(cross(vec3(0.0, 1.0, 0.0), axis));
  vec3 upAxis = cross(axis, rightAxis);
  vec3 local = vec3(dot(normal, rightAxis), dot(normal, upAxis), dot(normal, axis));
  float lateral = length(local.xy);
  float frontMask = smoothstep(0.0, 0.2, local.z);

  // iris : disque plat sous la cornée, d'où un léger décalage selon l'angle de vue
  vec3 viewLocal = vec3(dot(viewDir, rightAxis), dot(viewDir, upAxis), dot(viewDir, axis));
  vec2 irisPoint = local.xy - viewLocal.xy * (0.05 / max(viewLocal.z, 0.35));
  float irisAngle = atan(irisPoint.y, irisPoint.x);
  vec2 irisDirection = vec2(cos(irisAngle), sin(irisAngle));
  float irisRadial = length(irisPoint) / IRIS_SIZE;
  float pupilEdge = uPupil * (1.0 + 0.025 * noise3(vec3(irisDirection * 3.0, 1.0)));
  float fromPupil = clamp((irisRadial - pupilEdge) / (1.0 - pupilEdge), 0.0, 1.0);

  vec3 fiberWarp = 0.35 * vec3(noise3(vec3(irisDirection * 3.0, fromPupil * 4.0)), noise3(vec3(irisDirection * 3.0 + 7.0, fromPupil * 4.0)), 0.0);
  float fibers = fbm3(vec3(irisDirection * 9.0, fromPupil * 2.2) + fiberWarp);
  float fineFibers = noise3(vec3(irisDirection * 34.0, fromPupil * 3.0));
  vec3 irisCold = mix(vec3(0.34, 0.42, 0.46), vec3(0.46, 0.03, 0.03), uRedIris);
  vec3 irisColdDark = mix(vec3(0.09, 0.13, 0.16), vec3(0.11, 0.0, 0.01), uRedIris);
  vec3 irisAmber = mix(vec3(0.30, 0.19, 0.08), vec3(0.36, 0.05, 0.03), uRedIris);
  vec3 irisColor = mix(irisCold, irisColdDark, smoothstep(-0.25, 0.3, fibers));
  irisColor *= 0.8 + 0.5 * fineFibers;
  float collarette = 0.20 + 0.09 * noise3(vec3(irisDirection * 6.0, 3.0));
  irisColor = mix(mix(irisColor, irisAmber * (0.7 + 0.8 * fibers), 0.85), irisColor, smoothstep(collarette - 0.05, collarette + 0.06, fromPupil));
  irisColor += vec3(0.07, 0.06, 0.04) * exp(-pow((fromPupil - collarette) / 0.03, 2.0)) * (0.5 + fibers);
  float crypts = smoothstep(0.30, 0.55, noise3(vec3(irisDirection * 4.5, fromPupil * 5.0)));
  irisColor *= 1.0 - 0.5 * crypts * smoothstep(0.3, 0.45, fromPupil) * fadeOut(0.65, 0.9, fromPupil);
  irisColor *= 1.0 - 0.12 * (0.5 + 0.5 * sin(fromPupil * 70.0)) * smoothstep(0.65, 0.8, fromPupil);
  irisColor *= mix(1.0, 0.18, smoothstep(0.72, 1.0, fromPupil));
  irisColor = mix(irisColor, vec3(0.05, 0.025, 0.015), fadeOut(0.0, 0.07, fromPupil));
  float pupil = fadeOut(pupilEdge - 0.015, pupilEdge + 0.015, irisRadial);
  irisColor = mix(irisColor, vec3(0.004, 0.003, 0.003), pupil);

  // sclère : blanc jauni, rougie vers les coins, veines tortueuses qui rayonnent vers l'iris
  float theta = acos(clamp(local.z, -1.0, 1.0));
  vec2 lateralDirection = lateral > 0.0001 ? local.xy / lateral : vec2(1.0, 0.0);
  vec3 veinCoordinate = vec3(lateralDirection * 3.2, theta * 1.7);
  veinCoordinate += 0.35 * vec3(noise3(local * 4.0), noise3(local * 4.0 + 11.0), 0.0);
  float veinRidge = 1.0 - abs(noise3(veinCoordinate));
  float veinThreshold = mix(0.978, 0.935, smoothstep(0.45, 1.0, lateral));
  float bigVeins = smoothstep(veinThreshold, veinThreshold + 0.014, veinRidge);
  float smallRidge = 1.0 - abs(noise3(local * 11.0 + vec3(3.1)));
  float mediumRidge = 1.0 - abs(noise3(vec3(lateralDirection * 7.0, theta * 3.5) + 0.5 * vec3(noise3(local * 9.0), noise3(local * 9.0 + 4.0), 0.0)));
  float mediumVeins = smoothstep(0.965, 0.988, mediumRidge);
  float smallVeins = smoothstep(0.968, 0.99, smallRidge);
  float cornerAmount = smoothstep(0.3, 1.0, abs(s));
  float veinMask = smoothstep(0.42, 0.72, lateral) * uBlood * (0.6 + 0.4 * cornerAmount);
  float redness = clamp(0.2 + 0.6 * cornerAmount + 0.3 * smoothstep(0.6, 1.0, lateral), 0.0, 1.0) * uBlood;
  vec3 sclera = mix(vec3(0.70, 0.63, 0.56), vec3(0.68, 0.31, 0.28), redness * 0.65);
  sclera *= 0.93 + 0.07 * noise3(local * 6.0);
  vec3 veinColor = vec3(0.42, 0.02, 0.02);
  sclera = mix(sclera, sclera * vec3(0.95, 0.62, 0.58), smoothstep(0.82, 1.0, veinRidge) * veinMask * 0.7);
  sclera = mix(sclera, veinColor, bigVeins * veinMask);
  sclera = mix(sclera, veinColor * 1.15, mediumVeins * veinMask * 0.8);
  sclera = mix(sclera, veinColor * 1.3, smallVeins * veinMask * 0.55);
  sclera *= 1.0 - 0.3 * fadeOut(IRIS_SIZE, IRIS_SIZE * 1.3, lateral) * frontMask;

  float caustic = smoothstep(-0.6, 0.9, dot(irisPoint / IRIS_SIZE, -normalize(keyDir.xy)));
  irisColor *= mix(0.55, 1.45, caustic * (1.0 - pupil));
  float limbus = fadeOut(IRIS_SIZE * 0.975, IRIS_SIZE * 1.03, lateral) * frontMask;
  vec3 eyeBase = mix(sclera, irisColor, limbus);

  float keyLight = max(0.0, (dot(normal, keyDir) + 0.3) / 1.3);
  float rimLight = max(0.0, dot(normal, rimDir));
  vec3 eyeColor = eyeBase * (ambient * 2.0 + keyColor * keyLight * mix(0.35, 1.0, lightBand) + rimColor * rimLight);

  // ombres : paupière supérieure (lumière venant d'en haut), paupière inférieure, cils, coins
  float upperShadow = mix(0.06, 1.0, smoothstep(0.0, 0.34, distUpper));
  float lowerShadow = mix(0.45, 1.0, smoothstep(0.0, 0.09, distLower));
  float lashShadow = 1.0 - 0.4 * fadeOut(0.0, 0.08, distUpper) * (0.6 + 0.4 * noise3(vec3(uv.x * 55.0, 0.0, 1.0)));
  float cornerShadow = mix(0.30, 1.0, fadeOut(0.55, 1.0, abs(s)));
  eyeColor *= upperShadow * lowerShadow * lashShadow * cornerShadow;

  // pupille rouge sang : le fond de l'œil luit à travers la pupille, avec la trame de la rétine
  float retina = 0.7 + 0.45 * noise3(vec3(irisPoint * 45.0, 3.0)) + 0.25 * fadeOut(0.0, pupilEdge, irisRadial);
  vec3 pupilGlow = mix(vec3(0.20, 0.0, 0.0), vec3(0.85, 0.03, 0.02), fadeOut(0.0, pupilEdge * 1.1, irisRadial)) * retina;
  eyeColor += pupilGlow * pupil * limbus * uRedPupil * mix(0.35, 1.0, upperShadow);

  // reflets : film de larmes sur tout le globe, cornée bombée devant l'iris
  float corneaWeight = fadeOut(IRIS_SIZE, IRIS_SIZE * 1.15, lateral) * frontMask;
  vec3 corneaNormal = normalize(normal - axis * 0.46);
  vec3 wetNormal = normalize(mix(normal, corneaNormal, corneaWeight));
  wetNormal = normalize(wetNormal + 0.012 * vec3(noise3(normal * 22.0), noise3(normal * 22.0 + 5.0), 0.0));
  vec3 reflected = reflect(-viewDir, wetNormal);
  float fresnel = 0.025 + 0.975 * pow(1.0 - max(dot(wetNormal, viewDir), 0.0), 5.0);
  vec3 windowRight = normalize(cross(vec3(0.0, 1.0, 0.0), keyDir));
  vec3 windowUp = cross(keyDir, windowRight);
  float facing = dot(reflected, keyDir);
  vec2 windowCoordinate = vec2(dot(reflected, windowRight), dot(reflected, windowUp)) / max(facing, 0.01);
  float window = fadeOut(0.15, 0.19, abs(windowCoordinate.x)) * fadeOut(0.10, 0.14, abs(windowCoordinate.y)) * step(0.0, facing);
  window *= mix(0.25, 1.0, smoothstep(0.006, 0.016, abs(windowCoordinate.x))) * mix(0.25, 1.0, smoothstep(0.006, 0.016, abs(windowCoordinate.y)));
  float glow = pow(max(facing, 0.0), 24.0);
  float redGlint = pow(max(dot(reflected, rimDir), 0.0), 160.0);
  float specularOcclusion = smoothstep(0.02, 0.14, distUpper) * mix(0.4, 1.0, cornerShadow);
  eyeColor += fresnel * specularOcclusion * (vec3(1.0, 0.97, 0.94) * (window * 45.0 + glow * 6.0) + vec3(1.0, 0.12, 0.08) * redGlint * 6.0);
  vec3 environment = mix(vec3(0.03, 0.0, 0.0), vec3(0.45, 0.07, 0.05), smoothstep(-0.2, 0.6, reflected.y)) * (0.6 + 0.4 * noise3(reflected * 6.0));
  eyeColor += fresnel * specularOcclusion * environment * 5.0;

  // ménisque de larmes le long de la paupière inférieure
  float meniscus = fadeOut(0.0, 0.016, distLower) * (0.5 + 0.5 * noise3(vec3(uv.x * 30.0, 4.0, 0.0)));
  eyeColor += vec3(0.55, 0.45, 0.42) * meniscus * 0.35 * lightBand;

  // caroncule (coin interne, rose et humide)
  vec2 caruncleCenter = vec2(-HALF_WIDTH + 0.12, EYE_CENTER.y - 0.06);
  float caruncle = fadeOut(0.05, 0.12, length((uv - caruncleCenter) * vec2(1.0, 1.45)));
  vec3 caruncleColor = vec3(0.62, 0.22, 0.20) * (ambient * 2.0 + keyColor * 0.55 + rimColor * 0.4) * (0.8 + 0.3 * noise3(vec3(uv * 40.0, 2.0)));
  caruncleColor += vec3(0.9, 0.85, 0.8) * pow(max(0.0, noise3(vec3(uv * 25.0, 9.0))), 3.0) * 1.5;
  eyeColor = mix(eyeColor, caruncleColor, caruncle * 0.9);

  /* ---------- Peau autour de l'œil ---------- */
  float sampleStep = pixelSize * 1.5;
  float heightHere = skinHeight(uv, uUpper);
  float heightRight = skinHeight(uv + vec2(sampleStep, 0.0), uUpper);
  float heightUp = skinHeight(uv + vec2(0.0, sampleStep), uUpper);
  vec3 skinNormal = normalize(vec3(-(heightRight - heightHere) / sampleStep, -(heightUp - heightHere) / sampleStep, 1.0));
  // pendant un clignement, la paupière recouvre le globe : elle en épouse la courbure et reste dans l'ombre
  float coveringLid = smoothstep(-0.04, 0.04, upperLidY(uv.x, uUpper) - uv.y) * step(lowerY, uv.y) * step(abs(s), 1.0);
  skinNormal = normalize(mix(skinNormal, normal, coveringLid * 0.8));
  vec3 skinAlbedo = vec3(0.52, 0.34, 0.28) * (0.88 + 0.2 * fbm3(vec3(uv * 9.0, 5.0)));
  float aboveUpper = uv.y - upperY;
  float belowLower = lowerY - uv.y;
  skinAlbedo = mix(skinAlbedo, vec3(0.20, 0.08, 0.07), fadeOut(0.0, 0.02, aboveUpper) * step(0.0, aboveUpper));
  float waterline = fadeOut(0.010, 0.016, belowLower) * step(0.0, belowLower);
  float darkCircle = exp(-pow((belowLower - 0.2) / 0.11, 2.0)) * step(0.0, belowLower) * fadeOut(0.7, 1.2, abs(s));
  skinAlbedo *= mix(vec3(1.0), vec3(0.55, 0.42, 0.50), darkCircle);
  float skinKey = max(0.0, (dot(skinNormal, keyDir) + 0.15) / 1.15);
  float skinRim = max(0.0, dot(skinNormal, rimDir));
  vec3 halfVector = normalize(keyDir + viewDir);
  float skinGloss = pow(max(dot(skinNormal, halfVector), 0.0), 36.0) * 0.18;
  vec3 skinColor = skinAlbedo * (ambient * 0.9 + keyColor * skinKey * lightBand * 0.16 + rimColor * skinRim * 0.25) + keyColor * skinGloss * lightBand * 0.1;
  // reflet humide sur le bord de la paupière inférieure
  float lowerMarginWet = exp(-pow((belowLower - 0.003) / 0.003, 2.0)) * fadeOut(0.85, 1.0, abs(s));
  skinColor += vec3(0.8, 0.7, 0.68) * lowerMarginWet * 0.25 * lightBand;
  vec3 waterlineColor = vec3(0.55, 0.22, 0.20) * (ambient * 2.0 + keyColor * 0.2 * lightBand + rimColor * 0.15);
  skinColor = mix(skinColor, waterlineColor, waterline);

  skinColor *= mix(1.0, 0.55 * mix(0.5, 1.0, smoothstep(0.0, 0.2, uv.y - upperY)), coveringLid);
  vec3 color = mix(skinColor, eyeColor, eyeMask);

  // cils par-dessus
  float lashes = max(upperLashes(uv, upperOpen), lowerLashes(uv, uLower));
  float lashLine = fadeOut(0.0, 0.012, abs(uv.y - upperY - 0.006)) * fadeOut(0.9, 1.0, abs(s));
  color = mix(color, vec3(0.012, 0.006, 0.006), max(lashes, lashLine * 0.85));

  // étalonnage : ombres rouges, hautes lumières froides, grain de film
  color = max(color, 0.0);
  color = color / (1.0 + color * 0.35);
  color = pow(color, vec3(1.0 / 2.2));
  float luminance = dot(color, vec3(0.299, 0.587, 0.114));
  color = mix(vec3(luminance), color, 0.82);
  color += (hash12(gl_FragCoord.xy + fract(uTime) * 91.0) - 0.5) * 0.035;

  float vignette = length(vec2(uv.x / (aspect * 0.97), (uv.y - EYE_CENTER.y) / 1.02));
  float alpha = fadeOut(0.58, 0.98, vignette);
  color *= mix(0.35, 1.0, fadeOut(0.45, 0.95, vignette));
  gl_FragColor = vec4(clamp(color, 0.0, 1.0) * alpha, alpha);
}
`;

  function compileShader(gl, type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      console.warn('Œil : shader refusé', gl.getShaderInfoLog(shader));
      return null;
    }
    return shader;
  }

  function createProgram(gl) {
    const vertexShader = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER);
    const fragmentShader = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
    if (!vertexShader || !fragmentShader) return null;
    const program = gl.createProgram();
    gl.attachShader(program, vertexShader);
    gl.attachShader(program, fragmentShader);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      console.warn('Œil : programme refusé', gl.getProgramInfoLog(program));
      return null;
    }
    return program;
  }

  function injectStyle() {
    if (document.getElementById('oeil-style')) return;
    const style = document.createElement('style');
    style.id = 'oeil-style';
    style.textContent =
      '[data-oeil]{flex:none;align-self:center;line-height:0}'
      + '[data-oeil] canvas,[data-oeil] img{display:block;width:100%;height:auto;aspect-ratio:' + CANVAS_ASPECT + '}';
    document.head.appendChild(style);
  }

  function showFallbackImage(mount) {
    mount.innerHTML = '<img src="' + FALLBACK_IMAGE_URL + '" alt="">';
  }

  function approach(current, target, rate, deltaSeconds) {
    return current + (target - current) * (1 - Math.exp(-rate * deltaSeconds));
  }

  function createSurveillanceEye(mount) {
    injectStyle();
    mount.setAttribute('aria-hidden', 'true');
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false })
      || canvas.getContext('experimental-webgl', { alpha: true, premultipliedAlpha: true, antialias: false });
    const program = gl && createProgram(gl);
    if (!program) { showFallbackImage(mount); return null; }
    mount.innerHTML = '';
    mount.appendChild(canvas);

    gl.useProgram(program);
    const vertexBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vertexBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const positionLocation = gl.getAttribLocation(program, 'aPosition');
    gl.enableVertexAttribArray(positionLocation);
    gl.vertexAttribPointer(positionLocation, 2, gl.FLOAT, false, 0, 0);
    const uniformNames = ['uResolution', 'uGaze', 'uPupil', 'uUpper', 'uLower', 'uBlink', 'uBlood', 'uTime', 'uRedPupil', 'uRedIris'];
    const uniforms = {};
    uniformNames.forEach(name => { uniforms[name] = gl.getUniformLocation(program, name); });

    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const state = {
      gazeX: 0, gazeY: 0, fixationX: 0, fixationY: 0, tremorX: 0, tremorY: 0,
      pupil: RELAXED.pupil, upper: RELAXED.upper, lower: RELAXED.lower, blood: RELAXED.blood,
      target: Object.assign({}, RELAXED),
      blink: 0, blinkStart: -1, nextBlinkAt: performance.now() + 2000,
      lastPointerTime: 0, nextIdleMoveAt: 0, frozen: null,
    };

    function resize() {
      const deviceScale = Math.min(MAX_DEVICE_SCALE, Math.max(RENDER_SCALE, window.devicePixelRatio || 1));
      const cssWidth = Math.max(40, mount.clientWidth);
      canvas.width = Math.round(cssWidth * deviceScale);
      canvas.height = Math.round(cssWidth / CANVAS_ASPECT * deviceScale);
      gl.viewport(0, 0, canvas.width, canvas.height);
    }

    function draw(timeMs) {
      const view = state.frozen || {
        gazeX: state.gazeX + state.tremorX, gazeY: state.gazeY + state.tremorY,
        pupil: state.pupil, upper: state.upper, lower: state.lower, blink: state.blink, blood: state.blood,
      };
      gl.uniform2f(uniforms.uResolution, canvas.width, canvas.height);
      gl.uniform2f(uniforms.uGaze, view.gazeX, view.gazeY);
      gl.uniform1f(uniforms.uPupil, view.pupil);
      gl.uniform1f(uniforms.uUpper, view.upper);
      gl.uniform1f(uniforms.uLower, view.lower);
      gl.uniform1f(uniforms.uBlink, view.blink);
      gl.uniform1f(uniforms.uBlood, view.blood);
      gl.uniform1f(uniforms.uRedPupil, mount.dataset.pupille === 'noire' ? 0 : 1);
      gl.uniform1f(uniforms.uRedIris, mount.dataset.iris === 'rouge' ? 1 : 0);
      gl.uniform1f(uniforms.uTime, (timeMs || 0) / 1000);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    function fixate(targetX, targetY) {
      // saccade : l'œil ne glisse pas, il saute d'un point de fixation à l'autre
      if (Math.hypot(targetX - state.fixationX, targetY - state.fixationY) > SACCADE_THRESHOLD) {
        state.fixationX = targetX;
        state.fixationY = targetY;
      }
    }

    window.addEventListener('pointermove', event => {
      state.lastPointerTime = performance.now();
      const box = canvas.getBoundingClientRect();
      const deltaX = event.clientX - (box.left + box.width / 2);
      const deltaY = event.clientY - (box.top + box.height / 2);
      fixate(Math.max(-1, Math.min(1, deltaX / 420)), Math.max(-1, Math.min(1, -deltaY / 300)));
      const isNear = Math.hypot(deltaX, deltaY) < CURSOR_NEAR_DISTANCE_PX;
      state.target = Object.assign({}, isNear ? ALERT : RELAXED);
    }, { passive: true });

    function updateIdle(now) {
      if (now - state.lastPointerTime < IDLE_BEFORE_WANDERING_MS || now < state.nextIdleMoveAt) return;
      if (Math.random() < 0.5) {
        fixate(0, 0);
        state.fixationX = 0; state.fixationY = 0;
        state.target = Object.assign({}, STARING);
        state.nextIdleMoveAt = now + 2500 + Math.random() * 2500;
      } else {
        fixate((Math.random() * 2 - 1) * 0.8, (Math.random() * 2 - 1) * 0.5);
        state.target = Object.assign({}, RELAXED);
        state.nextIdleMoveAt = now + 900 + Math.random() * 1600;
      }
    }

    function updateBlink(now) {
      if (state.blinkStart < 0 && now >= state.nextBlinkAt) state.blinkStart = now;
      if (state.blinkStart < 0) return;
      const elapsed = now - state.blinkStart;
      const CLOSING_MS = 70, CLOSED_MS = 40, OPENING_MS = 130;
      if (elapsed < CLOSING_MS) state.blink = elapsed / CLOSING_MS;
      else if (elapsed < CLOSING_MS + CLOSED_MS) state.blink = 1;
      else if (elapsed < CLOSING_MS + CLOSED_MS + OPENING_MS) state.blink = 1 - (elapsed - CLOSING_MS - CLOSED_MS) / OPENING_MS;
      else {
        state.blink = 0;
        state.blinkStart = -1;
        const isDoubleBlink = Math.random() < 0.18;
        state.nextBlinkAt = now + (isDoubleBlink ? 180 : 2200 + Math.random() * 6000);
      }
    }

    let lastFrameTime = performance.now();
    let nextTremorAt = 0;
    let isVisible = true;
    function frame(now) {
      const deltaSeconds = Math.min(0.1, (now - lastFrameTime) / 1000);
      lastFrameTime = now;
      if (!state.frozen) {
        updateIdle(now);
        updateBlink(now);
        state.gazeX = approach(state.gazeX, state.fixationX, 30, deltaSeconds);
        state.gazeY = approach(state.gazeY, state.fixationY, 30, deltaSeconds);
        if (now >= nextTremorAt) {
          state.tremorX = (Math.random() - 0.5) * 0.012;
          state.tremorY = (Math.random() - 0.5) * 0.008;
          nextTremorAt = now + 70 + Math.random() * 120;
        }
        state.pupil = approach(state.pupil, state.target.pupil, 5, deltaSeconds);
        state.upper = approach(state.upper, state.target.upper, 9, deltaSeconds);
        state.lower = approach(state.lower, state.target.lower, 9, deltaSeconds);
        state.blood = approach(state.blood, state.target.blood, 2, deltaSeconds);
      }
      draw(now);
      if (isVisible && !document.hidden) requestAnimationFrame(frame);
    }
    function restart() {
      if (isVisible && !document.hidden) { lastFrameTime = performance.now(); requestAnimationFrame(frame); }
    }

    resize();
    if ('ResizeObserver' in window) new ResizeObserver(() => { resize(); draw(performance.now()); }).observe(mount);
    if (reduceMotion) {
      state.frozen = { gazeX: 0, gazeY: 0, pupil: STARING.pupil, upper: STARING.upper, lower: STARING.lower, blink: 0, blood: STARING.blood };
      draw(0);
    } else {
      document.addEventListener('visibilitychange', restart);
      if ('IntersectionObserver' in window) {
        new IntersectionObserver(entries => {
          const wasVisible = isVisible;
          isVisible = entries[0].isIntersecting;
          if (isVisible && !wasVisible) restart();
        }).observe(mount);
      }
      requestAnimationFrame(frame);
    }

    // Pour les tests : figer l'œil dans un état donné (freeze(null) le relâche).
    const controller = {
      freeze(frozenState) {
        state.frozen = frozenState ? Object.assign({ gazeX: 0, gazeY: 0, blink: 0 }, RELAXED, frozenState) : null;
        draw(performance.now());
      },
    };
    mount.oeil = controller;
    return controller;
  }

  function mountAll() {
    document.querySelectorAll('[data-oeil]').forEach(createSurveillanceEye);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mountAll);
  else mountAll();
  window.createSurveillanceEye = createSurveillanceEye;
})();
