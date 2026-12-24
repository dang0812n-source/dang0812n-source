import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import * as simpleIcons from 'simple-icons';
import subsetFont from 'subset-font';

const profileDir = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(profileDir, '..');
const cardsDir = resolve(profileDir, 'cards');
const config = JSON.parse(await readFile(resolve(profileDir, 'config.json'), 'utf8'));
const fontPath = resolve(
  rootDir,
  'node_modules',
  '@fontsource',
  'jetbrains-mono',
  'files',
  'jetbrains-mono-latin-400-normal.woff2'
);
const fontBuffer = await readFile(fontPath);
const palette = {
  light: {
    card: '#FBF3EC',
    border: '#EAD3CC',
    text: '#1E0B0C',
    secondary: '#7A5E5A',
    squares: ['#F1E2DD', '#F7C6BF', '#F08A80', '#E1141A', '#9A0B10']
  },
  dark: {
    card: '#140A0B',
    border: '#2E1A1C',
    text: '#FBF3EC',
    secondary: '#A98F8B',
    squares: ['#24100F', '#5A0D12', '#9A1218', '#E1141A', '#FF5A5E']
  }
};
const icons = Object.values(simpleIcons).filter((value) =>
  value && typeof value === 'object' && 'path' in value && 'title' in value
);
const iconAliases = {
  'c++': ['cplusplus'],
  'vs code': ['visualstudiocode'],
  'mingw-w64': ['mingw'],
  'code::blocks': ['codeblocks'],
  'windows 11': ['windows11', 'windows'],
  'linux cli': ['linux']
};

function escapeXml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function text(x, y, value, options = {}) {
  const { size = 18, fill = 'text', className = '', anchor = 'start', weight = 400 } = options;
  const textClass = fill === 'muted' ? 'muted' : '';
  const fillAttr = fill === 'text' || fill === 'muted' ? '' : ` fill="${fill}"`;
  return `<text x="${x}" y="${y}" class="txt ${textClass} ${className}" font-size="${size}" font-weight="${weight}"${fillAttr} text-anchor="${anchor}">${escapeXml(value)}</text>`;
}

function rect(x, y, width, height, fill, options = {}) {
  const { radius = 2, className = '', delay = 0, stroke = null } = options;
  const animated = ['pop', 'flip', 'drop'].some((animation) => className.includes(animation));
  const style = animated ? ` style="--delay:${delay.toFixed(3)}s"` : '';
  const strokeAttr = stroke ? ` stroke="${stroke}"` : '';
  return `<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="${radius}" fill="${fill}" class="${className}"${style}${strokeAttr}/>`;
}

function formatCount(value) {
  return Number(value ?? 0).toLocaleString('en-US');
}

function shortDate(value) {
  const date = new Date(`${value}T00:00:00Z`);
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

function dateRangeText(start, end) {
  if (!start || !end) return 'no active days';
  const fullDate = (value) => new Date(`${value}T00:00:00Z`).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC'
  });
  return `${fullDate(start)} – ${fullDate(end)}`;
}

function hashFor(message, date) {
  return createHash('sha1').update(`${date} ${message}`).digest('hex').slice(0, 7);
}

function createSampleData() {
  const today = new Date();
  const calendar = [];
  const from = new Date(today);
  from.setUTCDate(from.getUTCDate() - 364);

  for (let index = 0; index < 365; index += 1) {
    const date = new Date(from);
    date.setUTCDate(date.getUTCDate() + index);
    let contributionCount = ((index * 17 + 11) % 13) < 4 ? 0 : ((index * 7 + 1) % 9) + 1;
    if ((index >= 152 && index <= 166) || index >= 361) {
      contributionCount = (index % 5) + 1;
    }
    calendar.push({
      date: date.toISOString().slice(0, 10),
      contributionCount,
      weekday: date.getUTCDay()
    });
  }

  return {
    source: 'sample',
    username: config.username,
    metrics: {
      commits: 128,
      pullRequests: 8,
      issues: 11,
      stars: 24,
      repositories: 6,
      followers: 37
    },
    calendar,
    languages: [
      { name: 'C++', bytes: 44, color: '#f34b7d' },
      { name: 'JavaScript', bytes: 20, color: '#f1e05a' },
      { name: 'Python', bytes: 16, color: '#3572A5' },
      { name: 'HTML', bytes: 12, color: '#e34c26' },
      { name: 'CSS', bytes: 8, color: '#563d7c' }
    ],
    repositories: []
  };
}

let data;
try {
  data = JSON.parse(await readFile(resolve(profileDir, 'data', 'github.json'), 'utf8'));
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
  data = createSampleData();
}

const isSample = data.source !== 'github';
const metricData = data.metrics;

async function avatarPixels() {
  const imagePath = resolve(rootDir, config.avatar);
  const { data: pixels, info } = await sharp(imagePath)
    .rotate()
    .resize(40, 40, { fit: 'cover', position: 'attention' })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const corners = [0, 39, 39 * 40, 40 * 40 - 1];
  const background = [0, 1, 2].map((channel) =>
    corners.reduce((sum, pixel) => sum + pixels[pixel * info.channels + channel], 0) / corners.length
  );

  return Array.from({ length: 40 * 40 }, (_, index) => {
    const pixel = Array.from({ length: 3 }, (_, channel) => pixels[index * info.channels + channel]);
    const distance = Math.sqrt(pixel.reduce((sum, value, channel) => sum + (value - background[channel]) ** 2, 0));
    const brightness = pixel[0] * 0.299 + pixel[1] * 0.587 + pixel[2] * 0.114;
    return { empty: distance < 36, brightness };
  });
}

const avatar = await avatarPixels();

function sevenShades(theme) {
  const levels = theme.squares.slice(1);
  return Array.from({ length: 7 }, (_, index) => {
    const position = (index / 6) * (levels.length - 1);
    const lower = Math.floor(position);
    const upper = Math.ceil(position);
    if (lower === upper) return levels[lower];
    return interpolateHex(levels[lower], levels[upper], position - lower);
  });
}

function interpolateHex(a, b, amount) {
  const channels = [1, 3, 5].map((offset) => {
    const first = Number.parseInt(a.slice(offset, offset + 2), 16);
    const second = Number.parseInt(b.slice(offset, offset + 2), 16);
    return Math.round(first + (second - first) * amount).toString(16).padStart(2, '0');
  });
  return `#${channels.join('')}`;
}

function lookupIcon(label) {
  const normalized = label.toLowerCase().replace(/[^a-z0-9]/g, '');
  const aliases = iconAliases[label.toLowerCase()] ?? [];
  return icons.find((icon) => {
    const iconKey = icon.slug.toLowerCase().replace(/[^a-z0-9]/g, '');
    const title = icon.title.toLowerCase().replace(/[^a-z0-9]/g, '');
    return iconKey === normalized || title === normalized || aliases.includes(iconKey);
  });
}

function iconMarkup(label, x, y, size, theme) {
  const icon = lookupIcon(label);
  if (!icon) {
    return `<g transform="translate(${x} ${y}) scale(${size / 24})" fill="none" stroke="${theme.text}" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7.5 12 3l8 4.5v9L12 21l-8-4.5z"/><path d="m4.5 7.7 7.5 4.4 7.5-4.4M12 12v8.5"/></g>`;
  }
  return `<g transform="translate(${x} ${y}) scale(${size / 24})" fill="${theme.text}"><path d="${icon.path}"/></g>`;
}

async function svgDocument(width, height, dark, title, body, glyphs) {
  const theme = dark ? palette.dark : palette.light;
  const font = await subsetFont(fontBuffer, [...new Set(glyphs.join(' '))].join(''), {
    targetFormat: 'woff2'
  });
  const encodedFont = font.toString('base64');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeXml(title)}">
<title>${escapeXml(title)}</title>
<style>
@font-face{font-family:JetBrains;src:url(data:font/woff2;base64,${encodedFont}) format('woff2');font-weight:100 900}
.txt{font-family:JetBrains,monospace;fill:${theme.text}}
.muted{fill:${theme.secondary}}
.card{fill:${theme.card};stroke:${theme.border};stroke-width:2}
.pop{animation:square-cycle 12s steps(1,end) infinite;animation-delay:var(--delay,0s);transform-box:fill-box;transform-origin:center}
.flip{animation:flip-cycle 12s ease-in-out infinite;animation-delay:var(--delay,0s);transform-box:fill-box;transform-origin:center}
.drop{animation:drop-cycle 12s ease-in-out infinite;animation-delay:var(--delay,0s);transform-box:fill-box;transform-origin:center}
.branch{animation:branch-cycle 12s ease-in-out infinite}
.sweep{animation:light-sweep 12s ease-in-out infinite}
@keyframes square-cycle{0%,55%{opacity:1;transform:scale(1)}57%,69%{opacity:.12;transform:scale(.45)}70%{opacity:.12;transform:scale(.45)}84%,100%{opacity:1;transform:scale(1)}}
@keyframes flip-cycle{0%,55%{opacity:1;transform:rotateY(0deg)}57%,69%{opacity:.08;transform:rotateY(90deg)}70%{opacity:.08;transform:rotateY(90deg)}84%,100%{opacity:1;transform:rotateY(0deg)}}
@keyframes drop-cycle{0%,55%{opacity:1;transform:translateY(0)}57%,69%{opacity:.1;transform:translateY(-22px)}70%{opacity:.1;transform:translateY(-22px)}84%,100%{opacity:1;transform:translateY(0)}}
@keyframes branch-cycle{0%,55%{stroke-dashoffset:0}57%,69%{stroke-dashoffset:200}70%{stroke-dashoffset:200}84%,100%{stroke-dashoffset:0}}
@keyframes light-sweep{0%,70%{opacity:0;transform:translateX(-600px)}73%{opacity:.1}82%{opacity:.42;transform:translateX(600px)}87%,100%{opacity:0}}
@media(prefers-reduced-motion:reduce){.pop,.flip,.drop,.sweep{animation:none!important;opacity:1!important;transform:none!important}.sweep{opacity:0!important}.branch{animation:none!important;stroke-dashoffset:0!important}}
</style>
<rect class="card" x="1" y="1" width="${width - 2}" height="${height - 2}" rx="18"/>
${body}
</svg>`;
}

async function writeCard(slug, width, height, title, draw) {
  for (const mode of ['light', 'dark']) {
    const dark = mode === 'dark';
    const theme = dark ? palette.dark : palette.light;
    const { body, glyphs } = await draw(theme, dark);
    const svg = await svgDocument(width, height, dark, title, body, glyphs);
    const filePath = resolve(cardsDir, `${slug}-${mode}.svg`);
    await writeFile(filePath, svg);
    await sharp(Buffer.from(svg)).png().toBuffer();
  }
}

const namePatterns = {
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  C: ['01111', '10000', '10000', '10000', '10000', '10000', '01111'],
  D: ['11110', '10001', '10001', '10001', '10001', '10001', '11110'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  F: ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  G: ['01111', '10000', '10000', '10111', '10001', '10001', '01111'],
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  I: ['11111', '00100', '00100', '00100', '00100', '00100', '11111'],
  J: ['00111', '00010', '00010', '00010', '00010', '10010', '01100'],
  K: ['10001', '10010', '10100', '11000', '10100', '10010', '10001'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  Q: ['01110', '10001', '10001', '10001', '10101', '10010', '01101'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  V: ['10001', '10001', '10001', '10001', '10001', '01010', '00100'],
  W: ['10001', '10001', '10001', '10101', '10101', '10101', '01010'],
  X: ['10001', '10001', '01010', '00100', '01010', '10001', '10001'],
  Y: ['10001', '10001', '01010', '00100', '00100', '00100', '00100'],
  Z: ['11111', '00001', '00010', '00100', '01000', '10000', '11111'],
  '0': ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '2': ['01110', '10001', '00001', '00010', '00100', '01000', '11111'],
  '3': ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  '5': ['11111', '10000', '10000', '11110', '00001', '00001', '11110'],
  '6': ['01110', '10000', '10000', '11110', '10001', '10001', '01110'],
  '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  '9': ['01110', '10001', '10001', '01111', '00001', '00001', '01110'],
  ' ': ['00000', '00000', '00000', '00000', '00000', '00000', '00000']
};

async function drawHeader(theme) {
  const body = [];
  const glyphs = [config.role, config.location, 'PIXEL PROFILE / 01', 'HELLO, WORLD'];
  const shades = sevenShades(theme);
  const imageSize = 336;
  const square = imageSize / 40;
  const imageX = 58;
  const imageY = 42;
  avatar.forEach(({ empty, brightness }, index) => {
    if (empty) return;
    const row = Math.floor(index / 40);
    const column = index % 40;
    const shade = Math.min(6, Math.floor((brightness / 256) * 7));
    body.push(rect(
      imageX + column * square + 0.6,
      imageY + row * square + 0.6,
      square - 1.2,
      square - 1.2,
      shades[shade],
      { radius: 2, className: 'pop', delay: ((row * 40 + column) % 90) * 0.006 }
    ));
  });

  const name = String(config.name || 'NAME').toUpperCase().slice(0, 8);
  const gap = 3;
  const startX = 654;
  const startY = 105;
  const cell = Math.min(12, (570 / (name.length * 6)) - gap);
  const step = cell + gap;
  const nameRects = [];
  const maskRects = [];

  for (let index = 0; index < name.length; index += 1) {
    const pattern = namePatterns[name[index]] ?? namePatterns[' '];
    for (let row = 0; row < 7; row += 1) {
      for (let column = 0; column < 5; column += 1) {
        const x = startX + index * step * 6 + column * step;
        const y = startY + row * step;
        const lit = pattern[row][column] === '1';
        const delay = index * 0.11 + (column * 7 + row) * 0.003;
        const graphOn = ((index * 17 + row * 7 + column * 11) % 13) < 4;
        body.push(rect(
          x,
          y,
          cell,
          cell,
          graphOn ? theme.squares[(index + row + column) % theme.squares.length] : theme.border,
          { radius: 2, className: 'pop', delay: (row * 5 + column + index * 7) * 0.006 }
        ));
        if (lit) {
          nameRects.push(rect(x, y, cell, cell, theme.squares[3], {
            radius: 2,
            className: 'pop',
            delay
          }));
          maskRects.push(`<rect x="${x}" y="${y}" width="${cell}" height="${cell}" rx="2" fill="white"/>`);
        }
      }
    }
  }
  body.push(`<mask id="name-mask"><rect width="1280" height="420" fill="black"/>${maskRects.join('')}</mask>`);
  body.push(...nameRects);
  const nameWidth = name.length * step * 6;
  body.push(`<defs><linearGradient id="name-sweep"><stop offset="0" stop-color="${theme.card}" stop-opacity="0"/><stop offset=".5" stop-color="#FFFFFF" stop-opacity=".92"/><stop offset="1" stop-color="${theme.card}" stop-opacity="0"/></linearGradient></defs><rect x="${startX}" y="${startY - 4}" width="${nameWidth}" height="${7 * step + 8}" fill="url(#name-sweep)" mask="url(#name-mask)" class="sweep"/>`);
  body.push(text(654, 270, config.role, { size: 17 }));
  body.push(text(654, 314, config.location, { size: 17, fill: 'muted' }));
  body.push(text(58, 398, 'PIXEL PROFILE  /  01', { size: 12, fill: 'muted' }));
  body.push(text(1220, 398, 'HELLO, WORLD', { size: 12, fill: 'muted', anchor: 'end' }));
  return { body: body.join(''), glyphs };
}

async function drawAbout(theme) {
  const body = [text(44, 54, 'ABOUT / GIT LOG', { size: 15 }), text(1232, 54, 'RECENT COMMITS', { size: 12, fill: 'muted', anchor: 'end' })];
  const entries = config.about.slice(0, 4);
  const lineTop = 95;
  const rowGap = 48;
  body.push(`<path d="M82 ${lineTop - 8} V${lineTop + rowGap * (entries.length - 1) + 10}" fill="none" stroke="${theme.squares[3]}" stroke-width="2" stroke-dasharray="200" stroke-dashoffset="0" class="branch"/>`);

  entries.forEach((entry, index) => {
    const y = lineTop + index * rowGap;
    const hash = hashFor(entry.message, entry.date);
    body.push(rect(75, y - 8, 14, 14, theme.squares[3], {
      radius: 7,
      className: 'pop',
      delay: index * 0.12
    }));
    body.push(text(112, y + 5, hash, { size: 14, fill: 'muted' }));
    body.push(text(220, y + 5, entry.message, { size: 16 }));
    body.push(text(1110, y + 5, entry.date, { size: 13, fill: 'muted', anchor: 'end' }));
    if (index === 0) body.push(text(1228, y + 5, 'HEAD -> main', { size: 12, fill: 'muted', anchor: 'end' }));
  });
  body.push(text(44, 281, 'Every line is a small piece of the work in progress.', { size: 12, fill: 'muted' }));
  return {
    body: body.join(''),
    glyphs: ['ABOUT / GIT LOG', 'RECENT COMMITS', ...entries.flatMap((entry) => [entry.message, entry.date, hashFor(entry.message, entry.date)]), 'HEAD -> main', 'Every line is a small piece of the work in progress.']
  };
}

async function drawStack(theme) {
  const body = [
    text(44, 42, 'STACK / TOOLBOX', { size: 15 }),
    text(1232, 42, `${config.stack.length} TOOLS`, { size: 12, fill: 'muted', anchor: 'end' })
  ];
  const columns = 8;
  const tileWidth = 144;
  const tileHeight = 68;
  const gapX = 8;
  const gapY = 17;
  const startX = 36;
  const startY = 64;
  const glyphs = ['STACK / TOOLBOX', `${config.stack.length} TOOLS`];

  config.stack.slice(0, 16).forEach((tool, index) => {
    const column = index % columns;
    const row = Math.floor(index / columns);
    const x = startX + column * (tileWidth + gapX);
    const y = startY + row * (tileHeight + gapY);
    body.push(`<g class="flip" style="--delay:${(index * 0.035).toFixed(3)}s">`);
    body.push(rect(x, y, tileWidth, tileHeight, theme.card, { radius: 8, stroke: theme.border }));
    body.push(iconMarkup(tool, x + 14, y + 19, 28, theme));
    body.push(text(x + 53, y + 41, tool, { size: tool.length > 12 ? 12 : 14 }));
    body.push('</g>');
    glyphs.push(tool);
  });
  if (config.stack.length === 0) {
    body.push(text(64, 115, 'Add up to 16 tools in profile/config.json', { size: 18, fill: 'muted' }));
    glyphs.push('Add up to 16 tools in profile/config.json');
  }
  return { body: body.join(''), glyphs };
}

async function drawStats(theme) {
  const metrics = [
    { label: 'COMMITS', value: metricData.commits },
    { label: 'PULLS', value: metricData.pullRequests },
    { label: 'ISSUES', value: metricData.issues },
    { label: 'STARS', value: metricData.stars },
    { label: 'REPOS', value: metricData.repositories }
  ];
  const max = Math.max(...metrics.map(({ value }) => Number(value)), 1);
  const body = [text(28, 37, 'CONTRIBUTIONS 365D  ·  STARS / REPOS ALL-TIME', { size: 12 })];
  const baseline = 239;
  const columnWidth = 104;
  const spacing = 118;
  const startX = 18;
  const blockHeight = 12;
  const blockGap = 3;
  const glyphs = ['CONTRIBUTIONS 365D  ·  STARS / REPOS ALL-TIME', 'FOLLOWERS', formatCount(metricData.followers)];

  if (isSample) body.push(text(602, 37, 'SAMPLE DATA', { size: 10, fill: 'muted', anchor: 'end' }));
  metrics.forEach(({ label, value }, index) => {
    const x = startX + index * spacing;
    const normalized = Math.log1p(Number(value)) / Math.log1p(max);
    const blocks = Math.max(1, Math.round(2 + normalized * 8));
    const towerWidth = 48;
    const towerX = x + (columnWidth - towerWidth) / 2;
    const top = baseline - blocks * blockHeight - (blocks - 1) * blockGap;
    body.push(text(x + columnWidth / 2, Math.max(69, top - 16), formatCount(value), {
      size: String(value).length > 7 ? 13 : 16,
      anchor: 'middle'
    }));
    for (let block = 0; block < blocks; block += 1) {
      const level = Math.min(4, Math.floor((block / Math.max(blocks, 1)) * 5));
      body.push(rect(towerX, baseline - blockHeight - block * (blockHeight + blockGap), towerWidth, blockHeight, theme.squares[level], {
        radius: 2,
        className: 'drop',
        delay: index * 0.1 + block * 0.035
      }));
    }
    body.push(text(x + columnWidth / 2, 264, label, { size: 10, fill: 'muted', anchor: 'middle' }));
    glyphs.push(label, formatCount(value));
  });
  body.push(text(28, 289, `FOLLOWERS  ${formatCount(metricData.followers)}`, { size: 12, fill: 'muted' }));
  return { body: body.join(''), glyphs };
}

function languageBreakdown(languages) {
  const sorted = [...languages].filter(({ bytes }) => bytes > 0).sort((a, b) => b.bytes - a.bytes);
  if (sorted.length === 0) return [];
  const visible = sorted.length <= 5 ? sorted : sorted.slice(0, 4);
  const otherBytes = sorted.slice(visible.length).reduce((sum, language) => sum + language.bytes, 0);
  if (otherBytes > 0) visible.push({ name: 'Other', bytes: otherBytes });
  const total = visible.reduce((sum, language) => sum + language.bytes, 0);
  const withRemainders = visible.map((language, index) => {
    const exact = (language.bytes / total) * 100;
    return { ...language, index, percentage: Math.floor(exact), remainder: exact % 1 };
  });
  let remaining = 100 - withRemainders.reduce((sum, language) => sum + language.percentage, 0);
  [...withRemainders]
    .sort((a, b) => b.remainder - a.remainder)
    .slice(0, remaining)
    .forEach(({ index }) => { withRemainders[index].percentage += 1; });
  return withRemainders;
}

async function drawLanguages(theme) {
  const breakdown = languageBreakdown(data.languages);
  const body = [text(28, 37, 'LANGUAGES / SHARE', { size: 13 })];
  const colors = theme.squares.slice().reverse();
  const square = 17;
  const gap = 4;
  const x0 = 30;
  const y0 = 65;
  let slot = 0;
  const glyphs = ['LANGUAGES / SHARE'];

  if (isSample) body.push(text(602, 37, 'SAMPLE DATA', { size: 10, fill: 'muted', anchor: 'end' }));
  breakdown.forEach((language, languageIndex) => {
    glyphs.push(language.name, `${language.percentage}%`);
    for (let index = 0; index < language.percentage; index += 1) {
      const x = x0 + (slot % 10) * (square + gap);
      const y = y0 + Math.floor(slot / 10) * (square + gap);
      body.push(rect(x, y, square, square, colors[languageIndex], {
        radius: 3,
        className: 'pop',
        delay: slot * 0.006
      }));
      slot += 1;
    }
  });
  while (slot < 100) {
    const x = x0 + (slot % 10) * (square + gap);
    const y = y0 + Math.floor(slot / 10) * (square + gap);
    body.push(rect(x, y, square, square, theme.squares[0], {
      radius: 3,
      className: 'pop',
      delay: slot * 0.006
    }));
    slot += 1;
  }
  breakdown.forEach((language, index) => {
    const y = 91 + index * 36;
    const color = colors[index];
    body.push(rect(282, y - 13, 14, 14, color, { radius: 3 }));
    body.push(text(310, y, language.name, { size: 13 }));
    body.push(text(588, y, `${language.percentage}%`, { size: 12, fill: 'muted', anchor: 'end' }));
  });
  if (breakdown.length === 0) {
    body.push(text(282, 100, 'No language data yet', { size: 14, fill: 'muted' }));
    glyphs.push('No language data yet');
  }
  return { body: body.join(''), glyphs };
}

function streakDetails(calendar) {
  const days = [...calendar].sort((a, b) => a.date.localeCompare(b.date));
  let longest = { count: 0, start: null, end: null };
  let run = { count: 0, start: null, end: null };
  for (const day of days) {
    if (day.contributionCount > 0) {
      if (run.count === 0) run.start = day.date;
      run.count += 1;
      run.end = day.date;
      if (run.count > longest.count) longest = { ...run };
    } else {
      run = { count: 0, start: null, end: null };
    }
  }

  const today = new Date().toISOString().slice(0, 10);
  const lastDay = days.at(-1);
  const dayBeforeLast = days.at(-2);
  let current = { count: 0, start: null, end: null };
  if (lastDay?.date === today && lastDay.contributionCount > 0) {
    current = { ...run };
  } else if (lastDay?.date === today && dayBeforeLast?.contributionCount > 0) {
    current = { count: 1, start: dayBeforeLast.date, end: dayBeforeLast.date };
    for (let index = days.length - 3; index >= 0 && days[index].contributionCount > 0; index -= 1) {
      current.count += 1;
      current.start = days[index].date;
    }
  } else if (lastDay?.date < today && lastDay?.contributionCount > 0) {
    current = { ...run };
  }
  return { days, longest, current };
}

async function drawStreak(theme) {
  const { days, longest, current } = streakDetails(data.calendar);
  const firstDay = days[0];
  const firstWeekday = firstDay ? new Date(`${firstDay.date}T00:00:00Z`).getUTCDay() : 0;
  const x0 = 55;
  const y0 = 88;
  const square = 12;
  const gap = 4;
  const columns = new Map();
  const max = Math.max(...days.map((day) => day.contributionCount), 1);
  const intensity = (count) => count === 0 ? 0 : Math.min(4, Math.ceil((count / max) * 4));

  days.forEach((day, index) => {
    const column = Math.floor((index + firstWeekday) / 7);
    const row = new Date(`${day.date}T00:00:00Z`).getUTCDay();
    columns.set(day.date, { column, row, day });
  });

  const body = [
    text(42, 43, 'STREAK / CONTRIBUTION CALENDAR', { size: 14 }),
    text(42, 65, '365 DAYS  ·  EACH SQUARE IS ONE DAY', { size: 11, fill: 'muted' })
  ];
  const glyphs = ['STREAK / CONTRIBUTION CALENDAR', '365 DAYS  ·  EACH SQUARE IS ONE DAY'];
  if (isSample) body.push(text(1238, 43, 'SAMPLE DATA', { size: 10, fill: 'muted', anchor: 'end' }));

  const monthSeen = new Set();
  for (const { column, row, day } of columns.values()) {
    const x = x0 + column * (square + gap);
    const y = y0 + row * (square + gap);
    const shade = intensity(day.contributionCount);
    body.push(rect(x, y, square, square, theme.squares[shade], {
      radius: 2,
      className: 'pop',
      delay: (column * 7 + row) * 0.002
    }));
    const month = day.date.slice(0, 7);
    if (day.date.slice(-2) === '01' && !monthSeen.has(month)) {
      monthSeen.add(month);
      body.push(text(x, 79, new Date(`${day.date}T00:00:00Z`).toLocaleDateString('en-US', {
        month: 'short',
        timeZone: 'UTC'
      }), { size: 10, fill: 'muted' }));
      glyphs.push(new Date(`${day.date}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' }));
    }
  }

  const activeDates = [];
  if (longest.start && longest.end) {
    let cursor = new Date(`${longest.start}T00:00:00Z`);
    const stop = new Date(`${longest.end}T00:00:00Z`);
    while (cursor <= stop) {
      activeDates.push(cursor.toISOString().slice(0, 10));
      cursor.setUTCDate(cursor.getUTCDate() + 1);
    }
  }
  activeDates.forEach((date, index) => {
    const position = columns.get(date);
    if (!position) return;
    const x = x0 + position.column * (square + gap);
    const y = y0 + position.row * (square + gap);
    body.push(`<rect x="${x - 1}" y="${y - 1}" width="${square + 2}" height="${square + 2}" rx="3" fill="none" stroke="${theme.text}" stroke-width="1" class="pop" style="--delay:${(index * 0.025).toFixed(3)}s"/>`);
  });

  const total = days.reduce((sum, day) => sum + day.contributionCount, 0);
  const statsX = 948;
  const stats = [
    { label: 'TOTAL CONTRIBUTIONS', value: formatCount(total), detail: 'in the last 365 days' },
    { label: 'CURRENT STREAK', value: `${current.count} days`, detail: dateRangeText(current.start, current.end) },
    { label: 'LONGEST STREAK', value: `${longest.count} days`, detail: dateRangeText(longest.start, longest.end) }
  ];
  stats.forEach((stat, index) => {
    const y = 94 + index * 62;
    body.push(text(statsX, y, stat.label, { size: 10, fill: 'muted' }));
    body.push(text(statsX, y + 25, stat.value, { size: 18 }));
    body.push(text(statsX, y + 43, stat.detail, { size: 10, fill: 'muted' }));
    glyphs.push(stat.label, stat.value, stat.detail);
  });
  body.push(text(55, 239, `${shortDate(days[0]?.date ?? new Date().toISOString().slice(0, 10))}  →  ${shortDate(days.at(-1)?.date ?? new Date().toISOString().slice(0, 10))}`, {
    size: 10,
    fill: 'muted'
  }));
  glyphs.push('→');
  return { body: body.join(''), glyphs };
}

async function drawProjectHeading(theme) {
  return {
    body: text(44, 65, 'PROJECTS / SELECTED BUILDS', { size: 16 }) +
      text(1234, 65, 'FOUR REPOSITORIES', { size: 11, fill: 'muted', anchor: 'end' }),
    glyphs: ['PROJECTS / SELECTED BUILDS', 'FOUR REPOSITORIES']
  };
}

async function drawProject(project, index, theme) {
  const tags = (project.tags ?? []).slice(0, 3);
  const description = project.description ?? '';
  const language = project.language ?? 'Code';
  const body = [
    text(28, 42, project.name, { size: 17 }),
    text(28, 76, description.slice(0, 67), { size: 12, fill: 'muted' }),
    rect(28, 104, 10, 10, project.languageColor ?? theme.squares[3], { radius: 5 }),
    text(46, 114, language, { size: 11 })
  ];
  const glyphs = [project.name, description.slice(0, 67), language];
  let x = 170;
  for (const tag of tags) {
    const width = Math.max(56, tag.length * 8 + 18);
    body.push(rect(x, 96, width, 25, theme.squares[0], { radius: 12 }));
    body.push(text(x + width / 2, 113, tag, { size: 10, fill: 'muted', anchor: 'middle' }));
    glyphs.push(tag);
    x += width + 8;
  }
  body.push(text(590, 155, 'OPEN REPOSITORY  ↗', { size: 10, fill: 'muted', anchor: 'end' }));
  glyphs.push('OPEN REPOSITORY  ↗');
  return { body: body.join(''), glyphs };
}

async function drawLink(link, theme, index) {
  const labels = { instagram: 'Instagram', github: 'GitHub', linkedin: 'LinkedIn', email: 'Email' };
  const label = labels[link.key] ?? link.key;
  const body = [
    rect(10, 10, 250, 70, theme.card, { radius: 12, className: 'pop', delay: index * 0.12, stroke: theme.border }),
    iconMarkup(label, 32, 30, 30, theme),
    text(80, 53, label.toUpperCase(), { size: 13 })
  ];
  return { body: body.join(''), glyphs: [label, label.toUpperCase()] };
}

async function drawFooter(theme) {
  const body = [
    text(44, 47, 'git push origin main', { size: 15 }),
    text(1234, 47, 'TERMINAL / READY', { size: 11, fill: 'muted', anchor: 'end' })
  ];
  for (let index = 0; index < 48; index += 1) {
    const width = 19;
    const gap = 5;
    body.push(rect(44 + index * (width + gap), 72, width, 13, theme.squares[(index % 5)], {
      radius: 3,
      className: 'pop',
      delay: index * 0.018
    }));
  }
  body.push(text(44, 124, 'Everything up-to-date', { size: 14, fill: 'muted' }));
  return { body: body.join(''), glyphs: ['git push origin main', 'TERMINAL / READY', 'Everything up-to-date'] };
}

function picture(slug, alt, width = '100%') {
  return `<picture><source media="(prefers-color-scheme: dark)" srcset="profile/cards/${slug}-dark.svg"><img src="profile/cards/${slug}-light.svg" width="${width}" alt="${escapeXml(alt)}"></picture>`;
}

function linkEntries() {
  return Object.entries(config.links ?? {})
    .filter(([, value]) => Boolean(value))
    .map(([key, value]) => ({
      key,
      label: ({ instagram: 'Instagram', github: 'GitHub', linkedin: 'LinkedIn', email: 'Email' })[key] ?? key,
      href: key === 'email' && !value.startsWith('mailto:') ? `mailto:${value}` : value
    }));
}

function buildReadme(projects, links) {
  const lines = [
    '<!-- Generated by profile/render.mjs; edit profile/config.json instead. -->',
    '',
    `<p align="center">${picture('header', `${config.name} — ${config.role}, ${config.location}`)}</p>`,
    '',
    `<p align="center">${picture('about', 'Recent updates displayed as a git log graph')}</p>`,
    '',
    `<p align="center">${picture('stack', `Technology stack: ${config.stack.join(', ')}`)}</p>`,
    '',
    '<table width="100%"><tr>',
    `<td width="49%">${picture('stats', 'GitHub activity statistics: commits, pull requests, issues, stars and repositories')}</td>`,
    `<td width="49%">${picture('languages', 'Programming language distribution shown as a 100-square grid')}</td>`,
    '</tr></table>',
    '',
    `<p align="center">${picture('streak', 'Contribution calendar, total contributions, current streak and longest streak')}</p>`,
    ''
  ];

  if (projects.length) {
    lines.push(`<p align="center">${picture('projects-heading', 'Selected projects')}</p>`, '');
    for (let index = 0; index < projects.length; index += 2) {
      const first = projects[index];
      const second = projects[index + 1];
      lines.push('<table width="100%"><tr>');
      lines.push(`<td width="49%"><a href="${escapeXml(first.url)}">${picture(`project-${index + 1}`, `${first.name}: ${first.description}`, '100%')}</a></td>`);
      if (second) {
        lines.push(`<td width="49%"><a href="${escapeXml(second.url)}">${picture(`project-${index + 2}`, `${second.name}: ${second.description}`, '100%')}</a></td>`);
      }
      lines.push('</tr></table>', '');
    }
  }

  if (links.length) {
    lines.push('<p align="center">');
    for (const link of links) {
      lines.push(`<a href="${escapeXml(link.href)}">${picture(`link-${link.key}`, `${link.label} link`, '23%')}</a>`);
    }
    lines.push('</p>', '');
  }
  lines.push(`<p align="center">${picture('footer', 'Terminal: git push origin main — Everything up-to-date')}</p>`, '');
  return lines.join('\n');
}

function previewCard(slug, alt, width = '100%') {
  return `<img src="cards/${slug}.svg" width="${width}" alt="${escapeXml(alt)}">`;
}

function buildPreview(projects, links) {
  const sections = [];
  for (const mode of ['light', 'dark']) {
    const card = (slug, alt) => previewCard(`${slug}-${mode}`, alt);
    sections.push(`<section class="${mode}"><h1>${mode} theme</h1>
      ${card('header', 'Profile header')}
      ${card('about', 'About / git log')}
      ${card('stack', 'Technology stack')}
      <div class="pair">${previewCard(`stats-${mode}`, 'GitHub activity statistics', '100%')}${previewCard(`languages-${mode}`, 'Language distribution', '100%')}</div>
      ${card('streak', 'Contribution streak')}
      ${projects.length ? card('projects-heading', 'Selected projects') : ''}
      ${projects.map((project, index) => previewCard(`project-${index + 1}-${mode}`, project.name, '100%')).join('')}
      <div class="links">${links.map((link) => previewCard(`link-${link.key}-${mode}`, `${link.label} link`, '23%')).join('')}</div>
      ${card('footer', 'Terminal footer')}
    </section>`);
  }
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeXml(config.name)} profile card preview</title><style>
*{box-sizing:border-box}body{margin:0;padding:24px;background:#ddd;font:14px system-ui,sans-serif}.themes{max-width:1280px;margin:0 auto}.light,.dark{padding:18px;margin:0 0 32px;border-radius:12px}.light{background:#fff;color:#1e0b0c}.dark{background:#090506;color:#fbf3ec}h1{font-size:16px;font-weight:600;margin:0 0 16px;text-transform:capitalize}img{height:auto;display:block;margin:0 auto 14px}.pair{display:grid;grid-template-columns:49% 49%;justify-content:space-between;align-items:start}.links{display:flex;justify-content:center;gap:12px;flex-wrap:wrap}.links img{margin:0 0 14px}@media(max-width:640px){body{padding:8px}.light,.dark{padding:8px}.pair{grid-template-columns:1fr}}
</style></head><body><main class="themes">${sections.join('\n')}</main></body></html>`;
}

await mkdir(cardsDir, { recursive: true });
const fullWidthCards = [
  ['header', 1280, 420, `${config.name} profile header`, drawHeader],
  ['about', 1280, 310, 'About me shown as a git log', drawAbout],
  ['stack', 1280, config.stack.length > 8 ? 244 : 160, 'Technology stack', drawStack],
  ['streak', 1280, 265, 'Contribution graph and streaks', drawStreak],
  ['footer', 1280, 152, 'Git push terminal footer', drawFooter]
];

for (const [slug, width, height, title, draw] of fullWidthCards) {
  await writeCard(slug, width, height, title, draw);
}
await writeCard('stats', 630, 310, 'GitHub activity statistics', drawStats);
await writeCard('languages', 630, 310, 'Programming language distribution', drawLanguages);

const projects = (config.projects ?? []).slice(0, 4);
if (projects.length) {
  await writeCard('projects-heading', 1280, 112, 'Selected projects', drawProjectHeading);
  for (let index = 0; index < projects.length; index += 1) {
    const project = projects[index];
    await writeCard(`project-${index + 1}`, 630, 180, `${project.name} project`, (theme) => drawProject(project, index, theme));
  }
}

const links = linkEntries();
for (let index = 0; index < links.length; index += 1) {
  const link = links[index];
  await writeCard(`link-${link.key}`, 270, 90, `${link.label} link`, (theme) => drawLink(link, theme, index));
}

await writeFile(resolve(rootDir, 'README.md'), buildReadme(projects, links));
await writeFile(resolve(profileDir, 'preview.html'), buildPreview(projects, links));
console.log(`Rendered ${fullWidthCards.length + 2 + projects.length + (projects.length ? 1 : 0) + links.length} card types in light and dark themes.`);
console.log(`Data source: ${isSample ? 'sample (labeled on data cards)' : 'GitHub GraphQL'}.`);
