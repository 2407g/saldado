"use client";

/**
 * Wizard de bienvenida de /demo: pantalla de bienvenida con los 8 fuertes de
 * Saldado, luego un paso a paso 1 a 1 que apunta a un botón/vista real, y un
 * modo "menú" (abierto desde el "?" persistente) para saltar directo a
 * cualquiera de los 8 puntos sin repetir el tour completo.
 */
import { useEffect } from "react";
import { CheckIcon, XIcon } from "@/components/Icons";
import { ONBOARDING_STEPS } from "./onboarding-data";
import type { NavId } from "./CommandSidebar";
import McpPruebaPanel from "./McpPruebaPanel";
import SaldadoAiUsos from "./SaldadoAiUsos";

export type WizardMode = "welcome" | "step" | "menu";

export default function OnboardingWizard({
  open,
  mode,
  stepIndex,
  onClose,
  onStart,
  onPrev,
  onNext,
  onJumpTo,
  onOpenMenu,
  onNavigate,
  onFinish,
}: {
  open: boolean;
  mode: WizardMode;
  stepIndex: number;
  onClose: () => void;
  onStart: () => void;
  onPrev: () => void;
  onNext: () => void;
  onJumpTo: (index: number) => void;
  onOpenMenu: () => void;
  onNavigate: (nav: NavId) => void;
  onFinish: () => void;
}) {
  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;
  const total = ONBOARDING_STEPS.length;
  const step = ONBOARDING_STEPS[Math.min(Math.max(0, stepIndex), total - 1)];
  const isLast = stepIndex >= total - 1;

  return (
    <div
      className="cc-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Guía de Saldado"
      onClick={onClose}
    >
      <div className="cc-wizard-card" onClick={(e) => e.stopPropagation()}>
        <button type="button" className="cc-modal-close" onClick={onClose} aria-label="Cerrar guía">
          <XIcon size={15} />
        </button>

        {mode === "welcome" && (
          <div className="cc-wizard-welcome">
            <div className="eyebrow" style={{ fontSize: 10 }}>Bienvenido a Saldado</div>
            <h2 className="cc-wizard-welcome-title">8 cosas que hace Saldado, de verdad, en producción</h2>
            <p className="cc-wizard-welcome-sub">
              Nada simulado: cada punto corresponde a un botón real de este tablero. Tócalos ahora o explóralos a tu ritmo.
            </p>
            <div className="cc-wizard-grid">
              {ONBOARDING_STEPS.map((s, i) => (
                <button key={s.id} type="button" className="cc-wizard-gridcard" onClick={() => onJumpTo(i)}>
                  <span className="cc-wizard-gridnum">{s.numero}</span>
                  <span className="cc-wizard-gridbadge">{s.badge}</span>
                </button>
              ))}
            </div>
            <div className="cc-wizard-footer">
              <button type="button" className="cc-wizard-btn-ghost cc-wizard-push-left" onClick={onClose}>
                Saltar tour
              </button>
              <button type="button" className="cc-wizard-btn-primary" onClick={onStart}>
                Empezar el tour
              </button>
            </div>
          </div>
        )}

        {mode === "step" && (
          <div className="cc-wizard-step">
            <div className="cc-wizard-progress">
              {ONBOARDING_STEPS.map((s, i) => (
                <span key={s.id} className={`cc-wizard-dot ${i === stepIndex ? "cc-wizard-dot-active" : ""} ${i < stepIndex ? "cc-wizard-dot-done" : ""}`} />
              ))}
            </div>
            <div className="eyebrow" style={{ fontSize: 10 }}>
              Punto {step.numero} de {total} · {step.badge}
            </div>
            <h2 className="cc-wizard-step-title">{step.title}</h2>
            {step.extra ? <SaldadoAiUsos extra={step.extra} /> : null}
            <ul className="cc-wizard-step-body">
              {step.body.map((line) => (
                <li key={line}>
                  <CheckIcon size={14} />
                  <span>{line}</span>
                </li>
              ))}
            </ul>
            {step.id === "mcp" && <McpPruebaPanel />}
            <button
              type="button"
              className="cc-wizard-btn-cta"
              onClick={() => {
                onNavigate(step.navTarget);
                onClose();
              }}
            >
              {step.ctaLabel} →
            </button>
            <div className="cc-wizard-footer">
              <button
                type="button"
                className="cc-wizard-btn-ghost cc-wizard-push-left"
                onClick={onPrev}
                disabled={stepIndex === 0}
              >
                Anterior
              </button>
              <button type="button" className="cc-wizard-btn-ghost" onClick={onOpenMenu}>
                Ver los 8 puntos
              </button>
              {isLast ? (
                <button type="button" className="cc-wizard-btn-primary" onClick={onFinish}>
                  Probar un cobro real →
                </button>
              ) : (
                <button type="button" className="cc-wizard-btn-primary" onClick={onNext}>
                  Siguiente
                </button>
              )}
            </div>
          </div>
        )}

        {mode === "menu" && (
          <div className="cc-wizard-menu">
            <div className="eyebrow" style={{ fontSize: 10 }}>Menú de ayuda</div>
            <h2 className="cc-wizard-welcome-title">¿Qué quieres entender?</h2>
            <p className="cc-wizard-welcome-sub">Elige cualquier punto; no necesitas repetir todo el tour.</p>
            <div className="cc-wizard-menu-list">
              {ONBOARDING_STEPS.map((s, i) => (
                <button key={s.id} type="button" className="cc-wizard-menu-item" onClick={() => onJumpTo(i)}>
                  <span className="cc-wizard-gridnum">{s.numero}</span>
                  <span>
                    <strong>{s.badge}</strong>
                    <small>{s.title}</small>
                  </span>
                </button>
              ))}
            </div>
            <div className="cc-wizard-footer">
              <button type="button" className="cc-wizard-btn-primary" onClick={onStart}>
                Ver el tour completo desde el inicio
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
