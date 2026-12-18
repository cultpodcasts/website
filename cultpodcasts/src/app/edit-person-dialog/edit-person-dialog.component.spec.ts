import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MATERIAL_ANIMATIONS } from '@angular/material/core';
import { MAT_DIALOG_DATA, MatDialog, MatDialogRef } from '@angular/material/dialog';
import { of } from 'rxjs';
import { authInterceptor } from '../auth.interceptor';
import { AuthServiceWrapper } from '../auth-service-wrapper.class';
import { EditPersonDialogComponent } from './edit-person-dialog.component';

describe('EditPersonDialogComponent social handles (website#791)', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [EditPersonDialogComponent],
      providers: [
        provideZonelessChangeDetection(),
        { provide: MATERIAL_ANIMATIONS, useValue: { animationsDisabled: true } },
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        { provide: MAT_DIALOG_DATA, useValue: { personName: 'Pat Example', create: true } },
        { provide: MatDialogRef, useValue: { close: vi.fn() } },
        { provide: MatDialog, useValue: { open: vi.fn() } },
        { provide: AuthServiceWrapper, useValue: { authService: { getAccessTokenSilently: () => of('t') } } }
      ]
    }).compileComponents();
  });

  it('person dialog: a bare no-dot Bluesky name disables Submit and shows the error on the field; a dotted handle re-enables Submit', async () => {
    const fixture = TestBed.createComponent(EditPersonDialogComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const submit = () => Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find((b) => b.textContent?.trim() === 'Submit')!;
    const field = () => host.querySelector<HTMLInputElement>('input[placeholder^="@handle.bsky.social"]')!;
    const type = async (text: string) => {
      field().value = text;
      field().dispatchEvent(new Event('input'));
      field().dispatchEvent(new Event('blur'));
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
    };

    await type('name.bsky.social');
    expect(field().value).toBe('@name.bsky.social');
    expect(submit().disabled).toBe(false);

    for (const bare of ['name', '@name']) {
      await type(bare);
      expect(submit().disabled, bare).toBe(true);
      expect(host.querySelector('#bluesky-handle-error')?.textContent, bare).toContain('@name');
      expect(host.querySelector('#bluesky-handle-error')?.getAttribute('role')).toBe('alert');
    }

    await type('my.domain.com');
    expect(submit().disabled).toBe(false);
    expect(host.querySelector('#bluesky-handle-error')).toBeNull();
  });

  it('person dialog: an invalid Twitter name disables Submit and shows the error on the field; a valid name re-enables it', async () => {
    const fixture = TestBed.createComponent(EditPersonDialogComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const submit = () => Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find((b) => b.textContent?.trim() === 'Submit')!;
    const field = () => host.querySelector<HTMLInputElement>('input[placeholder="@handle1 @handle2"]')!;
    const type = async (text: string) => {
      field().value = text;
      field().dispatchEvent(new Event('input'));
      field().dispatchEvent(new Event('blur'));
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
    };

    await type('not-valid');
    expect(submit().disabled).toBe(true);
    expect(host.querySelector('#twitter-handle-error')?.textContent).toContain('@not-valid');
    expect(host.querySelector('#twitter-handle-error')?.getAttribute('role')).toBe('alert');

    await type('valid_name');
    expect(field().value).toBe('@valid_name');
    expect(submit().disabled).toBe(false);
    expect(host.querySelector('#twitter-handle-error')).toBeNull();
  });
});
