import type { StagedSubmissionChoices } from './staged-submission.interface';

export type StagedListChoice = 'addSubjects' | 'removeSubjects' | 'searchTerms';

const same = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: 'accent' }) === 0;

export function isChosen(choices: StagedSubmissionChoices | null | undefined, list: StagedListChoice, value: string): boolean {
  return (choices?.[list] ?? []).some(entry => same(entry, value));
}

export function hasChoices(choices: StagedSubmissionChoices | null | undefined): boolean {
  return !!choices && (!!choices.keepAsPodcast || !!choices.language || !!choices.addSubjects?.length
    || !!choices.removeSubjects?.length || !!choices.searchTerms?.length);
}

/** The whole set to save: empty lists and unset values are left out, so clearing the last choice sends `{}`. */
function wholeSet(choices: StagedSubmissionChoices): StagedSubmissionChoices {
  const set: StagedSubmissionChoices = {};
  if (choices.keepAsPodcast) {
    set.keepAsPodcast = true;
  }
  for (const list of ['addSubjects', 'removeSubjects', 'searchTerms'] as const) {
    if (choices[list]?.length) {
      set[list] = choices[list];
    }
  }
  if (choices.language) {
    set.language = choices.language;
  }
  return set;
}

/** Applies or undoes one value. A subject cannot be both added and removed, so choosing one drops the other. */
export function toggleChoice(
  choices: StagedSubmissionChoices | null | undefined,
  list: StagedListChoice,
  value: string
): StagedSubmissionChoices {
  const next: StagedSubmissionChoices = { ...choices };
  const current = next[list] ?? [];
  const without = (entries: string[]) => entries.filter(entry => !same(entry, value));
  next[list] = isChosen(choices, list, value) ? without(current) : [...current, value];
  if (list === 'addSubjects' && next.removeSubjects) {
    next.removeSubjects = without(next.removeSubjects);
  }
  if (list === 'removeSubjects' && next.addSubjects) {
    next.addSubjects = without(next.addSubjects);
  }
  return wholeSet(next);
}

export function toggleLanguage(
  choices: StagedSubmissionChoices | null | undefined,
  code: string
): StagedSubmissionChoices {
  return wholeSet({ ...choices, language: choices?.language === code ? undefined : code });
}

/**
 * The language to offer from the submitter's note, or null. An episode with no language is English, so English is not
 * offered; the podcast's language is never compared.
 */
export function offeredLanguage(noted: string | null | undefined): string | null {
  const code = (noted ?? '').trim().toLowerCase().split(/[-_]/)[0];
  return code && code !== 'en' && code !== 'eng' ? code : null;
}

/** Suggested search terms one at a time: a term is never sent with a comma in it. */
export function suggestedTerms(terms: string[] | null | undefined): string[] {
  const split = (terms ?? []).flatMap(term => term.split(',')).map(term => term.trim()).filter(Boolean);
  return split.filter((term, index) => split.findIndex(other => same(other, term)) === index);
}

export function choicesRefusalMessage(status: number, body: unknown): string {
  // The route's refusals are written `Message`; `message` covers a body that names it the usual way.
  const refusal = body as { Message?: unknown; message?: unknown } | null;
  const message = refusal?.Message ?? refusal?.message;
  switch (status) {
    case 400:
      return typeof message === 'string' && message ? message : 'That choice was refused.';
    case 403:
      return 'Only whoever may create this item can save choices.';
    case 404:
      return 'This item has expired or is no longer pending.';
    case 409:
      return 'This item is being added, or has already been added or discarded.';
    case 412:
    case 428:
      return 'The item had changed. It has been read again: try once more.';
    default:
      return 'The choice could not be saved. Try again.';
  }
}
