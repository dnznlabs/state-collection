/* Every <script> in the built document must parse, alone and beside the others.

   The page's scripts share one global scope, so two that each parse can still collide: a `const` both
   declare throws when the second one runs, and the page renders and never works. Parsing all the bodies
   as one script finds that without running anything. */
import vm from 'node:vm';

/** The body of every <script>, in document order. */
export const scriptBodies = html => [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script\s*>/gi)].map(m => m[1]);

/** Throws unless every script parses on its own and all of them parse together. */
export function assertScriptsParse(html, label = 'bundle') {
  const bodies = scriptBodies(html);
  if (!bodies.length) throw new Error(`${label}: no <script> to parse, so nothing was checked`);
  const parse = (code, what) => {
    try { new vm.Script(code); } catch (e) { throw new Error(`${label}: ${what} does not parse: ${e.name}: ${e.message}`); }
  };
  bodies.forEach((b, i) => parse(b, `script ${i + 1} of ${bodies.length}`));
  parse(bodies.join('\n;\n'), `the ${bodies.length} scripts together`);
}
