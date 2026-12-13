import { provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MATERIAL_ANIMATIONS } from '@angular/material/core';
import { MatDialog } from '@angular/material/dialog';
import { of } from 'rxjs';
import { ApprovalStatusDto } from '@cultpodcasts/contracts';
import { wireApiEpisode } from '../api-episode.fixture';
import { buildEpisodeForm } from '../episode-form.util';
import { Person } from '../person.interface';
import { EpisodeEditFormComponent } from './episode-edit-form.component';

const newGuest: Person = { id: 'p-new', name: 'New Guest' };
const existingGuest: Person = { id: 'p-ann', name: 'Ann Example' };

describe('EpisodeEditFormComponent', () => {
  const originalMatchMedia = Object.getOwnPropertyDescriptor(window, 'matchMedia');
  let fixture: ComponentFixture<EpisodeEditFormComponent>;
  let dialogOpen: ReturnType<typeof vi.fn>;
  let reloadPeople: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: (q: string) => ({
        matches: false, media: q,
        addListener: () => { }, removeListener: () => { }, addEventListener: () => { }, removeEventListener: () => { }
      })
    });
    dialogOpen = vi.fn();
    reloadPeople = vi.fn();
    await TestBed.configureTestingModule({
      imports: [EpisodeEditFormComponent],
      providers: [
        provideZonelessChangeDetection(),
        { provide: MATERIAL_ANIMATIONS, useValue: { animationsDisabled: true } },
        { provide: MatDialog, useValue: { open: dialogOpen } }
      ]
    }).compileComponents();
  });

  afterEach(() => {
    if (originalMatchMedia) {
      Object.defineProperty(window, 'matchMedia', originalMatchMedia);
    } else {
      delete (window as { matchMedia?: unknown }).matchMedia;
    }
  });

  function el(): HTMLElement {
    return fixture.nativeElement as HTMLElement;
  }

  async function settle(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  async function openTab(label: string): Promise<void> {
    fixture.detectChanges();
    const tab = Array.from(el().querySelectorAll<HTMLElement>('[role="tab"]'))
      .find((t) => (t.textContent ?? '').trim() === label);
    expect(tab).toBeTruthy();
    tab!.click();
    for (let i = 0; i < 5; i++) {
      fixture.detectChanges();
      await fixture.whenStable();
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    fixture.detectChanges();
  }

  function create(opts: {
    approvalStatus?: ApprovalStatusDto | null;
    approvalDecision?: 'Approve' | 'Reject' | null;
    guests?: string[];
    people?: Person[];
    episodeGuestPeople?: Person[];
  } = {}): ReturnType<typeof buildEpisodeForm> {
    const form = buildEpisodeForm(wireApiEpisode({
      guests: opts.guests ?? [],
      subjects: []
    }));
    fixture = TestBed.createComponent(EpisodeEditFormComponent);
    fixture.componentRef.setInput('form', form);
    fixture.componentRef.setInput('people', opts.people ?? []);
    fixture.componentRef.setInput('episodeGuestPeople', opts.episodeGuestPeople ?? []);
    fixture.componentRef.setInput('reloadPeople', reloadPeople);
    if (opts.approvalStatus !== undefined) {
      fixture.componentRef.setInput('approvalStatus', opts.approvalStatus);
    }
    if (opts.approvalDecision !== undefined) {
      fixture.componentRef.setInput('approvalDecision', opts.approvalDecision);
    }
    fixture.detectChanges();
    return form;
  }

  function approveButton(): HTMLButtonElement {
    return el().querySelector<HTMLButtonElement>('.approve-split-off')!;
  }

  function rejectButton(): HTMLButtonElement {
    return el().querySelector<HTMLButtonElement>('.reject-split-off')!;
  }

  describe('split-off Approve / Reject', () => {
    it('emits approvalDecisionPicked and the approvalDecision input flips aria-pressed and the check icon', async () => {
      const picked: Array<'Approve' | 'Reject'> = [];
      create({ approvalStatus: ApprovalStatusDto.AwaitingApproval });
      fixture.componentInstance.approvalDecisionPicked.subscribe((d) => picked.push(d));
      await openTab('Flags');

      expect(el().querySelector('.split-off-review')).not.toBeNull();
      expect(approveButton().getAttribute('aria-pressed')).toBe('false');
      expect(approveButton().querySelector('mat-icon')).toBeNull();

      approveButton().click();
      await settle();
      expect(picked).toEqual(['Approve']);

      // The host (the Edit dialog) writes the decision back in as an input, which drives the pressed state.
      fixture.componentRef.setInput('approvalDecision', 'Approve');
      await settle();
      expect(approveButton().getAttribute('aria-pressed')).toBe('true');
      expect(approveButton().querySelector('mat-icon')?.textContent?.trim()).toBe('check');
      expect(rejectButton().getAttribute('aria-pressed')).toBe('false');
      expect(rejectButton().querySelector('mat-icon')).toBeNull();

      rejectButton().click();
      await settle();
      expect(picked).toEqual(['Approve', 'Reject']);
      fixture.componentRef.setInput('approvalDecision', 'Reject');
      await settle();
      expect(rejectButton().getAttribute('aria-pressed')).toBe('true');
      expect(rejectButton().querySelector('mat-icon')?.textContent?.trim()).toBe('check');
      expect(approveButton().getAttribute('aria-pressed')).toBe('false');
      expect(approveButton().querySelector('mat-icon')).toBeNull();
    });

    it('hides the review controls when the episode is not a held split-off', async () => {
      create({ approvalStatus: null });
      await openTab('Flags');
      expect(el().querySelector('.split-off-review')).toBeNull();
    });
  });

  describe('add / edit person', () => {
    function stubPersonDialog(result: unknown): void {
      dialogOpen.mockReturnValue({ afterClosed: () => of(result) });
    }

    async function addPersonAndOpenGuests(result: unknown): Promise<ReturnType<typeof buildEpisodeForm>> {
      const form = create({});
      stubPersonDialog(result);
      fixture.componentInstance.openAddPerson();
      await settle();
      await openTab('Guests');
      return form;
    }

    it('selects a person created in the Add dialog once reloadPeople returns them', async () => {
      reloadPeople.mockResolvedValue([newGuest]);
      const form = await addPersonAndOpenGuests({ updated: true, personName: newGuest.name, person: newGuest });

      expect(reloadPeople).toHaveBeenCalledOnce();
      expect(form.controls.guests.value).toEqual([newGuest.name]);
      expect(fixture.componentInstance.selectedGuests().map((p) => p.name)).toEqual([newGuest.name]);
      expect(el().textContent).toContain('New Guest');
    });

    it('still selects the created person when reloadPeople rejects', async () => {
      reloadPeople.mockRejectedValue(new Error('500'));
      const form = await addPersonAndOpenGuests({ updated: true, personName: newGuest.name, person: newGuest });

      expect(reloadPeople).toHaveBeenCalledOnce();
      expect(form.controls.guests.value).toEqual([newGuest.name]);
      expect(fixture.componentInstance.selectedGuests().map((p) => p.id)).toEqual([newGuest.id]);
      expect(el().textContent).toContain('New Guest');
    });

    it('leaves guests unchanged when the Add dialog is cancelled', async () => {
      reloadPeople.mockResolvedValue([newGuest]);
      const form = await addPersonAndOpenGuests({ updated: false });

      expect(reloadPeople).not.toHaveBeenCalled();
      expect(form.controls.guests.value).toEqual([]);
      expect(fixture.componentInstance.selectedGuests()).toEqual([]);
    });

    it('reloads people and keeps the guest selected after Edit person succeeds', async () => {
      const updated = { ...existingGuest, sortName: 'Example, Ann' };
      reloadPeople.mockResolvedValue([updated]);
      const form = create({
        guests: [existingGuest.name],
        people: [existingGuest],
        episodeGuestPeople: [existingGuest]
      });
      stubPersonDialog({ updated: true });
      await openTab('Guests');
      fixture.componentInstance.openEditPerson(existingGuest);
      await settle();

      expect(reloadPeople).toHaveBeenCalledOnce();
      expect(form.controls.guests.value).toEqual([existingGuest.name]);
      expect(fixture.componentInstance.selectedGuests().map((p) => p.name)).toEqual([existingGuest.name]);
      expect(el().textContent).toContain('Ann Example');
    });
  });
});
