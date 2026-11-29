import { renderExperience } from "./experience.js";
import { renderProjects } from "./projects.js";
import { initThemeToggle } from "./theme.js";

initThemeToggle(document.querySelector("[data-theme-toggle]"));

const current = renderExperience(document.getElementById("experience"));
const currently = document.querySelector("[data-currently]");
if (current && currently) {
  currently.querySelector("[data-currently-text]").textContent = `${current.title} ${current.tag ? `${current.tag.toLowerCase()} ` : ""}at ${current.company}`;
  currently.hidden = false;
}

renderProjects(document.getElementById("projects"));

// Highlight the mountain (and nav link) for the section in view.
const peaks = document.querySelectorAll("[data-peak]");
const navLinks = document.querySelectorAll(".site-nav a");
const observer = new IntersectionObserver(
  (entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      const id = entry.target.id;
      peaks.forEach((peak) => peak.setAttribute("aria-current", String(peak.getAttribute("href") === `#${id}`)));
      navLinks.forEach((link) => link.classList.toggle("is-current", link.getAttribute("href") === `#${id}`));
    }
  },
  { rootMargin: "-45% 0px -45% 0px" },
);
for (const id of ["experience", "projects", "contact"]) {
  const section = document.getElementById(id);
  if (section) observer.observe(section);
}

document.querySelector("[data-year]").textContent = String(new Date().getFullYear());
