/**
 * The name that pairs a page-side stream with its worker-side job.
 *
 * The page opens the port and the worker recognises it; both sides derive the
 * name from this module so the prefix cannot drift. Nothing else reads the
 * format — the request id is opaque and already correlated in every message.
 */

const STREAM_PORT_PREFIX = 'ollama-stream-';

/** The port name the page opens for a stream request. */
export function streamPortName(requestId: string): string {
  return `${STREAM_PORT_PREFIX}${requestId}`;
}

/** The request id a port belongs to, or null for a port this protocol does not own. */
export function streamRequestId(portName: string): string | null {
  return portName.startsWith(STREAM_PORT_PREFIX)
    ? portName.slice(STREAM_PORT_PREFIX.length)
    : null;
}
