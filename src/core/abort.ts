/** Keep cancellation and deadlines working on browsers without AbortSignal.any/timeout. */
export function checkAbort(signal: AbortSignal) {
  if (signal.aborted) throw signal.reason ?? new DOMException('Cancelled.', 'AbortError');
}

export async function withAbortTimeout<T>(signal: AbortSignal, milliseconds: number, operation: (timed: AbortSignal) => Promise<T>): Promise<T> {
  checkAbort(signal);
  const controller = new AbortController();
  const abort = () => controller.abort(signal.reason);
  signal.addEventListener('abort', abort, { once: true });
  const timer = setTimeout(() => controller.abort(new DOMException('Request timed out.', 'TimeoutError')), milliseconds);
  try { return await operation(controller.signal); }
  finally { clearTimeout(timer); signal.removeEventListener('abort', abort); }
}
