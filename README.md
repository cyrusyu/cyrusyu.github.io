# cyrusyu.github.io

Personal site of Cyrus Yu, Mechanical Engineering at the University of Waterloo: **https://cyrusyu.github.io**

A scroll-driven 3D drive up a low-poly mountain, one stop per role, ending in Summit Run, a small
racing game on the same mountain (`js/game/race.js`, loaded only when played).

## Run locally

Static site, no build step. Serve the folder over HTTP (ES modules and the heightmap don't load from `file://`):

```sh
python -m http.server 8000
```

Then open http://localhost:8000. Add `?debug` to expose `window.__world` for tuning camera shots.

## Edit content

- **Jobs:** `data/jobs.js`. Stops are sorted by start date. An optional `cameo` parks a 3D model beside the
  road at that stop; stops without one get a basecamp flying the company logo.
- **Projects:** `data/projects.js` (schema at the top), with photos in `assets/projects/<id>/`. The robot
  arm card shows its CAD live (`js/ui/robot-arm.js`): the assembly is rigged at its servo horns and driven by
  inverse kinematics, so visitors can pick up and move the blocks.
- **Releasing:** bump the `?v=` date in `index.html` (stylesheets, import map, `app.js`) on every deploy, so
  browsers never mix new files with older cached ones. A new `.js` file needs its own import map entry.
- **Analytics:** off until `GOATCOUNTER` in `js/analytics.js` holds a GoatCounter site code. It also
  reports copies of the site served elsewhere, and visits to `/backup/`, a honeypot that `robots.txt` disallows.
- **Models:** compress new `.glb` files before adding them, for example with
  `npx @gltf-transform/cli optimize in.glb out.glb --compress meshopt --texture-compress webp`.

## Stack

[Three.js](https://threejs.org), [GSAP](https://gsap.com) and [Lenis](https://lenis.darkroom.engineering),
loaded from jsDelivr at pinned versions through the import map in `index.html`.

## Credits

3D models from Sketchfab, compressed and rescaled for the web:

- ["Mazda MX-5 MIATA (NA)"](https://sketchfab.com/3d-models/mazda-mx-5-miata-na-5975ffef4ffc4a53a6c626e5d16040fb) by themodel_finder, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), recoloured
- ["Food Truck"](https://sketchfab.com/3d-models/food-truck-ea0bfe0e409843c887dbf9f7a0634bfb) by ARGYLLE, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
- ["Tesla 2018 Model 3"](https://sketchfab.com/3d-models/tesla-2018-model-3-5ef9b845aaf44203b6d04e2c677e444f) by Ameer Studio, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
- ["Tesla Semi"](https://sketchfab.com/3d-models/tesla-semi-39ffc7c746184e0c9ebd5bbcd0b405dd) by Aleksei Rozumnyi, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
- ["White Cargo Van"](https://sketchfab.com/3d-models/white-cargo-van-4e6d74444827437a81907f0b5087c367) by SuperScriptDEV2, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
- ["2011 Lexus LFA"](https://sketchfab.com/3d-models/2011-lexus-lfa-83d062d1cd144e6a944c7415ef864889) by Ddiaz Design, [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/)
- ["Electron - Rocket Lab"](https://sketchfab.com/3d-models/electron-rocket-lab-0376dfab27574a909cb8714841379894) by Stanley Creative, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)

Terrain derived from [AWS Terrain Tiles](https://registry.opendata.aws/terrain-tiles/)
([attribution](https://github.com/tilezen/joerd/blob/master/docs/attribution.md)).

## License

Code: MIT (see [LICENSE](LICENSE)). The 3D models keep their own licenses above; `assets/models/props/lexus-lfa.glb`
is shared under CC BY-NC-SA 4.0. Company names and logos belong to their owners and only identify employers.
