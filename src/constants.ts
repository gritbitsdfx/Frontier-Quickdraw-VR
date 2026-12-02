import type {EnvironmentId, EnvironmentPalette} from './types';

export const ROUND_DURATION_SECONDS = 60;
export const MAX_CHAMBERS = 6;
export const RELOAD_DURATION_SECONDS = 0.75;
export const COMBO_WINDOW_SECONDS = 3.2;
export const MAX_COMBO_MULTIPLIER = 5;

export const SCORE_VALUES = {
  crow: 100,
  hawk: 200,
  condor: 500,
  outlaw: 150,
  deputyPenalty: -100,
  bottle: 75,
  can: 50,
  crate: 40,
  tnt: 250,
  bell: 120,
} as const;

export const ENVIRONMENT_PALETTES: Record<EnvironmentId, EnvironmentPalette> = {
  noon: {
    id: 'noon',
    label: 'High Noon',
    skyTop: 0x2c78b8,
    skyHorizon: 0xf4cfa0,
    skyBottom: 0xc28a56,
    sunColor: 0xfff3d6,
    sunIntensity: 2.8,
    sunPosition: [14, 24, -10],
    hemiSky: 0x9cd3ff,
    hemiGround: 0x9c6b3f,
    hemiIntensity: 1.15,
    fogColor: 0xe6be90,
    fogDensity: 0.012,
    sandTint: 0xd9a870,
    mesaTint: 0xb55e38,
    lanternIntensity: 0.3,
    starsVisible: false,
  },
  sunset: {
    id: 'sunset',
    label: 'Sunset Gulch',
    skyTop: 0x2a1d4f,
    skyHorizon: 0xff7b47,
    skyBottom: 0x6b2f26,
    sunColor: 0xffa054,
    sunIntensity: 2.5,
    sunPosition: [-18, 8, -24],
    hemiSky: 0xff9e75,
    hemiGround: 0x4a261d,
    hemiIntensity: 1.0,
    fogColor: 0xc96244,
    fogDensity: 0.015,
    sandTint: 0xc47d58,
    mesaTint: 0x8c3c2b,
    lanternIntensity: 1.6,
    starsVisible: false,
  },
  starlit: {
    id: 'starlit',
    label: 'Starlit Frontier',
    skyTop: 0x070b1a,
    skyHorizon: 0x1d2b4f,
    skyBottom: 0x0c0f1a,
    sunColor: 0xaec8ff,
    sunIntensity: 1.1,
    sunPosition: [12, 18, -20],
    hemiSky: 0x3b4d82,
    hemiGround: 0x241812,
    hemiIntensity: 0.9,
    fogColor: 0x16203b,
    fogDensity: 0.016,
    sandTint: 0x736358,
    mesaTint: 0x453533,
    lanternIntensity: 3.4,
    starsVisible: true,
  },
};
