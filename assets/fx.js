(() => {
  "use strict";

  const hosts = document.querySelectorAll("[data-fx]");
  if (!hosts.length) return;

  const prefersReducedMotion = window.matchMedia(
    "(prefers-reduced-motion: reduce)",
  ).matches;
  const MAX_DPR = 1.5;
  const FRAME_INTERVAL_MS = 1000 / 40; // cap redraws (~40fps) to save battery
  const GRID_LINES = 22;
  const GRID_ROWS = 14;
  const GRID_SPEED = 0.00012; // rows per ms
  const PARTICLE_COUNT = 60;
  const LEAF = "167, 212, 140";
  const GOLD = "217, 180, 90";

  // ---------- Live Tokyo clock ----------
  const clock = document.getElementById("hud-clock");
  let clockTimer = 0;
  const fmt = new Intl.DateTimeFormat("ja-JP", {
    timeZone: "Asia/Tokyo",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  const tick = () => {
    if (clock) clock.textContent = fmt.format(new Date());
  };
  const startClock = () => {
    if (!clock || clockTimer) return;
    tick();
    clockTimer = setInterval(tick, 1000);
  };
  const stopClock = () => {
    clearInterval(clockTimer);
    clockTimer = 0;
  };
  startClock();

  // ---------- Headline decode (final text is already in the DOM) ----------
  const GLYPHS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#/<>_";
  const DECODE_MS = 900;
  const STAGGER_MS = 160;

  /** @param {HTMLElement} el @param {number} delay */
  const decode = (el, delay) => {
    const finalText = el.dataset.text || el.textContent;
    const start = performance.now() + delay;
    let done = false;
    const step = (now) => {
      if (done) return;
      const t = Math.min(1, Math.max(0, (now - start) / DECODE_MS));
      const revealed = Math.floor(t * finalText.length);
      const frag = document.createDocumentFragment();
      for (let i = 0; i < finalText.length; i += 1) {
        const ch = finalText[i];
        if (i < revealed || ch === " " || ch === ".") {
          frag.appendChild(document.createTextNode(ch));
        } else {
          const span = document.createElement("span");
          span.className = "glyph";
          span.textContent = GLYPHS[Math.floor(Math.random() * GLYPHS.length)];
          frag.appendChild(span);
        }
      }
      el.replaceChildren(frag);
      if (t < 1) requestAnimationFrame(step);
      else el.textContent = finalText;
    };
    requestAnimationFrame(step);
    // Safety net: always land on the real text even if rAF is throttled
    setTimeout(
      () => {
        done = true;
        el.textContent = finalText;
      },
      delay + DECODE_MS + 400,
    );
  };

  if (!prefersReducedMotion) {
    document
      .querySelectorAll(".hero-line[data-text]")
      .forEach((el, i) => decode(el, i * STAGGER_MS));
  }

  /** Animated grid + particles + pointer glow for one host element. */
  const setupFx = (hero) => {
    // ---------- Pointer glow (CSS gradient driven by custom properties) ----------
    hero.addEventListener(
      "pointermove",
      (e) => {
        const heroRect = hero.getBoundingClientRect();
        const x = ((e.clientX - heroRect.left) / heroRect.width) * 100;
        const y = ((e.clientY - heroRect.top) / heroRect.height) * 100;
        hero.style.setProperty("--gx", `${x.toFixed(1)}%`);
        hero.style.setProperty("--gy", `${y.toFixed(1)}%`);
      },
      { passive: true },
    );

    // ---------- Canvas: perspective grid + rising particles ----------
    const canvas = hero.querySelector(".fx-canvas");
    const ctx = canvas && canvas.getContext("2d");
    if (!ctx) return;
    const HORIZON = Number(hero.dataset.fxHorizon) || 0.52;
    const COUNT = Number(hero.dataset.fxParticles) || PARTICLE_COUNT;

    let width = 0;
    let height = 0;
    let horizonGlow = null;
    let running = false;
    let rafId = 0;
    let lastDraw = 0;
    let gridOffset = 0;

    const particles = Array.from({ length: COUNT }, () => ({
      x: Math.random(),
      y: Math.random(),
      speed: 0.00002 + Math.random() * 0.00004, // screen-heights per ms
      size: 0.6 + Math.random() * 1.6,
      gold: Math.random() < 0.25,
    }));

    const horizonY = () => height * HORIZON;

    const resize = () => {
      const w = hero.clientWidth;
      const h = hero.clientHeight;
      if (w === width && h === height) return false;
      width = w;
      height = h;
      const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const hy = horizonY();
      horizonGlow = ctx.createLinearGradient(0, hy - 60, 0, hy + 40);
      horizonGlow.addColorStop(0, `rgba(${GOLD}, 0)`);
      horizonGlow.addColorStop(0.6, `rgba(${GOLD}, 0.10)`);
      horizonGlow.addColorStop(1, `rgba(${GOLD}, 0)`);
      return true;
    };

    const drawGrid = () => {
      const horizon = horizonY();
      const vanishX = width * 0.5;
      const floorH = height - horizon;
      ctx.lineWidth = 1;

      for (let i = 0; i <= GRID_LINES; i += 1) {
        const x = (i / GRID_LINES) * width * 2.2 - width * 0.6;
        const alpha = 0.05 + 0.08 * (1 - Math.abs(i / GRID_LINES - 0.5) * 2);
        ctx.strokeStyle = `rgba(${LEAF}, ${alpha})`;
        ctx.beginPath();
        ctx.moveTo(vanishX, horizon);
        ctx.lineTo(x, height);
        ctx.stroke();
      }
      for (let r = 0; r < GRID_ROWS; r += 1) {
        const p = (r + gridOffset) / GRID_ROWS;
        const y = horizon + floorH * p * p;
        ctx.strokeStyle = `rgba(${LEAF}, ${0.03 + p * 0.16})`;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
        ctx.stroke();
      }
      ctx.fillStyle = horizonGlow;
      ctx.fillRect(0, horizon - 60, width, 100);
    };

    const drawParticles = (dt) => {
      particles.forEach((p) => {
        p.y -= p.speed * dt;
        if (p.y < -0.02) {
          p.y = 1.02;
          p.x = Math.random();
        }
        const color = p.gold ? GOLD : LEAF;
        ctx.fillStyle = `rgba(${color}, ${0.25 + (1 - p.y) * 0.5})`;
        ctx.beginPath();
        ctx.arc(p.x * width, p.y * height, p.size, 0, Math.PI * 2);
        ctx.fill();
      });
    };

    const draw = (dt) => {
      gridOffset = (gridOffset + dt * GRID_SPEED) % 1;
      ctx.clearRect(0, 0, width, height);
      drawGrid();
      drawParticles(dt);
    };

    const frame = (now) => {
      if (!running) return;
      rafId = requestAnimationFrame(frame);
      const elapsed = now - lastDraw;
      if (elapsed < FRAME_INTERVAL_MS) return;
      // clamp dt so a long pause doesn't teleport particles
      draw(Math.min(elapsed, 100));
      lastDraw = now;
    };

    const start = () => {
      if (running || prefersReducedMotion) return;
      running = true;
      lastDraw = performance.now();
      rafId = requestAnimationFrame(frame);
    };
    const stop = () => {
      running = false;
      cancelAnimationFrame(rafId);
    };

    resize();
    draw(0); // static first frame (also the reduced-motion state)

    if ("ResizeObserver" in window) {
      new ResizeObserver(() => {
        if (resize() && !running) draw(0);
      }).observe(hero);
    } else {
      window.addEventListener("resize", () => {
        if (resize() && !running) draw(0);
      });
    }

    // Only animate while the hero is on screen and the tab is visible
    let isVisible = true;
    if ("IntersectionObserver" in window) {
      new IntersectionObserver(([entry]) => {
        isVisible = entry.isIntersecting;
        if (isVisible && !document.hidden) start();
        else stop();
      }).observe(hero);
    } else {
      start();
    }
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) stop();
      else if (isVisible) start();
    });
  };

  hosts.forEach(setupFx);

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) stopClock();
    else startClock();
  });
})();
