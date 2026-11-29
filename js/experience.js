import { jobs } from "../data/jobs.js";
import { formatMonth, formatSpan, isCurrent, monthIndex } from "./dates.js";
import { mountTrail } from "./trail.js";

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function dateRange(job) {
  const wrap = element("p", "stop__dates");
  const start = element("time", "", formatMonth(job.start));
  start.dateTime = job.start;
  wrap.append(start);
  if (job.end && job.end !== job.start) {
    const end = element("time", "", formatMonth(job.end));
    end.dateTime = job.end;
    wrap.append(" – ", end);
  }
  return wrap;
}

function card(job, index) {
  const item = element("li", "stop");
  item.id = `job-${job.id}`;
  item.dataset.index = String(index);

  const logo = element("span", "stop__logo");
  logo.setAttribute("role", "img");
  logo.setAttribute("aria-label", `${job.company} logo`);
  // Absolute URL: a relative url() inside a custom property resolves against the stylesheet.
  logo.style.setProperty("--logo", `url("${new URL(job.logo, document.baseURI).href}")`);

  const body = element("div", "stop__body");
  body.append(dateRange(job));
  body.append(element("h3", "stop__company", job.company));
  body.append(element("p", "stop__title", job.title));
  const meta = [job.tag, job.team].filter(Boolean).join(" · ");
  if (meta) body.append(element("p", "stop__meta", meta));

  const number = element("span", "stop__number", String(index + 1).padStart(2, "0"));
  number.setAttribute("aria-hidden", "true");

  item.append(number, logo, body);
  if (isCurrent(job)) item.append(element("span", "stop__badge", "Now"));
  return item;
}

export function renderExperience(section) {
  const climb = [...jobs].sort((a, b) => monthIndex(a.start) - monthIndex(b.start));
  const list = section.querySelector("[data-trail-stops]");
  const cards = climb.map(card);
  list.replaceChildren(...cards);

  const firstMonth = monthIndex(climb[0].start);
  const hud = {
    elevation: section.querySelector("[data-hud-elevation]"),
    time: section.querySelector("[data-hud-time]"),
    stops: section.querySelector("[data-hud-stops]"),
  };
  section.querySelector("[data-hud-total]").textContent = String(climb.length);

  mountTrail({
    scene: section.querySelector("[data-trail-scene]"),
    profile: section.querySelector("[data-trail-profile]"),
    stops: climb.map((job) => ({ label: job.company })),
    cards,
    onChange({ active, elevation }) {
      hud.elevation.textContent = Math.round(elevation).toLocaleString();
      hud.stops.textContent = String(active + 1);
      const job = climb[active];
      hud.time.textContent = job ? formatSpan(monthIndex(job.end ?? job.start) - firstMonth + 1) : "0m";
    },
  });

  const current = climb.filter((job) => isCurrent(job)).at(-1);
  return current;
}
