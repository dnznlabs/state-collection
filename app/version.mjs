/* The page's version string: App's own constructor argument plus the marker.

   The marker is page text, not a version in the contract. `App.version` is a constructor argument,
   so it feeds the address of a salted deploy; deriving the page string from it keeps the version in
   one place, and the marker comes off by a re-upload instead of a redeploy. `v0.1` gives `0.1alpha`. */

/** Appended to the argument, and the one place the word is spelled for the page. */
export const MARKER = 'alpha';
const SHAPE = /^v?\d+\.\d+$/;

/** The page version for App's `version` argument, or null when there is none. Throws on an
    argument that is not `v<major>.<minor>`: a deploy whose version nobody has explained is a
    question for the deploy, not a string to ship. */
export function marked(arg) {
  if (arg == null || arg === '') return null;
  if (!SHAPE.test(arg)) {
    throw new Error(`build: App's version argument is ${JSON.stringify(arg)}, which is not v<major>.<minor>.\n`
      + `       The page version is that argument with one leading 'v' removed and '${MARKER}' appended.`);
  }
  return arg.replace(/^v/, '') + MARKER;
}
