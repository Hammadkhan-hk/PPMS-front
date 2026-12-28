// Every text on screen, and every message from the database, has an Urdu and a Sindhi version.
import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const ts = createRequire(import.meta.url)('typescript');
const out = join(await mkdtemp(join(tmpdir(), 'ppms-languages-')), 'languages.mjs');
await build({
  stdin: { contents: "export * from './src/lib/i18n'; export { default as ur } from './src/lib/i18n/ur'; export { default as sd } from './src/lib/i18n/sd'; export * from './src/lib/utils'; export { roleName, menu } from './src/lib/api/permissions'; export { expenseGroups, expenseHints } from './src/lib/api/cash';", resolveDir: process.cwd(), loader: 'ts' },
  bundle: true, platform: 'node', format: 'esm', outfile: out, external: ['react'], logLevel: 'silent',
  banner: { js: `import { createRequire as r } from 'node:module'; const require = r(${JSON.stringify(import.meta.url)});` },
}).catch((e) => { throw e; });
const source = (await readFile(out, 'utf8')).replace(/from "react"/g, `from ${JSON.stringify(import.meta.resolve('react'))}`);
await import('node:fs/promises').then((fs) => fs.writeFile(out, source));
const app = await import(pathToFileURL(out));

// 1. Texts written as t('...') or tx('...') anywhere in the app.
const texts = new Map();
const add = (text, place) => /[A-Za-z]/.test(text) && texts.set(text, place);
for (const file of (await readdir('src', { recursive: true })).filter((f) => /\.tsx?$/.test(f) && !/i18n[\\/]/.test(f))) {
  const tree = ts.createSourceFile(file, await readFile(join('src', file), 'utf8'), ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const literal = (node) => {
    if (ts.isStringLiteral(node)) add(node.text, file);
    else if (ts.isConditionalExpression(node)) { literal(node.whenTrue); literal(node.whenFalse); }
    else if (ts.isParenthesizedExpression(node)) literal(node.expression);
    else if (ts.isBinaryExpression(node) && node.operatorToken.kind !== ts.SyntaxKind.PlusToken) { literal(node.left); literal(node.right); }
  };
  (function visit(node) {
    if (ts.isCallExpression(node) && ['t', 'tx'].includes(node.expression.getText(tree)) && node.arguments[0]) literal(node.arguments[0]);
    // The first text given to a form field, and the texts of the cards.
    if (ts.isCallExpression(node) && ['field', 'select', 'fixed', 'accountField'].includes(node.expression.getText(tree)) && node.arguments[0]) literal(node.arguments[0]);
    if (ts.isPropertyAssignment(node) && ['label', 'note'].includes(node.name.getText(tree)) && file.endsWith('x')) literal(node.initializer);
    // Shared parts translate the labels they are given.
    if (ts.isJsxAttribute(node) && ['title', 'label', 'placeholder', 'empty', 'note', 'submitLabel'].includes(node.name.getText(tree)) && node.initializer && ts.isStringLiteral(node.initializer)) add(node.initializer.text, file);
    if (ts.isJsxAttribute(node) && ['headers', 'names'].includes(node.name.getText(tree)) && node.initializer?.expression) (function list(n) { if (ts.isStringLiteral(n)) add(n.text, file); ts.forEachChild(n, list); })(node.initializer.expression);
    ts.forEachChild(node, visit);
  })(tree);
}
assert(texts.size > 450, 'The texts of the app were not found');

// 2. Messages the database and the account function send. Their values are % or %s there.
const sql = (await Promise.all((await readdir('supabase/migrations')).map((f) => readFile('supabase/migrations/' + f, 'utf8')))).join('\n');
for (const [, message] of sql.replace(/--.*$/gm, '').matchAll(/(?:raise exception|format\(|fail\()\s*'((?:[^']|'')+)'/gi)) {
  let place = 0;
  if (/^[A-Z].*\.$/.test(message)) add(message.replaceAll("''", "'").replace(/%s?/g, () => `{${place++}}`), 'supabase/migrations');
}
// private.need(condition, 'message')
for (const [, message] of sql.replace(/--.*$/gm, '').matchAll(/private\.need\([^;]*?,\s*'([A-Z](?:[^']|'')+\.)'\)\s*;/g)) add(message.replaceAll("''", "'"), 'supabase/migrations');
for (const [, message] of (await readFile('supabase/functions/manage-user/index.ts', 'utf8')).matchAll(/(?:problem|fail|error|reply|message)\w*\(?[:=]?\s*'([A-Z][^']+\.)'/gi)) add(message, 'manage-user');

// 3. Texts put together from parts.
for (const kind of ['organization', 'site', 'user', 'product', 'customer', 'account', 'facility', 'nozzle']) for (const verb of ['Add ', 'Edit ']) add(verb + kind, 'RecordDialog');
for (const word of ['entry', 'reading', 'nozzle', 'day', 'expense', 'rent bill', 'pack']) for (const form of [word, word === 'entry' ? 'entries' : word + 's']) add('{0} ' + form, 'plural');
for (const [, label] of (await readFile('src/lib/api/cash.ts', 'utf8')).matchAll(/label: '([^']+)'/g)) add(label, 'cash.ts');
for (const text of [...app.expenseGroups.flatMap((group) => [group.name, ...group.types]), ...Object.values(app.expenseHints)]) add(text, 'cash.ts');
for (const verb of ['Added', 'Edited', 'Deleted', 'Voided', 'Turned on', 'Turned off', 'Closed', 'Reopened', 'Approved', 'Declined']) add(verb + ' {0}', 'change history');

const places = (text) => [...text.matchAll(/\{\d\}/g)].map(String).sort().join();
for (const code of ['ur', 'sd']) {
  const missing = [...texts].filter(([text]) => !app[code][text]).map(([text, place]) => `${place}: ${text}`);
  assert.deepEqual(missing, [], `Add these to src/lib/i18n/${code}.ts`);
  for (const [text, words] of Object.entries(app[code])) {
    assert.equal(places(words), places(text), `${code}: the values of "${text}"`);
    assert.doesNotMatch(words, /[\u2014\u2192]/, text);
  }
}
assert.deepEqual(Object.keys(app.ur), Object.keys(app.sd));
// Letters that belong to the other language are a sign of a text in the wrong file.
for (const [text, words] of Object.entries(app.ur)) if (text !== 'Sindhi') assert.doesNotMatch(words, /[ڪڏڀڄڃڱڳڻٿٺڊڌ]/, 'Sindhi letter in Urdu: ' + words);
for (const [text, words] of Object.entries(app.sd)) assert.doesNotMatch(words, /[ےۓٹڈں۔]/, 'Urdu letter in Sindhi: ' + words);

// How texts are filled in.
globalThis.document = { documentElement: {} };
assert.equal(app.t('Saved to {0}', '22 Dec'), 'Saved to 22 Dec');
for (const code of ['ur', 'sd']) {
  await app.loadLanguage(code);
  assert.deepEqual(document.documentElement, { lang: code, dir: 'rtl' });
  assert.equal(app.t('A text without a translation'), 'A text without a translation');
  assert.equal(app.t(''), '');
  // A typed name can look like a value or like a search pattern, and is kept as typed.
  assert(app.t('Delete {0} from {1}?', 'Tank {1} $& (A)', 'Hub').includes('Tank {1} $& (A)'));
  // Values already filled in by the database are found and kept in their place.
  const filled = app.t('The reading for N-1 at Main. Road (2) cannot be below its current meter.');
  assert.notEqual(filled, 'The reading for N-1 at Main. Road (2) cannot be below its current meter.');
  assert(filled.includes('N-1') && filled.includes('Main. Road (2)'));
  assert(app.t('Enter an amount up to Rs 1,250.50.').includes('1,250.50'));
  assert.equal(app.signed('-500'), '\u200e-500');
  assert.equal(app.ltr('+92 300 1234567'), '\u2066+92 300 1234567\u2069');
  assert.equal(app.inEnglish(() => app.t('Save')), 'Save');
  assert.throws(() => app.inEnglish(() => { throw Error('x'); }));
  assert.notEqual(app.t('Save'), 'Save');
}
await app.loadLanguage('en');
assert.equal(document.documentElement.dir, 'ltr');
assert.equal(app.signed('-500'), '-500');
console.log(`Languages: ${texts.size} texts checked in Urdu and Sindhi`);
