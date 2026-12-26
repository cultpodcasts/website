import { ChangeDetectorRef } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { MatDialog, MatDialogRef } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { Router } from '@angular/router';
import { Subject } from 'rxjs';
import { AuthServiceWrapper } from '../auth-service-wrapper.class';
import { ApiEpisode } from '../api-episode.interface';
import { buildEpisodeForm } from '../episode-form.util';
import { EditEpisodeDialogComponent } from './edit-episode-dialog.component';

const podcastId = '3c1d2e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f';
const episodeId = '7e6d5c4b-3a29-4180-9f8e-7d6c5b4a3921';

const episode = {
  id: episodeId,
  podcastId,
  title: 'Synthetic Episode Title',
  description: 'Synthetic description',
  ignored: true,
  release: new Date('2026-01-02T03:04:05Z'),
  duration: '00:30:00',
  subjects: ['Arts'],
  guests: []
} as unknown as ApiEpisode;

/** website #856: Add Episode is this dialog, and what follows a new podcast still happens after any way of closing it. */
describe('EditEpisodeDialogComponent for a newly submitted episode', () => {
  let closed: Subject<unknown>;
  let close: ReturnType<typeof vi.fn>;
  let open: ReturnType<typeof vi.fn>;

  function create(isNewPodcast: boolean): EditEpisodeDialogComponent {
    closed = new Subject<unknown>();
    close = vi.fn();
    open = vi.fn(() => ({ afterClosed: () => closed }));
    const component = new EditEpisodeDialogComponent(
      {} as AuthServiceWrapper,
      {} as HttpClient,
      { close } as unknown as MatDialogRef<EditEpisodeDialogComponent, any>,
      { podcastIdentifier: podcastId, episodeId, isNewEpisode: true, isNewPodcast },
      { open } as unknown as MatDialog,
      {} as ChangeDetectorRef,
      { navigate: vi.fn() } as unknown as Router,
      { open: vi.fn() } as unknown as MatSnackBar);
    component.podcastId = podcastId;
    component.podcastName.set('Synthetic Podcast');
    component.originalEpisode = episode;
    const form = buildEpisodeForm(episode);
    form.controls.ignored.setValue(false);
    component.form.set(form);
    return component;
  }

  const followUp = {
    isNewPodcast: true,
    podcastName: 'Synthetic Podcast',
    podcastId,
    episodeLangUnset: true,
    defaultSubjectFromEpisode: 'Arts',
    forceBypassShortEpisodeChecking: true
  };

  it('Close carries the new podcast follow-up', () => {
    create(true).close();

    expect(close).toHaveBeenCalledWith({ closed: true, ...followUp });
  });

  it('a move to a film carries the new podcast follow-up', () => {
    create(true).moveToFilm();
    closed.next({ moved: true, filmId: '1f2e3d4c-5b6a-4978-8a9b-0c1d2e3f4a5b', name: 'Synthetic Film' });

    expect(close).toHaveBeenCalledWith({ movedToFilm: true, ...followUp });
  });

  it('Close before the podcast has loaded still names the podcast it was opened for, and no empty name', () => {
    const component = create(true);
    component.podcastId = '';
    component.podcastName.set('');
    component.originalEpisode = undefined;
    component.form.set(undefined);

    component.close();

    const result = close.mock.calls[0][0];
    expect(result.podcastId).toBe(podcastId);
    expect(result.podcastName).toBeUndefined();
  });

  it('adds nothing when the podcast already existed', () => {
    create(false).close();

    expect(close).toHaveBeenCalledWith({ closed: true });
  });

  it('an unsaved Approve / Reject choice counts as unsaved before a move', () => {
    const component = create(false);
    component.setApprovalDecision('Approve');

    component.moveToFilm();

    expect(open.mock.calls[0][1].data.hasUnsavedChanges).toBe(true);
  });
});
