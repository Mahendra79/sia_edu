import { useEffect, useEffectEvent, useRef } from "react";

import { bloch, rotate, TURNS } from "./qubit";

const TAU = 2 * Math.PI;
const FONT = "13px system-ui, sans-serif";
const TURN_SECONDS = 0.8;
const HOME = { yaw: -0.55, pitch: 0.3, zoom: 1 };
const clamp = (x, low, high) => Math.max(low, Math.min(high, x));

function fade(hex, alpha) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
}

// Draws in sphere coordinates (z up) onto the canvas, seen from the camera.
function createPainter(canvas, camera) {
  const box = canvas.getBoundingClientRect();
  const ratio = window.devicePixelRatio || 1;
  const [width, height] = [Math.round(box.width * ratio), Math.round(box.height * ratio)];
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  const g = canvas.getContext("2d");
  g.setTransform(ratio, 0, 0, ratio, 0, 0);
  g.clearRect(0, 0, box.width, box.height);

  const radius = Math.min(box.width, box.height) * 0.36 * camera.zoom;
  const [cy, sy] = [Math.cos(camera.yaw), Math.sin(camera.yaw)];
  const [cp, sp] = [Math.cos(camera.pitch), Math.sin(camera.pitch)];
  const project = ([x, y, z]) => {
    const across = cy * x - sy * y;
    const away = sy * x + cy * y;
    const depth = cp * away - sp * z;
    const scale = radius / (1 + depth * 0.12);
    return [box.width / 2 + across * scale, box.height / 2 - (sp * away + cp * z) * scale, depth];
  };

  const painter = {
    line(from, to, color, size, dash = []) {
      const [p, q] = [project(from), project(to)];
      g.beginPath();
      g.setLineDash(dash);
      g.moveTo(p[0], p[1]);
      g.lineTo(q[0], q[1]);
      g.strokeStyle = color;
      g.lineWidth = size;
      g.stroke();
      g.setLineDash([]);
    },
    curve(points, color, size, dash = [], backColor = color) {
      const list = points.map(project);
      g.lineWidth = size;
      g.setLineDash(dash);
      for (let i = 1; i < list.length; i += 1) {
        g.strokeStyle = list[i][2] + list[i - 1][2] > 0 ? backColor : color;
        g.beginPath();
        g.moveTo(list[i - 1][0], list[i - 1][1]);
        g.lineTo(list[i][0], list[i][1]);
        g.stroke();
      }
      g.setLineDash([]);
    },
    arrow(to, color, size) {
      painter.line([0, 0, 0], to, color, size);
      const [p, q] = [project([0, 0, 0]), project(to)];
      const length = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (length < 4) return;
      const [ux, uy] = [(q[0] - p[0]) / length, (q[1] - p[1]) / length];
      const head = Math.min(13, length * 0.35);
      const wing = head / 2;
      g.beginPath();
      g.moveTo(q[0] + ux * 2, q[1] + uy * 2);
      g.lineTo(q[0] - ux * head - uy * wing, q[1] - uy * head + ux * wing);
      g.lineTo(q[0] - ux * head + uy * wing, q[1] - uy * head - ux * wing);
      g.closePath();
      g.fillStyle = color;
      g.fill();
    },
    dot(at, size, color) {
      const p = project(at);
      g.beginPath();
      g.arc(p[0], p[1], size, 0, TAU);
      g.fillStyle = color;
      g.fill();
    },
    label(at, text, color) {
      const p = project(at);
      g.font = FONT;
      g.fillStyle = color;
      g.textAlign = "center";
      g.fillText(text, p[0], p[1] + 4);
    },
    sphere(colors) {
      const center = project([0, 0, 0]);
      g.beginPath();
      g.arc(center[0], center[1], radius, 0, TAU);
      g.fillStyle = fade(colors.qubit, 0.05);
      g.fill();
      g.strokeStyle = fade(colors.muted, 0.5);
      g.lineWidth = 1;
      g.stroke();
      const circle = (point) => Array.from({ length: 97 }, (_, i) => point((i / 96) * TAU));
      const back = fade(colors.muted, 0.25);
      const soft = fade(colors.muted, 0.5);
      painter.curve(
        circle((t) => [Math.cos(t), Math.sin(t), 0]),
        fade(colors.muted, 0.8),
        1,
        [],
        back,
      );
      painter.curve(
        circle((t) => [Math.cos(t), 0, Math.sin(t)]),
        soft,
        0.8,
        [3, 3],
        back,
      );
      painter.curve(
        circle((t) => [0, Math.cos(t), Math.sin(t)]),
        soft,
        0.8,
        [3, 3],
        back,
      );
      const axis = fade(colors.muted, 0.7);
      painter.line([-1.15, 0, 0], [1.15, 0, 0], axis, 1);
      painter.line([0, -1.15, 0], [0, 1.15, 0], axis, 1);
      painter.line([0, 0, -1.15], [0, 0, 1.15], axis, 1);
      painter.label([0, 0, 1.3], "|0⟩", colors.ink);
      painter.label([0, 0, -1.3], "|1⟩", colors.ink);
      painter.label([1.32, 0, 0], "|+⟩", colors.muted);
      painter.label([-1.32, 0, 0], "|−⟩", colors.muted);
      painter.label([0, 1.32, 0], "|+i⟩", colors.muted);
      painter.label([0, -1.32, 0], "|−i⟩", colors.muted);
    },
  };
  return painter;
}

// Drag rotates, pinch or wheel zooms, double-click resets.
function attachCamera(canvas, camera) {
  const pointers = new Map();
  const onDown = (event) => {
    canvas.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId, [event.clientX, event.clientY]);
  };
  const onMove = (event) => {
    const before = pointers.get(event.pointerId);
    if (!before) return;
    if (pointers.size === 1) {
      camera.yaw += (event.clientX - before[0]) * 0.01;
      camera.pitch = clamp(camera.pitch + (event.clientY - before[1]) * 0.01, -1.55, 1.55);
    } else if (pointers.size === 2) {
      const other = [...pointers].find(([id]) => id !== event.pointerId)[1];
      const was = Math.hypot(before[0] - other[0], before[1] - other[1]);
      const now = Math.hypot(event.clientX - other[0], event.clientY - other[1]);
      if (was > 0) camera.zoom = clamp((camera.zoom * now) / was, 0.4, 3);
    }
    pointers.set(event.pointerId, [event.clientX, event.clientY]);
  };
  const onUp = (event) => pointers.delete(event.pointerId);
  const onWheel = (event) => {
    event.preventDefault();
    camera.zoom = clamp(camera.zoom * Math.exp(-event.deltaY * 0.001), 0.4, 3);
  };
  const onReset = () => Object.assign(camera, HOME);
  canvas.addEventListener("pointerdown", onDown);
  canvas.addEventListener("pointermove", onMove);
  canvas.addEventListener("pointerup", onUp);
  canvas.addEventListener("pointercancel", onUp);
  canvas.addEventListener("wheel", onWheel, { passive: false });
  canvas.addEventListener("dblclick", onReset);
  return () => {
    canvas.removeEventListener("pointerdown", onDown);
    canvas.removeEventListener("pointermove", onMove);
    canvas.removeEventListener("pointerup", onUp);
    canvas.removeEventListener("pointercancel", onUp);
    canvas.removeEventListener("wheel", onWheel);
    canvas.removeEventListener("dblclick", onReset);
  };
}

/** `turn` is the gate just pressed, { gate, from }: the arrow swings from that state to `state`. */
export default function BlochSphere({ state, target, turn, label }) {
  const canvasRef = useRef(null);
  const turnStart = useRef(0);

  useEffect(() => {
    turnStart.current = window.performance.now();
  }, [turn]);

  const draw = useEffectEvent((canvas, camera, styles) => {
    const color = (name) => styles.getPropertyValue(name).trim();
    const colors = {
      ink: color("--ink"),
      muted: color("--muted"),
      qubit: color("--c1"),
      target: color("--c2"),
      turn: color("--c4"),
    };
    const paint = createPainter(canvas, camera);
    paint.sphere(colors);

    let arrow = bloch(state);
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const t = reduced ? 1 : (window.performance.now() - turnStart.current) / 1000 / TURN_SECONDS;
    if (turn && t < 1) {
      const eased = t < 0.5 ? 2 * t * t : 1 - 2 * (1 - t) ** 2;
      const [axis, angle] = TURNS[turn.gate];
      const start = bloch(turn.from);
      const swept = Array.from({ length: 41 }, (_, i) => rotate(start, axis, (angle * eased * i) / 40));
      arrow = swept[40];
      paint.line(
        axis.map((x) => -x * 1.3),
        axis.map((x) => x * 1.3),
        colors.turn,
        2,
        [6, 4],
      );
      paint.label(
        axis.map((x) => x * 1.42),
        turn.gate,
        colors.turn,
      );
      paint.curve(swept, colors.turn, 2.2);
    }
    if (target) {
      const tip = bloch(target);
      paint.arrow(tip, fade(colors.target, 0.75), 3);
      paint.dot(tip, 7, fade(colors.target, 0.35));
      paint.label(
        tip.map((x) => x * 1.18),
        "target",
        colors.target,
      );
    }
    paint.arrow(arrow, colors.qubit, 3.4);
    paint.dot(arrow, 4.5, colors.qubit);
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    const camera = { ...HOME };
    const styles = window.getComputedStyle(canvas);
    const detachCamera = attachCamera(canvas, camera);
    let frame = 0;
    const loop = () => {
      if (canvas.clientWidth) draw(canvas, camera, styles);
      frame = window.requestAnimationFrame(loop);
    };
    frame = window.requestAnimationFrame(loop);
    return () => {
      window.cancelAnimationFrame(frame);
      detachCamera();
    };
  }, []);

  return <canvas ref={canvasRef} role="img" aria-label={label} />;
}
