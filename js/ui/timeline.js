/**
 * Job timeline: a horizontal line with one clickable circle per job.
 * Pair with css/timeline.css. Plain ES module, no dependencies.
 *
 * @param {HTMLElement} host  Empty element to render into (it already has class "glass").
 * @param {{ label: string, sub: string, year: string, logo?: string }[]} items  Earliest first.
 * @param {{ onSelect: (index: number) => void }} options
 * @returns {{ update(progress: number, active: number): void, destroy(): void }}
 */
export function createTimeline(host, items, { onSelect } = {}) {
  const count = items.length;
  const max = Math.max(1, count - 1);
  const EDGE = 0.18;

  host.classList.add('timeline');

  const track = document.createElement('ol');
  track.className = 'timeline__track';

  const stops = [];
  items.forEach((item, i) => {
    const frac = count > 1 ? i / (count - 1) : 0;

    const li = document.createElement('li');
    li.className = 'timeline__item';
    if (frac <= EDGE) li.classList.add('is-start');
    else if (frac >= 1 - EDGE) li.classList.add('is-end');
    li.style.left = frac * 100 + '%';

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'timeline__stop';
    btn.dataset.index = String(i);
    btn.setAttribute('aria-label', `${item.label}, ${item.sub}`);
    btn.title = item.label;

    const dot = document.createElement('span');
    dot.className = 'timeline__dot';

    const year = document.createElement('span');
    year.className = 'timeline__year';
    year.textContent = item.year;

    const tag = document.createElement('span');
    tag.className = 'timeline__tag';
    tag.setAttribute('aria-hidden', 'true');
    const tl = document.createElement('span');
    tl.className = 'timeline__tag-label';
    tl.textContent = item.label;
    const ts = document.createElement('span');
    ts.className = 'timeline__tag-sub';
    ts.textContent = item.sub;
    tag.append(tl, ts);

    btn.append(dot, year, tag);
    li.appendChild(btn);
    track.appendChild(li);
    stops.push(li);
  });

  const fill = document.createElement('li');
  fill.className = 'timeline__fill';
  fill.setAttribute('role', 'presentation');
  fill.setAttribute('aria-hidden', 'true');
  track.append(fill);
  host.replaceChildren(track);

  const onClick = (e) => {
    const btn = e.target.closest && e.target.closest('.timeline__stop');
    if (!btn || !track.contains(btn)) return;
    if (typeof onSelect === 'function') onSelect(Number(btn.dataset.index));
  };
  track.addEventListener('click', onClick);

  let lastP = NaN;
  let lastActive = null;
  let lastPassed = 0; // number of stops currently marked passed (indices < lastPassed)

  function update(progress, active) {
    const raw = Number.isFinite(progress) ? progress : 0;
    const p = Math.min(max, Math.max(0, Math.round(raw * 1000) / 1000));

    if (p !== lastP) {
      lastP = p;
      fill.style.transform = `scaleX(${(p / max).toFixed(4)})`; // an element of its own: a CSS variable on the track would restyle every stop

      const passed = Math.min(count, Math.floor(p + 1e-6) + 1);
      if (passed !== lastPassed) {
        if (passed > lastPassed) {
          for (let i = lastPassed; i < passed; i++) stops[i].classList.add('is-passed');
        } else {
          for (let i = passed; i < lastPassed; i++) stops[i].classList.remove('is-passed');
        }
        lastPassed = passed;
      }
    }

    const a = active >= 0 && active < count ? active : -1;
    if (a !== lastActive) {
      if (lastActive !== null && lastActive >= 0) stops[lastActive].classList.remove('is-active');
      if (a >= 0) stops[a].classList.add('is-active');
      lastActive = a;
    }
  }

  // Initial state: nothing passed except the first stop at progress 0.
  update(0, -1);

  function destroy() {
    track.removeEventListener('click', onClick);
    host.replaceChildren();
    host.classList.remove('timeline');
  }

  return { update, destroy };
}
