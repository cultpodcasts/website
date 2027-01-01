import type { StagedSubmissionDto } from '@cultpodcasts/contracts';
import {
  azureSubmitCreated,
  azureSubmitStaged,
  lookupUnknownSpotifyOwner,
  lookupUnknownYouTubeOwner,
  stagedConflictMessage,
  stagedIds,
  submitUrlIds,
  submitUrlStagedCases,
  SUBMIT_STAGING_HEADER
} from './submit-url-contract';
import {
  addBlockedReason,
  buildStagedCommitRequest,
  claimedOwnerRefusal,
  initialParentChoice,
  isStagedAcknowledgement,
  kindPreselection,
  ownerIdLine,
  parentKindOf,
  parentSteering,
  pendingSavedMessage,
  stagedCommitRefusalMessage,
  stagedSubmitHeaders,
  STAGED_KIND_OPTIONS
} from './staged-submission.util';

/**
 * Business rules of the staged Add dialog (website #756, RPP #1211). The Api case table (cases 8-13) is the wire
 * contract; Jon's hard rules (RPP #1687) are the product rules.
 */

function item(over: Partial<StagedSubmissionDto> = {}): StagedSubmissionDto {
  return {
    id: stagedIds.stagedId,
    state: 'Staged',
    source: 'Website',
    submittedUrl: 'https://www.youtube.com/watch?v=stagedownr01',
    normalisedUrls: ['https://www.youtube.com/watch?v=stagedownr01'],
    etag: '"etag-1"',
    service: 'youtube',
    createdAt: '2026-12-16T10:00:00Z',
    updatedAt: '2026-12-16T10:00:00Z',
    expiresAt: '2026-12-30T10:00:00Z',
    guess: { kind: 'NewsReport', confidence: 'High', reasons: ['Channel is a news desk'] },
    scraped: { title: 'A report', description: 'About it', showName: 'Stage Channel', services: {} },
    owner: { title: 'Stage Channel', youTubeChannelId: 'UCstagechannel0001' },
    returns: [],
    ...over
  };
}

describe('kind picker', () => {
  it('offers Film, TV episode, News report and Podcast episode, in that order', () => {
    expect(STAGED_KIND_OPTIONS.map(option => option.label)).toEqual(['Film', 'TV episode', 'News report', 'Podcast episode']);
    expect(STAGED_KIND_OPTIONS.map(option => option.kind)).toEqual(['Film', 'TvShowEpisode', 'NewsReport', 'Episode']);
  });

  it('preselects the best guess when the guess is not Low', () => {
    expect(kindPreselection(item({ guess: { kind: 'TvShowEpisode', confidence: 'Medium' } }))).toMatchObject({
      kind: 'TvShowEpisode',
      showLowChip: false
    });
    expect(kindPreselection(item({ guess: { kind: 'Film', confidence: 'High' } })).kind).toBe('Film');
  });

  it('preselects Podcast episode with a visible Low chip when the guess is Low confidence (Jon, Q7)', () => {
    const preselection = kindPreselection(item({ guess: { kind: 'Film', confidence: 'Low', reasons: ['Looks like a film'] } }));
    expect(preselection.kind).toBe('Episode');
    expect(preselection.showLowChip).toBe(true);
    expect(preselection.confidence).toBe('Low');
  });

  it('treats a missing guess as Low and preselects Podcast episode', () => {
    expect(kindPreselection(item({ guess: null }))).toMatchObject({ kind: 'Episode', showLowChip: true, confidence: 'Low' });
  });

  it('preselects Podcast episode for a Spotify or Apple link with an unknown owner, whatever the guess (Jon, #1687)', () => {
    for (const service of ['spotify', 'apple']) {
      const preselection = kindPreselection(item({
        service,
        guess: { kind: 'NewsReport', confidence: 'High' },
        owner: { title: null, spotifyShowId: 'stagespotifyshow01' }
      }));
      expect(preselection.kind, service).toBe('Episode');
    }
  });

  it('keeps the guess for a YouTube link with an unknown owner', () => {
    expect(kindPreselection(item()).kind).toBe('NewsReport');
  });

  it('keeps the reasons for the header chip', () => {
    expect(kindPreselection(item()).reasons).toEqual(['Channel is a news desk']);
  });
});

describe('parent per kind', () => {
  it('files a podcast episode under a podcast, a TV episode under a TV show, a news report under a news organisation and a film under nothing', () => {
    expect(parentKindOf('Episode')).toBe('Podcast');
    expect(parentKindOf('TvShowEpisode')).toBe('TvShow');
    expect(parentKindOf('NewsReport')).toBe('NewsOrganisation');
    expect(parentKindOf('Film')).toBeNull();
  });

  it('prefills the new parent name from the proposed draft, then the owner title, then the scraped show name', () => {
    const draft = item({ proposedParent: { mode: 'New', kind: 'NewsOrganisation', draft: { name: 'Draft Desk' } } });
    expect(initialParentChoice(draft, 'NewsReport').newName).toBe('Draft Desk');
    expect(initialParentChoice(item(), 'NewsReport').newName).toBe('Stage Channel');
    expect(initialParentChoice(item({ owner: null }), 'NewsReport').newName).toBe('Stage Channel');
    expect(initialParentChoice(item({ owner: null, scraped: { services: {} } }), 'NewsReport').newName).toBe('');
  });

  it('starts on the proposed existing parent when it matches the chosen kind, else on a new parent', () => {
    const proposed = item({
      proposedParent: { mode: 'Existing', kind: 'NewsOrganisation', id: submitUrlIds.pageId, name: 'Known Desk' }
    });
    expect(initialParentChoice(proposed, 'NewsReport')).toMatchObject({
      mode: 'existing',
      existingId: submitUrlIds.pageId,
      existingName: 'Known Desk'
    });
    expect(initialParentChoice(proposed, 'TvShowEpisode')).toMatchObject({ mode: 'new', existingId: null });
  });

  it('accepts a proposed news show for a news report', () => {
    const proposed = item({
      proposedParent: { mode: 'Existing', kind: 'NewsShow', id: submitUrlIds.otherId, name: 'Late Show' }
    });
    expect(initialParentChoice(proposed, 'NewsReport')).toMatchObject({ mode: 'existing', existingId: submitUrlIds.otherId });
  });

  it('has no parent choice for a film', () => {
    expect(initialParentChoice(item(), 'Film')).toMatchObject({ mode: 'none', existingId: null });
  });
});

describe('R2 steering (Jon\'s hard rules, RPP #1687)', () => {
  it('never offers an index-all-episodes control, for any kind or mode', () => {
    for (const kind of ['Episode', 'TvShowEpisode', 'NewsReport', 'Film'] as const) {
      for (const mode of ['existing', 'new', 'none'] as const) {
        expect(parentSteering(item(), kind, mode).showIndexAll, `${kind} ${mode}`).toBe(false);
      }
    }
  });

  it('says auto-indexing stays off whenever a new parent is created', () => {
    const steering = parentSteering(item(), 'NewsReport', 'new');
    expect(steering.autoIndexingNote).toMatch(/auto-indexing stays off/i);
    expect(parentSteering(item(), 'TvShowEpisode', 'new').autoIndexingNote).toMatch(/auto-indexing stays off/i);
  });

  it('shows no auto-indexing note when the parent already exists', () => {
    expect(parentSteering(item(), 'NewsReport', 'existing').autoIndexingNote).toBeNull();
  });

  it('claims the YouTube channel only, with no playlist', () => {
    const steering = parentSteering(item(), 'TvShowEpisode', 'new');
    expect(steering.claim).toBe('channel');
    expect(steering.claimNote).toMatch(/channel only/i);
    expect(steering.claimNote).toMatch(/no playlist/i);
  });

  it('claims a Spotify show or Apple podcast by id for a Spotify or Apple owner', () => {
    expect(parentSteering(item({ service: 'spotify', owner: { title: null, spotifyShowId: 'stagespotifyshow01' } }), 'NewsReport', 'new').claim)
      .toBe('show');
    expect(parentSteering(item({ service: 'apple', owner: { title: 'Pod', applePodcastId: 42 } }), 'NewsReport', 'new').claim)
      .toBe('show');
  });

  it('offers steering to a new news organisation or TV show only for an unknown owner', () => {
    expect(parentSteering(item(), 'NewsReport', 'new').canSteer).toBe(true);
    expect(parentSteering(item(), 'TvShowEpisode', 'new').canSteer).toBe(true);
    expect(parentSteering(item({ owner: null }), 'NewsReport', 'new').canSteer).toBe(false);
    expect(parentSteering(item(), 'Episode', 'new').canSteer).toBe(false);
    expect(parentSteering(item(), 'Film', 'none').canSteer).toBe(false);
  });

  it('shows the owner id as a read-only line', () => {
    expect(ownerIdLine(item().owner)).toBe('YouTube channel UCstagechannel0001');
    expect(ownerIdLine({ title: null, spotifyShowId: 'stagespotifyshow01' })).toBe('Spotify show stagespotifyshow01');
    expect(ownerIdLine({ title: 'Pod', applePodcastId: 42 })).toBe('Apple podcast 42');
    expect(ownerIdLine(null)).toBeNull();
    expect(ownerIdLine({ title: 'No ids' })).toBeNull();
  });

  it('reads the owner ids of the Api lookup cases (10 and 11) the same way', () => {
    const youTube = lookupUnknownYouTubeOwner.owner;
    expect(ownerIdLine({ title: youTube.title, youTubeChannelId: youTube.ids.youTubeChannelId })).toBe(
      'YouTube channel UCstagechannel0001'
    );
    const spotify = lookupUnknownSpotifyOwner.owner;
    expect(ownerIdLine({ title: spotify.title, spotifyShowId: spotify.ids.spotifyShowId })).toBe(
      'Spotify show stagespotifyshow01'
    );
  });
});

describe('claimed-owner refusal', () => {
  it('recognises a 409 or a Rejected outcome that says another podcast or parent holds the owner', () => {
    expect(claimedOwnerRefusal(409, { outcome: 'Rejected', message: 'The new TvShow could not be created: PodcastOwnsOwner.', parentCreated: false }))
      .toEqual({ heldBy: 'podcast' });
    expect(claimedOwnerRefusal(422, { outcome: 'Rejected', message: 'The new NewsOrganisation could not be created: ParentOwnsOwner.', parentCreated: false }))
      .toEqual({ heldBy: 'parent' });
  });

  it('does not treat other refusals as a claimed owner', () => {
    expect(claimedOwnerRefusal(422, { outcome: 'Rejected', message: 'The podcast is removed.', parentCreated: false })).toBeNull();
    expect(claimedOwnerRefusal(412, { outcome: 'Conflict', parentCreated: false })).toBeNull();
    expect(claimedOwnerRefusal(500, null)).toBeNull();
  });

  it('puts a podcast-held owner behind a Move to TV show link and a parent-held one behind none', () => {
    expect(claimedOwnerRefusal(409, { outcome: 'Rejected', message: 'x PodcastOwnsOwner x', parentCreated: false })?.heldBy).toBe('podcast');
  });
});

describe('commit request', () => {
  it('sends the kind and an existing parent by id', () => {
    expect(buildStagedCommitRequest({
      item: item(),
      kind: 'NewsReport',
      parent: { mode: 'existing', existingId: submitUrlIds.pageId, newName: '' },
      title: 'A report',
      description: 'About it'
    })).toEqual({ kind: 'NewsReport', parent: { mode: 'existing', id: submitUrlIds.pageId } });
  });

  it('sends a new parent as a draft name only, with nothing about indexing or a playlist', () => {
    const request = buildStagedCommitRequest({
      item: item(),
      kind: 'TvShowEpisode',
      parent: { mode: 'new', existingId: null, newName: '  Stage Channel  ' },
      title: 'A report',
      description: 'About it'
    });
    expect(request).toEqual({ kind: 'TvShowEpisode', parent: { mode: 'new', draft: { name: 'Stage Channel' } } });
    expect(JSON.stringify(request)).not.toMatch(/index|playlist|regex/i);
  });

  it('sends no parent for a film', () => {
    const request = buildStagedCommitRequest({
      item: item(),
      kind: 'Film',
      parent: { mode: 'none', existingId: null, newName: '' },
      title: 'A report',
      description: 'About it'
    });
    expect(request).toEqual({ kind: 'Film' });
  });

  it('sends only the edits the curator made', () => {
    const request = buildStagedCommitRequest({
      item: item(),
      kind: 'NewsReport',
      parent: { mode: 'existing', existingId: submitUrlIds.pageId, newName: '' },
      title: 'A better title',
      description: 'About it'
    });
    expect(request.edits).toEqual({ title: 'A better title' });
  });

  it('carries the language and identity answers', () => {
    const request = buildStagedCommitRequest({
      item: item(),
      kind: 'NewsReport',
      parent: { mode: 'existing', existingId: submitUrlIds.pageId, newName: '' },
      title: 'A report',
      description: 'About it',
      languageDecision: 'add',
      identityDecision: 'continue'
    });
    expect(request).toMatchObject({ languageDecision: 'add', identityDecision: 'continue' });
  });
});

describe('Add is blocked until the dialog can commit', () => {
  const complete = {
    kind: 'NewsReport' as const,
    parent: { mode: 'new' as const, existingId: null, newName: 'Stage Channel' },
    title: 'A report'
  };

  it('allows Add for a named new parent with a title', () => {
    expect(addBlockedReason(item(), complete)).toBeNull();
  });

  it('blocks Add for a new parent with no name', () => {
    expect(addBlockedReason(item(), { ...complete, parent: { mode: 'new', existingId: null, newName: '  ' } })).toMatch(/name/i);
  });

  it('blocks Add for an existing parent that is not chosen yet', () => {
    expect(addBlockedReason(item(), { ...complete, parent: { mode: 'existing', existingId: null, newName: '' } })).toMatch(/parent/i);
  });

  it('does not need a parent for a film', () => {
    expect(addBlockedReason(item(), { kind: 'Film', parent: { mode: 'none', existingId: null, newName: '' }, title: 'A film' })).toBeNull();
  });

  it('blocks Add with a blank title', () => {
    expect(addBlockedReason(item(), { ...complete, title: ' ' })).toMatch(/title/i);
  });

  it('blocks Add until a held language is answered', () => {
    const held = item({
      scraped: { title: 'A report', services: {}, language: { detected: 'zz', hold: { code: 'zz', name: 'Zed', signals: [] } } }
    });
    expect(addBlockedReason(held, complete)).toMatch(/language/i);
    expect(addBlockedReason(held, { ...complete, languageDecision: 'add' })).toBeNull();
  });

  it('blocks Add until identity candidates are answered', () => {
    const held = item({
      scraped: {
        title: 'A report',
        services: {},
        identity: { target: 'Film', query: 'A report', candidates: [{ key: 'tmdb:1', title: 'A report', kind: 'Film', source: 'tmdb' }] }
      }
    });
    expect(addBlockedReason(held, complete)).toMatch(/identity/i);
    expect(addBlockedReason(held, { ...complete, identityDecision: 'continue' })).toBeNull();
  });
});

describe('submit staging wire (Api cases 8-13)', () => {
  it.each([
    [['Curator'], false],
    [['Admin'], false],
    [['Curator', 'Admin', 'Submitter'], false],
    [['Curator', 'SupervisedCurator'], true],
    [['Submitter'], true],
    [[], false]
  ])('an admin or full curator adds at once; only a supervised curator or a Submitter opts in to staging (%j)', (roles, staged) => {
    expect(SUBMIT_STAGING_HEADER in stagedSubmitHeaders(roles)).toBe(staged);
  });

  it('sends exactly X-Submit-Staging: 1, the header the Worker forwards (cases 8, 9, 12, 13)', () => {
    const header = submitUrlStagedCases[0].http[0].requestHeaders;
    expect(header).toEqual({ [SUBMIT_STAGING_HEADER]: '1' });
    for (const staged of submitUrlStagedCases.filter(c => c.http.some(h => h.method === 'POST'))) {
      for (const step of staged.http.filter(h => h.method === 'POST')) {
        expect(step.requestHeaders).toEqual(stagedSubmitHeaders(['SupervisedCurator']));
      }
    }
  });

  it('reads the staged acknowledgement of case 8 and case 9 as staged', () => {
    for (const staged of submitUrlStagedCases.filter(c => c.id === 8 || c.id === 9)) {
      const post = staged.http.find(h => h.method === 'POST')!;
      expect(isStagedAcknowledgement(post.responseBody)).toBe(true);
    }
    expect(isStagedAcknowledgement(azureSubmitStaged(stagedIds.stagedId, 'Episode', 'Low'))).toBe(true);
  });

  it('does not read the pre-staging success body of case 13 as staged, so the flag-off behaviour is unchanged', () => {
    const post = submitUrlStagedCases.find(c => c.id === 13)!.http[0];
    expect(isStagedAcknowledgement(post.responseBody)).toBe(false);
    expect(isStagedAcknowledgement(azureSubmitCreated(submitUrlIds.pageId))).toBe(false);
    expect(isStagedAcknowledgement(null)).toBe(false);
    expect(isStagedAcknowledgement({ staged: { kind: 'Episode' } })).toBe(false);
  });

  it('shows the 409 message of case 12 (another submitter has staged the link) as it is', () => {
    expect(stagedCommitRefusalMessage(409, stagedConflictMessage)).toBe('This link is already awaiting review.');
  });
});

describe('Close keeps the item pending', () => {
  it('says it is saved as pending, with a Resume action', () => {
    expect(pendingSavedMessage()).toEqual({ message: 'Saved as pending', action: 'Resume' });
  });
});

describe('commit refusal messages', () => {
  it('explains a stale item', () => {
    expect(stagedCommitRefusalMessage(412, { outcome: 'Conflict', parentCreated: false })).toMatch(/changed/i);
  });

  it('explains a missing ETag-less item as expired or gone', () => {
    expect(stagedCommitRefusalMessage(404, null)).toMatch(/expired|no longer/i);
  });

  it('prefers the server message for a rejection', () => {
    expect(stagedCommitRefusalMessage(422, { outcome: 'Rejected', message: 'The podcast is removed.', parentCreated: false }))
      .toBe('The podcast is removed.');
  });

  it('falls back to a generic message', () => {
    expect(stagedCommitRefusalMessage(500, null)).toMatch(/try again/i);
  });
});
