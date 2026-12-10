"use client";

/**
 * "Modo Jurado": línea de tiempo compacta de los hitos reales de un cobro
 * CoDi, montada dentro del flujo de "Cóbrame" para que un juez vea la prueba
 * sin cambiar de pantalla. Puramente presentacional (el estado se deriva en
 * el componente padre a partir de datos que ya existen).
 */
import { CheckIcon, SearchIcon } from "@/components/Icons";

export interface JudgeStageState {
  id: string;
  label: string;
  done: boolean;
}

export default function JudgeModeTimeline({
  stages,
  onOpenAudit,
}: {
  stages: JudgeStageState[];
  onOpenAudit: () => void;
}) {
  return (
    <div className="cc-judge-timeline">
      <div className="cc-judge-steps">
        {stages.map((s, i) => (
          <div key={s.id} className={`cc-judge-step ${s.done ? "cc-judge-step-done" : ""}`}>
            <span className="cc-judge-step-dot">{s.done ? <CheckIcon size={10} /> : i + 1}</span>
            <span className="cc-judge-step-label">{s.label}</span>
          </div>
        ))}
      </div>
      <button type="button" className="cc-judge-audit-btn" onClick={onOpenAudit}>
        <SearchIcon size={11} />
        Ver auditoría técnica
      </button>
    </div>
  );
}
