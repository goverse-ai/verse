import { randomBytes } from "node:crypto";

export function spanId(): string {
  return `spn_${randomBytes(8).toString("hex")}`;
}
