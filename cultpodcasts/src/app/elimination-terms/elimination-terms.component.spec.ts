import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { of } from 'rxjs';
import { environment } from '../../environments/environment';
import { EliminationTermsComponent } from './elimination-terms.component';

describe('EliminationTermsComponent', () => {
  let fixture: ComponentFixture<EliminationTermsComponent>;
  let http: HttpTestingController;
  let snackBar: { open: ReturnType<typeof vi.fn> };
  let confirmed: boolean;
  let dialogOpen: ReturnType<typeof vi.fn>;
  const listUrl = new URL('/elimination-terms', environment.api).toString();

  const el = () => fixture.nativeElement as HTMLElement;
  const q = <T extends Element>(sel: string) => el().querySelector<T>(sel);
  const texts = () => Array.from(el().querySelectorAll('.term-text')).map(e => e.textContent?.trim());

  async function settle() {
    for (let i = 0; i < 20; i++) {
      await Promise.resolve();
    }
    await fixture.whenStable();
    fixture.detectChanges();
  }

  async function flushList(terms: string[]) {
    await settle();
    const req = http.expectOne(listUrl);
    expect(req.request.method).toBe('GET');
    req.flush({ terms });
    await settle();
  }

  function type(value: string) {
    const input = q<HTMLInputElement>('#term-input')!;
    input.value = value;
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  }

  beforeEach(async () => {
    snackBar = { open: vi.fn() };
    confirmed = true;
    dialogOpen = vi.fn().mockImplementation(() => ({ afterClosed: () => of({ result: confirmed }) }));
    await TestBed.configureTestingModule({
      imports: [EliminationTermsComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: MatSnackBar, useValue: snackBar },
        { provide: MatDialog, useValue: { open: dialogOpen } }
      ]
    }).compileComponents();
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(EliminationTermsComponent);
    fixture.detectChanges();
  });

  afterEach(() => http.verify());

  it('lists the terms from the GET and states what a term does', async () => {
    await flushList(['alpha', 'beta']);
    expect(texts()).toEqual(['alpha', 'beta']);
    const note = q('#elimination-note')!.textContent!;
    expect(note).toContain('title or description contains the term');
    expect(note).toContain('case-insensitive');
    expect(note).toContain('marks recent stored episodes that match a term as removed');
    expect(note).toContain('deleting the term does not restore them');
  });

  it('says so when there are no terms', async () => {
    await flushList([]);
    expect(q('#empty')!.textContent).toContain('No elimination terms');
  });

  it('shows a load error with a retry that GETs again', async () => {
    await settle();
    http.expectOne(listUrl).flush({}, { status: 500, statusText: 'Server Error' });
    await settle();
    expect(q('#load-error')!.textContent).toContain('could not be loaded');
    q<HTMLButtonElement>('#retry')!.click();
    await settle();
    http.expectOne(listUrl).flush({ terms: ['alpha'] });
    await settle();
    expect(texts()).toEqual(['alpha']);
  });

  it('blocks Add with a visible reason, not a silent disabled button', async () => {
    await flushList(['alpha']);
    const add = q<HTMLButtonElement>('#add-term')!;
    expect(add.disabled).toBe(false);
    expect(add.getAttribute('aria-disabled')).toBe('true');
    expect(q('#add-reason')!.textContent).toContain('Enter a term');

    type('ab');
    expect(q('#add-reason')!.textContent).toContain('at least 3');
    type('  ALPHA ');
    expect(q('#add-reason')!.textContent).toContain('already in the list');
    add.click();
    await settle();
    http.expectNone(listUrl);
    expect(q('#add-term')!.getAttribute('aria-disabled')).toBe('true');

    type('Gamma Ray');
    expect(q('#add-reason')).toBeNull();
    expect(q('#add-term')!.getAttribute('aria-disabled')).not.toBe('true');
    expect(q('#add-preview')!.textContent).toContain('gamma ray');
  });

  it('adds: POSTs the trimmed term, then GETs the list and binds that body, not the command response', async () => {
    await flushList(['alpha']);
    type('  Gamma Ray ');
    q<HTMLButtonElement>('#add-term')!.click();
    await settle();
    const post = http.expectOne(listUrl);
    expect(post.request.method).toBe('POST');
    expect(post.request.body).toEqual({ term: 'Gamma Ray' });
    post.flush(null, { status: 202, statusText: 'Accepted' });
    await settle();
    const get = http.expectOne(listUrl);
    expect(get.request.method).toBe('GET');
    get.flush({ terms: ['alpha', 'gamma ray'] });
    await settle();
    expect(texts()).toEqual(['alpha', 'gamma ray']);
    expect(q<HTMLInputElement>('#term-input')!.value).toBe('');
    expect(snackBar.open).toHaveBeenCalledWith(expect.stringContaining('gamma ray'), 'Ok', expect.anything());
  });

  it('disables Add and Remove while a command is in flight and says why', async () => {
    await flushList(['alpha']);
    type('gamma');
    q<HTMLButtonElement>('#add-term')!.click();
    await settle();
    expect(q('#add-reason')!.textContent).toContain('Saving');
    expect(q<HTMLButtonElement>('#add-term')!.getAttribute('aria-disabled')).toBe('true');
    expect(q<HTMLButtonElement>('.remove-term')!.getAttribute('aria-disabled')).toBe('true');
    expect(q('.remove-reason')!.textContent).toContain('Saving');
    http.expectOne(r => r.method === 'POST').flush(null, { status: 202, statusText: 'Accepted' });
    await settle();
    http.expectOne(r => r.method === 'GET').flush({ terms: ['alpha', 'gamma'] });
    await settle();
  });

  it('removes after confirmation: URL-encodes the term, then GETs the list', async () => {
    await flushList(['alpha', 'bible study']);
    const buttons = el().querySelectorAll<HTMLButtonElement>('.remove-term');
    buttons[1].click();
    await settle();
    expect(dialogOpen).toHaveBeenCalledTimes(1);
    expect(dialogOpen.mock.calls[0][1].data.question).toContain('bible study');
    const del = http.expectOne(new URL('/elimination-terms/bible%20study', environment.api).toString());
    expect(del.request.method).toBe('DELETE');
    del.flush(null, { status: 202, statusText: 'Accepted' });
    await settle();
    http.expectOne(listUrl).flush({ terms: ['alpha'] });
    await settle();
    expect(texts()).toEqual(['alpha']);
  });

  it('does not call the API when the removal is not confirmed', async () => {
    confirmed = false;
    await flushList(['alpha']);
    q<HTMLButtonElement>('.remove-term')!.click();
    await settle();
    http.expectNone(() => true);
    expect(texts()).toEqual(['alpha']);
  });

  it('on a 409 shows an error snackbar and re-GETs the list', async () => {
    await flushList(['alpha']);
    type('gamma');
    q<HTMLButtonElement>('#add-term')!.click();
    await settle();
    http.expectOne(r => r.method === 'POST').flush({}, { status: 409, statusText: 'Conflict' });
    await settle();
    expect(snackBar.open).toHaveBeenCalledWith(expect.stringContaining('changed by someone else'), 'Ok', expect.anything());
    http.expectOne(r => r.method === 'GET').flush({ terms: ['alpha', 'delta'] });
    await settle();
    expect(texts()).toEqual(['alpha', 'delta']);
    expect(q<HTMLInputElement>('#term-input')!.value).toBe('gamma');
  });

  it('on a 500 shows an error snackbar and re-GETs the list on removal too', async () => {
    await flushList(['alpha']);
    q<HTMLButtonElement>('.remove-term')!.click();
    await settle();
    http.expectOne(r => r.method === 'DELETE').flush({}, { status: 500, statusText: 'Server Error' });
    await settle();
    expect(snackBar.open).toHaveBeenCalledWith(expect.stringContaining('could not be removed'), 'Ok', expect.anything());
    http.expectOne(r => r.method === 'GET').flush({ terms: ['alpha'] });
    await settle();
  });

  it('asks before adding, naming the stored term and longer words, and does nothing when declined', async () => {
    await flushList(['alpha']);
    confirmed = false;
    type('  Gamma ');
    q<HTMLButtonElement>('#add-term')!.click();
    await settle();

    const question = dialogOpen.mock.calls[0][1].data.question;
    expect(question).toContain('“gamma”');
    expect(question).toContain('title or description contains it, including inside longer words');
    http.expectNone(() => true);
    expect(q<HTMLInputElement>('#term-input')!.value).toBe('  Gamma ');
  });

  it.each(['add', 'remove'])('a %s that was accepted is not reported as failed when the re-GET fails', async action => {
    await flushList(['alpha']);
    if (action === 'add') {
      type('gamma');
      q<HTMLButtonElement>('#add-term')!.click();
    } else {
      q<HTMLButtonElement>('.remove-term')!.click();
    }
    await settle();
    http.expectOne(r => r.method !== 'GET').flush(null, { status: 202, statusText: 'Accepted' });
    await settle();
    http.expectOne(r => r.method === 'GET').flush({}, { status: 500, statusText: 'Server Error' });
    await settle();

    expect(snackBar.open).toHaveBeenCalledTimes(1);
    expect(snackBar.open.mock.calls[0][0]).toContain(action === 'add' ? 'Added' : 'Removed');
    expect(q('#load-error')!.textContent).toContain('could not be loaded');
    expect(q<HTMLInputElement>('#term-input')!.value).toBe('');
  });
});

describe('business rule: a term is applied retroactively only after its match count is confirmed (#845)', () => {
  let fixture: ComponentFixture<EliminationTermsComponent>;
  let http: HttpTestingController;
  let snackBar: { open: ReturnType<typeof vi.fn> };
  let confirmed: boolean;
  let dialogOpen: ReturnType<typeof vi.fn>;
  const listUrl = new URL('/elimination-terms', environment.api).toString();
  const matchesUrl = new URL('/elimination-terms/Gamma%20Ray/matches', environment.api).toString();
  const q = <T extends Element>(sel: string) => (fixture.nativeElement as HTMLElement).querySelector<T>(sel);
  const accepted = { status: 202, statusText: 'Accepted' };

  async function settle() {
    for (let i = 0; i < 20; i++) {
      await Promise.resolve();
    }
    await fixture.whenStable();
    fixture.detectChanges();
  }

  const box = () => q<HTMLInputElement>('#apply-retroactively input')!;

  async function addTicked() {
    const input = q<HTMLInputElement>('#term-input')!;
    input.value = 'Gamma Ray';
    input.dispatchEvent(new Event('input'));
    box().click();
    await settle();
    q<HTMLButtonElement>('#add-term')!.click();
    await settle();
  }

  async function flushCount(body = { term: 'gamma ray', episodes: 3, tvShowEpisodes: 1, newsReports: 0 }) {
    const get = http.expectOne(matchesUrl);
    expect(get.request.method).toBe('GET');
    get.flush(body);
    await settle();
  }

  beforeEach(async () => {
    snackBar = { open: vi.fn() };
    confirmed = true;
    dialogOpen = vi.fn().mockImplementation(() => ({ afterClosed: () => of({ result: confirmed }) }));
    await TestBed.configureTestingModule({
      imports: [EliminationTermsComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: MatSnackBar, useValue: snackBar },
        { provide: MatDialog, useValue: { open: dialogOpen } }
      ]
    }).compileComponents();
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(EliminationTermsComponent);
    fixture.detectChanges();
    await settle();
    http.expectOne(listUrl).flush({ terms: ['alpha'] });
    await settle();
  });

  afterEach(() => http.verify());

  it('has an unticked box by default', () => {
    expect(box().checked).toBe(false);
  });

  it('counts first, shows the counts in the confirm, then POSTs the flag and unticks', async () => {
    await addTicked();
    expect(q('#add-reason')!.textContent).toContain('Counting');
    expect(dialogOpen).not.toHaveBeenCalled();
    await flushCount();
    const question = dialogOpen.mock.calls[0][1].data.question;
    expect(question).toContain('3 podcast episodes, 1 TV episode and 0 news reports');
    const post = http.expectOne(r => r.method === 'POST');
    expect(post.request.body).toEqual({ term: 'Gamma Ray', applyRetroactively: true });
    post.flush(null, accepted);
    await settle();
    http.expectOne(listUrl).flush({ terms: ['alpha', 'gamma ray'] });
    await settle();
    expect(box().checked).toBe(false);
    expect(snackBar.open).toHaveBeenCalledWith(expect.stringContaining('in the background'), 'Ok', expect.anything());
  });

  it('saves nothing when the count fails', async () => {
    await addTicked();
    http.expectOne(matchesUrl).flush({}, { status: 500, statusText: 'Server Error' });
    await settle();
    expect(dialogOpen).not.toHaveBeenCalled();
    http.expectNone(r => r.method === 'POST');
    expect(snackBar.open).toHaveBeenCalledWith(expect.stringContaining('nothing was saved'), 'Ok', expect.anything());
    expect(box().checked).toBe(true);
    expect(q<HTMLInputElement>('#term-input')!.value).toBe('Gamma Ray');
  });

  it('saves nothing when the confirm is declined', async () => {
    confirmed = false;
    await addTicked();
    await flushCount();
    http.expectNone(r => r.method === 'POST');
  });

  it('offers a retry when the term was saved but the removal did not start (503)', async () => {
    await addTicked();
    await flushCount();
    http.expectOne(r => r.method === 'POST').flush({}, { status: 503, statusText: 'Unavailable' });
    await settle();
    http.expectOne(listUrl).flush({ terms: ['alpha', 'gamma ray'] });
    await settle();
    expect(q('.retry-sweep-reason')!.textContent).toContain('gamma ray');
    q<HTMLButtonElement>('.retry-sweep')!.click();
    await settle();
    const post = http.expectOne(r => r.method === 'POST');
    expect(post.request.body).toEqual({ term: 'Gamma Ray', applyRetroactively: true });
    post.flush(null, accepted);
    await settle();
    http.expectOne(listUrl).flush({ terms: ['alpha', 'gamma ray'] });
    await settle();
    expect(q('.retry-sweep')).toBeNull();
  });

  async function add(term: string, status: number) {
    const input = q<HTMLInputElement>('#term-input')!;
    input.value = term;
    input.dispatchEvent(new Event('input'));
    await settle();
    q<HTMLButtonElement>('#add-term')!.click();
    await settle();
    if (box().checked) {
      http.expectOne(r => r.url.endsWith('/matches')).flush({ term, episodes: 0, tvShowEpisodes: 0, newsReports: 0 });
      await settle();
    }
    http.expectOne(r => r.method === 'POST').flush(status === 202 ? null : {}, { status, statusText: 'x' });
    await settle();
    http.expectOne(listUrl).flush({ terms: ['alpha'] });
    await settle();
  }

  const offered = () => Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('.retry-sweep-reason'))
    .map(e => e.textContent ?? '');

  it('adding another term keeps the retry for the one that did not start', async () => {
    box().click();
    await add('gamma', 503);
    await add('delta', 202);
    expect(offered()).toHaveLength(1);
    expect(offered()[0]).toContain('gamma');
  });

  it('keeps a retry for each term that did not start, and a retry clears only its own', async () => {
    box().click();
    await add('gamma', 503);
    box().click();
    await add('delta', 503);
    expect(offered()).toHaveLength(2);

    (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('.retry-sweep')!.click();
    await settle();
    const post = http.expectOne(r => r.method === 'POST');
    expect(post.request.body).toEqual({ term: 'gamma', applyRetroactively: true });
    post.flush(null, accepted);
    await settle();
    http.expectOne(listUrl).flush({ terms: ['alpha'] });
    await settle();
    expect(offered()).toHaveLength(1);
    expect(offered()[0]).toContain('delta');
  });
});
