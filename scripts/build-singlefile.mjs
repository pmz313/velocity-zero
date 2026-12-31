import fs from 'node:fs';
import path from 'node:path';
import { build, transform } from 'esbuild';

const root = path.resolve(import.meta.dirname, '..');
const templatePath = path.join(root, 'src/ui/template.html');
const cssPath = path.join(root, 'src/ui/styles.css');
const entryPath = path.join(root, 'src/main.js');
const outHtmlPath = path.join(root, 'dist/velocity-zero.html');

const template = fs.readFileSync(templatePath, 'utf8');
const rawCss = fs.readFileSync(cssPath, 'utf8');
const css = (await transform(rawCss, { loader: 'css', minify: true })).code;

const result = await build({
  entryPoints: [entryPath],
  bundle: true,
  minify: true,
  treeShaking: true,
  format: 'iife',
  target: ['es2022'],
  write: false,
  legalComments: 'none',
});

const safeJs = result.outputFiles[0].text.replace(/<\/script>/gi, '<\\/script>');
const html = template.replace('{{CSS}}', () => css).replace('{{JS}}', () => safeJs);

fs.mkdirSync(path.dirname(outHtmlPath), { recursive: true });
fs.writeFileSync(outHtmlPath, html, 'utf8');
const kb = (Buffer.byteLength(html, 'utf8') / 1024).toFixed(1);
console.log(`Built self-contained single-file HTML: ${outHtmlPath} (${kb} KB)`);
