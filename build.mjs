// build.mjs — bundle the zero-dependency ES modules + CSS into a single
// self-contained docs/index.html that runs over file:// (no server, nothing
// uploaded). Uses a tiny CommonJS-style module shim so each source module keeps
// its own scope (modules share helper names like `sin`/`cos`, which a naive
// concatenation would collide).

import { readFileSync, writeFileSync, mkdirSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const root = dirname(fileURLToPath(import.meta.url));
const src = (f) => readFileSync(join(root, 'src', f), 'utf8');

const MODULE_ORDER = ['solar.js', 'sunchart.js', 'access.js', 'license.js', 'report.js', 'app.js'];

function transform(code) {
  // import { a, b } from './x.js'  ->  const { a, b } = __require('x');
  code = code.replace(
    /import\s*\{([\s\S]*?)\}\s*from\s*['"]\.\/([\w.]+)\.js['"];?/g,
    (_m, names, mod) => `const {${names}} = __require('${mod}');`
  );
  // collect exported binding names
  const names = [];
  const re = /export\s+(?:async\s+)?(?:function|const|let|var|class)\s+([A-Za-z0-9_$]+)/g;
  let m;
  while ((m = re.exec(code))) names.push(m[1]);
  // strip the `export ` keyword
  code = code.replace(/export\s+/g, '');
  // re-export collected bindings on module.exports
  const tail = names.map((n) => `module.exports.${n} = ${n};`).join('\n');
  return code + '\n' + tail + '\n';
}

let bundle = `(function(){
var __mods = {}, __cache = {};
function __define(name, fn){ __mods[name] = fn; }
function __require(path){
  var name = String(path).replace(/^\\.\\//,'').replace(/\\.js$/,'');
  if (__cache[name]) return __cache[name].exports;
  var module = { exports: {} };
  __cache[name] = module;
  __mods[name](module);
  return module.exports;
}
`;

for (const f of MODULE_ORDER) {
  const name = f.replace(/\.js$/, '');
  bundle += `__define(${JSON.stringify(name)}, function(module){\n${transform(src(f))}\n});\n`;
}
bundle += `__require('app');\n})();\n`;

const css = src('style.css');
let html = src('index.template.html');
html = html.replace('/*__CSS__*/', () => css);
html = html.replace('/*__JS__*/', () => bundle);

mkdirSync(join(root, 'docs'), { recursive: true });
writeFileSync(join(root, 'docs', 'index.html'), html);

const kb = (Buffer.byteLength(html) / 1024).toFixed(1);
console.log(`Built docs/index.html (${kb} KB), ${MODULE_ORDER.length} modules inlined.`);
