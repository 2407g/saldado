"use client";

/**
 * "Cómo funciona": cuatro pasos en fila que entran escalonados con
 * framer-motion al aparecer en pantalla, unidos por una línea dorada que se
 * dibuja con el scroll (data-line-draw, la maneja Motion.tsx con GSAP).
 * framer-motion respeta solo "reducir movimiento" con useReducedMotion.
 */
import { motion, useReducedMotion } from "framer-motion";
import type { ComponentType } from "react";
import type { IconProps } from "@/components/IconsExtra";

export type Step = { n: string; t: string; d: string; tag: string; Icon: ComponentType<IconProps> };

export default function ProcessSteps({ steps }: { steps: readonly Step[] }) {
  const reduce = useReducedMotion();
  return (
    <div className="lv-steps">
      <span className="lv-steps-line" data-line-draw aria-hidden />
      {steps.map(({ n, t, d, tag, Icon }, i) => (
        <motion.div
          key={n}
          className="lv-step"
          initial={reduce ? false : { opacity: 0, y: 36, filter: "blur(8px)" }}
          whileInView={{ opacity: 1, y: 0, filter: "blur(0px)" }}
          viewport={{ once: true, margin: "-12% 0px" }}
          transition={{ duration: 0.8, delay: i * 0.12, ease: [0.16, 1, 0.3, 1] }}
        >
          <div className="lv-step-top">
            <span className="lv-step-ico">
              <Icon size={18} />
            </span>
            <span className="lv-step-n">{n}</span>
          </div>
          <p className="lv-step-tag">{tag}</p>
          <h3 className="lv-step-t">{t}</h3>
          <p className="lv-step-d">{d}</p>
        </motion.div>
      ))}
    </div>
  );
}
