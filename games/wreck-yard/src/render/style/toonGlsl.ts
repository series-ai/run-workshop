export const toonGlsl = /* glsl */ `
uniform vec2 uRampEdges;
uniform float uHalfLevel;
uniform vec3 uAmbientFloor;

float yardBand(float nDotL) {
  float n = clamp(nDotL, 0.0, 1.0);
  float width = 0.025;
  return smoothstep(uRampEdges.x - width, uRampEdges.x + width, n) * uHalfLevel
       + smoothstep(uRampEdges.y - width, uRampEdges.y + width, n) * (1.0 - uHalfLevel);
}

vec3 yardDiffuse(vec3 N, vec3 L, float visibility) {
  float skyWeight = clamp(N.y * 0.5 + 0.5, 0.0, 1.0);
  vec3 ambient = uAmbientFloor + mix(uGroundColor, uSkyColor, skyWeight);
  return ambient + uSunColor * yardBand(dot(N, L)) * clamp(visibility, 0.0, 1.0);
}

vec3 yardMetal(vec3 N, vec3 V, vec3 L, float metalness, float visibility) {
  float grazing = 1.0 - clamp(dot(N, V), 0.0, 1.0);
  float fresnel = grazing * grazing;
  fresnel *= fresnel;

  float sun = max(dot(N, L), 0.0) * clamp(visibility, 0.0, 1.0);

  vec3 H = L + V;
  H *= inversesqrt(max(dot(H, H), 0.0001));

  float glint = smoothstep(0.90, 0.985, max(dot(N, H), 0.0));

  return metalness * (
    vec3(0.62, 0.76, 1.0) * fresnel * 0.025
    + vec3(1.0, 0.86, 0.65) * sun * (fresnel * 0.08 + glint * 0.12)
  );
}

float yardFog(vec3 P, vec3 eye, float floorY) {
  float distanceFromEye = max(length(P - eye) - 6.0, 0.0);
  float height = max(P.y - floorY, 0.0);
  float groundWeight = exp2(-height * 0.5);
  float density = 0.004 + 0.014 * groundWeight;
  return min(0.38, 1.0 - exp2(-distanceFromEye * density * 1.442695));
}

vec3 yardShoulder(vec3 color) {
  color = max(color, vec3(0.0));
  float peak = max(max(color.r, color.g), color.b);
  float excess = max(peak - 0.75, 0.0);
  float compressed = 0.75 + excess / (1.0 + 4.0 * excess);
  return color * min(1.0, compressed / max(peak, 0.00001));
}
`;
