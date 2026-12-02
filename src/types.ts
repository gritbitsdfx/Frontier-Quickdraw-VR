import type * as THREE from 'three';

export type EnvironmentId = 'noon' | 'sunset' | 'starlit';

export type GamePhase = 'ready' | 'playing' | 'gameover';

export type BirdSpecies = 'crow' | 'hawk' | 'condor';

export type CowboyRole = 'outlaw' | 'deputy';

export type PropKind = 'bottle' | 'can' | 'crate' | 'tnt' | 'bell';

export interface EnvironmentPalette {
  id: EnvironmentId;
  label: string;
  skyTop: number;
  skyHorizon: number;
  skyBottom: number;
  sunColor: number;
  sunIntensity: number;
  sunPosition: [number, number, number];
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  fogColor: number;
  fogDensity: number;
  sandTint: number;
  mesaTint: number;
  lanternIntensity: number;
  starsVisible: boolean;
}

export interface ShootableMetadata {
  kind: 'bird' | 'cowboy' | 'prop' | 'action';
  id: string;
  points: number;
  onHit: (hitPoint: THREE.Vector3, rayDir: THREE.Vector3) => void;
}
