// Сборка в один HTML-файл: модули склеиваются esbuild, three.js — с CDN, модели (если есть) — внутрь base64.
// Запуск: npm i && node tools/build.mjs dist/shashki-mania.html
import { build } from 'esbuild';
import fs from 'fs';
import path from 'path';
const out = process.argv[2] || 'dist/shashki-mania.html';
// крупные модели не встраиваются (лимит размера страницы) — грузятся рядом лежащим файлом models/<имя>.glb
const EXTERNAL = ['vantage.glb', 'cayenne.glb', 'rr.glb', 'dbx.glb', 'urus.glb', 'sterrato.glb', 'm4csl.glb', 'puro.glb', 'npc.glb', 'trackkit.glb', 'trees.glb', 'savanna.glb', 'nature.glb', 'buildings.glb', 'props.glb', 'npc2.glb', 'bmw.glb', 'porsche.glb', 'maybach.glb', 'g63.glb', 'smaybach.glb', 'e63.glb', 'brabus.glb', 'bentayga.glb', 'batur.glb', 'sf90.glb', 'f812.glb', 'dragkit.glb', 'gle.glb', 'm6.glb', 'm5.glb', 'm5cs.glb', 'x7.glb', 'palm.glb', 'wkit.glb'];   // все модели — отдельными файлами, HTML открывается быстро
const res = await build({ entryPoints: ['js/main.js'], bundle: true, format: 'esm', write: false, external: ['three', 'three/addons/*'], minify: true, target: 'es2020' });
const js = res.outputFiles[0].text;
// для сайта: тот же бандл в js/app.js с версией в адресе — Safari не берёт старый код из кэша после обновления
{ const v = (await import('crypto')).createHash('md5').update(js).digest('hex').slice(0, 8);
  fs.writeFileSync('js/app.js', js);
  const ih = fs.readFileSync('index.html', 'utf8').replace(/<script type="module" src="js\/(main|app)\.js[^"]*"><\/script>/, `<script type="module" src="js/app.js?v=${v}"></script>`);
  fs.writeFileSync('index.html', ih); }
let html = fs.readFileSync('index.html', 'utf8');
const css = fs.readFileSync('style.css', 'utf8');
if (fs.existsSync('splash.jpg')) html = html.replace('src="splash.jpg"', 'src="data:image/jpeg;base64,' + fs.readFileSync('splash.jpg').toString('base64') + '"');
html = html.replace('<link rel="stylesheet" href="style.css">', () => `<style>${css}</style>`);
html = html.replace('{ "imports": { "three": "./vendor/three.module.js", "three/addons/": "./vendor/addons/" } }',
  '{ "imports": { "three": "https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.min.js", "three/addons/": "https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/" } }');
const models = fs.existsSync('models') ? fs.readdirSync('models').filter(f => f.endsWith('.glb') && !EXTERNAL.includes(f)) : [];
const data = Object.fromEntries(models.map(f => [path.basename(f, '.glb'), fs.readFileSync(path.join('models', f)).toString('base64')]));
const texs = fs.existsSync('textures') ? fs.readdirSync('textures').filter(f => f.endsWith('.webp')) : [];
const tdata = Object.fromEntries(texs.map(f => [path.basename(f, '.webp'), fs.readFileSync(path.join('textures', f)).toString('base64')]));
const sdata = fs.existsSync('sounds') ? Object.fromEntries(fs.readdirSync('sounds').filter(f => f.endsWith('.wav')).map(f => [path.basename(f, '.wav'), fs.readFileSync(path.join('sounds', f)).toString('base64')])) : {};
// внешние модели — рядом со страницей как base64-текст (такой тип файла раздаётся везде)
const ext = {};
for (const f of EXTERNAL) if (fs.existsSync(path.join('models', f))) { const n = path.basename(f, '.glb'); fs.mkdirSync(path.join(path.dirname(out), 'models'), { recursive: true }); fs.writeFileSync(path.join(path.dirname(out), 'models', n + '.txt'), fs.readFileSync(path.join('models', f)).toString('base64')); ext[n] = 'models/' + n + '.txt'; }
html = html.replace(/<script type="module" src="js\/app\.js[^"]*"><\/script>/, () => `<script>window.__EXT=${JSON.stringify(ext)};window.__MODELS=${JSON.stringify(data)};window.__TEX=${JSON.stringify(tdata)};window.__SND=${JSON.stringify(sdata)};</script>\n<script type="module">${js}</script>`);
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, html);
console.log(out, (fs.statSync(out).size / 1024 / 1024).toFixed(2) + ' MB', 'models:', models.length, 'textures:', texs.length);
