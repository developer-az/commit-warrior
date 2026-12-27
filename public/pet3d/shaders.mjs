// Fur is drawn as shells: the same skin drawn SHELLS times in one instanced call,
// each copy pushed further along the hair, with strands cut out by 3D noise at the
// rest position. That needs no textures or UVs, so any model with a length and a
// comb direction per vertex gets fur.
const LIGHT = /* glsl */ `
  // Soft window light from the upper left, a cool sky fill and a warm bounce.
  const vec3 KEY_DIR = normalize(vec3(-0.45, 0.75, 0.62));
  const vec3 KEY = vec3(1.0, 0.93, 0.83) * 0.98;
  const vec3 SKY = vec3(0.86, 0.92, 1.0) * 0.50;
  const vec3 BOUNCE = vec3(1.0, 0.86, 0.74) * 0.30;
  vec3 softLight(vec3 n, float wrap) {
    float key = max(0.0, (dot(n, KEY_DIR) + wrap) / (1.0 + wrap));
    return KEY * key * key * (3.0 - 2.0 * key) + mix(BOUNCE, SKY, n.y * 0.5 + 0.5);
  }
`;

export const furVertex = /* glsl */ `
  #include <common>
  #include <skinning_pars_vertex>
  uniform float uShells;
  uniform float uFurMax;
  uniform float uBreath;
  uniform vec3 uWind;
  in vec4 _flow;
  in vec4 color;
  out vec3 vRest;
  out vec3 vNormalW;
  out vec3 vFlowW;
  out vec3 vView;
  out vec3 vColor;
  out float vH;
  out float vFur;
  void main() {
    float h = float(gl_InstanceID) / (uShells - 1.0);
    vH = h;
    vFur = color.a;
    vColor = color.rgb * color.rgb; // stored as square roots
    vRest = position;
    float fur = color.a * uFurMax;
    // Ribs and belly swell with the breath.
    float torso = 0.0;
    for (int i = 0; i < 4; i++) if (skinIndex[i] == 1.0 || skinIndex[i] == 2.0) torso += skinWeight[i];
    vec3 objectNormal = normal;
    vec3 transformed = position + normal * uBreath * torso * 0.016;
    mat4 boneMatX = getBoneMatrix(skinIndex.x);
    mat4 boneMatY = getBoneMatrix(skinIndex.y);
    mat4 boneMatZ = getBoneMatrix(skinIndex.z);
    mat4 boneMatW = getBoneMatrix(skinIndex.w);
    mat4 skin = skinWeight.x * boneMatX + skinWeight.y * boneMatY + skinWeight.z * boneMatZ + skinWeight.w * boneMatW;
    skin = bindMatrixInverse * skin * bindMatrix;
    vec3 p = (skin * vec4(transformed, 1.0)).xyz;
    vec3 n = normalize(mat3(skin) * objectNormal);
    vec3 f = mat3(skin) * _flow.xyz;
    vec4 world = modelMatrix * vec4(p, 1.0);
    vNormalW = normalize(mat3(modelMatrix) * n);
    vFlowW = mat3(modelMatrix) * f;
    // Hair leaves along the normal, then bends over in the comb direction and
    // sags a little.
    vec3 hair = vNormalW * (h - 0.28 * h * h) + vFlowW * (0.72 * h * h) + (vec3(0.0, -0.16, 0.0) + uWind) * h * h;
    world.xyz += hair * fur;
    vView = normalize(cameraPosition - world.xyz);
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

export const furFragment = /* glsl */ `
  precision highp float;
  in vec3 vRest;
  in vec3 vNormalW;
  in vec3 vFlowW;
  in vec3 vView;
  in vec3 vColor;
  in float vH;
  in float vFur;
  uniform float uDensity;
  out vec4 outColor;
  ${LIGHT}
  float hash(vec3 p) {
    p = fract(p * 0.3183099 + vec3(0.71, 0.113, 0.419));
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }
  float noise(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
               mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
  }
  void main() {
    float strand = noise(vRest * uDensity);
    float clump = noise(vRest * uDensity * 0.22 + 7.3);
    float alpha = 1.0;
    if (vH > 0.0) {
      // Strands thin out towards the tip; clumps give the coat uneven length.
      float reach = strand * 0.8 + clump * 0.32;
      alpha = smoothstep(vH - 0.04, vH + 0.22, reach) * (1.0 - vH * vH * 0.55);
      if (alpha < 0.03) discard;
    }
    vec3 n = normalize(vNormalW + vFlowW * 0.18 + (clump - 0.5) * 0.2 * vFlowW);
    vec3 v = normalize(vView);
    float facing = max(dot(normalize(vNormalW), v), 0.0);
    // Light sinks between the strands, so roots are darker and warmer.
    float depth = mix(1.0, mix(0.62, 1.08, vH), smoothstep(0.1, 0.55, vFur));
    vec3 tint = pow(vColor, vec3(1.0 + 0.3 * (1.0 - vH) * smoothstep(0.1, 0.55, vFur)));
    vec3 c = tint * depth * (0.86 + 0.28 * strand) * softLight(n, 0.42);
    // Backlit fuzz along the outline.
    float rim = pow(1.0 - facing, 3.0) * vH;
    c += (tint * 0.75 + 0.12) * rim * mix(0.25, 0.7, n.y * 0.5 + 0.5);
    outColor = vec4(c, alpha);
    outColor = linearToOutputTexel(outColor);
  }
`;

export const solidVertex = /* glsl */ `
  out vec3 vNormalW;
  out vec3 vView;
  out vec3 vLocal;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vNormalW = normalize(mat3(modelMatrix) * normal);
    vView = normalize(cameraPosition - world.xyz);
    vLocal = position;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;
export const solidFragment = /* glsl */ `
  precision highp float;
  in vec3 vNormalW;
  in vec3 vView;
  in vec3 vLocal;
  uniform vec3 uColor;
  uniform float uRough;
  uniform float uMetal;
  out vec4 outColor;
  ${LIGHT}
  void main() {
    vec3 n = normalize(vNormalW);
    vec3 v = normalize(vView);
    vec3 half_ = normalize(KEY_DIR + v);
    float gloss = 1.0 - uRough;
    float spec = pow(max(dot(n, half_), 0.0), mix(8.0, 90.0, gloss * gloss)) * gloss;
    vec3 c = uColor * softLight(n, 0.3) * mix(1.0, 0.8, uMetal);
    c += mix(vec3(0.55), uColor * 1.6, uMetal) * spec;
    // Fake room reflection so metal is not flat.
    c += uMetal * uColor * 0.5 * smoothstep(0.1, 0.9, reflect(-v, n).y);
    outColor = vec4(c, 1.0);
    outColor = linearToOutputTexel(outColor);
  }
`;

// Eyes: dark glossy iris, big pupil, window catchlight, and eyelids painted on
// the ball so blinking and smiling need no extra geometry.
export const eyeFragment = /* glsl */ `
  precision highp float;
  in vec3 vNormalW;
  in vec3 vView;
  in vec3 vLocal;
  uniform vec3 uColor;
  uniform vec3 uLidColor;
  uniform vec3 uLash;
  uniform float uLid;
  uniform float uSmile;
  uniform vec2 uGaze;
  uniform float uRadius;
  out vec4 outColor;
  ${LIGHT}
  void main() {
    vec3 n = normalize(vNormalW);
    vec3 v = normalize(vView);
    vec3 e = vLocal / uRadius;
    float r = length(e.xy - uGaze * 0.14);
    float aa = fwidth(r) + 1e-4;
    vec3 iris = uColor * mix(1.0, 5.5, smoothstep(0.35, 0.95, r) * smoothstep(0.55, -0.7, e.y));
    vec3 c = mix(uColor * 0.16, iris, smoothstep(0.52, 0.72, r));
    c = mix(c, uColor * 0.10, smoothstep(0.80 - aa, 0.93, r)); // dark rim
    c *= 0.75 + 0.5 * softLight(n, 0.3);
    // Catchlights stay with the light, not with the eye.
    vec3 vr = normalize(cross(vec3(0.0, 1.0, 0.0), v));
    vec3 vu = cross(v, vr);
    vec2 s = vec2(dot(n, vr), dot(n, vu));
    float win = smoothstep(0.23, 0.14, length((s - vec2(-0.27, 0.36)) * vec2(1.0, 0.85)));
    float dotb = smoothstep(0.13, 0.05, length(s - vec2(0.3, -0.26)));
    float glow = smoothstep(0.95, 0.4, length(s - vec2(0.05, -0.62))) * 0.10;
    c += vec3(1.0, 0.98, 0.95) * (win * 0.98 + dotb * 0.38) + vec3(0.9, 0.62, 0.42) * glow;
    // Lids close over the ball along curved lines.
    float upper = mix(1.25, -0.30, uLid) - 0.30 * e.x * e.x * (1.0 - 1.9 * uLid);
    float lower = mix(-1.25, -0.02, uSmile) + 0.42 * uSmile * (1.0 - 1.7 * e.x * e.x);
    float gap = min(upper - e.y, e.y - lower);
    float w = fwidth(e.y) + 1e-4;
    float open = smoothstep(-w, w, gap);
    vec3 lid = uLidColor * softLight(n, 0.42) * 0.92;
    lid = mix(uLash, lid, smoothstep(0.10, 0.30, -gap));
    c = mix(lid, c, open);
    outColor = vec4(c, 1.0);
    outColor = linearToOutputTexel(outColor);
  }
`;

// Soft contact shadow: one blob per paw plus one under the body.
export const shadowVertex = /* glsl */ `
  out vec2 vGround;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vGround = world.xz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;
export const shadowFragment = /* glsl */ `
  precision highp float;
  in vec2 vGround;
  uniform vec3 uPaws[4]; // x, z, strength
  uniform vec4 uBody; // ax, az, bx, bz
  uniform float uBodyStrength;
  out vec4 outColor;
  void main() {
    vec2 a = uBody.xy;
    vec2 ab = uBody.zw - a;
    float t = clamp(dot(vGround - a, ab) / max(dot(ab, ab), 1e-4), 0.0, 1.0);
    float d = length(vGround - a - ab * t) / 0.36;
    float dark = uBodyStrength * exp(-d * d * 1.7);
    for (int i = 0; i < 4; i++) {
      float p = length(vGround - uPaws[i].xy) / 0.125;
      dark = 1.0 - (1.0 - dark) * (1.0 - uPaws[i].z * exp(-p * p * 1.4));
    }
    dark *= smoothstep(0.57, 0.2, vGround.y); // fade before the window edge
    outColor = vec4(0.0, 0.0, 0.0, dark * 0.85);
  }
`;
