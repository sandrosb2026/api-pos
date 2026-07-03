export async function delayWithSignal(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    throw new Error('Operação cancelada por timeout.');
  }

  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      resolve();
    }, ms);

    signal?.addEventListener('abort', () => {
      clearTimeout(timer);
      reject(new Error('Operação cancelada por timeout.'));
    }, { once: true });
  });
}
