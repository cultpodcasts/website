import { SERVICE_CATALOG, serviceDescriptor } from './service-catalog';

/**
 * `GET /tvshow-links` (public, R2 via the API worker; RPP #1895): the watch links of every TV show that has one.
 * Hand-written: the publisher file is not an exported contract.
 */
export interface TvShowLinks {
  shows?: { name?: string; urls?: Record<string, string> }[];
}

export interface TvShowWatchLink {
  key: string;
  url: string;
  icon: string;
  displayName: string;
}

/** The "Watch on ..." links of the show the `/tv/{name}` page is for (name compared ignoring case), in service order. */
export function tvShowWatchLinks(file: TvShowLinks | null | undefined, showName: string): TvShowWatchLink[] {
  const wanted = showName.trim().toLowerCase();
  if (!wanted) {
    return [];
  }
  const urls = new Map<string, string>();
  for (const show of file?.shows ?? []) {
    if (show?.name?.trim().toLowerCase() !== wanted) {
      continue;
    }
    for (const [key, url] of Object.entries(show.urls ?? {})) {
      if (!urls.has(key) && /^https?:\/\//i.test(url)) {
        urls.set(key, url);
      }
    }
  }
  const order = (key: string) => {
    const index = SERVICE_CATALOG.findIndex((d) => d.key === key);
    return index < 0 ? SERVICE_CATALOG.length : index;
  };
  return [...urls]
    .sort(([a], [b]) => order(a) - order(b) || a.localeCompare(b))
    .map(([key, url]) => {
      const { icon, displayName } = serviceDescriptor(key);
      return { key, url, icon, displayName };
    });
}
