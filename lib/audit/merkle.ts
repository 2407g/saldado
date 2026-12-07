/**
 * Recibo verificable mediante árbol de Merkle en TypeScript puro (sin blockchain).
 *
 * Calcula un root SHA-256 determinista a partir de los 4 campos críticos de
 * liquidación: cuenta_id, monto_centavos (entero), pey_transaction_id y uuid_cfdi.
 * Cualquier alteración en un centavo, referencia o folio fiscal cambia el root.
 */
import crypto from "node:crypto";

export interface ReceiptMerkleInput {
  cuentaId: string;
  montoCentavos: number;
  peyTransactionId: string;
  uuidCfdi: string | null;
}

export interface ReceiptMerkleProof {
  root: string;
  leaves: Array<{ label: string; hash: string }>;
  algorithm: "SHA-256-MERKLE-TS";
}

function sha256Hex(value: string): string {
  return crypto.createHash("sha256").update(value, "utf8").digest("hex");
}

function hashPair(left: string, right: string): string {
  return sha256Hex(`${left}:${right}`);
}

/** Calcula las hojas canónicas y el Merkle root del recibo de pago. */
export function computeReceiptMerkle(input: ReceiptMerkleInput): ReceiptMerkleProof {
  const monto = Math.max(0, Math.floor(input.montoCentavos));
  const tx = input.peyTransactionId.trim() || "SIN_TX";
  const cfdi = input.uuidCfdi?.trim() || "PENDIENTE";

  const canonical = [
    { label: "cuenta_id", raw: `cuenta_id:${input.cuentaId}` },
    { label: "monto_centavos", raw: `monto_centavos:${monto}` },
    { label: "pey_transaction_id", raw: `pey_transaction_id:${tx}` },
    { label: "uuid_cfdi", raw: `uuid_cfdi:${cfdi}` },
  ];

  const leaves = canonical.map((item) => ({
    label: item.label,
    hash: sha256Hex(item.raw),
  }));

  // Árbol binario de 4 hojas → 2 nodos intermedios → 1 raíz.
  const n01 = hashPair(leaves[0].hash, leaves[1].hash);
  const n23 = hashPair(leaves[2].hash, leaves[3].hash);
  const root = hashPair(n01, n23);

  return {
    root,
    leaves,
    algorithm: "SHA-256-MERKLE-TS",
  };
}

/** Verifica en tiempo constante si un root esperado coincide con el recibo real. */
export function verifyReceiptMerkle(input: ReceiptMerkleInput, expectedRoot: string): boolean {
  const clean = expectedRoot.trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(clean)) return false;
  const computed = computeReceiptMerkle(input).root;
  const a = Buffer.from(computed, "hex");
  const b = Buffer.from(clean, "hex");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}
