# Reglas Hackatón México + Checklist anti-descalificación

> Fuente: hackatonmexico.com/reglas (verificado 2026-12-07). Esta es la lista que blinda a Saldado.

## Fechas (hora CDMX)

- **10 dic 23:59** — cierre de registro (crear proyecto + vincular equipo). No se registran proyectos nuevos después.
- **12 dic 23:59** — cierre de entrega (demo pública + video + textos).
- **14 dic** — resultados.

## Requisitos obligatorios (si faltan → descalifica)

- [ ] Generar **al menos un Mensaje de Cobro CoDi** (QR, push o enlace) con el **API de pey**.
- [ ] **Reaccionar a su webhook** real (no simulado). → `app/api/webhooks/pey/[negocioId]/route.ts`.
- [ ] Correr en **ambiente productivo** (dinero real). Requiere persona física con act. empresarial o moral + CLABE validada por pey. **Trámite urgente, no garantizan tiempos.**
- [ ] Nada de integración simulada/decorativa. **Prohibido** usar `SandboxSTPProvider` o STP como sustituto del cobro.

## Zonas prohibidas (y cómo Saldado las evita)

| Prohibido | Cómo lo evitamos |
|---|---|
| Concentrar/agregar pagos de terceros | Cada negocio cobra con **su propia** cuenta/CLABE de pey. Saldado **nunca** recibe ni concentra el dinero; es software que el negocio usa para cobrar lo suyo. |
| Custodia/escrow/dispersión de terceros | No hay escrow. El dinero va directo negocio↔cliente. (Descartado el motor escrow on-chain de aurbit-acg.) |
| Cripto / blockchain / contratos (Base Sepolia) | Cero cripto. El recibo "verificable" usa hashing Merkle **en TypeScript puro** (sin cadena, sin contrato). |
| Actuar como entidad financiera / cobranza de terceros | Saldado NO es despacho de cobranza de terceros: cada negocio gestiona **su propia** cartera. |

## Clichés prohibidos (matan Originalidad) — y por qué Saldado no cae

Prohibidos: otra taquería/menú, carrito básico, apartado genérico de canchas/citas, paywall simple de PDF.
Saldado es **cobranza autónoma B2B con voz/IA + CFDI** → categoría distinta.

## Nombre

- [x] "Saldado" **no** incluye "pey" ni "CoDi". En la descripción decimos "integra CoDi vía el API de pey".

## Código previo

- [ ] Declarar qué se recicló y qué es nuevo → [COMPONENTES_PREVIOS.md](COMPONENTES_PREVIOS.md). Lo no declarado se presume nuevo; si es falso → descalifica.
- [x] La integración pey/CoDi y el webhook son **100% nuevos** para este evento.

## Entregables (antes del 12 dic)

- [ ] **Demo pública** funcional (URL sin invitación; si pide login, incluir user/pass de prueba). → `/demo` split-screen.
- [ ] **Video ≤3 min** mostrando el flujo CoDi completo en vivo.
- [ ] **Descripción ≤500 palabras** + **instrucciones de prueba ≤1000 palabras** → [RUNBOOK_DEMO.md](RUNBOOK_DEMO.md).
- [ ] **Declaración de componentes previos**.

## Rúbrica (cómo nos miden)

| Criterio | Peso | Dónde pegamos |
|---|---|---|
| Uso de CoDi / API de pey | 30% | el cobro CoDi es el único disparador de toda la cadena |
| Impacto y relevancia MX | 25% | flujo de efectivo = dolor #1 de las PyMEs; CFDI deducible |
| Ejecución técnica | 15% | motores maduros pre-integrados + idempotencia + firma |
| Experiencia y diseño | 15% | split-screen, pago en <60s, default XAXX (sin pedir RFC) |
| Originalidad | 15% | cobrador autónomo que negocia + factura solo |
