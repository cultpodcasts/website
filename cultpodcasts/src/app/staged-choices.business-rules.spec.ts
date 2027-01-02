import { HttpErrorResponse, HttpResponse, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { Router } from '@angular/router';
import { of, throwError } from 'rxjs';
import { AuthServiceWrapper } from './auth-service-wrapper.class';
import { AddStagedSubmissionDialogComponent } from './add-staged-submission-dialog/add-staged-submission-dialog.component';
import { offeredLanguage, suggestedTerms, toggleChoice } from './staged-choices.util';
import { stagedCommitRefusalMessage } from './staged-submission.util';
import type { StagedItemWithChoices } from './staged-submission.interface';
import { StagedSubmissionService } from './staged-submission.service';
import { SubmitSeriesResolveService } from './submit-series-resolve.service';

function item(over: Partial<StagedItemWithChoices> = {}): StagedItemWithChoices {
  return {
    id: 'staged-1',
    state: 'Staged',
    source: 'Discovery',
    submittedUrl: 'https://example.test/episode',
    normalisedUrls: ['https://example.test/episode'],
    etag: '"etag-1"',
    createdAt: '2026-12-16T10:00:00Z',
    updatedAt: '2026-12-16T10:00:00Z',
    expiresAt: '2026-12-30T10:00:00Z',
    guess: { kind: 'Episode', confidence: 'High', reasons: [] },
    scraped: { title: 'An episode', services: {} },
    returns: [],
    submitterNotes: {
      note: 'Worth keeping',
      languageCode: 'fr-FR',
      nonCanonicalSubjects: ['Brand New Group'],
      suggestedSearchTerms: ['compound, leader', 'Compound'],
      flaggedWrongSubjects: [{ subject: 'Scientology', reason: 'Not mentioned' }],
      subjectSuggestions: [{ subject: 'Flat Earth', reason: 'The show is about it.' }]
    },
    ...over
  };
}

describe('Staged item: the submitter\'s notes are applied one at a time (website#915)', () => {
  let fixture: ComponentFixture<AddStagedSubmissionDialogComponent>;
  let service: { get: ReturnType<typeof vi.fn>; setChoices: ReturnType<typeof vi.fn>; commit: ReturnType<typeof vi.fn> };

  const host = () => fixture.nativeElement as HTMLElement;
  const button = (label: string) => host().querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;
  const add = () => host().querySelector<HTMLButtonElement>('button.add')!;

  async function settle(): Promise<void> {
    await fixture.whenStable();
    fixture.detectChanges();
  }

  async function open(staged: StagedItemWithChoices): Promise<void> {
    service.get.mockReturnValue(of(staged));
    fixture = TestBed.createComponent(AddStagedSubmissionDialogComponent);
    fixture.detectChanges();
    await settle();
  }

  beforeEach(() => {
    service = { get: vi.fn(), setChoices: vi.fn(() => of(new HttpResponse({ status: 202 }))), commit: vi.fn() };
    TestBed.configureTestingModule({
      imports: [AddStagedSubmissionDialogComponent],
      providers: [
        provideZonelessChangeDetection(),
        { provide: MAT_DIALOG_DATA, useValue: { stagedId: 'staged-1' } },
        { provide: MatDialogRef, useValue: { close: vi.fn() } },
        { provide: StagedSubmissionService, useValue: service },
        { provide: SubmitSeriesResolveService, useValue: {} },
        { provide: Router, useValue: {} },
        { provide: AuthServiceWrapper, useValue: { roles: of(['Curator']), userSubject: () => 'auth0|viewer' } }
      ]
    });
  });

  it('saves one choice with the item\'s ETag, then shows what the next read says is saved', async () => {
    await open(item());
    service.get.mockReturnValue(of(item({ etag: '"etag-2"', choices: { removeSubjects: ['Scientology'] } })));

    button('Remove subject Scientology').click();
    await settle();

    expect(service.setChoices).toHaveBeenCalledWith('staged-1', '"etag-1"', { removeSubjects: ['Scientology'] });
    expect(host().querySelector('#choices-outcome')?.textContent).toContain('lose the subjects Scientology');
    expect(button('Keep subject Scientology').getAttribute('aria-pressed')).toBe('true');
  });

  it('sends the whole set each time, with the new ETag', async () => {
    await open(item({ etag: '"etag-2"', choices: { keepAsPodcast: true, removeSubjects: ['Scientology'] } }));

    button('Add search term leader').click();
    await settle();

    expect(service.setChoices).toHaveBeenCalledWith('staged-1', '"etag-2"',
      { keepAsPodcast: true, removeSubjects: ['Scientology'], searchTerms: ['leader'] });
  });

  it('offers each subject, search term and language on its own, and no button for a subject not in the list', async () => {
    await open(item());

    for (const label of ['Add subject Flat Earth', 'Add search term compound', 'Add search term leader', 'Set language French (Français)']) {
      expect(button(label), label).toBeTruthy();
    }
    expect(host().querySelectorAll('[data-choice="search-term"]').length).toBe(2);
    expect(host().querySelector('#submitter-choices')?.textContent).toContain('Subjects not in our list: Brand New Group');
  });

  it('clears the set with an empty body', async () => {
    await open(item({ choices: { addSubjects: ['Flat Earth'] } }));

    host().querySelector<HTMLButtonElement>('.clear-choices')!.click();
    await settle();

    expect(service.setChoices).toHaveBeenCalledWith('staged-1', '"etag-1"', {});
  });

  it('reads the item again after a refusal and says why', async () => {
    await open(item());
    service.setChoices.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 412 })));
    service.get.mockClear();

    button('Add subject Flat Earth').click();
    await settle();

    expect(service.get).toHaveBeenCalledTimes(1);
    expect(host().querySelector('#choices-error')?.textContent).toContain('The item had changed');
  });

  it('shows the reason the server gives for refusing a choice', async () => {
    await open(item());
    service.setChoices.mockReturnValue(throwError(() =>
      new HttpErrorResponse({ status: 400, error: { Message: 'The language is not supported.' } })));

    button('Add subject Flat Earth').click();
    await settle();

    expect(host().querySelector('#choices-error')?.textContent).toContain('The language is not supported.');
  });

  it.each(['Message', 'message'])('shows the reason an Add or Discard refusal gives as %s', key => {
    expect(stagedCommitRefusalMessage(400, { [key]: 'A return needs a non-blank reason.' }))
      .toBe('A return needs a non-blank reason.');
  });

  it('will not add saved choices to anything but a podcast episode', async () => {
    await open(item({ choices: { addSubjects: ['Flat Earth'] } }));

    fixture.componentInstance.selectKind('Film');
    await settle();

    expect(add().disabled).toBe(true);
    expect(host().querySelector('#choices-other-kind')).toBeTruthy();
    // The notes stay readable (#956), with nothing to apply.
    expect(host().querySelectorAll('#submitter-choices button')).toHaveLength(0);
  });

  it('never offers English, which an episode with no language already is', () => {
    expect([offeredLanguage('en'), offeredLanguage('en-GB'), offeredLanguage(null), offeredLanguage('PT-br')])
      .toEqual([null, null, null, 'pt']);
  });

  it('never both adds and removes a subject, and splits suggested terms on commas', () => {
    expect(toggleChoice({ removeSubjects: ['Cults'] }, 'addSubjects', 'cults')).toEqual({ addSubjects: ['cults'] });
    expect(suggestedTerms(['a, b', 'A', ' '])).toEqual(['a', 'b']);
  });

  it('puts the choices to the item\'s choices route with If-Match', () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), provideHttpClient(), provideHttpClientTesting()]
    });

    TestBed.inject(StagedSubmissionService).setChoices('a b', '"e"', { language: 'fr' }).subscribe();

    const request = TestBed.inject(HttpTestingController).expectOne(r => r.url.endsWith('/staged-submissions/a%20b/choices'));
    expect(request.request.method).toBe('PUT');
    expect(request.request.headers.get('If-Match')).toBe('"e"');
    expect(request.request.body).toEqual({ language: 'fr' });
  });
});
