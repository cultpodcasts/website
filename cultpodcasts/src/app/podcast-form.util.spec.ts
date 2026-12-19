import { FormControl } from '@angular/forms';
import {
  atPrefixedHandleValidator,
  blueskyHandleValidator,
  buildPodcastFormControls,
  ensureBlueskyHandle,
  ensureAtPrefix,
  ensureHashPrefix,
  getPodcastChanges,
  hashPrefixedTagValidator,
  includeTitleRegexBlocksIndexAllEpisodes,
  normalizeHandleControl,
  normalizeHashTagControl,
  normalizePodcastSocialHandles,
  syncIndexAllEpisodesWithIncludeTitleRegex,
  twitterHandleValidator,
  youTubePlaylistReplacesChannel
} from './podcast-form.util';
import { Podcast } from './podcast.interface';

function basePodcast(overrides: Partial<Podcast> = {}): Podcast {
  return {
    removed: false,
    indexRemoved: false,
    indexAllEpisodes: false,
    bypassShortEpisodeChecking: false,
    alwaysPromoteAsHero: false,
    spotifyId: '',
    appleId: null,
    bbcSoundsBrandPid: '',
    youTubePublicationDelay: '',
    skipEnrichingFromYouTube: false,
    twitterHandle: '',
    blueskyHandle: '',
    titleRegex: '',
    descriptionRegex: '',
    episodeMatchRegex: '',
    episodeIncludeTitleRegex: '',
    defaultSubject: null,
    ignoreAllEpisodes: false,
    youTubeChannelId: '',
    youTubePlaylistId: '',
    ignoredAssociatedSubjects: [],
    ignoredSubjects: [],
    lang: 'en',
    knownTerms: [],
    minimumDuration: '',
    enrichmentHashTags: null,
    hashTag: null,
    ...overrides
  };
}

describe('getPodcastChanges additionalYouTubeChannels', () => {
  const main = 'UCabcdefghijklmnopqrstuv';
  const extra = 'UCzyxwvutsrqponmlkjihg';

  it('omits additionalYouTubeChannels when the list is unchanged', () => {
    const prev = basePodcast({
      youTubeChannelId: main,
      additionalYouTubeChannels: [{ youTubeChannelId: extra }]
    });
    const now = basePodcast({
      youTubeChannelId: main,
      additionalYouTubeChannels: [{ youTubeChannelId: extra }]
    });
    expect(getPodcastChanges(prev, now)).not.toHaveProperty('additionalYouTubeChannels');
  });

  it('sends the normalised list when a channel is added or cleared', () => {
    const prev = basePodcast({ youTubeChannelId: main, additionalYouTubeChannels: [] });
    const withChannel = basePodcast({
      youTubeChannelId: main,
      additionalYouTubeChannels: [{ youTubeChannelId: extra, youTubePlaylistId: 'PLsyntheticPlaylist00000001' }]
    });
    expect(getPodcastChanges(prev, withChannel).additionalYouTubeChannels).toEqual([
      { youTubeChannelId: extra, youTubePlaylistId: 'PLsyntheticPlaylist00000001' }
    ]);
    expect(getPodcastChanges(withChannel, prev).additionalYouTubeChannels).toEqual([]);
  });
});

describe('getPodcastChanges carriesFilms (RPP #1872)', () => {
  it('omits carriesFilms when unchanged, including absent versus false', () => {
    expect(getPodcastChanges(basePodcast(), basePodcast({ carriesFilms: false }))).not.toHaveProperty('carriesFilms');
    expect(getPodcastChanges(basePodcast({ carriesFilms: true }), basePodcast({ carriesFilms: true }))).not.toHaveProperty('carriesFilms');
  });

  it('sends true to set and false to clear', () => {
    expect(getPodcastChanges(basePodcast(), basePodcast({ carriesFilms: true })).carriesFilms).toBe(true);
    expect(getPodcastChanges(basePodcast({ carriesFilms: true }), basePodcast({ carriesFilms: false })).carriesFilms).toBe(false);
  });
});

describe('includeTitleRegexBlocksIndexAllEpisodes', () => {
  it('matches backend IsNullOrWhiteSpace: empty and whitespace do not block', () => {
    expect(includeTitleRegexBlocksIndexAllEpisodes('')).toBe(false);
    expect(includeTitleRegexBlocksIndexAllEpisodes('   ')).toBe(false);
    expect(includeTitleRegexBlocksIndexAllEpisodes(null)).toBe(false);
    expect(includeTitleRegexBlocksIndexAllEpisodes(undefined)).toBe(false);
  });

  it('blocks when any non-whitespace pattern is present (validity not required)', () => {
    expect(includeTitleRegexBlocksIndexAllEpisodes('\\bThe Unbreakable Cult\\b')).toBe(true);
    expect(includeTitleRegexBlocksIndexAllEpisodes('[')).toBe(true);
  });
});

describe('syncIndexAllEpisodesWithIncludeTitleRegex', () => {
  it('disables and clears Index All Episodes while include-title regex is non-empty', () => {
    const indexAll = new FormControl(true, { nonNullable: true });
    const includeTitle = new FormControl('\\bcult\\b', { nonNullable: true });
    let blocked = false;
    const sync = syncIndexAllEpisodesWithIncludeTitleRegex(indexAll, includeTitle, b => { blocked = b; });

    expect(blocked).toBe(true);
    expect(indexAll.value).toBe(false);
    expect(indexAll.disabled).toBe(true);

    includeTitle.setValue('');
    expect(blocked).toBe(false);
    expect(indexAll.disabled).toBe(false);

    sync.unsubscribe();
  });
});

describe('ensureAtPrefix', () => {
  it('leaves empty values empty', () => {
    expect(ensureAtPrefix('')).toBe('');
    expect(ensureAtPrefix('   ')).toBe('');
    expect(ensureAtPrefix(null)).toBe('');
    expect(ensureAtPrefix(undefined)).toBe('');
  });

  it('prefixes a bare handle', () => {
    expect(ensureAtPrefix('inthedetailspod')).toBe('@inthedetailspod');
    expect(ensureAtPrefix('  cultpodcasts  ')).toBe('@cultpodcasts');
  });

  it('keeps an existing @ prefix', () => {
    expect(ensureAtPrefix('@cultpodcasts')).toBe('@cultpodcasts');
  });

  it('prefixes each space-delimited handle', () => {
    expect(ensureAtPrefix('@MarkBunker4U XENUTV')).toBe('@MarkBunker4U @XENUTV');
    expect(ensureAtPrefix('MarkBunker4U XENUTV')).toBe('@MarkBunker4U @XENUTV');
    expect(ensureAtPrefix('  @a   @b  ')).toBe('@a @b');
  });

  it('drops lone @ tokens', () => {
    expect(ensureAtPrefix('@')).toBe('');
    expect(ensureAtPrefix('@foo @')).toBe('@foo');
  });
});

describe('atPrefixedHandleValidator', () => {
  const validate = atPrefixedHandleValidator();

  it('allows empty', () => {
    expect(validate(new FormControl(''))).toBeNull();
    expect(validate(new FormControl('  '))).toBeNull();
  });

  it('rejects bare handles and lone @', () => {
    expect(validate(new FormControl('inthedetailspod'))).toEqual({ atPrefixedHandle: true });
    expect(validate(new FormControl('@'))).toEqual({ atPrefixedHandle: true });
  });

  it('accepts @handle', () => {
    expect(validate(new FormControl('@inthedetailspod'))).toBeNull();
    expect(validate(new FormControl('@handle.bsky.social'))).toBeNull();
  });

  it('accepts multiple space-delimited @handles', () => {
    expect(validate(new FormControl('@MarkBunker4U @XENUTV'))).toBeNull();
    expect(validate(new FormControl('@a.bsky.social @b.bsky.social'))).toBeNull();
  });

  it('rejects when any token lacks a leading @', () => {
    expect(validate(new FormControl('@josjojs koskoosoj'))).toEqual({ atPrefixedHandle: true });
    expect(validate(new FormControl('@oiohoho jojjoj'))).toEqual({ atPrefixedHandle: true });
    expect(validate(new FormControl('foo @bar'))).toEqual({ atPrefixedHandle: true });
  });
});

describe('normalizeHandleControl / normalizePodcastSocialHandles', () => {
  it('auto-prefixes twitter and bluesky controls', () => {
    const twitterHandle = new FormControl('foo', { nonNullable: true, validators: [atPrefixedHandleValidator()] });
    const blueskyHandle = new FormControl('bar.bsky.social', { nonNullable: true, validators: [atPrefixedHandleValidator()] });
    expect(twitterHandle.valid).toBe(false);

    normalizeHandleControl(twitterHandle);
    normalizePodcastSocialHandles({ controls: { twitterHandle, blueskyHandle } });

    expect(twitterHandle.value).toBe('@foo');
    expect(blueskyHandle.value).toBe('@bar.bsky.social');
    expect(twitterHandle.valid).toBe(true);
    expect(blueskyHandle.valid).toBe(true);
  });

  it('auto-prefixes each space-delimited token on blur', () => {
    const twitterHandle = new FormControl('@josjojs koskoosoj', {
      nonNullable: true,
      validators: [atPrefixedHandleValidator()]
    });
    expect(twitterHandle.valid).toBe(false);

    normalizeHandleControl(twitterHandle);

    expect(twitterHandle.value).toBe('@josjojs @koskoosoj');
    expect(twitterHandle.valid).toBe(true);
  });
});

describe('buildPodcastFormControls handle prefix', () => {
  it('normalizes loaded handles and validates', () => {
    const form = buildPodcastFormControls(basePodcast({
      twitterHandle: 'inthedetailspod',
      blueskyHandle: '@already.bsky.social'
    }));

    expect(form.twitterHandle.value).toBe('@inthedetailspod');
    expect(form.blueskyHandle.value).toBe('@already.bsky.social');
    expect(form.twitterHandle.valid).toBe(true);
    expect(form.blueskyHandle.valid).toBe(true);
  });

  it('normalizes loaded multi-handles', () => {
    const form = buildPodcastFormControls(basePodcast({
      twitterHandle: '@a b',
      blueskyHandle: 'x.bsky.social y.bsky.social'
    }));

    expect(form.twitterHandle.value).toBe('@a @b');
    expect(form.blueskyHandle.value).toBe('@x.bsky.social @y.bsky.social');
    expect(form.twitterHandle.valid).toBe(true);
    expect(form.blueskyHandle.valid).toBe(true);
  });
});

describe('ensureHashPrefix', () => {
  it('leaves empty values empty', () => {
    expect(ensureHashPrefix('')).toBe('');
    expect(ensureHashPrefix('   ')).toBe('');
    expect(ensureHashPrefix(null)).toBe('');
    expect(ensureHashPrefix(undefined)).toBe('');
  });

  it('prefixes a bare tag', () => {
    expect(ensureHashPrefix('cult')).toBe('#cult');
    expect(ensureHashPrefix('  podcasts  ')).toBe('#podcasts');
  });

  it('keeps an existing # prefix', () => {
    expect(ensureHashPrefix('#cult')).toBe('#cult');
  });

  it('prefixes each space-delimited tag', () => {
    expect(ensureHashPrefix('#cult podcasts')).toBe('#cult #podcasts');
    expect(ensureHashPrefix('cult podcasts')).toBe('#cult #podcasts');
    expect(ensureHashPrefix('  #a   #b  ')).toBe('#a #b');
  });

  it('drops lone # tokens', () => {
    expect(ensureHashPrefix('#')).toBe('');
    expect(ensureHashPrefix('#foo #')).toBe('#foo');
  });
});

describe('hashPrefixedTagValidator', () => {
  const validate = hashPrefixedTagValidator();

  it('allows empty', () => {
    expect(validate(new FormControl(''))).toBeNull();
    expect(validate(new FormControl('  '))).toBeNull();
  });

  it('rejects bare tags and lone #', () => {
    expect(validate(new FormControl('cult'))).toEqual({ hashPrefixedTag: true });
    expect(validate(new FormControl('#'))).toEqual({ hashPrefixedTag: true });
  });

  it('accepts #tag', () => {
    expect(validate(new FormControl('#cult'))).toBeNull();
  });

  it('accepts multiple space-delimited #tags', () => {
    expect(validate(new FormControl('#cult #podcasts'))).toBeNull();
  });

  it('rejects when any token lacks a leading #', () => {
    expect(validate(new FormControl('#cult podcasts'))).toEqual({ hashPrefixedTag: true });
    expect(validate(new FormControl('foo #bar'))).toEqual({ hashPrefixedTag: true });
  });
});

describe('normalizeHashTagControl', () => {
  it('auto-prefixes each space-delimited token on blur', () => {
    const hashTag = new FormControl('#cult podcasts', {
      nonNullable: false,
      validators: [hashPrefixedTagValidator()]
    });
    expect(hashTag.valid).toBe(false);

    normalizeHashTagControl(hashTag);

    expect(hashTag.value).toBe('#cult #podcasts');
    expect(hashTag.valid).toBe(true);
  });
});

describe('buildPodcastFormControls hash tag prefix', () => {
  it('normalizes loaded hash tags and validates', () => {
    const form = buildPodcastFormControls(basePodcast({
      hashTag: 'cult podcasts'
    }));

    expect(form.hashTag.value).toBe('#cult #podcasts');
    expect(form.hashTag.valid).toBe(true);
  });

  it('leaves enrichmentHashTags without hash validators', () => {
    const form = buildPodcastFormControls(basePodcast({
      enrichmentHashTags: ['bare', 'tags']
    }));

    expect(form.enrichmentHashTags.validator).toBeNull();
    expect(form.enrichmentHashTags.valid).toBe(true);
  });
});

describe('youTubePlaylistReplacesChannel (RPP #1177)', () => {
  it('is true for a playlist id, because the playlist is then the only YouTube source', () => {
    expect(youTubePlaylistReplacesChannel('PLsyntheticplaylist0000000000000000')).toBe(true);
  });

  it('is false for a blank, whitespace or missing playlist id', () => {
    expect(youTubePlaylistReplacesChannel('')).toBe(false);
    expect(youTubePlaylistReplacesChannel('   ')).toBe(false);
    expect(youTubePlaylistReplacesChannel(null)).toBe(false);
    expect(youTubePlaylistReplacesChannel(undefined)).toBe(false);
  });
});

describe('getPodcastChanges bbcSoundsBrandPid (#1605)', () => {
  it('patches a new brand PID so Index enrich can fetch that programme RSS', () => {
    const prev = basePodcast({ bbcSoundsBrandPid: null });
    const now = basePodcast({ bbcSoundsBrandPid: 'm000psj8' });

    expect(getPodcastChanges(prev, now)).toEqual({ bbcSoundsBrandPid: 'm000psj8' });
  });

  it('sends an empty string when the PID is cleared, because the API clears on empty', () => {
    const prev = basePodcast({ bbcSoundsBrandPid: 'm000psj8' });
    const now = basePodcast({ bbcSoundsBrandPid: '' });

    expect(getPodcastChanges(prev, now)).toEqual({ bbcSoundsBrandPid: '' });
  });

  it('omits the field when the PID is unchanged (including null vs empty)', () => {
    expect(getPodcastChanges(
      basePodcast({ bbcSoundsBrandPid: 'm000psj8' }),
      basePodcast({ bbcSoundsBrandPid: 'm000psj8' }),
    )).toEqual({});
    expect(getPodcastChanges(
      basePodcast({ bbcSoundsBrandPid: null }),
      basePodcast({ bbcSoundsBrandPid: '' }),
    )).toEqual({});
  });
});

describe('buildPodcastFormControls bbcSoundsBrandPid (#1605)', () => {
  it('loads a missing brand PID as an empty string control', () => {
    const form = buildPodcastFormControls(basePodcast({ bbcSoundsBrandPid: undefined }));
    expect(form.bbcSoundsBrandPid.value).toBe('');
  });

  it('loads an existing brand PID into the control', () => {
    const form = buildPodcastFormControls(basePodcast({ bbcSoundsBrandPid: 'm000psj8' }));
    expect(form.bbcSoundsBrandPid.value).toBe('m000psj8');
  });
});

describe('getPodcastChanges indexRemoved (RPP #1606)', () => {
  it('loads indexRemoved as a boolean control (null/omit → false)', () => {
    expect(buildPodcastFormControls(basePodcast({ indexRemoved: true })).indexRemoved.value).toBe(true);
    expect(buildPodcastFormControls(basePodcast({ indexRemoved: null })).indexRemoved.value).toBe(false);
    expect(buildPodcastFormControls(basePodcast({ indexRemoved: undefined })).indexRemoved.value).toBe(false);
  });

  it('sends indexRemoved true when toggled on, and false when cleared so the server nulls it', () => {
    const prev = basePodcast({ indexRemoved: null });
    expect(getPodcastChanges(prev, { ...prev, indexRemoved: true })).toEqual({ indexRemoved: true });
    expect(getPodcastChanges(
      basePodcast({ indexRemoved: true }),
      basePodcast({ indexRemoved: false })
    )).toEqual({ indexRemoved: false });
  });

  it('sends nothing when indexRemoved stays off (null vs false)', () => {
    const prev = basePodcast({ indexRemoved: null });
    expect(getPodcastChanges(prev, { ...prev, indexRemoved: false })).toEqual({});
  });
});

describe('Bluesky handle field (website#791): bare no-dot name is invalid, dotted handles are valid', () => {
  const control = (value: string) =>
    new FormControl(value, { nonNullable: true, validators: [atPrefixedHandleValidator(), blueskyHandleValidator()] });

  it('ensureBlueskyHandle only adds the leading @ (never appends .bsky.social)', () => {
    expect(ensureBlueskyHandle('name.bsky.social')).toBe('@name.bsky.social');
    expect(ensureBlueskyHandle('@name.bsky.social')).toBe('@name.bsky.social');
    expect(ensureBlueskyHandle('my.domain.com')).toBe('@my.domain.com');
    expect(ensureBlueskyHandle('name')).toBe('@name');
    expect(ensureBlueskyHandle('https://bsky.app/profile/name.bsky.social')).toBe('@name.bsky.social');
  });

  it('a bare name (with or without @) makes the control invalid, also after blur normalisation', () => {
    for (const bare of ['name', '@name']) {
      const c = control(bare);
      normalizePodcastSocialHandles({ controls: { twitterHandle: control(''), blueskyHandle: c } });
      expect(c.valid, bare).toBe(false);
      expect(c.hasError('blueskyHandle'), bare).toBe(true);
    }
  });

  it('a dotted handle is valid and fixing the field makes the control valid again', () => {
    const c = control('name');
    normalizePodcastSocialHandles({ controls: { twitterHandle: control(''), blueskyHandle: c } });
    expect(c.valid).toBe(false);
    c.setValue('name.bsky.social');
    normalizePodcastSocialHandles({ controls: { twitterHandle: control(''), blueskyHandle: c } });
    expect(c.value).toBe('@name.bsky.social');
    expect(c.valid).toBe(true);
  });

  it('buildPodcastFormControls loads a stored bare Bluesky name as invalid so Submit stays disabled', () => {
    expect(buildPodcastFormControls(basePodcast({ blueskyHandle: 'bare' })).blueskyHandle.valid).toBe(false);
    expect(buildPodcastFormControls(basePodcast({ blueskyHandle: 'a.bsky.social' })).blueskyHandle.valid).toBe(true);
  });

  it('the podcast Twitter field keeps the @-only rule and is not given a Bluesky suffix', () => {
    expect(ensureAtPrefix('name')).toBe('@name');
  });
});

describe('Twitter handle field validity (website#791 review P2)', () => {
  it('an invalid Twitter name is a form error in podcast and person controls; a valid one is not', () => {
    const control = (value: string) =>
      new FormControl(value, { nonNullable: true, validators: [atPrefixedHandleValidator(), twitterHandleValidator()] });
    expect(control('@bad-name').hasError('twitterHandle')).toBe(true);
    expect(control('@abcdefghijklmnop').hasError('twitterHandle')).toBe(true);
    expect(control('@good_name @other').valid).toBe(true);
    expect(control('').valid).toBe(true);
    expect(buildPodcastFormControls(basePodcast({ twitterHandle: '@bad-name' })).twitterHandle.valid).toBe(false);
    expect(buildPodcastFormControls(basePodcast({ twitterHandle: 'AP' })).twitterHandle.value).toBe('@AP');
  });
});
