/**
 * Visit counts with GoatCounter (free, open source, no cookies, so no consent banner).
 *
 * Off until GOATCOUNTER is set: create a site at https://www.goatcounter.com and put its
 * code here (for https://cyrusyu.goatcounter.com, the code is "cyrusyu").
 *
 * Besides page views it reports:
 *  - copies: a page served from any host other than the real site counts under
 *    "copy:<host>/<path>", so a cloned site that kept this script names itself;
 *  - the honeypot: /backup/ is linked invisibly and disallowed in robots.txt, so any visit
 *    there is a crawler ignoring the rules;
 *  - events such as the email being copied.
 */
export const GOATCOUNTER = "";
const SITE = "cyrusyu.github.io";
const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\]|.*\.localhost)$/;

export function startAnalytics() {
  const host = location.hostname;
  if (!GOATCOUNTER || LOCAL.test(host)) return;
  if (host !== SITE) window.goatcounter = { path: (path) => `copy:${host}${path}` };
  const script = document.createElement("script");
  script.async = true;
  script.src = "https://gc.zgo.at/count.js";
  script.dataset.goatcounter = `https://${GOATCOUNTER}.goatcounter.com/count`;
  document.head.append(script);
}

/** Counts a named event (no-op until analytics is on and loaded). */
export function countEvent(name) {
  window.goatcounter?.count?.({ path: name, title: name, event: true });
}
