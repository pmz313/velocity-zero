import {
  AdditiveBlending,
  BackSide,
  Color,
  DoubleSide,
  ShaderMaterial,
  Vector3,
} from 'three';
import { TIER_COLORS } from '../world/AvatarRig.js';
import { COMIC_CEL_COMMON_GLSL } from './ComicShader.js';

export const WEATHER_PRESETS = {
  'golden-noon': {
    label: 'Golden Noon',
    skyTop: 0x0a4ec4,
    skyMid: 0x2ca8ff,
    skyHorizon: 0xdff4ff,
    fog: 0xcbe8ff,
    fogNear: 230,
    fogFar: 860,
    sunColor: 0xfff8dc,
    sunIntensity: 1.42,
    hemiSky: 0x93d5ff,
    hemiGround: 0x526480,
    hemiIntensity: 0.92,
    rimColor: 0x00e5ff,
    rimIntensity: 0.62,
  },
  'solar-dawn': {
    label: 'Solar Dawn',
    skyTop: 0x0c3c8a,
    skyMid: 0x2c86e8,
    skyHorizon: 0xffb36b,
    fog: 0xf4cfa8,
    fogNear: 210,
    fogFar: 780,
    sunColor: 0xffd18c,
    sunIntensity: 1.4,
    hemiSky: 0x93c5fd,
    hemiGround: 0x8a6472,
    hemiIntensity: 0.88,
    rimColor: 0x38bdf8,
    rimIntensity: 0.58,
  },
  'amber-dusk': {
    label: 'Cyber Dusk',
    skyTop: 0x0b123b,
    skyMid: 0x2b3ea8,
    skyHorizon: 0xff3b7f,
    fog: 0xd66898,
    fogNear: 195,
    fogFar: 720,
    sunColor: 0xff9f38,
    sunIntensity: 1.34,
    hemiSky: 0x7ba4f7,
    hemiGround: 0x453e6e,
    hemiIntensity: 0.82,
    rimColor: 0x00e5ff,
    rimIntensity: 0.72,
  },
  'neon-overcast': {
    label: 'Solar Overcast',
    skyTop: 0x24344d,
    skyMid: 0x526c8c,
    skyHorizon: 0xc8daf0,
    fog: 0xb2c6de,
    fogNear: 195,
    fogFar: 710,
    sunColor: 0xdff4ff,
    sunIntensity: 1.24,
    hemiSky: 0xdbeafe,
    hemiGround: 0x556880,
    hemiIntensity: 0.96,
    rimColor: 0x00d8ff,
    rimIntensity: 0.64,
  },
};

export function createSkyDomeMaterial() {
  return new ShaderMaterial({
    side: BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uTime: { value: 0 },
      uSkyTop: { value: new Color(0x0a4ec4) },
      uSkyMid: { value: new Color(0x2ca8ff) },
      uSkyHorizon: { value: new Color(0xdff4ff) },
      uSunColor: { value: new Color(0xfff8dc) },
      uSunDir: { value: new Vector3(0.45, 0.56, -0.69).normalize() },
    },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uSkyTop;
      uniform vec3 uSkyMid;
      uniform vec3 uSkyHorizon;
      uniform vec3 uSunColor;
      uniform vec3 uSunDir;
      varying vec3 vDir;

      ${COMIC_CEL_COMMON_GLSL}

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }

      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = hash(i);
        float b = hash(i + vec2(1.0, 0.0));
        float c = hash(i + vec2(0.0, 1.0));
        float d = hash(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }

      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        for (int i = 0; i < 4; i++) {
          v += a * noise(p);
          p *= 2.03;
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 d = normalize(vDir);
        float y = clamp(d.y, 0.0, 1.0);

        // Bold 4-band graphic-novel cel sky gradient
        float b1 = smoothstep(0.05, 0.09, y);
        float b2 = smoothstep(0.18, 0.23, y);
        float b3 = smoothstep(0.42, 0.49, y);
        vec3 col = mix(uSkyHorizon, mix(uSkyHorizon, uSkyMid, 0.55), b1);
        col = mix(col, uSkyMid, b2);
        col = mix(col, uSkyTop, b3);

        // Subtle print-comic Ben-Day halftone dots across the upper zenith sky!
        float zenithDots = vzComicHalftone(gl_FragCoord.xy, 7.5, 0.26) * smoothstep(0.24, 0.68, y);
        col *= 1.0 - zenithDots * 0.085;

        // Crisp cel-shaded comic clouds with cool undersides & thin dark-ink contour outlines
        if (d.y > 0.04) {
          vec2 cloudUv = d.xz / (d.y + 0.24) * 1.42 + vec2(uTime * 0.011, -uTime * 0.007);
          float cl = fbm(cloudUv);
          float altMask = smoothstep(0.04, 0.19, d.y) * smoothstep(0.92, 0.34, d.y);
          float cloudOutline = smoothstep(0.515, 0.538, cl) * (1.0 - smoothstep(0.552, 0.575, cl)) * altMask;
          float cloudBody = smoothstep(0.545, 0.575, cl) * altMask;
          float cloudLit = smoothstep(0.62, 0.68, cl);

          vec3 cloudShadow = mix(uSkyMid * 0.78, vec3(0.74, 0.84, 0.96), 0.55);
          vec3 cloudCream = mix(vec3(1.0, 0.99, 0.94), uSunColor, 0.28);
          vec3 cloudCol = mix(cloudShadow, cloudCream, cloudLit);

          col = mix(col, vec3(0.06, 0.11, 0.24), cloudOutline * 0.45);
          col = mix(col, cloudCol, cloudBody * 0.86);
        }

        // Graphic comic sun disc with crisp stepped corona rings
        float sunDot = max(0.0, dot(d, normalize(uSunDir)));
        float sunOuterRing = smoothstep(0.965, 0.972, sunDot) * 0.24;
        float sunInnerRing = smoothstep(0.990, 0.993, sunDot) * 0.45;
        float sunInkRing = smoothstep(0.9946, 0.9958, sunDot) * (1.0 - smoothstep(0.9964, 0.9972, sunDot));
        float sunDisc = smoothstep(0.9966, 0.9976, sunDot);
        col += uSunColor * (sunOuterRing + sunInnerRing);
        col = mix(col, vec3(0.08, 0.10, 0.18), sunInkRing * 0.52);
        col = mix(col, vec3(1.0, 0.98, 0.84), sunDisc);

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

/**
 * Custom GLSL Comic-Book Flowing Electric Trail Shader:
 * Crisp stepped high-voltage graphic filaments with white-hot cel core,
 * vivid tier-colored plasma ribbon band, and bold head/tail taper.
 */
export function createElectricTrailMaterial({ phaseOffset = 0, freqScale = 1.0 } = {}) {
  return new ShaderMaterial({
    transparent: true,
    side: DoubleSide,
    depthWrite: false,
    blending: AdditiveBlending,
    uniforms: {
      uColor: { value: new Color(TIER_COLORS.CRUISE) },
      uOpacity: { value: 0.0 },
      uTime: { value: 0.0 },
      uSpeedNorm: { value: 0.0 },
      uPhase: { value: phaseOffset },
      uFreqScale: { value: freqScale },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uOpacity;
      uniform float uTime;
      uniform float uSpeedNorm;
      uniform float uPhase;
      uniform float uFreqScale;
      varying vec2 vUv;

      void main() {
        float y = (vUv.y - 0.5) * 2.0;
        float swayEnv = smoothstep(0.0, 0.16, vUv.x) * (0.42 + 0.58 * uSpeedNorm);
        float tFlow = uTime * (26.0 + 18.0 * uSpeedNorm);

        float wave1 =
          sin(vUv.x * 22.0 * uFreqScale - tFlow + uPhase) * 0.24 +
          sin(vUv.x * 54.0 * uFreqScale - tFlow * 1.65 + uPhase * 2.3) * 0.09;
        float d1 = abs(y - wave1 * swayEnv);
        float core1 = smoothstep(0.24, 0.10, d1);
        float band1 = smoothstep(0.54, 0.34, d1);

        float wave2 =
          sin(vUv.x * 34.0 * uFreqScale - tFlow * 1.28 - uPhase * 1.7) * 0.34 +
          cos(vUv.x * 78.0 * uFreqScale - tFlow * 1.9 + uPhase) * 0.07;
        float d2 = abs(y - wave2 * swayEnv);
        float core2 = smoothstep(0.20, 0.08, d2) * (0.5 + 0.5 * uSpeedNorm);
        float band2 = smoothstep(0.46, 0.28, d2) * 0.65;

        float baseSheen = smoothstep(0.86, 0.35, abs(y)) * 0.28;
        float pulse = 0.86 + 0.14 * sin(vUv.x * 18.0 - tFlow * 0.9 + uPhase);
        float headFade = smoothstep(0.0, 0.025, vUv.x);
        float tailFade = pow(1.0 - vUv.x, 1.38);
        float edgeMask = smoothstep(1.0, 0.74, abs(y));

        float hotCore = clamp(core1 + core2 * 0.8, 0.0, 1.0);
        float totalGlow = max(band1 * 0.68, band2 * 0.56) + baseSheen * 0.65;
        vec3 col = mix(uColor * 1.18, vec3(0.95, 0.99, 1.0), hotCore * 0.78) * pulse;
        float alpha = (hotCore * 0.92 + totalGlow * 0.52) * headFade * tailFade * edgeMask * uOpacity;
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

export function createLightningBoltMaterial() {
  return new ShaderMaterial({
    transparent: true,
    side: DoubleSide,
    depthWrite: false,
    blending: AdditiveBlending,
    uniforms: {
      uColor: { value: new Color(TIER_COLORS.CRUISE) },
      uOpacity: { value: 0.0 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec2 vUv;
      void main() {
        float d = abs(vUv.y - 0.5) * 2.0;
        float core = smoothstep(0.36, 0.16, d);
        float halo = smoothstep(0.86, 0.45, d);
        float endFade = smoothstep(0.0, 0.10, vUv.x) * smoothstep(1.0, 0.80, vUv.x);
        vec3 col = mix(uColor * 1.2, vec3(1.0, 1.0, 1.0), core * 0.92);
        float alpha = (core * 1.05 + halo * 0.52) * endFade * uOpacity;
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

export function createShockwaveMaterial() {
  return new ShaderMaterial({
    transparent: true,
    side: DoubleSide,
    depthWrite: false,
    blending: AdditiveBlending,
    uniforms: {
      uColor: { value: new Color(TIER_COLORS.CRUISE) },
      uOpacity: { value: 0.0 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec2 vUv;
      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p);
        float angle = atan(p.y, p.x);
        // Comic sunburst outer impact ring + crisp graphic double-ring step!
        float burst = 0.03 * sin(angle * 16.0);
        float outerRing = smoothstep(0.70 + burst, 0.76 + burst, r) * smoothstep(0.98, 0.92, r);
        float innerRing = smoothstep(0.48, 0.54, r) * smoothstep(0.64, 0.58, r) * 0.55;
        vec3 col = mix(uColor * 1.25, vec3(1.0, 0.99, 0.82), outerRing * 0.68);
        gl_FragColor = vec4(col, (outerRing + innerRing) * uOpacity);
      }
    `,
  });
}

export function createMachConeMaterial() {
  return new ShaderMaterial({
    transparent: true,
    side: DoubleSide,
    depthWrite: false,
    blending: AdditiveBlending,
    uniforms: {
      uColor: { value: new Color(0xff2e97) },
      uOpacity: { value: 0.0 },
      uTime: { value: 0.0 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uOpacity;
      uniform float uTime;
      varying vec2 vUv;
      void main() {
        float streakRaw = sin(vUv.x * 38.0 + uTime * 24.0) * 0.5 + 0.5;
        float streak = smoothstep(0.45, 0.62, streakRaw);
        float band = smoothstep(0.05, 0.25, vUv.y) * smoothstep(0.98, 0.52, vUv.y);
        float rim = smoothstep(0.18, 0.55, vUv.y) * (0.58 + 0.42 * streak);
        vec3 col = mix(uColor * 1.2, vec3(1.0, 0.98, 0.88), streak * 0.55 * vUv.y);
        gl_FragColor = vec4(col, band * rim * uOpacity);
      }
    `,
  });
}

/**
 * Towering Comic-Book Speed Force Collapse Storm Wall GLSL Shader for "Outrun the Collapse" mode:
 * Graphic cel-banded violet-crimson plasma curtain with Ben-Day halftone storm dots,
 * jagged electric-cyan lightning veins, and pulsing ground horizon seam.
 */
export function createCollapseWallMaterial() {
  return new ShaderMaterial({
    transparent: true,
    side: DoubleSide,
    depthWrite: false,
    blending: AdditiveBlending,
    uniforms: {
      uTime: { value: 0.0 },
      uDanger: { value: 0.0 },
    },
    vertexShader: `
      uniform float uTime;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec3 p = position;
        p.z += sin(p.x * 0.045 + uTime * 3.8) * 3.2 + cos(p.y * 0.08 - uTime * 5.2) * 1.8;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uDanger;
      varying vec2 vUv;

      ${COMIC_CEL_COMMON_GLSL}

      void main() {
        float x = vUv.x * 16.0;
        float y = vUv.y;
        float waveA = sin(x * 1.7 + uTime * 3.4 + sin(y * 8.0 - uTime * 4.5));
        float waveB = cos(x * 3.9 - uTime * 5.2 + y * 11.0);
        float boltRaw = max(0.0, 1.0 - abs(sin(x * 2.2 + waveA * 0.55 - uTime * 2.4)) * 7.5);
        float bolt = smoothstep(0.32, 0.52, boltRaw);
        float curtainRaw = 0.45 + 0.55 * (waveA * 0.5 + waveB * 0.5);
        float curtainBand = smoothstep(0.42, 0.56, curtainRaw);
        float baseSeam = smoothstep(0.14, 0.02, y);
        float topFade = smoothstep(1.0, 0.55, y);
        float sideFade = smoothstep(0.0, 0.14, vUv.x) * smoothstep(1.0, 0.86, vUv.x);

        float ht = vzComicHalftone(gl_FragCoord.xy, 6.0, 0.30);

        vec3 crimson = vec3(1.0, 0.12, 0.44);
        vec3 violet = vec3(0.58, 0.10, 1.0);
        vec3 electric = vec3(0.30, 0.96, 1.0);
        vec3 col = mix(violet, crimson, clamp(curtainBand + uDanger * 0.35, 0.0, 1.0));
        col *= 1.0 - (1.0 - curtainBand) * ht * 0.22;
        col = mix(col, electric, clamp(bolt * 0.9 + baseSeam * 0.65, 0.0, 1.0));

        float alpha = (0.40 + curtainBand * 0.26 + bolt * 0.66 + baseSeam * 0.58) * topFade * sideFade * (0.78 + uDanger * 0.22);
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.94));
      }
    `,
  });
}
