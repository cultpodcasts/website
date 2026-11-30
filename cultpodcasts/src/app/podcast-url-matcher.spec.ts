import { describe, expect, it } from 'vitest';
import {
  cbcGemAppSegments,
  classifySubmittablePodcastUrl,
  extractUrlFromDataTransfer,
  isSubmittablePodcastUrl,
  parseSubmittablePodcastUrl,
  urlsReferToSameEpisode
} from './podcast-url-matcher';

describe('podcast-url-matcher', () => {
  it('accepts Spotify, YouTube, Apple, BBC, Archive, Vimeo, Netflix, Prime Video, and next-wave streaming URLs', () => {
    const accepted = [
      'https://open.spotify.com/episode/opaqueid00000000000000',
      'https://www.youtube.com/watch?v=yt123456789',
      'https://podcasts.apple.com/us/podcast/show-name/id1234567890123?i=1234567890123',
      'https://www.bbc.co.uk/sounds/play/p0example',
      'https://www.bbc.co.uk/iplayer/episode/p0abcd12/example-slug',
      'https://archive.org/details/example-item',
      'https://vimeo.com/123456789',
      'https://player.vimeo.com/video/123456789',
      'https://www.netflix.com/title/80057281',
      'https://www.netflix.com/watch/80057281',
      'https://www.primevideo.com/detail/0EXAMPLEID00',
      'https://www.primevideo.com/region/na/detail/0EXAMPLEID00',
      'https://www.amazon.com/gp/video/detail/B0EXAMPLE00',
      'https://www.amazon.co.uk/gp/video/detail/B0EXAMPLE00',
      'https://www.itv.com/watch/example-slug/1a2345',
      'https://www.itv.com/watch/example-slug/1a2345/1a2345a0001',
      'https://www.channel4.com/programmes/example-slug',
      'https://www.channel4.com/programmes/example-slug/on-demand/75051-091',
      'https://www.all4.com/programmes/example-slug',
      'https://fawesome.tv/movies/1/example-slug',
      'https://www.paramountplus.com/shows/example-slug/',
      'https://www.max.com/shows/example-slug',
      'https://www.hbomax.com/series/urn:hbo:series:example',
      'https://www.playsuisse.ch/watch/2261604',
      'https://www.playsuisse.ch/detail/4511637?locale=fr',
      'https://www.playsuisse.ch/show/4511637',
      'https://www.playsuisse.ch/fr/show/4511637',
      'https://www.rts.ch/play/tv/example-show/video/example-episode',
      'https://www.rts.ch/play/tv/example-show',
      'https://www.rts.ch/play/tv/example-show/video/example-episode?urn=urn:rts:video:aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
      'https://www.rts.ch/play/radio/example-show/audio/example-episode',
      'https://www.tvnz.co.nz/shows/example-slug',
      'https://www.disneyplus.com/series/example-slug',
      'https://www.disneyplus.com/browse/entity-aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
      'https://www.discoveryplus.com/show/example-slug',
      'https://www.discoveryplus.com/gb/show/example-slug',
      'https://www.discoveryplus.com/video/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
      'https://www.discoveryplus.com/movie/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
      'https://www.discoveryplus.com/gb/movie/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
      'https://www.bitchute.com/video/32qXfqGEf4Qx/',
      'https://www.bitchute.com/embed/32qXfqGEf4Qx',
      'https://bitchute.com/video/exampleVideoId',
      'https://www.bitchute.com/video/32qXfqGEf4Qx?ref=share',
      'https://tubitv.com/movies/1/example-slug',
      'https://tubitv.com/en-au/movies/100041774/the-family',
      'https://www.tubitv.com/tv-shows/1/example-slug',
      'https://tubitv.com/movies/1',
      'https://tubitv.com/video/1',
      'https://tubitv.com/movies/1/example-slug?ref=share',
      'https://www.france.tv/slash/example-show/',
      'https://www.france.tv/slash/example-show/8847336-example-episode.html',
      'https://www.france.tv/slash/example-show/?utm_source=share',
      'https://www.france.tv/slash/example-show/8847336-example-episode.html?ref=share',
      'https://www.france.tv/slash/example-show/#frag',
      // Channel-scoped episode (no show slug) — RPP #1627 / FranceTvUrlMatcher
      'https://www.france.tv/societe/8887125-hors-cadre-elle-est-nee-dans-une-secte-pedophile.html',
      'https://www.france.tv/societe/8887125-example-episode.html?ref=share',
      'https://www.arte.tv/fr/videos/RC-018565/colonia-dignidad/',
      'https://www.arte.tv/de/videos/RC-018565/colonia-dignidad/',
      'https://www.arte.tv/en/videos/000000-001-A/example-slug/',
      'https://www.arte.tv/es/videos/000000-000-A/example-slug',
      'https://arte.tv/pl/videos/000000-001-A/example-slug/?trailer=true',
      'https://www.arte.tv/it/videos/000000-001-A/example-slug/#frag',
      'https://www.arte.tv/ro/videos/000000-001-A/',
      'https://www.peacocktv.com/watch/asset/tv/example-slug/1234567890',
      'https://www.peacocktv.com/watch/asset/tv/the-national-dog-show-2025/f4ea0790-2f7a-34ee-ba2c-30ff9ed2c03d',
      'https://www.peacocktv.com/watch/asset/tv/example-slug/8893980556248533112/seasons/1/episodes/example-episode/9694b7a9-ffae-3b84-9606-5f852ccffee0',
      'https://www.peacocktv.com/watch/playback/vod/GMO_00000000066613_01',
      'https://www.peacocktv.com/watch/playback/vod/GMO_00000000391471_01/8e388082-094f-3974-951b-03332f1a1e67',
      'https://www.peacocktv.com/watch/playback/vod/_/99d0061c-9f02-3093-819d-c397049a8106',
      'https://www.peacocktv.com/watch-online/movies/example-slug/f45c2853-4230-3910-aa53-51ac37f5a788',
      'https://www.peacocktv.com/watch-online/tv/example-slug/8893980556248533112',
      'https://www.peacocktv.com/watch-online/tv/example-slug/8893980556248533112/seasons/1/episodes/example-episode/9694b7a9-ffae-3b84-9606-5f852ccffee0',
      'https://tv.apple.com/us/show/example-slug/umc.cmc.exampleid000000000000',
      'https://tv.apple.com/gb/movie/example-slug/umc.cmc.exampleid000000000000',
      'https://tv.apple.com/de/episode/example-slug/umc.cmc.exampleid000000000000',
      'https://www.zdf.de/serien/example-slug',
      'https://www.zdf.de/video/serien/example-slug/example-episode',
      'https://www.ardmediathek.de/video/Y3JpZDovL2V4YW1wbGUvaWQ',
      'https://www.ardmediathek.de/video/example-show/example-episode/ard/Y3JpZDovL2V4YW1wbGUvaWQ',
      'https://www.canalplus.com/series/example-slug/h/12345_67890',
      'https://www.canalplus.com/fr/cinema/example-slug/h/12345_67890',
      'https://iview.abc.net.au/video/LE1717H003S00',
      'https://iview.abc.net.au/show/you-cant-ask-that',
      'https://gem.cbc.ca/example-slug',
      'https://gem.cbc.ca/example-slug?autoplay=1',
      'https://www.gem.cbc.ca/example-slug/',
      'https://gem.cbc.ca/example-show/s01e01',
      'https://gem.cbc.ca/media/example-slug',
      'https://gem.cbc.ca/media/example-show/s01e01?autoplay=1',
      // BBC News shapes (RPP BbcNewsSubmitRejection) — client lets them through for server rejection UX
      'https://bbc.co.uk/news/example-article',
      'https://bbc.com/news/example-article',
      'https://www.bbc.co.uk/news/example-article',
      'https://www.bbc.com/news/example-article',
      'https://m.bbc.co.uk/news/example-article',
      'https://www.bbc.co.uk/news',
      'https://www.bbc.com/news/',
      'https://www.bbc.co.uk/news/av/example-av',
      'https://www.bbc.co.uk/news/uk-example?at_medium=RSS',
      'https://news.bbc.co.uk/2/hi/example.stm',
      'https://news.bbc.co.uk/'
    ];

    for (const url of accepted) {
      expect(isSubmittablePodcastUrl(url), url).toBe(true);
      expect(parseSubmittablePodcastUrl(url)?.href, url).toBe(new URL(url).href);
    }
  });

  it('rejects news and marketing hosts that are not catalogue title pages', () => {
    expect(isSubmittablePodcastUrl('https://example.test/watch/1')).toBe(false);
    expect(isSubmittablePodcastUrl('https://www.itv.com/watch/news/example')).toBe(false);
    expect(isSubmittablePodcastUrl('https://www.channel4.com/categories/example')).toBe(false);
    expect(isSubmittablePodcastUrl('https://www.channel4.com/programmes/example-slug/clips')).toBe(false);
    expect(isSubmittablePodcastUrl('https://www.paramountplus.com/shows')).toBe(false);
    expect(isSubmittablePodcastUrl('https://www.max.com/')).toBe(false);
    expect(isSubmittablePodcastUrl('https://fawesome.tv/')).toBe(false);
    expect(isSubmittablePodcastUrl('https://www.discoveryplus.com/')).toBe(false);
    expect(isSubmittablePodcastUrl('https://www.discoveryplus.com/movie')).toBe(false);
    expect(isSubmittablePodcastUrl('https://www.bitchute.com/')).toBe(false);
    expect(isSubmittablePodcastUrl('https://www.bitchute.com/channel/example')).toBe(false);
    expect(isSubmittablePodcastUrl('https://www.bitchute.com/video/32qXfqGEf4Qx/extra')).toBe(false);
    expect(isSubmittablePodcastUrl('https://evilbitchute.com/video/32qXfqGEf4Qx/')).toBe(false);
    expect(isSubmittablePodcastUrl('https://tubitv.com/')).toBe(false);
    expect(isSubmittablePodcastUrl('https://tubitv.com/category/example')).toBe(false);
    expect(isSubmittablePodcastUrl('https://tubitv.com/movies/1/example-slug/extra')).toBe(false);
    expect(isSubmittablePodcastUrl('https://eviltubitv.com/movies/1/example-slug')).toBe(false);
    expect(isSubmittablePodcastUrl('https://www.france.tv/')).toBe(false);
    expect(isSubmittablePodcastUrl('https://www.france.tv/slash/')).toBe(false);
    expect(isSubmittablePodcastUrl('https://www.france.tv/slash/show.with.dots/')).toBe(false);
    expect(isSubmittablePodcastUrl('https://evilfrance.tv/slash/example-show/')).toBe(false);
    expect(isSubmittablePodcastUrl('https://notfrance.tv/slash/example-show/')).toBe(false);
    expect(isSubmittablePodcastUrl('https://www.arte.tv/')).toBe(false);
    expect(isSubmittablePodcastUrl('https://www.arte.tv/en/')).toBe(false);
    expect(isSubmittablePodcastUrl('https://www.arte.tv/fr/videos/histoire/')).toBe(false);
    expect(isSubmittablePodcastUrl('https://www.arte.tv/eng/videos/000000-001-A/example-slug/')).toBe(false);
    expect(isSubmittablePodcastUrl('https://api.arte.tv/fr/videos/RC-000000/example/')).toBe(false);
    expect(isSubmittablePodcastUrl('https://notarte.tv/fr/videos/RC-000000/example/')).toBe(false);
    expect(isSubmittablePodcastUrl('https://www.hulu.com/series/example-slug')).toBe(false);
    expect(isSubmittablePodcastUrl('https://www.hulu.com/movie/example-slug')).toBe(false);
    expect(isSubmittablePodcastUrl('https://www.hulu.com/watch/2f76adde-7bdc-409d-b1a9-a8cdcbdcbf9f')).toBe(false);
    expect(isSubmittablePodcastUrl('https://www.hulu.com/series')).toBe(false);
    expect(isSubmittablePodcastUrl('https://www.hulu.com/watch/offers')).toBe(false);
    expect(isSubmittablePodcastUrl('https://evilhulu.com/series/example-slug')).toBe(false);
    expect(isSubmittablePodcastUrl('https://www.peacocktv.com/watch/home')).toBe(false);
    expect(isSubmittablePodcastUrl('https://www.peacocktv.com/watch-online/tv')).toBe(false);
    expect(isSubmittablePodcastUrl('https://evilpeacocktv.com/watch/asset/tv/example-slug/1234567890')).toBe(false);
    expect(isSubmittablePodcastUrl('https://tv.apple.com/us/channel/apple-tv/tvs.sbd.4000')).toBe(false);
    expect(isSubmittablePodcastUrl('https://tv.apple.com/us/show/example-slug')).toBe(false);
    expect(isSubmittablePodcastUrl('https://www.zdf.de/serien')).toBe(false);
    expect(isSubmittablePodcastUrl('https://www.zdf.de/impressum')).toBe(false);
    expect(isSubmittablePodcastUrl('https://www.ardmediathek.de/filme')).toBe(false);
    expect(isSubmittablePodcastUrl('https://www.ardmediathek.de/video')).toBe(false);
    expect(isSubmittablePodcastUrl('https://www.canalplus.com/series')).toBe(false);
    expect(isSubmittablePodcastUrl('https://www.canalplus.com/series/example-slug')).toBe(false);
    expect(isSubmittablePodcastUrl('https://iview.abc.net.au/')).toBe(false);
    expect(isSubmittablePodcastUrl('https://iview.abc.net.au/categories/example')).toBe(false);
    expect(isSubmittablePodcastUrl('https://gem.cbc.ca/')).toBe(false);
    expect(isSubmittablePodcastUrl('https://gem.cbc.ca/live')).toBe(false);
    expect(isSubmittablePodcastUrl('https://gem.cbc.ca/search?q=example')).toBe(false);
    expect(isSubmittablePodcastUrl('https://gem.cbc.ca/category/documentaries')).toBe(false);
    expect(isSubmittablePodcastUrl('https://gem.cbc.ca/example-show/s01')).toBe(false);
    expect(isSubmittablePodcastUrl('https://gem.cbc.ca/example-show/s01e01/extra')).toBe(false);
    expect(isSubmittablePodcastUrl('https://gem.cbc.ca.example.test/example-slug')).toBe(false);
    expect(isSubmittablePodcastUrl('https://gem.cbc.ca/media')).toBe(false);
    expect(isSubmittablePodcastUrl('https://gem.cbc.ca/media/example-show/s01')).toBe(false);
    expect(isSubmittablePodcastUrl('https://gem.cbc.ca/media/example-show/s01e01/extra')).toBe(false);
    expect(isSubmittablePodcastUrl('https://www.rts.ch/info/example')).toBe(false);
    expect(isSubmittablePodcastUrl('https://www.rts.ch/play/tv/example-show/clips')).toBe(false);
    expect(isSubmittablePodcastUrl('https://www.rts.ch/play/tv/example-show/video')).toBe(false);
    expect(isSubmittablePodcastUrl('https://www.playsuisse.ch/')).toBe(false);
    expect(isSubmittablePodcastUrl('')).toBe(false);
  });

  it('accepts BBC News URL shapes for server rejection UX and keeps av-embeds / non-news out', () => {
    const accepted = [
      'https://bbc.co.uk/news/example-article',
      'https://bbc.com/news/example-article',
      'https://www.bbc.co.uk/news/example-article',
      'https://www.bbc.com/news/articles/example',
      'https://m.bbc.co.uk/news/example-article',
      'https://feeds.bbc.co.uk/news/example-article',
      'https://WWW.BBC.CO.UK/NEWS/EXAMPLE',
      'https://www.bbc.co.uk/news',
      'https://www.bbc.com/news/',
      'https://www.bbc.co.uk/news/av/example',
      'https://www.bbc.co.uk/news/uk-example?at_medium=RSS&at_campaign=rss',
      'https://www.bbc.co.uk/news/uk-example#comments',
      'https://news.bbc.co.uk/2/hi/example.stm',
      'https://news.bbc.co.uk/'
    ];
    for (const url of accepted) {
      expect(isSubmittablePodcastUrl(url), url).toBe(true);
      expect(classifySubmittablePodcastUrl(url), url).toBe('streaming');
    }
    const rejected = [
      'https://www.bbc.co.uk/news/av-embeds/example',
      'https://www.bbc.com/NEWS/AV-EMBEDS/example/vpid/example',
      'https://www.bbc.co.uk/newsround/example',
      'https://www.bbc.co.uk/newsbeat/example',
      'https://www.bbc.com/sport/example',
      'https://www.notbbc.co.uk/news/example',
      'https://bbc.co.uk.example.com/news/example',
      'https://www.example.com/news/example',
      'https://news.bbc.co.uk/news/av-embeds/example'
    ];
    for (const url of rejected) {
      expect(isSubmittablePodcastUrl(url), url).toBe(false);
    }
  });

    it('rejects every CBC Gem app-shell segment, bare and behind /media/, while slugs that merely start with one still match', () => {
    expect(cbcGemAppSegments.length).toBeGreaterThan(0);
    for (const segment of cbcGemAppSegments) {
      expect(segment, 'segments are joined into the regex unescaped').toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
      expect(isSubmittablePodcastUrl(`https://gem.cbc.ca/${segment}`), segment).toBe(false);
      expect(isSubmittablePodcastUrl(`https://gem.cbc.ca/${segment}/`), segment).toBe(false);
      expect(isSubmittablePodcastUrl(`https://gem.cbc.ca/${segment}?q=example`), segment).toBe(false);
      expect(isSubmittablePodcastUrl(`https://gem.cbc.ca/media/${segment}`), segment).toBe(false);
      expect(isSubmittablePodcastUrl(`https://gem.cbc.ca/${segment}-example`), segment).toBe(true);
    }
  });

  it('classifies Spotify/Apple/YouTube as podcast-service and BBC/Archive/Vimeo/Netflix/Prime as streaming', () => {
    expect(classifySubmittablePodcastUrl('https://open.spotify.com/episode/opaqueid00000000000000')).toBe('podcast-service');
    expect(classifySubmittablePodcastUrl('https://www.youtube.com/watch?v=yt123456789')).toBe('podcast-service');
    expect(classifySubmittablePodcastUrl('https://podcasts.apple.com/us/podcast/show-name/id1234567890123?i=1234567890123')).toBe('podcast-service');
    expect(classifySubmittablePodcastUrl('https://www.bbc.co.uk/sounds/play/p0example')).toBe('streaming');
    expect(classifySubmittablePodcastUrl('https://archive.org/details/example-item')).toBe('streaming');
    expect(classifySubmittablePodcastUrl('https://vimeo.com/123456789')).toBe('streaming');
    expect(classifySubmittablePodcastUrl('https://www.netflix.com/watch/80057281')).toBe('streaming');
    expect(classifySubmittablePodcastUrl('https://www.primevideo.com/detail/0EXAMPLEID00')).toBe('streaming');
    expect(classifySubmittablePodcastUrl('https://www.itv.com/watch/example-slug/1a2345')).toBe('streaming');
    expect(classifySubmittablePodcastUrl('https://www.channel4.com/programmes/example-slug')).toBe('streaming');
    expect(classifySubmittablePodcastUrl('https://fawesome.tv/movies/1/example-slug')).toBe('streaming');
    expect(classifySubmittablePodcastUrl('https://www.paramountplus.com/shows/example-slug/')).toBe('streaming');
    expect(classifySubmittablePodcastUrl('https://www.max.com/shows/example-slug')).toBe('streaming');
    expect(classifySubmittablePodcastUrl('https://www.hbomax.com/series/urn:hbo:series:example')).toBe('streaming');
    expect(classifySubmittablePodcastUrl('https://www.playsuisse.ch/watch/2261604')).toBe('streaming');
    expect(classifySubmittablePodcastUrl('https://www.playsuisse.ch/detail/4511637?locale=fr')).toBe('streaming');
    expect(classifySubmittablePodcastUrl('https://www.playsuisse.ch/show/4511637')).toBe('streaming');
    expect(classifySubmittablePodcastUrl('https://www.rts.ch/play/tv/example-show/video/example-episode')).toBe('streaming');
    expect(classifySubmittablePodcastUrl('https://www.rts.ch/play/radio/example-show/audio/example-episode')).toBe('streaming');
    expect(classifySubmittablePodcastUrl('https://www.tvnz.co.nz/shows/example-slug')).toBe('streaming');
    expect(classifySubmittablePodcastUrl('https://www.disneyplus.com/series/example-slug')).toBe('streaming');
    expect(classifySubmittablePodcastUrl('https://www.discoveryplus.com/show/example-slug')).toBe('streaming');
    expect(classifySubmittablePodcastUrl('https://www.discoveryplus.com/movie/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee')).toBe('streaming');
    expect(classifySubmittablePodcastUrl('https://www.bitchute.com/video/32qXfqGEf4Qx/')).toBe('streaming');
    expect(classifySubmittablePodcastUrl('https://www.bitchute.com/embed/32qXfqGEf4Qx')).toBe('streaming');
    expect(classifySubmittablePodcastUrl('https://tubitv.com/en-au/movies/100041774/the-family')).toBe('streaming');
    expect(classifySubmittablePodcastUrl('https://tubitv.com/movies/1')).toBe('streaming');
    expect(classifySubmittablePodcastUrl('https://tubitv.com/video/1')).toBe('streaming');
    expect(classifySubmittablePodcastUrl('https://tubitv.com/movies/1/example-slug?ref=share')).toBe('streaming');
    expect(classifySubmittablePodcastUrl('https://www.france.tv/slash/example-show/')).toBe('streaming');
    expect(classifySubmittablePodcastUrl('https://www.france.tv/slash/example-show/8847336-example-episode.html')).toBe('streaming');
    expect(classifySubmittablePodcastUrl('https://www.france.tv/slash/example-show/?utm_source=share')).toBe('streaming');
    expect(classifySubmittablePodcastUrl('https://www.france.tv/slash/example-show/#frag')).toBe('streaming');
    expect(classifySubmittablePodcastUrl(
      'https://www.france.tv/societe/8887125-hors-cadre-elle-est-nee-dans-une-secte-pedophile.html'
    )).toBe('streaming');
    expect(classifySubmittablePodcastUrl('https://www.arte.tv/en/videos/000000-001-A/example-slug/')).toBe('streaming');
    expect(classifySubmittablePodcastUrl('https://www.arte.tv/de/videos/RC-000000/example-collection/')).toBe('streaming');
    expect(classifySubmittablePodcastUrl('https://www.hulu.com/series/example-slug')).toBeUndefined();
    expect(classifySubmittablePodcastUrl('https://www.peacocktv.com/watch/asset/tv/example-slug/1234567890')).toBe('streaming');
    expect(classifySubmittablePodcastUrl('https://tv.apple.com/us/show/example-slug/umc.cmc.exampleid000000000000')).toBe('streaming');
    expect(classifySubmittablePodcastUrl('https://www.zdf.de/serien/example-slug')).toBe('streaming');
    expect(classifySubmittablePodcastUrl('https://www.ardmediathek.de/video/Y3JpZDovL2V4YW1wbGUvaWQ')).toBe('streaming');
    expect(classifySubmittablePodcastUrl('https://www.canalplus.com/series/example-slug/h/12345_67890')).toBe('streaming');
    expect(classifySubmittablePodcastUrl('https://iview.abc.net.au/video/LE1717H003S00')).toBe('streaming');
    expect(classifySubmittablePodcastUrl('https://gem.cbc.ca/example-slug')).toBe('streaming');
    expect(classifySubmittablePodcastUrl('https://example.test/watch/1')).toBeUndefined();
  });

  it('treats scheme-relative Spotify URLs as submittable', () => {
    const parsed = parseSubmittablePodcastUrl('//open.spotify.com/episode/opaqueid00000000000000');
    expect(parsed?.href).toBe('https://open.spotify.com/episode/opaqueid00000000000000');
  });

  it('compares episode identity after parsing query noise', () => {
    const a = new URL('https://www.youtube.com/watch?v=yt123456789&feature=share');
    const b = new URL('https://www.youtube.com/watch?v=yt123456789');
    expect(urlsReferToSameEpisode(a, b)).toBe(true);
  });

  it('reads a URL from a uri-list data transfer', () => {
    const dataTransfer = {
      getData: (type: string) => type === 'text/uri-list'
        ? '#comment\nhttps://vimeo.com/123456789'
        : ''
    } as DataTransfer;

    expect(extractUrlFromDataTransfer(dataTransfer)).toBe('https://vimeo.com/123456789');
  });
});
