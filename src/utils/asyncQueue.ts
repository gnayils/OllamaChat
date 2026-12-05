/**
 * Single-consumer async queue.
 *
 * Bridges push-style delivery (chrome.runtime messages) to pull-style
 * consumption (`for await`). It owns the three edge cases a hand-rolled
 * `setInterval` poll gets wrong: a value arriving before the consumer asks for
 * it, the consumer waiting when nothing is queued, and the producer ending or
 * failing while a consumer waits.
 *
 * Finish semantics: `close()` ends iteration once queued values are drained;
 * `fail(error)` does the same and then throws on the next `next()`. Values that
 * were queued before the failure are still delivered, because they were
 * produced before the error.
 */
export class AsyncQueue<T> implements AsyncIterable<T> {
  private readonly items: T[] = [];
  private readonly waiters: Array<{
    resolve: (result: IteratorResult<T>) => void;
    reject: (error: unknown) => void;
  }> = [];
  private closed = false;
  private failure: unknown;

  /** Queue a value. Ignored after the queue has finished. */
  push(item: T): void {
    if (this.closed) return;

    const waiter = this.waiters.shift();
    if (waiter) {
      waiter.resolve({ value: item, done: false });
    } else {
      this.items.push(item);
    }
  }

  /** Finish normally: a waiting consumer resolves `done` immediately. */
  close(): void {
    if (this.closed) return;
    this.closed = true;

    for (const waiter of this.waiters.splice(0)) {
      waiter.resolve({ value: undefined, done: true });
    }
  }

  /** Finish with an error: a waiting consumer rejects immediately. */
  fail(error: unknown): void {
    if (this.closed) return;
    this.closed = true;
    this.failure = error;

    for (const waiter of this.waiters.splice(0)) {
      waiter.reject(error);
    }
  }

  next(): Promise<IteratorResult<T>> {
    if (this.items.length > 0) {
      return Promise.resolve({ value: this.items.shift()!, done: false });
    }
    if (this.closed) {
      return this.failure === undefined
        ? Promise.resolve({ value: undefined, done: true })
        : Promise.reject(this.failure);
    }

    return new Promise<IteratorResult<T>>((resolve, reject) => {
      this.waiters.push({ resolve, reject });
    });
  }

  [Symbol.asyncIterator](): AsyncIterator<T> {
    return this;
  }
}
