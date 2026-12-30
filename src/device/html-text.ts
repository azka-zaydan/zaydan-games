/** The text of a piece of HTML, without scripts and styles, spaces collapsed. Nothing in it runs. */
export function htmlToText(html: string): string {
  // A parsed document is not shown anywhere: its scripts do not run and its images are not fetched.
  const { body } = new DOMParser().parseFromString(html, 'text/html');
  for (const element of body.querySelectorAll('script, style')) element.remove();
  // Lines and blocks are apart on a page, so their texts must not run together.
  for (const element of body.querySelectorAll('br, p, div, li, td, th')) {
    element.before(' ');
    element.after(' ');
  }
  return (body.textContent ?? '').replace(/\s+/g, ' ').trim();
}
