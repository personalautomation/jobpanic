// The extension's pages also run as a website on the phone (docs/mobile.md, web/vite.config.ts). There the laptop's own
// things (Word, Explorer, Claude for Windows, forms filled in a tab) are not offered, and some have a phone's way instead.
export const ON_PHONE: boolean = import.meta.env.JOBPANIC_WEB === true;
