import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { SubmitSeriesConflictDialogComponent } from './submit-series-conflict-dialog.component';

/** The Submit URL 409 dialog over the shared podcast picker (#780). */
describe('SubmitSeriesConflictDialogComponent', () => {
  const first = { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', name: 'Synthetic Pod', spotifyId: 'spotify-one' };
  const second = { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2', name: 'Synthetic Pod', spotifyId: 'spotify-two' };

  async function render() {
    const close = vi.fn();
    await TestBed.configureTestingModule({
      imports: [SubmitSeriesConflictDialogComponent],
      providers: [
        provideZonelessChangeDetection(),
        { provide: MatDialogRef, useValue: { close } },
        { provide: MAT_DIALOG_DATA, useValue: { name: 'Synthetic Pod', candidates: [first, second] } },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(SubmitSeriesConflictDialogComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    return { el: fixture.nativeElement as HTMLElement, close };
  }

  it('closes with the clicked candidate', async () => {
    const { el, close } = await render();
    el.querySelector<HTMLButtonElement>(`button[data-podcast-id="${second.id}"]`)!.click();
    expect(close).toHaveBeenCalledWith(second);
  });

  it('Cancel closes without a candidate', async () => {
    const { el, close } = await render();
    Array.from(el.querySelectorAll('button')).find(b => b.textContent?.trim() === 'Cancel')!.click();
    expect(close).toHaveBeenCalledWith(undefined);
  });
});
