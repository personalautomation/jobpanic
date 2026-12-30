// The addresses in a text the user wrote (a note), to be shown as links. Pure.

/** The text in pieces, in order; one with `href` is an address. Only web pages and the extension's own ones. */
export function textLinks(text: string, pageUrl: (path: string) => string): { text: string; href?: string }[] {
  return text.split(/((?:https?|chrome-extension):\/\/[^\s<>"«»]+)/).flatMap((piece, i) => {
    if (i % 2 === 0) return piece ? [{ text: piece }] : [];
    // The punctuation after an address is the sentence's; a closing bracket is the address's when it opened there.
    let url = piece.replace(/[.,;:!?…'’”\]]+$/, '');
    while (url.endsWith(')') && url.split(')').length > url.split('(').length) url = url.slice(0, -1).replace(/[.,;:!?…'’”\]]+$/, '');
    // The extension's own page by its path: on the phone it is at another address.
    const own = /^chrome-extension:\/\/[^/]+(\/(?:vacancy|dashboard)\.html.*)$/.exec(url)?.[1];
    const rest = piece.slice(url.length);
    return [{ text: url, ...((own || url.startsWith('http')) && { href: own ? pageUrl(own) : url }) }, ...(rest ? [{ text: rest }] : [])];
  });
}
