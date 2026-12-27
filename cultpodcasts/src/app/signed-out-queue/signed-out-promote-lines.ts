import { SignedOutPromotePreview } from './signed-out-queue.service';

const KINDS = { Episode: 'episode', TvShowEpisode: 'TV episode', Film: 'film', NewsReport: 'news report' } as const;
const PARENTS = { Podcast: 'podcast', TvShow: 'TV show', NewsOrganisation: 'news organisation', NewsShow: 'news show' } as const;
const QUESTIONS: Record<string, string> = { language: 'the language', identity: 'which item it belongs to' };

/** What "Promote to pending" would do, in words. A promote never adds a link to an existing item. */
export function promoteLines(preview: SignedOutPromotePreview): string[] {
  switch (preview.outcome) {
    case 'NewItem': {
      const kind = preview.contentKind ? KINDS[preview.contentKind] : 'item';
      const lines = [`Promote would add a new ${kind} for review${filedUnder(preview.parent)}.`];
      const questions = preview.needsAnswers.map(x => QUESTIONS[x] ?? x);
      if (questions.length > 0) {
        lines.push(`You will be asked ${questions.join(' and ')} when you add it.`);
      }
      return lines;
    }
    case 'AlreadyInCatalogue': {
      const { title, parentName } = preview.existing ?? {};
      const what = [title && `“${title}”`, parentName && `(${parentName})`].filter(Boolean).join(' ');
      return [
        `Already in the catalogue${what ? `: ${what}` : ''}. Promote adds nothing.`,
        ...(preview.submitWouldAddLink ? ['Submitting the link yourself would add it to that item; Promote does not.'] : [])
      ];
    }
    case 'AlreadyAwaitingReview':
      return ['Already pending review. Promote adds nothing.'];
    case 'Rejected':
      return [`Promote would refuse it${preview.message && preview.readable ? `: ${preview.message}` : '.'}`];
    default:
      return ['What Promote would do is not known.'];
  }
}

function filedUnder(parent: SignedOutPromotePreview['parent']): string {
  if (!parent) {
    return '';
  }
  const kind = PARENTS[parent.kind];
  switch (parent.mode) {
    case 'Existing':
      return parent.name ? ` under the ${kind} “${parent.name}”` : ` under an existing ${kind}`;
    case 'New':
      return parent.name ? `, with a new ${kind} “${parent.name}”` : `, with a new ${kind}`;
    default:
      return `; more than one ${kind} matches`;
  }
}
