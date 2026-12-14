import { useEffect, useRef } from "react";

const RAY_COUNT = 88;
const PHOTON_COUNT = 46;
const TAU = Math.PI * 2;

// The sunburst from the KSV crest, continued across the page. Ray lengths follow two
// interfering waves, the rays lean out towards the pointer, light travels along them,
// and a tap sends out a ripple. The colour is the CSS text colour of the canvas.
export default function RayField({ anchorRef }) {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const host = canvas.parentElement;
    const context = canvas.getContext("2d");
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const pointer = { angle: 0, strength: 0, target: 0 };
    const photons = Array.from({ length: PHOTON_COUNT }, () => ({
      ray: Math.floor(Math.random() * RAY_COUNT),
      progress: Math.random(),
      speed: 0.08 + Math.random() * 0.16,
    }));
    let ripples = [];
    let width = 0;
    let height = 0;
    let frame = 0;
    let last = 0;

    const center = () => {
      const anchor = anchorRef?.current;
      if (!anchor) return { x: width / 2, y: height / 2, radius: Math.min(width, height) * 0.18 };
      const box = anchor.getBoundingClientRect();
      const own = canvas.getBoundingClientRect();
      return {
        x: box.left - own.left + box.width / 2,
        y: box.top - own.top + box.height / 2,
        radius: Math.max(box.width, box.height) * 0.56,
      };
    };

    const draw = (time) => {
      // A last frame can still fire after the page has been left.
      if (!canvas.isConnected) return;
      const t = time / 1000;
      const delta = Math.min(0.05, t - last);
      last = t;
      const { x, y, radius } = center();
      const reach = Math.hypot(Math.max(x, width - x), Math.max(y, height - y));
      const color = getComputedStyle(canvas).color;
      pointer.strength += (pointer.target - pointer.strength) * 0.08;

      context.clearRect(0, 0, width, height);
      const fade = context.createRadialGradient(x, y, radius, x, y, reach);
      fade.addColorStop(0, color);
      // Fade to the same colour: plain "transparent" is black, which greys the tips.
      fade.addColorStop(1, color.replace(/^rgb\((.*)\)$/, "rgba($1, 0)"));
      context.fillStyle = fade;

      const lengths = [];
      for (let i = 0; i < RAY_COUNT; i += 1) {
        const angle = (i / RAY_COUNT) * TAU;
        const wave = Math.sin(t * 0.9 + i * 0.5) + Math.sin(t * 0.6 - i * 0.29);
        const turn = Math.atan2(Math.sin(angle - pointer.angle), Math.cos(angle - pointer.angle));
        const lean = Math.exp(-(turn * turn) / 0.09) * pointer.strength;
        const base = i % 2 ? 0.26 : 0.5;
        const length = reach * Math.min(1, base + wave * 0.075 + lean * 0.4);
        const spread = (TAU / RAY_COUNT) * (0.19 + lean * 0.12);
        lengths.push(length);
        context.globalAlpha = Math.min(1, (i % 2 ? 0.42 : 0.62) + wave * 0.08 + lean * 0.35);
        context.beginPath();
        context.moveTo(x + Math.cos(angle) * radius, y + Math.sin(angle) * radius);
        context.lineTo(
          x + Math.cos(angle - spread) * (radius + length),
          y + Math.sin(angle - spread) * (radius + length),
        );
        context.lineTo(
          x + Math.cos(angle + spread) * (radius + length),
          y + Math.sin(angle + spread) * (radius + length),
        );
        context.fill();
      }

      context.fillStyle = color;
      photons.forEach((photon) => {
        photon.progress += photon.speed * delta;
        if (photon.progress > 1) {
          photon.progress = 0;
          photon.ray = Math.floor(Math.random() * RAY_COUNT);
        }
        const angle = (photon.ray / RAY_COUNT) * TAU;
        const distance = radius + photon.progress * lengths[photon.ray];
        context.globalAlpha = Math.sin(photon.progress * Math.PI) * 0.95;
        context.beginPath();
        context.arc(x + Math.cos(angle) * distance, y + Math.sin(angle) * distance, 2.4, 0, TAU);
        context.fill();
      });

      context.strokeStyle = color;
      ripples = ripples.filter((ripple) => ripple.age < 1);
      ripples.forEach((ripple) => {
        ripple.age += delta * 0.7;
        context.globalAlpha = Math.max(0, 1 - ripple.age) * 0.8;
        context.lineWidth = 2;
        [1, 0.72, 0.44].forEach((scale) => {
          context.beginPath();
          context.arc(ripple.x, ripple.y, ripple.age * 260 * scale, 0, TAU);
          context.stroke();
        });
      });
      context.globalAlpha = 1;
      if (!still) frame = requestAnimationFrame(draw);
    };

    const resize = () => {
      const ratio = Math.min(2, window.devicePixelRatio || 1);
      width = host.clientWidth;
      height = host.clientHeight;
      canvas.width = width * ratio;
      canvas.height = height * ratio;
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      if (still) draw(1000);
    };

    const toCanvas = (event) => {
      const own = canvas.getBoundingClientRect();
      return { x: event.clientX - own.left, y: event.clientY - own.top };
    };
    const onMove = (event) => {
      const point = toCanvas(event);
      const { x, y } = center();
      pointer.angle = Math.atan2(point.y - y, point.x - x);
      pointer.target = 1;
    };
    const onLeave = () => {
      pointer.target = 0;
    };
    const onDown = (event) => {
      ripples.push({ ...toCanvas(event), age: 0 });
    };

    const observer = new ResizeObserver(resize);
    observer.observe(host);
    if (!still) {
      host.addEventListener("pointermove", onMove);
      host.addEventListener("pointerleave", onLeave);
      host.addEventListener("pointerdown", onDown);
      frame = requestAnimationFrame(draw);
    }
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      host.removeEventListener("pointermove", onMove);
      host.removeEventListener("pointerleave", onLeave);
      host.removeEventListener("pointerdown", onDown);
    };
  }, [anchorRef]);

  return <canvas ref={canvasRef} className="ax-rays" aria-hidden="true" />;
}
