import { Component, Inject, ChangeDetectionStrategy, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialog, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { PersonForm } from '../person-form.interface';
import { Person } from '../person.interface';
import { AuthServiceWrapper } from '../auth-service-wrapper.class';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { environment } from './../../environments/environment';
import { EditPersonSendComponent } from '../edit-person-send/edit-person-send.component';
import { CdkTextareaAutosize, TextFieldModule } from '@angular/cdk/text-field';
import { MatInputModule } from '@angular/material/input';
import {
  deriveSortKeyFromName,
  getEffectiveSortKey,
  guessSortName,
  looksLikeOrganization,
  organizationSortName,
  sortNameForPersist,
  stripLeadingThe
} from '../person-sort';
import { asEmptyString, asStringArray } from '../form-value.util';
import { atPrefixedHandleValidator, blueskyHandleValidator, ensureAtPrefix, ensureBlueskyHandle, normalizeBlueskyHandleControl, twitterHandleValidator, normalizeHandleControl } from '../podcast-form.util';

@Component({
  selector: 'app-edit-person-dialog',
  imports: [
    MatDialogModule,
    MatProgressSpinnerModule,
    MatButtonModule,
    ReactiveFormsModule,
    MatFormFieldModule,
    CdkTextareaAutosize,
    TextFieldModule,
    MatInputModule,
    MatCheckboxModule
  ],
  templateUrl: './edit-person-dialog.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './edit-person-dialog.component.sass'
})
export class EditPersonDialogComponent {
  personName: string | undefined;
  isLoading = signal(true);
  isInError = signal(false);
  form = signal<FormGroup<PersonForm> | undefined>(undefined);
  originalPerson: Person | undefined;
  personId: string | undefined;
  create: boolean;
  conflict: string | undefined;
  useFullNameForSorting = new FormControl(false, { nonNullable: true });
  /** True once the curator manually edits Sort name (stops live guess sync). */
  private sortNameManuallyEdited = false;
  private syncingSort = false;

  constructor(
    private auth: AuthServiceWrapper,
    private http: HttpClient,
    private dialogRef: MatDialogRef<EditPersonDialogComponent, any>,
    @Inject(MAT_DIALOG_DATA) public data: { personName: string | undefined, create: boolean | undefined },
    private dialog: MatDialog,
  ) {
    this.personName = data.personName;
    this.create = data.create || false;
  }

  ngOnInit() {
    this.isLoading.set(true);
    if (this.create) {
      this.originalPerson = { id: '', name: '' };
      const initialName = this.personName ?? '';
      const initialOrg = looksLikeOrganization(initialName);
      const initialGuess = initialOrg
        ? organizationSortName(initialName)
        : guessSortName(initialName);
      this.form.set(new FormGroup<PersonForm>({
        name: new FormControl(initialName, { nonNullable: true, validators: [Validators.required] }),
        sortName: new FormControl(initialGuess, { nonNullable: false }),
        aliases: new FormControl([], { nonNullable: false }),
        twitterHandle: new FormControl('', { nonNullable: false, validators: [atPrefixedHandleValidator(), twitterHandleValidator()] }),
        blueskyHandle: new FormControl('', { nonNullable: false, validators: [atPrefixedHandleValidator(), blueskyHandleValidator()] })
      }));
      this.useFullNameForSorting.setValue(initialOrg, { emitEvent: false });
      this.sortNameManuallyEdited = false;
      this.wireSortControls();
      this.applySortNameEnabledState(initialOrg);
      this.isLoading.set(false);
      return;
    }

    var token = firstValueFrom(this.auth.authService.getAccessTokenSilently({
      authorizationParams: {
        audience: `https://api.cultpodcasts.com/`,
        scope: 'curate'
      }
    }));
    token.then(_token => {
      let headers: HttpHeaders = new HttpHeaders();
      headers = headers.set("Authorization", "Bearer " + _token);
      const personEndpoint = new URL(`/person/${encodeURIComponent(this.personName!)}`, environment.api).toString();
      this.http.get<Person>(personEndpoint, { headers: headers })
        .subscribe({
          next: resp => {
            this.personId = resp.id;
            this.originalPerson = resp;
            const name = resp.name ?? '';
            const storedSort = resp.sortName?.trim() ?? '';
            const guess = guessSortName(name);
            const orgKey = organizationSortName(name);
            const persistedOrg = !!resp.isOrganization;
            const heuristicOrg =
              looksLikeOrganization(name) &&
              !!storedSort &&
              (storedSort === orgKey || storedSort === name.trim());
            const isOrg = persistedOrg || heuristicOrg;
            const displaySort = isOrg
              ? (storedSort || orgKey || guess)
              : (storedSort || guess);
            this.sortNameManuallyEdited =
              !isOrg && !!storedSort && storedSort !== guess;
            this.form.set(new FormGroup<PersonForm>({
              name: new FormControl(name, { nonNullable: true, validators: [Validators.required] }),
              sortName: new FormControl(displaySort, { nonNullable: false }),
              aliases: new FormControl(resp.aliases, { nonNullable: false }),
              twitterHandle: new FormControl(ensureAtPrefix(resp.twitterHandle), { nonNullable: false, validators: [atPrefixedHandleValidator(), twitterHandleValidator()] }),
              blueskyHandle: new FormControl(ensureBlueskyHandle(resp.blueskyHandle), { nonNullable: false, validators: [atPrefixedHandleValidator(), blueskyHandleValidator()] })
            }));
            this.useFullNameForSorting.setValue(isOrg, { emitEvent: false });
            this.wireSortControls();
            this.applySortNameEnabledState(isOrg);
            this.isLoading.set(false);
          },
          error: e => {
            this.isLoading.set(false);
            this.isInError.set(true);
          }
        });
    }).catch(x => {
      this.isLoading.set(false);
      this.isInError.set(true);
    });
  }

  private applySortNameEnabledState(organization: boolean) {
    const form = this.form();
    if (!form) {
      return;
    }
    if (organization) {
      form.controls.sortName.disable({ emitEvent: false });
    } else {
      form.controls.sortName.enable({ emitEvent: false });
    }
  }

  private wireSortControls() {
    this.useFullNameForSorting.valueChanges.subscribe(checked => {
      const form = this.form();
      if (!form || this.syncingSort) {
        return;
      }
      this.syncingSort = true;
      this.sortNameManuallyEdited = false;
      if (checked) {
        form.controls.sortName.setValue(organizationSortName(form.controls.name.value));
      } else {
        form.controls.sortName.setValue(deriveSortKeyFromName(form.controls.name.value));
      }
      this.applySortNameEnabledState(!!checked);
      this.syncingSort = false;
    });

    this.form()?.controls.name.valueChanges.subscribe(name => {
      const form = this.form();
      if (!form || this.syncingSort) {
        return;
      }
      if (this.useFullNameForSorting.value) {
        this.syncingSort = true;
        form.controls.sortName.setValue(organizationSortName(name));
        this.syncingSort = false;
        return;
      }
      if (!this.sortNameManuallyEdited) {
        this.syncingSort = true;
        const guess = guessSortName(name);
        form.controls.sortName.setValue(guess);
        const orgGuess = looksLikeOrganization(name);
        if (this.useFullNameForSorting.value !== orgGuess) {
          this.useFullNameForSorting.setValue(orgGuess, { emitEvent: false });
          this.applySortNameEnabledState(orgGuess);
          if (orgGuess) {
            form.controls.sortName.setValue(organizationSortName(name));
          }
        }
        this.syncingSort = false;
      }
    });

    this.form()?.controls.sortName.valueChanges.subscribe(sortName => {
      const form = this.form();
      if (!form || this.syncingSort || this.useFullNameForSorting.value) {
        return;
      }
      this.sortNameManuallyEdited = true;
      const name = form.controls.name.value?.trim() ?? '';
      const trimmedSort = sortName?.trim() ?? '';
      const orgKey = stripLeadingThe(name);
      const isOrg = !!trimmedSort && (trimmedSort === orgKey || trimmedSort === name);
      if (this.useFullNameForSorting.value !== isOrg) {
        this.syncingSort = true;
        this.useFullNameForSorting.setValue(isOrg);
        this.applySortNameEnabledState(isOrg);
        this.syncingSort = false;
      }
    });
  }

  get sortsAsHint(): string {
    const form = this.form();
    if (!form) {
      return '';
    }
    const name = form.controls.name.value;
    const sortName = form.controls.sortName.value;
    return getEffectiveSortKey({ name, sortName }) || guessSortName(name) || '—';
  }

  close() {
    if (this.conflict) {
      this.dialogRef.close({ conflict: this.conflict });
    } else {
      this.dialogRef.close({ closed: true });
    }
  }

  searchTerm(): string {
    return (this.form()?.controls.name.value ?? this.personName ?? '').trim();
  }

  searchX() {
    const q = this.searchTerm();
    if (!q) {
      return;
    }
    window.open(`https://x.com/search?q=${encodeURIComponent(q)}&f=user`, '_blank', 'noopener');
  }

  searchBluesky() {
    const q = this.searchTerm();
    if (!q) {
      return;
    }
    window.open(`https://bsky.app/search?q=${encodeURIComponent(q)}`, '_blank', 'noopener');
  }

  normalizeTwitterHandle() {
    const control = this.form()?.controls.twitterHandle;
    if (control) {
      normalizeHandleControl(control);
    }
  }

  normalizeBlueskyHandle() {
    const control = this.form()?.controls.blueskyHandle;
    if (control) {
      normalizeBlueskyHandleControl(control);
    }
  }

  onSubmit() {
    const form = this.form();
    if (!form?.valid) {
      return;
    }

    const name = asEmptyString(form.controls.name.value);
    const isOrganization = this.useFullNameForSorting.value;
    const persistedSort = sortNameForPersist(
      name,
      form.controls.sortName.value,
      isOrganization
    );
    const update: Person = {
      id: this.personId ?? '',
      name,
      sortName: persistedSort ?? '',
      isOrganization,
      aliases: asStringArray(form.controls.aliases.value),
      twitterHandle: asEmptyString(form.controls.twitterHandle.value),
      blueskyHandle: asEmptyString(form.controls.blueskyHandle.value)
    };

    const changes = this.getChanges(this.originalPerson!, update);
    if (Object.keys(changes).length == 0) {
      this.dialogRef.close({ noChange: true });
    } else {
      this.send(this.personId!, changes);
    }
  }

  isSameA(a: string[] | null | undefined, b: string[] | null | undefined): boolean {
    if (!a && !b) {
      return true;
    }
    if (!a && b?.length == 0) {
      return true;
    }
    if (a?.length == 0 && !b) {
      return true;
    }
    return JSON.stringify(a) == JSON.stringify(b);
  }

  isSame(a: string | null | undefined, b: string | null | undefined): boolean {
    if (!a && !b) {
      return true;
    }
    if ((a === '' || a == null) && (b === '' || b == null)) {
      return true;
    }
    return JSON.stringify(a) == JSON.stringify(b);
  }

  isSameBool(a: boolean | null | undefined, b: boolean | null | undefined): boolean {
    return !!a === !!b;
  }

  getChanges(prev: Person, now: Person): Partial<Person> & { name?: string } {
    if (this.create) {
      return {
        name: now.name,
        sortName: now.sortName || null,
        isOrganization: !!now.isOrganization,
        aliases: now.aliases,
        twitterHandle: now.twitterHandle,
        blueskyHandle: now.blueskyHandle
      };
    }

    const changes: Partial<Person> = {};
    if (!this.isSame(prev.sortName, now.sortName)) changes.sortName = now.sortName ?? '';
    if (!this.isSameBool(prev.isOrganization, now.isOrganization)) {
      changes.isOrganization = !!now.isOrganization;
    }
    if (!this.isSameA(prev.aliases, now.aliases)) changes.aliases = now.aliases;
    if (!this.isSame(prev.twitterHandle, now.twitterHandle)) changes.twitterHandle = now.twitterHandle ?? '';
    if (!this.isSame(prev.blueskyHandle, now.blueskyHandle)) changes.blueskyHandle = now.blueskyHandle ?? '';
    return changes;
  }

  send(id: string, changes: Partial<Person>) {
    const payload = changes as Person;
    const dialogRef = this.dialog.open(EditPersonSendComponent, { disableClose: true, autoFocus: true, data: { create: this.create } });
    dialogRef.componentInstance.submit(id, payload, this.create);
    dialogRef.afterClosed().subscribe(async result => {
      if (result?.updated) {
        this.dialogRef.close({
          updated: true,
          personName: result.personName ?? changes.name,
          person: result.person
        });
      } else if (result?.conflict) {
        this.conflict = result.conflict;
      }
    });
  }
}
