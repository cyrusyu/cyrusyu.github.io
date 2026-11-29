# cyrusyu.github.io

Personal site for Cyrus Yu, Mechanical Engineering at the University of Waterloo.
Live at **https://cyrusyu.github.io**.

Work history is drawn as a mountain road. As you scroll, a white 1990 NA Miata
drives up a switchback road, past one stop per job, with the latest role at the
summit. A Strava-style HUD and elevation profile track the climb. Projects get
their own mountain, with collapsible cards and photo galleries.

## Stack

Plain HTML, CSS and JavaScript modules. There's no framework, build step or dependencies.
GitHub Pages serves the repository as-is.

```
index.html          Page markup
css/styles.css      All styles (light and dark themes via CSS custom properties)
js/main.js          Entry point: wires up sections, theme toggle, nav highlighting
js/trail.js         Reusable mountain + car + scroll-synced route renderer
js/experience.js    Builds job cards from data and mounts the trail
js/projects.js      Collapsible project cards, galleries and photo viewer
js/dates.js         Month parsing and formatting helpers
js/theme.js         Light/dark toggle
data/jobs.js        Work history (edit this to add a job)
data/projects.js    Projects (edit this to add a project)
assets/logos/       Single-colour company marks (SVG, drawn with currentColor)
assets/img/         Illustrations (the Miata)
```

## Run locally

ES modules need to be served over HTTP, not opened as a file. Any static server works:

```sh
python -m http.server 8000
# or
npx serve .
```

Then open http://localhost:8000.

## Adding a job

Add an entry to `data/jobs.js`. Order doesn't matter, because the trail sorts by start date.

```js
{
  id: "company-role",
  company: "Company",
  title: "Role Title",
  tag: "Intern",              // optional, shown smaller under the title
  team: "Team or focus",      // optional
  start: "2027-05",
  end: "2027-08",             // optional, omit for a single month
  logo: "assets/logos/company.svg",
}
```

Logos are used as CSS masks, so any single-colour SVG works and takes the theme's colour automatically.

## Adding a project

Add an entry to `data/projects.js` and put its photos under `assets/projects/<id>/`.
The Projects section switches from its "coming soon" state as soon as the list isn't empty.
Each project becomes a collapsible card with a gallery that holds any number of photos.
Link directly to one with `#project-<id>`. The full schema is documented at the top of `data/projects.js`.

## License

Code is MIT licensed (see [LICENSE](LICENSE)). Text, photos and the Miata illustration are © Cyrus Yu.
Company names and marks belong to their respective owners and appear only to identify past employers.
