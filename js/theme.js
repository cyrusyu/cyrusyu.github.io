// The initial theme is set by a small inline script in <head> to avoid a flash.
const STORAGE_KEY = "theme";

export function initThemeToggle(button) {
  const root = document.documentElement;

  function sync() {
    const dark = root.dataset.theme === "dark";
    button.setAttribute("aria-pressed", String(dark));
    button.setAttribute("aria-label", dark ? "Switch to light theme" : "Switch to dark theme");
  }

  button.addEventListener("click", () => {
    root.dataset.theme = root.dataset.theme === "dark" ? "light" : "dark";
    try {
      localStorage.setItem(STORAGE_KEY, root.dataset.theme);
    } catch {
      // Storage can be unavailable (private mode); the toggle still works for this visit.
    }
    sync();
  });

  sync();
}
