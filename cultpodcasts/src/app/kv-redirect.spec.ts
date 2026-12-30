import { describe, expect, it } from 'vitest';
import { GuidService } from './guid.service';
import { RedirectLookup, renamedSeriesRedirect } from './kv-redirect';

function store(entries: Record<string, string>): RedirectLookup & { keys: string[] } {
  const keys: string[] = [];
  return {
    keys,
    get: async (key: string) => {
      keys.push(key);
      return entries[key] ?? null;
    }
  };
}

const origin = 'https://example.test';

describe('renamedSeriesRedirect', () => {
  it('keeps the podcast redirect: bare KV key, rest of the path kept', async () => {
    const kv = store({ 'Old Show': 'New Show' });
    const target = await renamedSeriesRedirect(new URL(`${origin}/podcast/Old%20Show/episode-1`), kv);
    expect(kv.keys).toEqual(['Old Show']);
    expect(target?.pathname).toBe('/podcast/New%20Show/episode-1');
  });

  it('encodes the new podcast name, so "/", "?" and "#" stay part of it (website#882)', async () => {
    const kv = store({ 'Old Show': 'AC/DC? #1 100%' });
    const target = await renamedSeriesRedirect(new URL(`${origin}/podcast/Old%20Show/episode-1`), kv);
    expect(target?.href).toBe(`${origin}/podcast/AC%2FDC%3F%20%231%20100%25/episode-1`);
  });

  it('keeps the query string on the podcast redirect (website#882)', async () => {
    const kv = store({ 'Old Show': 'New Show' });
    const target = await renamedSeriesRedirect(new URL(`${origin}/podcast/Old%20Show/episode-1?ref=x&page=2`), kv);
    expect(target?.href).toBe(`${origin}/podcast/New%20Show/episode-1?ref=x&page=2`);
  });

  it('returns null for a malformed podcast escape instead of throwing', async () => {
    const kv = store({});
    await expect(renamedSeriesRedirect(new URL(`${origin}/podcast/%E0/episode`), kv)).resolves.toBeNull();
    expect(kv.keys).toEqual([]);
  });

  it('returns null for a podcast with no KV entry', async () => {
    expect(await renamedSeriesRedirect(new URL(`${origin}/podcast/Same`), store({}))).toBeNull();
  });

  it('redirects /news/{old} via KV key news/{old}', async () => {
    const kv = store({ 'news/Old Desk': 'New Desk' });
    const target = await renamedSeriesRedirect(new URL(`${origin}/news/Old%20Desk`), kv);
    expect(kv.keys).toEqual(['news/Old Desk']);
    expect(target?.href).toBe(`${origin}/news/New%20Desk`);
  });

  it('redirects /tv/{old}/ via KV key tv/{old} and keeps the query string', async () => {
    const kv = store({ 'tv/Old Nightly': 'New Nightly' });
    const target = await renamedSeriesRedirect(new URL(`${origin}/tv/Old%20Nightly/?ref=x`), kv);
    expect(target?.href).toBe(`${origin}/tv/New%20Nightly?ref=x`);
  });

  it('does not use the podcast key space for hubs', async () => {
    const kv = store({ 'Old Desk': 'Podcast Name' });
    expect(await renamedSeriesRedirect(new URL(`${origin}/news/Old%20Desk`), kv)).toBeNull();
    expect(kv.keys).toEqual(['news/Old Desk']);
  });

  it('ignores /news and other prefixes without a KV read', async () => {
    const kv = store({ 'news/Desk': 'Other', 'film/Desk': 'Other', 'tv/Desk': 'Other' });
    for (const path of ['/film/', '/film', '/news/', '/news', '/subject/Desk']) {
      expect(await renamedSeriesRedirect(new URL(origin + path), kv)).toBeNull();
    }
    expect(kv.keys).toEqual([]);
  });

  it('skips self-redirects, names with "/", and malformed escapes', async () => {
    const kv = store({ 'news/Loop': 'Loop', 'tv/Slash': 'A/B' });
    expect(await renamedSeriesRedirect(new URL(`${origin}/news/Loop`), kv)).toBeNull();
    expect(await renamedSeriesRedirect(new URL(`${origin}/tv/Slash`), kv)).toBeNull();
    expect(await renamedSeriesRedirect(new URL(`${origin}/news/%E0%A4%A`), kv)).toBeNull();
  });

  it('does not redirect a TV item path for a same-kind rename', async () => {
    const kv = store({ 'tv/Desk': 'Other' });
    expect(await renamedSeriesRedirect(new URL(`${origin}/tv/Desk/episode-1`), kv)).toBeNull();
    expect(kv.keys).toEqual(['tv/Desk']);
  });
});

describe('renamedSeriesRedirect: a TV show that became a NewsShow (RPP #1652, nested value)', () => {
  const guids = new GuidService();
  const playable = '00112233-4455-4677-8899-aabbccddeeff';
  const kv = () => store({ 'tv/bbc-panorama': 'news/BBC News/Panorama' });

  it('redirects the old TV hub to the nested news show hub, keeping the query string', async () => {
    const store1 = kv();
    const target = await renamedSeriesRedirect(new URL(`${origin}/tv/bbc-panorama?ref=x`), store1);
    expect(store1.keys).toEqual(['tv/bbc-panorama']);
    expect(target?.href).toBe(`${origin}/news/BBC%20News/Panorama?ref=x`);
  });

  it('redirects an old TV episode to the nested show path, re-prefixing the short id as a news report id in one hop', async () => {
    const target = await renamedSeriesRedirect(
      new URL(`${origin}/tv/bbc-panorama/${guids.toCatalogueShortId(playable, 'TvShowEpisode')}?t=1`),
      kv()
    );
    expect(target?.href).toBe(`${origin}/news/BBC%20News/Panorama/${guids.toCatalogueShortId(playable, 'NewsReport')}?t=1`);
    expect(guids.parseCatalogueShortId(target!.pathname.split('/')[4])).toEqual({ id: playable, contentKind: 'NewsReport' });
  });

  it('keeps an id that is not a TV episode short id as it is', async () => {
    const unprefixed = guids.toBase64(playable);
    for (const id of [unprefixed, 'not-a-short-id']) {
      const target = await renamedSeriesRedirect(new URL(`${origin}/tv/bbc-panorama/${id}`), kv());
      expect(target?.pathname).toBe(`/news/BBC%20News/Panorama/${id}`);
    }
  });

  it('accepts a trailing slash and already-encoded names with an ampersand', async () => {
    const store2 = store({ 'tv/Law & Order': 'news/Desk & Co/Fixture & Brief' });
    const target = await renamedSeriesRedirect(new URL(`${origin}/tv/Law%20%26%20Order/`), store2);
    expect(target?.pathname).toBe('/news/Desk%20%26%20Co/Fixture%20%26%20Brief');
  });

  it('leaves a TV show with no KV entry, and a news path, alone', async () => {
    const store3 = kv();
    expect(await renamedSeriesRedirect(new URL(`${origin}/tv/Other%20Show/episode-1`), store3)).toBeNull();
    expect(await renamedSeriesRedirect(new URL(`${origin}/tv/Other%20Show`), store3)).toBeNull();
    expect(await renamedSeriesRedirect(new URL(`${origin}/news/BBC%20News/Panorama`), store3)).toBeNull();
    expect(await renamedSeriesRedirect(new URL(`${origin}/news/BBC%20News/Panorama/episode-1`), store3)).toBeNull();
    // A nested news path now probes the organisation and show keys (RPP #1414); neither is in this store.
    expect(store3.keys).toEqual([
      'tv/Other Show', 'tv/Other Show',
      'news/BBC News', 'newsshow/Panorama',
      'news/BBC News', 'newsshow/Panorama'
    ]);
  });

  it('ignores a value that is neither news/{org}/{show} nor the legacy news/{show}, and a malformed escape', async () => {
    const store4 = store({ 'tv/Bad': 'tv/Else', 'tv/Deep': 'news/a/b/c', 'tv/Blank': 'news/', 'tv/BlankShow': 'news/a/' });
    for (const path of ['/tv/Bad/episode-1', '/tv/Deep/episode-1', '/tv/Blank/episode-1', '/tv/BlankShow/episode-1', '/tv/%E0%A4%A/episode-1']) {
      expect(await renamedSeriesRedirect(new URL(origin + path), store4)).toBeNull();
    }
  });
});

describe('renamedSeriesRedirect: the legacy flat news/{show} KV value (transition until RPP rewrites it)', () => {
  const guids = new GuidService();
  const playable = '00112233-4455-4677-8899-aabbccddeeff';
  const kv = () => store({ 'tv/bbc-panorama': 'news/panorama' });

  it('still redirects to the flat target, which cannot name the organisation (a dead end once the flat route is dropped)', async () => {
    const hub = await renamedSeriesRedirect(new URL(`${origin}/tv/bbc-panorama?ref=x`), kv());
    expect(hub?.href).toBe(`${origin}/news/panorama?ref=x`);
    const item = await renamedSeriesRedirect(
      new URL(`${origin}/tv/bbc-panorama/${guids.toCatalogueShortId(playable, 'TvShowEpisode')}`),
      kv()
    );
    expect(item?.pathname).toBe(`/news/panorama/${guids.toCatalogueShortId(playable, 'NewsReport')}`);
  });

  it('prefers the nested reading when the value has two names', async () => {
    const target = await renamedSeriesRedirect(new URL(`${origin}/tv/bbc-panorama`), store({ 'tv/bbc-panorama': 'news/BBC News/Panorama' }));
    expect(target?.pathname).toBe('/news/BBC%20News/Panorama');
  });
});

describe('renamedSeriesRedirect: a renamed organisation keeps the rest of the path; a renamed show is looked up (RPP #1414)', () => {
  const guids = new GuidService();
  const playable = '00112233-4455-4677-8899-aabbccddeeff';
  const reportId = guids.toCatalogueShortId(playable, 'NewsReport');
  const org = { 'news/Old Org': 'New Org' };
  const show = { 'newsshow/Old Show': 'New Show' };

  const cases: { name: string; path: string; kv: Record<string, string>; expected: string | null; keys: string[] }[] = [
    { name: 'org only', path: '/news/Old%20Org', kv: org, expected: '/news/New%20Org', keys: ['news/Old Org'] },
    { name: 'org/show, org renamed', path: '/news/Old%20Org/Some%20Show', kv: org, expected: '/news/New%20Org/Some%20Show', keys: ['news/Old Org', 'newsshow/Some Show'] },
    { name: 'org/show/id, org renamed', path: `/news/Old%20Org/Some%20Show/${reportId}`, kv: org, expected: `/news/New%20Org/Some%20Show/${reportId}`, keys: ['news/Old Org', 'newsshow/Some Show'] },
    { name: 'org/id (desk report), org renamed: no show probe', path: `/news/Old%20Org/${reportId}`, kv: org, expected: `/news/New%20Org/${reportId}`, keys: ['news/Old Org'] },
    { name: 'org/unprefixed id (desk report): no show probe', path: `/news/Old%20Org/${guids.toBase64(playable)}`, kv: org, expected: `/news/New%20Org/${guids.toBase64(playable)}`, keys: ['news/Old Org'] },
    { name: 'both renamed, org/show', path: '/news/Old%20Org/Old%20Show', kv: { ...org, ...show }, expected: '/news/New%20Org/New%20Show', keys: ['news/Old Org', 'newsshow/Old Show'] },
    { name: 'both renamed, org/show/id', path: `/news/Old%20Org/Old%20Show/${reportId}`, kv: { ...org, ...show }, expected: `/news/New%20Org/New%20Show/${reportId}`, keys: ['news/Old Org', 'newsshow/Old Show'] },
    { name: 'only the show renamed, org kept', path: `/news/Same%20Org/Old%20Show/${reportId}`, kv: show, expected: `/news/Same%20Org/New%20Show/${reportId}`, keys: ['news/Same Org', 'newsshow/Old Show'] },
    { name: 'only the show renamed, show hub', path: '/news/Same%20Org/Old%20Show', kv: show, expected: '/news/Same%20Org/New%20Show', keys: ['news/Same Org', 'newsshow/Old Show'] },
    { name: 'neither renamed', path: '/news/Same%20Org/Some%20Show/x', kv: {}, expected: null, keys: ['news/Same Org', 'newsshow/Some Show'] },
    { name: 'encoded names with ampersand and non-ASCII', path: '/news/Caf%C3%A9%20%26%20Co/Law%20%26%20Order', kv: { 'news/Café & Co': 'Brasserie & Co', 'newsshow/Law & Order': 'Law & Order: SVU' }, expected: '/news/Brasserie%20%26%20Co/Law%20%26%20Order%3A%20SVU', keys: ['news/Café & Co', 'newsshow/Law & Order'] },
    { name: 'trailing slash after the org only is dropped, as the hub always did', path: '/news/Old%20Org/', kv: org, expected: '/news/New%20Org', keys: ['news/Old Org'] },
    { name: 'trailing slash after a deeper path is kept', path: '/news/Old%20Org/Some%20Show/', kv: org, expected: '/news/New%20Org/Some%20Show/', keys: ['news/Old Org', 'newsshow/Some Show'] },
    { name: 'a segment after the id is kept byte for byte', path: `/news/Old%20Org/Some%20Show/${reportId}/extra`, kv: org, expected: `/news/New%20Org/Some%20Show/${reportId}/extra`, keys: ['news/Old Org', 'newsshow/Some Show'] },
    { name: 'unusable values (blank, same, with a slash) are ignored', path: '/news/A/B', kv: { 'news/A': 'A', 'newsshow/B': 'x/y' }, expected: null, keys: ['news/A', 'newsshow/B'] },
    { name: 'blank values are ignored', path: '/news/A/B', kv: { 'news/A': '  ', 'newsshow/B': '' }, expected: null, keys: ['news/A', 'newsshow/B'] }
  ];

  for (const c of cases) {
    it(`301s once: ${c.name}`, async () => {
      const kv = store(c.kv);
      const target = await renamedSeriesRedirect(new URL(origin + c.path), kv);
      expect(target ? target.pathname : null).toBe(c.expected);
      expect(kv.keys).toEqual(c.keys);
    });
  }

  it('keeps the query string on every path shape', async () => {
    const kv = store({ ...org, ...show });
    const target = await renamedSeriesRedirect(new URL(`${origin}/news/Old%20Org/Old%20Show/${reportId}?ref=x&t=1`), kv);
    expect(target?.href).toBe(`${origin}/news/New%20Org/New%20Show/${reportId}?ref=x&t=1`);
    const hub = await renamedSeriesRedirect(new URL(`${origin}/news/Old%20Org?ref=x`), store(org));
    expect(hub?.href).toBe(`${origin}/news/New%20Org?ref=x`);
  });

  it('an id spelled with a percent escape is still an id: no show read (the router sees it decoded)', async () => {
    const escaped = `%${reportId.charCodeAt(0).toString(16).toUpperCase()}${reportId.slice(1)}`;
    expect(decodeURIComponent(escaped)).toBe(reportId);
    const kv = store(org);
    const target = await renamedSeriesRedirect(new URL(`${origin}/news/Old%20Org/${escaped}`), kv);
    expect(target?.pathname).toBe(`/news/New%20Org/${escaped}`);
    expect(kv.keys).toEqual(['news/Old Org']);
  });

  it('known limit (news-routes.ts): a show whose name is a 22-character base64url string reads as an id, so only the org key is read and a rename of that show is not redirected', async () => {
    const idLike = guids.toBase64(playable);
    expect(idLike).toHaveLength(22);
    const kv = store({ [`newsshow/${idLike}`]: 'New Show' });
    expect(await renamedSeriesRedirect(new URL(`${origin}/news/Same%20Org/${idLike}`), kv)).toBeNull();
    expect(kv.keys).toEqual(['news/Same Org']);
  });

  it('does not read the show key for the organisation hub, /news or /news/', async () => {
    for (const path of ['/news/Old%20Org', '/news', '/news/']) {
      const kv = store(org);
      await renamedSeriesRedirect(new URL(origin + path), kv);
      expect(kv.keys.filter(k => k.startsWith('newsshow/'))).toEqual([]);
    }
  });

  it('a malformed escape in the organisation segment is ignored; in the show segment only the show is skipped', async () => {
    const bad = store(show);
    expect(await renamedSeriesRedirect(new URL(`${origin}/news/%E0%A4%A/Old%20Show`), bad)).toBeNull();
    expect(bad.keys).toEqual([]);
    const kv = store(org);
    const target = await renamedSeriesRedirect(new URL(`${origin}/news/Old%20Org/%E0%A4%A`), kv);
    expect(target?.pathname).toBe('/news/New%20Org/%E0%A4%A');
    expect(kv.keys).toEqual(['news/Old Org']);
  });

  it('reads both keys in parallel, before either result is awaited', async () => {
    const started: string[] = [];
    const lookup: RedirectLookup = {
      get: key => {
        started.push(key);
        return new Promise(() => {});
      }
    };
    void renamedSeriesRedirect(new URL(`${origin}/news/Old%20Org/Old%20Show`), lookup);
    await Promise.resolve();
    expect(started).toEqual(['news/Old Org', 'newsshow/Old Show']);
  });

  it('fails open: a KV error or a missing binding passes the request through', async () => {
    const throwing: RedirectLookup = { get: () => Promise.reject(new Error('kv down')) };
    const syncThrowing: RedirectLookup = { get: () => { throw new Error('boom'); } };
    for (const lookup of [throwing, syncThrowing, undefined as unknown as RedirectLookup]) {
      expect(await renamedSeriesRedirect(new URL(`${origin}/news/Old%20Org/Old%20Show/${reportId}`), lookup)).toBeNull();
      expect(await renamedSeriesRedirect(new URL(`${origin}/news/Old%20Org`), lookup)).toBeNull();
    }
  });

  it('one failing read does not stop the other from redirecting', async () => {
    const lookup: RedirectLookup = {
      get: async key => {
        if (key.startsWith('newsshow/')) {
          throw new Error('kv down');
        }
        return 'New Org';
      }
    };
    const target = await renamedSeriesRedirect(new URL(`${origin}/news/Old%20Org/Some%20Show`), lookup);
    expect(target?.pathname).toBe('/news/New%20Org/Some%20Show');
  });

  it('does not change podcast or tv behaviour, and a film reads only its own key', async () => {
    const kv = store({ 'Old Show': 'New Show', 'tv/Old': 'New', 'news/Old': 'x', 'film/Old': 'y' });
    expect((await renamedSeriesRedirect(new URL(`${origin}/podcast/Old%20Show/e1`), kv))?.pathname).toBe('/podcast/New%20Show/e1');
    expect((await renamedSeriesRedirect(new URL(`${origin}/tv/Old`), kv))?.pathname).toBe('/tv/New');
    expect(await renamedSeriesRedirect(new URL(`${origin}/tv/Old/e1`), kv)).toBeNull();
    expect((await renamedSeriesRedirect(new URL(`${origin}/film/Old/e1`), kv))?.pathname).toBe('/film/y');
  });
});
