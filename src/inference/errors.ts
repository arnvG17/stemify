/** A provider failure can be retried in a fresh worker; download/validation errors cannot. */
export class GpuInferenceError extends Error {}
export class MemoryPressureError extends Error {}
export function isMemoryPressure(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /out.of.memory|bad_alloc|memory access out of bounds|memory\.grow|allocation failed|failed to allocate|cannot enlarge memory/i.test(message);
}
