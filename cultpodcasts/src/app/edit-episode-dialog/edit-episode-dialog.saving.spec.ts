import { ChangeDetectorRef } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { MatDialog, MatDialogRef } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { Router } from '@angular/router';
import { Subject } from 'rxjs';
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
