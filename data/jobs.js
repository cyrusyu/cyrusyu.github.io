/**
 * Work history shown on the Experience trail.
 *
 * Order in this file does not matter: the trail sorts by start date, so the
 * earliest job sits at the trailhead and the latest one at the summit.
 *
 * @typedef {Object} Job
 * @property {string} id       Unique, URL-safe id.
 * @property {string} company
 * @property {string} title
 * @property {string} [tag]    Shown smaller and lighter under the title, e.g. "Intern".
 * @property {string} [team]   Optional team or focus area, shown next to the tag.
 * @property {string} start    "YYYY-MM".
 * @property {string} [end]    "YYYY-MM". Omit for a single-month role.
 * @property {string} logo     Square logo tile (PNG/JPG), or a single-colour SVG mark.
 * @property {Cameo} [cameo]   3D model parked beside the road at this stop. Stops
 *   without one get a small basecamp flying the company logo.
 *
 * @typedef {Object} Cameo
 * @property {string} model    .glb path (compress with gltf-transform; see README).
 * @property {number} [length] Real length in metres, for vehicles.
 * @property {number} [height] Real height in metres, for upright things (instead of length).
 * @property {number} [scale]  Extra size factor on top of the car's scale.
 */

/** @type {Job[]} */
export const jobs = [
  {
    id: "tesla-software-product",
    company: "Tesla",
    title: "Software Product Engineer",
    tag: "Intern",
    team: "High Voltage Systems + Thermal Systems",
    start: "2026-09",
    end: "2027-04",
    logo: "assets/logos/tesla.png",
    cameo: { model: "assets/models/props/tesla-semi.glb", length: 6.8 },
  },
  {
    id: "rocket-lab",
    company: "Rocket Lab",
    title: "Spacecraft Components Engineer",
    tag: "Intern",
    start: "2026-05",
    end: "2026-08",
    logo: "assets/logos/rocket-lab.png",
    // Drawn at about half the car's exaggerated scale, so the car still reads beside it.
    cameo: { model: "assets/models/props/electron.glb", height: 18, scale: 0.55 },
  },
  {
    id: "kardium",
    company: "Kardium",
    title: "Mechanical Process Quality Engineer",
    tag: "Intern",
    start: "2025-09",
    end: "2025-12",
    logo: "assets/logos/kardium.png",
  },
  {
    id: "toyota",
    company: "Toyota",
    title: "Engineering Analyst",
    tag: "Intern",
    start: "2025-01",
    end: "2025-04",
    logo: "assets/logos/toyota.png",
    cameo: { model: "assets/models/props/lexus-lfa.glb", length: 4.5 },
  },
  {
    id: "battery-workforce-challenge",
    company: "Battery Workforce Challenge",
    title: "Electromechanical Lead",
    tag: "Student Design Team",
    start: "2024-09",
    end: "2025-08",
    logo: "assets/logos/bwc.png",
    cameo: { model: "assets/models/props/cargo-van.glb", length: 6 },
  },
  {
    id: "flatiron",
    company: "Flatiron Construction",
    title: "Project / Field Engineer",
    tag: "Intern",
    start: "2023-09",
    end: "2023-12",
    logo: "assets/logos/flatiron.png",
    // Length includes the boom; drawn a little smaller so it doesn't dwarf the car.
    cameo: { model: "assets/models/props/excavator.glb", length: 9.5, scale: 0.75 },
  },
  {
    id: "tesla-project-management",
    company: "Tesla",
    title: "Project Management Engineer",
    tag: "Intern",
    start: "2023-01",
    end: "2023-04",
    logo: "assets/logos/tesla.png",
    cameo: { model: "assets/models/props/tesla-model-3.glb", length: 4.7 },
  },
  {
    id: "elections-canada",
    company: "Elections Canada",
    title: "Deputy Returning Officer",
    start: "2021-09",
    logo: "assets/logos/elections-canada.png",
  },
  {
    id: "pne",
    company: "Pacific National Exhibition",
    title: "Concession Attendant",
    start: "2021-08",
    logo: "assets/logos/pne.png",
    cameo: { model: "assets/models/props/food-truck.glb", length: 6.5 },
  },
];
