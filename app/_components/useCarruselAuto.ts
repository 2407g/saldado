"use client";

/**
 * Carrusel que avanza solo en computadora (mouse o trackpad):
 * - Sin el cursor encima, recorre las tarjetas despacio, de ida y vuelta.
 * - Con el cursor encima se detiene.
 * - Si el cursor se va hacia la orilla derecha o izquierda del carrusel,
 *   avanza hacia ese lado, más rápido mientras más cerca de la orilla.
 * En celular y con "reducir movimiento" no hace nada (queda el deslizamiento normal).
 */
import type { RefObject } from "react";
import { useEffect } from "react";

const AUTO_PX_S = 38; // velocidad sola (px por segundo)
const HOVER_MAX_PX_S = 520; // velocidad máxima siguiendo al cursor
const DEAD_ZONE = 0.3; // centro (30% a cada lado del medio) donde se queda quieto

export function useCarruselAuto(
  trackRef: RefObject<HTMLElement | null>,
  wrapRef: RefObject<HTMLElement | null>,
  active: boolean
) {
  useEffect(() => {
    if (!active) return;
    const track = trackRef.current;
    const wrap = wrapRef.current ?? track;
    if (!track || !wrap) return;
    if (typeof window === "undefined" || !window.matchMedia) return;
    const fine = window.matchMedia("(hover: hover) and (pointer: fine)");
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (!fine.matches || reduce.matches) return;

    let raf = 0;
    let last = 0;
    let visible = false;
    let hovering = false;
    let hoverX = 0.5; // posición del cursor dentro del carrusel (0 izquierda, 1 derecha)
    let dir = 1; // sentido del recorrido solo
    let pos = track.scrollLeft;
    let resumeAt = 0; // tras usar las flechas o la rueda, espera antes de seguir solo

    track.classList.add("is-auto");

    const loop = (t: number) => {
      const dt = last ? Math.min(0.05, (t - last) / 1000) : 0;
      last = t;
      const max = track.scrollWidth - track.clientWidth;
      // Si alguien movió el carrusel (flechas, rueda, arrastre) seguimos desde ahí.
      if (Math.abs(track.scrollLeft - pos) > 2) pos = track.scrollLeft;

      let v = 0;
      if (hovering) {
        const off = hoverX - 0.5;
        const edge = Math.max(0, Math.abs(off) - DEAD_ZONE / 2) / (0.5 - DEAD_ZONE / 2);
        v = Math.sign(off) * HOVER_MAX_PX_S * edge * edge;
      } else if (t >= resumeAt) {
        if (pos >= max - 1) dir = -1;
        else if (pos <= 1) dir = 1;
        v = dir * AUTO_PX_S;
      }

      if (v !== 0 && max > 0) {
        pos = Math.min(max, Math.max(0, pos + v * dt));
        track.scrollLeft = pos;
      }
      if (visible) raf = requestAnimationFrame(loop);
    };

    const start = () => {
      if (raf) return;
      last = 0;
      raf = requestAnimationFrame(loop);
    };
    const stop = () => {
      cancelAnimationFrame(raf);
      raf = 0;
    };

    const io = new IntersectionObserver(([e]) => {
      visible = !!e?.isIntersecting;
      if (visible) start();
      else stop();
    });
    io.observe(track);

    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      const r = track.getBoundingClientRect();
      hovering = true;
      hoverX = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    };
    const onLeave = () => {
      hovering = false;
      resumeAt = performance.now() + 600;
    };
    const pause = () => {
      resumeAt = performance.now() + 2500;
    };
    wrap.addEventListener("pointermove", onMove);
    wrap.addEventListener("pointerleave", onLeave);
    track.addEventListener("wheel", pause, { passive: true });
    wrap.addEventListener("click", pause);

    return () => {
      stop();
      io.disconnect();
      wrap.removeEventListener("pointermove", onMove);
      wrap.removeEventListener("pointerleave", onLeave);
      track.removeEventListener("wheel", pause);
      wrap.removeEventListener("click", pause);
      track.classList.remove("is-auto");
    };
  }, [trackRef, wrapRef, active]);
}
