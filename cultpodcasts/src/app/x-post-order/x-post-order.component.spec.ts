import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { environment } from '../../environments/environment';
import { XPostOrderComponent } from './x-post-order.component';
import type { XPostQueueItemDto } from '@cultpodcasts/contracts';

const A = '3f2504e0-4f89-41d3-9a0c-0305e82c3301';
const B = '3f2504e0-4f89-41d3-9a0c-0305e82c3302';
const C = '3f2504e0-4f89-41d3-9a0c-0305e82c3303';
const H = '3f2504e0-4f89-41d3-9a0c-0305e82c3304';

const item = (id: string, over: Partial<XPostQueueItemDto> = {}): XPostQueueItemDto => ({
  id, kind: 'Episode', title: `Title ${id.slice(-1)}`, parentName: 'Synthetic show', release: '2026-12-20T10:00:00Z',
  reason: 'Release', fitsTodaysBudget: true, ...over
});

describe('XPostOrderComponent', () => {
  let fixture: ComponentFixture<XPostOrderComponent>;
  let http: HttpTestingController;
  let confirmed: boolean;
  const orderUrl = new URL('/x-post-order', environment.api).toString();
  const queueUrl = new URL('/x-post-queue', environment.api).toString();

  const el = () => fixture.nativeElement as HTMLElement;
  const q = <T extends Element>(sel: string) => el().querySelector<T>(sel);
  const ids = () => Array.from(el().querySelectorAll('.order-row')).map(e => e.getAttribute('data-id'));
  const disabled = (sel: string, index = 0) => el().querySelectorAll(sel)[index].getAttribute('aria-disabled') === 'true';
  const click = (sel: string, index = 0) => {
    el().querySelectorAll<HTMLButtonElement>(sel)[index].click();
    fixture.detectChanges();
  };

  async function settle() {
    for (let i = 0; i < 20; i++) {
      await Promise.resolve();
    }
    await fixture.whenStable();
    fixture.detectChanges();
  }

  /** `saved` is the stored order's ids. */
  async function flushReads(queue: XPostQueueItemDto[], saved: string[] = [], updatedUtc?: string) {
    await settle();
    http.expectOne(queueUrl).flush({ items: queue });
    http.expectOne(orderUrl).flush({ items: saved.map((id, rank) => ({ id, kind: 'Episode', rank })), updatedUtc });
    await settle();
  }

  const queue = () => [item(H, { reason: 'Hero' }), item(A), item(B, { kind: 'Film', fitsTodaysBudget: false }), item(C)];

  beforeEach(async () => {
    confirmed = true;
    await TestBed.configureTestingModule({
      imports: [XPostOrderComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: MatSnackBar, useValue: { open: vi.fn() } },
        { provide: MatDialog, useValue: { open: vi.fn().mockImplementation(() => ({ afterClosed: () => of({ result: confirmed }) })) } }
      ]
    }).compileComponents();
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(XPostOrderComponent);
    fixture.detectChanges();
  });

  afterEach(() => {
    // The rows also ask search for pictures and details (x-post-order.rows.spec.ts).
    http.match(new URL('/search', environment.api).toString());
    http.verify();
  });

  it('with nothing saved shows the default order with titles, parents, hero and budget marks', async () => {
    await flushReads(queue());

    expect(ids()).toEqual([H, A, B, C]);
    expect(q('#order-mode')!.textContent).toContain('Default order');
    const rows = el().querySelectorAll('.order-row');
    expect(rows[0].textContent).toContain('Title 4');
    expect(rows[0].textContent).toContain('Synthetic show');
    expect(rows[0].textContent).toContain('20 Dec 2026');
    expect(rows[0].querySelector('.hero')).not.toBeNull();
    expect(rows[2].querySelector('.budget')!.textContent).toContain('Over today');
    expect(disabled('#clear')).toBe(true);
    expect(disabled('#save')).toBe(true);
  });

  it('with a saved order shows heroes, then the saved items, then the rest, with no budget marks', async () => {
    await flushReads(queue(), [C, H, B]);

    expect(ids()).toEqual([H, C, B, A]);
    expect(q('#order-mode')!.textContent).toContain('Saved order');
    expect(el().querySelectorAll('.budget').length).toBe(0);
    expect(disabled('#clear')).toBe(false);
  });

  it('says how many saved items are no longer eligible', async () => {
    await flushReads([item(A)], [B, A]);

    expect(q('#stale')!.textContent).toContain('1 saved item');
  });

  it('reordering drops the budget marks, and a hero stays above everything else', async () => {
    await flushReads(queue());
    expect(disabled('.move-up', 1)).toBe(true);
    expect(disabled('.move-down', 0)).toBe(true);

    click('.move-down', 1);

    expect(ids()).toEqual([H, B, A, C]);
    expect(q('#order-mode')!.textContent).toContain('New order');
    expect(el().querySelectorAll('.budget').length).toBe(0);
  });

  it('Save PUTs the listed order, then GETs both again and binds those bodies', async () => {
    await flushReads(queue());
    click('.move-down', 1);
    click('#save');
    await settle();
    const put = http.expectOne(orderUrl);
    expect(put.request.method).toBe('PUT');
    expect(put.request.body).toEqual({ items: [
      { id: H, kind: 'Episode' }, { id: B, kind: 'Film' }, { id: A, kind: 'Episode' }, { id: C, kind: 'Episode' }
    ] });
    put.flush(null, { status: 202, statusText: 'Accepted' });
    await flushReads(queue(), [H, B, A, C], '2026-12-22T10:00:00Z');
    expect(ids()).toEqual([H, B, A, C]);
    expect(q('#dirty')).toBeNull();
    expect(q('#updated')!.textContent).toContain('2026-12-22');
  });

  it('Clear order asks, PUTs an empty list and returns to the default order', async () => {
    await flushReads(queue(), [C]);
    click('#clear');
    await settle();
    const put = http.expectOne(orderUrl);
    expect(put.request.body).toEqual({ items: [] });
    put.flush(null, { status: 202, statusText: 'Accepted' });
    await flushReads(queue());
    expect(q('#order-mode')!.textContent).toContain('Default order');
    expect(ids()).toEqual([H, A, B, C]);
  });

  it('Clear order does nothing when not confirmed', async () => {
    await flushReads(queue(), [C]);
    confirmed = false;
    click('#clear');
    await settle();
    http.expectNone(orderUrl);
  });

  it('on a 400 keeps the draft, flags the named row and drops it only when asked', async () => {
    await flushReads(queue());
    click('.move-down', 1);
    click('#save');
    await settle();
    http.expectOne(orderUrl).flush({ error: `Item '${A}' is not eligible for an X post.` }, { status: 400, statusText: 'Bad Request' });
    await settle();
    expect(ids()).toEqual([H, B, A, C]);
    expect(q('#save-error')!.textContent).toContain('not eligible');
    expect(el().querySelectorAll('.order-row.is-rejected').length).toBe(1);
    click('#drop-rejected');
    expect(ids()).toEqual([H, B, C]);
    expect(q('#save-error')).toBeNull();
  });

  it('a queue that cannot be read shows an error with a retry, and no list', async () => {
    await settle();
    http.expectOne(queueUrl).flush({}, { status: 500, statusText: 'Error' });
    http.expectOne(orderUrl).flush({ items: [] });
    await settle();
    expect(q('#load-error')!.textContent).toContain('could not be loaded');
    expect(q('.order-list')).toBeNull();
    click('#retry');
    await flushReads(queue());
    expect(ids().length).toBe(4);
  });

  it('discard restores the bound order; the leave guard asks only when dirty', async () => {
    await flushReads(queue());
    expect(await fixture.componentInstance.canLeave()).toBe(true);
    click('.move-down', 1);
    confirmed = false;
    expect(await fixture.componentInstance.canLeave()).toBe(false);
    confirmed = true;
    click('#discard');
    await settle();
    expect(ids()).toEqual([H, A, B, C]);
    expect(await fixture.componentInstance.canLeave()).toBe(true);
  });

  async function acceptThenFailTheRead() {
    http.expectOne(orderUrl).flush(null, { status: 202, statusText: 'Accepted' });
    await settle();
    http.expectOne(queueUrl).flush({}, { status: 500, statusText: 'Error' });
    http.expectOne(orderUrl).flush({ items: [] });
    await settle();
  }

  it('a Save that was accepted leaves nothing unsaved when the reload fails', async () => {
    await flushReads(queue());
    click('.move-down', 1);
    click('#save');
    await settle();
    await acceptThenFailTheRead();
    confirmed = false;

    expect(q('#load-error')!.textContent).toContain('saved, but the queue could not be reloaded');
    expect(q('#save-error')).toBeNull();
    expect(await fixture.componentInstance.canLeave()).toBe(true);
  });

  it('a Clear order that was accepted leaves nothing unsaved when the reload fails', async () => {
    await flushReads(queue(), [C]);
    click('.move-down', 1);
    click('#clear');
    await settle();
    await acceptThenFailTheRead();
    confirmed = false;

    expect(q('#load-error')!.textContent).toContain('cleared, but the queue could not be reloaded');
    expect(await fixture.componentInstance.canLeave()).toBe(true);
  });

  describe('beyond the 100 a saved order holds (website #847)', () => {
    const uuid = (n: number) => `3f2504e0-4f89-41d3-9a0c-${String(n).padStart(12, '0')}`;
    const many = () => Array.from({ length: 103 }, (_, i) => item(uuid(i + 1), { title: `Item ${i + 1}` }));
    const move = (sel: '.move-up' | '.move-down', index: number) => click(sel, index);
    const component = () => fixture.componentInstance as unknown as { move(from: number, to: number): void };

    it('does not let the 100th item or anything below it move further down', async () => {
      await flushReads(many());

      expect(disabled('.move-down', 98)).toBe(false);
      expect(disabled('.move-down', 99)).toBe(true);
      expect(disabled('.move-down', 101)).toBe(true);
      move('.move-down', 99);
      expect(q('#dirty')).toBeNull();
    });

    it('moves an item below the limit straight into the saved order, and what is shown is what a reload shows', async () => {
      await flushReads(many());

      move('.move-up', 102);

      const shown = ids();
      expect(shown[99]).toBe(uuid(103));
      expect(shown.slice(100)).toEqual([uuid(100), uuid(101), uuid(102)]);

      click('#save');
      await settle();
      const put = http.expectOne(r => r.method === 'PUT');
      const sent = (put.request.body as { items: { id: string }[] }).items.map(i => i.id);
      put.flush(null, { status: 202, statusText: 'Accepted' });
      await flushReads(many(), sent);
      expect(ids()).toEqual(shown);
      expect(q('#dirty')).toBeNull();
    });

    it('puts an item pushed past the limit where the default order will post it', async () => {
      await flushReads(many());

      component().move(99, 0);
      fixture.detectChanges();
      component().move(0, 99);
      fixture.detectChanges();
      component().move(101, 0);
      fixture.detectChanges();

      expect(ids()[0]).toBe(uuid(102));
      expect(ids().slice(100)).toEqual([uuid(100), uuid(101), uuid(103)]);
    });

    it('refuses a drag to a place below the limit and says why', async () => {
      await flushReads(many());
      const snack = TestBed.inject(MatSnackBar).open as ReturnType<typeof vi.fn>;

      component().move(0, 101);
      component().move(102, 100);
      fixture.detectChanges();

      expect(q('#dirty')).toBeNull();
      expect(snack).toHaveBeenCalledTimes(2);
      expect(snack.mock.calls[0][0]).toContain('first 100');
    });

    it('says which items can be arranged', async () => {
      await flushReads(many());

      expect(q('#limit-note')!.textContent).toContain('first 100');
      expect(el().querySelectorAll('.order-row.below-limit')).toHaveLength(3);
    });
  });
});
