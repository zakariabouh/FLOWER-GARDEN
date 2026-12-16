# HIGAN — The Living Garden

An interactive 3D Japanese sanctuary built with React, TypeScript, and Three.js, featuring 9 selectable botanical species, Morning and Night atmospheres, procedural wind waves, spring-lag physics, reflective water, and a procedural Web Audio soundscape.

## Flower Species

- **Red Spider Lily (Higanbana)** · **Sakura** · **White Cherry Blossom** · **Wisteria** · **Japanese Iris** · **Camellia** · **Chrysanthemum** · **Lotus** (floating on pond water) · **Plum Blossom**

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

- **Tap / Click a flower**: Bends the bloom, ripples neighbors, emits particles, and glides into a macro close-up.
- **Touch & Hold**: Gently draws nearby blooms toward your touch, releasing particles and leaving lingering kinetic memory.
- **Swipe / Drag**: Sweeps organic waves across the garden (`Shift + Drag` in Explore mode).
- **Morning / Night**: Toggle time of day in the top-right to transition sunlight, sky, clouds, dew, fireflies, and soundscape.
- **Species**: Open **Species** in the bottom dock to mix any combination of the 9 flowers.
- **Explore & Wind**: Switch to **Explore** (or right-drag, pinch, scroll, `WASD`/Arrows) to move around; press `Space` or tap **Breeze** (or shake on mobile) for a wind gust; press `H` to hide controls.
