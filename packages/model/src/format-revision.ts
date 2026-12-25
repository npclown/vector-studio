import type { DocumentV8 } from './types.js';

// V-121 contract (docs/plans/viz-v121-newer-documents-contract.md), F1 to F4: the format revision
// counts the additions to schema v8, so that a build which meets a document from a later build
// can say so and keep it, where it used to call the document damaged.

/**
 * The highest format revision this build reads (V121-F1). Revision 1 is everything the readers
 * accepted when V-121 merged. A change after which a document can be written that the main
 * before it would refuse (a new key, a new value, a wider range, a new node type) raises this by
 * one and adds its entry to `REVISION_RULES`, in the same change (V121-F4).
 */
export const FORMAT_REVISION = 1;

/** One addition to the format: its revision, its plan item, and whether a document uses it. */
export type RevisionRule = Readonly<{
  revision: number;
  item: string;
  /**
   * Whether the serializer writes the addition for this document, so a default that is left out
   * does not count. It runs at every save, and also on the clipboard's holder, which has no
   * pages of its own (an empty list).
   */
  uses(document: DocumentV8): boolean;
}>;

/** V121-F4: one entry per revision above 1, in order. Empty while `FORMAT_REVISION` is 1. */
export const REVISION_RULES: readonly RevisionRule[] = [];

/** V121-F2: the lowest revision a reader needs for `document`; 1 when it uses no addition. */
export function requiredRevision(
  document: DocumentV8,
  rules: readonly RevisionRule[] = REVISION_RULES,
): number {
  let revision = 1;
  for (const rule of rules) {
    if (rule.revision > revision && rule.uses(document)) revision = rule.revision;
  }
  return revision;
}
