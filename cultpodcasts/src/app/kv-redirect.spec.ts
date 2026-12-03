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

  it('ignores news item paths, /film/ and other prefixes without a KV read', async () => {
    const kv = store({ 'news/Desk': 'Other', 'film/Desk': 'Other', 'tv/Desk': 'Other' });
    for (const path of ['/news/Desk/report-1', '/film/Desk', '/news/', '/news', '/subject/Desk']) {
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
    expect(store3.keys).toEqual(['tv/Other Show', 'tv/Other Show']);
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
