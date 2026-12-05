/**
 * The one external-link chrome: leaves the extension page, opens in a new tab,
 * and carries the link colour role. The light and dark link values live in
 * globals.css, so both markdown links and tool-progress URLs cannot drift.
 */

import type { FC, ReactNode } from 'react';

const ExternalLink: FC<{ href?: string; children: ReactNode }> = ({ href, children }) => (
  <a
    href={href}
    target="_blank"
    rel="noopener noreferrer"
    className="text-link hover:text-link-hover underline cursor-pointer"
  >
    {children}
  </a>
);

export default ExternalLink;
