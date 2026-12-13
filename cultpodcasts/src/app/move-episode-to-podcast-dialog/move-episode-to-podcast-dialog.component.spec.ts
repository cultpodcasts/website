import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { AUTH_SCOPE } from '../auth.interceptor';
import { environment } from '../../environments/environment';
import { SearchSuggestionsService } from '../search-suggestions.service';
import {
  MoveEpisodeToPodcastDialogComponent,
  moveToPodcastErrorMessage
} from './move-episode-to-podcast-dialog.component';
import { HttpErrorResponse } from '@angular/common/http';

const podcastId = '4d3c2b1a-0f9e-4d8c-8b7a-6f5e4d3c2b1a';
const episodeId = '8f7e6d5c-4b3a-4291-8e7d-6c5b4a392817';
const targetPodcastId = '925e2a11-668f-4dfa-a78d-57dd4de0051f';

describe('MoveEpisodeToPodcastDialogComponent', () => {
  let fixture: ComponentFixture<MoveEpisodeToPodcastDialogComponent>;
  let close: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    close = vi.fn();
    await TestBed.configureTestingModule({
      imports: [MoveEpisodeToPodcastDialogComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: MatDialogRef, useValue: { close } },
        {
          provide: MAT_DIALOG_DATA,
          useValue: {
            podcastId,
            podcastName: 'Source Show',
            episodeId,
            episodeTitle: 'Synthetic Episode'
          }
        },
        { provide: SearchSuggestionsService, useValue: { preload: () => undefined, suggest: async () => [] } }
      ]
    }).compileComponents();
    fixture = TestBed.createComponent(MoveEpisodeToPodcastDialogComponent);
    fixture.detectChanges();
  });

  afterEach(() => {
    TestBed.inject(HttpTestingController).verify();
  });

  it('POSTs admin /episode/{podcastId}/{episodeId}/podcast with targetPodcastName and closes on 202', () => {
    const sut = fixture.componentInstance;
    sut.podcastQuery.setValue('Target Show');
    fixture.detectChanges();
    sut.move();
    const http = TestBed.inject(HttpTestingController);
    const req = http.expectOne(
      new URL(`/episode/${podcastId}/${episodeId}/podcast`, environment.api).toString()
    );
    expect(req.request.method).toBe('POST');
    expect(req.request.context.get(AUTH_SCOPE)).toBe('admin');
    expect(req.request.body).toEqual({ targetPodcastName: 'Target Show' });
    req.flush(
      {
        targetPodcastId,
        targetPodcastName: 'Target Show',
        episodeId,
        sitePath: '/podcast/Target%20Show/x'
      },
      { status: 202, statusText: 'Accepted' }
    );
    expect(close).toHaveBeenCalledWith(
      expect.objectContaining({
        moved: true,
        targetPodcastId,
        targetPodcastName: 'Target Show',
        episodeId
      })
    );
  });

  it('does not allow moving to the same podcast name', () => {
    const sut = fixture.componentInstance;
    sut.podcastQuery.setValue('Source Show');
    fixture.detectChanges();
    expect(sut.request()).toBeNull();
  });

  it('does not allow moving to the same podcast id when pasted', () => {
    const sut = fixture.componentInstance;
    sut.podcastQuery.setValue(podcastId.toUpperCase());
    fixture.detectChanges();
    expect(sut.request()).toBeNull();
  });

  it('surfaces Azure conflict and indexing failure messages', () => {
    expect(
      moveToPodcastErrorMessage(
        new HttpErrorResponse({ status: 409, error: { error: 'Several podcasts have this name' } })
      )
    ).toBe('Several podcasts have this name');
    expect(
      moveToPodcastErrorMessage(
        new HttpErrorResponse({ status: 500, error: { failureIndexing: true } })
      )
    ).toMatch(/Search indexing failed/);
  });
});
