"use client";

/**
 * Capa de movimiento de la portada: scroll suave (Lenis) y apariciones con
 * GSAP ScrollTrigger. Mismo método que la portada de Aurbit Dispatch.
 * Con "reducir movimiento" no se activa nada y todo queda visible.
 * También decide cuándo la barra superior deja de ser transparente: sobre la
 * portada con video se queda transparente; después se vuelve sólida.
 */
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import Lenis from "lenis";
import { useEffect } from "react";

let registered = false;
export function ensureGsap() {
  if (!registered && typeof window !== "undefined") {
    gsap.registerPlugin(ScrollTrigger);
    registered = true;
  }
  return { gsap, ScrollTrigger };
}

export function prefersReducedMotion() {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export default function MotionLayer() {
  useEffect(() => {
    // La barra superior se sincroniza siempre (también sin movimiento).
    const nav = document.querySelector<HTMLElement>("[data-nav]");
    const hero = document.querySelector<HTMLElement>("[data-hero]");
    // Se calcula con la posición real de la portada en cada scroll, así no se
    // desfasa cuando otra sección cambia la altura de la página.
    const syncNav = () => {
      if (!nav) return;
      const solid = hero ? hero.getBoundingClientRect().bottom <= 72 : window.scrollY > 24;
      nav.toggleAttribute("data-solid", solid);
    };
    syncNav();
    window.addEventListener("scroll", syncNav, { passive: true });
    window.addEventListener("resize", syncNav);

    if (prefersReducedMotion()) {
      return () => {
        window.removeEventListener("scroll", syncNav);
        window.removeEventListener("resize", syncNav);
      };
    }

    ensureGsap();
    const lenis = new Lenis({
      duration: 1.1,
      easing: (t) => Math.min(1, 1.001 - 2 ** (-10 * t)),
      anchors: { offset: -72 },
      autoRaf: false,
    });
    lenis.on("scroll", ScrollTrigger.update);
    const tick = (time: number) => lenis.raf(time * 1000);
    gsap.ticker.add(tick);
    gsap.ticker.lagSmoothing(0);

    // Apariciones: cualquier elemento con data-reveal entra subiendo.
    const els = gsap.utils.toArray<HTMLElement>("[data-reveal]");
    gsap.set(els, { autoAlpha: 0, y: 28 });
    const batch = ScrollTrigger.batch(els, {
      start: "top 88%",
      once: true,
      onEnter: (b) =>
        gsap.to(b, { autoAlpha: 1, y: 0, duration: 0.9, ease: "power3.out", stagger: 0.08, overwrite: true }),
    });

    // Títulos: cada palabra se enciende mientras el título sube por la pantalla.
    const heads = gsap.utils.toArray<HTMLElement>("[data-scrub]");
    const scrubs = heads.map((h) =>
      gsap.fromTo(
        h.querySelectorAll(".sw"),
        { opacity: 0.18 },
        {
          opacity: 1,
          ease: "none",
          stagger: 0.1,
          scrollTrigger: { trigger: h, start: "top 88%", end: "top 50%", scrub: true },
        }
      )
    );

    // Línea dorada que une los pasos: se dibuja con el scroll.
    const lines = gsap.utils.toArray<HTMLElement>("[data-line-draw]").map((el) =>
      gsap.fromTo(
        el,
        { scaleX: 0 },
        { scaleX: 1, ease: "none", scrollTrigger: { trigger: el, start: "top 80%", end: "top 40%", scrub: true } }
      )
    );

    // Recalcular cuando cambie la altura de la página (carrusel fijo, cobros
    // que llegan del servidor) para que nada quede desfasado.
    let pending = 0;
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(pending);
      pending = requestAnimationFrame(() => ScrollTrigger.refresh());
    });
    ro.observe(document.body);

    return () => {
      ro.disconnect();
      cancelAnimationFrame(pending);
      for (const a of [...scrubs, ...lines]) {
        a.scrollTrigger?.kill();
        a.kill();
      }
      for (const t of batch) t.kill();
      gsap.ticker.remove(tick);
      lenis.destroy();
      gsap.set(els, { clearProps: "all" });
      window.removeEventListener("scroll", syncNav);
      window.removeEventListener("resize", syncNav);
    };
  }, []);

  return null;
}
