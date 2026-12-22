/**
 * Light for each resting point: sun height and bearing (degrees), haze, light shafts, exposure, summit plume.
 * The sun drifts a little along the climb so that every stop is lit (tools/film/suns.mjs lists what reaches where).
 */
const look = (elevation, azimuth, haze = 0.5, exposure = 0.62, plume = 1) => ({ elevation, azimuth, haze, rays: 1, exposure, plume, warmth: exposure > 1 ? 1 : 0.85 });
const LANDING = look(11, 277, 0.75, 1.2);
export const LOOKS = [
  LANDING,
  look(21, 277), look(14, 280), look(26, 305, 0.5, 0.42), look(15, 280, 0.5, 0.5), look(14, 277), look(15, 277), look(18, 285), look(17, 332, 0.4, 0.72, 0), // road stops
  look(26, 305, 0.5, 0.62, 0), LANDING, LANDING, LANDING, // back down, roles, projects, contact
];
/** The light at a point between resting points a and b. */
export function lookAt(t) {
  const a = Math.min(LOOKS.length - 1, Math.floor(t)), b = Math.min(LOOKS.length - 1, a + 1), x = t - Math.floor(t), f = x * x * (3 - 2 * x), out = {};
  for (const k of Object.keys(LOOKS[a])) out[k] = LOOKS[a][k] + (LOOKS[b][k] - LOOKS[a][k]) * f;
  return out;
}
