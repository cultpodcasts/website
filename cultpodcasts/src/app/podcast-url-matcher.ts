const spotify = /^(?:https?:)?\/\/open\.spotify\.com\/episode\/[A-Za-z\d]+/;
const youtube = /^(?:https?:\/\/)?(?:(?:www\.)?youtube\.com\/(?:watch\?v=|live\/|shorts\/)|youtu\.be\/)[A-Za-z\d\-\_]+/;
const apple = /^(?:https?:)?\/\/podcasts\.apple\.com\/(\w+\/)?podcast\/[a-z\-0-9]+\/id\d+\?i=\d+/;
const bbc = /^(?:https?:)?\/\/www\.bbc\.co\.uk\/((iplayer\/episode\/[\w]+\/[A-Za-z\d\-_]+)|(sounds\/play\/[\w]+))/;
/**
 * BBC News pages the Api rejects with a message (RPP `BbcNewsSubmitRejection.Applies`).
 * Let them through the client matcher so lookup/submit can return `{ rejected, message }`
 * instead of a client-side “Unrecognised podcast URL”. Keep in sync with that type — wider
 * than `IsBbcNews` alone (bare `/news`, legacy `news.bbc.co.uk`). Exclude `/news/av-embeds/`
 * (iPlayer catalogue / the supported way in).
 */
const bbcNews = /^(?:https?:)?\/\/(?:[A-Za-z0-9-]+\.)*(?:bbc\.co\.uk|bbc\.com)\/news(?:\/(?!av-embeds(?:\/|$))[^?#\s]*)?(?:[?#]\S*)?$/i;
const bbcNewsLegacy = /^(?:https?:)?\/\/news\.bbc\.co\.uk(?!\/news\/av-embeds(?:\/|$|\?))(?:\/[^?#\s]*)?(?:[?#]\S*)?$/i;
const internetArchive = /^(?:https?:)?\/\/archive\.org\/details\/[A-Za-z\d\-_\.]+/;
const vimeo = /^(?:https?:)?\/\/(?:(?:www|player)\.)?vimeo\.com\/(?:video\/)?(?:channels\/[^/]+\/)?(\d+)(?:\/[A-Za-z\d]+)?/;
const netflix = /^(?:https?:)?\/\/(?:www\.)?netflix\.com\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?(?:title|watch)\/\d+/;
const amazonPrime = /^(?:https?:)?\/\/(?:www\.)?(?:primevideo\.com\/(?:region\/[^/]+\/)?(?:detail\/[A-Za-z0-9]+|gp\/video(?:\/detail\/[A-Za-z0-9]+)?)|(?:amazon\.com|amazon\.co\.uk)\/(?:gp\/video(?:\/detail\/[A-Za-z0-9]+)?|(?:Prime-Video|prime-video)(?:\/detail\/[A-Za-z0-9]+)?))/;
const itvx = /^(?:https?:)?\/\/(?:www\.)?itv\.com\/watch\/(?!news\/)[^/\s]+\/[^/\s]+/;
const channel4 = /^(?:https?:)?\/\/(?:www\.)?(?:channel4|all4)\.com\/programmes\/[^/\s]+(?:\/on-demand\/[^/\s]+)?\/?$/;
const fawesome = /^(?:https?:)?\/\/(?:www\.)?fawesome\.tv\/(?:movies|tv-shows|tv|shows)\/\d+/;
const paramountPlus = /^(?:https?:)?\/\/(?:www\.)?paramountplus\.com\/(?:[a-z]{2}\/)?(?:shows|movies|video)\/[^/\s]+/;
const hboMax = /^(?:https?:)?\/\/(?:(?:www|play)\.)?(?:max|hbomax)\.com\/(?:shows?|movies?|series)\/[^/\s]+/;
const playSuisse = /^(?:https?:)?\/\/(?:www\.)?playsuisse\.ch\/(?:[a-z]{2}\/)?(?:watch|detail|show)\/\d+/;
const playRts = /^(?:https?:)?\/\/(?:www\.)?rts\.ch\/play\/(?:tv|radio)\/[^/\s?#]+(?:\/(?:video|audio)\/[^/\s?#]+)?(?:[?#]|$)/;
const tvnzPlus = /^(?:https?:)?\/\/(?:www\.)?tvnz\.co\.nz\/shows\/[^/\s]+/;
const disneyPlus = /^(?:https?:)?\/\/(?:www\.)?disneyplus\.com\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?(?:browse\/entity-[^/\s]+|(?:series|movies|play)\/[^/\s]+)/;
const bitchute = /^(?:https?:)?\/\/(?:www\.)?bitchute\.com\/(?:video|embed)\/[A-Za-z0-9]{6,}\/?(?:[?#]|$)/;
const tubi = /^(?:https?:)?\/\/(?:www\.)?tubitv\.com\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?(?:movies|movie|tv-shows|tv|shows|series|video)\/\d+(?:\/[^/\s?#]+)?\/?(?:[?#]|$)/;
const discoveryPlus = /^(?:https?:)?\/\/(?:www\.)?discoveryplus\.com\/(?:[a-z]{2}\/)?(?:show|video|movie)\/[^/\s]+/;
/**
 * France.tv — keep in sync with RPP `FranceTvUrlMatcher`:
 * series hub `/{channel}/{show-slug}/`,
 * show-scoped episode `/{channel}/{show-slug}/{digits}-{slug}.html`,
 * channel-scoped episode `/{channel}/{digits}-{slug}.html` (#1627).
 */
const franceTv = /^(?:https?:)?\/\/(?:www\.)?france\.tv\/[^/\s.?#]+\/(?:\d+-[^/\s?#]+\.html|[^/\s.?#]+(?:\/\d+-[^/\s.?#]+\.html)?\/?)(?:[?#]|$)/;
const arte = /^(?:https?:)?\/\/(?:www\.)?arte\.tv\/[a-z]{2}\/videos\/(?:RC-\d+|\d{6}-\d{3}-[A-Za-z])(?:\/[^/\s?#]+)?\/?(?:[?#]|$)/;
const peacock = /^(?:https?:)?\/\/(?:www\.)?peacocktv\.com\/(?:watch-online\/(?:movies\/[^/\s?#]+\/(?:\d{6,}|[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})|tv\/[^/\s?#]+\/(?:\d{6,}|[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})(?:\/seasons\/[^/\s?#]+\/episodes\/[^/\s?#]+\/(?:\d{6,}|[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}))?)|watch\/(?:asset\/[^/\s?#]+\/[^/\s?#]+\/(?:\d{6,}|[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})(?:\/seasons\/[^/\s?#]+\/episodes\/[^/\s?#]+\/(?:\d{6,}|[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}))?|playback\/vod\/(?:_|[^/\s?#]+)(?:\/(?:\d{6,}|[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}))?))\/?(?:[?#]|$)/;
const appleTvPlus = /^(?:https?:)?\/\/tv\.apple\.com\/[a-z]{2}\/(?:show|movie|episode)\/[^/\s?#]+\/umc\.cmc\.[a-z0-9]+\/?(?:[?#]|$)/;
const zdf = /^(?:https?:)?\/\/(?:www\.)?zdf\.de\/(?:(?:video|play)\/)?[a-z0-9\-]+\/[a-z0-9\-]+(?:\/[a-z0-9\-]+)?(?:\.html)?\/?(?:[?#]|$)/;
const ard = /^(?:https?:)?\/\/(?:www\.)?ardmediathek\.de\/(?:video(?:\/[^/\s?#]+){1,4}|serie\/[^/\s?#]+(?:\/[^/\s?#]+)+|sendung\/[^/\s?#]+\/[^/\s?#]+)\/?(?:[?#]|$)/;
const canalPlus = /^(?:https?:)?\/\/(?:www\.)?canalplus\.com\/(?:[a-z]{2}\/)?(?:series|cinema|documentaires|emissions|sport|kids|films?)\/[^/\s?#]+\/h\/\d+(?:_\d+)?(?:\/[^/\s?#]+)*\/?(?:[?#]|$)/;
const abcIview = /^(?:https?:)?\/\/(?:www\.)?iview\.abc\.net\.au\/(?:video|show)\/[^/\s?#]+\/?(?:[?#]|$)/;
/** ABC listen episode page, /listen/programs/{show}/{slug}/{id}: keep in sync with RPP `AbcListenUrlMatcher`. */
const abcListen = /^(?:https?:)?\/\/(?:www\.)?abc\.net\.au\/listen\/programs\/[^/\s?#]+\/[^/\s?#]+\/\d+\/?(?:[?#]|$)/i;
/**
 * CBC Gem app-shell first segments that are never catalogue slugs.
 * Keep in sync with RPP `CbcGemUrlMatcher.NonCatalogueSegments`
 * (Class-Libraries/RedditPodcastPoster.CbcGem/Matching/CbcGemUrlMatcher.cs).
 * Plain lower-case slugs only (they are joined into the regex unescaped; a spec enforces this).
 */
export const cbcGemAppSegments: readonly string[] = [
  'live', 'category', 'categories', 'section', 'sections', 'collection', 'collections',
  'browse', 'search', 'account', 'settings', 'login', 'logout', 'signin', 'signup',
  'subscribe', 'premium', 'my-list', 'mylist', 'schedule', 'faq', 'help', 'about',
  'terms', 'privacy', 'movies', 'shows', 'kids', 'news', 'media', 'player', 'watch'
];
/**
 * CBC Gem: /{slug} (film or series hub) or /{slug}/s{NN}e{NN} (episode), optionally behind the legacy
 * /media/ prefix (CBC redirects /media/{slug}[/sNNeNN] to the bare form; RPP normalises it). App shells excluded.
 */
const cbcGem = new RegExp(
  '^(?:https?:)?\\/\\/(?:www\\.)?gem\\.cbc\\.ca\\/(?:media\\/)?' +
  `(?!(?:${cbcGemAppSegments.join('|')})(?:[/?#]|$))` +
  '[a-z0-9]+(?:-[a-z0-9]+)*(?:\\/s\\d{1,3}e\\d{1,4})?\\/?(?:[?#]|$)',
  'i'
);

export type SubmittablePodcastUrlKind = 'podcast-service' | 'streaming';

const patterns: { regex: RegExp; useFullInput: boolean; kind: SubmittablePodcastUrlKind }[] = [
  { regex: spotify, useFullInput: false, kind: 'podcast-service' },
  { regex: youtube, useFullInput: false, kind: 'podcast-service' },
  { regex: apple, useFullInput: false, kind: 'podcast-service' },
  { regex: bbc, useFullInput: false, kind: 'streaming' },
  { regex: bbcNews, useFullInput: true, kind: 'streaming' },
  { regex: bbcNewsLegacy, useFullInput: true, kind: 'streaming' },
  { regex: internetArchive, useFullInput: true, kind: 'streaming' },
  { regex: vimeo, useFullInput: false, kind: 'streaming' },
  { regex: netflix, useFullInput: false, kind: 'streaming' },
  { regex: amazonPrime, useFullInput: true, kind: 'streaming' },
  { regex: itvx, useFullInput: true, kind: 'streaming' },
  { regex: channel4, useFullInput: true, kind: 'streaming' },
  { regex: fawesome, useFullInput: true, kind: 'streaming' },
  { regex: paramountPlus, useFullInput: true, kind: 'streaming' },
  { regex: hboMax, useFullInput: true, kind: 'streaming' },
  { regex: playSuisse, useFullInput: true, kind: 'streaming' },
  { regex: playRts, useFullInput: true, kind: 'streaming' },
  { regex: tvnzPlus, useFullInput: true, kind: 'streaming' },
  { regex: disneyPlus, useFullInput: true, kind: 'streaming' },
  { regex: bitchute, useFullInput: true, kind: 'streaming' },
  { regex: tubi, useFullInput: true, kind: 'streaming' },
  { regex: discoveryPlus, useFullInput: true, kind: 'streaming' },
  { regex: franceTv, useFullInput: true, kind: 'streaming' },
  { regex: arte, useFullInput: true, kind: 'streaming' },
  { regex: peacock, useFullInput: true, kind: 'streaming' },
  { regex: appleTvPlus, useFullInput: true, kind: 'streaming' },
  { regex: zdf, useFullInput: true, kind: 'streaming' },
  { regex: ard, useFullInput: true, kind: 'streaming' },
  { regex: canalPlus, useFullInput: true, kind: 'streaming' },
  { regex: abcIview, useFullInput: true, kind: 'streaming' },
  { regex: cbcGem, useFullInput: true, kind: 'streaming' },
  { regex: abcListen, useFullInput: true, kind: 'streaming' },
];

export function isSubmittablePodcastUrl(input: string): boolean {
  return parseSubmittablePodcastUrl(input) != null;
}

export function classifySubmittablePodcastUrl(input: string): SubmittablePodcastUrlKind | undefined {
  return matchSubmittablePodcastUrl(input)?.kind;
}

export function parseSubmittablePodcastUrl(input: string): URL | undefined {
  return matchSubmittablePodcastUrl(input)?.url;
}

function matchSubmittablePodcastUrl(input: string): { url: URL; kind: SubmittablePodcastUrlKind } | undefined {
  const trimmed = input.trim();
  if (!trimmed) {
    return undefined;
  }

  for (const pattern of patterns) {
    if (!pattern.regex.test(trimmed)) {
      continue;
    }

    const matchedUrl = pattern.useFullInput ? trimmed : trimmed.match(pattern.regex)?.[0];
    if (!matchedUrl) {
      continue;
    }

    try {
      return { url: new URL(matchedUrl), kind: pattern.kind };
    } catch {
      if (!/^\w+\:\/\//.test(matchedUrl)) {
        try {
          return { url: new URL(`https://${matchedUrl}`), kind: pattern.kind };
        } catch {
          return undefined;
        }
      }
    }
  }

  return undefined;
}

export function extractUrlFromDataTransfer(dataTransfer: DataTransfer): string | undefined {
  const uriList = dataTransfer.getData('text/uri-list') || dataTransfer.getData('URL');
  if (uriList) {
    const candidate = uriList.split('\n').map(line => line.trim()).find(line => line && !line.startsWith('#'));
    if (candidate) {
      return candidate;
    }
  }

  const plain = dataTransfer.getData('text/plain').trim();
  if (!plain) {
    return undefined;
  }

  const embedded = plain.match(/https?:\/\/\S+/i);
  return embedded ? embedded[0].replace(/[),.]+$/, '') : plain;
}

export function urlsReferToSameEpisode(a: URL, b: URL): boolean {
  const normalizedA = parseSubmittablePodcastUrl(a.toString());
  const normalizedB = parseSubmittablePodcastUrl(b.toString());
  if (!normalizedA || !normalizedB) {
    return a.toString() === b.toString();
  }
  return normalizedA.toString() === normalizedB.toString();
}
