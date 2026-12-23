import { KnownServiceKey, resolveServiceKey, SERVICE_CATALOG, serviceDescriptor } from './service-catalog';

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
  /** The service icon, only when the URL belongs to that service. */
  icon?: string;
  /** "Watch on <service>", or "Watch (<host>)" when the URL is not on that service's domain. */
  label: string;
}

/**
 * The domains each service owns. The API stores any http(s) URL under the key the curator sent, so a key alone does
 * not prove where a link goes. Matched on a whole domain label: `evilnetflix.com` is not Netflix.
 */
const SERVICE_DOMAINS: Record<KnownServiceKey, readonly string[]> = {
  youtube: ['youtube.com', 'youtu.be'],
  spotify: ['open.spotify.com'],
  apple: ['podcasts.apple.com'],
  bbcIplayer: ['bbc.co.uk', 'bbc.com'],
  bbcSounds: ['bbc.co.uk', 'bbc.com'],
  internetArchive: ['archive.org'],
  vimeo: ['vimeo.com'],
  netflix: ['netflix.com'],
  amazonPrime: ['primevideo.com', 'amazon.com', 'amazon.co.uk'],
  paramountPlus: ['paramountplus.com'],
  hboMax: ['max.com', 'hbomax.com'],
  playSuisse: ['playsuisse.ch'],
  playRts: ['rts.ch'],
  tvnzPlus: ['tvnz.co.nz'],
  itvx: ['itv.com'],
  channel4: ['channel4.com', 'all4.com'],
  fawesome: ['fawesome.tv'],
  disneyPlus: ['disneyplus.com'],
  bitchute: ['bitchute.com'],
  tubi: ['tubitv.com'],
  discoveryPlus: ['discoveryplus.com'],
  franceTv: ['france.tv'],
  arte: ['arte.tv'],
  hulu: ['hulu.com'],
  peacock: ['peacocktv.com'],
  appleTvPlus: ['tv.apple.com'],
  zdf: ['zdf.de'],
  ard: ['ardmediathek.de'],
  canalPlus: ['canalplus.com'],
  abcIview: ['iview.abc.net.au'],
  cbcGem: ['gem.cbc.ca']
};

function belongsToService(url: URL, key: string): boolean {
  const host = url.hostname.toLowerCase();
  const domains = Object.hasOwn(SERVICE_DOMAINS, key) ? SERVICE_DOMAINS[key as KnownServiceKey] : [];
  // resolveServiceKey also applies the path rules (Amazon video, BBC Sounds / iPlayer).
  return domains.some((d) => host === d || host.endsWith(`.${d}`)) && resolveServiceKey(url) === key;
}

function toWatchLink(key: string, value: string): TvShowWatchLink | undefined {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return undefined;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    return undefined;
  }
  if (!belongsToService(url, key)) {
    return { key, url: value, label: `Watch (${url.hostname.replace(/^www\./, '')})` };
  }
  const { icon, displayName } = serviceDescriptor(key);
  return { key, url: value, icon, label: `Watch on ${displayName}` };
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
      if (!urls.has(key)) {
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
    .map(([key, url]) => toWatchLink(key, url))
    .filter((link): link is TvShowWatchLink => !!link);
}
