import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { provideZonelessChangeDetection } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { of, throwError } from 'rxjs';
import { GuidService } from '../guid.service';
import { CurationSubmitService } from '../curation-submit.service';
import { MergeDuplicateEpisodesDialogData } from '../episode-merge.interface';
import {
  MergeDuplicateEpisodesDialogComponent,
  collapseEpisodeIdsIntoField,
  mergeDuplicateErrorMessage,
  parseEpisodeIdsFromPaste,
  parseGuidTokens,
  rejectedTokens,
  compactIdToGuid,
  sourceEpisodeIdsFromText,
  textFromDataTransfer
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
      error: 'Paste or drop one or more episode ids or URLs from this podcast.'
    });
    expect(sourceEpisodeIdsFromText(targetId, targetId).error).toContain('not this one');
    expect(sourceEpisodeIdsFromText(`${targetId}\n${sourceA}`, targetId).ids).toEqual([sourceA]);
  });
});

describe('parseEpisodeIdsFromPaste / collapseEpisodeIdsIntoField', () => {
  it('takes only the episode id from /episode/{podcastId}/{episodeId} URLs', () => {
    const url = `https://api.example/episode/${podcastId}/${sourceA}`;
    expect(parseEpisodeIdsFromPaste(url)).toEqual([sourceA]);
  });

  it('takes ids from curator /episodes/ paths (comma-separated ok)', () => {
    expect(parseEpisodeIdsFromPaste(`https://cultpodcasts.com/episodes/${sourceA},${sourceB}`)).toEqual([
      sourceA,
      sourceB
    ]);
  });

  it('unions path-derived ids with sibling bare GUIDs in the same paste', () => {
    expect(
      parseEpisodeIdsFromPaste(`https://cultpodcasts.com/episodes/${sourceA}\n${sourceB}`)
    ).toEqual([sourceA, sourceB]);
    expect(
      parseEpisodeIdsFromPaste(`https://api.example/episode/${podcastId}/${sourceA}\n${sourceB}`)
    ).toEqual([sourceA, sourceB]);
  });

  it('does not treat incomplete /episode/{podcastId} as a source', () => {
    expect(parseEpisodeIdsFromPaste(`https://api.example/episode/${podcastId}`)).toEqual([]);
  });

  it('collapses a pasted URL into bare ids and appends to existing field ids', () => {
    expect(collapseEpisodeIdsIntoField(sourceA, `https://cultpodcasts.com/episodes/${sourceB}`)).toBe(
      `${sourceA}\n${sourceB}`
    );
  });

  it('returns null when incoming text has no episode id so default paste can proceed', () => {
    expect(collapseEpisodeIdsIntoField('', 'https://cultpodcasts.com/podcast/SomeShow')).toBeNull();
  });
});

describe('compact (base64url) site episode ids (website#810)', () => {
  const siteCompact = '-YQ-qWxbz0_Dxg6QaYZA5A';
  const siteGuid = 'a93f84fd-5b6c-4fcf-83c6-0e90698640e4';
  const siteUrl = `https://cultpodcasts.com/podcast/Meghan%20Murphy/${siteCompact}`;
  const compactB = new GuidService().toBase64(sourceB);

  it('decodes the compact id from a pasted site episode URL (exact production shape)', () => {
    expect(parseEpisodeIdsFromPaste(siteUrl)).toEqual([siteGuid]);
    expect(sourceEpisodeIdsFromText(siteUrl, targetId)).toEqual({ ids: [siteGuid], error: null });
  });

  it('decodes a bare compact id, and agrees with GuidService round trip', () => {
    expect(parseEpisodeIdsFromPaste(siteCompact)).toEqual([siteGuid]);
    expect(parseEpisodeIdsFromPaste(compactB)).toEqual([sourceB]);
  });

  it('keeps GUIDs working alongside compact ids', () => {
    expect(parseEpisodeIdsFromPaste(`${sourceA}\n${siteCompact}`)).toEqual([sourceA, siteGuid]);
  });

  it('ignores query string, fragment and trailing slash on the site URL', () => {
    expect(parseEpisodeIdsFromPaste(`${siteUrl}?utm=1#top`)).toEqual([siteGuid]);
    expect(parseEpisodeIdsFromPaste(`${siteUrl}/`)).toEqual([siteGuid]);
    expect(parseEpisodeIdsFromPaste(`${siteUrl}#frag`)).toEqual([siteGuid]);
  });

  it('handles URL-encoded and plain podcast segments, and a different podcast', () => {
    expect(parseEpisodeIdsFromPaste(`https://cultpodcasts.com/podcast/Some%20Other%20Show/${compactB}`)).toEqual([sourceB]);
    expect(parseEpisodeIdsFromPaste(`https://cultpodcasts.com/podcast/Show/${compactB}`)).toEqual([sourceB]);
  });

  it('dedupes the same episode given as URL, bare compact id and GUID', () => {
    expect(parseEpisodeIdsFromPaste(`${siteUrl}\n${siteCompact}, ${siteGuid.toUpperCase()}`)).toEqual([siteGuid]);
  });

  it('collapses a pasted site URL into the decoded GUID and appends to the field', () => {
    expect(collapseEpisodeIdsIntoField(sourceA, siteUrl)).toBe(`${sourceA}\n${siteGuid}`);
    expect(collapseEpisodeIdsIntoField('', siteCompact)).toBe(siteGuid);
  });

  it('rejects junk, wrong lengths and invalid characters', () => {
    expect(parseEpisodeIdsFromPaste('hello world')).toEqual([]);
    expect(parseEpisodeIdsFromPaste(siteCompact.slice(1))).toEqual([]); // 21 chars
    expect(parseEpisodeIdsFromPaste(siteCompact + 'A')).toEqual([]); // 23 chars (prefixed kind id)
    expect(parseEpisodeIdsFromPaste('-YQ-qWxbz0_Dxg6QaYZA5!')).toEqual([]); // invalid char
    expect(parseEpisodeIdsFromPaste(`https://cultpodcasts.com/podcast/Show/${siteCompact}x`)).toEqual([]);
    expect(parseEpisodeIdsFromPaste('https://cultpodcasts.com/podcast/Meghan%20Murphy')).toEqual([]);
    expect(sourceEpisodeIdsFromText('not-an-id', targetId).ids).toEqual([]);
  });

  it('rejects a 22-character Spotify episode id that is not a canonical compact id (most are not), and says why', () => {
    const spotifyShaped = '4rOoJ6Egrf8K2IrywzwOMk';
    expect(compactIdToGuid(spotifyShaped)).toBeNull();
    expect(sourceEpisodeIdsFromText(spotifyShaped, targetId).ids).toEqual([]);
    expect(rejectedTokens(spotifyShaped)).toEqual([spotifyShaped]);
  });

  it('refuses the target itself given as a compact id', () => {
    const own = new GuidService().toBase64(targetId);
    expect(sourceEpisodeIdsFromText(own, targetId).error).toContain('not this one');
  });

  it('mixed lists of URL, compact id and GUID separated by comma, space and newline', () => {
    expect(parseEpisodeIdsFromPaste(`${siteUrl}, ${compactB} ${sourceA}\n${siteGuid}`)).toEqual([siteGuid, sourceA, sourceB]);
  });

  it('names rejected tokens', () => {
    expect(rejectedTokens(`${siteCompact} junk, ${sourceA} ${siteCompact.slice(1)}`)).toEqual(['junk', siteCompact.slice(1)]);
    expect(rejectedTokens(siteUrl)).toEqual([]);
  });

  describe('dialog', () => {
    it('explains why Merge is disabled', () => {
      TestBed.configureTestingModule({
        imports: [MergeDuplicateEpisodesDialogComponent],
        providers: [
          provideZonelessChangeDetection(),
          { provide: MatDialogRef, useValue: { close: vi.fn() } },
          { provide: MAT_DIALOG_DATA, useValue: { podcastId, episodeId: targetId } },
          { provide: CurationSubmitService, useValue: { postEpisodeMerge: vi.fn() } }
        ]
      });
      const c = TestBed.createComponent(MergeDuplicateEpisodesDialogComponent).componentInstance;
      expect(c.blockReason()).toBeNull();
      c.sources.setValue(`${siteCompact} junk`);
      expect(c.canSend()).toBe(false);
      expect(c.blockReason()).toContain('"junk"');
      c.sources.setValue(siteCompact.slice(1));
      expect(c.blockReason()).toContain('Not an episode id');
      c.sources.setValue('4rOoJ6Egrf8K2IrywzwOMk');
      expect(c.blockReason()).toContain('Not an episode id');
      c.sources.setValue(targetId);
      expect(c.blockReason()).toContain('not this one');
      c.sources.setValue(siteCompact);
      expect(c.blockReason()).toBeNull();
      expect(c.canSend()).toBe(true);
    });

    it('enables Merge for a pasted site URL and a bare compact id, and sends the GUID', async () => {
      const postEpisodeMerge = vi.fn().mockReturnValue(of({ status: 202, body: null }));
      TestBed.configureTestingModule({
        imports: [MergeDuplicateEpisodesDialogComponent],
        providers: [
          provideZonelessChangeDetection(),
          { provide: MatDialogRef, useValue: { close: vi.fn() } },
          { provide: MAT_DIALOG_DATA, useValue: { podcastId, episodeId: targetId } },
          { provide: CurationSubmitService, useValue: { postEpisodeMerge } }
        ]
      });
      const c = TestBed.createComponent(MergeDuplicateEpisodesDialogComponent).componentInstance;
      expect(c.canSend()).toBe(false);
      const event = { clipboardData: { getData: () => siteUrl }, preventDefault: vi.fn() } as unknown as ClipboardEvent;
      c.onPaste(event);
      expect(c.sources.value).toBe(siteGuid);
      expect(c.canSend()).toBe(true);
      c.sources.setValue(siteCompact);
      expect(c.canSend()).toBe(true);
      await c.merge();
      expect(postEpisodeMerge).toHaveBeenCalledWith(podcastId, targetId, { sourceEpisodeIds: [siteGuid] });
      c.sources.setValue('junk');
      expect(c.canSend()).toBe(false);
    });
  });
});

describe('textFromDataTransfer', () => {
  it('prefers text/uri-list and skips # comment lines', () => {
    const data = {
      getData: (type: string) =>
        type === 'text/uri-list'
          ? `# comment\nhttps://cultpodcasts.com/episodes/${sourceA}\n`
          : ''
    } as DataTransfer;
    expect(textFromDataTransfer(data)).toBe(`https://cultpodcasts.com/episodes/${sourceA}`);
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

  it('on paste of an episode URL collapses the field to the bare id', () => {
    const event = {
      clipboardData: { getData: () => `https://cultpodcasts.com/episodes/${sourceA}` },
      preventDefault: vi.fn()
    } as unknown as ClipboardEvent;

    component.onPaste(event);

    expect(event.preventDefault).toHaveBeenCalled();
    expect(component.sources.value).toBe(sourceA);
  });

  it('on drop of an episode URL collapses into the field', () => {
    const event = {
      dataTransfer: {
        getData: (type: string) =>
          type === 'text/uri-list' ? `https://api.example/episode/${podcastId}/${sourceA}` : ''
      },
      preventDefault: vi.fn()
    } as unknown as DragEvent;

    component.onDrop(event);

    expect(event.preventDefault).toHaveBeenCalled();
    expect(component.sources.value).toBe(sourceA);
    expect(component.dropActive()).toBe(false);
  });

  it('on drop without an episode id shows guidance and leaves the field empty', () => {
    const event = {
      dataTransfer: {
        getData: (type: string) =>
          type === 'text/uri-list' ? 'https://cultpodcasts.com/podcast/SomeShow' : ''
      },
      preventDefault: vi.fn()
    } as unknown as DragEvent;

    component.onDrop(event);

    expect(component.sources.value).toBe('');
    expect(component.error()).toContain('episode URL or GUID');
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
