import type { StagedSubmissionDto } from '@cultpodcasts/contracts';
import { HttpErrorResponse, HttpResponse } from '@angular/common/http';
import { provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { Router } from '@angular/router';
import { BehaviorSubject, of, throwError } from 'rxjs';
import { AuthServiceWrapper } from '../auth-service-wrapper.class';
import { StagedSubmissionService } from '../staged-submission.service';
import { SubmitSeriesResolveService } from '../submit-series-resolve.service';
import { stagedIds, submitUrlIds } from '../submit-url-contract';
import { AddStagedSubmissionDialogComponent } from './add-staged-submission-dialog.component';

function stagedItem(over: Partial<StagedSubmissionDto> = {}): StagedSubmissionDto {
  return {
    id: stagedIds.stagedId,
    state: 'Staged',
    source: 'Website',
    submittedUrl: 'https://www.youtube.com/watch?v=stagedownr01',
    normalisedUrls: ['https://www.youtube.com/watch?v=stagedownr01'],
    etag: '"etag-1"',
    service: 'youtube',
    createdAt: '2026-12-16T10:00:00Z',
    updatedAt: '2026-12-16T10:00:00Z',
    expiresAt: '2026-12-30T10:00:00Z',
    guess: { kind: 'NewsReport', confidence: 'High', reasons: ['Channel is a news desk'] },
    scraped: { title: 'A report', description: 'About it', showName: 'Stage Channel', services: {} },
    owner: { title: 'Stage Channel', youTubeChannelId: 'UCstagechannel0001' },
    returns: [],
    ...over
  };
}

describe('AddStagedSubmissionDialogComponent', () => {
  let fixture: ComponentFixture<AddStagedSubmissionDialogComponent>;
  let component: AddStagedSubmissionDialogComponent;
  let dialogRef: { close: ReturnType<typeof vi.fn> };
  let service: { get: ReturnType<typeof vi.fn>; commit: ReturnType<typeof vi.fn>; discard: ReturnType<typeof vi.fn> };
  let resolve: { probeByName: ReturnType<typeof vi.fn>; probeParentByName: ReturnType<typeof vi.fn> };
  let router: { navigate: ReturnType<typeof vi.fn> };

  async function create(item: StagedSubmissionDto) {
    service.get.mockReturnValue(of(item));
    fixture = TestBed.createComponent(AddStagedSubmissionDialogComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  const text = () => (fixture.nativeElement as HTMLElement).textContent ?? '';
  const query = <T extends Element = HTMLElement>(selector: string) => (fixture.nativeElement as HTMLElement).querySelector<T>(selector);

  let roles: BehaviorSubject<string[]>;

  beforeEach(() => {
    roles = new BehaviorSubject(['Curator']);
    dialogRef = { close: vi.fn() };
    service = { get: vi.fn(), commit: vi.fn(), discard: vi.fn() };
    resolve = { probeByName: vi.fn(), probeParentByName: vi.fn() };
    router = { navigate: vi.fn().mockResolvedValue(true) };
    TestBed.configureTestingModule({
      imports: [AddStagedSubmissionDialogComponent],
      providers: [
        provideZonelessChangeDetection(),
        { provide: MAT_DIALOG_DATA, useValue: { stagedId: stagedIds.stagedId } },
        { provide: MatDialogRef, useValue: dialogRef },
        { provide: StagedSubmissionService, useValue: service },
        { provide: SubmitSeriesResolveService, useValue: resolve },
        { provide: Router, useValue: router },
        { provide: AuthServiceWrapper, useValue: { roles, userSubject: () => 'auth0|viewer' } }
      ]
    });
  });

  const supervisorPick = () => Object.assign(
    stagedItem({ source: 'Discovery', submittedBy: { subject: 'auth0|other', permission: 'curate:supervised' } }),
    { supervisorCreates: true });

  it('a supervisor who curates adds a supervised Discovery pick (supervisorCreates) with an ordinary commit', async () => {
    roles.next(['Curator', 'Supervisor']);
    await create(supervisorPick());
    service.commit.mockReturnValue(of(new HttpResponse({ status: 202, body: { outcome: 'Committed' } })));
    expect(query('#not-permitted')).toBeNull();
    expect(query<HTMLButtonElement>('button.add')?.disabled).toBe(false);
    await component.add();
    expect(service.commit).toHaveBeenCalled();
  });

  it('a curator who is not a supervisor cannot add a supervised Discovery pick, and is told who can', async () => {
    await create(supervisorPick());
    expect(query('#not-permitted')?.textContent).toContain('a supervisor');
    expect(query<HTMLButtonElement>('button.add')?.disabled).toBe(true);
    await component.add();
    expect(service.commit).not.toHaveBeenCalled();
  });

  it('shows the URL, the title and the best-guess chip with its reasons in the header', async () => {
    await create(stagedItem());
    expect(text()).toContain('A report');
    expect(query('.staged-url a')?.getAttribute('href')).toBe('https://www.youtube.com/watch?v=stagedownr01');
    expect(query('#guess-chip')?.textContent).toContain('High confidence');
    expect(query('.reasons')?.textContent).toContain('Channel is a news desk');
    expect(query('#low-chip')).toBeNull();
  });

  it('preselects Podcast episode and shows the Low chip for a Low-confidence guess', async () => {
    await create(stagedItem({ guess: { kind: 'Film', confidence: 'Low' } }));
    expect(component.kind()).toBe('Episode');
    expect(query('#low-chip')).not.toBeNull();
  });

  it('prefills the new parent name from the owner and steers with no index-all control and an auto-indexing note', async () => {
    await create(stagedItem());
    expect(component.kind()).toBe('NewsReport');
    expect(component.parent().mode).toBe('new');
    expect(component.newName.value).toBe('Stage Channel');
    expect(query('#owner-id-line')?.textContent).toContain('YouTube channel UCstagechannel0001');
    expect(query('#claim-note')?.textContent).toMatch(/channel only/i);
    expect(query('#auto-indexing-note')?.textContent).toMatch(/auto-indexing stays off/i);
    expect(text()).not.toMatch(/index all|all episodes/i);
    expect((fixture.nativeElement as HTMLElement).querySelectorAll('mat-checkbox, input[type="checkbox"]').length).toBe(0);
  });

  it('switches to TV episode with a new TV show in the same dialog', async () => {
    await create(stagedItem());
    component.selectKind('TvShowEpisode');
    fixture.detectChanges();
    expect(component.parentKind()).toBe('TvShow');
    expect(component.parent().mode).toBe('new');
    expect(query('#parent-heading')?.textContent).toContain('TV show');
  });

  it('shows a film with no parent and sends no parent', async () => {
    await create(stagedItem({ guess: { kind: 'Film', confidence: 'High' }, owner: null }));
    fixture.detectChanges();
    expect(query('#film-note')).not.toBeNull();
    service.commit.mockReturnValue(of(new HttpResponse({ status: 202, body: { outcome: 'Committed', kind: 'Film', parentCreated: false } })));
    await component.add();
    expect(service.commit).toHaveBeenCalledWith(stagedIds.stagedId, '"etag-1"', { kind: 'Film' });
  });

  it('Add commits the kind and a new parent draft with the item etag as If-Match, then closes committed', async () => {
    await create(stagedItem());
    const outcome = { outcome: 'Committed', kind: 'NewsReport', parentCreated: true };
    service.commit.mockReturnValue(of(new HttpResponse({ status: 202, body: outcome })));
    await component.add();
    expect(service.commit).toHaveBeenCalledWith(
      stagedIds.stagedId,
      '"etag-1"',
      { kind: 'NewsReport', parent: { mode: 'new', draft: { name: 'Stage Channel' } } }
    );
    expect(dialogRef.close).toHaveBeenCalledWith({ result: 'committed', stagedId: stagedIds.stagedId, outcome });
  });

  it('finds an existing parent by name and commits it by id', async () => {
    await create(stagedItem());
    component.selectParentMode('existing');
    component.searchName.setValue('Known Desk');
    resolve.probeParentByName.mockResolvedValue({ kind: 'unique', id: submitUrlIds.pageId, name: 'Known Desk' });
    await component.findParent();
    expect(resolve.probeParentByName).toHaveBeenCalledWith('news', 'Known Desk');
    expect(component.parent()).toMatchObject({ mode: 'existing', existingId: submitUrlIds.pageId });
    service.commit.mockReturnValue(of(new HttpResponse({ status: 202, body: { outcome: 'Committed', kind: 'NewsReport', parentCreated: false } })));
    await component.add();
    expect(service.commit.mock.calls[0][2]).toEqual({ kind: 'NewsReport', parent: { mode: 'existing', id: submitUrlIds.pageId } });
  });

  it('keeps Add disabled until an existing parent is found', async () => {
    await create(stagedItem());
    component.selectParentMode('existing');
    fixture.detectChanges();
    expect(component.blockedReason()).toMatch(/parent/i);
    expect(query<HTMLButtonElement>('button.add')?.disabled).toBe(true);
    await component.add();
    expect(service.commit).not.toHaveBeenCalled();
  });

  it('reports a name that matches no parent', async () => {
    await create(stagedItem());
    component.selectParentMode('existing');
    component.searchName.setValue('Nobody');
    resolve.probeParentByName.mockResolvedValue({ kind: 'missing' });
    await component.findParent();
    expect(component.probeMessage()).toMatch(/no news organisation is named "Nobody"/i);
    expect(component.parent().existingId).toBeNull();
  });

  it('shows the claimed owner with a Move to TV show link on a podcast-held 422, and does not close', async () => {
    await create(stagedItem());
    service.commit.mockReturnValue(throwError(() => new HttpErrorResponse({
      status: 422,
      error: { outcome: 'Rejected', message: 'The new NewsOrganisation could not be created: PodcastOwnsOwner.', parentCreated: false }
    })));
    await component.add();
    fixture.detectChanges();
    expect(dialogRef.close).not.toHaveBeenCalled();
    expect(query('#claimed-owner')?.textContent).toContain('Stage Channel');
    expect(query('#claimed-owner .move-to-tv-show')?.textContent).toContain('Move to TV show');
    await component.moveToTvShow();
    expect(dialogRef.close).toHaveBeenCalledWith({ result: 'closed', stagedId: stagedIds.stagedId });
    expect(router.navigate).toHaveBeenCalledWith(['/search', 'Stage Channel']);
  });

  it('shows a stale-item message on a 412 and keeps the dialog open', async () => {
    await create(stagedItem());
    service.commit.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 412, error: { outcome: 'Conflict', parentCreated: false } })));
    await component.add();
    fixture.detectChanges();
    expect(query('#submit-error')?.textContent).toMatch(/changed/i);
    expect(dialogRef.close).not.toHaveBeenCalled();
    expect(component.isSending()).toBe(false);
  });

  it('does not send a second commit while the first is in flight', async () => {
    await create(stagedItem());
    let release!: (value: unknown) => void;
    service.commit.mockReturnValue(new (await import('rxjs')).Observable(subscriber => {
      release = () => { subscriber.next(new HttpResponse({ status: 202, body: { outcome: 'Committed', parentCreated: false } })); subscriber.complete(); };
    }));
    const first = component.add();
    await component.add();
    expect(service.commit).toHaveBeenCalledTimes(1);
    release(null);
    await first;
  });

  it('Close keeps the item pending: closes with closed and sends nothing', async () => {
    await create(stagedItem());
    component.close();
    expect(dialogRef.close).toHaveBeenCalledWith({ result: 'closed', stagedId: stagedIds.stagedId });
    expect(service.commit).not.toHaveBeenCalled();
    expect(service.discard).not.toHaveBeenCalled();
  });

  it('Discard can be confirmed without a reason', async () => {
    await create(stagedItem());
    service.discard.mockReturnValue(of(new HttpResponse({ status: 202, body: null })));
    component.askDiscard();
    await component.discard();
    expect(service.discard).toHaveBeenCalledWith(stagedIds.stagedId, '');
  });

  it('offers no Discard on a supervised pick to a curator who is not a supervisor', async () => {
    await create(supervisorPick());
    expect(query('button.discard')).toBeNull();
  });

  it('Discard takes an optional reason, then discards and closes discarded', async () => {
    await create(stagedItem());
    component.askDiscard();
    fixture.detectChanges();
    expect(query('#discard-panel')).not.toBeNull();
    component.discardReason.setValue('Not a cult');
    service.discard.mockReturnValue(of(new HttpResponse({ status: 202, body: null })));
    await component.discard();
    expect(service.discard).toHaveBeenCalledWith(stagedIds.stagedId, 'Not a cult');
    expect(dialogRef.close).toHaveBeenCalledWith({ result: 'discarded', stagedId: stagedIds.stagedId });
  });

  it('asks the language question inline and sends the answer with Add', async () => {
    await create(stagedItem({
      scraped: {
        title: 'A report',
        services: {},
        language: { detected: 'zz', hold: { code: 'zz', name: 'Zed', signals: [{ field: 'title', label: 'Title', excerpt: 'zed', reason: 'looks Zed' }] } }
      }
    }));
    expect(query('#language-prompt')?.textContent).toContain('Zed');
    expect(component.blockedReason()).toMatch(/language/i);
    component.languageDecision.set('add');
    service.commit.mockReturnValue(of(new HttpResponse({ status: 202, body: { outcome: 'Committed', parentCreated: true } })));
    await component.add();
    expect(service.commit.mock.calls[0][2]).toMatchObject({ languageDecision: 'add' });
  });

  it('asks the identity question inline', async () => {
    await create(stagedItem({
      scraped: {
        title: 'A report',
        services: {},
        identity: { target: 'Film', query: 'A report', candidates: [{ key: 'tmdb:1', title: 'A Report Film', year: 2001, kind: 'Film', source: 'tmdb' }] }
      }
    }));
    expect(query('#identity-prompt')?.textContent).toContain('A Report Film');
    expect(component.blockedReason()).toMatch(/identity/i);
    component.identityDecision.set('continue');
    expect(component.blockedReason()).toBeNull();
  });

  it('shows an expired item message when the item is gone', async () => {
    service.get.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 404 })));
    fixture = TestBed.createComponent(AddStagedSubmissionDialogComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(query('#load-error')?.textContent).toMatch(/expired|no longer pending/i);
  });

  it('offers only Close for an item that is no longer pending', async () => {
    await create(stagedItem({ state: 'Committed' }));
    expect(query('button.add')).toBeNull();
    expect(query('button.close')).not.toBeNull();
    expect(text()).toContain('Committed');
  });

  describe('finding the parent by the show name (#959)', () => {
    const showOnly = () => stagedItem({
      guess: { kind: 'Episode', confidence: 'High' }, owner: null,
      scraped: { title: 'A report', showName: 'Only Show', services: {} }
    });

    it('fills the Find existing box with the same name as Create new', async () => {
      await create(showOnly());
      expect(component.searchName.value).toBe('Only Show');
      expect(component.newName.value).toBe('Only Show');
    });

    it('looks the name up when the kind changes, and preselects a unique match', async () => {
      await create(showOnly());
      resolve.probeParentByName.mockResolvedValue({ kind: 'unique', id: submitUrlIds.pageId, name: 'Only Show' });
      component.selectKind('TvShowEpisode');
      await fixture.whenStable();
      expect(resolve.probeParentByName).toHaveBeenCalledWith('tv', 'Only Show');
      expect(component.parent()).toMatchObject({ mode: 'existing', existingId: submitUrlIds.pageId });
    });

    it('does not look anything up for the kind it opens on, or for a film', async () => {
      await create(showOnly());
      component.selectKind('Film');
      expect(resolve.probeByName).not.toHaveBeenCalled();
      expect(resolve.probeParentByName).not.toHaveBeenCalled();
    });

    it('ignores a reply that arrives after another kind change', async () => {
      await create(showOnly());
      let reply!: (probe: unknown) => void;
      resolve.probeParentByName.mockReturnValueOnce(new Promise(done => reply = done));
      resolve.probeByName.mockResolvedValue({ kind: 'missing' });
      component.selectKind('TvShowEpisode');
      component.selectKind('Episode');
      reply({ kind: 'unique', id: submitUrlIds.pageId, name: 'Only Show' });
      await fixture.whenStable();
      expect(component.parent()).toMatchObject({ mode: 'new', existingId: null });
    });

    it('does not overwrite what the curator typed while it was looking', async () => {
      await create(showOnly());
      let reply!: (probe: unknown) => void;
      resolve.probeParentByName.mockReturnValueOnce(new Promise(done => reply = done));
      component.selectKind('TvShowEpisode');
      component.newName.setValue('My own name');
      reply({ kind: 'unique', id: submitUrlIds.pageId, name: 'Only Show' });
      await fixture.whenStable();
      expect(component.parent()).toMatchObject({ mode: 'new', existingId: null });
      expect(component.newName.value).toBe('My own name');
    });
  });
});
