/** Minimum fraction per part (1%) to avoid dust. */
const MIN_FRAC = 0.01;

/**
 * Split a total amount into parts by given ratios. Ratios should sum to 1.
 * Each part is deterministic; parts sum exactly to total.
 * @param total - Total amount to split
 * @param ratios - Array of ratios (e.g. [0.25, 0.25, 0.25, 0.25]). Length must match numParts.
 * @returns Array of bigint amounts that sum to total
 */
export function splitAmountByRatios(total: bigint, ratios: number[]): bigint[] {
  if (ratios.length === 0) return [];
  if (ratios.length === 1) return [total];

  const parts: bigint[] = [];
  let running = BigInt(0);
  for (let i = 0; i < ratios.length - 1; i++) {
    const frac = ratios[i]!;
    const part = (total * BigInt(Math.floor(frac * 1e9))) / BigInt(1e9);
    parts.push(part);
    running += part;
  }
  parts.push(total - running);
  return parts;
}

/**
 * Split a total amount into numParts random parts that sum exactly to total.
 * Each part is at least 1% of total to avoid dust.
 */
export function splitAmountRandomly(total: bigint, numParts: number): bigint[] {
  if (numParts < 1) return [];
  if (numParts === 1) return [total];

  const minPerPart = (total * BigInt(Math.floor(MIN_FRAC * 1e6))) / BigInt(1e6);
  const reserved = minPerPart * BigInt(numParts);
  if (reserved >= total) {
    const equal = total / BigInt(numParts);
    const rem = total % BigInt(numParts);
    const parts = Array(numParts).fill(equal) as bigint[];
    for (let i = 0; i < rem; i++) parts[i] += BigInt(1);
    return parts;
  }

  const remainder = total - reserved;
  const ratios: number[] = [0, 1];
  for (let i = 0; i < numParts - 1; i++) {
    ratios.push(Math.random());
  }
  ratios.sort((a, b) => a - b);

  const parts: bigint[] = [];
  let running = BigInt(0);
  for (let i = 0; i < numParts; i++) {
    const frac = ratios[i + 1] - ratios[i];
    const part = minPerPart + (remainder * BigInt(Math.floor(frac * 1e9))) / BigInt(1e9);
    parts.push(part);
    running += part;
  }

  const diff = total - running;
  if (diff !== BigInt(0)) {
    parts[parts.length - 1] += diff;
  }

  return parts;
}
