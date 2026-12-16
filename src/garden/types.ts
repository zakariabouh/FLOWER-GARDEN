export type CameraPreset = 'sanctuary' | 'pond' | 'lantern' | 'macro';

export type MotionPermissionState =
  | 'unknown'
  | 'prompt'
  | 'granted'
  | 'denied'
  | 'unsupported';

export interface FlowerInstanceData {
  id: number;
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
  onFlowerFocusChange?: (focused: boolean) => void;
  onMotionStateChange?: (state: MotionPermissionState) => void;
  onFirstInteraction?: () => void;
}
