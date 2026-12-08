"use client";

/**
 * Banda inferior abierta del flujo de cobro: "Simulador de chat sin teléfono".
 */
import type { Dispatch, SetStateAction } from "react";
import { ArrowRightIcon } from "@/components/Icons";
import type { ChatItem } from "./types";

interface Props {
  assistantGreeting: string;
  initialClientReply: string;
  chatHistory: ChatItem[];
  chatLoading: boolean;
  isPagada: boolean;
  chatInput: string;
  setChatInput: Dispatch<SetStateAction<string>>;
  enviarNegociacion: (textoOverride?: string) => void;
}

export default function SimuladorChatBox({
  assistantGreeting,
  initialClientReply,
  chatHistory,
  chatLoading,
  isPagada,
  chatInput,
  setChatInput,
  enviarNegociacion,
}: Props) {
  return (
    <div className="cc-flujo-band">
      <div>
        <strong style={{ fontSize: 14 }}>Simulador de chat sin teléfono</strong>
        <div style={{ fontSize: 12, color: "var(--cc-muted)" }}>Previsualiza la conversación con el deudor</div>
      </div>

      <div className="chat-log" style={{ maxHeight: 190, marginBottom: 0 }}>
        <div className="cc-chat-asst">
          <div className="cc-chat-asst-head">Saldado · Asistente</div>
          <div className="cc-chat-asst-body">{assistantGreeting}</div>
        </div>

        {chatHistory.length === 0 ? (
          <div className="cc-msg-client">{initialClientReply}</div>
        ) : (
          chatHistory.map((m, idx) =>
            m.role === "user" ? (
              <div key={idx} className="cc-msg-client">
                {m.text}
              </div>
            ) : (
              <div key={idx} className="cc-chat-asst">
                <div className="cc-chat-asst-head">
                  Saldado · Asistente{m.badge ? ` (${m.badge})` : ""}
                </div>
                <div className="cc-chat-asst-body">{m.text}</div>
              </div>
            ),
          )
        )}

        {chatLoading && (
          <div className="cc-chat-asst" style={{ opacity: 0.9 }}>
            <div className="cc-chat-asst-head">Saldado · Asistente</div>
            <div className="cc-chat-asst-body" style={{ fontStyle: "italic" }}>
              Agente IA consultando política y redactando...
            </div>
          </div>
        )}
      </div>

      {!isPagada && (
        <div className="cc-chat-inputrow">
          <input
            placeholder="Escribe una respuesta..."
            value={chatInput}
            onChange={(e) => setChatInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void enviarNegociacion();
            }}
          />
          <button
            type="button"
            className="cc-chat-sendbtn"
            disabled={chatLoading || !chatInput.trim()}
            onClick={() => enviarNegociacion()}
          >
            <span>{chatLoading ? "…" : "Enviar"}</span>
            <ArrowRightIcon size={13} />
          </button>
        </div>
      )}
    </div>
  );
}
