import { describe, expect, it } from 'vitest';
import { EN_WORDS } from '../../packages/ui/src/messages-en.js';
import { KO_WORDS } from '../../packages/ui/src/messages-ko.js';

// V-175 U1 (docs/plans/viz-v175-boolean-sources-contract.md), V175-W1: the refusal names what can
// be combined now, and no longer that groups cannot.

describe('V175-A11 the sentence of a refused boolean, in U1', () => {
  it('names the line and the group of these in both languages', () => {
    const key = 'refusal.booleanUnsupported';
    expect(EN_WORDS[key]).toMatch(/\bline\b.*a group of these/u);
    expect(KO_WORDS[key]).toMatch(/ 선, .*그룹/u);
  });
});
