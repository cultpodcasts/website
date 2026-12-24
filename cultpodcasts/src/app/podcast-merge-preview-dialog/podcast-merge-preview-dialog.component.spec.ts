import { HttpErrorResponse } from '@angular/common/http';
import { provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialog } from '@angular/material/dialog';
import { of, Subject, throwError } from 'rxjs';
import { CurationSubmitService } from '../curation-submit.service';
import { SearchSuggestionsService } from '../search-suggestions.service';
import { PodcastMergePreviewDialogComponent } from './podcast-merge-preview-dialog.component';
import { PodcastMergePreview, PodcastMergePreviewService } from './podcast-merge-preview.service';

/** Website #829 (RPP #1921): the read-only podcast merge preview. */
describe('PodcastMergePreviewDialogComponent', () => {
  const KEEP = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const OTHER = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  let fixture: ComponentFixture<PodcastMergePreviewDialogComponent>;
  let getPodcast: ReturnType<typeof vi.fn>;
  let get: ReturnType<typeof vi.fn>;
  let open: ReturnType<typeof vi.fn>;

  const preview: PodcastMergePreview = {
    targetPodcastId: KEEP, targetPodcastName: 'Synthetic Show', sourcePodcastId: OTHER,
    sourcePodcastName: 'Synthetic Show: Again',
    episodes: [
      { episodeId: '1', title: 'Moves', release: '2026-12-01T10:00:00Z', action: 'Move', hasPostState: true },
      { episodeId: '2', title: 'Clashes', release: '2026-12-02T10:00:00Z', action: 'Conflict', reason: 'DifferentSpotifyId', targetTitle: 'Kept one', hasPostState: false }
    ],
    differences: [{ field: 'language', source: 'fr', target: null }]
  };

  const root = () => fixture.nativeElement as HTMLElement;
  const q = (selector: string) => root().querySelector<HTMLElement>(selector);

  async function settle() {
    for (let i = 0; i < 30; i++) {
      await Promise.resolve();
    }
    await fixture.whenStable();
    fixture.detectChanges();
  }

  async function ask(source: string) {
    const input = q('input') as HTMLInputElement;
    input.value = source;
    input.dispatchEvent(new Event('input'));
    await settle();
    (q('button.load') as HTMLButtonElement).click();
    await settle();
  }

  beforeEach(async () => {
    getPodcast = vi.fn((identifier: string) =>
      of({ id: identifier === 'Synthetic Show' || identifier === KEEP ? KEEP : OTHER, name: identifier }));
    get = vi.fn().mockReturnValue(of(preview));
    open = vi.fn();
    await TestBed.configureTestingModule({
      imports: [PodcastMergePreviewDialogComponent],
      providers: [
        provideZonelessChangeDetection(),
        { provide: MAT_DIALOG_DATA, useValue: { podcastName: 'Synthetic Show' } },
        { provide: CurationSubmitService, useValue: { getPodcast } },
        { provide: PodcastMergePreviewService, useValue: { get } },
        { provide: SearchSuggestionsService, useValue: { preload: vi.fn(), suggest: vi.fn().mockResolvedValue([]) } }
      ]
    }).compileComponents();
    TestBed.overrideProvider(MatDialog, { useValue: { open } });
    fixture = TestBed.createComponent(PodcastMergePreviewDialogComponent);
    fixture.detectChanges();
  });

  it('keeps the page podcast, merges in the typed one and shows each episode, conflicts first', async () => {
    await ask('Synthetic Show: Again');

    expect(get).toHaveBeenCalledWith(KEEP, OTHER);
    const groups = Array.from(root().querySelectorAll('.group')).map(g => g.getAttribute('data-action'));
    expect(groups).toEqual(['Conflict', 'Move']);
    expect(q('.group')!.textContent).toContain('different Spotify ids');
    expect(q('.group')!.textContent).toContain('Kept one');
    expect(q('.summary')!.textContent).toContain('With post state: 1');
    expect(q('.differences tbody')!.textContent).toContain('language');
    expect(q('.differences tbody')!.textContent).toContain('fr');
  });

  it('offers no way to merge', async () => {
    await ask('Synthetic Show: Again');

    const labels = Array.from(root().querySelectorAll('button')).map(b => b.textContent!.trim());
    expect(labels).toEqual(['Preview', 'Close']);
  });

  it('refuses the same podcast without asking the server', async () => {
    await ask(KEEP);

    expect(q('[role="alert"]')!.textContent).toContain('same podcast');
    expect(get).not.toHaveBeenCalled();
  });

  it('opens the same-name picker for a shared name and uses the picked row', async () => {
    getPodcast.mockImplementation((identifier: string) => identifier === 'Synthetic Show'
      ? throwError(() => new HttpErrorResponse({ status: 409, error: [KEEP, OTHER] }))
      : of({ id: identifier, name: 'Synthetic Show' }));
    open.mockReturnValueOnce({ afterClosed: () => of({ id: KEEP }) })
      .mockReturnValueOnce({ afterClosed: () => of({ id: OTHER }) });

    await ask('Synthetic Show');

    expect(open.mock.calls.map(c => c[1].data.title)).toEqual(['Choose the podcast to keep', 'Choose the podcast to merge in']);
    expect(get).toHaveBeenCalledWith(KEEP, OTHER);
  });

  it('shows the server message of a refused preview', async () => {
    get.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 400, error: { error: 'A removed podcast cannot be merged' } })));

    await ask(OTHER);

    expect(q('[role="alert"]')!.textContent).toContain('A removed podcast cannot be merged');
    expect(q('.summary')).toBeNull();
  });

  it('says when the other podcast is not found', async () => {
    getPodcast.mockImplementation((identifier: string) => identifier === 'Nope'
      ? throwError(() => new HttpErrorResponse({ status: 404 }))
      : of({ id: KEEP, name: identifier }));

    await ask('Nope');

    expect(q('[role="alert"]')!.textContent).toContain('No podcast found');
  });

  it.each([
    [403, 'Forbidden', 'needs the admin permission'],
    [500, 'Error', 'The preview could not be loaded.']
  ])('a %i shows the fixed message, not the server word', async (status, word, message) => {
    get.mockReturnValue(throwError(() => new HttpErrorResponse({ status, error: { error: word } })));

    await ask(OTHER);

    expect(q('[role="alert"]')!.textContent).toContain(message);
    expect(q('[role="alert"]')!.textContent).not.toContain(word);
  });

  async function type(value: string) {
    const input = q('input') as HTMLInputElement;
    input.value = value;
    input.dispatchEvent(new Event('input'));
    await settle();
  }

  it('drops a preview that arrives after the curator types again, and allows a new one', async () => {
    const pending = new Subject<PodcastMergePreview>();
    get.mockReturnValue(pending);
    await ask(OTHER);

    await type('Synthetic');
    expect((q('button.load') as HTMLButtonElement).disabled).toBe(false);
    pending.next(preview);
    pending.complete();
    await settle();

    expect(q('.summary')).toBeNull();
    expect(q('[role="alert"]')).toBeNull();
  });

  it.each(['types again', 'closes the dialog'])('opens no same-name picker when the curator %s during the lookup', async action => {
    const lookup = new Subject<never>();
    getPodcast.mockImplementation((identifier: string) =>
      identifier === 'Synthetic Show' ? lookup : of({ id: identifier, name: 'Synthetic Show' }));
    await ask(OTHER);

    if (action === 'types again') {
      await type('Synthetic');
    } else {
      fixture.destroy();
    }
    lookup.error(new HttpErrorResponse({ status: 409, error: [KEEP, OTHER] }));
    for (let i = 0; i < 30; i++) {
      await Promise.resolve();
    }

    expect(open).not.toHaveBeenCalled();
    expect(get).not.toHaveBeenCalled();
  });
});
