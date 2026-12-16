import { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Compass,
  Hand,
  Smartphone,
  Volume2,
  VolumeX,
  Wind,
} from 'lucide-react';
import { GardenAudioEngine } from './garden/audio';
import { GardenScene, InteractionMode } from './garden/GardenScene';
import { CameraPreset, MotionPermissionState } from './garden/types';

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<GardenScene | null>(null);
  const audioRef = useRef<GardenAudioEngine | null>(null);

  const [entered, setEntered] = useState(false);
  const [hintVisible, setHintVisible] = useState(false);
  const [muted, setMuted] = useState(false);
  const [mode, setMode] = useState<InteractionMode>('touch');
  const [preset, setPreset] = useState<CameraPreset>('sanctuary');
  const [isFlowerFocused, setIsFlowerFocused] = useState(false);
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [motionState, setMotionState] =
    useState<MotionPermissionState>('unknown');
  const [webglLost, setWebglLost] = useState(false);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const audio = new GardenAudioEngine();
    audioRef.current = audio;

    const scene = new GardenScene(container, audio, {
      onFlowerFocusChange: (focused) => setIsFlowerFocused(focused),
      onMotionStateChange: (state) => setMotionState(state),
    });
    sceneRef.current = scene;

    const canvas = container.querySelector('canvas');
    const handleLost = (e: Event) => {
      e.preventDefault();
      setWebglLost(true);
    };
    const handleRestored = () => {
      setWebglLost(false);
    };
    canvas?.addEventListener('webglcontextlost', handleLost);
    canvas?.addEventListener('webglcontextrestored', handleRestored);

    const handleToggleDockKey = (e: KeyboardEvent) => {
      if (e.key === 'h' || e.key === 'H') {
        setDockCollapsed((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleToggleDockKey);

    return () => {
      window.removeEventListener('keydown', handleToggleDockKey);
      canvas?.removeEventListener('webglcontextlost', handleLost);
      canvas?.removeEventListener('webglcontextrestored', handleRestored);
      scene.dispose();
      audio.dispose();
      sceneRef.current = null;
      audioRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!entered) return;
    setHintVisible(true);
    const timer = window.setTimeout(() => setHintVisible(false), 7500);
    return () => window.clearTimeout(timer);
  }, [entered]);

  const handleEnterGarden = () => {
    if (entered) return;
    audioRef.current?.initAndResume();
    setEntered(true);

    // Subtle welcoming breeze as the veil lifts
    window.setTimeout(() => {
      sceneRef.current?.triggerWindGust();
    }, 350);
  };

  const handleToggleSound = () => {
    if (!audioRef.current) return;
    const nextMuted = audioRef.current.toggleMute();
    setMuted(nextMuted);
  };

  const handleModeChange = (nextMode: InteractionMode) => {
    setMode(nextMode);
    sceneRef.current?.setInteractionMode(nextMode);
  };

  const handlePresetChange = (nextPreset: CameraPreset) => {
    setPreset(nextPreset);
    sceneRef.current?.setCameraPreset(nextPreset);
  };

  const handleWindGust = () => {
    audioRef.current?.initAndResume();
    sceneRef.current?.triggerWindGust();
  };

  const handleEnableMotion = async () => {
    if (!sceneRef.current) return;
    const state = await sceneRef.current.requestMotionPermission();
    setMotionState(state);
  };

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#05050a] text-[#f4efe9]">
      {/* Dedicated WebGL Mount Container */}
      <div
        ref={mountRef}
        className="absolute inset-0 h-full w-full"
        aria-label="HIGAN 3D Living Spider Lily Garden"
      />

      {/* WebGL Context Loss Graceful Fallback */}
      {webglLost && (
        <div className="absolute inset-0 z-50 flex flex-col items-center justify-center bg-[#06060c] px-6 text-center">
          <h1 className="font-display text-4xl tracking-[0.25em] text-[#f4efe9]">
            HIGAN
          </h1>
          <p className="mt-3 max-w-md text-sm text-[#b9b0ad]">
            Graphics context paused. Reload the page to restore the garden.
          </p>
        </div>
      )}

      {/* Opening Atmospheric Title Veil */}
      <div
        onClick={handleEnterGarden}
        role="button"
        tabIndex={entered ? -1 : 0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            handleEnterGarden();
          }
        }}
        aria-label="Enter HIGAN — The Living Garden"
        className={`absolute inset-0 z-30 flex cursor-pointer flex-col items-center justify-center bg-[#05050b]/72 px-6 text-center transition-all duration-1000 ease-out ${
          entered
            ? 'pointer-events-none opacity-0 scale-105'
            : 'pointer-events-auto opacity-100 scale-100'
        }`}
      >
        <div className="max-w-lg">
          <p className="font-sans-ui text-xs tracking-[0.38em] text-[#e05a4f] uppercase">
            彼岸花
          </p>
          <h1 className="font-display mt-3 text-6xl font-medium tracking-[0.26em] text-[#f7f1ec] sm:text-7xl">
            HIGAN
          </h1>
          <p className="font-display mt-1 text-xl tracking-[0.18em] text-[#cfc5c0] sm:text-2xl">
            The Living Garden
          </p>
          <div className="mx-auto my-7 h-px w-20 bg-gradient-to-r from-transparent via-[#d94136]/60 to-transparent" />
          <p className="font-display text-lg italic tracking-wide text-[#dcd2cd] sm:text-xl">
            “Touch the world. Let it breathe.”
          </p>
          <span className="mt-10 inline-block border-b border-white/25 pb-1 font-sans-ui text-xs tracking-[0.26em] text-[#cfc6c2] uppercase transition-colors hover:border-[#e64a3e] hover:text-white">
            Enter Garden
          </span>
        </div>
      </div>

      {/* In-Garden Minimal Interface */}
      <div
        className={`pointer-events-none absolute inset-0 z-20 transition-opacity duration-700 ${
          entered ? 'opacity-100' : 'opacity-0'
        }`}
      >
        {/* Top Bar: Quiet Wordmark + Sound / Focus Return */}
        <header className="flex items-center justify-between px-5 pt-4 sm:px-7 sm:pt-5">
          <button
            type="button"
            onClick={() => handlePresetChange('sanctuary')}
            className="pointer-events-auto flex items-baseline gap-2.5 text-left transition-opacity hover:opacity-80 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#e64a3e]"
          >
            <span className="font-display text-lg font-medium tracking-[0.24em] text-[#f4efe9]">
              HIGAN
            </span>
            <span className="hidden text-xs tracking-[0.14em] text-[#a59b99] sm:inline">
              · The Living Garden
            </span>
          </button>

          <div className="pointer-events-auto flex items-center gap-3">
            {isFlowerFocused && (
              <button
                type="button"
                onClick={() => sceneRef.current?.clearFlowerFocus()}
                className="rounded-md border border-white/15 bg-[#090912]/88 px-3 py-1.5 text-xs font-medium text-[#ede5e1] transition-colors hover:border-[#e0483c]/60 hover:text-white whitespace-nowrap shrink-0"
              >
                Overview
              </button>
            )}

            <button
              type="button"
              onClick={handleToggleSound}
              aria-label={muted ? 'Unmute garden soundscape' : 'Mute garden soundscape'}
              title={muted ? 'Unmute sound' : 'Mute sound'}
              className="flex h-10 w-10 items-center justify-center rounded-md border border-white/15 bg-[#090912]/88 text-[#e7ded9] transition-colors hover:border-white/30 hover:text-white focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#e64a3e]"
            >
              {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
            </button>
          </div>
        </header>

        {/* Disappearing Interaction Hint */}
        <div
          className={`pointer-events-none absolute inset-x-0 bottom-24 flex justify-center px-4 transition-opacity duration-1000 ${
            hintVisible && !dockCollapsed ? 'opacity-100' : 'opacity-0'
          }`}
        >
          <p className="text-center text-xs tracking-[0.1em] text-[#d6ccc8]/85">
            Touch or swipe across the lilies · Tap a bloom for close-up · Right-drag or pinch to explore
          </p>
        </div>

        {/* Collapsible Bottom Control Dock */}
        <div
          className={`pointer-events-auto fixed bottom-4 left-1/2 z-20 -translate-x-1/2 transition-transform duration-300 ease-out ${
            dockCollapsed ? 'translate-y-[calc(100%-22px)]' : 'translate-y-0'
          }`}
          style={{ maxWidth: 'min(92vw, 760px)' }}
        >
          <div className="flex justify-center">
            <button
              type="button"
              onClick={() => setDockCollapsed((v) => !v)}
              aria-label={dockCollapsed ? 'Show controls' : 'Hide controls'}
              className="flex h-6 items-center gap-1 rounded-t-md border border-b-0 border-white/12 bg-[#090912]/90 px-3 text-[11px] tracking-wider text-[#b3a8a5] transition-colors hover:text-white"
            >
              {dockCollapsed ? (
                <>
                  <ChevronUp className="h-3.5 w-3.5" />
                  <span>Controls</span>
                </>
              ) : (
                <ChevronDown className="h-3.5 w-3.5" />
              )}
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2 rounded-lg border border-white/12 bg-[#090912]/92 px-3 py-2 shadow-2xl sm:flex-nowrap sm:gap-3">
            {/* Interaction Mode */}
            <div className="flex items-center gap-1 rounded-md bg-white/[0.04] p-0.5">
              <button
                type="button"
                onClick={() => handleModeChange('touch')}
                className={`flex items-center gap-1.5 rounded px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  mode === 'touch'
                    ? 'bg-[#b31b24] text-white'
                    : 'text-[#bfb5b1] hover:text-white'
                }`}
              >
                <Hand className="h-3.5 w-3.5" />
                <span>Touch</span>
              </button>
              <button
                type="button"
                onClick={() => handleModeChange('orbit')}
                className={`flex items-center gap-1.5 rounded px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  mode === 'orbit'
                    ? 'bg-[#b31b24] text-white'
                    : 'text-[#bfb5b1] hover:text-white'
                }`}
              >
                <Compass className="h-3.5 w-3.5" />
                <span>Explore</span>
              </button>
            </div>

            <div className="hidden h-5 w-px bg-white/10 sm:block" />

            {/* Camera Viewpoints */}
            <div className="flex items-center gap-1">
              {(
                [
                  ['sanctuary', 'Overview'],
                  ['pond', 'Pond'],
                  ['lantern', 'Lantern'],
                  ['macro', 'Bloom'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => handlePresetChange(id)}
                  className={`rounded px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    preset === id && !isFlowerFocused
                      ? 'bg-white/12 text-white'
                      : 'text-[#a89e9a] hover:bg-white/[0.05] hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="hidden h-5 w-px bg-white/10 sm:block" />

            {/* Wind Gust Trigger */}
            <button
              type="button"
              onClick={handleWindGust}
              className="flex items-center gap-1.5 rounded px-2.5 py-1.5 text-xs font-medium text-[#dcd2ce] transition-colors hover:bg-white/[0.06] hover:text-white whitespace-nowrap shrink-0"
              title="Trigger wind gust (Space)"
            >
              <Wind className="h-3.5 w-3.5 text-[#e65548]" />
              <span>Breeze</span>
            </button>

            {/* Mobile Motion Sensor Permission (shown when browser requires explicit prompt) */}
            {motionState === 'prompt' && (
              <button
                type="button"
                onClick={handleEnableMotion}
                className="flex items-center gap-1.5 rounded border border-[#e0483c]/40 bg-[#b31b24]/25 px-2.5 py-1.5 text-xs font-medium text-[#ffcfc9] transition-colors hover:bg-[#b31b24]/45 whitespace-nowrap shrink-0"
              >
                <Smartphone className="h-3.5 w-3.5" />
                <span>Motion</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
