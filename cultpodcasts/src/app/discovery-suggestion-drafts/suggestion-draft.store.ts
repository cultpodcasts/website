import { Injectable, signal } from '@angular/core';
import { DiscoverySubjectSuggestionInput } from '../discovery-submit.interface';

/** What is in a result's form fields and has not been added yet. */
export interface TypedSuggestion {
  subject: string;
  reason: string;
  matchedTerms: string;
}

const EMPTY: TypedSuggestion = { subject: '', reason: '', matchedTerms: '' };

/**
 * Subject suggestions drafted on /discovery before Save (website #822). Held by the page, not the card, so they
 * survive filter changes and a refused Save. The Api owns the size limits and answers 400 with its message.
 */
@Injectable()
export class SuggestionDraftStore {
  private readonly added = signal<Record<string, DiscoverySubjectSuggestionInput[]>>({});
  private readonly typed = signal<Record<string, TypedSuggestion>>({});

  addedFor(resultId: string): DiscoverySubjectSuggestionInput[] {
    return this.added()[resultId] ?? [];
  }

  typedFor(resultId: string): TypedSuggestion {
    return this.typed()[resultId] ?? EMPTY;
  }

  type(resultId: string, field: keyof TypedSuggestion, value: string): void {
    this.typed.update(all => ({ ...all, [resultId]: { ...(all[resultId] ?? EMPTY), [field]: value } }));
  }

  /** False when the subject or reason is blank; the typed text stays. */
  add(resultId: string): boolean {
    const typed = this.typedFor(resultId);
    const subject = typed.subject.trim();
    const reason = typed.reason.trim();
    if (!subject || !reason) {
      return false;
    }
    const matchedTerms = typed.matchedTerms.split(',').map(term => term.trim()).filter(term => !!term);
    this.added.update(all => ({ ...all, [resultId]: [...(all[resultId] ?? []), { resultId, subject, reason, matchedTerms }] }));
    this.typed.update(all => ({ ...all, [resultId]: EMPTY }));
    return true;
  }

  remove(resultId: string, index: number): void {
    this.added.update(all => ({ ...all, [resultId]: (all[resultId] ?? []).filter((_, i) => i !== index) }));
  }

  payload(resultIds: readonly string[]): DiscoverySubjectSuggestionInput[] {
    return resultIds.flatMap(id => this.addedFor(id));
  }

  /** Results with text typed into the form but not added: Save will not send it. */
  unaddedCount(resultIds: readonly string[]): number {
    return resultIds.filter(id => Object.values(this.typedFor(id)).some(value => !!value.trim())).length;
  }

  clear(): void {
    this.added.set({});
    this.typed.set({});
  }
}
