import { HttpErrorResponse } from '@angular/common/http';
import type { DiscoveryIdentityHoldDto } from '@cultpodcasts/contracts';
import { Podcast } from '../podcast.interface';
import {
  canResolveIdentityHold,
  holdCandidates,
  identityHoldCommandFailure,
  playlistScopePatch,
  playlistScopePlan,
  preselectedPodcastId
} from './discovery-identity-hold.util';

const podcastA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const podcastB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const channel = 'UCsharedchannel000000001';

function hold(over: Partial<DiscoveryIdentityHoldDto> = {}): DiscoveryIdentityHoldDto {
  return {
    id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
    discoveryResultsDocumentId: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
    createdUtc: '2026-12-18T10:00:00Z',
    channelId: channel,
    candidates: [{ podcastId: podcastA, name: 'Alpha Show' }, { podcastId: podcastB, name: 'Beta Show' }],
    ...over
  };
}

function podcast(over: Partial<Podcast> = {}): Podcast {
  return { youTubeChannelId: channel, youTubePlaylistId: '', ...over } as Podcast;
}

function failure(status: number, body: unknown = null): HttpErrorResponse {
  return new HttpErrorResponse({ status, error: body });
}

describe('canResolveIdentityHold', () => {
  it('lets a curator resolve and refuses a supervised curator, whose Save is held for a supervisor', () => {
    expect(canResolveIdentityHold(['Curator'])).toBe(true);
    expect(canResolveIdentityHold(['Curator', 'SupervisedCurator'])).toBe(false);
    expect(canResolveIdentityHold(['SupervisedCurator'])).toBe(false);
  });
});

describe('hold candidates and preselection', () => {
  it('lists each stored candidate by podcast id and name snapshot', () => {
    expect(holdCandidates(hold())).toEqual([
      { id: podcastA, name: 'Alpha Show' },
      { id: podcastB, name: 'Beta Show' }
    ]);
  });

  it('preselects the server choice only when it is still a candidate; otherwise nothing is chosen', () => {
    expect(preselectedPodcastId(hold({ preselectedPodcastId: podcastB }))).toBe(podcastB);
    expect(preselectedPodcastId(hold({ preselectedPodcastId: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee' }))).toBeNull();
    expect(preselectedPodcastId(hold({ preselectedPodcastId: null }))).toBeNull();
    expect(preselectedPodcastId(hold())).toBeNull();
  });
});

describe('identityHoldCommandFailure', () => {
  it('tells the curator a 409 on resolve means another podcast was chosen or the report is unprocessed, and refreshes the list', () => {
    const result = identityHoldCommandFailure('resolve', failure(409));
    expect(result.message).toContain('different podcast was already chosen');
    expect(result.reloadHolds).toBe(true);
  });

  it('says a 409 on dismiss means the hold was already resolved', () => {
    const result = identityHoldCommandFailure('dismiss', failure(409));
    expect(result.message).toContain('already resolved');
    expect(result.reloadHolds).toBe(true);
  });

  it('maps 404 to a gone hold and refreshes the list', () => {
    const result = identityHoldCommandFailure('resolve', failure(404));
    expect(result.message).toContain('no longer exists');
    expect(result.reloadHolds).toBe(true);
  });

  it('maps 400 to a non-candidate choice and keeps the list as it is', () => {
    const result = identityHoldCommandFailure('resolve', failure(400));
    expect(result.message).toContain('not one of the candidates');
    expect(result.reloadHolds).toBe(false);
  });

  it('maps 500 on resolve to a failed resubmit with the hold still open, with the server reason', () => {
    const result = identityHoldCommandFailure('resolve', failure(500, { error: 'LanguageDecisionRequired' }));
    expect(result.message).toContain('The hold is still open');
    expect(result.message).toContain('LanguageDecisionRequired');
    expect(result.reloadHolds).toBe(false);
  });

  it('maps 403 to the supervised-curator refusal', () => {
    expect(identityHoldCommandFailure('resolve', failure(403)).message).toContain('cannot resolve holds');
  });

  it('falls back to a connection message for anything else', () => {
    expect(identityHoldCommandFailure('dismiss', failure(0)).message).toContain('could not be dismissed');
  });
});

describe('playlist scope', () => {
  it('scopes the main playlist when the held channel is the main channel', () => {
    const p = podcast({ youTubePlaylistId: 'PLold' });
    const plan = playlistScopePlan(p, channel);
    expect(plan).toEqual({ kind: 'main', channelId: channel, current: 'PLold' });
    expect(playlistScopePatch(p, plan, ' PLnew ')).toEqual({ youTubePlaylistId: 'PLnew' });
  });

  it('scopes an additional channel row and keeps the other rows when the held channel is an additional channel', () => {
    const p = podcast({
      youTubeChannelId: 'UCmainchannel0000000001',
      additionalYouTubeChannels: [
        { youTubeChannelId: 'UCother00000000000000001', youTubePlaylistId: 'PLother' },
        { youTubeChannelId: channel, youTubePlaylistId: null }
      ]
    });
    const plan = playlistScopePlan(p, channel);
    expect(plan).toEqual({ kind: 'additional', channelId: channel, current: '' });
    expect(playlistScopePatch(p, plan, 'PLnew')).toEqual({
      additionalYouTubeChannels: [
        { youTubeChannelId: 'UCother00000000000000001', youTubePlaylistId: 'PLother' },
        { youTubeChannelId: channel, youTubePlaylistId: 'PLnew' }
      ]
    });
  });

  it('offers nothing when the podcast does not list the held channel, and never patches a blank playlist', () => {
    const p = podcast({ youTubeChannelId: 'UCmainchannel0000000001' });
    const plan = playlistScopePlan(p, channel);
    expect(plan.kind).toBe('none');
    expect(playlistScopePatch(p, plan, 'PLnew')).toBeNull();
    expect(playlistScopePatch(podcast(), playlistScopePlan(podcast(), channel), '  ')).toBeNull();
  });
});
