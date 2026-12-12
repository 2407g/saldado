"use client";

/**
 * Portada con escena fija que avanza con el scroll (no se reproduce sola),
 * mismo método que la portada de Aurbit Dispatch: el titular sube por el
 * centro, tres bloques de texto ligero entran en espejo (izquierda, derecha,
 * izquierda), al final aparecen los botones y una niebla oscura da paso a la
 * siguiente sección. El fondo es el video de la onda dorada, recodificado con
 * un cuadro clave cada 4 cuadros para que el scroll salte sin tirones.
 * Con "reducir movimiento" todo queda quieto y visible, solo con el póster.
 */
import Link from "next/link";
import { Fragment, useEffect, useRef, useState } from "react";
import { ArrowRightIcon } from "@/components/Icons";
import { prefersReducedMotion } from "./Motion";

export type HeroChapter = { k: string; t: string; d: string };

export type HeroCopy = {
  label: string;
  title1: string;
  title2: string;
  sub: string;
  cta: string;
  cta2: string;
  proof: readonly string[];
  scroll: string;
  chapters: readonly HeroChapter[];
  endTitle: string;
};

const HERO_VIDEO = {
  desktop: "/hero/onda-escritorio.mp4",
  mobile: "/hero/onda-movil.mp4",
  poster: "/hero/onda-poster.webp",
  posterMobile: "/hero/onda-poster-movil.webp",
};

// Tramos del avance (0 a 1) para cada parte de la escena. Ninguno se encima
// con el siguiente: al bajar rápido, "02 · Cobra" y "03 · Factura" se veían
// uno sobre otro (en celular comparten lugar). Cada bloque termina de
// desvanecerse justo donde empieza a entrar el siguiente.
const INTRO_OUT: [number, number] = [0.08, 0.22];
const CHAPTERS: [number, number][] = [
  [0.22, 0.44],
  [0.44, 0.65],
  [0.65, 0.86],
];
const END_IN: [number, number] = [0.86, 0.93];
const MIST: [number, number] = [0.86, 1];
const FADE: [number, number] = [0.94, 1];

const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const range = (p: number, [a, b]: [number, number]) => clamp((p - a) / (b - a));
const ease = (x: number) => 1 - (1 - x) ** 3;

export default function HeroScroll({ t }: { t: HeroCopy }) {
  const track = useRef<HTMLElement>(null);
  const media = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const intro = useRef<HTMLDivElement>(null);
  const cue = useRef<HTMLAnchorElement>(null);
  const chapters = useRef<(HTMLDivElement | null)[]>([]);
  const end = useRef<HTMLDivElement>(null);
  const rail = useRef<HTMLSpanElement>(null);
  const fade = useRef<HTMLDivElement>(null);
  const mist = useRef<HTMLDivElement>(null);
  const [reduced, setReduced] = useState(false);
  const [videoSrc, setVideoSrc] = useState<string | null>(null);

  useEffect(() => {
    const r = prefersReducedMotion();
    setReduced(r);
    if (!r) {
      const small = window.matchMedia("(max-width: 767px)").matches;
      setVideoSrc(small ? HERO_VIDEO.mobile : HERO_VIDEO.desktop);
    }
  }, []);

  useEffect(() => {
    if (reduced) return;
    const el = track.current;
    if (!el) return;

    let raf = 0;
    let running = false;
    let cur = 0; // tiempo suavizado del video

    const frame = () => {
      const r = el.getBoundingClientRect();
      const total = el.offsetHeight - window.innerHeight;
      const p = total > 0 ? clamp(-r.top / total) : 0;

      // Fondo: el video avanza con el scroll y hay un acercamiento lento.
      const v = video.current;
      if (v && v.readyState >= 1 && Number.isFinite(v.duration)) {
        const target = p * Math.max(0, v.duration - 1 / 48);
        cur += (target - cur) * 0.22;
        if (!v.seeking && Math.abs(v.currentTime - cur) > 1 / 60) v.currentTime = cur;
      }
      if (media.current) {
        // Acercamiento leve (menos zoom = más nitidez) y sin oscurecer el video.
        const s = 1.04 - 0.04 * ease(p);
        media.current.style.transform = `scale(${s.toFixed(4)})`;
      }

      // Titular: sube y se desvanece.
      const io = ease(range(p, INTRO_OUT));
      if (intro.current) {
        intro.current.style.opacity = String(1 - io);
        intro.current.style.transform = `translate3d(0, ${(-io * 18).toFixed(2)}vh, 0)`;
        intro.current.style.visibility = io >= 1 ? "hidden" : "visible";
      }
      if (cue.current) cue.current.style.opacity = String(1 - range(p, [0, 0.05]));

      // Bloques en espejo.
      CHAPTERS.forEach((seg, i) => {
        const node = chapters.current[i];
        if (!node) return;
        const local = range(p, seg);
        const enter = ease(clamp(local / 0.25));
        const leave = ease(clamp((local - 0.82) / 0.18));
        const side = i % 2 === 0 ? -1 : 1;
        const o = enter * (1 - leave);
        node.style.opacity = o.toFixed(3);
        node.style.transform = `translate3d(${((1 - enter) * side * 6).toFixed(2)}vw, ${(-leave * 8).toFixed(2)}vh, 0)`;
        node.style.visibility = o <= 0.001 ? "hidden" : "visible";
      });

      // Cierre con los botones.
      const e = ease(range(p, END_IN));
      if (end.current) {
        end.current.style.opacity = e.toFixed(3);
        end.current.style.transform = `translate3d(0, ${((1 - e) * 6).toFixed(2)}vh, 0)`;
        end.current.style.visibility = e <= 0.001 ? "hidden" : "visible";
      }
      const m = ease(range(p, MIST));
      if (mist.current) {
        mist.current.style.opacity = m.toFixed(3);
        mist.current.style.transform = `translate3d(0, ${((1 - m) * 28).toFixed(2)}vh, 0)`;
      }
      if (fade.current) fade.current.style.opacity = String(range(p, FADE));
      if (rail.current) rail.current.style.transform = `scaleY(${p.toFixed(4)})`;

      if (running) raf = requestAnimationFrame(frame);
    };

    const start = () => {
      if (running) return;
      running = true;
      raf = requestAnimationFrame(frame);
    };
    const stop = () => {
      running = false;
      cancelAnimationFrame(raf);
    };

    const obs = new IntersectionObserver(([entry]) => (entry?.isIntersecting ? start() : stop()), {
      rootMargin: "100px 0px",
    });
    obs.observe(el);
    frame();

    // Safari en iPhone a veces no pinta cuadros hasta un primer toque.
    const unlock = () => {
      const v = video.current;
      if (!v) return;
      v.play()
        .then(() => v.pause())
        .catch(() => {});
    };
    window.addEventListener("touchstart", unlock, { once: true, passive: true });

    return () => {
      stop();
      obs.disconnect();
      window.removeEventListener("touchstart", unlock);
    };
  }, [reduced]);

  const n1 = t.title1.split(" ").length;

  const buttons = (
    <div className="lv-hero-ctas">
      <Link className="lv-btn lv-btn-light lv-btn-lg" href="/demo">
        {t.cta}
        <ArrowRightIcon size={16} />
      </Link>
      <a className="lv-btn lv-btn-glass lv-btn-lg" href="#cobros-reales">
        {t.cta2}
      </a>
    </div>
  );

  const proof = (
    <ul className="lv-proof">
      {t.proof.map((p) => (
        <li key={p}>
          <span className="lv-proof-dot" aria-hidden />
          {p}
        </li>
      ))}
    </ul>
  );

  const backdrop = (
    <div aria-hidden className="lv-hero-bg">
      <div ref={media} className="lv-hero-media" style={{ transform: reduced ? "scale(1)" : "scale(1.04)" }}>
        <picture>
          <source media="(max-width: 767px)" srcSet={HERO_VIDEO.posterMobile} />
          <img src={HERO_VIDEO.poster} alt="" fetchPriority="high" decoding="async" />
        </picture>
        {videoSrc && (
          <video
            ref={video}
            src={videoSrc}
            poster={videoSrc === HERO_VIDEO.mobile ? HERO_VIDEO.posterMobile : HERO_VIDEO.poster}
            muted
            playsInline
            preload="auto"
            disablePictureInPicture
            tabIndex={-1}
          />
        )}
      </div>
      {/* Velos: viñeta para leer el texto y sombra arriba para la barra. */}
      <div className="lv-hero-top" />
    </div>
  );

  // Sin movimiento: una portada normal, con los bloques en fila debajo.
  if (reduced) {
    return (
      <section data-hero className="lv-hero-static">
        {backdrop}
        <div className="lv-hero-static-inner">
          <h1 className="lv-h1">
            {t.title1} <span className="lv-h1-soft">{t.title2}</span>
          </h1>
          <p className="lv-hero-sub">{t.sub}</p>
          <div style={{ marginTop: 36 }}>{buttons}</div>
          <div style={{ marginTop: 30 }}>{proof}</div>
        </div>
        <div className="lv-hero-static-grid">
          {t.chapters.map((c) => (
            <Chapter key={c.k} c={c} />
          ))}
        </div>
      </section>
    );
  }

  return (
    <section ref={track} data-hero aria-label={t.label} className="lv-hero-track">
      <div className="lv-hero-stage">
        {backdrop}

        {/* Barra de avance */}
        <span aria-hidden className="lv-rail">
          <span ref={rail} className="lv-rail-fill" style={{ transform: "scaleY(0)" }} />
        </span>

        {/* Titular */}
        <div ref={intro} className="lv-hero-intro">
          <h1 className="lv-h1">
            <Split text={t.title1} from={1} />{" "}
            <span className="lv-h1-soft">
              <Split text={t.title2} from={1 + n1} shine />
            </span>
          </h1>
          <p className="lv-hero-sub word-in" style={{ "--i": 4 + n1 } as React.CSSProperties}>
            {t.sub}
          </p>
          {/* Botón para probar desde la primera pantalla, sin esperar al final del scroll */}
          <div className="lv-hero-intro-ctas word-in" style={{ "--i": 6 + n1 } as React.CSSProperties}>
            {buttons}
          </div>
        </div>

        {/* Bloques en espejo */}
        {t.chapters.map((c, i) => (
          <div
            key={c.k}
            ref={(n) => {
              chapters.current[i] = n;
            }}
            className={`lv-chapter-slot ${i % 2 === 0 ? "is-left" : "is-right"}`}
            style={{ opacity: 0, visibility: "hidden" }}
          >
            <Chapter c={c} bare />
          </div>
        ))}

        {/* Niebla del final */}
        <div ref={mist} aria-hidden className="lv-mist" style={{ opacity: 0 }} />

        {/* Cierre */}
        <div ref={end} className="lv-hero-end" style={{ opacity: 0, visibility: "hidden" }}>
          <p className="lv-end-title">{t.endTitle}</p>
          <div style={{ marginTop: 36 }}>{buttons}</div>
          <div style={{ marginTop: 30 }}>{proof}</div>
        </div>

        {/* Paso suave a la siguiente sección */}
        <div ref={fade} aria-hidden className="lv-hero-fade" style={{ opacity: 0 }} />

        <a ref={cue} href="#como" className="lv-cue">
          <span className="word-in" style={{ "--i": 8 + n1 } as React.CSSProperties}>
            {t.scroll}
            <span className="lv-cue-arrow" aria-hidden>
              ↓
            </span>
          </span>
        </a>
      </div>
    </section>
  );
}

function Chapter({ c, bare = false }: { c: HeroChapter; bare?: boolean }) {
  // Sobre el video: texto suelto con una línea dorada, sin caja, para que tape
  // poco. En la portada sin movimiento: tarjeta normal.
  return (
    <div className={bare ? "lv-chapter" : "lv-chapter-card"}>
      <p className="lv-chapter-k">{c.k}</p>
      <h2 className="lv-chapter-t">{c.t}</h2>
      <p className="lv-chapter-d">{c.d}</p>
    </div>
  );
}

function Split({ text, from, shine = false }: { text: string; from: number; shine?: boolean }) {
  const words = text.split(" ");
  return (
    <>
      {words.map((w, i) => (
        <Fragment key={`${w}-${i}`}>
          <span className={`word-in lv-word ${shine ? "text-shine" : ""}`} style={{ "--i": from + i } as React.CSSProperties}>
            {w}
          </span>
          {i < words.length - 1 ? " " : null}
        </Fragment>
      ))}
    </>
  );
}
