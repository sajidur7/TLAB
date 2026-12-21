(() => {
  const root = document.documentElement;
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
  const VEILS = ["transparent", "#c2c2c2", "#d0d0d0", "#d9d9d9", "#e4e4e4"];
  const VISIBLE = 4; // cards shown in the stack at once

  countEl.textContent = `(${products.length})`;

  const cards = products.map((p, i) => {
    const el = document.createElement("div");
    el.className = "card";
    el.style.background = p.color;
    el.style.color = p.ink;
    el.setAttribute("role", "group");
    el.setAttribute("aria-label", `${p.name}, ${p.status}`);
    el.innerHTML = p.logo
      ? `<div class="content"><img class="logo-img" src="${p.logo}" alt="${p.name}"></div>`
      : `<div class="content soon"><b>${p.name}</b><span>${p.status}</span></div>`;
    if (p.logo) el.insertAdjacentHTML("afterbegin", `<span class="tag content">${p.status}</span>`);
    el.insertAdjacentHTML("beforeend", `<span class="veil"></span>`);
    stack.appendChild(el);
    return { el, depth: i };
  });

  list.innerHTML = products
    .map((p) => `<a href="#"><span class="sw" style="background:${p.color}"></span>${p.name}<span class="st">${p.status}</span></a>`)
    .join("");

  // ---------- Stack layout ----------
  function place(card, depth, hidden = false) {
    const W = stage.clientWidth;
    const H = stack.clientHeight;
    const stepW = (W * 48) / 559;
    const stepY = (H * 100) / 258;
    const d = Math.min(depth, VISIBLE);
    card.el.dataset.depth = depth;
    card.el.style.width = `${W - d * stepW}px`;
    card.el.style.transform = `translateX(-50%) translateY(${-d * stepY}px)`;
    card.el.style.zIndex = 100 - depth;
    card.el.style.setProperty("--veil", VEILS[Math.min(depth, VEILS.length - 1)]);
    card.el.style.opacity = hidden || depth >= VISIBLE ? "0" : "";
  }
  const layout = () => cards.forEach((c) => place(c, c.depth));

  let busy = false;
  function next() {
    if (busy || cards.length < 2) return;
    busy = true;
    const front = cards.find((c) => c.depth === 0);
    // front card drops away
    front.el.classList.add("exit");
    front.el.style.transform = `translateX(-50%) translateY(${stack.clientHeight * 0.55}px) rotate(-3deg) scale(0.94)`;
    front.el.style.opacity = "0";
    // the rest move forward
    cards.forEach((c) => { if (c !== front) place(c, c.depth - 1); c.depth = c === front ? c.depth : c.depth - 1; });
    setTimeout(() => {
      // re-enter at the back
      front.depth = cards.length - 1;
      front.el.classList.remove("exit");
      front.el.classList.add("no-anim");
      place(front, front.depth + 1, true);
      void front.el.offsetWidth;
      front.el.classList.remove("no-anim");
      place(front, front.depth);
      busy = false;
    }, 650);
  }

  // auto-cycle, paused on hover / focus / hidden tab / list view
  let timer = null;
  let paused = false;
  const start = () => { if (reduced) return; stop(); timer = setInterval(() => { if (!paused && !document.hidden && toggle.dataset.view === "grid") next(); }, 3200); };
  const stop = () => clearInterval(timer);
  stack.addEventListener("mouseenter", () => (paused = true));
  stack.addEventListener("mouseleave", () => (paused = false));
  stack.addEventListener("click", () => { next(); start(); });
  stack.addEventListener("keydown", (e) => {
    if (e.key === "ArrowRight" || e.key === "ArrowDown" || e.key === " " || e.key === "Enter") { e.preventDefault(); next(); start(); }
  });

  // ---------- Grid / list toggle ----------
  toggle.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-view]");
    if (!btn) return;
    const view = btn.dataset.view;
    toggle.dataset.view = view;
    stage.dataset.view = view;
    toggle.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b === btn)));
  });

  addEventListener("resize", () => { cards.forEach((c) => c.el.classList.add("no-anim")); layout(); requestAnimationFrame(() => cards.forEach((c) => c.el.classList.remove("no-anim"))); });

  // ---------- Intro: wordmark → TLAB → header ----------
  cards.forEach((c) => c.el.classList.add("no-anim"));
  layout();
  requestAnimationFrame(() => cards.forEach((c) => c.el.classList.remove("no-anim")));

  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  function centerTransform() {
    const r = logo.getBoundingClientRect();
    const dy = innerHeight / 2 - (r.top + r.height / 2);
    const s = innerWidth < 760 ? 1.15 : 1.6;
    return `translateY(${dy}px) scale(${s})`;
  }

  let skipped = false;
  function finish() {
    skipped = true;
    body.classList.add("revealed", "collapsed", "ready");
    logo.style.transition = "transform 0.9s var(--ease-in-out)";
    logo.style.transform = "none";
    start();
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
    await wait(550);
    if (skipped) return;
    body.classList.add("ready");             // UI + cards come in
    await wait(1800);
    if (!skipped) { skipped = true; start(); }
  }

  // click or key skips the intro
  const skip = () => { if (!skipped) finish(); };
  addEventListener("keydown", skip, { once: true });
  addEventListener("pointerdown", skip, { once: true });

  (document.fonts ? document.fonts.ready : Promise.resolve()).then(intro);
})();
