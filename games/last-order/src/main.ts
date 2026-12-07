import { Vector2, MathUtils } from "three";
import Run from "@series-inc/rundot-game-sdk/api";
import { createMiniature } from "./film/miniature/take";
import { LOOP_DURATION } from "./film/direction";
import soundtrack from "./film/art/after-rain.m4a";
import "./film/player.css";

function element<T extends HTMLElement>(id: string): T {
  const found = document.getElementById(id);
  if (!found) throw new Error("Missing player control " + id);
  return found as T;
}

const canvas = element<HTMLCanvasElement>("screen");
const play = element<HTMLButtonElement>("play");
const scrub = element<HTMLInputElement>("scrub");
const clock = element<HTMLOutputElement>("clock");
const sound = element<HTMLButtonElement>("sound");
const transport = element("transport");
const status = element("status");
const reload = element<HTMLButtonElement>("reload");
reload.addEventListener("click", () => location.reload());

function setInsets(area: ReturnType<typeof Run.system.getSafeArea>) {
  for (const side of ["top", "right", "bottom", "left"] as const) {
    document.documentElement.style.setProperty("--run-" + side, Math.max(0, area[side]) + "px");
  }
}

async function start() {
  const audio = new Audio(soundtrack);
  audio.loop = true;
  audio.preload = "metadata";
  const look = new Vector2();
  let seconds = 0;
  let wantsPlay = !matchMedia("(prefers-reduced-motion: reduce)").matches;
  let wantsSound = false;
  let hostPaused = false;
  let asleep = Run.context.initializeAsleep;
  let ready = false;
  let frame = 0;
  let previous = 0;
  let audioRequest = 0;
  let audioSynced = false;

  function syncPlayback() {
    cancelAnimationFrame(frame);
    const active = ready && wantsPlay && !hostPaused && !asleep && !document.hidden;
    play.dataset.playing = String(wantsPlay);
    play.setAttribute("aria-label", wantsPlay ? "Pause" : "Play");
    sound.setAttribute("aria-pressed", String(wantsSound));
    const request = ++audioRequest;
    audioSynced = false;
    if (active && wantsSound) {
      void audio.play().then(() => {
        if (request !== audioRequest) return;
        audio.currentTime = seconds % LOOP_DURATION;
        audioSynced = true;
      }).catch(() => {
        if (request !== audioRequest) return;
        audio.pause();
        wantsSound = false;
        sound.setAttribute("aria-pressed", "false");
      });
    } else {
      audio.pause();
    }
    if (active) {
      previous = performance.now();
      frame = requestAnimationFrame(tick);
    }
  }

  setInsets(Run.system.getSafeArea());
  Run.lifecycles.onSafeAreaChanged(setInsets);
  Run.lifecycles.onPause(() => { hostPaused = true; syncPlayback(); });
  Run.lifecycles.onResume(() => { hostPaused = false; syncPlayback(); });
  Run.lifecycles.onSleep(() => { asleep = true; syncPlayback(); });
  Run.lifecycles.onAwake(() => { asleep = false; syncPlayback(); });
  document.addEventListener("visibilitychange", syncPlayback);

  const scene = await createMiniature(canvas);
  function draw() {
    scene.draw(seconds, look);
    scrub.value = String(seconds);
    scrub.style.setProperty("--progress", seconds / LOOP_DURATION * 100 + "%");
    clock.value = "0:" + String(Math.floor(seconds)).padStart(2, "0");
  }
  function tick(now: number) {
    seconds = audioSynced && !audio.paused ? audio.currentTime % LOOP_DURATION
      : (seconds + Math.max(0, now - previous) / 1000) % LOOP_DURATION;
    previous = now;
    draw();
    frame = requestAnimationFrame(tick);
  }
  function resize() {
    if (!ready) return;
    scene.resize(Math.max(1, canvas.clientWidth), Math.max(1, canvas.clientHeight));
    draw();
  }
  function togglePlay() {
    wantsPlay = !wantsPlay;
    if (wantsPlay && seconds === LOOP_DURATION) seconds = 0;
    syncPlayback();
  }
  play.addEventListener("click", togglePlay);
  sound.addEventListener("click", () => {
    wantsSound = !wantsSound;
    syncPlayback();
  });
  scrub.addEventListener("input", () => {
    wantsPlay = false;
    seconds = Number(scrub.value);
    syncPlayback();
    draw();
  });

  const views = [
    [-.32, .016, 4.65, [-.21, 1.59, .62]],
    [3.04, .023, 10.1, [.62, 1.50, -.95]],
    [.42, .035, 6.5, [-.17, 1.56, -.18]],
  ] as const;
  let nextView = 0;
  function resetView() {
    look.set(0, 0);
    nextView = 0;
    scene.direct();
    draw();
  }
  element("framing").addEventListener("click", () => {
    const view = views[nextView++];
    if (!view) return resetView();
    look.set(0, 0);
    scene.orbit(view[0], view[1], view[2], view[3]);
    draw();
  });
  function orbit(dx: number, dy: number) {
    scene.detach();
    look.x += dx;
    look.y = MathUtils.clamp(look.y + dy, -6, 6);
    draw();
  }
  function zoom(factor: number) {
    scene.zoom(factor);
    draw();
  }
  element("nearer").addEventListener("click", () => zoom(.84));
  element("farther").addEventListener("click", () => zoom(1 / .84));
  canvas.addEventListener("wheel", event => {
    if (event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    zoom(Math.exp(MathUtils.clamp(event.deltaY, -150, 150) * .0018));
  }, { passive: false });
  let drag: { id: number; x: number; y: number } | undefined;
  canvas.addEventListener("pointerdown", event => {
    if (!event.isPrimary || event.button !== 0) return;
    canvas.setPointerCapture(event.pointerId);
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
  });
  canvas.addEventListener("pointermove", event => {
    if (event.pointerId !== drag?.id || !drag) return;
    orbit((event.clientX - drag.x) * .09, (event.clientY - drag.y) * .09);
    drag.x = event.clientX;
    drag.y = event.clientY;
  });
  canvas.addEventListener("lostpointercapture", event => {
    if (event.pointerId === drag?.id) drag = undefined;
  });
  canvas.addEventListener("dblclick", resetView);
  canvas.addEventListener("keydown", event => {
    switch (event.key) {
      case "Home": resetView(); break;
      case "ArrowLeft": orbit(-2, 0); break;
      case "ArrowRight": orbit(2, 0); break;
      case "ArrowUp": orbit(0, -1); break;
      case "ArrowDown": orbit(0, 1); break;
      case " ": if (!event.repeat) togglePlay(); break;
      default: return;
    }
    event.preventDefault();
  });
  canvas.addEventListener("webglcontextlost", event => {
    event.preventDefault();
    ready = false;
    syncPlayback();
    showError("Graphics interrupted.");
  });
  ready = true;
  resize();
  new ResizeObserver(resize).observe(canvas);
  status.textContent = "";
  transport.inert = false;
  document.body.classList.add("ready");
  syncPlayback();
}

function showError(message: string) {
  document.body.classList.remove("ready");
  transport.inert = true;
  status.textContent = message;
  reload.hidden = false;
}
void start().catch(error => {
  console.error(error);
  showError("The scene could not load.");
});
