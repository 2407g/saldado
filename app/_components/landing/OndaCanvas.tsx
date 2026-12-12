"use client";

/**
 * Fondo de la portada dibujado en código (canvas 2D), en lugar del video.
 * Recrea la onda dorada de hilos que se cruzan, las franjas verdes de luz,
 * los paneles de vidrio y las chispas. Como se dibuja al tamaño real de la
 * pantalla (con la densidad de píxeles del equipo, hasta 2x), se ve nítido
 * en cualquier resolución y no descarga megas de video.
 *
 * `progress` (0 a 1) es el avance del scroll de la portada: la onda crece,
 * las franjas brillan más y aparecen más chispas. Además respira despacio
 * con el tiempo. Con "reducir movimiento" se dibuja un solo cuadro quieto.
 * Solo anima mientras se ve en pantalla.
 */
import { useEffect, useRef, type MutableRefObject } from "react";

type Spark = { a: number; r: number; s: number; ph: number; sp: number; green: boolean; gate: number };

const GOLD = "244, 196, 80";
const GOLD_HI = "255, 236, 178";
const GREEN = "38, 222, 140";
const GREEN_HI = "190, 255, 220";

// Generador con semilla: las chispas quedan siempre en el mismo lugar.
function seeded(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let x = s;
    x = Math.imul(x ^ (x >>> 15), x | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

function makeSparks(n: number): Spark[] {
  const rnd = seeded(7);
  return Array.from({ length: n }, () => ({
    a: rnd() * Math.PI * 2,
    r: 0.06 + rnd() * 0.5,
    s: 0.6 + rnd() * 1.4,
    ph: rnd() * Math.PI * 2,
    sp: 0.6 + rnd() * 1.8,
    green: rnd() < 0.28,
    gate: rnd(),
  }));
}

const ease = (x: number) => 1 - (1 - x) ** 3;

export default function OndaCanvas({
  progress,
  reduced,
}: {
  progress: MutableRefObject<number>;
  reduced: boolean;
}) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;

    let W = 0;
    let H = 0;
    let dpr = 1;
    let small = false;
    let sparks: Spark[] = [];
    let raf = 0;
    let running = false;
    let p = reduced ? 0.55 : progress.current;
    const t0 = performance.now();

    const resize = () => {
      const box = canvas.getBoundingClientRect();
      W = Math.max(1, box.width);
      H = Math.max(1, box.height);
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      small = W < 768;
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
      sparks = makeSparks(small ? 80 : 150);
      if (!running) draw(reduced ? 2.4 : (performance.now() - t0) / 1000);
    };

    const background = () => {
      ctx.globalCompositeOperation = "source-over";
      ctx.fillStyle = "#0b0c0e";
      ctx.fillRect(0, 0, W, H);
      const g = ctx.createRadialGradient(W * 0.55, H * 0.45, 0, W * 0.55, H * 0.45, Math.max(W, H) * 0.7);
      g.addColorStop(0, "rgba(34, 38, 46, 0.55)");
      g.addColorStop(1, "rgba(11, 12, 14, 0)");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    };

    // Paneles de vidrio oscuros detrás de la onda (se mueven poco con el scroll).
    const panels = (ep: number) => {
      ctx.globalCompositeOperation = "source-over";
      const shift = -24 * ep;
      const list = small
        ? [
            [0.58, 0.3, 0.16, 0.42],
            [0.76, 0.24, 0.18, 0.52],
          ]
        : [
            [0.52, 0.2, 0.045, 0.58],
            [0.575, 0.16, 0.05, 0.66],
            [0.635, 0.12, 0.055, 0.74],
            [0.7, 0.08, 0.06, 0.82],
          ];
      for (const [x, y, w, h] of list) {
        const px = W * x + shift;
        const g = ctx.createLinearGradient(px, 0, px + W * w, 0);
        g.addColorStop(0, "rgba(255, 255, 255, 0.028)");
        g.addColorStop(1, "rgba(255, 255, 255, 0.006)");
        ctx.fillStyle = g;
        const edge = ctx.createLinearGradient(0, H * y, 0, H * (y + h));
        edge.addColorStop(0, "rgba(255, 255, 255, 0.14)");
        edge.addColorStop(0.5, "rgba(255, 255, 255, 0.03)");
        edge.addColorStop(1, "rgba(255, 255, 255, 0.07)");
        ctx.strokeStyle = edge;
        ctx.lineWidth = 1;
        ctx.beginPath();
        if (typeof ctx.roundRect === "function") ctx.roundRect(px, H * y, W * w, H * h, 10);
        else ctx.rect(px, H * y, W * w, H * h);
        ctx.fill();
        ctx.stroke();
      }
    };

    // Franjas verdes en diagonal con un pulso de luz que baja.
    const streaks = (t: number, ep: number) => {
      ctx.globalCompositeOperation = "lighter";
      const glow = 0.75 + 0.25 * ep;
      const offs = small ? [0, 0.07, 0.15] : [0, 0.035, 0.08];
      offs.forEach((k, i) => {
        const x1 = W * ((small ? 0.74 : 0.66) + k);
        const x2 = W * ((small ? 1.02 : 0.98) + k);
        const y1 = -H * 0.05;
        const y2 = H * 1.05;
        const pulse = (t * 0.18 + i * 0.31) % 1;
        const g = ctx.createLinearGradient(x1, y1, x2, y2);
        g.addColorStop(0, `rgba(${GREEN}, 0.05)`);
        g.addColorStop(Math.max(0, pulse - 0.18), `rgba(${GREEN}, 0.35)`);
        g.addColorStop(pulse, `rgba(${GREEN_HI}, 1)`);
        g.addColorStop(Math.min(1, pulse + 0.18), `rgba(${GREEN}, 0.35)`);
        g.addColorStop(1, `rgba(${GREEN}, 0.08)`);
        ctx.strokeStyle = g;
        const passes: [number, number][] = [
          [70, 0.05],
          [30, 0.1],
          [12, 0.28],
          [4, 0.7],
          [1.6, 1],
        ];
        for (const [w, a] of passes) {
          ctx.globalAlpha = Math.min(1, a * glow * (i === 1 ? 1.1 : 0.75));
          ctx.lineWidth = w;
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.lineTo(x2, y2);
          ctx.stroke();
        }
      });
      ctx.globalAlpha = 1;
    };

    // Onda: hilos que forman lóbulos y se cruzan en los nodos.
    const wave = (t: number, ep: number) => {
      ctx.globalCompositeOperation = "lighter";
      const cy = H * 0.5;
      const xa = small ? -W * 0.08 : W * 0.06;
      const xb = small ? W * 1.08 : W * 0.86;
      const span = xb - xa;
      const breath = 1 + 0.06 * Math.sin(t * 1.3);
      const base = small ? Math.min(H * 0.2, W * 0.4) : H * 0.2;
      const amp = base * (0.6 + 0.4 * ep) * breath;
      const lobes = 4.2 + 1.6 * ep;
      const shift = 0.35 * Math.sin(t * 0.35) + ep * 1.4;
      const n = small ? 15 : 19;
      const step = small ? 3 : 4;

      // Línea del eje: dorada a la izquierda y verde hacia las franjas.
      const axis = ctx.createLinearGradient(0, 0, W, 0);
      axis.addColorStop(0, `rgba(${GOLD}, 0)`);
      axis.addColorStop(0.2, `rgba(${GOLD_HI}, 0.9)`);
      axis.addColorStop(0.72, `rgba(${GOLD_HI}, 0.9)`);
      axis.addColorStop(0.82, `rgba(${GREEN_HI}, 0.9)`);
      axis.addColorStop(1, `rgba(${GREEN}, 0.4)`);
      ctx.strokeStyle = axis;
      for (const [w, a] of [
        [14, 0.1],
        [4, 0.3],
        [1.2, 0.9],
      ] as [number, number][]) {
        ctx.globalAlpha = a;
        ctx.lineWidth = w;
        ctx.beginPath();
        ctx.moveTo(0, cy);
        ctx.lineTo(W, cy);
        ctx.stroke();
      }

      // Halo cálido detrás de la onda.
      const hx = xa + span * 0.5;
      const halo = ctx.createRadialGradient(hx, cy, 0, hx, cy, span * 0.45);
      halo.addColorStop(0, `rgba(${GOLD}, ${(0.16 + 0.1 * ep).toFixed(3)})`);
      halo.addColorStop(1, `rgba(${GOLD}, 0)`);
      ctx.globalAlpha = 1;
      ctx.fillStyle = halo;
      ctx.save();
      ctx.translate(hx, cy);
      ctx.scale(1, 0.35);
      ctx.translate(-hx, -cy);
      ctx.fillRect(xa, cy - span * 0.5, span, span);
      ctx.restore();

      // Los hilos se desvanecen en las puntas, sin cortes.
      const fadeGold = (rgb: string) => {
        const g = ctx.createLinearGradient(xa, 0, xb, 0);
        g.addColorStop(0, `rgba(${rgb}, 0)`);
        g.addColorStop(0.14, `rgba(${rgb}, 1)`);
        g.addColorStop(0.86, `rgba(${rgb}, 1)`);
        g.addColorStop(1, `rgba(${rgb}, 0)`);
        return g;
      };
      const glowStroke = fadeGold(GOLD);
      const coreStroke = fadeGold(GOLD_HI);

      for (let j = 0; j < n; j++) {
        const f = -1 + (2 * j) / (n - 1);
        const twist = 0.05 * f;
        const alpha = 0.4 + 0.45 * Math.abs(f);
        ctx.beginPath();
        for (let x = Math.max(0, xa); x <= Math.min(W, xb); x += step) {
          const u = (x - xa) / span;
          const bell = Math.sin(Math.PI * u) ** 1.5;
          const env = bell * (0.6 + 0.4 * Math.sin(Math.PI * 2 * (u * 1.25 + 0.06 * t) + ep));
          const y = cy + f * amp * env * Math.sin(Math.PI * lobes * u + shift + twist);
          if (x === Math.max(0, xa)) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = glowStroke;
        ctx.globalAlpha = 0.11 * alpha;
        ctx.lineWidth = 7;
        ctx.stroke();
        ctx.strokeStyle = coreStroke;
        ctx.globalAlpha = 0.9 * alpha;
        ctx.lineWidth = small ? 0.9 : 1.1;
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    };

    // Chispas doradas y verdes que se abren desde el centro con el scroll.
    const sparkle = (t: number, ep: number) => {
      ctx.globalCompositeOperation = "lighter";
      const cx = small ? W * 0.5 : W * 0.48;
      const cy = H * 0.5;
      const reach = Math.max(W, H) * (0.35 + 0.75 * ep);
      const shown = 0.22 + 0.78 * ep;
      for (const k of sparks) {
        if (k.gate > shown) continue;
        const r = k.r * reach;
        const x = cx + Math.cos(k.a) * r + Math.sin(t * 0.5 + k.ph) * 6;
        const y = cy + Math.sin(k.a) * r * 0.55 + Math.cos(t * 0.4 + k.ph) * 5;
        const tw = 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(t * k.sp + k.ph));
        const col = k.green ? GREEN : GOLD;
        ctx.fillStyle = `rgba(${col}, ${(0.14 * tw).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(x, y, k.s * 3.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = `rgba(${k.green ? GREEN_HI : GOLD_HI}, ${(0.95 * tw).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(x, y, k.s, 0, Math.PI * 2);
        ctx.fill();
      }
    };

    function draw(t: number) {
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const ep = ease(Math.min(1, Math.max(0, p)));
      background();
      panels(ep);
      streaks(t, ep);
      wave(t, ep);
      sparkle(t, ep);
      ctx.globalCompositeOperation = "source-over";
    }

    const loop = () => {
      p += (progress.current - p) * 0.12;
      draw((performance.now() - t0) / 1000);
      if (running) raf = requestAnimationFrame(loop);
    };
    const start = () => {
      if (running || reduced || document.hidden) return;
      running = true;
      raf = requestAnimationFrame(loop);
    };
    const stop = () => {
      running = false;
      cancelAnimationFrame(raf);
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);
    let visible = false;
    const io = new IntersectionObserver(([e]) => {
      visible = !!e?.isIntersecting;
      if (visible) start();
      else stop();
    });
    io.observe(canvas);
    const onVis = () => (document.hidden ? stop() : visible && start());
    document.addEventListener("visibilitychange", onVis);

    return () => {
      stop();
      ro.disconnect();
      io.disconnect();
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [progress, reduced]);

  return <canvas ref={ref} className="lv-onda" aria-hidden />;
}
