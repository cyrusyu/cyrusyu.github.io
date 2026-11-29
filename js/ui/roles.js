/**
 * Renders the "all roles" compact table into a panel.
 * @param {HTMLElement} panel
 * @param {Array<{ company: string, title: string, tag?: string, team?: string, start: string, end?: string }>} jobs  Most recent first.
 * @param {{ setLogo: (el: HTMLElement, job) => void, dateText: (job) => string, isCurrent: (job) => boolean }} helpers
 */
export function renderRoles(panel, jobs, helpers) {
  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  };

  const table = el("table", "roles__table");

  const caption = el("caption", "roles__caption", "All roles, most recent first");
  table.appendChild(caption);

  const thead = el("thead");
  const headRow = el("tr");
  ["Company", "Role", "Dates"].forEach((label, i) => {
    const th = el("th", "roles__th" + (i === 2 ? " roles__th--dates" : ""), label);
    th.scope = "col";
    headRow.appendChild(th);
  });
  thead.appendChild(headRow);
  table.appendChild(thead);

  const tbody = el("tbody");
  for (const job of jobs || []) {
    const tr = el("tr", "roles__row");

    // Company
    const tdCompany = el("td", "roles__cell roles__company");
    const logo = el("span", "roles__logo");
    helpers.setLogo(logo, job);
    const name = el("span", "roles__name", job.company);
    tdCompany.append(logo, name);

    // Role
    const tdRole = el("td", "roles__cell roles__role");
    const title = el("span", "roles__title", job.title);
    tdRole.appendChild(title);
    const sub = [job.tag, job.team].filter(Boolean).join(" · ");
    if (sub) tdRole.appendChild(el("span", "roles__sub", sub));

    // Dates
    const tdDates = el("td", "roles__cell roles__dates");
    tdDates.appendChild(el("span", "roles__date", helpers.dateText(job)));
    if (helpers.isCurrent(job)) tdDates.appendChild(el("span", "roles__now", "Now"));

    tr.append(tdCompany, tdRole, tdDates);
    tbody.appendChild(tr);
  }
  table.appendChild(tbody);

  panel.replaceChildren(table);
}
