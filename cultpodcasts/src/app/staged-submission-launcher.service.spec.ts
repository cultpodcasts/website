import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { of, Subject } from 'rxjs';
import { AuthServiceWrapper } from './auth-service-wrapper.class';
import { AddStagedSubmissionDialogResult } from './add-staged-submission-dialog/add-staged-submission-dialog.component';
import { StagedSubmissionLauncher } from './staged-submission-launcher.service';
import { stagedIds } from './submit-url-contract';

describe('StagedSubmissionLauncher', () => {
  let open: ReturnType<typeof vi.fn>;
  let snackOpen: ReturnType<typeof vi.fn>;
  let launcher: StagedSubmissionLauncher;
  const ack = { staged: { id: stagedIds.stagedId, kind: 'Episode', confidence: 'High' } };

  function closesWith(result: AddStagedSubmissionDialogResult | undefined) {
    open.mockReturnValueOnce({ afterClosed: () => of(result) });
  }

  beforeEach(() => {
    open = vi.fn();
    snackOpen = vi.fn().mockReturnValue({ onAction: () => new Subject<void>() });
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        { provide: AuthServiceWrapper, useValue: { roles: of(['Curator']) } },
        { provide: MatDialog, useValue: { open } },
        { provide: MatSnackBar, useValue: { open: snackOpen } }
      ]
    });
    launcher = TestBed.inject(StagedSubmissionLauncher);
  });

  it('opens the Add dialog for a Curator on the staged id', async () => {
    closesWith(undefined);
    await launcher.afterStagedSubmit(ack, true);
    expect(open.mock.calls[0][1]).toMatchObject({ data: { stagedId: stagedIds.stagedId }, disableClose: true });
  });

  it('only says Submitted for review to anyone who is not a Curator, with no dialog', async () => {
    await launcher.afterStagedSubmit(ack, false);
    expect(open).not.toHaveBeenCalled();
    expect(snackOpen.mock.calls[0][0]).toBe('Submitted for review.');
  });

  it('says what was added after a commit', async () => {
    closesWith({ result: 'committed', stagedId: stagedIds.stagedId, outcome: { outcome: 'Committed', kind: 'TvShowEpisode', parentCreated: true } });
    await launcher.open(stagedIds.stagedId);
    expect(snackOpen.mock.calls[0][0]).toBe('TV episode added.');
  });

  it('says Discarded after a discard', async () => {
    closesWith({ result: 'discarded', stagedId: stagedIds.stagedId });
    await launcher.open(stagedIds.stagedId);
    expect(snackOpen.mock.calls[0][0]).toBe('Discarded.');
  });

  it('Close keeps it pending: Saved as pending with a Resume action that reopens the dialog on the same item', async () => {
    const action = new Subject<void>();
    snackOpen.mockReturnValue({ onAction: () => action });
    closesWith({ result: 'closed', stagedId: stagedIds.stagedId });
    await launcher.open(stagedIds.stagedId);
    expect(snackOpen.mock.calls[0].slice(0, 2)).toEqual(['Saved as pending', 'Resume']);
    closesWith(undefined);
    action.next();
    await vi.waitFor(() => expect(open).toHaveBeenCalledTimes(2));
    expect(open.mock.calls[1][1]).toMatchObject({ data: { stagedId: stagedIds.stagedId } });
  });
});
