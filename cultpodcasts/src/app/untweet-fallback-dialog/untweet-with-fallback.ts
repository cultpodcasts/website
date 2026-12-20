import { MatDialog } from '@angular/material/dialog';
import { firstValueFrom } from 'rxjs';
import type { ApiEpisode } from '../api-episode.interface';
import type { EpisodeUpdateService } from '../episode-update.service';
import { openUntweetFallbackDialog } from './untweet-fallback-dialog.component';
import { untweetFallbackDataFrom } from './untweet-fallback.util';

/**
 * The un-tweet flow both episode lists share (RPP#1936): un-tweet, hand the GET body to `bind` straight away (so the
 * card shows the real state behind the dialog), and when X blocked the delete open Delete manually / Mark as
 * un-tweeted. Resolves the episode the list should finally show: the dialog's re-read episode after Mark as
 * un-tweeted, else the GET body. Rejects if the un-tweet or the dialog fails, so the caller reports it.
 */
export async function untweetWithFallback(
  episodeUpdate: Pick<EpisodeUpdateService, 'untweet'>,
  dialog: Pick<MatDialog, 'open'>,
  episode: ApiEpisode,
  bind: (episode: ApiEpisode) => void
): Promise<ApiEpisode> {
  const outcome = await episodeUpdate.untweet(episode);
  bind(outcome.episode);
  const fallback = untweetFallbackDataFrom(episode.id, outcome);
  if (!fallback) {
    return outcome.episode;
  }
  const result = await firstValueFrom(openUntweetFallbackDialog(dialog as MatDialog, fallback).afterClosed());
  return result && 'markedUnTweeted' in result ? result.episode : outcome.episode;
}
