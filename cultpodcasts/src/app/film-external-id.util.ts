import { imdbIdPattern, int32Max } from './playable-edit-form.util';

/** A film identity as the curator pasted it: one IMDb title id or one TMDB movie id. */
export type FilmExternalId = { imdbId: string } | { tmdbId: number };

/** Which id an input takes, so only URLs of that kind are read into it. */
export type ExternalIdKind = 'imdb' | 'tmdbMovie' | 'tmdbTv';

const imdbHosts = ['imdb.com', 'www.imdb.com', 'm.imdb.com'];
const tmdbHosts = ['themoviedb.org', 'www.themoviedb.org'];
/** `/title/tt…`, with an optional locale segment (`/de/`, `/pt-br/`) before it. */
const imdbTitlePath = /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?title\/(tt\d{7,10})(?:\/|$)/i;
const tmdbPaths = {
  movie: /^\/movie\/([1-9]\d*)(?:-[^/]*)?(?:\/|$)/i,
  // A season or episode page under a show has its own id, not the number in the path.
  tv: /^\/tv\/([1-9]\d*)(?:-[^/]*)?\/?$/i
};

/** The text as a web address on one of the hosts, or null. A leading `www.` / host without a scheme is accepted. */
function urlOn(text: string, hosts: readonly string[]): URL | null {
  const trimmed = text.trim();
  if (!trimmed.includes('/') || /\s/.test(trimmed)) {
    return null;
  }
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
    const web = url.protocol === 'https:' || url.protocol === 'http:';
    return web && hosts.includes(url.hostname) ? url : null;
  } catch {
    return null;
  }
}

function tmdbNumber(digits: string): string | null {
  return /^[1-9]\d{0,9}$/.test(digits) && Number(digits) <= int32Max ? digits : null;
}

/** The `tt…` id in a bare id or an IMDb title URL (lower-case). */
export function imdbIdFromText(text: string): string | null {
  const trimmed = text.trim();
  if (imdbIdPattern.test(trimmed.toLowerCase())) {
    return trimmed.toLowerCase();
  }
  const match = urlOn(trimmed, imdbHosts)?.pathname.match(imdbTitlePath);
  const id = match?.[1].toLowerCase();
  return id && imdbIdPattern.test(id) ? id : null;
}

/** The numeric id in a bare id or a TMDB URL of the given kind. */
export function tmdbIdFromText(text: string, kind: 'movie' | 'tv'): string | null {
  const trimmed = text.trim();
  if (/^\d+$/.test(trimmed)) {
    return tmdbNumber(trimmed);
  }
  const match = urlOn(trimmed, tmdbHosts)?.pathname.match(tmdbPaths[kind]);
  return match ? tmdbNumber(match[1]) : null;
}

/** The id inside a pasted URL, or null when the text is not a URL of that kind (plain ids are left as typed). */
export function externalIdFromUrl(text: string, kind: ExternalIdKind): string | null {
  if (!text.includes('/')) {
    return null;
  }
  return kind === 'imdb' ? imdbIdFromText(text) : tmdbIdFromText(text, kind === 'tmdbMovie' ? 'movie' : 'tv');
}

/** An IMDb title id or URL, or a TMDB movie id or URL. */
export function parseFilmExternalId(text: string): FilmExternalId | null {
  const imdbId = imdbIdFromText(text);
  if (imdbId) {
    return { imdbId };
  }
  const tmdbId = tmdbIdFromText(text, 'movie');
  return tmdbId ? { tmdbId: Number(tmdbId) } : null;
}

/** True when the text is a film identity (see {@link parseFilmExternalId}). */
export function isFilmExternalIdPaste(text: string): boolean {
  return parseFilmExternalId(text) !== null;
}
