import { describe, expect, it } from 'vitest';
import { GuidService } from './guid.service';
import {
  ATTACHED_EPISODE_REDIRECT_CACHE_CONTROL,
  ShortLinkFetch,
  attachedEpisodeRedirectPath
} from './attached-episode-redirect';

const shortener = 'https://s.cultpodcasts.com';
const siteHosts = ['cultpodcasts.com', 'www.cultpodcasts.com'];

/**
 * Real, unfollowed answers of s.cultpodcasts.com on 18 Dec 2026 for the already-attached S1 items (read-only probe;
 * the Location is the absolute site URL RPP's `IShortnerService.Redirect` stored).
 */
const real = [
  {
    id: '158a8e1a-87d0-4cd2-be7e-d990bedd8752', key: 'Go6KFdCH0ky_ftmQvt2HUg',
    location: 'https://cultpodcasts.com/tv/Unveiling%20Andrew%20Cohen%20-%20How%20I%20Created%20A%20Cult%20-%20S01%20EP01%20-%20Cult%20Documentary/dPnydh4orDZJkK4f0XhC-mA',
    path: '/tv/Unveiling%20Andrew%20Cohen%20-%20How%20I%20Created%20A%20Cult%20-%20S01%20EP01%20-%20Cult%20Documentary/dPnydh4orDZJkK4f0XhC-mA'
  },
  {
    id: '24c9a33e-7d63-4ab2-ae1e-5c5beb23594c', key: 'PqPJJGN9skquHlxb6yNZTA',
    location: 'https://cultpodcasts.com/film/Epstein%20Files%3A%20Power%2C%20Money%2C%20Human%20Trafficking/ZlPBit8bjwtDuXLpBJcL3nk',
    path: '/film/Epstein%20Files%3A%20Power%2C%20Money%2C%20Human%20Trafficking/ZlPBit8bjwtDuXLpBJcL3nk'
  },
  {
    id: 'c1d137da-4314-4c0c-941e-f60f8c5b7d7f', key: '2jfRwRRDDEyUHvYPjFt9fw',
    location: 'https://cultpodcasts.com/news/CULT%20LEADER%20JIM%20JONES%20%20%20JONESTOWN%20%22PEOPLES%20TEMPLE%20PRESS%20CONFERENCE%201978/bmuvbZOD_idNliilyWv0Mac',
    path: '/news/CULT%20LEADER%20JIM%20JONES%20%20%20JONESTOWN%20%22PEOPLES%20TEMPLE%20PRESS%20CONFERENCE%201978/bmuvbZOD_idNliilyWv0Mac'
  },
  {
    id: 'ee149410-aea7-46c1-adcb-8263fa72e883', key: 'EJQU7qeuwUaty4Jj_nLogw',
    location: 'https://cultpodcasts.com/tv/How%20To%20Escape%20A%20Cult%3A%20Ex%E2%80%99s%20Members%20Of%20Warren%20Jeff%E2%80%99s%20Fundamentalist%20Mormon%20Church%20Tell%20Their%20Stories/dN5WxFZ_yg9Dn-xEkhL2tOQ',
    path: '/tv/How%20To%20Escape%20A%20Cult%3A%20Ex%E2%80%99s%20Members%20Of%20Warren%20Jeff%E2%80%99s%20Fundamentalist%20Mormon%20Church%20Tell%20Their%20Stories/dN5WxFZ_yg9Dn-xEkhL2tOQ'
  }
];

/** A stub shortener: one record per key, answering `status` + Location without following it. */
function stub(records: Record<string, { status: number; location?: string }>) {
  const calls: { url: string; init: { redirect: string } }[] = [];
  const fetchShort: ShortLinkFetch = async (url, init) => {
    calls.push({ url, init });
    const key = url.substring(shortener.length + 1);
    const record = records[key];
    if (!record) {
      return { status: 404, headers: { get: () => null } };
    }
    return { status: record.status, headers: { get: (name: string) => name.toLowerCase() === 'location' ? record.location ?? null : null } };
  };
  return { fetchShort, calls };
}

const key = 'Go6KFdCH0ky_ftmQvt2HUg';
const run = (fetchShort: ShortLinkFetch, shortId = key, search = '', timeoutMs = 1500) =>
  attachedEpisodeRedirectPath(shortId, search, { shortener, siteHosts, fetchShort, timeoutMs });

describe('attachedEpisodeRedirectPath', () => {
  const guids = new GuidService();

  for (const item of real) {
    it(`maps the real shortener answer for attached episode ${item.id.substring(0, 8)} to ${item.path.split('/')[1]} page`, async () => {
      expect(guids.toBase64(item.id)).toBe(item.key);
      const { fetchShort, calls } = stub({ [item.key]: { status: 302, location: item.location } });
      expect(await run(fetchShort, item.key)).toBe(item.path);
      expect(calls.map(c => c.url)).toEqual([`${shortener}/${item.key}`]);
    });
  }

  it('keeps the query string of the old link on the redirect path', async () => {
    const { fetchShort } = stub({ [key]: { status: 302, location: real[0].location } });
    expect(await run(fetchShort, key, '?utm_source=x&a=b')).toBe(`${real[0].path}?utm_source=x&a=b`);
  });

  it('accepts a relative same-site Location and every redirect status', async () => {
    for (const status of [301, 302, 303, 307, 308]) {
      const { fetchShort } = stub({ [key]: { status, location: '/film/Some%20Film/ZlPBit8bjwtDuXLpBJcL3nk' } });
      expect(await run(fetchShort)).toBe('/film/Some%20Film/ZlPBit8bjwtDuXLpBJcL3nk');
    }
  });

  it('never follows the shortener redirect (one hop only)', async () => {
    const { fetchShort, calls } = stub({ [key]: { status: 302, location: real[0].location } });
    await run(fetchShort);
    expect(calls).toHaveLength(1);
    expect(calls[0].init.redirect).toBe('manual');
  });

  it('does not redirect when the shortener has no record (404): unchanged soft behaviour', async () => {
    expect(await run(stub({}).fetchShort)).toBeNull();
  });

  it('does not redirect a record that points back at a /podcast page (no loop: a live episode record)', async () => {
    const { fetchShort } = stub({ [key]: { status: 302, location: 'https://cultpodcasts.com/podcast/TODAY/CaRqJdUVLUihiqlISFaMVQ' } });
    expect(await run(fetchShort)).toBeNull();
  });

  it('does not redirect to an external URL (YouTube / Spotify / other host)', async () => {
    for (const location of [
      'https://www.youtube.com/watch?v=abc',
      'https://open.spotify.com/episode/x',
      'https://evil.example/film/x/y',
      'https://cultpodcasts.com.evil.example/film/x/y',
      '//evil.example/film/x/y',
      'http://cultpodcasts.com/film/x/y',
      'https://user@evil.example/film/x/y',
      'javascript:alert(1)'
    ]) {
      const { fetchShort } = stub({ [key]: { status: 302, location } });
      expect(await run(fetchShort), location).toBeNull();
    }
  });

  it('only redirects to a film, tv or news item page (a hub, root, search or other path is ignored)', async () => {
    for (const location of [
      'https://cultpodcasts.com/',
      'https://cultpodcasts.com/film',
      'https://cultpodcasts.com/tv/OnlyHub',
      'https://cultpodcasts.com/search?q=x',
      'https://cultpodcasts.com/podcast/x/y',
      'https://cultpodcasts.com/filmx/a/b',
      'https://cultpodcasts.com/film//b',
      'https://cultpodcasts.com/film/a/%2e%2e/%2e%2e/podcast/x'
    ]) {
      const { fetchShort } = stub({ [key]: { status: 302, location } });
      expect(await run(fetchShort), location).toBeNull();
    }
  });

  it('does not redirect on a non-redirect status even with a Location header', async () => {
    const { fetchShort } = stub({ [key]: { status: 200, location: real[0].location } });
    expect(await run(fetchShort)).toBeNull();
  });

  it('does not redirect on a redirect status with no Location', async () => {
    const { fetchShort } = stub({ [key]: { status: 302 } });
    expect(await run(fetchShort)).toBeNull();
  });

  it('fails open when the shortener read throws or rejects', async () => {
    expect(await run(() => { throw new Error('sync'); })).toBeNull();
    expect(await run(() => Promise.reject(new Error('network')))).toBeNull();
  });

  it('fails open when the shortener does not answer within the timeout, aborting the request', async () => {
    let aborted = false;
    const hang: ShortLinkFetch = (_url, init) => new Promise((_resolve, reject) => {
      init.signal.addEventListener('abort', () => { aborted = true; reject(new Error('aborted')); });
    });
    expect(await run(hang, key, '', 20)).toBeNull();
    expect(aborted).toBe(true);
  });

  it('validates the id before any outbound request (SSRF / open redirect): no fetch for a non 22-char base64url id', async () => {
    for (const bad of ['', 'short', `${key}x`, `${key}/..`, 'Go6KFdCH0ky_ftmQvt2Hg=', '../etc/passwd', 'Go6KFdCH0ky_ftmQvt2H?', 'f' + key, 'http://evil.example', 'Go6KFdCH0ky ftmQvt2HUg', '00112233-4455-4677-8899-aabbccddeeff']) {
      const { fetchShort, calls } = stub({});
      expect(await run(fetchShort, bad), bad).toBeNull();
      expect(calls, bad).toEqual([]);
    }
  });

  it('builds the outbound URL only from the fixed shortener origin and the validated id', async () => {
    const { fetchShort, calls } = stub({});
    await run(fetchShort, key, '?q=ignored');
    expect(calls.map(c => c.url)).toEqual([`${shortener}/${key}`]);
  });

  it('uses a short public cache lifetime because an undone batch re-points the target', () => {
    expect(ATTACHED_EPISODE_REDIRECT_CACHE_CONTROL).toBe('public, max-age=300');
  });
});
