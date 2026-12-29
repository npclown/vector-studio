import { UiLocaleProvider } from '@vector-studio/ui';
import type { ReactNode } from 'react';
import { useShownPreferences } from './v162-preferences';

/** V162-S3: the language of the package's panels, in the studio and in the M8 layout. */
export function PageLocale({ children }: Readonly<{ children: ReactNode }>) {
  return <UiLocaleProvider locale={useShownPreferences().locale}>{children}</UiLocaleProvider>;
}
