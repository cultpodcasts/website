import type { IndexPodcastBacklogJobStatusResponse } from '@cultpodcasts/contracts';
import { backlogJobResult, backlogProgressLabel, backlogStatusPath, isBacklogJobFinished, resolveStatusPath } from './backlog-job';

const status = (over: Partial<IndexPodcastBacklogJobStatusResponse>): IndexPodcastBacklogJobStatusResponse => ({
  status: 'Running',
  totalEpisodes: 10,
  processedEpisodes: 4,
  savedEpisodes: 4,
  ...over
});

describe('backlog job helpers (RPP #1668)', () => {
  it('resolves the Api-relative statusPath to an absolute path and falls back to the constructed route', () => {
    expect(resolveStatusPath('podcast/index/Show%20X/backlog/status', 'Show X')).toBe('/podcast/index/Show%20X/backlog/status');
    expect(resolveStatusPath(null, 'Show X')).toBe(backlogStatusPath('Show X'));
    expect(backlogStatusPath('Show X')).toBe('/podcast/index/Show%20X/backlog/status');
  });

  it('is finished for Completed, Failed and Idle only', () => {
    for (const [s, finished] of [['Queued', false], ['Running', false], ['Completed', true], ['Failed', true], ['Idle', true]] as const) {
      expect(isBacklogJobFinished(status({ status: s }))).toBe(finished);
    }
  });

  it('labels progress, and waits while queued or before the total is known', () => {
    expect(backlogProgressLabel(null)).toBe('Waiting for the backlog index to start…');
    expect(backlogProgressLabel(status({ status: 'Queued', totalEpisodes: 0 }))).toBe('Waiting for the backlog index to start…');
    expect(backlogProgressLabel(status({}))).toBe('Indexing the backlog: 4 of 10 episodes processed');
  });

  it('omits a blank failureReason from a Failed result', () => {
    expect(backlogJobResult(status({ status: 'Failed', failureReason: '  ' }))).toEqual({
      backlogFailed: true,
      backlogJob: { total: 10, processed: 4, saved: 4 }
    });
  });
});
