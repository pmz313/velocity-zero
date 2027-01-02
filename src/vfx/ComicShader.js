import { Color, Vector4 } from 'three';

/**
 * VELOCITY // ZERO — v12.0 Comic-Book Graphic-Novel Shader System
 *
 * Shared zero-extra-draw-call cel-shading, Ben-Day shadow halftone dots,
 * pop-art color saturation, stepped comic specular highlights, and crisp
 * dark ink edge outlines compatible with Three.js 0.172 MeshStandardMaterial.
 *
 * Uses GLSL uniforms (`uComicParams`, `uComicRim`) with ONE unified
 * `customProgramCacheKey` so all KUBO, hero, rival, and prop materials share
 * the same compiled WebGL shader program for instant startup!
 */

export const COMIC_CEL_COMMON_GLSL = /* glsl */ `
float vzComicLuma(vec3 c) {
  return dot(c, vec3(0.299, 0.587, 0.114));
}

vec3 vzComicBoostSat(vec3 c, float sat) {
  float l = vzComicLuma(c);
  return max(vec3(0.0), mix(vec3(l), c, sat));
}

// Fast zero-sqrt 45-degree rotated screen-space Ben-Day comic halftone dot mask (0..1)
float vzComicHalftone(vec2 fragCoord, float cellPx, float radius) {
  float inv = 0.70710678 / cellPx;
  vec2 rot = vec2(fragCoord.x + fragCoord.y, fragCoord.x - fragCoord.y) * inv;
  vec2 f = fract(rot) - 0.5;
  float d2 = dot(f, f);
  float r2 = radius * radius;
  return 1.0 - smoothstep(r2 * 0.68, r2 * 1.32, d2);
}

// Quantizes PBR lighting into crisp 3-band graphic-novel cel shading + shadow halftone + stepped specular
vec3 vzApplyComicCelLighting(
  vec3 baseAlbedo,
  vec3 totalDiff,
  vec3 totalSpec,
  vec3 totalEmissive,
  float viewDist,
  float satBoost,
  float halftoneStrength
) {
  float baseL = max(0.055, vzComicLuma(baseAlbedo));
  float diffL = vzComicLuma(totalDiff);
  float illum = clamp(diffL / baseL, 0.0, 2.4);

  // Crisp anti-aliased 3-step comic cel ramp (deep ink shadow / bold midtone / sunny highlight)
  float bandMid = smoothstep(0.28, 0.42, illum);
  float bandHi  = smoothstep(0.84, 1.02, illum);
  float celGain = mix(0.36, 0.88, bandMid);
  celGain = mix(celGain, 1.24, bandHi);

  // Graphic-novel cool-indigo shadow ink wash & warm solar highlight tint
  vec3 shadowWash = vec3(0.76, 0.84, 1.14);
  vec3 midTint    = vec3(1.00, 1.00, 1.01);
  vec3 hiTint     = vec3(1.06, 1.02, 0.93);
  vec3 bandTint   = mix(shadowWash, midTint, bandMid);
  bandTint        = mix(bandTint, hiTint, bandHi);

  // Preserve full light color (sun + hemi + hero electric-blue PointLight!) while snapping intensity into comic bands
  float celScale = celGain / max(0.18, illum);
  vec3 celDiffuse = vzComicBoostSat(totalDiff * celScale, satBoost) * bandTint;

  // Screen-space Ben-Day halftone dots tucked neatly into shadow bands (distance-faded to avoid moire)
  if (halftoneStrength > 0.001) {
    float shadowMask = (1.0 - bandMid) * smoothstep(130.0, 26.0, viewDist);
    float dotMask = vzComicHalftone(gl_FragCoord.xy, 5.2, 0.31);
    celDiffuse *= 1.0 - shadowMask * dotMask * halftoneStrength;
  }

  // Stepped graphic specular glint (crisp comic sheen band)
  float specL = vzComicLuma(totalSpec);
  float specStep = smoothstep(0.11, 0.21, specL);
  vec3 celSpec = (specL > 0.001 ? totalSpec / specL : vec3(1.0)) * specStep * min(0.68, specL * 1.15);

  return celDiffuse + celSpec + totalEmissive * 1.08;
}
`;

const UNIFIED_COMIC_CACHE_KEY = () => 'vz-comic-cel-v12-unified';

/**
 * Patches any Three.js MeshStandardMaterial in-place with zero-extra-draw-call
 * comic-book cel shading, shadow Ben-Day halftone dots, crisp derivative/Fresnel
 * ink outlines, and optional comic rim highlights.
 *
 * All per-material knobs are passed via GLSL uniforms so WebGL compiles only ONE
 * shared shader program per vertex-attribute combination!
 */
export function applyComicShader(
  mat,
  {
    satBoost = 1.28,
    halftoneStrength = 0.2,
    outlineStrength = 0.9,
    fresnelOutline = 0.48,
    rimColor = 0x00e5ff,
    rimStrength = 0.0,
    maxOutlineDist = 175.0,
  } = {}
) {
  if (!mat || mat.userData?.vzComicPatched) return mat;
  mat.userData = mat.userData || {};
  mat.userData.vzComicPatched = true;

  const rimC = new Color(rimColor ?? 0x00e5ff);
  const comicParams = new Vector4(satBoost, halftoneStrength, outlineStrength, fresnelOutline);
  const comicRim = new Vector4(rimC.r, rimC.g, rimC.b, rimStrength);

  const prevCompile = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    if (typeof prevCompile === 'function') prevCompile(shader, renderer);

    shader.uniforms.uComicParams = { value: comicParams };
    shader.uniforms.uComicRim = { value: comicRim };
    shader.uniforms.uComicMaxDist = { value: maxOutlineDist };

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform vec4 uComicParams;
        uniform vec4 uComicRim;
        uniform float uComicMaxDist;
        ${COMIC_CEL_COMMON_GLSL}`
      )
      .replace(
        '#include <opaque_fragment>',
        `{
          float vzDist = length(vViewPosition);
          vec3 vzViewDir = normalize(vViewPosition);
          float vzEmissiveL = vzComicLuma(totalEmissiveRadiance);

          // 1. Vibrant 3-band cel shading + Ben-Day shadow halftone + stepped specular
          vec3 vzCel = vzApplyComicCelLighting(
            diffuseColor.rgb,
            totalDiffuse,
            totalSpecular,
            totalEmissiveRadiance,
            vzDist,
            uComicParams.x,
            uComicParams.y
          );

          float vzNdotV = abs(dot(normalize(nonPerturbedNormal), vzViewDir));

          // 2. Optional crisp graphic comic rim highlight (makes dark hero pop!)
          if (uComicRim.w > 0.001) {
            float vzRim = smoothstep(0.42, 0.72, 1.0 - vzNdotV);
            vzCel += uComicRim.rgb * vzRim * uComicRim.w * smoothstep(120.0, 12.0, vzDist);
          }

          // 3. Zero-extra-draw-call comic ink crease + silhouette outline
          float vzOutlineDistFade = smoothstep(uComicMaxDist, 24.0, vzDist);
          vec3 vzNdX = dFdx(nonPerturbedNormal);
          vec3 vzNdY = dFdy(nonPerturbedNormal);
          float vzCrease = smoothstep(0.24, 0.62, length(vzNdX) + length(vzNdY));
          float vzFresnelInk = smoothstep(0.75, 0.89, 1.0 - vzNdotV) * uComicParams.w;
          float vzInkMask = clamp(max(vzCrease, vzFresnelInk), 0.0, 1.0)
            * uComicParams.z
            * vzOutlineDistFade
            * (1.0 - smoothstep(0.7, 1.8, vzEmissiveL));

          vec3 vzInkCol = vec3(0.006, 0.009, 0.022);
          outgoingLight = mix(vzCel, vzInkCol, vzInkMask);
        }
        #include <opaque_fragment>`
      );
  };

  mat.customProgramCacheKey = UNIFIED_COMIC_CACHE_KEY;
  mat.needsUpdate = true;
  return mat;
}
