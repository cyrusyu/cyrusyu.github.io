/**
 * Summit Run leaderboard: the 5 fastest runs ever, shared by every visitor through Supabase
 * (see supabase/leaderboard.sql). Until SUPABASE is filled in below, it runs in this browser
 * only, starting from the same three entries, so the feature can be tried locally.
 */

// Public by design: the anon key can only read the top 5 and call submit_score(), whose
// checks live in the database (supabase/leaderboard.sql). Never put the service_role key here.
const SUPABASE = {
  url: "https://xuawlzrovnrermvbkuih.supabase.co",
  anonKey: "sb_publishable__MOLNd1B6Kjb15JOLnJ8WQ_kbBmZ6fp", // publishable key: safe in the page
};

export const LIMIT = 5;
const SEED = [
  { name: "Nina", time_ms: 88230 },
  { name: "Kkings", time_ms: 92060 },
  { name: "Julia", time_ms: 123520 },
];
const LOCAL_KEY = "summit-run:leaderboard";
const online = Boolean(SUPABASE.url && SUPABASE.anonKey);
// Publishable keys go in apikey only (they are not JWTs, so no Authorization header).
const headers = () => ({ apikey: SUPABASE.anonKey, "Content-Type": "application/json" });
const ranked = (list) => [...list].sort((a, b) => a.time_ms - b.time_ms).slice(0, LIMIT);

function readLocal() {
  try {
    const saved = JSON.parse(localStorage.getItem(LOCAL_KEY));
    return Array.isArray(saved) ? saved : SEED;
  } catch {
    return SEED;
  }
}

/** The top 5, fastest first: [{ name, time_ms }]. */
export async function fetchTop() {
  if (!online) return ranked(readLocal());
  const response = await fetch(`${SUPABASE.url}/rest/v1/leaderboard_top?select=name,time_ms`, { headers: headers() });
  if (!response.ok) throw new Error(`Leaderboard unavailable (${response.status})`);
  return ranked(await response.json());
}

/** Saves a run; resolves to the new top 5. */
export async function submitScore(name, timeMs) {
  if (!online) {
    const top = ranked([...readLocal(), { name, time_ms: timeMs }]);
    try {
      localStorage.setItem(LOCAL_KEY, JSON.stringify(top));
    } catch {
      /* private mode */
    }
    return top;
  }
  const response = await fetch(`${SUPABASE.url}/rest/v1/rpc/submit_score`, {
    method: "POST",
    headers: headers(),
    body: JSON.stringify({ p_name: name, p_time_ms: timeMs }),
  });
  if (!response.ok) {
    const detail = await response.json().catch(() => ({}));
    throw new Error(detail.message === "slow down" ? "Too many entries at once. Try again in a few seconds." : "Couldn't save that name.");
  }
  return fetchTop();
}

/** True if this time would make the board. */
export const qualifies = (top, timeMs) => top.length < LIMIT || timeMs < top[top.length - 1].time_ms;

// ---------- Names ----------

let matcher = null;
/** Loads the profanity filter (the open "obscenity" English list, which also catches l33t and spacing tricks). */
function loadFilter() {
  return (matcher ??= import("https://cdn.jsdelivr.net/npm/obscenity@0.4.6/+esm").then((o) =>
    new o.RegExpMatcher({ ...o.englishDataset.build(), ...o.englishRecommendedTransformers })));
}
export const preloadFilter = () => loadFilter().catch(() => {});

// The same strict list the database checks (supabase/leaderboard.sql, name_is_clean), matched
// anywhere in the name once look-alike digits are undone and everything but letters dropped.
const NEVER = ["nigger", "nigga", "faggot", "fagot", "retard", "chink", "kike", "tranny", "wetback", "beaner",
  "raghead", "towelhead", "fuck", "fuk", "shit", "cunt", "bitch", "whore", "slut", "penis", "vagina",
  "pussy", "porn", "nazi", "hitler", "kkk", "jizz", "wank", "twat", "molest", "incest"];
const LOOKALIKE = { 0: "o", 1: "i", 3: "e", 4: "a", 5: "s", 7: "t", 8: "b" };
const squash = (name) => name.toLowerCase().replace(/[0-9]/g, (d) => LOOKALIKE[d] ?? d).replace(/[^a-z]/g, "");

/** Returns an error message, or null when the name is fine. */
export async function checkName(raw) {
  const name = raw.trim().replace(/\s+/g, " ");
  if (name.length < 2 || name.length > 16) return "Use 2 to 16 characters.";
  if (!/^[A-Za-z0-9 _.-]+$/.test(name)) return "Letters, numbers, spaces, - _ and . only.";
  if (NEVER.some((word) => squash(name).includes(word))) return "Pick a different name.";
  try {
    if ((await loadFilter()).hasMatch(name)) return "Pick a different name.";
  } catch {
    // Filter didn't load: the database's own check still applies when online.
    if (!online) return "Couldn't check that name. Try again.";
  }
  return null;
}
