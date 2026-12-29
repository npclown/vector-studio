import type { ReactNode } from 'react';
import { FIRST_PAINT } from '../src/v162-first-paint';

export const metadata = { title: 'Vector Studio P5 editor' };

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    // The script below sets a style on this element before React reads it.
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: FIRST_PAINT }} />
      </head>
      <body style={{ margin: 0, fontFamily: 'system-ui, sans-serif' }}>{children}</body>
    </html>
  );
}
