"use client";

/**
 * Video ambiental del hero que respeta `prefers-reduced-motion` y se pausa
 * automáticamente cuando sale del viewport mediante `IntersectionObserver`.
 */
import { useEffect, useRef } from "react";

export default function HeroVideo() {
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduceMotion) {
      video.pause();
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        if (!entry.isIntersecting) {
          video.pause();
        } else {
          void video.play().catch(() => undefined);
        }
      },
      { threshold: 0.1 }
    );

    observer.observe(video);
    return () => observer.disconnect();
  }, []);

  return (
    <video ref={videoRef} autoPlay muted loop playsInline preload="metadata" poster="/hero-saldado.jpg?v=2">
      <source src="/video-hero.mp4" type="video/mp4" />
    </video>
  );
}
