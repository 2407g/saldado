"use client";

/**
 * Funciones en tarjetas tipo carrusel de Instagram (mismo método que Aurbit
 * Dispatch). La sección se queda fija mientras bajas: el scroll vertical
 * corre las tarjetas hacia la izquierda, de la primera completa a la última
 * completa, y solo entonces la página sigue bajando.
 * Con movimiento reducido: fila que se desliza con el dedo, sin fijar nada.
 * Las imágenes son cuadros del video propio de la portada (public/funciones).
 */
import type { ComponentType, ReactNode } from "react";
import { useEffect, useRef, useState } from "react";
import type { IconProps } from "@/components/IconsExtra";
import { prefersReducedMotion } from "./Motion";

export type Feat = { t: string; d: string; tag: string; img: string; Icon: ComponentType<IconProps> };

export default function FeatureCarousel({ feats, head }: { feats: readonly Feat[]; head: ReactNode }) {
  const outer = useRef<HTMLDivElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const sticky = useRef<HTMLDivElement>(null);
  const [reduced, setReduced] = useState(false);
  // Cuánto se corre la fila (px) = cuánto scroll extra dura la sección fija.
  const [distance, setDistance] = useState(0);
  const [dbg, setDbg] = useState("");

  useEffect(() => {
    setReduced(prefersReducedMotion());
  }, []);

  useEffect(() => {
    if (reduced) return;
    const box = wrap.current;
    const row = track.current;
    if (!box || !row) return;
    // Ancho real de la fila: del borde izquierdo de la primera tarjeta al
    // derecho de la última (scrollWidth falla en Safari con width:max-content).
    const measure = () => {
      const cards = row.children;
      const first = cards[0] as HTMLElement | undefined;
      const last = cards[cards.length - 1] as HTMLElement | undefined;
      if (!first || !last) return;
      const content = last.getBoundingClientRect().right - first.getBoundingClientRect().left;
      setDistance(Math.max(0, Math.ceil(content - box.getBoundingClientRect().width)));
      if (typeof window !== "undefined" && window.location.search.includes("dbg")) {
        const o = outer.current;
        setDbg(`content=${Math.round(content)} box=${Math.round(box.getBoundingClientRect().width)} n=${cards.length} w0=${Math.round(first.getBoundingClientRect().width)} outerH=${o?.offsetHeight} ih=${window.innerHeight} stickH=${sticky.current?.offsetHeight}`);
      }
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(box);
    ro.observe(row);
    for (const c of Array.from(row.children)) ro.observe(c);
    window.addEventListener("load", measure);
    return () => {
      ro.disconnect();
      window.removeEventListener("load", measure);
    };
  }, [reduced]);

  useEffect(() => {
    if (reduced) return;
    const sec = outer.current;
    const row = track.current;
    const stick = sticky.current;
    if (!sec || !row) return;

    let raf = 0;
    let running = false;
    let cur = 0;

    const frame = () => {
      const r = sec.getBoundingClientRect();
      // Se mide con el alto real de la parte fija (100svh), no con innerHeight:
      // en iPhone la barra de Safari cambia innerHeight y la cuenta no cuadraba.
      const vh = stick?.offsetHeight || window.innerHeight;
      // Scroll disponible mientras está fija; al final queda una pausa corta
      // (25% de pantalla) con la última tarjeta quieta.
      const pinned = Math.max(1, r.height - vh);
      const travel = Math.max(1, Math.min(distance, pinned - vh * 0.25));
      const p = Math.min(1, Math.max(0, -r.top / travel));
      const target = -p * distance;
      // Al salir de la parte fija la fila queda exacta en su final o su inicio.
      cur = p >= 1 || p <= 0 ? target : cur + (target - cur) * 0.24;
      if (Math.abs(target - cur) < 0.3) cur = target;
      row.style.transform = `translate3d(${cur.toFixed(1)}px, 0, 0)`;
      if (running) raf = requestAnimationFrame(frame);
    };

    const io = new IntersectionObserver(
      ([e]) => {
        if (e?.isIntersecting && !running) {
          running = true;
          raf = requestAnimationFrame(frame);
        } else if (!e?.isIntersecting) {
          running = false;
          cancelAnimationFrame(raf);
        }
      },
      { rootMargin: "100px 0px" }
    );
    io.observe(sec);
    return () => {
      running = false;
      cancelAnimationFrame(raf);
      io.disconnect();
    };
  }, [reduced, distance]);

  const total = feats.length;
  const cards = feats.map((f, i) => (
    <article key={f.t} className="lv-card">
      <div className="lv-card-media">
        <img src={f.img} alt="" loading="lazy" decoding="async" />
        <div className="lv-card-shade" aria-hidden />
        <span className="lv-card-ico" aria-hidden>
          <f.Icon size={22} />
        </span>
        <span className="lv-card-count">
          {i + 1}/{total}
        </span>
      </div>
      <div className="lv-card-body">
        <p className="lv-card-tag">{f.tag}</p>
        <h3 className="lv-card-t">{f.t}</h3>
        <p className="lv-card-d">{f.d}</p>
        <div className="lv-card-dots" aria-hidden>
          {feats.map((g, j) => (
            <span key={g.t} className={j === i ? "is-on" : undefined} />
          ))}
        </div>
      </div>
    </article>
  ));

  if (reduced) {
    return (
      <div className="lv-wrap lv-pad">
        {head}
        <div className="lv-cards-scroll">
          <div className="lv-cards-row">{cards}</div>
        </div>
      </div>
    );
  }

  return (
    <div ref={outer} className="lv-cards-outer" style={{ height: `calc(125svh + ${distance}px)` }}>
      <div ref={sticky} className="lv-cards-sticky">
        {dbg && <p style={{ position: "absolute", top: 70, left: 8, zIndex: 9, fontSize: 11, background: "#000", color: "#0f0" }}>{`DBG ${dbg} d=${distance}`}</p>}
        <div className="lv-wrap">
          {head}
          <div ref={wrap} className="lv-cards-window">
            <div ref={track} className="lv-cards-row">
              {cards}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
