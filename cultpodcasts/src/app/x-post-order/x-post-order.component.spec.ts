import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { of } from 'rxjs';
import { environment } from '../../environments/environment';
import { XPostOrderComponent } from './x-post-order.component';

const A = '3f2504e0-4f89-41d3-9a0c-0305e82c3301';
const B = '3f2504e0-4f89-41d3-9a0c-0305e82c3302';
const C = '3f2504e0-4f89-41d3-9a0c-0305e82c3303';

describe('XPostOrderComponent', () => {
  let fixture: ComponentFixture<XPostOrderComponent>;
  let http: HttpTestingController;
  let snackBar: { open: ReturnType<typeof vi.fn> };
  let confirmed: boolean;
  const url = new URL('/x-post-order', environment.api).toString();

  const el = () => fixture.nativeElement as HTMLElement;
  const q = <T extends Element>(sel: string) => el().querySelector<T>(sel);
  const ids = () => Array.from(el().querySelectorAll('.item-id')).map(e => e.textContent?.trim());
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

  async function flushGet(items: { id: string; kind: string; rank: number }[], updatedUtc?: string) {
    await settle();
    const req = http.expectOne(url);
    expect(req.request.method).toBe('GET');
    req.flush({ items, updatedUtc });
    await settle();
  }

  const two = [{ id: A, kind: 'Episode', rank: 0 }, { id: B, kind: 'Film', rank: 1 }];

  beforeEach(async () => {
    snackBar = { open: vi.fn() };
    confirmed = true;
    await TestBed.configureTestingModule({
      imports: [XPostOrderComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: MatSnackBar, useValue: snackBar },
        { provide: MatDialog, useValue: { open: vi.fn().mockImplementation(() => ({ afterClosed: () => of({ result: confirmed }) })) } }
      ]
    }).compileComponents();
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(XPostOrderComponent);
    fixture.detectChanges();
  });

  afterEach(() => http.verify());

  it('lists the stored order by rank', async () => {
    await flushGet([two[1], two[0]].map((x, i) => ({ ...x, rank: i === 0 ? 1 : 0 })));
    expect(ids()).toEqual([A, B]);
    expect(q('#dirty')).toBeNull();
    expect(q('#save')!.getAttribute('aria-disabled')).toBe('true');
  });

  it('shows the empty state', async () => {
    await flushGet([]);
    expect(q('#empty')!.textContent).toContain('No order is set');
  });

  it('shows a load error with a retry that re-GETs', async () => {
    await settle();
    http.expectOne(url).flush({}, { status: 403, statusText: 'Forbidden' });
    await settle();
    expect(q('#load-error')!.textContent).toContain('admin permission');
    click('#retry');
    await flushGet(two);
    expect(ids()).toEqual([A, B]);
  });

  it('moves with the keyboard-accessible buttons and becomes dirty', async () => {
    await flushGet(two);
    click('.move-down', 0);
    expect(ids()).toEqual([B, A]);
    expect(q('#dirty')).not.toBeNull();
    expect(el().querySelectorAll<HTMLButtonElement>('.move-up')[0].getAttribute('aria-disabled')).toBe('true');
  });

  it('PUTs the whole order, then GETs and binds that body', async () => {
    await flushGet(two);
    click('.move-down', 0);
    click('#save');
    await settle();
    const put = http.expectOne(url);
    expect(put.request.method).toBe('PUT');
    expect(put.request.body).toEqual({ items: [{ id: B, kind: 'Film' }, { id: A, kind: 'Episode' }] });
    put.flush(null, { status: 202, statusText: 'Accepted' });
    await flushGet([{ id: B, kind: 'Film', rank: 0 }, { id: A, kind: 'Episode', rank: 1 }], '2026-12-22T10:00:00Z');
    expect(ids()).toEqual([B, A]);
    expect(q('#dirty')).toBeNull();
    expect(q('#updated')!.textContent).toContain('2026-12-22');
  });

  it('on a 400 keeps the draft, flags the named row and drops it only when asked', async () => {
    await flushGet(two);
    click('.move-down', 0);
    click('#save');
    await settle();
    http.expectOne(url).flush({ error: `Item '${A}' is not eligible for an X post.` }, { status: 400, statusText: 'Bad Request' });
    await settle();
    expect(ids()).toEqual([B, A]);
    expect(q('#save-error')!.textContent).toContain('not eligible');
    expect(el().querySelectorAll('.order-row.is-rejected').length).toBe(1);
    click('#drop-rejected');
    expect(ids()).toEqual([B]);
    expect(q('#save-error')).toBeNull();
  });

  it('removes an entry, adds by id with a kind, and rejects a duplicate', async () => {
    await flushGet(two);
    click('.remove-item', 1);
    expect(ids()).toEqual([A]);
    const input = q<HTMLInputElement>('#item-id')!;
    input.value = C;
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    await settle();
    click('#add-item');
    expect(ids()).toEqual([A, C]);
    input.value = A;
    input.dispatchEvent(new Event('input'));
    await settle();
    expect(q('#add-reason')!.textContent).toContain('already');
  });

  it('clear empties the draft and saves as an empty list', async () => {
    await flushGet(two);
    click('#clear');
    await settle();
    expect(ids()).toEqual([]);
    click('#save');
    await settle();
    const put = http.expectOne(url);
    expect(put.request.body).toEqual({ items: [] });
    put.flush(null, { status: 202, statusText: 'Accepted' });
    await flushGet([]);
    expect(q('#empty')).not.toBeNull();
  });

  it('discard restores the stored order; the leave guard asks only when dirty', async () => {
    await flushGet(two);
    expect(await fixture.componentInstance.canLeave()).toBe(true);
    click('.remove-item', 0);
    confirmed = false;
    expect(await fixture.componentInstance.canLeave()).toBe(false);
    confirmed = true;
    click('#discard');
    await settle();
    expect(ids()).toEqual([A, B]);
    expect(await fixture.componentInstance.canLeave()).toBe(true);
  });
});
