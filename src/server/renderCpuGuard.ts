/**
 * Cooperative heavy-render pacer for constrained CPU containers (e.g. 35% free-tier vCPU).
 * Serializes heavy animated GIF / multi-card renders and inserts a tiny event-loop breather
 * between consecutive jobs so Discord interaction webhooks never time out (10062) and
 * rolling container CPU stays smoothly well below throttling limits.
 */

let renderQueueTail: Promise<void> = Promise.resolve();

export function yieldEventLoop(ms = 16): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function runPacedRender<T>(
  task: () => Promise<T>,
  breatherMs = 35
): Promise<T> {
  const previous = renderQueueTail;
  let release!: () => void;
  renderQueueTail = new Promise<void>((resolve) => {
    release = resolve;
  });

  await previous;
  try {
    return await task();
  } finally {
    if (breatherMs > 0) {
      await yieldEventLoop(breatherMs);
    }
    release();
  }
}
