import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { DiscoveryPodcast } from '../discovery-result.interface';
import { DiscoverySubmitterItem } from '../discovery-submitter-item.interface';
import { languageLabel } from '../languages';

/** The notes shown here: a Discovery result's, or a staged item's, which also has a submission note and suggestions. */
export type SubmitterNotesView = Omit<DiscoverySubmitterItem, 'resultId'> & {
  submissionNote?: string | null;
  subjectSuggestions?: { subject: string; reason?: string | null }[] | null;
};

/** #900: one result's matched-podcast language, and what the submitter said about it. Read-only. */
@Component({
  selector: 'app-discovery-submitter-notes',
  templateUrl: './discovery-submitter-notes.component.html',
  styleUrl: './discovery-submitter-notes.component.sass',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DiscoverySubmitterNotesComponent {
  readonly notes = input<SubmitterNotesView | null | undefined>();
  readonly podcasts = input<DiscoveryPodcast[] | null | undefined>();

  protected readonly podcastLanguages = computed(() => {
    const podcasts = this.podcasts() ?? [];
    return podcasts.filter(p => !!p.language).map(p => ({
      name: podcasts.length > 1 ? p.name : null,
      language: languageLabel(p.language!, 'en'),
    }));
  });

  protected language(code: string): string {
    return languageLabel(code, 'en');
  }
}
