import type { Page } from '@playwright/test';

export type FirstDrawDocument =
  'plain' | 'effect' | 'layer' | 'both' | 'effect-away' | 'layer-away';

export declare const AWAY: number;
export declare const FIRST_DRAW_DOCUMENTS: Readonly<Record<FirstDrawDocument, unknown>>;
export declare function openDocument(page: Page, name: FirstDrawDocument): Promise<void>;
export declare function storeDocument(page: Page, name: FirstDrawDocument): Promise<void>;
