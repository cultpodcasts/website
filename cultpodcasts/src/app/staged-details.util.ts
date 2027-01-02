import type { StagedSubmissionDto } from '@cultpodcasts/contracts';
import { languageLabel } from './languages';
import { serviceLabelForUrl } from './service-catalog';
import type { StagedSubmissionChoices } from './staged-submission.interface';

/** What a pending row and the Add dialog show about a staged item, from what the item already carries (#954, #956). */

const RELEASE_DATE = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

function youTubeVideoId(value: string): string | null {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase().replace(/^(www|m|music)\./, '');
  let id: string | null | undefined;
  if (host === 'youtu.be') {
    id = url.pathname.split('/')[1];
  } else if (host === 'youtube.com') {
    const [, first, second] = url.pathname.split('/');
    id = first === 'watch' ? url.searchParams.get('v') : ['shorts', 'live', 'embed'].includes(first) ? second : null;
  }
  return id && /^[\w-]+$/.test(id) ? id : null;
}

/** The item's own image, else the still of the first YouTube link it covers, else none. */
export function stagedThumbnail(item: StagedSubmissionDto): string | null {
  if (item.scraped.image) {
    return item.scraped.image;
  }
  for (const url of [item.submittedUrl, ...(item.normalisedUrls ?? [])]) {
    const id = youTubeVideoId(url);
    if (id) {
      return `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
    }
  }
  return null;
}

export function stagedParentName(item: StagedSubmissionDto): string | null {
  return item.proposedParent?.name?.trim() || item.owner?.title?.trim() || null;
}

/** Release date, duration and the explicit marker, each only when known. */
export function stagedFacts(item: StagedSubmissionDto): string[] {
  const { release, duration, explicit } = item.scraped;
  const facts: string[] = [];
  if (release) {
    const date = new Date(release);
    facts.push(`Released ${Number.isNaN(date.getTime()) ? release : RELEASE_DATE.format(date)}`);
  }
  if (duration) {
    facts.push(`Duration ${duration.replace(/(:\d{2})\.\d+$/, '$1')}`);
  }
  if (explicit) {
    facts.push('Explicit');
  }
  return facts;
}

/** A labelled link for every URL the item covers, when there is more than the submitted one. */
export function stagedLinks(item: StagedSubmissionDto): { url: string; label: string }[] {
  const urls = [...new Set(item.normalisedUrls ?? [])];
  return urls.length > 1 ? urls.map(url => ({ url, label: serviceLabelForUrl(url) })) : [];
}

export function savedChoiceLines(choices: StagedSubmissionChoices | null | undefined): string[] {
  const lines: string[] = [];
  if (choices?.removeSubjects?.length) {
    lines.push(`remove subjects ${choices.removeSubjects.join(', ')}`);
  }
  if (choices?.addSubjects?.length) {
    lines.push(`add subjects ${choices.addSubjects.join(', ')}`);
  }
  if (choices?.searchTerms?.length) {
    lines.push(`add search terms ${choices.searchTerms.join(', ')}`);
  }
  if (choices?.language) {
    lines.push(`language ${languageLabel(choices.language, 'en')}`);
  }
  if (choices?.keepAsPodcast) {
    lines.push('keep as a podcast episode');
  }
  return lines;
}
