import { useEffect, useRef } from "react";

type Effect = (ctx: CanvasRenderingContext2D, time: number, width: number, height: number) => void;

// Flakes wrap over a field the size of the screen, so a resize (say, the mobile URL bar
// collapsing) only reveals more of the same snow instead of scattering it.
function snowfall(): Effect {
  let field = { width: 0, height: 0 };
  let flakes: { x: number; y: number; depth: number }[] = [];
  return (ctx, time, width, height) => {
    if (!width || !height) return;
    if (width > field.width || height > field.height) {
      field = {
        width: Math.max(width, screen.width) + 40,
        height: Math.max(height, screen.height),
      };
      const visible = Math.min(175, Math.round((width * height) / 6800));
      const count = Math.round((visible * field.width * field.height) / ((width + 40) * height));
      flakes = Array.from({ length: count }, () => ({
        x: Math.random() * field.width,
        y: Math.random() * field.height,
        depth: Math.random(),
      }));
    }
    ctx.fillStyle = "#eef5ff";
    for (const { x, y, depth } of flakes) {
      const wind = time * (4 + 7 * depth) + 10 * Math.sin(time * 0.65 + y);
      const px = ((x + wind) % field.width) - 20;
      const py = (y + time * (12 + 30 * depth)) % field.height;
      if (px > width + 2 || py > height + 2) continue;
      ctx.globalAlpha = 0.3 + depth * 0.52;
      ctx.beginPath();
      ctx.arc(px, py, 0.55 + 1.15 * depth, 0, Math.PI * 2);
      ctx.fill();
    }
  };
}

const FIREWORKS_DURATION = 3.6;

function fireworks(): Effect {
  const bursts = [
    { x: 0.65, y: 0.38, delay: 0.2, color: "#ffcf76" },
    { x: 0.28, y: 0.55, delay: 0.85, color: "#beb1ff" },
    { x: 0.52, y: 0.49, delay: 1.55, color: "#ff9898" },
    { x: 0.78, y: 0.32, delay: 2, color: "#ffdf96" },
  ];
  const sparks = Array.from({ length: 80 }, (_, i) => {
    const angle = (Math.PI * 2 * i) / 80;
    const reach = 0.45 + Math.random() * 0.55;
    return { dx: Math.cos(angle) * reach, dy: Math.sin(angle) * reach };
  });
  return (ctx, time, width, height) => {
    const radius = Math.min(145, width * 0.22, height * 0.19);
    ctx.lineWidth = 2;
    ctx.lineCap = "round";
    for (const { x, y, delay, color } of bursts) {
      const age = (time - delay) / 1.6;
      if (age < 0 || age > 1) continue;
      ctx.strokeStyle = color;
      ctx.globalAlpha = 1 - age ** 2;
      ctx.beginPath();
      const head = (1 - (1 - age) ** 3) * radius;
      const tail = Math.max(0, head - 0.12 * (1 - age) * radius);
      const gravity = radius * age ** 2 * 0.64;
      for (const { dx, dy } of sparks) {
        ctx.moveTo(x * width + dx * tail, y * height + dy * tail + gravity - 5 * age);
        ctx.lineTo(x * width + dx * head, y * height + dy * head + gravity);
      }
      ctx.stroke();
    }
  };
}

// Decorative only. Keep pixels and frame rate bounded independently of Mapbox.
export function MapEffect({ kind }: { kind: "snow" | "fireworks" }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const draw = kind === "snow" ? snowfall() : fireworks();
    let frame: number;
    let width = 0;
    let height = 0;
    // The clock only runs while frames do, so a hidden tab picks up where it left off.
    let time = 0;
    let previous: number | undefined;
    let sinceDraw = Infinity;
    function resize() {
      if (!canvas || !ctx) return;
      const { clientWidth, clientHeight } = canvas;
      if (clientWidth === width && clientHeight === height) return;
      width = clientWidth;
      height = clientHeight;
      const ratio = Math.min(1.5, window.devicePixelRatio);
      canvas.width = width * ratio;
      canvas.height = height * ratio;
      ctx.scale(ratio, ratio);
      draw(ctx, time, width, height);
    }
    function tick(now: number) {
      if (!canvas || !ctx) return;
      const delta = previous === undefined ? 0 : Math.min(now - previous, 100);
      previous = now;
      time += delta / 1000;
      sinceDraw += delta;
      // A millisecond of slack, so a 60 Hz display reliably draws every other frame.
      if (sinceDraw >= 1000 / 30 - 1) {
        sinceDraw = 0;
        ctx.clearRect(0, 0, width, height);
        draw(ctx, time, width, height);
        if (kind === "fireworks" && time >= FIREWORKS_DURATION) return;
      }
      frame = requestAnimationFrame(tick);
    }
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [kind]);
  return (
    <canvas
      aria-hidden="true"
      ref={ref}
      className="pointer-events-none absolute inset-0 z-[1] size-full"
    />
  );
}
