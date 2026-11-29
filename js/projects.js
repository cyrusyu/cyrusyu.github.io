import { projects } from "../data/projects.js";

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function paragraphs(text) {
  return text
    .split(/\n\s*\n/)
    .map((chunk) => chunk.trim())
    .filter(Boolean)
    .map((chunk) => element("p", "", chunk));
}

/** Full-screen photo viewer shared by every project gallery. */
function createLightbox(dialog) {
  const image = dialog.querySelector("[data-lightbox-image]");
  const caption = dialog.querySelector("[data-lightbox-caption]");
  const counter = dialog.querySelector("[data-lightbox-counter]");
  let images = [];
  let index = 0;

  function show(next) {
    index = (next + images.length) % images.length;
    const current = images[index];
    image.src = current.src;
    image.alt = current.alt ?? "";
    caption.textContent = current.caption ?? "";
    counter.textContent = `${index + 1} / ${images.length}`;
    dialog.classList.toggle("has-many", images.length > 1);
  }

  dialog.querySelector("[data-lightbox-prev]").addEventListener("click", () => show(index - 1));
  dialog.querySelector("[data-lightbox-next]").addEventListener("click", () => show(index + 1));
  dialog.querySelector("[data-lightbox-close]").addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) dialog.close();
  });
  dialog.addEventListener("keydown", (event) => {
    if (images.length < 2) return;
    if (event.key === "ArrowLeft") show(index - 1);
    if (event.key === "ArrowRight") show(index + 1);
  });

  return {
    open(list, start) {
      images = list;
      show(start);
      dialog.showModal();
    },
  };
}

function gallery(project, lightbox) {
  const grid = element("ul", "gallery");
  project.images.forEach((photo, i) => {
    const item = element("li", "gallery__item");
    const button = element("button", "gallery__button");
    button.type = "button";
    button.setAttribute("aria-label", `View photo ${i + 1} of ${project.images.length}: ${photo.alt}`);
    const img = element("img");
    img.src = photo.src;
    img.alt = "";
    img.loading = "lazy";
    img.decoding = "async";
    button.append(img);
    button.addEventListener("click", () => lightbox.open(project.images, i));
    item.append(button);
    if (photo.caption) item.append(element("p", "gallery__caption", photo.caption));
    grid.append(item);
  });
  return grid;
}

function projectCard(project, lightbox) {
  const details = element("details", "project");
  details.id = `project-${project.id}`;

  const summary = element("summary", "project__summary");
  const cover = project.images?.[0];
  if (cover) {
    const thumb = element("img", "project__thumb");
    thumb.src = cover.src;
    thumb.alt = "";
    thumb.loading = "lazy";
    summary.append(thumb);
  }
  const heading = element("div", "project__heading");
  heading.append(element("h3", "project__title", project.title));
  if (project.summary) heading.append(element("p", "project__tagline", project.summary));
  summary.append(heading);
  if (project.date) summary.append(element("span", "project__date", project.date));
  summary.append(element("span", "project__chevron"));

  const body = element("div", "project__body");
  if (project.tags?.length) {
    const tags = element("ul", "project__tags");
    for (const tag of project.tags) tags.append(element("li", "", tag));
    body.append(tags);
  }
  if (project.description) body.append(...paragraphs(project.description));
  if (project.images?.length) body.append(gallery(project, lightbox));
  if (project.links?.length) {
    const links = element("p", "project__links");
    for (const link of project.links) {
      const anchor = element("a", "", link.label);
      anchor.href = link.href;
      anchor.target = "_blank";
      anchor.rel = "noopener";
      links.append(anchor);
    }
    body.append(links);
  }

  details.append(summary, body);
  return details;
}

function openFromHash() {
  const target = document.getElementById(decodeURIComponent(location.hash.slice(1)));
  if (target?.matches("details.project")) {
    target.open = true;
    target.scrollIntoView({ block: "start" });
  }
}

export function renderProjects(section) {
  const list = section.querySelector("[data-project-list]");
  const empty = section.querySelector("[data-project-empty]");
  const count = document.querySelector("[data-project-count]");

  if (projects.length === 0) {
    empty.hidden = false;
    list.hidden = true;
    if (count) count.textContent = "Coming soon";
    return;
  }

  const lightbox = createLightbox(document.querySelector("[data-lightbox]"));
  list.replaceChildren(...projects.map((project) => projectCard(project, lightbox)));
  empty.hidden = true;
  list.hidden = false;
  if (count) count.textContent = `${projects.length} ${projects.length === 1 ? "project" : "projects"}`;

  window.addEventListener("hashchange", openFromHash);
  openFromHash();
}
