import type { StagedSubmissionDto } from '@cultpodcasts/contracts';
import { savedChoiceLines, stagedFacts, stagedLinks, stagedParentName, stagedThumbnail } from './staged-details.util';
import { initialParentChoice } from './staged-submission.util';

const video = 'https://www.youtube.com/watch?v=abcdefghijk';

function item(over: Partial<StagedSubmissionDto> = {}): StagedSubmissionDto {
  return {
    id: 'x', state: 'Staged', source: 'Website', submittedUrl: 'https://open.spotify.com/episode/1',
    normalisedUrls: ['https://open.spotify.com/episode/1'], createdAt: '', updatedAt: '', expiresAt: '',
    scraped: { services: {} }, returns: [], ...over
  };
}

describe('What a pending row shows about its item (#954, #956)', () => {
  it('uses the scraped image when there is one', () => {
    expect(stagedThumbnail(item({ submittedUrl: video, scraped: { image: 'https://img/x.jpg', services: {} } })))
      .toBe('https://img/x.jpg');
  });

  it.each([
    video, 'https://youtu.be/abcdefghijk', 'https://www.youtube.com/shorts/abcdefghijk', 'https://m.youtube.com/live/abcdefghijk'
  ])('else derives it from the YouTube link %s, even when that is not the submitted one', url => {
    expect(stagedThumbnail(item({ normalisedUrls: ['https://open.spotify.com/episode/1', url] })))
      .toBe('https://i.ytimg.com/vi/abcdefghijk/hqdefault.jpg');
  });

  it('has none without an image or a YouTube video', () => {
    expect(stagedThumbnail(item())).toBeNull();
    expect(stagedThumbnail(item({ submittedUrl: 'https://www.youtube.com/@channel' }))).toBeNull();
  });

  it('names the proposed parent before the owner', () => {
    expect(stagedParentName(item({ owner: { title: 'Owner' } }))).toBe('Owner');
    expect(stagedParentName(item({ owner: { title: 'Owner' }, proposedParent: { mode: 'Existing', kind: 'Podcast', name: 'Proposed' } })))
      .toBe('Proposed');
    expect(stagedParentName(item())).toBeNull();
  });

  it('lists release, duration and explicit only when known', () => {
    expect(stagedFacts(item())).toEqual([]);
    expect(stagedFacts(item({ scraped: { release: '2026-12-01T00:00:00Z', duration: '00:41:07.5000000', explicit: true, services: {} } })))
      .toEqual(['Released 1 Dec 2026', 'Duration 00:41:07', 'Explicit']);
  });

  it('links every URL the item covers', () => {
    expect(stagedLinks(item())).toEqual([]);
    expect(stagedLinks(item({ normalisedUrls: ['https://open.spotify.com/episode/1', video] })).map(link => link.label))
      .toEqual(['Spotify', 'YouTube']);
  });

  it('says what the saved choices will do', () => {
    expect(savedChoiceLines(null)).toEqual([]);
    expect(savedChoiceLines({ addSubjects: ['A'], keepAsPodcast: true }))
      .toEqual(['add subjects A', 'keep as a podcast episode']);
  });
});

describe('The parent the Add dialog starts on (#959)', () => {
  const showOnly = { showName: 'A Show', services: {} };

  it('starts on Find existing with the name when several parents have it', () => {
    expect(initialParentChoice(item({ scraped: showOnly, proposedParent: { mode: 'Ambiguous', kind: 'Podcast' } }), 'Episode'))
      .toEqual({ mode: 'existing', existingId: null, newName: 'A Show' });
  });

  it('starts on Create new for a kind the ambiguous proposal is not about', () => {
    expect(initialParentChoice(item({ scraped: showOnly, proposedParent: { mode: 'Ambiguous', kind: 'Podcast' } }), 'TvShowEpisode').mode)
      .toBe('new');
  });
});
