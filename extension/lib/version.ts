// Which code runs here. Written after the build (wxt.config.ts stamp): into each page as <meta>, into background.js in
// place of the placeholders below. Never baked in by the bundler: a page whose code did not
// change then keeps its files byte for byte, and "⟳ Update" is offered only where the code changed (lib/BuildBadge.tsx).
const meta = (name: string) => (typeof document === 'undefined' ? undefined : document.querySelector<HTMLMetaElement>(`meta[name="${name}"]`)?.content);

/** The build's time, for the logs and the badge. */
export const BUILD_ID: string = meta('jobpanic-built') ?? '__JOBPANIC_BUILT__';
/** This code's hash: of the page (its HTML names every file it loads by content hash), or of background.js with the manifest. */
export const CODE: string = meta('jobpanic-code') ?? '__JOBPANIC_CODE__';
/** The background's hash in the build this page came from: the engine's messages need that background. */
export const BACKGROUND: string = meta('jobpanic-background') ?? CODE;
