// Where a click on the icon shows the dashboard instead of the panel.

/** A new tab, of Chrome or another browser on it. A tab on its way to a page has that page's address (`pendingUrl`). */
export const isEmptyTab = ({ url = '', pendingUrl }: { url?: string; pendingUrl?: string }): boolean =>
  /^(?:|about:(?:blank|newtab)|chrome-search:\/\/local-ntp\/.*|(?!https?:)[a-z]+:\/\/(?:newtab|new-tab-page|new-tab-page-third-party|startpage|startpageshared)\/?)$/.test(pendingUrl || url);
