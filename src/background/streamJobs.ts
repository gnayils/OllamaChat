/**
 * Fire-and-forget stream jobs, keyed by requestId.
 *
 * Chat and pull both hand work to the worker and finish on the stream channel
 * rather than a response; the page's port disconnect is the cancel signal. This
 * owns the controller map so neither job type can forget to release an entry.
 */

export type StreamJob = (signal: AbortSignal) => Promise<void>;

/**
 * Reports a rejected job. Reaching this means the job could not keep its
 * promise to report through the stream channel itself, which is a bug rather
 * than a request failure.
 */
export type StreamFailureReporter = (error: unknown) => Promise<void>;

export class StreamJobs {
  private readonly controllers = new Map<string, AbortController>();

  start(
    requestId: string,
    job: StreamJob,
    reportFailure: StreamFailureReporter
  ): { started: true } {
    const controller = new AbortController();
    this.controllers.set(requestId, controller);

    // The job runs in a microtask so a synchronous throw is still reported
    // through the same path as a rejection.
    Promise.resolve()
      .then(() => job(controller.signal))
      .catch(reportFailure)
      .finally(() => this.controllers.delete(requestId));

    return { started: true };
  }

  /** Abort the job, if it is still running, and release its entry. */
  cancel(requestId: string): void {
    this.controllers.get(requestId)?.abort();
    this.controllers.delete(requestId);
  }
}
