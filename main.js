(() => {
  const body = document.body;
  const logo = document.querySelector(".logo");
  const stage = document.querySelector(".stage");
  const stack = document.querySelector(".stack");
  const countEl = document.querySelector(".filter .count");
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const phone = matchMedia("(max-width: 760px), (max-height: 500px)"); // same query as in styles.css
  const touch = matchMedia("(hover: none)");

  // ---------- Products (edit this list to add more) ----------
  const products = [
    { name: "Stashbar", color: "#E4F222", logo: "stashbar.svg", logoSmall: "stashbar-small.svg" },
    { name: "Droplet", color: "#141414" },
    { name: "Unscroll", color: "#838383" },
    { name: "Swatchly", color: "#D9D9D9" },
  ];
  const listOrder = [1, 0, 2, 3]; // order of the names in the List view (Figma: Droplet, Stashbar, Unscroll, Swatchly)
  // The button starts with the count from Figma frame 15 (07); picking a menu row shows that row's count.

  // ---------- Helpers ----------
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const mod = (a, n) => ((a % n) + n) % n;
  const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  function bezier(x1, y1, x2, y2) {
    const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx;
    const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
    const X = (t) => ((ax * t + bx) * t + cx) * t;
    const Y = (t) => ((ay * t + by) * t + cy) * t;
    const dX = (t) => (3 * ax * t + 2 * bx) * t + cx;
    return (x) => {
      if (x <= 0) return 0;
      if (x >= 1) return 1;
      let t = x;
      for (let i = 0; i < 8; i++) {
        const e = X(t) - x, d = dX(t);
        if (Math.abs(e) < 1e-7 || Math.abs(d) < 1e-6) break;
        t -= e / d;
      }
      if (!(t >= 0 && t <= 1) || Math.abs(X(t) - x) > 1e-5) {
        let lo = 0, hi = 1; t = x;
        for (let i = 0; i < 40; i++) { X(t) < x ? (lo = t) : (hi = t); t = (lo + hi) / 2; }
      }
      return Y(t);
    };
  }

  // ---------- Motion constants (same as the reference) ----------
  const ease = bezier(0.3, 0, 0, 1);
  const GONE = 0.873; // a leaving card is off-screen at this progress
  const goneAt = (() => { let a = 0, b = 1; for (let i = 0; i < 40; i++) { const m = (a + b) / 2; ease(m) < GONE ? (a = m) : (b = m); } return a; })();
  const T = { stagger: 0.05, settle: 1.1, leaveT0: 0.25, leaveDur: 1, enterT0: 0.25, enterEnd: 1.26 };
  T.total = Math.max(T.leaveT0 + T.leaveDur, T.enterEnd, T.settle);
  void goneAt;

  // Card is 559 × 300 (Figma frames 9/10), the same height the reference offsets are built for.
  const CARD_H = 300;
  const KH = CARD_H / 300;
  // Slot tops: the reference spacing, compressed so the deepest card stays at y 142 (clear of the logo)
  // while the full-size front card sits where Figma puts it (512–812 on a 1024-tall screen).
  // On phones fit() spreads the slots further apart so the stack fills the tall screen, as on the reference.
  const SPREAD = [1, 300 / 450, 180 / 450, 90 / 450, 30 / 450, 0];
  const Q = SPREAD.map((v) => v * 370); // top of each slot
  const SC = [440, 396, 352, 308, 264, 220].map((v) => v / 440); // scale of each slot
  const SLOTS = Q.length; // 6 visible
  const LAST = SLOTS - 1;

  const slotPose = (e) => {
    if (e <= 0) return { y: Q[0], s: 1, o: 1 };
    const i = Math.min(Math.floor(e), SLOTS - 2), t = e - i;
    return { y: lerp(Q[i], Q[i + 1], t), s: lerp(SC[i], SC[i + 1], t), o: 1 };
  };
  const hiddenPose = (e) => ({ y: Q[Math.max(0, e - 3)], s: 0.85 * SC[e] });
  const enterPose = (e, t) => { const h = hiddenPose(e); return { y: lerp(h.y, Q[e], t), s: lerp(h.s, SC[e], t), o: 1 }; };

  // ---------- Build the deck (repeat products so the loop has > 6 cards) ----------
  const copies = Math.max(1, Math.ceil((SLOTS + 1) / products.length));
  const N = products.length * copies;
  const cards = [];
  for (let j = 0; j < N; j++) {
    const p = products[j % products.length];
    const el = document.createElement("div");
    el.className = "card";
    el.setAttribute("role", "group");
    el.setAttribute("aria-label", p.name);
    if (j >= products.length) el.setAttribute("aria-hidden", "true");
    el.innerHTML = `<div class="lift" style="background:${p.color}">${p.logo ? `<img class="logo-img" src="${p.logo}" alt="${p.name}" draggable="false">` : ""}</div>`;
    el.addEventListener("click", () => {
      if (!dealt || el._v == null || el._v < 0.5) return;
      userInput();
      want += Math.round(el._v);
    });
    stack.appendChild(el);
    cards.push(el);
  }

  // ---------- Step engine ----------
  let S = 0, want = 0, steps = [], rate = 1, leaveDy = 400;
  let auto = false, autoNext = 0, dealt = false;

  const step = (st, t0, t1) => ease(clamp((st.tau - t0) / (t1 - t0), 0, 1));
  const startedNet = () => S - steps.reduce((a, st) => a + (st.rewind ? st.dir : 0), 0);
  const pushStep = (dir) => { steps.push({ dir, tau: reduced ? T.total : 0 }); S += dir; };
  const queueStep = (dir) => { want += dir; };
  function userInput() { auto = false; }

  function stepTick(dt) {
    let n = want - startedNet();
    if (n && !steps.some((st) => st.rewind)) {
      const e = Math.sign(n), r = steps[steps.length - 1];
      if (r && r.dir === -e && r.tau < 0.6 * T.settle) r.rewind = true;
      else if (!r || r.tau >= 0.18 || r.dir !== e) pushStep(e);
    }
    n = want - startedNet();
    const goal = Math.min(4, 1 + 0.6 * Math.abs(n));
    rate += (goal - rate) * (1 - Math.exp(-dt * 8));
    for (const st of steps) st.tau += (st.rewind ? -1 : 1) * dt * rate;
    for (let i = steps.length - 1; i >= 0; i--) {
      if (steps[i].rewind && steps[i].tau <= 0) { S -= steps[i].dir; steps.splice(i, 1); }
    }
    while (steps.length && !steps[0].rewind && steps[0].tau >= T.total) steps.shift();
    while (steps.length > 6) { const e = steps.shift(); if (e.rewind) S -= e.dir; }
  }

  // Pose of card c given the active steps (port of the reference's layout).
  function poseOf(c, base) {
    let f = mod(c - base, N), p = f, m = null;
    for (let si = 0; si < steps.length; si++) {
      const st = steps[si];
      if (m && m.kind === "leave") m.later = m.later || f <= LAST + 1;
      if (st.dir > 0) {
        if (f === 0) {
          m = { kind: "leave", si, res: Math.max(0, p), g: step(st, T.leaveT0, T.leaveT0 + T.leaveDur), later: false };
          f = N - 1; p = f;
          continue;
        }
        if (f <= LAST) p -= step(st, (LAST - f) * T.stagger, T.settle);
        else if (f === LAST + 1) p -= step(st, T.enterT0, T.enterEnd);
        else p -= step(st, 0, T.settle);
        f--;
      } else {
        if (f === N - 1) {
          m = { kind: "return", si, g: 1 - step(st, 0, T.settle) };
          f = 0; p = 0;
          continue;
        }
        p += f < LAST ? step(st, (f + 1) * T.stagger, T.settle) : step(st, (LAST + 1) * T.stagger, T.settle);
        f++;
      }
    }
    const at = (e) =>
      e <= LAST ? { pose: slotPose(e), z: 30 - Math.round(Math.max(0, e) * 4), v: e }
      : e < LAST + 1 ? { pose: enterPose(LAST, LAST + 1 - e), z: 30 - Math.round(e * 4), v: e }
      : { pose: { ...hiddenPose(LAST), o: 0 }, z: 0, v: e };
    const zOf = () => (m.kind === "return" ? Math.min(58, 41 + m.si) : Math.max(31, 40 - m.si));
    const fly = (r, g) => ({
      pose: { y: r.pose.y + g * leaveDy, s: r.pose.s * (1 + 0.5 * g), o: g >= 0.999 ? 0 : 1 },
      z: g > 0 ? zOf() : r.z,
      v: g > 0 ? -g : r.v,
    });
    if (m && m.kind === "leave" && (m.g < GONE || (!m.later && m.g < 1))) return fly(at(m.res), m.g);
    if (m && m.kind === "return") return fly(at(p), m.g);
    return at(p);
  }

  const put = (el, k, v) => { const key = "_w_" + k; if (el[key] !== v) { el[key] = v; el.style[k] = v; } };

  function render(base) {
    for (let c = 0; c < N; c++) {
      const el = cards[c];
      const { pose, z, v } = poseOf(c, base);
      put(el, "transform", `translate3d(0,${pose.y.toFixed(2)}px,0) scale(${pose.s.toFixed(4)})`);
      put(el, "opacity", String(pose.o));
      put(el, "zIndex", String(z));
      put(el, "pointerEvents", pose.o > 0.5 && v >= 0 ? "auto" : "none");
      el._v = v;
    }
  }

  // ---------- Logo goo (blurs and melts with scroll speed and when the pointer is near) ----------
  const fx = (() => {
    const f = document.getElementById("wm-goo");
    const [blur, soft] = f.querySelectorAll("feGaussianBlur");
    const [mat, grain] = f.querySelectorAll("feColorMatrix");
    const disp = f.querySelector("feDisplacementMap");
    return { blur, soft, mat, grain, disp };
  })();
  // Scroll / hover goo goes on LAB only; T never changes. The intro melts the whole word.
  const lab = logo.querySelector(".lab-final");
  let fxOn = null;
  function goo(t, out, el = lab) {
    if (t < 0.01) { if (fxOn) { fxOn.style.filter = "none"; fxOn = null; } return; }
    fx.blur.setAttribute("stdDeviation", (t * (out ? 4.2 : 3)).toFixed(2));
    const r = 1 + t * (out ? 9 : 7), i = out ? t * 0.35 : t * 2.6;
    fx.mat.setAttribute("values", `1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 ${r.toFixed(2)} ${(-i).toFixed(2)}`);
    fx.disp.setAttribute("scale", (t * 5.5).toFixed(2));
    fx.soft.setAttribute("stdDeviation", (0.3 + t * 0.45).toFixed(2));
    const a = Math.min(0.42, 0.5 * t);
    fx.grain.setAttribute("values", `0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  ${(a * 1.6).toFixed(3)} 0 0 0 ${(1 - a).toFixed(3)}`);
    if (fxOn !== el) { if (fxOn) fxOn.style.filter = "none"; el.style.filter = "url(#wm-goo)"; fxOn = el; }
  }

  // LAB blurs only with scroll speed; hovering the logo does nothing.
  const wm = { vel: 0, pPrev: 0 };
  function wordmarkTick(dt, p) {
    let n = p - wm.pPrev;
    wm.pPrev = p;
    if (Math.abs(n) > 3) n = 0;
    const i = dt > 0 ? Math.abs(n) / dt : 0;
    wm.vel += (i - wm.vel) * (1 - Math.exp(-dt / (i > wm.vel ? 0.08 : 0.22)));
    goo(reduced ? 0 : smooth(3.4, 8.5, wm.vel), false);
  }

  // ---------- List view (motion from the reference: looping list, 0.5s glide per scroll, 97% while moving) ----------
  const list = (() => {
    const box = document.querySelector(".names"), zoom = box.querySelector(".names-zoom"), track = box.querySelector(".names-track");
    const preview = document.querySelector(".preview");
    const n = listOrder.length, GLIDE = 0.5, COPIES = 6;
    let on = false, u = 1, pitch = 161, offset = 0;
    let y = 0, from = 0, to = 0, t = GLIDE, dur = GLIDE; // scroll position and the running glide
    let centred = false, boxH = 0; // touch: the name in the middle is the selected one
    let scale = 1, hovered = null, active = 0, cardY = null, mouse = null, dirty = false;

    const names = [];
    for (let i = 0; i < n * COPIES; i++) {
      const el = document.createElement("div"), p = listOrder[i % n];
      el.className = "name";
      el._p = p;
      el.innerHTML = `<span>${products[p].name}</span>`;
      if (i < n) { el.tabIndex = 0; el.setAttribute("role", "button"); } else el.setAttribute("aria-hidden", "true");
      el.addEventListener("focus", () => { if (el.matches(":focus-visible")) { glide(y + mod(i * pitch - y, n * pitch)); hover(el); } });
      el.addEventListener("blur", () => { if (!centred) hover(null); });
      track.appendChild(el);
      names.push(el);
    }
    const previews = products.map((p) => {
      const el = document.createElement("div");
      el.className = "preview-card";
      el.style.background = p.color;
      if (p.logo) el.innerHTML = `<img src="${p.logoSmall || p.logo}" alt="">`;
      preview.appendChild(el);
      return el;
    });

    // The last name you pointed at stays dark; its card only shows while you are on it.
    function hover(el) {
      if (el === hovered) return;
      if (!hovered) cardY = null; // appear in place instead of sliding in from the last spot
      hovered = el;
      if (el) active = el._p;
      paint();
    }
    function paint() {
      names.forEach((e) => e.classList.toggle("on", centred ? e === hovered : e._p === active));
      previews.forEach((e, i) => e.classList.toggle("on", !!hovered && i === hovered._p));
    }
    function glide(target, secs = GLIDE) { from = y; to = target; dur = secs; t = reduced ? dur : 0; if (reduced) y = to; dirty = true; }

    function layout() {
      centred = touch.matches || innerWidth <= 1024;
      boxH = box.clientHeight;
      // without the preview card the names use the full width
      u = innerWidth <= 1024 || phone.matches ? Math.min(innerWidth * 0.164, innerHeight * 0.16, 92) / 100 : Math.min(innerWidth / 1440, 1);
      const cycles = y / pitch;
      pitch = 161 * u;
      y = to = cycles * pitch; t = dur;
      offset = centred ? boxH / 2 - 1.5 * pitch : 87 - (pitch - 71 * u) / 2; // Stashbar in the middle, or Figma: first caps 87px into the box (y 235)
      document.documentElement.style.setProperty("--u", u.toFixed(4));
      cardY = null; dirty = true;
      if (!on) hovered = null;
      paint();
    }

    function tick(dt) {
      if (!on) return;
      const moving = t < dur;
      if (moving) { t = Math.min(dur, t + dt); y = to + (from - to) * Math.pow(1 - t / dur, 4); dirty = true; }
      const goal = moving && !reduced && !touch.matches ? 0.97 : 1; // no shrink on touch, as on the reference
      if (scale !== goal) {
        scale += (goal - scale) * (1 - Math.exp(-dt * (moving ? 25 : 8)));
        if (Math.abs(scale - goal) < 0.0002) scale = goal;
        zoom.style.transform = scale === 1 ? "none" : `scale(${scale.toFixed(4)})`;
        dirty = true;
      }
      if (dirty) {
        // the first copy sits at its natural place when y is 0; one is always kept above it
        const cycle = n * pitch, m = mod(y, cycle);
        track.style.transform = `translate3d(0,${(offset - m).toFixed(2)}px,0)`;
        for (let i = 0; i < n; i++) put(names[names.length - n + i], "transform", `translate3d(0,${(-COPIES * cycle).toFixed(2)}px,0)`);
        if (centred) hover(names[Math.round((boxH / 2 - offset + m) / pitch - 0.5)]);
        else if (mouse) { const hit = document.elementFromPoint(mouse.x, mouse.y); hover(hit && hit.closest(".name")); }
        dirty = false;
      }
      if (hovered) {
        const r = hovered.getBoundingClientRect();
        const goalY = clamp(r.top + r.height / 2 + 0.5 * u - 100 * u, 111, Math.max(111, innerHeight - 30 - 200 * u));
        cardY = cardY == null || reduced ? goalY : cardY + (goalY - cardY) * (1 - Math.exp(-dt * 12));
        preview.style.transform = `translate3d(0,${cardY.toFixed(2)}px,0) scale(${u.toFixed(4)})`;
      }
    }

    addEventListener("pointermove", (e) => { if (on && e.pointerType !== "touch") { mouse = { x: e.clientX, y: e.clientY }; dirty = true; } });
    document.documentElement.addEventListener("pointerleave", () => { mouse = null; if (!centred) hover(null); });

    // Touch: the list follows the finger, then coasts to a stop. Tapping a name brings it to the middle.
    let finger = null; // { y, vel, time, moved }
    box.addEventListener("touchstart", (e) => {
      mouse = null; to = y; t = dur; // a touch stops the glide
      finger = { y: e.touches[0].clientY, vel: 0, time: e.timeStamp, moved: 0 };
    }, { passive: true });
    box.addEventListener("touchmove", (e) => {
      if (!finger) return;
      e.preventDefault();
      const c = e.touches[0].clientY, d = finger.y - c, ms = Math.max(1, e.timeStamp - finger.time);
      finger.vel += (d / ms - finger.vel) * 0.5;
      finger.moved += Math.abs(d); finger.y = c; finger.time = e.timeStamp;
      y = to = y + d; t = dur; dirty = true;
    }, { passive: false });
    box.addEventListener("touchend", (e) => {
      if (!finger) return;
      const f = finger; finger = null;
      if (f.moved < 8) {
        const el = e.target.closest(".name");
        if (el && centred) { const r = el.getBoundingClientRect(), b = box.getBoundingClientRect(); glide(y + r.top + r.height / 2 - b.top - boxH / 2); }
      } else if (e.timeStamp - f.time < 80) glide(y + clamp(f.vel, -4, 4) * 250, 1); // starts at the finger's speed
    });
    box.addEventListener("touchcancel", () => { finger = null; });

    function show(v) {
      on = v;
      box.setAttribute("aria-hidden", String(!v));
      hover(null); mouse = null; dirty = true;
      if (v && !reduced) {
        tick(0);
        const vis = names.map((el) => [el, el.getBoundingClientRect().top]).filter(([, top]) => top > 0 && top < innerHeight).sort((a, b) => a[1] - b[1]);
        vis.forEach(([el], i) => el.firstChild.animate(
          [{ transform: "translate3d(0,48px,0)", opacity: 0 }, { transform: "none", opacity: 1 }],
          { duration: 700, delay: i * 45, easing: "cubic-bezier(.22,1,.36,1)", fill: "backwards" }));
      }
    }
    addEventListener("resize", layout);
    layout(); paint();
    return { get on() { return on; }, get pos() { return y / pitch; }, get pitch() { return pitch; }, tick, show, by: (d) => glide(to + d) };
  })();

  // ---------- Mouse follower ----------
  const cursorTick = (() => {
    const el = document.querySelector(".cursor"), swing = el.querySelector(".cursor-swing"), tip = el.querySelector(".cursor-tip .t");
    if (reduced || !matchMedia("(hover: hover) and (pointer: fine)").matches) return () => {};
    const at = { x: 0, y: 0 }, pos = { x: 0, y: 0 }, lag = { x: 0, y: 0 }, v = { x: 0, y: 0 };
    let inside = false, rot = 0, nextLook = 0, quietUntil = 0;
    addEventListener("pointermove", (e) => {
      if (e.pointerType === "touch") return;
      at.x = e.clientX; at.y = e.clientY;
      if (!inside) { // appear under the pointer, not flying in from the old spot
        inside = true; pos.x = lag.x = at.x; pos.y = lag.y = at.y; v.x = v.y = 0;
        el.classList.add("in");
      }
      nextLook = Math.min(nextLook, performance.now() + 30); // look soon, but not on every frame while moving
    }, { passive: true });
    document.documentElement.addEventListener("pointerleave", () => { inside = false; el.classList.remove("in"); });
    addEventListener("wheel", () => { quietUntil = performance.now() + 160; nextLook = 0; }, { passive: true }); // the name hides while scrolling

    // What is under the pointer. Also checked while the mouse rests, because the cards and names move by themselves.
    function look(now) {
      const hit = document.elementFromPoint(at.x, at.y);
      const target = hit && hit.closest("a, button, .card, .name"), item = target && target.closest(".card, .name");
      const named = !!item && now >= quietUntil;
      if (named) tip.textContent = item.getAttribute("aria-label") || item.textContent;
      el.classList.toggle("over", !!target);
      el.classList.toggle("light", !!target && target.matches(".filter, .menu-close"));
      el.classList.toggle("tip", named);
      el.classList.toggle("left", at.x > innerWidth - 260);
    }

    return (dt, now) => {
      if (!inside) return;
      if (now >= nextLook) { nextLook = now + 100; look(now); }
      const f = dt * 60, k = 0.16, damp = Math.pow(0.72, f);
      for (const a of ["x", "y"]) {
        // 16% of the way on every screen refresh, exactly like the reference (so it is quicker on 120Hz screens)
        pos[a] += (at[a] - pos[a]) * k;
        v[a] = (v[a] + (pos[a] - lag[a]) * 0.06 * f) * damp; // the name pill swings a little behind the ring
        lag[a] += v[a] * f;
      }
      rot += (clamp(v.x * 0.5, -3, 3) - rot) * Math.min(1, 0.9 * f);
      el.style.transform = `translate3d(${pos.x.toFixed(2)}px,${pos.y.toFixed(2)}px,0)`;
      swing.style.transform = `translate3d(${(lag.x - pos.x).toFixed(2)}px,${(lag.y - pos.y).toFixed(2)}px,0) rotate(${rot.toFixed(2)}deg)`;
    };
  })();

  // ---------- Frame loop ----------
  let last = performance.now();
  let introGoo = null; // { t0, ms, fn } while the intro drives the goo
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (auto && now >= autoNext) { autoNext = now + 1500; want += 1; }
    stepTick(dt);
    list.tick(dt);
    cursorTick(dt, now);
    const base = S - steps.reduce((a, st) => a + st.dir, 0);
    const p = base + steps.reduce((a, st) => a + st.dir * step(st, 0, T.settle), 0);
    if (introGoo) {
      const x = clamp((now - introGoo.t0) / introGoo.ms, 0, 1);
      goo(introGoo.fn(x), false, logo);
      if (x >= 1) introGoo = null;
      wm.pPrev = p;
    } else {
      const pos = list.on ? list.pos : p;
      if (wm.list !== list.on) { wm.list = list.on; wm.pPrev = pos; } // switching views is not a scroll
      wordmarkTick(dt, pos);
    }
    if (dealt) render(base);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  // ---------- Input (same thresholds as the reference) ----------
  let acc = 0, lastWheel = 0, fired = 0, wheelDir = 0;
  addEventListener("wheel", (e) => {
    e.preventDefault();
    if (!dealt) return;
    userInput();
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? innerHeight : 1;
    const s = -e.deltaY * unit;
    const now = performance.now();
    if (!s) return;
    if (list.on) { list.by(-s * 0.85); return; }
    if (e.deltaMode === 1 || (Math.abs(e.deltaY) >= 100 && (e.deltaY % 100 === 0 || e.deltaY % 120 === 0))) {
      lastWheel = now;
      queueStep(Math.sign(s)); // a mouse wheel notch is one card
    } else {
      if (now - lastWheel > 160 || Math.sign(s) !== wheelDir) { acc = 0; fired = 0; wheelDir = Math.sign(s); }
      lastWheel = now;
      acc += Math.abs(s);
      while (acc >= 30 + fired * 200) { fired++; queueStep(wheelDir); }
    }
  }, { passive: false });

  addEventListener("keydown", (e) => {
    if (!dealt) return;
    // Inside the apps menu, arrows move between rows and space/enter press buttons as usual.
    if (e.target instanceof Element && e.target.closest(".menu, .filter")) {
      const rs = [...document.querySelectorAll(".menu .row")], i = rs.indexOf(document.activeElement);
      if (i >= 0 && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
        e.preventDefault();
        rs[(i + (e.key === "ArrowDown" ? 1 : rs.length - 1)) % rs.length].focus();
      }
      return;
    }
    if (e.key === " " && e.target instanceof Element && e.target.closest("button")) return;
    if (list.on) {
      const d = e.key === "ArrowDown" || e.key === " " ? 1 : e.key === "ArrowUp" ? -1 : 0;
      if (d) { e.preventDefault(); list.by(d * list.pitch); }
      return;
    }
    if (e.key === "ArrowDown" || e.key === " ") { e.preventDefault(); userInput(); queueStep(1); }
    if (e.key === "ArrowUp") { e.preventDefault(); userInput(); queueStep(-1); }
  });

  // Touch: drag down sends the front card away, drag up brings one back.
  let touchY = null;
  stage.addEventListener("touchstart", (e) => { if (dealt) { userInput(); touchY = e.touches[0].clientY; } }, { passive: true });
  stage.addEventListener("touchmove", (e) => {
    if (touchY == null) return;
    e.preventDefault();
    const dy = e.touches[0].clientY - touchY;
    if (Math.abs(dy) >= 70) { queueStep(Math.sign(dy)); touchY += Math.sign(dy) * 70; }
  }, { passive: false });
  stage.addEventListener("touchend", () => { touchY = null; });

  // ---------- Nav: the orange dot sits on the tab you clicked ----------
  document.querySelectorAll(".nav a").forEach((a, i, all) => {
    a.addEventListener("click", (e) => {
      e.preventDefault();
      all.forEach((b) => b.removeAttribute("aria-current"));
      a.setAttribute("aria-current", "page");
    });
  });

  // ---------- Phone menu: the round button opens the nav as a full page ----------
  const burger = document.querySelector(".burger");
  function setNav(open) {
    body.classList.toggle("nav-open", open);
    burger.setAttribute("aria-expanded", String(open));
    burger.setAttribute("aria-label", open ? "Close menu" : "Open menu");
  }
  burger.addEventListener("click", () => setNav(!body.classList.contains("nav-open")));
  document.querySelector(".nav").addEventListener("click", (e) => { if (e.target.closest("a")) setNav(false); });
  addEventListener("keydown", (e) => { if (e.key === "Escape") setNav(false); });
  phone.addEventListener("change", () => setNav(false));

  // ---------- Fit: front card sits where Figma puts it (bottom at 812 of 1024) ----------
  function fit() {
    let u, top, depth = 370; // depth: how far the back card sits above the front one
    if (phone.matches) {
      const room = document.querySelector(".filter").offsetTop - 20 - 100; // from under the logo to above the bottom bar
      u = Math.min((innerWidth - 32) / 559, room / (370 + CARD_H), 1);
      depth = Math.min(620, room / u - CARD_H);
      top = 100 + (room - (depth + CARD_H) * u) / 2;
    } else {
      const frontBottom = Math.min(innerHeight * (812 / 1024), innerHeight - 100);
      u = Math.min(1, (frontBottom - 96) / (depth + CARD_H), (innerWidth - 32) / 559);
      top = frontBottom - (depth + CARD_H) * u;
    }
    SPREAD.forEach((v, i) => { Q[i] = v * depth; });
    stack.style.top = `${top.toFixed(1)}px`;
    stack.style.transform = `scale(${u.toFixed(4)})`;
    leaveDy = Math.max(299.75 * KH * 1.2, ((innerHeight + 4 - top) / u - Q[0]) / GONE);
  }
  addEventListener("resize", fit);
  fit();

  // ---------- Apps menu: pops up out of the button, closes the same way ----------
  const pill = document.querySelector(".filter");
  const pillLabel = pill.querySelector(".lbl .t");
  const menu = document.getElementById("apps-menu");
  const rows = [...menu.querySelectorAll(".row")];
  function setMenu(open) {
    if (menu.classList.contains("open") === open) return;
    menu.classList.toggle("open", open);
    menu.setAttribute("aria-hidden", String(!open));
    pill.setAttribute("aria-expanded", String(open));
    if (open) (menu.querySelector(".row.on") || rows[0]).focus({ preventScroll: true });
  }
  pill.addEventListener("click", () => setMenu(!menu.classList.contains("open")));
  menu.querySelector(".menu-close").addEventListener("click", () => { setMenu(false); pill.focus({ preventScroll: true }); });
  rows.forEach((r) => r.addEventListener("click", () => {
    rows.forEach((o) => { o.classList.toggle("on", o === r); o.setAttribute("aria-checked", String(o === r)); });
    pillLabel.textContent = r.dataset.label.toUpperCase();
    countEl.textContent = r.querySelector(".n").textContent;
    setTimeout(() => { setMenu(false); pill.focus({ preventScroll: true }); }, 160); // let the pick register, then close
  }));
  addEventListener("keydown", (e) => {
    if (e.key === "Escape" && menu.classList.contains("open")) { setMenu(false); pill.focus({ preventScroll: true }); }
  });
  addEventListener("pointerdown", (e) => {
    if (menu.classList.contains("open") && !menu.contains(e.target) && !pill.contains(e.target)) setMenu(false);
  });

  // ---------- Intro: wordmark melts in → TLAB → moves to the top → cards deal in ----------
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const outCubic = (x) => 1 - Math.pow(1 - x, 3);

  function dealIn() {
    if (dealt) return;
    dealt = true;
    render(S);
    dealCards();
    auto = !reduced;
    autoNext = performance.now() + 1500;
  }

  function dealCards() {
    if (!reduced) {
      for (let t = 0; t < SLOTS; t++) {
        cards[mod(S + t, N)].querySelector(".lift").animate(
          [
            { transform: "translate3d(0,60px,0) scale(.97)", opacity: 0 },
            { transform: "none", opacity: 1 },
          ],
          { duration: 900, delay: (SLOTS - 1 - t) * 60, easing: "cubic-bezier(.22,1,.36,1)", fill: "backwards" }
        );
      }
    }
  }

  // ---------- CARD / LIST ----------
  const opts = [...document.querySelectorAll(".toggle .opt")];
  opts.forEach((o) => o.addEventListener("click", () => {
    const v = o.dataset.view === "list";
    if (v === list.on) return;
    opts.forEach((b) => b.setAttribute("aria-pressed", String(b === o)));
    userInput();
    body.classList.toggle("list-on", v);
    list.show(v);
    if (!v) dealCards();
  }));

  let skipped = false;
  function finish() {
    skipped = true;
    body.classList.add("settled");
    introGoo = null;
    body.classList.add("revealed", "collapsed", "ready");
    logo.style.transition = "transform 0.9s var(--ease-in-out)";
    logo.style.transform = "none";
    dealIn();
  }

  // Move the intro's T and LAB onto the centres of the Figma TLAB's T and LAB.
  function alignCollapse() {
    const tb = logo.querySelector(".wm-intro .wm-t").getBBox();
    const lb = logo.querySelector(".wm-intro .wm-lab").getBBox();
    const left = 74.67; // Figma TLAB starts here inside the 280px logo box
    const tCenter = left + 29.7 / 2, labCenter = left + 24 + 106.7 / 2;
    logo.style.setProperty("--tx-t", `${(tCenter - (tb.x + tb.width / 2)).toFixed(2)}px`);
    logo.style.setProperty("--tx-lab", `${(labCenter - (lb.x + lb.width / 2)).toFixed(2)}px`);
  }

  async function intro() {
    if (reduced) { logo.style.transform = "none"; finish(); return; }
    const r = logo.getBoundingClientRect();
    logo.style.transform = `translateY(${innerHeight / 2 - (r.top + r.height / 2)}px)`; // Figma frame 1: 280 × 40, centred
    introGoo = { t0: performance.now(), ms: 99999, fn: () => 1.4 };
    await wait(250);
    if (skipped) return;
    body.classList.add("revealed");
    introGoo = { t0: performance.now(), ms: 1100, fn: (x) => 1.4 * (1 - outCubic(x)) };
    await wait(1300);
    if (skipped) return;
    alignCollapse();
    body.classList.add("collapsed");
    setTimeout(() => body.classList.add("settled"), 420); // swap at the peak of the melt
    introGoo = { t0: performance.now(), ms: 900, fn: (x) => Math.sin(Math.PI * x) };
    await wait(950);
    if (skipped) return;
    // Rise to the top: a pure transform animation (runs on the compositor), no filter while moving.
    introGoo = null;
    goo(0);
    const from = logo.style.transform;
    logo.style.transform = "none";
    logo.animate([{ transform: from }, { transform: "none" }], {
      duration: 1100, easing: "cubic-bezier(.65,0,.35,1)",
    });
    await wait(950); // start everything else once the logo has (all but) landed
    if (skipped) return;
    skipped = true;
    body.classList.add("ready");
    dealIn();
  }

  const skip = () => { if (!skipped) finish(); };
  addEventListener("keydown", skip, { once: true });
  addEventListener("pointerdown", skip, { once: true });
  addEventListener("wheel", skip, { once: true });

  (document.fonts ? document.fonts.ready : Promise.resolve()).then(intro);
})();
