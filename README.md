# cyrusyu.github.io

Personal site for Cyrus Yu, Mechanical Engineering at the University of Waterloo.
Live at **https://cyrusyu.github.io**.

A 3D, scroll-driven drive up a snowy low-poly mountain. A white 1990 NA Miata climbs a
route planned across the terrain, one switchback per role, while a Strava-style orange
line traces the climb and an elevation profile tracks progress. The next peak over is
the Projects mountain.

## Stack

Static site, no build step. GitHub Pages serves the repo as-is.

- [Three.js](https://threejs.org) r170: terrain, sky, lighting, the car and the route line
- [GSAP](https://gsap.com) 3.13 (ScrollTrigger, SplitText): text reveals and UI transitions
- [Lenis](https://lenis.darkroom.engineering): smooth scrolling

Libraries load from jsDelivr at pinned versions through the import map in `index.html`.

```
index.html             Markup, import map
css/styles.css         Layout, frosted-glass UI, loader, fallback styles
js/app.js              Entry: loader, scroll -> camera state, stop cards, map pins
js/scene/world.js      Renderer, sky, sun and shadows, snow, route line, car, camera direction
js/scene/terrain.js    Heightmap decoding, faceted low-poly terrain, exact surface sampler
js/scene/ranges.js     Distant low-poly mountain ranges on the horizon
js/scene/clouds.js     Drifting cloud billboards
js/scene/route.js      A* route planner (grade-penalised, so it finds switchbacks)
js/scene/car.js        Loads the Miata .glb (falls back to miata-standin.js)
js/projects.js         Collapsible project cards, galleries, photo viewer
js/ui/timeline.js      Clickable job timeline (one dot per role)
js/ui/roles.js         Compact "Every stop" table of all roles
js/ui/snap.js          Gentle scroll snapping to each job and section (wheel, trackpad, keys)
js/scene/thrusters.js  Cold-gas thruster puffs for the return flight
data/jobs.js           Work history (edit this to add a job)
data/projects.js       Projects (edit this to add a project)
assets/terrain/        terrain.png, a Terrarium-encoded heightmap (~23 m per px)
assets/models/         miata.glb
assets/logos/          Square logo tiles (PNG); single-colour SVG marks are also supported
```

## Run locally

ES modules and the heightmap need to be served over HTTP:

```sh
python -m http.server 8000
# or
npx serve .
```

Then open http://localhost:8000. Add `?debug` to expose `window.__world` and `window.__lenis`.
Setting `window.__freeze = { hero: 1, trip: 0.5 }` holds a scroll state for tuning camera shots,
and `window.__instantDrive = true` makes the car jump straight to the scroll position (handy for
automated layout checks in throttled browsers).

## Editing content

**Jobs:** add an entry to `data/jobs.js`. Order doesn't matter; the climb sorts by start date and
places stops evenly along the route. If the latest role is at a company from earlier in the climb
(Tesla, currently), it gets no new road stop: after the summit the Miata fires its cold-gas
thrusters, barrel-rolls off the mountain and lands back at that company's earlier stop, whose card
then shows the latest role. Otherwise the latest role simply sits at the summit.

**Projects:** add entries to `data/projects.js` (schema and example at the top of the file) and put
photos under `assets/projects/<id>/`. The section switches from "coming soon" automatically.

**Car:** `js/scene/car.js` exports `MODEL` (paint colour, wheel node names, orientation) to adapt a
different `.glb`.

## Accessibility & fallbacks

- `prefers-reduced-motion`: no smooth scrolling, snow or camera easing.
- No WebGL2: the 3D scene is skipped and the full work history renders as a list.
- Every role is also in a semantic `<ol>` for screen readers and search engines.

## Security

- This is a fully static site: it needs no API keys, tokens or server, and none are stored in the repo
  (the full git history has been scanned for key formats and secret-like files).
- `.gitignore` blocks `.env*`, key/certificate files and anything named `*secret*`/`*credentials*`, so they
  can't be committed by accident. If a key is ever needed (for example in a GitHub Action), keep it in
  GitHub repository secrets, never in the code.
- All page content is inserted with `textContent` (no HTML injection from data files), external links
  use `rel="noopener"`, and third-party libraries are pinned to exact versions.
- The `?debug` URL flag only exposes local testing helpers (camera and scroll controls); there is no data,
  account or secret behind it.

## Credits

- **Miata model:** ["Mazda MX-5 MIATA (NA)"](https://sketchfab.com/3d-models/mazda-mx-5-miata-na-5975ffef4ffc4a53a6c626e5d16040fb)
  by themodel_finder, licensed [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Paint recoloured.
- **Terrain:** derived from [AWS Terrain Tiles](https://registry.opendata.aws/terrain-tiles/), see the
  [data attribution](https://github.com/tilezen/joerd/blob/master/docs/attribution.md).

These credits also live in a comment at the end of `index.html`.

## License

Code is MIT licensed (see [LICENSE](LICENSE)). The Miata model keeps its CC BY 4.0 license.
Company names and marks belong to their respective owners and only identify past employers.
