# PlayGround

<!-- omgithub:readme:start -->
## 🚀 Build, play, and remix with OMGithub

**Created using [OMGithub.com](https://go.ondev.store/).**

[![OMGithub](https://img.shields.io/badge/OMGithub-Open%20project-orange?style=for-the-badge)](https://go.ondev.store/broidkfr140/PlayGround)
[![GitHub](https://img.shields.io/badge/GitHub-Source-181717?logo=github&style=for-the-badge)](https://github.com/broidkfr140/PlayGround)

- 🎮 [Open the project](https://go.ondev.store/broidkfr140/PlayGround).
- ✨ [Remix this project](https://go.ondev.store/broidkfr140/PlayGround?remix=1).
- 💻 [Explore the source](https://github.com/broidkfr140/PlayGround).
- 🛠️ [Check build runs](https://github.com/broidkfr140/PlayGround/actions).
- 🐛 [Report an issue](https://github.com/broidkfr140/PlayGround/issues).
- 👤 [Explore the creator's projects](https://go.ondev.store/broidkfr140).
- 🌍 [Create with OMGithub](https://go.ondev.store/).
<!-- omgithub:readme:end -->

## POOLROOMS — Level 37

A first-person liminal pool complex built with Three.js. Sunlight hangs in the
air, the water never stops moving, and the halls go on a little too long.

The complex now spans roughly **112 × 74 metres**, with four connected areas:

- **The Grand Pool** — a colonnaded atrium with a 36 × 28 m sunlit basin.
- **The Long Hall** — a 34 m shallow-water gallery under a strip skylight.
- **The Deep End** — a 2.2 m basin with submerged steps and a high window wall.
- **The Mirror Gallery** — a long reflecting pool framed by columns and arches.

Floors run continuously beneath every wall and through every archway, with a
small stone base trim at each junction, so there are no seams or holes between
rooms.

### Play

No build step. Serve the folder with any static file server:

```bash
python3 -m http.server 3000
```

Then open `http://localhost:3000`.

### Controls

| Input | Action |
| --- | --- |
| `W` `A` `S` `D` / arrows | Move |
| Mouse | Look (click to capture the pointer) |
| Drag | Look when pointer lock is unavailable |
| `Shift` | Run |
| `Esc` | Pause / release the pointer |
| `H` | Hide/show the HUD |

When paused, click **Resume** to capture the pointer and continue.

On touch devices, drag anywhere to look and use the on-screen joystick to move.

### Technical notes

- Seamless slab-under-wall construction and continuous doorway thresholds.
- Procedural tile, plaster, sky, water-normal, and sign textures.
- Real-time planar water reflection with depth absorption, animated caustics,
  interactive ripple rings, sun glitter, and a shore foam line.
- Custom half-float bloom pass that stays stable on software WebGL.
- Procedural ambience, reverb, wet footsteps, splashes, and drips (Web Audio).
- Quality flags: `?nolock=1` (drag-look), `?nobloom=1`, `?nopost=1`.
