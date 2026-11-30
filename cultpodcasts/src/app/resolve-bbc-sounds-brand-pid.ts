/**
 * Resolve a BBC Sounds brand / programme PID from curator paste input.
 * Accepts a bare PID or common BBC brand / programme / RSS / play URLs (website #734).
 * Episode play URLs still yield a PID (episode ≠ brand) so the field can be filled for editing.
 */
const BARE_PID = /^[a-z][a-z0-9]{7,}$/i;

const PATH_PATTERNS: RegExp[] = [
  /\/sounds\/brand\/([a-z][a-z0-9]{7,})(?:\/|$|\?|#)/i,
  /\/programmes\/([a-z][a-z0-9]{7,})(?:\/|$|\?|#)/i,
  /\/sounds\/play\/([a-z][a-z0-9]{7,})(?:\/|$|\?|#)/i,
  /\/([a-z][a-z0-9]{7,})\.rss(?:\?|#|$)/i
];

/** Bare programme PID only (trim + lowercase). Rejects URLs and other paste shapes. */
export function parseBareBbcSoundsBrandPid(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed || !BARE_PID.test(trimmed) || /[/.:]/.test(trimmed)) {
    return null;
  }
  return trimmed.toLowerCase();
}

export function resolveBbcSoundsBrandPid(input: string): string | null {
  const bare = parseBareBbcSoundsBrandPid(input);
  if (bare != null) {
    return bare;
  }

  const trimmed = input.trim();
  if (!trimmed) {
    return null;
  }

  let pathAndQuery = trimmed;
  try {
    const url = new URL(trimmed.includes('://') ? trimmed : `https://${trimmed}`);
    pathAndQuery = `${url.pathname}${url.search}${url.hash}`;
  } catch {
    // Fall through and match against the raw string.
  }

  for (const pattern of PATH_PATTERNS) {
    const match = pathAndQuery.match(pattern) ?? trimmed.match(pattern);
    if (match?.[1]) {
      return match[1].toLowerCase();
    }
  }

  return null;
}
