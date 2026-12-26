import { ChangeDetectionStrategy, Component, input, model, output } from "@angular/core";
import { FormArray, FormsModule } from "@angular/forms";
import { MatButtonModule } from "@angular/material/button";
import { MatFormFieldModule } from "@angular/material/form-field";
import { MatIconModule } from "@angular/material/icon";
import { MatInputModule } from "@angular/material/input";
import { MatTabsModule } from "@angular/material/tabs";
import { PlaylistIdHistoryEntry } from "../catalogue-parent.interface";
import { CatalogueParentEditModel } from "../catalogue-parent-edit";
import { CatalogueParentEditor } from "../catalogue-parent-editor";
import { CatalogueParentFieldsComponent } from "../catalogue-parent-fields/catalogue-parent-fields.component";
import { openExternalUrl } from "../episode-form.util";
import { imdbTitleUrl, TrailerEditGroup, tmdbTvShowUrl, tvdbSeriesUrl } from "../playable-edit-form.util";
import { TrailersEditComponent } from "../trailers-edit/trailers-edit.component";
import { ExternalIdPasteDirective } from "../external-id-paste.directive";
import { YouTubeIndexingHints } from "../youtube-indexing-hints.interface";

/** The identity ids the Identity tab can clear. */
export type TvShowIdentityField = "imdbId" | "tvdbId" | "tmdbId";

/**
 * The tabbed TV show form (Details, Flags, Subjects, Social, Meta, Regexs, Identity, Trailers), without a dialog
 * around it. The Edit TV Show dialog hosts it today, and the staged Add dialog can host it for a new TV show. The
 * text fields edit the passed `model` in place. The host owns the model, validates and saves it, runs the identity
 * Look up, and clears an id (which replaces the model), so it gets an event for each of those.
 */
@Component({
  selector: "app-tv-show-edit-form",
  imports: [
    FormsModule,
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatTabsModule,
    CatalogueParentFieldsComponent,
    TrailersEditComponent,
    ExternalIdPasteDirective
  ],
  templateUrl: "./tv-show-edit-form.component.html",
  styleUrl: "../catalogue-parent-edit-form.sass",
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class TvShowEditFormComponent {
  readonly model = input.required<CatalogueParentEditModel>();
  readonly editor = input.required<CatalogueParentEditor>();
  /** "TV Show". */
  readonly label = input.required<string>();
  /** Two-way: the host switches tabs to show the error that blocked a save. */
  readonly selectedTabIndex = model(0);
  /** The show's trailers to keep, in display order, each with an editable title (the Trailers tab). */
  readonly trailers = input.required<FormArray<TrailerEditGroup>>();
  readonly playlistHistory = input<PlaylistIdHistoryEntry[]>([]);
  readonly indexingHints = input<YouTubeIndexingHints | null>(null);
  readonly clearingIndexingHints = input(false);
  readonly appleIdInvalid = input(false);
  readonly publicationDelayInvalid = input(false);
  readonly minimumDurationInvalid = input(false);
  readonly identityInvalid = input(false);
  /** The Look up button is disabled while a lookup or a save is running. */
  readonly lookupDisabled = input(false);
  readonly identityLookupMessage = input("");
  /** Bold underline on the Meta tab when a stored default language was detected. */
  readonly highlightDefaultLanguage = input(false);
  /** A social handle cannot be saved: the Social tab is highlighted (Save is disabled in the dialog). */
  readonly socialInvalid = input(false);

  readonly appleIdEdited = output<void>();
  readonly publicationDelayEdited = output<void>();
  readonly minimumDurationEdited = output<void>();
  readonly identityEdited = output<void>();
  readonly identityCleared = output<TvShowIdentityField>();
  readonly lookUpIdentity = output<void>();
  readonly forceFullWalk = output<void>();
  /** The form was submitted from the keyboard (Enter in a field). */
  readonly submitted = output<void>();

  protected readonly openExternalUrl = openExternalUrl;
  protected readonly imdbUrl = imdbTitleUrl;
  protected readonly tvdbUrl = tvdbSeriesUrl;
  protected readonly tmdbUrl = tmdbTvShowUrl;
}
