import { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Compass,
  Flower2,
  Hand,
  Moon,
  Smartphone,
  Sun,
  Volume2,
  VolumeX,
  Wind,
} from 'lucide-react';
import { GardenAudioEngine } from './garden/audio';
import { GardenScene, InteractionMode } from './garden/GardenScene';
import { SPECIES_CATALOG } from './garden/species';
import {
  CameraPreset,
  FlowerSpeciesId,
  MotionPermissionState,
  TimeOfDayMode,
} from './garden/types';

const DEFAULT_SPECIES: FlowerSpeciesId[] = [
  'higanbana',
  'sakura',
  'wisteria',
  'iris',
  'lotus',
];

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<GardenScene | null>(null);
  const audioRef = useRef<GardenAudioEngine | null>(null);

  const [entered, setEntered] = useState(false);
  const [hintVisible, setHintVisible] = useState(false);
  const [muted, setMuted] = useState(false);
  const [timeOfDay, setTimeOfDay] = useState<TimeOfDayMode>('night');
  const [mode, setMode] = useState<InteractionMode>('touch');
  const [preset, setPreset] = useState<CameraPreset>('sanctuary');
  const [selectedSpecies, setSelectedSpecies] =
    useState<FlowerSpeciesId[]>(DEFAULT_SPECIES);
  const [speciesMenuOpen, setSpeciesMenuOpen] = useState(false);
  const [focusedSpeciesName, setFocusedSpeciesName] = useState<string | null>(
    null,
  );
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [motionState, setMotionState] =
    useState<MotionPermissionState>('unknown');
  const [webglLost, setWebglLost] = useState(false);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const audio = new GardenAudioEngine();
    audioRef.current = audio;

    const scene = new GardenScene(
      container,
      audio,
      {
        onFlowerFocusChange: (focused, speciesName) =>
          setFocusedSpeciesName(focused ? speciesName ?? 'Bloom' : null),
        onMotionStateChange: (state) => setMotionState(state),
      },
      DEFAULT_SPECIES,
    );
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
    const timer = window.setTimeout(() => setHintVisible(false), 8000);
    return () => window.clearTimeout(timer);
  }, [entered]);

  const handleEnterGarden = () => {
    if (entered) return;
    audioRef.current?.initAndResume();
    setEntered(true);

    window.setTimeout(() => {
      sceneRef.current?.triggerWindGust();
    }, 350);
  };

  const handleToggleSound = () => {
    if (!audioRef.current) return;
    const nextMuted = audioRef.current.toggleMute();
    setMuted(nextMuted);
  };

  const handleToggleTimeOfDay = () => {
    const next: TimeOfDayMode = timeOfDay === 'night' ? 'morning' : 'night';
    setTimeOfDay(next);
    sceneRef.current?.setTimeOfDay(next);
  };

  const handleModeChange = (nextMode: InteractionMode) => {
    setMode(nextMode);
    sceneRef.current?.setInteractionMode(nextMode);
  };

  const handlePresetChange = (nextPreset: CameraPreset) => {
    setPreset(nextPreset);
    sceneRef.current?.setCameraPreset(nextPreset);
  };

  const handleToggleSpecies = (id: FlowerSpeciesId) => {
    setSelectedSpecies((prev) => {
      const exists = prev.includes(id);
      // Always keep at least 1 species blooming
      if (exists && prev.length === 1) return prev;
      const next = exists ? prev.filter((item) => item !== id) : [...prev, id];
      sceneRef.current?.setActiveSpecies(next);
      return next;
    });
  };

  const handleSelectAllSpecies = () => {
    const allIds = SPECIES_CATALOG.map((s) => s.id);
    setSelectedSpecies(allIds);
    sceneRef.current?.setActiveSpecies(allIds);
  };

  const handleSelectSoloHiganbana = () => {
    const solo: FlowerSpeciesId[] = ['higanbana'];
    setSelectedSpecies(solo);
    sceneRef.current?.setActiveSpecies(solo);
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

  const isMorning = timeOfDay === 'morning';

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#05050a] text-[#f4efe9]">
      {/* Dedicated WebGL Mount Container */}
      <div
        ref={mountRef}
        className="absolute inset-0 h-full w-full"
        aria-label="HIGAN 3D Living Japanese Garden"
      />

      {/* WebGL Context Loss Fallback */}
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
        {/* Top Bar: Quiet Wordmark + Morning/Night & Sound Controls */}
        <header className="flex items-center justify-between px-5 pt-4 sm:px-7 sm:pt-5">
          <button
            type="button"
            onClick={() => handlePresetChange('sanctuary')}
            className={`pointer-events-auto flex items-baseline gap-2.5 text-left transition-colors hover:opacity-80 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#e64a3e] ${
              isMorning
                ? 'text-[#1c2529] drop-shadow-[0_1px_4px_rgba(255,255,255,0.65)]'
                : 'text-[#f4efe9]'
            }`}
          >
            <span className="font-display text-lg font-medium tracking-[0.24em]">
              HIGAN
            </span>
            <span
              className={`hidden text-xs tracking-[0.14em] sm:inline ${
                isMorning ? 'text-[#39484f]' : 'text-[#a59b99]'
              }`}
            >
              · The Living Garden
            </span>
          </button>

          <div className="pointer-events-auto flex items-center gap-2.5">
            {focusedSpeciesName && (
              <button
                type="button"
                onClick={() => sceneRef.current?.clearFlowerFocus()}
                className="flex items-center gap-2 rounded-md border border-white/15 bg-[#090912]/88 px-3 py-2 text-xs font-medium text-[#ede5e1] transition-colors hover:border-[#e0483c]/60 hover:text-white whitespace-nowrap shrink-0"
              >
                <span className="text-[#e89d95]">{focusedSpeciesName}</span>
                <span aria-hidden="true" className="text-white/30">
                  ·
                </span>
                <span>Overview</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleToggleTimeOfDay}
              aria-label={
                isMorning ? 'Switch to Night mode' : 'Switch to Morning mode'
              }
              className="flex h-10 items-center gap-2 rounded-md border border-white/15 bg-[#090912]/88 px-3 text-xs font-medium text-[#ede5e1] transition-colors hover:border-white/30 hover:text-white whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#e64a3e]"
            >
              {isMorning ? (
                <>
                  <Sun className="h-3.5 w-3.5 text-[#f7c873]" />
                  <span>Morning</span>
                </>
              ) : (
                <>
                  <Moon className="h-3.5 w-3.5 text-[#a9c2ff]" />
                  <span>Night</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleToggleSound}
              aria-label={
                muted ? 'Unmute garden soundscape' : 'Mute garden soundscape'
              }
              title={muted ? 'Unmute sound' : 'Mute sound'}
              className="flex h-10 w-10 items-center justify-center rounded-md border border-white/15 bg-[#090912]/88 text-[#e7ded9] transition-colors hover:border-white/30 hover:text-white focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#e64a3e]"
            >
              {muted ? (
                <VolumeX className="h-4 w-4" />
              ) : (
                <Volume2 className="h-4 w-4" />
              )}
            </button>
          </div>
        </header>

        {/* Disappearing Interaction Hint */}
        <div
          className={`pointer-events-none absolute inset-x-0 bottom-24 flex justify-center px-4 transition-opacity duration-1000 ${
            hintVisible && !dockCollapsed && !speciesMenuOpen
              ? 'opacity-100'
              : 'opacity-0'
          }`}
        >
          <p
            className={`text-center text-xs tracking-[0.1em] ${
              isMorning
                ? 'text-[#1b272c]/90 drop-shadow-[0_1px_6px_rgba(255,255,255,0.85)]'
                : 'text-[#d6ccc8]/85'
            }`}
          >
            Touch or hold a flower · Swipe across blooms · Mix species or switch Morning & Night
          </p>
        </div>

        {/* Minimal Floating Species Selector Popover */}
        {speciesMenuOpen && !dockCollapsed && (
          <div
            className="pointer-events-auto fixed bottom-20 left-1/2 z-20 w-[min(92vw,520px)] -translate-x-1/2 rounded-lg border border-white/14 bg-[#090912]/94 p-4 shadow-2xl"
            role="dialog"
            aria-label="Select garden flower species"
          >
            <div className="mb-3 flex items-center justify-between gap-4 border-b border-white/10 pb-2.5">
              <div>
                <h2 className="font-display text-base font-medium tracking-wide text-[#f4efe9]">
                  Botanical Collection
                </h2>
                <p className="text-[11px] text-[#9e9491]">
                  {selectedSpecies.length} of {SPECIES_CATALOG.length} species blooming
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleSelectSoloHiganbana}
                  className="rounded px-2 py-1 text-[11px] font-medium text-[#c8beb9] transition-colors hover:bg-white/[0.06] hover:text-white whitespace-nowrap"
                >
                  Higanbana Only
                </button>
                <button
                  type="button"
                  onClick={handleSelectAllSpecies}
                  className="rounded bg-white/10 px-2.5 py-1 text-[11px] font-medium text-white transition-colors hover:bg-white/20 whitespace-nowrap"
                >
                  Mix All
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
              {SPECIES_CATALOG.map((sp) => {
                const active = selectedSpecies.includes(sp.id);
                return (
                  <button
                    key={sp.id}
                    type="button"
                    onClick={() => handleToggleSpecies(sp.id)}
                    aria-pressed={active}
                    className={`flex items-center gap-2 rounded-md border px-2.5 py-2 text-left transition-colors ${
                      active
                        ? 'border-white/25 bg-white/[0.09] text-white'
                        : 'border-white/[0.05] bg-transparent text-[#8d8380] hover:border-white/15 hover:text-[#d6ccc8]'
                    }`}
                  >
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-sm"
                      style={{
                        backgroundColor: sp.swatchColor,
                        opacity: active ? 1 : 0.35,
                      }}
                    />
                    <span className="min-w-0 truncate text-xs font-medium">
                      {sp.name}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Collapsible Bottom Control Dock */}
        <div
          className={`pointer-events-auto fixed bottom-4 left-1/2 z-20 -translate-x-1/2 transition-transform duration-300 ease-out ${
            dockCollapsed ? 'translate-y-[calc(100%-22px)]' : 'translate-y-0'
          }`}
          style={{ maxWidth: 'min(94vw, 840px)' }}
        >
          <div className="flex justify-center">
            <button
              type="button"
              onClick={() => {
                setDockCollapsed((v) => !v);
                setSpeciesMenuOpen(false);
              }}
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

          <div className="flex flex-wrap items-center justify-center gap-2 rounded-lg border border-white/12 bg-[#090912]/92 px-3 py-2 shadow-2xl sm:flex-nowrap sm:gap-2.5">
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
                    preset === id && !focusedSpeciesName
                      ? 'bg-white/12 text-white'
                      : 'text-[#a89e9a] hover:bg-white/[0.05] hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="hidden h-5 w-px bg-white/10 sm:block" />

            {/* Species Selector Toggle */}
            <button
              type="button"
              onClick={() => setSpeciesMenuOpen((v) => !v)}
              aria-expanded={speciesMenuOpen}
              className={`flex items-center gap-1.5 rounded px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                speciesMenuOpen
                  ? 'bg-white/15 text-white'
                  : 'text-[#dcd2ce] hover:bg-white/[0.06] hover:text-white'
              }`}
            >
              <Flower2 className="h-3.5 w-3.5 text-[#f0879d]" />
              <span>Species ({selectedSpecies.length})</span>
            </button>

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

            {/* Mobile Motion Sensor Permission */}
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
