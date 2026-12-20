// Самостоятельная страница «Верст» для своего сервера: dist/index.html.
// Собирается из тех же частей, что и стенд: разметка из dev/index.html, раскладка из dev/dev.css,
// голова страницы (шрифт, цвета, тег бандла с integrity) из dist/head.html. Крючки стенда для тестов в неё не попадают.
// Запуск: node scripts/page.mjs (после npm run build, которому нужен dist/head.html).
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const need = ['dev/index.html', 'dev/dev.css', 'dist/head.html'];
for (const f of need) {
  if (!existsSync(f)) {
    console.error(`page: нет ${f}, сначала выполните npm run build`);
    process.exit(1);
  }
}

const stand = readFileSync('dev/index.html', 'utf8');
const from = stand.indexOf('<div id="allrecords"');
const to = stand.indexOf('<script>', from);
if (from < 0 || to < 0) {
  console.error('page: в dev/index.html не нашлась разметка #allrecords до крючков стенда');
  process.exit(1);
}
// На своём адресе название ведёт на саму страницу, а не в корень сайта.
const markup = stand.slice(from, to).trimEnd().replace('href="/" data-click="brand"', 'href="./" data-click="brand"');
if (!markup.includes('href="./" data-click="brand"')) {
  console.error('page: ссылка с названия не найдена, разметка стенда изменилась');
  process.exit(1);
}

// Комментарии стенда описывают, как он устроен; странице они не нужны.
const layout = readFileSync('dev/dev.css', 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .split('\n')
  .map((l) => l.trim())
  .filter(Boolean)
  .join('\n');

const head = readFileSync('dist/head.html', 'utf8').trim();
if (!/integrity="sha384-/.test(head)) {
  console.error('page: в dist/head.html нет тега бандла с integrity');
  process.exit(1);
}

const TITLE = 'Верст. Выпуск № 07, лампа «Лума»';
const DESCRIPTION = 'Концепт страницы товара с живой 3D-лампой: её включают рывком за шнур.';

const html = `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${TITLE}</title>
<meta name="description" content="${DESCRIPTION}">
<meta property="og:title" content="${TITLE}">
<meta property="og:description" content="${DESCRIPTION}">
<meta property="og:type" content="website">
<meta name="theme-color" content="#2b2707">
<link rel="icon" href="/favicon.svg">
<style>
${layout}
</style>
${head}
</head>
<body class="t-body">
${markup}
</body>
</html>
`;

writeFileSync('dist/index.html', html);
console.log(`page: dist/index.html, ${Buffer.byteLength(html)} B`);
