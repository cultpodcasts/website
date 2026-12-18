import { describe, expect, it } from 'vitest';
import { CatalogueParentDto, NewsOrganisationDto } from './catalogue-parent.interface';
import { additionalYouTubeChannelRows, additionalYouTubeChannelsError, catalogueParentChanges, catalogueParentEditModel, catalogueParentSocialError, historyDateText, newsOrganisationChanges, newsOrganisationEditModel, normaliseAdditionalYouTubeChannels, isValidAppleIdText, isValidDurationText, isValidImdbIdText, isValidNumericIdText, removesCatalogueParent, subjectOptions, textToList } from './catalogue-parent-edit';
import { CatalogueHub, hubApiRoot, hubForParentKind, hubParentKind, hubParentLabel, hubPathCommands } from './catalogue-hub';
import { CatalogueParentKind } from './catalogue-parent-kind.enum';

const outlet: CatalogueParentDto = {
  id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
  name: 'Desk',
  publisher: 'Desk Media',
  description: null,
  language: null,
  removed: false,
  twitterHandle: '@desk',
  knownTerms: ['alpha', 'beta'],
  ignoredSubjects: null,
  imdbId: 'tt0000001',
  tvdbId: 321,
  tmdbId: null
};

describe('catalogueParentChanges social handles (website#791)', () => {
  it('catalogue-parent PATCH sends the normalised handle', () => {
    const model = catalogueParentEditModel({ ...outlet, twitterHandle: null, blueskyHandle: null, hashTag: null } as CatalogueParentDto);
    model.twitterHandle = 'sheffieldstar';
    model.blueskyHandle = ' star.example.com ';
    model.hashTag = 'sheffield';

    expect(catalogueParentChanges(outlet, model, false)).toMatchObject({
      twitterHandle: '@sheffieldstar',
      blueskyHandle: '@star.example.com',
      hashTag: '#sheffield'
    });
  });

  it('catalogue-parent PATCH sends a dotted Bluesky handle with its @ and never appends a suffix', () => {
    const model = catalogueParentEditModel({ ...outlet, blueskyHandle: null } as CatalogueParentDto);
    model.blueskyHandle = 'name.bsky.social';
    expect(catalogueParentChanges(outlet, model, false)).toMatchObject({ blueskyHandle: '@name.bsky.social' });
  });

  it('catalogueParentSocialError flags a bare no-dot Bluesky name and accepts dotted handles', () => {
    expect(catalogueParentSocialError({ twitterHandle: '', blueskyHandle: 'name' })).toContain('@name');
    expect(catalogueParentSocialError({ twitterHandle: '', blueskyHandle: '@name' })).toContain('@name');
    expect(catalogueParentSocialError({ twitterHandle: '', blueskyHandle: 'name.bsky.social' })).toBeNull();
    expect(catalogueParentSocialError({ twitterHandle: '', blueskyHandle: '@my.domain.com' })).toBeNull();
  });

  it('heals a stored unprefixed handle: the PATCH carries the prefixed value', () => {
    const stored: CatalogueParentDto = { ...outlet, twitterHandle: 'sheffieldstar' };
    expect(catalogueParentChanges(stored, catalogueParentEditModel(stored), false)).toEqual({ twitterHandle: '@sheffieldstar' });
  });

  it('leaves an already prefixed handle out of the PATCH', () => {
    expect(catalogueParentChanges(outlet, catalogueParentEditModel(outlet), true)).toEqual({});
  });
});

describe('catalogueParentChanges', () => {
  it('sends nothing when the form is unchanged', () => {
    expect(catalogueParentChanges(outlet, catalogueParentEditModel(outlet), false)).toEqual({});
  });

  it('clears Index All Episodes when Episode Include Title Regex is non-empty (backend mutual exclusion)', () => {
    const withIndexAll: CatalogueParentDto = { ...outlet, indexAllEpisodes: true };
    const model = catalogueParentEditModel(withIndexAll);
    model.episodeIncludeTitleRegex = '\\bDateline\\b';
    expect(catalogueParentChanges(withIndexAll, model, false)).toEqual({
      episodeIncludeTitleRegex: '\\bDateline\\b',
      indexAllEpisodes: false
    });
  });

  it('sends only edited fields; a cleared string is "" and a cleared list is []', () => {
    const model = catalogueParentEditModel(outlet);
    model.twitterHandle = '';
    model.description = '  New text ';
    model.knownTerms = '';
    model.ignoredSubjects = ['One', 'Two'];
    model.removed = true;
    expect(catalogueParentChanges(outlet, model, false)).toEqual({
      twitterHandle: '',
      description: 'New text',
      knownTerms: [],
      ignoredSubjects: ['One', 'Two'],
      removed: true
    });
  });

  it('sends indexRemoved true when toggled on, and false when cleared so the server nulls it (RPP #1606)', () => {
    const withFlag: CatalogueParentDto = { ...outlet, indexRemoved: null };
    const on = catalogueParentEditModel(withFlag);
    on.indexRemoved = true;
    expect(catalogueParentChanges(withFlag, on, false)).toEqual({ indexRemoved: true });

    const clearing = catalogueParentEditModel({ ...outlet, indexRemoved: true });
    clearing.indexRemoved = false;
    expect(catalogueParentChanges({ ...outlet, indexRemoved: true }, clearing, false)).toEqual({ indexRemoved: false });
  });

  it('loads indexRemoved as false when the API omits or nulls it', () => {
    expect(catalogueParentEditModel(outlet).indexRemoved).toBe(false);
    expect(catalogueParentEditModel({ ...outlet, indexRemoved: null }).indexRemoved).toBe(false);
    expect(catalogueParentEditModel({ ...outlet, indexRemoved: true }).indexRemoved).toBe(true);
  });

  it('only diffs imdbId/tvdbId/tmdbId for TV shows; blank clears ("", 0, 0)', () => {
    const model = catalogueParentEditModel(outlet);
    model.imdbId = '';
    model.tvdbId = '';
    model.tmdbId = ' 99 ';
    expect(catalogueParentChanges(outlet, model, false)).toEqual({});
    expect(catalogueParentChanges(outlet, model, true)).toEqual({ imdbId: '', tvdbId: 0, tmdbId: 99 });
  });

  it('sends nothing for unchanged ids, ignores non-numeric id text, and validates the id text', () => {
    const model = catalogueParentEditModel(outlet);
    expect(model.imdbId).toBe('tt0000001');
    expect(model.tvdbId).toBe('321');
    expect(model.tmdbId).toBe('');
    expect(catalogueParentChanges(outlet, model, true)).toEqual({});
    model.tvdbId = 'abc';
    expect(catalogueParentChanges(outlet, model, true)).toEqual({});
    expect(isValidNumericIdText('')).toBe(true);
    expect(isValidNumericIdText(' 12 ')).toBe(true);
    expect(isValidNumericIdText('1a')).toBe(false);
    expect(isValidImdbIdText('')).toBe(true);
    expect(isValidImdbIdText('tt0000001')).toBe(true);
    expect(isValidImdbIdText('nm0000001')).toBe(false);
  });

  it('never includes name (rename is a separate admin action)', () => {
    const changes = catalogueParentChanges(outlet, catalogueParentEditModel(outlet), true) as Record<string, unknown>;
    expect('name' in changes).toBe(false);
  });

  it('splits comma lists and drops blanks', () => {
    expect(textToList(' a, ,b ,')).toEqual(['a', 'b']);
  });
});

describe('subject and language selects', () => {
  const tagged: CatalogueParentDto = { ...outlet, defaultSubject: 'Politics', ignoredSubjects: ['Sport'], language: 'fr' };

  it('maps blank / English language to "unset" and sends nothing when untouched', () => {
    expect(catalogueParentEditModel(outlet).language).toBe('unset');
    expect(catalogueParentEditModel({ ...outlet, language: 'en-GB' }).language).toBe('unset');
    expect(catalogueParentChanges(tagged, catalogueParentEditModel(tagged), false)).toEqual({});
  });

  it('sends a picked language, and "" when set back to English', () => {
    const model = catalogueParentEditModel(outlet);
    model.language = 'de';
    expect(catalogueParentChanges(outlet, model, false)).toEqual({ language: 'de' });
    const back = catalogueParentEditModel(tagged);
    back.language = 'unset';
    expect(catalogueParentChanges(tagged, back, false)).toEqual({ language: '' });
  });

  it('sends "" for No Subject and the multi-select value for ignored subjects', () => {
    const model = catalogueParentEditModel(tagged);
    model.defaultSubject = '';
    model.ignoredSubjects = ['Sport', 'Weather'];
    expect(catalogueParentChanges(tagged, model, false)).toEqual({ defaultSubject: '', ignoredSubjects: ['Sport', 'Weather'] });
  });

  it('lists current subjects first, then the rest, keeping unknown current values', () => {
    expect(subjectOptions(['Gone', 'Sport'], ['Arts', 'Sport', 'Weather'])).toEqual(['Gone', 'Sport', 'Arts', 'Weather']);
    expect(subjectOptions([''], ['Arts'])).toEqual(['Arts']);
  });
});

describe('service ids', () => {
  const withIds: CatalogueParentDto = {
    ...outlet,
    youTubeChannelId: 'UCaaaaaaaaaaaaaaaaaaaaaa',
    youTubePlaylistId: 'PLold',
    spotifyId: 'spot1',
    appleId: 123456
  };

  it('leaves unchanged ids out', () => {
    expect(catalogueParentChanges(withIds, catalogueParentEditModel(withIds), false)).toEqual({});
  });

  it('keeps the read-only channel id on the model but never sends it, set, changed or blanked', () => {
    expect(catalogueParentEditModel(withIds).youTubeChannelId).toBe('UCaaaaaaaaaaaaaaaaaaaaaa');
    const set = catalogueParentEditModel(outlet);
    set.youTubeChannelId = 'UCbbbbbbbbbbbbbbbbbbbbbb';
    expect(catalogueParentChanges(outlet, set, false)).toEqual({});
    const changed = catalogueParentEditModel(withIds);
    changed.youTubeChannelId = 'UCbbbbbbbbbbbbbbbbbbbbbb';
    expect(catalogueParentChanges(withIds, changed, true)).toEqual({});
    const blanked = catalogueParentEditModel(withIds);
    blanked.youTubeChannelId = '';
    expect(catalogueParentChanges(withIds, blanked, false)).toEqual({});
  });

  it('sends changed ids and "" for cleared string ids', () => {
    const model = catalogueParentEditModel(withIds);
    model.youTubePlaylistId = 'PLnew';
    model.spotifyId = '';
    model.appleId = '987';
    expect(catalogueParentChanges(withIds, model, true)).toEqual({ youTubePlaylistId: 'PLnew', spotifyId: '', appleId: 987 });
  });

  it('clears appleId with nullAppleId, and sends nothing for a blank id that was already unset', () => {
    const model = catalogueParentEditModel(withIds);
    model.appleId = '  ';
    expect(catalogueParentChanges(withIds, model, false)).toEqual({ nullAppleId: true });
    expect(catalogueParentChanges(outlet, catalogueParentEditModel(outlet), false)).toEqual({});
  });

  it('validates the apple id text', () => {
    expect(isValidAppleIdText('')).toBe(true);
    expect(isValidAppleIdText(' 42 ')).toBe(true);
    expect(isValidAppleIdText('id42')).toBe(false);
    expect(isValidAppleIdText('4.2')).toBe(false);
  });

  it('flags only a removal as needing confirmation', () => {
    expect(removesCatalogueParent({ removed: true })).toBe(true);
    expect(removesCatalogueParent({ removed: false })).toBe(false);
    expect(removesCatalogueParent({ publisher: 'x' })).toBe(false);
  });
});

describe('podcast flags on news / TV (indexing)', () => {
  const flagged: CatalogueParentDto = {
    ...outlet,
    ignoreAllEpisodes: null,
    bypassShortEpisodeChecking: true,
    alwaysPromoteAsHero: null,
    skipEnrichingFromYouTube: null,
    minimumDuration: null,
    youTubePublicationDelay: '',
    releaseAuthority: null
  };

  it('loads the stored flags and sends nothing when untouched', () => {
    const model = catalogueParentEditModel(flagged);
    expect(model.bypassShortEpisodeChecking).toBe(true);
    expect(model.alwaysPromoteAsHero).toBe(false);
    expect(model.ignoreAllEpisodes).toBe(false);
    expect(model.releaseAuthority).toBe('Unset');
    expect(model.minimumDuration).toBe('');
    expect(catalogueParentChanges(flagged, model, false)).toEqual({});
  });

  it('sends toggled flags as true / false, so unticking a saved news flag is an explicit opt-out', () => {
    const model = catalogueParentEditModel(flagged);
    model.bypassShortEpisodeChecking = false;
    model.alwaysPromoteAsHero = true;
    model.ignoreAllEpisodes = true;
    expect(catalogueParentChanges(flagged, model, false)).toEqual({
      bypassShortEpisodeChecking: false,
      alwaysPromoteAsHero: true,
      ignoreAllEpisodes: true
    });
  });

  it('never edits or sends skipEnrichingFromYouTube, so a stored value is kept', () => {
    for (const stored of [true, false, null]) {
      const original: CatalogueParentDto = { ...flagged, skipEnrichingFromYouTube: stored };
      const model = catalogueParentEditModel(original);
      expect('skipEnrichingFromYouTube' in model).toBe(false);
      expect(catalogueParentChanges(original, model, false)).toEqual({});
      model.alwaysPromoteAsHero = true;
      const changes = catalogueParentChanges(original, model, true);
      expect(changes).toEqual({ alwaysPromoteAsHero: true });
      expect('skipEnrichingFromYouTube' in changes).toBe(false);
    }
  });

  it('sends a picked release authority, and unsetReleaseAuthority when set back to Unset', () => {
    const model = catalogueParentEditModel(flagged);
    model.releaseAuthority = 'YouTube';
    expect(catalogueParentChanges(flagged, model, true)).toEqual({ releaseAuthority: 'YouTube' });
    const withAuthority: CatalogueParentDto = { ...flagged, releaseAuthority: 'YouTube' };
    const cleared = catalogueParentEditModel(withAuthority);
    expect(cleared.releaseAuthority).toBe('YouTube');
    cleared.releaseAuthority = 'Unset';
    expect(catalogueParentChanges(withAuthority, cleared, true)).toEqual({ unsetReleaseAuthority: true });
  });

  it('sends edited durations trimmed and "" when cleared, and skips invalid duration text', () => {
    const withDurations: CatalogueParentDto = { ...flagged, minimumDuration: '00:01:30', youTubePublicationDelay: '-1:00:00' };
    const model = catalogueParentEditModel(withDurations);
    expect(catalogueParentChanges(withDurations, model, false)).toEqual({});
    model.minimumDuration = '';
    model.youTubePublicationDelay = ' 2:00:00 ';
    expect(catalogueParentChanges(withDurations, model, false)).toEqual({
      minimumDuration: '',
      youTubePublicationDelay: '2:00:00'
    });
    model.minimumDuration = 'ninety seconds';
    expect(catalogueParentChanges(withDurations, model, false)).toEqual({ youTubePublicationDelay: '2:00:00' });
  });

  it('loads a stored delay of a day or more in the .NET "g" form, sends nothing when untouched and sends it as typed when edited', () => {
    const longDelay: CatalogueParentDto = { ...flagged, youTubePublicationDelay: '1:0:00:00' };
    const model = catalogueParentEditModel(longDelay);
    expect(model.youTubePublicationDelay).toBe('1:0:00:00');
    expect(isValidDurationText(model.youTubePublicationDelay)).toBe(true);
    expect(catalogueParentChanges(longDelay, model, false)).toEqual({});
    model.youTubePublicationDelay = '-2:3:00:00';
    expect(catalogueParentChanges(longDelay, model, false)).toEqual({ youTubePublicationDelay: '-2:3:00:00' });
  });

  it('validates duration text', () => {
    for (const ok of ['', ' ', '00:01:30', '1:00:00', '-1:00:00', '1.02:03:04', '00:00:30.5', '1:0:00:00', '1:00:00:00', '-2:3:04:05', '1:0:00:00.5']) {
      expect(isValidDurationText(ok)).toBe(true);
    }
    for (const bad of ['90', 'abc', '1:2:3:4', '-', '1:0:00:', ':0:00:00']) {
      expect(isValidDurationText(bad)).toBe(false);
    }
  });
});

describe('catalogue hub helpers', () => {
  it('maps hubs to kind, label, API root and route', () => {
    const cases: [CatalogueHub, CatalogueParentKind, string, string][] = [
      ['news', CatalogueParentKind.NewsOrganisation, 'News Outlet', 'newsorganisation'],
      ['tv', CatalogueParentKind.TvShow, 'TV Show', 'tvshow']
    ];
    for (const [hub, kind, label, root] of cases) {
      expect(hubParentKind(hub)).toBe(kind);
      expect(hubForParentKind(kind)).toBe(hub);
      expect(hubParentLabel(hub)).toBe(label);
      expect(hubApiRoot(hub)).toBe(root);
      expect(hubPathCommands(hub, 'X')).toEqual([`/${hub}`, 'X']);
    }
  });
});

describe('historyDateText (playlist id history)', () => {
  it('formats a Date (what JsonDateInterceptor hands the dialog) as its UTC yyyy-MM-dd', () => {
    expect(historyDateText(new Date('2026-10-30T23:45:12.345Z'))).toBe('2026-10-30');
  });

  it('keeps the date part of ISO text', () => {
    expect(historyDateText('2026-01-02T03:04:05Z')).toBe('2026-01-02');
  });

  it('converts an offset string to its UTC date, not the offset-local date', () => {
    // 23:45 at +01:00 is 22:45Z the same day; 23:30 at -02:00 is 01:30Z the next day.
    expect(historyDateText('2026-10-30T23:45:12+01:00')).toBe('2026-10-30');
    expect(historyDateText('2026-10-30T23:30:00-02:00')).toBe('2026-10-31');
    // 00:30 at +01:00 is 23:30Z the previous day.
    expect(historyDateText('2026-10-31T00:30:00+01:00')).toBe('2026-10-30');
  });

  it('reads a zone-less date-time as UTC, whatever the runner timezone', () => {
    expect(historyDateText('2026-10-30T23:45:12')).toBe('2026-10-30');
    expect(historyDateText('2026-10-31T00:15:00.5')).toBe('2026-10-31');
    expect(historyDateText('2026-10-30')).toBe('2026-10-30');
  });

  it('never throws: an invalid Date, unparseable text, null or undefined shows as ""', () => {
    expect(historyDateText(new Date('not a date'))).toBe('');
    expect(historyDateText('not a date')).toBe('');
    expect(historyDateText('')).toBe('');
    expect(historyDateText(null)).toBe('');
    expect(historyDateText(undefined)).toBe('');
  });
});

describe('news organisation additional YouTube channels with optional playlists (RPP #1370)', () => {
  const main = 'UCsyntheticChannel000001';
  const extraA = 'UCsyntheticChannel000002';
  const extraB = 'UCsyntheticChannel000003';
  const playlistB = 'PLsyntheticPlaylist00000001';
  const row = (youTubeChannelId: string, youTubePlaylistId = '') => ({ youTubeChannelId, youTubePlaylistId });
  const withChannels: NewsOrganisationDto = {
    ...outlet,
    youTubeChannelId: main,
    additionalYouTubeChannels: [
      { youTubeChannelId: extraA, youTubePlaylistId: null },
      { youTubeChannelId: extraB, youTubePlaylistId: playlistB }
    ],
    additionalYouTubeChannelIds: [extraA, extraB]
  };

  it('loads additionalYouTubeChannels as rows with their playlists ([] when none or null)', () => {
    expect(newsOrganisationEditModel(withChannels).additionalYouTubeChannels).toEqual([row(extraA), row(extraB, playlistB)]);
    expect(newsOrganisationEditModel(outlet).additionalYouTubeChannels).toEqual([]);
    expect(newsOrganisationEditModel({ ...outlet, additionalYouTubeChannels: null }).additionalYouTubeChannels).toEqual([]);
  });

  it('falls back to the older ids-only list (channel-wide rows) when additionalYouTubeChannels is missing', () => {
    expect(additionalYouTubeChannelRows({ ...outlet, additionalYouTubeChannelIds: [extraA] })).toEqual([row(extraA)]);
    expect(additionalYouTubeChannelRows({ ...outlet, additionalYouTubeChannels: [], additionalYouTubeChannelIds: [extraA] })).toEqual([]);
  });

  it('sends nothing when the rows only differ by blanks, spaces or repeats', () => {
    const model = newsOrganisationEditModel(withChannels);
    model.additionalYouTubeChannels = [row(` ${extraA} `, ' '), row(''), row(extraB, ` ${playlistB} `), row(extraA)];
    expect(newsOrganisationChanges(withChannels, model)).toEqual({});
  });

  it('sends the whole normalised list as additionalYouTubeChannels when a channel or playlist changes (list replaces)', () => {
    const model = newsOrganisationEditModel(withChannels);
    model.additionalYouTubeChannels = [row(extraA, ' PLsyntheticPlaylist00000002 '), row(extraB, playlistB)];
    expect(newsOrganisationChanges(withChannels, model)).toEqual({
      additionalYouTubeChannels: [
        { youTubeChannelId: extraA, youTubePlaylistId: 'PLsyntheticPlaylist00000002' },
        { youTubeChannelId: extraB, youTubePlaylistId: playlistB }
      ]
    });
    model.additionalYouTubeChannels = [row(extraA), row(extraB)];
    expect(newsOrganisationChanges(withChannels, model)).toEqual({
      additionalYouTubeChannels: [{ youTubeChannelId: extraA }, { youTubeChannelId: extraB }]
    });
  });

  it('never sends the older additionalYouTubeChannelIds, even when the outlet was loaded from it', () => {
    const legacy: NewsOrganisationDto = { ...outlet, youTubeChannelId: main, additionalYouTubeChannelIds: [extraA] };
    const model = newsOrganisationEditModel(legacy);
    expect(newsOrganisationChanges(legacy, model)).toEqual({});
    model.additionalYouTubeChannels = [row(extraA, playlistB)];
    const changes = newsOrganisationChanges(legacy, model);
    expect(changes).toEqual({ additionalYouTubeChannels: [{ youTubeChannelId: extraA, youTubePlaylistId: playlistB }] });
    expect(changes).not.toHaveProperty('additionalYouTubeChannelIds');
  });

  it('sends [] when every channel is removed, and nothing when none were stored and none added', () => {
    const model = newsOrganisationEditModel(withChannels);
    model.additionalYouTubeChannels = [];
    expect(newsOrganisationChanges(withChannels, model)).toEqual({ additionalYouTubeChannels: [] });
    const empty = newsOrganisationEditModel(outlet);
    empty.additionalYouTubeChannels = [row('')];
    expect(newsOrganisationChanges(outlet, empty)).toEqual({});
  });

  it('a TV show has no additional channels: a stray field on the GET is neither loaded nor sent', () => {
    const strayTvShow = { ...withChannels } as CatalogueParentDto;
    const model = catalogueParentEditModel(strayTvShow);
    expect('additionalYouTubeChannels' in model).toBe(false);
    const changes = catalogueParentChanges(strayTvShow, model, true);
    expect(changes).not.toHaveProperty('additionalYouTubeChannels');
    expect(changes).not.toHaveProperty('additionalYouTubeChannelIds');
    expect(catalogueParentChanges(strayTvShow, model, false)).not.toHaveProperty('additionalYouTubeChannels');
  });

  it('normalises like the API: trimmed, rows without a channel and repeats dropped, first kept, blank playlist omitted', () => {
    expect(normaliseAdditionalYouTubeChannels([row(' b ', ' p1 '), row('a'), row(''), row('b', 'p2'), row('  ')])).toEqual([
      { youTubeChannelId: 'b', youTubePlaylistId: 'p1' },
      { youTubeChannelId: 'a' }
    ]);
    expect(normaliseAdditionalYouTubeChannels([])).toEqual([]);
  });

  it('refuses a non-channel id, the main channel, a playlist without a channel, or one channel with two playlists', () => {
    expect(additionalYouTubeChannelsError([row(extraA), row(extraB, playlistB), row('')], main)).toBeNull();
    expect(additionalYouTubeChannelsError([], main)).toBeNull();
    expect(additionalYouTubeChannelsError([row('@handle')], main)).toContain("'@handle' is not a YouTube channel id");
    expect(additionalYouTubeChannelsError([row('PLsyntheticplaylist0000000')], main)).toContain('is not a YouTube channel id');
    expect(additionalYouTubeChannelsError([row('UCtooShort')], main)).toContain('is not a YouTube channel id');
    expect(additionalYouTubeChannelsError([row(` ${main} `, playlistB)], main)).toContain('is the main YouTube channel');
    expect(additionalYouTubeChannelsError([row(main)], null)).toBeNull();
    expect(additionalYouTubeChannelsError([row(' ', playlistB)], main)).toBe(`Playlist '${playlistB}' needs the YouTube channel id it belongs to.`);
    expect(additionalYouTubeChannelsError([row(extraA, playlistB), row(extraA)], main)).toContain('listed more than once with different playlists');
    expect(additionalYouTubeChannelsError([row(extraA, playlistB), row(` ${extraA}`, ` ${playlistB}`)], main)).toBeNull();
  });
});
