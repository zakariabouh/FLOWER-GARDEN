export type FlowerSpeciesId =
  | 'higanbana'
  | 'sakura'
  | 'white_sakura'
  | 'wisteria'
  | 'iris'
  | 'camellia'
  | 'chrysanthemum'
  | 'lotus'
  | 'plum';

export type TimeOfDayMode = 'night' | 'morning';

export type CameraPreset = 'sanctuary' | 'pond' | 'lantern' | 'macro';

export type MotionPermissionState =
  | 'unknown'
  | 'prompt'
  | 'granted'
  | 'denied'
  | 'unsupported';

export type SwayKinematicsMode = 'stem' | 'bough' | 'cascade' | 'water';

export interface SpeciesDefinition {
  id: FlowerSpeciesId;
  name: string;
  japaneseName: string;
  swatchColor: string;
  habitat: 'land' | 'water';
  stemHeight: number;
  headPivotY: number;
  swayMode: SwayKinematicsMode;
  stiffness: number;
  damping: number;
  windSensitivity: number;
  flutterIntensity: number;
  stemLagFactor: number;
  petalBaseColor: string;
  petalTipColor: string;
  petalGlowColor: string;
  stemColor: string;
  leafColor: string;
  stamenColor: string;
  antherColor: string;
  petalRoughness: number;
  leafRoughness: number;
  petalClearcoat: number;
  leafClearcoat: number;
}

export interface FlowerInstanceData {
  id: number;
  speciesId: FlowerSpeciesId;
  localSlot: number;
  x: number;
  y: number;
  z: number;
  scale: number;
  rotationY: number;
  phase: number;
  hueShift: number;
}

export interface RippleWave {
  x: number;
  z: number;
  radius: number;
  maxRadius: number;
  speed: number;
  strength: number;
  age: number;
}

export interface GardenStatusCallbacks {
  onFlowerFocusChange?: (focused: boolean, speciesName?: string) => void;
  onMotionStateChange?: (state: MotionPermissionState) => void;
  onFirstInteraction?: () => void;
}
