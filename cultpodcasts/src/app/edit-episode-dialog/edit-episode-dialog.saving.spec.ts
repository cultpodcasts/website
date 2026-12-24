import { ChangeDetectorRef } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { MatDialog, MatDialogRef } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { Router } from '@angular/router';
import { of, Subject, throwError } from 'rxjs';
import { staleYouTubeAlternatesMessage } from '../youtube-keep-list';
import { AuthServiceWrapper } from '../auth-service-wrapper.class';
import { wireApiEpisode } from '../api-episode.fixture';
import { buildEpisodeForm } from '../episode-form.util';
import { EditEpisodeDialogComponent } from './edit-episode-dialog.component';

const podcastId = '3c1d2e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f';
const episodeId = '7e6d5c4b-3a29-4180-9f8e-7d6c5b4a3921';

/** #802: Edit Episode blocks a second Submit while the send dialog is open, like the playable edit dialogs. */
describe('EditEpisodeDialogComponent saving guard', () => {
  let component: EditEpisodeDialogComponent;
  let dialogRef: { close: ReturnType<typeof vi.fn> };
  let sendClosed: Subject<{ updated: boolean; response?: unknown }>;
  let submit: ReturnType<typeof vi.fn>;
  let open: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    dialogRef = { close: vi.fn() };
    sendClosed = new Subject();
    submit = vi.fn();
    open = vi.fn(() => ({ componentInstance: { submit }, afterClosed: () => sendClosed }));
    component = new EditEpisodeDialogComponent(
      {} as AuthServiceWrapper,
      {} as HttpClient,
      dialogRef as unknown as MatDialogRef<EditEpisodeDialogComponent, any>,
      { podcastIdentifier: 'Synthetic Podcast', episodeId },
      { open } as unknown as MatDialog,
      { markForCheck: vi.fn() } as unknown as ChangeDetectorRef,
      { navigate: vi.fn() } as unknown as Router,
      { open: vi.fn() } as unknown as MatSnackBar);
    component.podcastId = podcastId;
    const episode = wireApiEpisode({
      id: episodeId,
      podcastId,
      title: 'Synthetic Episode Title',
      description: 'Synthetic description',
      release: new Date('2026-01-02T03:04:05Z'),
      duration: '01:00:00',
      subjects: [],
      guests: []
    });
    component.originalEpisode = episode;
    const form = buildEpisodeForm(episode);
    form.controls.title.setValue('Renamed');
    component.form.set(form);
  });

  it('is saving from Submit until the send dialog closes, and a second Submit opens no second send dialog', () => {
    expect(component.isSaving()).toBe(false);
    component.onSubmit();
    expect(component.isSaving()).toBe(true);
    component.onSubmit();
    expect(open).toHaveBeenCalledTimes(1);
    expect(submit).toHaveBeenCalledTimes(1);
  });

  it('is not saving again after a failed send (dialog closed without updating), so Submit works again', () => {
    component.onSubmit();
    sendClosed.next({ updated: false });
    expect(component.isSaving()).toBe(false);
    component.onSubmit();
    expect(open).toHaveBeenCalledTimes(2);
  });

  it('stays saving once the send succeeded, until this dialog closes', async () => {
    component.onSubmit();
    sendClosed.next({ updated: true, response: {} });
    await Promise.resolve();
    expect(component.isSaving()).toBe(true);
  });
});

/** #802: the additional-YouTube keep-list check runs before the send dialog and holds the saving state. */
describe('EditEpisodeDialogComponent keep-list check saving guard', () => {
  let component: EditEpisodeDialogComponent;
  let getToken: ReturnType<typeof vi.fn>;
  let httpGet: ReturnType<typeof vi.fn>;
  let open: ReturnType<typeof vi.fn>;
  let submit: ReturnType<typeof vi.fn>;
  let sendClosed: Subject<{ updated: boolean }>;

  const known = { youTubeId: 'known1', url: 'https://www.youtube.com/watch?v=known1', title: 'Known', channelName: 'Chan' };
  const unseen = { ...known, youTubeId: 'unseen1', url: 'https://www.youtube.com/watch?v=unseen1' };
  const settle = async () => { for (let i = 0; i < 10; i++) { await Promise.resolve(); } };
  let errorParagraph: HTMLElement;
  // Stands in for the template: the error paragraph exists only once the view is re-rendered.
  const detectChanges = vi.fn(() => document.body.appendChild(errorParagraph));

  afterEach(() => errorParagraph.remove());

  beforeEach(() => {
    errorParagraph = document.createElement('p');
    errorParagraph.id = 'submit-error';
    errorParagraph.tabIndex = -1;
    getToken = vi.fn(() => of('test-token'));
    httpGet = vi.fn(() => of({ additionalYouTube: [known] }));
    sendClosed = new Subject();
    submit = vi.fn();
    open = vi.fn(() => ({ componentInstance: { submit }, afterClosed: () => sendClosed }));
    component = new EditEpisodeDialogComponent(
      { authService: { getAccessTokenSilently: getToken } } as unknown as AuthServiceWrapper,
      { get: httpGet } as unknown as HttpClient,
      { close: vi.fn() } as unknown as MatDialogRef<EditEpisodeDialogComponent, any>,
      { podcastIdentifier: 'Synthetic Podcast', episodeId },
      { open } as unknown as MatDialog,
      { markForCheck: vi.fn(), detectChanges } as unknown as ChangeDetectorRef,
      { navigate: vi.fn() } as unknown as Router,
      { open: vi.fn() } as unknown as MatSnackBar);
    component.podcastId = podcastId;
    const episode = wireApiEpisode({
      id: episodeId, podcastId, title: 'T', description: 'D', release: new Date('2026-01-02T03:04:05Z'),
      duration: '01:00:00', subjects: [], guests: [], additionalYouTube: [known]
    });
    component.originalEpisode = episode;
    const form = buildEpisodeForm(episode);
    // Dropping the row makes additionalYouTube part of the change set, which triggers the keep-list check.
    form.controls.additionalYouTube.removeAt(0);
    component.form.set(form);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  it('is saving during the check and a second Submit is ignored', async () => {
    component.onSubmit();
    expect(component.isSaving()).toBe(true);
    component.onSubmit();
    await settle();
    expect(getToken).toHaveBeenCalledTimes(1);
    expect(httpGet).toHaveBeenCalledTimes(1);
  });

  it('an unseen YouTube id clears saving, shows the stale message and opens no send dialog', async () => {
    httpGet.mockReturnValue(of({ additionalYouTube: [known, unseen] }));
    component.onSubmit();
    await settle();
    expect(component.isSaving()).toBe(false);
    expect(component.submitError()).toBe(staleYouTubeAlternatesMessage(1, 'episode'));
    expect(document.activeElement).toBe(errorParagraph);
    expect(open).not.toHaveBeenCalled();
  });

  it('a token error clears saving, shows the could-not-check message and opens no send dialog', async () => {
    getToken.mockReturnValue(throwError(() => new Error('no token')));
    component.onSubmit();
    await settle();
    expect(document.activeElement).toBe(errorParagraph);
    expect(component.isSaving()).toBe(false);
    expect(component.submitError()).toBe('Could not check additional YouTube uploads before saving');
    expect(open).not.toHaveBeenCalled();
  });

  it('a GET error clears saving, shows the could-not-check message and opens no send dialog', async () => {
    httpGet.mockReturnValue(throwError(() => new Error('offline')));
    component.onSubmit();
    await settle();
    expect(component.isSaving()).toBe(false);
    expect(component.submitError()).toBe('Could not check additional YouTube uploads before saving');
    expect(open).not.toHaveBeenCalled();
  });

  it('a passing check opens the send dialog with saving still true, and Submit works again after a failed send', async () => {
    component.onSubmit();
    await settle();
    expect(open).toHaveBeenCalledTimes(1);
    expect(submit).toHaveBeenCalledTimes(1);
    expect(component.isSaving()).toBe(true);
    sendClosed.next({ updated: false });
    expect(component.isSaving()).toBe(false);
  });
});
