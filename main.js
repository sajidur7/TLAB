(() => {
  const body = document.body;
  const logo = document.querySelector(".logo");
  const stage = document.querySelector(".stage");
  const stack = document.querySelector(".stack");
  const list = document.querySelector(".list");
  const toggle = document.querySelector(".toggle");
  const countEl = document.querySelector(".filter .count");
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;

  // ---------- Products (edit this list to add more) ----------
  const products = [
    { name: "Stashbar", status: "Live", color: "#E4F222", ink: "#170400", logo: "stashbar.svg" },
    { name: "Next drop", status: "Coming soon", color: "#170400", ink: "#FAFAFA" },
    { name: "Experiment 02", status: "In the lab", color: "#F84620", ink: "#FAFAFA" },
    { name: "Experiment 03", status: "In the lab", color: "#FAFAFA", ink: "#170400" },
  ];
  countEl.textContent = `(${products.length})`;

  // ---------- Stack geometry ----------
  // Card is 559 × 258 (from Figma). Depth keyframes follow the reference:
  // each step back is 10% smaller and sits higher, with the gaps shrinking.
  const CARD_W = 559;
  const CARD_H = 258;
  const K = CARD_H / 300; // reference card is 300 tall
  const FRAMES = [
    // depth, top offset (px), scale, opacity
    [-1, 950 * K, 1.5, 0],
    [-0.6, 750 * K, 1.3, 1],
    [0, 450 * K, 1, 1],
    [1, 300 * K, 0.9, 1],
    [2, 180 * K, 0.8, 1],
    [3, 90 * K, 0.7, 1],
    [4, 30 * K, 0.6, 1],
    [5, 0, 0.5, 1],
    [6, 180 * K, 0.425, 0],
  ];
  const STACK_H = 450 * K + CARD_H; // logical height of the resting stack

  function frameAt(k) {
    if (k <= -1) return FRAMES[0];
    if (k >= 6) return FRAMES[FRAMES.length - 1];
    let i = 0;
    while (FRAMES[i + 1][0] <= k) i++;
    const a = FRAMES[i];
    const b = FRAMES[i + 1];
    const t = (k - a[0]) / (b[0] - a[0]);
    return [k, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, a[3] + (b[3] - a[3]) * t];
  }

  // Repeat the products so the loop always has enough cards (at least 9).
  const copies = Math.max(1, Math.ceil(9 / products.length));
  const M = products.length * copies;

  const cards = [];
  for (let j = 0; j < M; j++) {
    const p = products[j % products.length];
    const el = document.createElement("div");
    el.className = "card";
    el.style.background = p.color;
    el.style.color = p.ink;
    el.setAttribute("role", "group");
    el.setAttribute("aria-label", `${p.name}, ${p.status}`);
    if (j >= products.length) el.setAttribute("aria-hidden", "true");
    el.innerHTML = p.logo
      ? `<span class="tag">${p.status}</span><div class="content"><img class="logo-img" src="${p.logo}" alt="${p.name}" draggable="false"></div>`
      : `<div class="content soon"><b>${p.name}</b><span>${p.status}</span></div>`;
    el.addEventListener("click", () => goTo(j));
    stack.appendChild(el);
    cards.push(el);
  }

  list.innerHTML = products
    .map((p) => `<a href="#"><span class="sw" style="background:${p.color}"></span>${p.name}<span class="st">${p.status}</span></a>`)
    .join("");

  // ---------- Motion: one position value, eased every frame ----------
  let pos = 0;     // where the stack is drawn (in cards)
  let target = 0;  // where it is heading
  let running = false;
  let last = 0;
  let tween = null; // used only by the intro

  const wrap = (k) => ((((k + 1) % M) + M) % M) - 1; // → [-1, M-1)

  function render() {
    for (let j = 0; j < M; j++) {
      const k = wrap(j - pos);
      const el = cards[j];
      if (k >= 6 || k < -1) {
        if (el.style.visibility !== "hidden") el.style.visibility = "hidden";
        continue;
      }
      const [, y, s, o] = frameAt(k);
      el.style.visibility = "";
      el.style.opacity = o.toFixed(3);
      el.style.transform = `translate3d(-50%, ${y.toFixed(2)}px, 0) scale(${s.toFixed(4)})`;
      el.style.zIndex = String(100 - Math.round(k * 10));
      el.classList.toggle("is-front", Math.abs(k) < 0.5);
    }
  }

  function loop(now) {
    const dt = Math.min(0.05, (now - last) / 1000 || 0.016);
    last = now;
    if (tween) {
      const t = Math.min(1, (now - tween.start) / tween.dur);
      const e = 1 - Math.pow(1 - t, 3);
      pos = tween.from + (tween.to - tween.from) * e;
      if (t >= 1) { pos = target = tween.to; tween = null; }
    } else {
      const f = reduced ? 1 : 1 - Math.exp(-dt * 8.5);
      pos += (target - pos) * f;
      if (Math.abs(target - pos) < 0.0005) pos = target;
    }
    render();
    if (pos !== target || tween) requestAnimationFrame(loop);
    else running = false;
  }
  function kick() {
    if (running) return;
    running = true;
    last = performance.now();
    requestAnimationFrame(loop);
  }

  function goTo(j) {
    // bring card j to the front along the shortest way round
    let d = wrap(j - Math.round(target));
    if (d > M / 2) d -= M;
    target = Math.round(target) + d;
    kick();
  }

  // ---------- Input ----------
  // Wheel / trackpad: follow the gesture, then settle on the nearest card.
  let snapTimer = null;
  const snap = () => { target = Math.round(target); kick(); };
  addEventListener("wheel", (e) => {
    if (toggle.dataset.view !== "grid" || !body.classList.contains("ready")) return;
    e.preventDefault();
    const px = e.deltaMode === 1 ? e.deltaY * 40 : e.deltaMode === 2 ? e.deltaY * 800 : e.deltaY;
    const step = Math.max(-0.6, Math.min(0.6, px / 250));
    target -= step;
    // never run more than one card ahead of the settled position
    const base = Math.round(pos);
    target = Math.max(base - 1.45, Math.min(base + 1.45, target));
    kick();
    clearTimeout(snapTimer);
    snapTimer = setTimeout(snap, 140);
  }, { passive: false });

  // Touch: drag the stack, release to settle.
  let touch = null;
  stage.addEventListener("touchstart", (e) => {
    if (toggle.dataset.view !== "grid") return;
    touch = { y: e.touches[0].clientY, t: target };
  }, { passive: true });
  stage.addEventListener("touchmove", (e) => {
    if (!touch) return;
    e.preventDefault();
    const dy = touch.y - e.touches[0].clientY; // swipe up = positive
    target = touch.t - dy / 180;
    kick();
  }, { passive: false });
  stage.addEventListener("touchend", () => { if (touch) { touch = null; snap(); } });

  // Keyboard
  addEventListener("keydown", (e) => {
    if (toggle.dataset.view !== "grid" || !body.classList.contains("ready")) return;
    if (["ArrowDown", "PageDown", "ArrowRight"].includes(e.key)) { e.preventDefault(); target = Math.round(target) - 1; kick(); }
    if (["ArrowUp", "PageUp", "ArrowLeft"].includes(e.key)) { e.preventDefault(); target = Math.round(target) + 1; kick(); }
  });

  // ---------- Fit the stack between header and filter ----------
  function fit() {
    const top = innerWidth < 760 ? 150 : 96;
    const bottom = innerWidth < 760 ? 84 : 100;
    const avail = innerHeight - top - bottom;
    const u = Math.min(1, avail / STACK_H, (innerWidth - 32) / CARD_W);
    stack.style.transform = `translate(-50%, 0) scale(${u.toFixed(4)})`;
    stack.style.top = `${top + Math.max(0, (avail - STACK_H * u) / 2)}px`;
  }
  addEventListener("resize", fit);
  fit();
  render();

  // ---------- Grid / list toggle ----------
  toggle.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-view]");
    if (!btn) return;
    const view = btn.dataset.view;
    toggle.dataset.view = view;
    stage.dataset.view = view;
    toggle.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b === btn)));
  });

  // ---------- Intro: wordmark → TLAB → header, then the stack deals in ----------
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  function centerTransform() {
    const r = logo.getBoundingClientRect();
    const dy = innerHeight / 2 - (r.top + r.height / 2);
    const s = innerWidth < 760 ? 1.15 : 1.6;
    return `translateY(${dy}px) scale(${s})`;
  }

  function dealIn() {
    if (reduced) { pos = target = 0; render(); return; }
    // cards fall away one after another until the first product is in front
    tween = { from: -4, to: 0, start: performance.now(), dur: 1900 };
    pos = target = -4;
    render();
    kick();
  }

  let skipped = false;
  function finish() {
    skipped = true;
    body.classList.add("revealed", "collapsed", "ready");
    logo.style.transition = "transform 0.9s var(--ease-in-out)";
    logo.style.transform = "none";
    dealIn();
  }

  async function intro() {
    if (reduced) { logo.style.transform = "none"; finish(); return; }
    logo.style.transform = centerTransform();
    await wait(250);
    if (skipped) return;
    body.classList.add("revealed");          // letters rise in
    await wait(1100);
    if (skipped) return;
    body.classList.add("collapsed");         // ECHSFERA fold away, T + LAB join
    await wait(900);
    if (skipped) return;
    logo.style.transition = "transform 1s var(--ease-in-out)";
    logo.style.transform = "none";           // TLAB travels to the top
    await wait(450);
    if (skipped) return;
    skipped = true;
    body.classList.add("ready");             // UI comes in
    dealIn();                                // and the cards deal in
  }

  // click or key skips the intro
  const skip = () => { if (!skipped) finish(); };
  addEventListener("keydown", skip, { once: true });
  addEventListener("pointerdown", skip, { once: true });
  addEventListener("wheel", skip, { once: true });

  (document.fonts ? document.fonts.ready : Promise.resolve()).then(intro);
})();
