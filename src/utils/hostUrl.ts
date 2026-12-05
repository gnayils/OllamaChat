/**
 * Host address handling.
 *
 * The host is typed by the user, so it arrives in whatever shape they use:
 * "192.168.1.10:11434", "http://nas:11434", with a trailing slash or without.
 * This module is the one place that decides what such a string means — the
 * permission layer and the API client both read the answer from here.
 */

interface HostParts {
  hostname: string;
  /** Includes the leading colon, or an empty string when the default port is used. */
  port: string;
}

/**
 * Parse a host the user typed into the pieces a permission pattern or a request
 * URL needs. Returns null for anything unparsable, so callers do not have to
 * guess at a regex result.
 */
export function parseHost(hostUrl: string): HostParts | null {
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(hostUrl) ? hostUrl : `http://${hostUrl}`;

  try {
    const url = new URL(withScheme);
    if (!url.hostname) return null;
    return { hostname: url.hostname, port: url.port ? `:${url.port}` : '' };
  } catch {
    return null;
  }
}

/**
 * Turn a user-typed host into the base URL the client requests.
 *
 * Plain HTTP is a stated product constraint (LAN Ollama); a typed `https://` is
 * rewritten rather than rejected. Changing that is a product decision recorded
 * in docs/governance/PROGRESS.md.
 */
export function normalizeHostUrl(hostUrl: string): string {
  let normalized = hostUrl.trim();

  // Remove trailing slashes
  normalized = normalized.replace(/\/+$/, '');

  // Remove existing protocol
  normalized = normalized.replace(/^https?:\/\//, '');

  // Always use HTTP for local connections
  return `http://${normalized}`;
}

/**
 * Loopback hosts are already covered by `host_permissions`, so no prompt is
 * needed for them.
 */
export function isLoopbackHost(hostUrl: string): boolean {
  const host = parseHost(hostUrl);
  if (!host) return false;
  // URL.hostname keeps the brackets around IPv6 literals.
  return host.hostname === 'localhost' || host.hostname === '127.0.0.1' || host.hostname === '[::1]';
}
