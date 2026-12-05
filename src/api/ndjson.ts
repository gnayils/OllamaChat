/**
 * NDJSON (newline-delimited JSON) reader.
 *
 * Ollama streams chat chunks and pull progress the same way: one JSON object
 * per line, split arbitrarily across network chunks. This is the only
 * implementation of that framing — the previous copy inside the pull function
 * and the copy inside the chat worker had already drifted apart.
 */

export interface NdjsonOptions {
  /** Called for a line that is not valid JSON; the line is skipped. */
  onParseError?: (line: string, error: unknown) => void;
}

/**
 * Yield every complete JSON value from a streaming response.
 *
 * A consumer that stops early (e.g. on `done: true`) simply breaks; the reader
 * releases its lock in `finally`.
 */
export async function* readNdjson<T>(
  response: Response,
  options: NdjsonOptions = {}
): AsyncGenerator<T, void, unknown> {
  const body = response.body;
  if (!body) {
    throw new Error('No response body');
  }

  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  const parse = (line: string): T | undefined => {
    try {
      return JSON.parse(line) as T;
    } catch (error) {
      options.onParseError?.(line, error);
      return undefined;
    }
  };

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });

      let newline = buffer.indexOf('\n');
      while (newline !== -1) {
        const line = buffer.slice(0, newline).trim();
        buffer = buffer.slice(newline + 1);
        if (line) {
          const parsed = parse(line);
          if (parsed !== undefined) yield parsed;
        }
        newline = buffer.indexOf('\n');
      }
    }

    // A final line without a trailing newline is still a value.
    buffer += decoder.decode();
    const tail = buffer.trim();
    if (tail) {
      const parsed = parse(tail);
      if (parsed !== undefined) yield parsed;
    }
  } finally {
    reader.releaseLock();
  }
}
