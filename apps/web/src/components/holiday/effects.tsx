import { useEffect, useRef } from "react";

function snowfall(width: number, height: number) {
  const count = Math.min(175, Math.round((width * height) / 6800));
  const flakes = Array.from({ length: count }, () => ({
    x: Math.random() * (width + 40),
    y: Math.random() * height,
    depth: Math.random(),
  }));
  return (ctx: CanvasRenderingContext2D, time: number) => {
    ctx.fillStyle = "#eef5ff";
    for (const { x, y, depth } of flakes) {
      const wind = time * (4 + 7 * depth) + 10 * Math.sin(time * 0.65 + y);
      ctx.globalAlpha = 0.3 + depth * 0.52;
      ctx.beginPath();
      ctx.arc(
        ((x + wind) % (width + 40)) - 20,
        (y + time * (12 + 30 * depth)) % height,
        0.55 + 1.15 * depth,
        0,
        Math.PI * 2,
      );
      ctx.fill();
    }
  };
}

function fireworks(width: number, height: number) {
  const bursts = [
    { x: 0.65, y: 0.38, delay: 0.2, color: "#ffcf76" },
    { x: 0.28, y: 0.55, delay: 0.85, color: "#beb1ff" },
    { x: 0.52, y: 0.49, delay: 1.55, color: "#ff9898" },
    { x: 0.78, y: 0.32, delay: 2, color: "#ffdf96" },
  ];
  const radius = Math.min(145, width * 0.22, height * 0.19);
  const sparks = Array.from({ length: 80 }, (_, i) => {
    const angle = (Math.PI * 2 * i) / 80;
    const distance = radius * (0.45 + Math.random() * 0.55);
    return { dx: Math.cos(angle) * distance, dy: Math.sin(angle) * distance };
  });
  return (ctx: CanvasRenderingContext2D, time: number) => {
    ctx.lineWidth = 2;
    ctx.lineCap = "round";
    for (const { x, y, delay, color } of bursts) {
      const age = (time - delay) / 1.6;
      if (age < 0 || age > 1) continue;
      ctx.strokeStyle = color;
      ctx.globalAlpha = 1 - age ** 2;
      ctx.beginPath();
      const head = 1 - (1 - age) ** 3;
      const tail = Math.max(0, head - 0.12 * (1 - age));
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
    let frame: number;
    let draw: ReturnType<typeof snowfall>;
    let last = 0;
    const start = performance.now();
    function resize() {
      if (!canvas || !ctx) return;
      const { clientWidth: width, clientHeight: height } = canvas;
      const ratio = Math.min(1.5, window.devicePixelRatio);
      canvas.width = width * ratio;
      canvas.height = height * ratio;
      ctx.scale(ratio, ratio);
      draw = (kind === "snow" ? snowfall : fireworks)(width, height);
    }
    function tick(now: number) {
      if (!canvas || !ctx) return;
      const elapsed = (now - start) / 1000;
      if (now - last >= 1000 / 30) {
        last = now;
        ctx.clearRect(0, 0, canvas.clientWidth, canvas.clientHeight);
        draw(ctx, elapsed);
        if (kind === "fireworks" && elapsed >= 3.6) return;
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
