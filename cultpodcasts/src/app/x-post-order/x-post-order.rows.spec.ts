import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { provideRouter } from '@angular/router';
import type { XPostQueueItemDto } from '@cultpodcasts/contracts';
import { environment } from '../../environments/environment';
import { HeroCurationService } from '../hero-curation.service';
import { XPostOrderComponent } from './x-post-order.component';

const A = '3f2504e0-4f89-41d3-9a0c-0305e82c3301';
const B = '3f2504e0-4f89-41d3-9a0c-0305e82c3302';
const C = '3f2504e0-4f89-41d3-9a0c-0305e82c3303';
const H = '3f2504e0-4f89-41d3-9a0c-0305e82c3304';

const item = (id: string, over: Partial<XPostQueueItemDto> = {}): XPostQueueItemDto => ({
  id, kind: 'Episode', title: `Title ${id.slice(-1)}`, parentName: 'Synthetic show', release: new Date().toISOString(),
  reason: 'Release', fitsTodaysBudget: true, ...over
});

const hit = (id: string, over: Record<string, unknown> = {}) => ({
  id, seriesName: 'Synthetic show', title: `Title ${id.slice(-1)}`, description: `About ${id.slice(-1)}`,
  duration: '00:42:00', subjects: ['Synthetic subject'], image: 'https://images.example/a.jpg',
  youtubeId: 'abcdefghijk', ...over
});

describe('XPostOrderComponent rows (RPP #2201)', () => {
  let fixture: ComponentFixture<XPostOrderComponent>;
  let http: HttpTestingController;
  let hero: { appendEpisodes: ReturnType<typeof vi.fn>; removeEpisodes: ReturnType<typeof vi.fn> };
  const orderUrl = new URL('/x-post-order', environment.api).toString();
  const queueUrl = new URL('/x-post-queue', environment.api).toString();
  const searchUrl = new URL('/search', environment.api).toString();

  const el = () => fixture.nativeElement as HTMLElement;
  const ids = () => Array.from(el().querySelectorAll('.order-row')).map(e => e.getAttribute('data-id'));
  const row = (id: string) => el().querySelector<HTMLElement>(`.order-row[data-id="${id}"]`)!;
  const press = async (id: string, sel: string) => {
    row(id).querySelector<HTMLButtonElement>(sel)!.click();
    await settle();
  };

  async function settle() {
    for (let i = 0; i < 30; i++) {
      await Promise.resolve();
    }
    await fixture.whenStable();
    fixture.detectChanges();
  }

  async function flushReads(queue: XPostQueueItemDto[], saved: string[] = []) {
    await settle();
    http.expectOne(queueUrl).flush({ items: queue });
    http.expectOne(orderUrl).flush({ items: saved.map((id, rank) => ({ id, kind: 'Episode', rank })) });
    await settle();
  }

  async function flushSearch(hits: unknown[]) {
    http.expectOne(searchUrl).flush({ value: hits });
    await settle();
  }

  const queue = () => [item(H, { reason: 'Hero' }), item(A), item(B), item(C)];

  beforeEach(async () => {
    hero = { appendEpisodes: vi.fn().mockResolvedValue({}), removeEpisodes: vi.fn().mockResolvedValue({}) };
    await TestBed.configureTestingModule({
      imports: [XPostOrderComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: HeroCurationService, useValue: hero },
        { provide: MatSnackBar, useValue: { open: vi.fn() } },
        { provide: MatDialog, useValue: { open: vi.fn() } }
      ]
    }).compileComponents();
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(XPostOrderComponent);
    fixture.detectChanges();
  });

  afterEach(() => http.verify());

  it('moves an item to the top in one press, under the heroes', async () => {
    await flushReads(queue());
    await flushSearch([]);

    await press(C, '.move-top');

    expect(ids()).toEqual([H, C, A, B]);
    expect(row(C).querySelector('.move-top')!.getAttribute('aria-disabled')).toBe('true');
    expect(el().querySelector('#dirty')).not.toBeNull();
  });

  it('asks search once for every listed item and shows thumbnail and page link', async () => {
    await flushReads(queue());

    const search = http.expectOne(searchUrl);
    expect(search.request.body.filter).toBe(`search.in(id, '${H},${A},${B},${C}', ',')`);
    search.flush({ value: [hit(A, { youtubeId: undefined })] });
    await settle();

    expect(row(A).querySelector<HTMLImageElement>('img.thumb')!.getAttribute('src')).toBe('https://images.example/a.jpg');
    expect(row(A).querySelector('a.item-title')!.getAttribute('href')).toContain('/podcast/Synthetic%20show/');
    expect(row(B).querySelector('img.thumb')).toBeNull();
    expect(row(B).querySelector('a.item-title')!.getAttribute('href')).toContain('/podcast/Synthetic%20show/');
  });

  it('shows description, duration, subjects and watch links when details are opened', async () => {
    await flushReads(queue());
    await flushSearch([hit(A)]);
    expect(row(A).querySelector('.details')).toBeNull();

    await press(A, '.details-toggle');

    expect(row(A).querySelector('.details-toggle')!.getAttribute('aria-expanded')).toBe('true');
    const text = row(A).querySelector('.details')!.textContent!;
    expect(text).toContain('About 1');
    expect(text).toContain('0:42:00');
    expect(text).toContain('Synthetic subject');
    expect(row(A).querySelector('.details a[href="https://www.youtube.com/watch?v=abcdefghijk"]')).not.toBeNull();
  });

  it('says so when search holds nothing for an item', async () => {
    await flushReads(queue());
    await flushSearch([]);

    await press(B, '.details-toggle');

    expect(row(B).querySelector('.details')!.textContent).toContain('No further details');
  });

  it('still lists the items when search fails', async () => {
    await flushReads(queue());
    http.expectOne(searchUrl).flush({}, { status: 500, statusText: 'Error' });
    await settle();

    expect(ids()).toEqual([H, A, B, C]);
    expect(el().querySelector('#load-error')).toBeNull();
  });

  it('makes an item a hero and keeps the unsaved arrangement', async () => {
    await flushReads(queue());
    await flushSearch([]);
    await press(C, '.move-top');

    await press(B, '.hero-toggle');
    expect(hero.appendEpisodes).toHaveBeenCalledWith([B]);
    await flushReads([item(H, { reason: 'Hero' }), item(B, { reason: 'Hero' }), item(A), item(C)]);

    expect(ids()).toEqual([H, B, C, A]);
    expect(el().querySelector('#dirty')).not.toBeNull();
    expect(row(B).querySelector('.hero-toggle')!.getAttribute('aria-label')).toContain('Remove');
  });

  it('removes a hero', async () => {
    await flushReads(queue());
    await flushSearch([]);

    await press(H, '.hero-toggle');
    expect(hero.removeEpisodes).toHaveBeenCalledWith([H]);
    await flushReads([item(A), item(H), item(B), item(C)]);

    expect(ids()).toEqual([A, H, B, C]);
    expect(el().querySelector('#dirty')).toBeNull();
  });

  it('keeps the list and says so when the hero change fails', async () => {
    hero.appendEpisodes.mockRejectedValue(new Error('refused'));
    await flushReads(queue());
    await flushSearch([]);

    await press(A, '.hero-toggle');

    expect(ids()).toEqual([H, A, B, C]);
    expect(TestBed.inject(MatSnackBar).open).toHaveBeenCalledWith('The hero list could not be changed.', 'Ok', expect.anything());
  });

  it('offers Make hero only to items the homepage can show (released in the past week)', async () => {
    await flushReads([item(A, { release: '2020-01-01T00:00:00Z' }), item(B)]);
    await flushSearch([]);

    expect(row(A).querySelector('.hero-toggle')).toBeNull();
    expect(row(B).querySelector('.hero-toggle')).not.toBeNull();
  });
});
