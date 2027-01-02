import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { of, Subject } from 'rxjs';
import { AuthServiceWrapper } from './auth-service-wrapper.class';
import { AddStagedSubmissionDialogResult } from './add-staged-submission-dialog/add-staged-submission-dialog.component';
import { StagedSubmissionLauncher } from './staged-submission-launcher.service';
import { stagedIds } from './submit-url-contract';

/** The pending page (#757) reloads its list from how the dialog closed, so `open` resolves with that result. */
describe('StagedSubmissionLauncher.open resolves how the dialog closed', () => {
  let open: ReturnType<typeof vi.fn>;
  let launcher: StagedSubmissionLauncher;

  beforeEach(() => {
    open = vi.fn();
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        { provide: AuthServiceWrapper, useValue: { roles: of(['Curator']) } },
        { provide: MatDialog, useValue: { open } },
        { provide: MatSnackBar, useValue: { open: vi.fn().mockReturnValue({ onAction: () => new Subject<void>() }) } }
      ]
    });
    launcher = TestBed.inject(StagedSubmissionLauncher);
  });

  const closesWith = (result: AddStagedSubmissionDialogResult | undefined) =>
    open.mockReturnValueOnce({ afterClosed: () => of(result) });

  it('resolves with the committed result', async () => {
    const result: AddStagedSubmissionDialogResult = { result: 'committed', stagedId: stagedIds.stagedId, outcome: { outcome: 'Committed', kind: 'Film', parentCreated: false } };
    closesWith(result);
    expect(await launcher.open(stagedIds.stagedId)).toBe(result);
  });

  it('resolves with the discarded and closed results, and undefined when the dialog is dismissed', async () => {
    closesWith({ result: 'discarded', stagedId: stagedIds.stagedId });
    expect((await launcher.open(stagedIds.stagedId))?.result).toBe('discarded');
    closesWith({ result: 'closed', stagedId: stagedIds.stagedId });
    expect((await launcher.open(stagedIds.stagedId))?.result).toBe('closed');
    closesWith(undefined);
    expect(await launcher.open(stagedIds.stagedId)).toBeUndefined();
  });
});
