import { ChangeDetectionStrategy, Component, input, model, output } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { MatButtonModule } from "@angular/material/button";
import { MatFormFieldModule } from "@angular/material/form-field";
import { MatIconModule } from "@angular/material/icon";
import { MatInputModule } from "@angular/material/input";
import { MatTabsModule } from "@angular/material/tabs";
import { PlaylistIdHistoryEntry } from "../catalogue-parent.interface";
import { NewsOrganisationEditModel } from "../catalogue-parent-edit";
import { CatalogueParentEditor } from "../catalogue-parent-editor";
import { CatalogueParentFieldsComponent } from "../catalogue-parent-fields/catalogue-parent-fields.component";
import { YouTubeIndexingHints } from "../youtube-indexing-hints.interface";

/** One edit of an additional YouTube channel row: the row index and the new text. */
export interface AdditionalYouTubeChannelEdit {
  index: number;
  value: string;
}

/**
 * The tabbed news outlet form (Details with additional YouTube channels, Flags, Subjects, Social, Meta, Regexs),
 * without a dialog around it. The Edit News Outlet dialog hosts it today, and the staged Add dialog can host it for a
 * new news organisation. The text fields edit the passed `model` in place. The host owns the model, validates and
 * saves it, and handles the additional channel rows (which replace the model), so it gets an event for each edit.
 */
@Component({
  selector: "app-news-organisation-edit-form",
  imports: [
    FormsModule,
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatTabsModule,
    CatalogueParentFieldsComponent
  ],
  templateUrl: "./news-organisation-edit-form.component.html",
  styleUrl: "../catalogue-parent-edit-form.sass",
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class NewsOrganisationEditFormComponent {
  readonly model = input.required<NewsOrganisationEditModel>();
  readonly editor = input.required<CatalogueParentEditor>();
  /** "News Outlet". */
  readonly label = input.required<string>();
  /** Two-way: the host switches tabs to show the error that blocked a save. */
  readonly selectedTabIndex = model(0);
  readonly playlistHistory = input<PlaylistIdHistoryEntry[]>([]);
  readonly indexingHints = input<YouTubeIndexingHints | null>(null);
  readonly clearingIndexingHints = input(false);
  readonly appleIdInvalid = input(false);
  readonly publicationDelayInvalid = input(false);
  readonly minimumDurationInvalid = input(false);
  /** Why the additional YouTube channel rows cannot be saved (Details tab), or null. */
  readonly additionalChannelsError = input<string | null>(null);
  /** Bold underline on the Meta tab when a stored default language was detected. */
  readonly highlightDefaultLanguage = input(false);
  /** A social handle cannot be saved: the Social tab is highlighted (Save is disabled in the dialog). */
  readonly socialInvalid = input(false);

  readonly appleIdEdited = output<void>();
  readonly publicationDelayEdited = output<void>();
  readonly minimumDurationEdited = output<void>();
  readonly forceFullWalk = output<void>();
  readonly addChannel = output<void>();
  readonly removeChannel = output<number>();
  readonly channelEdited = output<AdditionalYouTubeChannelEdit>();
  readonly playlistEdited = output<AdditionalYouTubeChannelEdit>();
  /** The form was submitted from the keyboard (Enter in a field). */
  readonly submitted = output<void>();
}
