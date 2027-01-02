import {
  AdditiveBlending,
  BackSide,
  Color,
  DoubleSide,
  ShaderMaterial,
  Vector3,
} from 'three';
import { TIER_COLORS } from '../world/AvatarRig.js';

export const WEATHER_PRESETS = {
  'golden-noon': {
    label: 'Golden Noon',
    skyTop: 0x0f5ec8,
    skyMid: 0x5ab2f5,
    skyHorizon: 0xdfeefb,
    fog: 0xd0e4f7,
    fogNear: 230,
    fogFar: 860,
    sunColor: 0xf8fbff,
    sunIntensity: 1.36,
    hemiSky: 0x93c5fd,
    hemiGround: 0x64748b,
    hemiIntensity: 0.94,
    rimColor: 0x38bdf8,
    rimIntensity: 0.54,
  },
  'solar-dawn': {
    label: 'Solar Dawn',
    skyTop: 0x0c4a82,
    skyMid: 0x3b8fd8,
    skyHorizon: 0xf8be8d,
    fog: 0xebd7c5,
    fogNear: 210,
    fogFar: 780,
    sunColor: 0xffd7b0,
    sunIntensity: 1.34,
    hemiSky: 0x93c5fd,
    hemiGround: 0x8f7476,
    hemiIntensity: 0.88,
    rimColor: 0x60a5fa,
    rimIntensity: 0.52,
  },
  'amber-dusk': {
    label: 'Cyber Dusk',
    skyTop: 0x0d1738,
    skyMid: 0x264896,
    skyHorizon: 0xd85c7c,
    fog: 0xc27c98,
    fogNear: 195,
    fogFar: 720,
    sunColor: 0xffa852,
    sunIntensity: 1.28,
    hemiSky: 0x7aa4e8,
    hemiGround: 0x4c4868,
    hemiIntensity: 0.82,
    rimColor: 0x00d4ff,
    rimIntensity: 0.64,
  },
  'neon-overcast': {
    label: 'Solar Overcast',
    skyTop: 0x334155,
    skyMid: 0x64748b,
    skyHorizon: 0xcbd5e1,
    fog: 0xb8c6d6,
    fogNear: 195,
    fogFar: 710,
    sunColor: 0xe0f2fe,
    sunIntensity: 1.18,
    hemiSky: 0xdbeafe,
    hemiGround: 0x64748b,
    hemiIntensity: 0.96,
    rimColor: 0x00c8ff,
    rimIntensity: 0.58,
  },
};

export function createSkyDomeMaterial() {
  return new ShaderMaterial({
    side: BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uTime: { value: 0 },
      uSkyTop: { value: new Color(0x1678d8) },
      uSkyMid: { value: new Color(0x67b8f0) },
      uSkyHorizon: { value: new Color(0xf7e7c4) },
      uSunColor: { value: new Color(0xfff5e0) },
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

        vec3 col = mix(uSkyHorizon, uSkyMid, smoothstep(0.0, 0.24, y));
        col = mix(col, uSkyTop, smoothstep(0.2, 0.78, y));

        if (d.y > 0.04) {
          vec2 cloudUv = d.xz / (d.y + 0.22) * 1.45 + vec2(uTime * 0.012, -uTime * 0.008);
          float cl = fbm(cloudUv);
          float cloudMask = smoothstep(0.52, 0.78, cl) * smoothstep(0.04, 0.22, d.y) * smoothstep(0.95, 0.35, d.y);
          vec3 cloudCol = mix(vec3(0.96, 0.95, 0.93), uSunColor, 0.25);
          col = mix(col, cloudCol, cloudMask * 0.55);
        }

        float sunDot = max(0.0, dot(d, normalize(uSunDir)));
        col += uSunColor * pow(sunDot, 12.0) * 0.2;
        col += uSunColor * pow(sunDot, 110.0) * 0.42;
        col += vec3(1.0, 0.98, 0.92) * smoothstep(0.9968, 0.999, sunDot) * 1.15;

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

/**
 * Custom GLSL Flowing Electric Trail Shader:
 * Sleek continuous speedster electric ribbons with twin animated high-voltage filaments,
 * crisp white-hot core, vivid tier-colored plasma aura, and smooth head/tail taper.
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
        float core1 = exp(-d1 * d1 * 26.0);
        float glow1 = exp(-d1 * d1 * 5.2);

        float wave2 =
          sin(vUv.x * 34.0 * uFreqScale - tFlow * 1.28 - uPhase * 1.7) * 0.34 +
          cos(vUv.x * 78.0 * uFreqScale - tFlow * 1.9 + uPhase) * 0.07;
        float d2 = abs(y - wave2 * swayEnv);
        float core2 = exp(-d2 * d2 * 38.0) * (0.45 + 0.55 * uSpeedNorm);
        float glow2 = exp(-d2 * d2 * 7.5) * 0.55;

        float baseSheen = exp(-y * y * 2.8) * 0.36;
        float pulse = 0.82 + 0.18 * sin(vUv.x * 18.0 - tFlow * 0.9 + uPhase);
        float headFade = smoothstep(0.0, 0.028, vUv.x);
        float tailFade = pow(1.0 - vUv.x, 1.42);
        float edgeMask = smoothstep(1.0, 0.72, abs(y));

        float hotCore = clamp(core1 + core2 * 0.75, 0.0, 1.0);
        float totalGlow = glow1 * 0.68 + glow2 * 0.48 + baseSheen * 0.75;
        vec3 col = mix(uColor, vec3(0.86, 0.97, 1.0), hotCore * 0.66) * pulse;
        float alpha = (hotCore * 0.88 + totalGlow * 0.56) * headFade * tailFade * edgeMask * uOpacity;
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
        float core = exp(-d * d * 12.0);
        float halo = exp(-d * d * 2.4);
        float endFade = smoothstep(0.0, 0.12, vUv.x) * smoothstep(1.0, 0.78, vUv.x);
        vec3 col = mix(uColor, vec3(1.0, 1.0, 1.0), core * 0.88);
        float alpha = (core * 1.1 + halo * 0.65) * endFade * uOpacity;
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
        float ring = smoothstep(0.58, 0.88, r) * smoothstep(1.0, 0.9, r);
        float innerGlow = smoothstep(0.42, 0.86, r) * smoothstep(1.0, 0.85, r) * 0.45;
        vec3 col = mix(uColor, vec3(1.0), ring * 0.65);
        gl_FragColor = vec4(col, (ring + innerGlow) * uOpacity);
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
        float streak = sin(vUv.x * 38.0 + uTime * 24.0) * 0.5 + 0.5;
        float band = smoothstep(0.0, 0.35, vUv.y) * smoothstep(1.0, 0.45, vUv.y);
        float rim = smoothstep(0.18, 0.65, vUv.y) * (0.65 + 0.35 * streak);
        vec3 col = mix(uColor, vec3(1.0), streak * 0.45 * vUv.y);
        gl_FragColor = vec4(col, band * rim * uOpacity);
      }
    `,
  });
}

/**
 * Towering Speed Force Collapse Storm Wall GLSL Shader for "Outrun the Collapse" mode:
 * Roaring violet-crimson plasma curtain with vertical electric lightning veins,
 * glowing ground horizon seam, and proximity danger pulse.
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
      void main() {
        float x = vUv.x * 16.0;
        float y = vUv.y;
        float waveA = sin(x * 1.7 + uTime * 3.4 + sin(y * 8.0 - uTime * 4.5));
        float waveB = cos(x * 3.9 - uTime * 5.2 + y * 11.0);
        float bolt = pow(max(0.0, 1.0 - abs(sin(x * 2.2 + waveA * 0.55 - uTime * 2.4)) * 7.5), 2.5);
        float curtain = 0.45 + 0.55 * (waveA * 0.5 + waveB * 0.5);
        float baseSeam = exp(-y * 9.5);
        float topFade = smoothstep(1.0, 0.55, y);
        float sideFade = smoothstep(0.0, 0.14, vUv.x) * smoothstep(1.0, 0.86, vUv.x);

        vec3 crimson = vec3(1.0, 0.14, 0.42);
        vec3 violet = vec3(0.55, 0.12, 0.96);
        vec3 electric = vec3(0.35, 0.92, 1.0);
        vec3 col = mix(violet, crimson, clamp(curtain + uDanger * 0.35, 0.0, 1.0));
        col = mix(col, electric, clamp(bolt * 0.85 + baseSeam * 0.55, 0.0, 1.0));

        float alpha = (0.38 + curtain * 0.28 + bolt * 0.62 + baseSeam * 0.55) * topFade * sideFade * (0.76 + uDanger * 0.24);
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.92));
      }
    `,
  });
}
