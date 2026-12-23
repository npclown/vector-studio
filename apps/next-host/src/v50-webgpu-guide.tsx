import type { WebGpuUnavailableError } from '@vector-studio/webgpu-host';
import { useEffect, useRef, useState } from 'react';
import { webGpuGuide } from './v50-webgpu-guide-model';

// V-50 contract (docs/plans/viz-v50-webgpu-guide-contract.md): the panel the studio shows over the
// canvas cell while WebGPU is unavailable.

/** How long the button says that it copied. */
const COPIED_MS = 2_000;

/** The settings address, selected by a click, and the button that copies it. */
function SettingsAddress({ address }: { address: string }) {
  const text = useRef<HTMLElement>(null);
  const [result, setResult] = useState<'copied' | 'refused' | null>(null);
  useEffect(() => {
    if (result !== 'copied') return;
    const timer = setTimeout(() => setResult(null), COPIED_MS);
    return () => clearTimeout(timer);
  }, [result]);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(address);
      setResult('copied');
    } catch {
      if (text.current !== null) window.getSelection()?.selectAllChildren(text.current);
      setResult('refused');
    }
  };
  const keys = navigator.userAgent.includes('Macintosh') ? '⌘C' : 'Ctrl+C';
  const said = result === 'copied' ? 'Copied' : result === 'refused' ? `Press ${keys}` : '';
  return (
    <span className="vs-guide-address">
      <code ref={text} data-testid="webgpu-guide-address">
        {address}
      </code>
      <button type="button" data-testid="webgpu-guide-copy" onClick={() => void copy()}>
        {said === '' ? 'Copy address' : said}
      </button>
      {/* A live region inside a button is not announced, so the result is repeated here. */}
      <span role="status" className="vs-guide-said">
        {said}
      </span>
    </span>
  );
}

export function WebGpuGuidePanel({ error }: { error: WebGpuUnavailableError }) {
  const { code, message } = error.diagnostic;
  const { title, text, setting } = webGpuGuide(code, navigator);
  return (
    <section
      className="vs-guide"
      data-testid="webgpu-guide"
      aria-label={title}
      // A file dropped here must not replace the page, as the canvas below would have taken it.
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => event.preventDefault()}
    >
      <div className="vs-guide-card">
        <div role="alert">
          <h2>{title}</h2>
          <p>{text}</p>
        </div>
        {setting === null ? null : (
          <>
            <ol>
              <li>
                Copy this address and paste it into the address bar of a new tab. Browsers do not
                let a page open it for you.
                <SettingsAddress address={setting.address} />
              </li>
              <li>{setting.action}</li>
              <li>Save your work, restart the browser, then open this page again.</li>
            </ol>
            <p>
              Already on? Update the graphics driver, or open this page in another browser such as
              Chrome or Edge.
            </p>
          </>
        )}
        <p className="vs-guide-detail">
          {code}: {message}
        </p>
      </div>
    </section>
  );
}
