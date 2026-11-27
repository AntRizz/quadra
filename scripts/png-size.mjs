import { readFileSync } from 'node:fs';

/** Larghezza e altezza di un PNG lette dall'intestazione IHDR. */
export function imageSize(file) {
  const b = readFileSync(file);
  return [b.readUInt32BE(16), b.readUInt32BE(20)];
}
