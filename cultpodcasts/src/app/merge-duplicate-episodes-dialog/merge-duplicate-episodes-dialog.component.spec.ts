import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { provideZonelessChangeDetection } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { of, throwError } from 'rxjs';
import { CurationSubmitService } from '../curation-submit.service';
import { MergeDuplicateEpisodesDialogData } from '../episode-merge.interface';
import {
  MergeDuplicateEpisodesDialogComponent,
  mergeDuplicateErrorMessage,
  parseGuidTokens,
  sourceEpisodeIdsFromText
} from './merge-duplicate-episodes-dialog.component';

const targetId = '0a9b8c7d-6e5f-4a3b-8c2d-1e0f9a8b7c6d';
const sourceA = '925e2a11-668f-4dfa-a78d-57dd4de0051f';
const sourceB = '7d1b9c40-2f6e-4a8b-9c3d-1e2f3a4b5c6d';
const podcastId = '3c1d2e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f';

describe('parseGuidTokens / sourceEpisodeIdsFromText', () => {
  it('parses comma, space and newline separated GUIDs and dedupes case-insensitively', () => {
    expect(parseGuidTokens(`${sourceA}, ${sourceA.toUpperCase()}\n${sourceB}`)).toEqual([sourceA, sourceB]);
  });

  it('requires at least one source other than the target', () => {
    expect(sourceEpisodeIdsFromText('', targetId)).toEqual({
      ids: [],
      error: 'Paste one or more episode ids from this podcast.'
    });
    expect(sourceEpisodeIdsFromText(targetId, targetId).error).toContain('not this one');
    expect(sourceEpisodeIdsFromText(`${targetId}\n${sourceA}`, targetId).ids).toEqual([sourceA]);
  });
});

describe('MergeDuplicateEpisodesDialogComponent', () => {
  let fixture: ComponentFixture<MergeDuplicateEpisodesDialogComponent>;
  let component: MergeDuplicateEpisodesDialogComponent;
  let dialogRef: { close: ReturnType<typeof vi.fn> };
  let postEpisodeMerge: ReturnType<typeof vi.fn>;
  const data: MergeDuplicateEpisodesDialogData = {
    podcastId,
    episodeId: targetId,
    episodeTitle: 'Synthetic Target Episode'
  };

  beforeEach(async () => {
    dialogRef = { close: vi.fn() };
    postEpisodeMerge = vi.fn();
    await TestBed.configureTestingModule({
      imports: [MergeDuplicateEpisodesDialogComponent],
      providers: [
        provideZonelessChangeDetection(),
        { provide: MatDialogRef, useValue: dialogRef },
        { provide: MAT_DIALOG_DATA, useValue: data },
        { provide: CurationSubmitService, useValue: { postEpisodeMerge } }
      ]
    }).compileComponents();

    fixture = TestBed.createComponent(MergeDuplicateEpisodesDialogComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('does not send until Merge is pressed, and Cancel closes merged:false', () => {
    component.cancel();

    expect(postEpisodeMerge).not.toHaveBeenCalled();
    expect(dialogRef.close).toHaveBeenCalledWith({ merged: false });
  });

  it('keeps Merge disabled until a valid source id is entered', () => {
    expect(component.canSend()).toBe(false);
    component.sources.setValue(sourceA);
    expect(component.canSend()).toBe(true);
  });

  it('POSTs sourceEpisodeIds and closes merged on 202', async () => {
    postEpisodeMerge.mockReturnValue(of({
      status: 202,
      body: { targetEpisodeId: targetId, mergedSourceEpisodeIds: [sourceA, sourceB] }
    }));
    component.sources.setValue(`${sourceA}\n${sourceB}`);

    await component.merge();

    expect(postEpisodeMerge).toHaveBeenCalledWith(podcastId, targetId, {
      sourceEpisodeIds: [sourceA, sourceB]
    });
    expect(dialogRef.close).toHaveBeenCalledWith({
      merged: true,
      targetEpisodeId: targetId,
      mergedSourceEpisodeIds: [sourceA, sourceB]
    });
  });

  it('stays open with an error on 409 service-link conflict', async () => {
    postEpisodeMerge.mockReturnValue(throwError(() => new HttpErrorResponse({
      status: 409,
      error: { error: 'Target already has a different spotify link.', targetEpisodeId: targetId }
    })));
    component.sources.setValue(sourceA);

    await component.merge();

    expect(dialogRef.close).not.toHaveBeenCalled();
    expect(component.isSending()).toBe(false);
    expect(component.error()).toBe('Target already has a different spotify link.');
  });

  it('stays open and explains failureIndexing 500 so the curator can re-send', async () => {
    postEpisodeMerge.mockReturnValue(throwError(() => new HttpErrorResponse({
      status: 500,
      error: { targetEpisodeId: targetId, failureIndexing: true, error: 'Search upsert failed' }
    })));
    component.sources.setValue(sourceA);

    await component.merge();

    expect(dialogRef.close).not.toHaveBeenCalled();
    expect(component.error()).toContain('Search upsert failed');
    expect(component.error()).toContain('send again');
  });

  it('shows a parse error without calling the API when only the target id is pasted', async () => {
    component.sources.setValue(targetId);

    await component.merge();

    expect(postEpisodeMerge).not.toHaveBeenCalled();
    expect(component.error()).toContain('not this one');
  });
});

describe('mergeDuplicateErrorMessage', () => {
  it('prefers the server error text for 400 and 409', () => {
    expect(mergeDuplicateErrorMessage(new HttpErrorResponse({
      status: 409,
      error: { error: 'Target already has a different youtube link.' }
    }))).toBe('Target already has a different youtube link.');
    expect(mergeDuplicateErrorMessage(new HttpErrorResponse({
      status: 400,
      error: { error: 'sourceEpisodeIds is required' }
    }))).toBe('sourceEpisodeIds is required');
  });

  it('explains 404 as already-merged / missing sources', () => {
    expect(mergeDuplicateErrorMessage(new HttpErrorResponse({ status: 404 }))).toContain('not found');
  });

  it('mentions re-send on failureIndexing 500', () => {
    expect(mergeDuplicateErrorMessage(new HttpErrorResponse({
      status: 500,
      error: { failureIndexing: true }
    }))).toContain('send again');
  });

  it('keeps re-send guidance when failureIndexing 500 includes a server error string', () => {
    const message = mergeDuplicateErrorMessage(new HttpErrorResponse({
      status: 500,
      error: { failureIndexing: true, error: 'Search upsert failed' }
    }));
    expect(message).toContain('Search upsert failed');
    expect(message).toContain('send again');
  });
});
