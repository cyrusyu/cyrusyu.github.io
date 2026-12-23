# cyrusyu.github.io

Personal site of Cyrus Yu, Mechanical Engineering at the University of Waterloo: **https://cyrusyu.github.io**

A scroll-driven film of a drive up a snowy mountain, one stop per role, ending in Summit Run, a small racing
game on a live 3D version of the same mountain (`js/game/race.js`, loaded only when played).

## Run locally

Static site, no build step. Serve the folder over HTTP (ES modules and the heightmap don't load from `file://`):

```sh
python -m http.server 8000
```

Then open http://localhost:8000. Add `?debug` to expose `window.__film` and `window.__game`.

## Edit content

- **Jobs:** `data/jobs.js`. Stops are sorted by start date. An optional `cameo` parks a 3D model beside the
  road at that stop; stops without one get a basecamp flying the company logo. The film has the stops drawn
  into it, so a new or moved stop means drawing the film again (below); wording changes don't.
- **Projects:** `data/projects.js` (schema at the top), with photos in `assets/projects/<id>/`. The robot
  arm card shows its CAD live (`js/ui/robot-arm.js`): the assembly is rigged at its servo horns and driven by
  inverse kinematics, so visitors can pick up and move the blocks.
- **Releasing:** bump the `?v=` date in `index.html` (stylesheets, import map, `app.js`) on every deploy, so
  browsers never mix new files with older cached ones. A new `.js` file needs its own import map entry.
- **Analytics:** off until `GOATCOUNTER` in `js/analytics.js` holds a GoatCounter site code. It also
  reports copies of the site served elsewhere, and visits to `/backup/`, a honeypot that `robots.txt` disallows.
- **Models:** compress new `.glb` files before adding them, for example with
  `npx @gltf-transform/cli optimize in.glb out.glb --compress meshopt --texture-compress webp`.

## The film

`js/film/` plays it: `film.js` is the page's side, `player.js` moves the playhead with the scroll (on phones on a
thread of its own, `worker.js`, so the film and the scrolling never wait for each other), `reel.js` streams and decodes it around the
playhead, and `stage.js` draws an in-between picture for every screen refresh from the scene's own motion, so it
is smooth at 60, 120 or 144 Hz. `tools/film/` drew it, offline, from the same world as the game (needs Edge or
Chrome's graphics and the source models in `.film-cache/`; a few hours):

```sh
node tools/film/render.mjs wide    # every frame, 16:9 (tall: phones). Resumes where it stopped
node tools/film/encode.mjs wide    # packs them into assets/film/
node tools/film/stills.mjs wide    # the sharp picture of each stop, and index.json
```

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

The film (`assets/film/`) was drawn with these models, also from Sketchfab. Only pictures of them are in
this repository, not the models themselves:

- ["1989 Mazda MX-5 (NA)"](https://sketchfab.com/3d-models/1989-mazda-mx-5-na-bd6429f3d02a426f9a714a66c33bb353) by Res1n, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), repainted, with separated wheels and a soft top
- ["Urban Street Food Truck"](https://sketchfab.com/3d-models/urban-street-food-truck-fc79f10c9699476eaa58053191331af9) by ARTEL_3D, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), materials rebuilt
- ["Tesla 2018 Model 3"](https://sketchfab.com/3d-models/tesla-2018-model-3-5ef9b845aaf44203b6d04e2c677e444f) by Ameer Studio, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
- ["Excavator"](https://sketchfab.com/3d-models/excavator-3c4d505819294b4982a67218fa8baaa2) by Anton Krupnov, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), lettering removed
- ["FIAT DUCATO VAN 2023"](https://sketchfab.com/3d-models/fiat-ducato-van-2023-719410abfa414f399600a07ec2a3b2f4) by DR1KING100K, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), repainted; a simplified copy is part of `assets/projects/battery-pack/model.bin`
- ["Tesla Semi Long Range Prototype (2023)"](https://sketchfab.com/3d-models/tesla-semi-long-range-prototype-2023-4accb782b9524494a82e96148c5ce79b) by geyges, [Sketchfab Standard License](https://sketchfab.com/licenses)
- "Electron - Rocket Lab", listed above

## License

Code: MIT (see [LICENSE](LICENSE)). The 3D models keep their own licenses above; `assets/models/props/lexus-lfa.glb`
is shared under CC BY-NC-SA 4.0. Company names and logos belong to their owners and only identify employers.
