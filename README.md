# HIGAN — The Living Garden

An interactive 3D Japanese nocturnal garden built with React, TypeScript, and Three.js, featuring hundreds of procedurally modeled *Lycoris radiata* (red spider lilies) with spring physics, custom GLSL shaders, reflective water, fireflies, device motion support, and a procedural Web Audio soundscape.

## Local Installation & Launch

```bash
npm install
npm run dev
```

Open `http://localhost:3000` in your browser.

### Production Build

```bash
npm run build
npm run preview
```

## Controls

- **Touch / Click a lily**: Bends the flower, ripples neighboring blooms, emits luminous pollen embers, and glides into a cinematic close-up.
- **Swipe / Drag across the garden**: Sends an organic wave through the flowers along your path (`Shift + Drag` when in Explore mode).
- **Explore Camera**: Switch to **Explore** mode, or use right-click drag / two-finger pinch & rotate / mouse wheel / `WASD` or Arrow keys.
- **Wind Gust**: Press `Space` or tap **Breeze** (or shake your phone on mobile).
- **Sound & Motion**: Toggle ambient sound in the top-right corner; on iOS mobile browsers, tap **Motion** in the bottom bar to enable tilt and shake sensors.
- **Hide Controls**: Press `H` or tap the dock chevron for pure full-screen contemplation.
