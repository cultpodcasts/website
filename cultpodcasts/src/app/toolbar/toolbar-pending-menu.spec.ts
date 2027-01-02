import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { provideRouter } from '@angular/router';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { NEVER, of } from 'rxjs';
import { AuthServiceWrapper } from '../auth-service-wrapper.class';
import { DiscoveryInfoService } from '../discovery-info.service';
import { ToolbarComponent } from './toolbar.component';

type Vis = { showTopLevelPending: () => boolean };

async function topLevel(roles: string[]): Promise<boolean> {
  TestBed.resetTestingModule();
  await TestBed.configureTestingModule({
    imports: [ToolbarComponent],
    providers: [
      provideZonelessChangeDetection(),
      provideRouter([]),
      { provide: MatDialog, useValue: { open: vi.fn() } },
      { provide: MatSnackBar, useValue: { open: vi.fn() } },
      { provide: AuthServiceWrapper, useValue: { roles: of(roles), avatarUrl: () => null } },
      { provide: DiscoveryInfoService, useValue: { discoveryInfo: NEVER } },
    ],
  }).compileComponents();
  return (TestBed.createComponent(ToolbarComponent).componentInstance as unknown as Vis).showTopLevelPending();
}

describe('Toolbar pending-submissions entry (#757)', () => {
  it('a Curator finds it in the Curate menu, so there is no second top-level entry', async () => {
    expect(await topLevel(['Curator'])).toBe(false);
    expect(await topLevel(['Curator', 'Admin'])).toBe(false);
  });
  it('an Admin finds it in the Admin menu, so there is no second top-level entry', async () => {
    expect(await topLevel(['Admin'])).toBe(false);
  });
  it('a Submitter, a supervised curator and a supervisor each get a top-level entry', async () => {
    expect(await topLevel(['Submitter'])).toBe(true);
    expect(await topLevel(['SupervisedCurator'])).toBe(true);
    expect(await topLevel(['Supervisor'])).toBe(true);
  });
  it('a reader with no staged-submission role gets none', async () => {
    expect(await topLevel([])).toBe(false);
  });
});
