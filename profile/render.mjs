import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import * as simpleIcons from 'simple-icons';
import subsetFont from 'subset-font';

const profileDir = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(profileDir, '..');
const cardsDir = resolve(profileDir, 'cards');
const config = JSON.parse(await readFile(resolve(profileDir, 'config.json'), 'utf8'));

function validateConfig() {
  for (const key of ['username', 'name', 'role', 'location', 'avatar']) {
    if (typeof config[key] !== 'string' || !config[key].trim()) {
      throw new Error(`profile/config.json requires a non-empty "${key}".`);
    }
  }
  if (config.name.length > 8) throw new Error('profile/config.json name must be at most 8 characters.');
  if (!Array.isArray(config.about) || !Array.isArray(config.stack)) {
    throw new Error('profile/config.json "about" and "stack" must be arrays.');
  }
  if (config.stack.length > 16) throw new Error('profile/config.json stack can contain at most 16 tools.');
  if (config.about.some((entry) => typeof entry.message !== 'string' || typeof entry.date !== 'string')) {
    throw new Error('Each about entry needs string "message" and "date" values.');
  }
}
validateConfig();

const latinFont = await readFile(resolve(rootDir, 'node_modules', '@fontsource', 'jetbrains-mono', 'files', 'jetbrains-mono-latin-400-normal.woff2'));
const extendedFont = await readFile(resolve(rootDir, 'node_modules', '@fontsource', 'jetbrains-mono', 'files', 'jetbrains-mono-latin-ext-400-normal.woff2'));
const palette = {
  dark: {
    card: '#0E1A15',
    border: '#2A4A3A',
    text: '#EEF5EF',
    muted: '#A3B8AA',
    green: '#4FBF85',
    gold: '#E0B65C',
    empty: '#182820',
    levels: ['#182820', '#244A35', '#32764C', '#4FBF85', '#8BE0AD']
  },
  light: {
    card: '#F7FAF6',
    border: '#CEDBCF',
    text: '#17291F',
    muted: '#607568',
    green: '#287B52',
    gold: '#A97820',
    empty: '#E8EEE7',
    levels: ['#E8EEE7', '#C8DEC9', '#91C3A1', '#4B996A', '#226A43']
  }
};
const languageColors = [
  ['#4FBF85', '#287B52'],
  ['#E0B65C', '#A97820'],
  ['#65B8D0', '#277D95'],
  ['#A999E8', '#705BB2'],
  ['#E49172', '#B45E42'],
  ['#D779A5', '#A74674']
];
const iconValues = Object.values(simpleIcons).filter((value) =>
  value && typeof value === 'object' && 'path' in value && 'title' in value
);

let data = null;
try {
  const contents = await readFile(resolve(profileDir, 'data', 'github.json'), 'utf8');
  const parsed = JSON.parse(contents);
  if (parsed.source?.startsWith('github')) data = parsed;
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}

function escapeXml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function text(x, y, value, options = {}) {
  const { size = 22, color = 'text', anchor = 'start', weight = 400, letterSpacing = 0, className = '' } = options;
  return `<text x="${x}" y="${y}" class="txt ${color} ${className}" font-size="${size}" font-weight="${weight}" letter-spacing="${letterSpacing}" text-anchor="${anchor}">${escapeXml(value)}</text>`;
}

function square(x, y, width, height, fill, options = {}) {
  const radius = options.radius ?? 3;
  const className = options.className ?? '';
  const delay = options.delay ?? 0;
  const stroke = options.stroke ? ` stroke="${options.stroke}"` : '';
  return `<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="${radius}" fill="${fill}" class="${className}" style="--delay:${delay.toFixed(3)}s"${stroke}/>`;
}

function fmt(value) {
  return Number.isFinite(value) ? value.toLocaleString('en-US') : '—';
}

function hashFor(message, date) {
  return createHash('sha1').update(`${date}:${message}`).digest('hex').slice(0, 7);
}

async function svgDocument(width, height, dark, title, markup, glyphs) {
  const theme = dark ? palette.dark : palette.light;
  const textGlyphs = [...markup.matchAll(/<text\b[^>]*>(.*?)<\/text>/gs)]
    .map((match) => match[1]
      .replaceAll('&amp;', '&')
      .replaceAll('&lt;', '<')
      .replaceAll('&gt;', '>')
      .replaceAll('&quot;', '"')
      .replaceAll('&apos;', "'"))
    .join('');
  const subsetChars = [...new Set(`${title}${glyphs.join('')}${textGlyphs}`)].join('');
  const latin = await subsetFont(latinFont, subsetChars, { targetFormat: 'woff2' });
  const extended = await subsetFont(extendedFont, subsetChars, { targetFormat: 'woff2' });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeXml(title)}">
<title>${escapeXml(title)}</title>
<style>
@font-face{font-family:JetBrains;src:url(data:font/woff2;base64,${latin.toString('base64')}) format('woff2')}
@font-face{font-family:JetBrainsExt;src:url(data:font/woff2;base64,${extended.toString('base64')}) format('woff2')}
.txt{font-family:JetBrains,JetBrainsExt,monospace;fill:${theme.text}}
.text{fill:${theme.text}}.muted{fill:${theme.muted}}.green{fill:${theme.green}}.gold{fill:${theme.gold}}
.panel{fill:${theme.card};stroke:${theme.border};stroke-width:2}
.wave{animation:wave 12s cubic-bezier(.22,1,.36,1) infinite;animation-delay:var(--delay,0s);transform-box:fill-box;transform-origin:center}
.scan{animation:scan 12s cubic-bezier(.22,1,.36,1) infinite}
.branch{animation:draw-line 12s cubic-bezier(.22,1,.36,1) infinite}
.cursor{animation:cursor 1s steps(2,end) infinite}
.cursor{transform-box:fill-box;transform-origin:center}
.circuit{animation:circuit-drift 18s ease-in-out infinite alternate}
.typing-line{opacity:0}
.typing-line-1{animation:type-one 12s ease-in-out infinite;opacity:1}
.typing-line-2{animation:type-two 12s ease-in-out infinite}
.typing-line-3{animation:type-three 12s ease-in-out infinite}
.radar-sweep{transform-origin:1120px 138px;animation:radar-turn 14s linear infinite}
.goal-shine{animation:goal-shine 8s cubic-bezier(.22,1,.36,1) infinite}
.current-step{animation:step-pulse 3s ease-in-out infinite}
.terminal-cursor{animation:cursor 1s steps(2,end) infinite}
@keyframes wave{0%,20%{opacity:1;transform:scale(1)}21%{opacity:.16;transform:scale(.78)}43%,88%{opacity:1;transform:scale(1)}100%{opacity:.58;transform:scale(.98)}}
@keyframes scan{0%,20%{opacity:0;transform:translateX(-650px)}43%{opacity:.32;transform:translateX(650px)}50%,100%{opacity:0;transform:translateX(700px)}}
@keyframes draw-line{0%,20%{stroke-dashoffset:300}43%,100%{stroke-dashoffset:0}}
@keyframes cursor{50%{opacity:0}}
@keyframes circuit-drift{from{transform:translateX(-7px)}to{transform:translateX(7px)}}
@keyframes type-one{0%,26%{opacity:1;clip-path:inset(0 0 0 0)}32%,100%{opacity:0;clip-path:inset(0 0 0 100%)}}
@keyframes type-two{0%,27%{opacity:0;clip-path:inset(0 100% 0 0)}34%,60%{opacity:1;clip-path:inset(0 0 0 0)}66%,100%{opacity:0;clip-path:inset(0 0 0 100%)}}
@keyframes type-three{0%,60%{opacity:0;clip-path:inset(0 100% 0 0)}67%,92%{opacity:1;clip-path:inset(0 0 0 0)}98%,100%{opacity:0;clip-path:inset(0 0 0 100%)}}
@keyframes radar-turn{to{transform:rotate(360deg)}}
@keyframes goal-shine{0%,45%{transform:translateX(-620px);opacity:0}55%{opacity:.35}72%{transform:translateX(620px);opacity:0}100%{transform:translateX(620px);opacity:0}}
@keyframes step-pulse{0%,100%{opacity:.65}50%{opacity:1}}
@media(prefers-reduced-motion:reduce){.wave,.scan,.branch,.cursor,.circuit,.typing-line,.radar-sweep,.goal-shine,.current-step,.terminal-cursor{animation:none!important;opacity:1!important;transform:none!important;stroke-dashoffset:0!important;clip-path:none!important}.scan,.goal-shine{opacity:0!important}.typing-line{opacity:0!important}.typing-line-1{opacity:1!important}.radar-sweep{opacity:.5!important}}
</style>
<rect class="panel" x="1" y="1" width="${width - 2}" height="${height - 2}" rx="20"/>
${markup}
</svg>`;
}

async function writeCard(name, width, height, title, draw) {
  for (const mode of ['light', 'dark']) {
    const theme = mode === 'dark' ? palette.dark : palette.light;
    const result = await draw(theme, mode);
    const svg = await svgDocument(width, height, mode === 'dark', title, result.markup, result.glyphs);
    await sharp(Buffer.from(svg)).metadata();
    await writeFile(resolve(cardsDir, `${name}-${mode}.svg`), svg);
  }
}

async function getAvatar() {
  const avatarPath = resolve(rootDir, config.avatar);
  const metadata = await sharp(avatarPath).metadata();
  const cropSize = Math.max(1, Math.min(Math.floor(metadata.width * 0.52), Math.floor(metadata.height * 0.30)));
  const left = Math.max(0, Math.floor((metadata.width - cropSize) * 0.76));
  const top = Math.min(metadata.height - cropSize, Math.max(0, Math.floor(metadata.height * 0.22)));
  const { data: pixels, info } = await sharp(avatarPath)
    .rotate()
    .extract({ left, top, width: cropSize, height: cropSize })
    .greyscale()
    .normalise()
    .linear(1.35, -42)
    .resize(48, 48, { fit: 'cover' })
    .raw()
    .toBuffer({ resolveWithObject: true });

  return Array.from({ length: 48 * 48 }, (_, index) => {
    const value = pixels[index * info.channels];
    return { empty: value >= 200, brightness: value };
  });
}

const avatar = await getAvatar();

const pixelFont = {
  A: ['01110','10001','10001','11111','10001','10001','10001'],
  K: ['10001','10010','10100','11000','10100','10010','10001'],
  M: ['10001','11011','10101','10101','10001','10001','10001'],
  U: ['10001','10001','10001','10001','10001','10001','01110']
};

async function drawHeader(theme) {
  const markup = [`<g class="circuit" fill="none" stroke="${theme.green}" stroke-width="2" opacity=".11"><path d="M0 38H150v34h84v-24h116v34h92M0 438h172v-31h95v20h98v-38h70M486 34h110v30h90v-18h125v36h88v-26h82v28h74M470 460h156v-28h104v18h128v-36h94v24h188"/><path d="M155 38v-22h64M232 72v22h52M660 64v-20h42M811 100v22h58M1031 56V28h70M706 432v-24h54M952 442h45v-20h54"/></g>`];
  const shades = [theme.empty, theme.levels[1], theme.levels[2], theme.levels[3], theme.levels[4], theme.gold, '#FFF0BD'];
  const cell = 8.2;
  const left = 42;
  const top = 58;
  avatar.forEach(({ empty, brightness }, index) => {
    if (empty) return;
    const row = Math.floor(index / 48);
    const col = index % 48;
    const shade = Math.min(6, Math.floor(brightness / 256 * 7));
    markup.push(square(left + col * cell, top + row * cell, 7.1, 7.1, shades[shade], {
      radius: 1.7,
      className: 'wave',
      delay: ((row + col) / 95) * 2.5
    }));
  });

  const gap = 4;
  const name = config.name.toUpperCase();
  const startX = 520;
  const size = Math.min(20, Math.max(8, Math.floor((1280 - 40 - startX) / (name.length * 6) - gap)));
  const step = size + gap;
  const startY = 96;
  const masks = [];
  for (let letter = 0; letter < name.length; letter += 1) {
    const pattern = pixelFont[name[letter]];
    if (!pattern) throw new Error(`Unsupported pixel-font character: ${name[letter]}`);
    for (let row = 0; row < 7; row += 1) {
      for (let col = 0; col < 5; col += 1) {
        const x = startX + letter * 6 * step + col * step;
        const y = startY + row * step;
        if (pattern[row][col] === '1') {
          masks.push(`<rect x="${x}" y="${y}" width="${size}" height="${size}" rx="3" fill="white"/>`);
          markup.push(square(x, y, size, size, theme.gold, {
            radius: 3,
            className: 'wave',
            delay: letter * 0.22 + (row * 5 + col) * 0.008
          }));
        } else if ((letter * 7 + row * 3 + col) % 5 === 0) {
          markup.push(square(x, y, size, size, theme.border, {
            radius: 3,
            className: 'wave',
            delay: (letter + row + col) * 0.014
          }));
        }
      }
    }
  }
  const nameWidth = name.length * 6 * step;
  markup.push(`<defs><linearGradient id="name-sweep"><stop offset="0" stop-color="${theme.card}" stop-opacity="0"/><stop offset=".5" stop-color="#FFFFFF" stop-opacity=".8"/><stop offset="1" stop-color="${theme.card}" stop-opacity="0"/></linearGradient><mask id="name-mask"><rect width="1280" height="500" fill="black"/>${masks.join('')}</mask></defs><rect x="${startX - 40}" y="${startY - 20}" width="${nameWidth + 40}" height="190" fill="url(#name-sweep)" mask="url(#name-mask)" class="scan"/>`);
  const taglines = ['C++ Programmer', 'Competitive programming', 'Learning network security'];
  taglines.forEach((tagline, index) => markup.push(text(520, 288, tagline, {
    size: 26,
    color: 'text',
    className: `typing-line typing-line-${index + 1}`
  })));
  markup.push(text(520, 335, config.location, { size: 24, color: 'muted' }));
  markup.push(text(520, 382, `@${config.username}`, { size: 24, color: 'green' }));
  return { markup: markup.join(''), glyphs: [name, ...taglines, config.location, config.username] };
}

async function drawGoal(theme) {
  const goal = config.goal;
  const targetMask = `<text x="640" y="132" text-anchor="middle" font-family="JetBrains,monospace" font-size="31" font-weight="700" fill="white">${escapeXml(goal.target)}</text>`;
  const markup = [
    text(56, 58, goal.title, { size: 28, color: 'gold' }),
    `<defs><linearGradient id="goal-shine-gradient"><stop offset="0" stop-color="${theme.card}" stop-opacity="0"/><stop offset=".5" stop-color="${theme.gold}" stop-opacity=".9"/><stop offset="1" stop-color="${theme.card}" stop-opacity="0"/></linearGradient><mask id="goal-shine-mask"><rect width="1280" height="250" fill="black"/>${targetMask}</mask></defs>`,
    text(640, 132, goal.target, { size: 31, anchor: 'middle', weight: 700 }),
    `<rect x="270" y="90" width="740" height="62" fill="url(#goal-shine-gradient)" mask="url(#goal-shine-mask)" class="goal-shine"/>`
  ];
  markup.push(`<g fill="none" stroke="${theme.border}" stroke-width="2"><circle cx="1120" cy="138" r="62"/><circle cx="1120" cy="138" r="42"/><circle cx="1120" cy="138" r="22"/><path d="M1045 138h150M1120 63v150"/></g><path d="M1120 138L1120 69A69 69 0 0 1 1189 138Z" fill="${theme.green}" opacity=".12"/><path d="M1120 138V69" stroke="${theme.gold}" stroke-width="3" class="radar-sweep"/><circle cx="1120" cy="138" r="4" fill="${theme.gold}"/>`);
  return { markup: markup.join(''), glyphs: [goal.title, goal.target] };
}

async function drawRoadmap(theme) {
  const markup = [text(42, 44, 'ROADMAP', { size: 24 })];
  const centers = [145, 475, 805, 1135];
  const y = 112;
  markup.push(`<path d="M${centers[0]} ${y}H${centers[3]}" fill="none" stroke="${theme.green}" stroke-width="3"/>`);
  for (let index = 0; index < centers.length - 1; index += 1) {
    const x = (centers[index] + centers[index + 1]) / 2;
    markup.push(`<path d="m${x - 7} ${y - 7} 8 7-8 7" fill="none" stroke="${theme.green}" stroke-width="2"/>`);
  }
  centers.forEach((center, index) => {
    if (index === 1) {
      markup.push(`<circle cx="${center}" cy="${y}" r="16" fill="none" stroke="${theme.gold}" stroke-width="3" class="current-step"/>`);
      markup.push(`<circle cx="${center}" cy="${y}" r="8" fill="${theme.gold}"/>`);
    } else {
      markup.push(`<circle cx="${center}" cy="${y}" r="8" fill="${theme.card}" stroke="${theme.green}" stroke-width="3"/>`);
    }
  });
  markup.push(text(centers[0], 168, 'C++ basics', { size: 20, anchor: 'middle' }));
  markup.push(text(centers[1], 168, 'HSG9 Informatics', { size: 20, color: 'gold', anchor: 'middle' }));
  markup.push(text(centers[2], 168, 'High school', { size: 20, anchor: 'middle' }));
  markup.push(text(centers[3], 158, 'Học viện An ninh', { size: 20, anchor: 'middle' }));
  markup.push(text(centers[3], 184, 'Nhân dân', { size: 20, anchor: 'middle' }));
  return {
    markup: markup.join(''),
    glyphs: ['ROADMAP', 'C++ basics', 'HSG9 Informatics', 'High school', 'Học viện An ninh', 'Nhân dân']
  };
}

async function drawLearning(theme) {
  const markup = [text(42, 44, 'NOW LEARNING', { size: 24 })];
  const items = ['Algorithms', 'Data Structures', 'Network basics', 'Linux CLI'];
  const icons = [
    '<path d="M8 92h20m-20 0v-18m10 18V64m10 28V52" stroke-width="4"/>',
    '<path d="M12 57 24 75 12 93m0-36v36m0-18h25" stroke-width="3"/><circle cx="12" cy="57" r="4"/><circle cx="24" cy="75" r="4"/><circle cx="12" cy="93" r="4"/><circle cx="37" cy="75" r="4"/>',
    '<path d="M12 61h25v20c0 10-8 15-12 17-5-2-13-7-13-17z" stroke-width="3"/><path d="m18 78 5 5 9-10" stroke-width="3"/>',
    '<path d="m13 63-12 12 12 12m21-24 12 12-12 12M29 59l-8 32" stroke-width="3"/>'
  ];
  const tileWidth = 276;
  const start = 32;
  const gap = 34;
  items.forEach((item, index) => {
    const x = start + index * (tileWidth + gap);
    markup.push(`<rect x="${x}" y="66" width="${tileWidth}" height="100" rx="14" fill="${theme.card}" stroke="${theme.border}" stroke-width="2"/>`);
    markup.push(`<g transform="translate(${x + 20} 0)" fill="none" stroke="${index === 1 ? theme.gold : theme.green}" stroke-linecap="round" stroke-linejoin="round">${icons[index]}</g>`);
    markup.push(text(x + 90, 125, item, { size: 21 }));
  });
  return { markup: markup.join(''), glyphs: ['NOW LEARNING', ...items] };
}

async function drawAbout(theme) {
  const markup = [
    text(42, 45, 'ABOUT / TERMINAL LOG', { size: 24 }),
    text(1238, 45, '$ git log --graph', { size: 20, color: 'muted', anchor: 'end' })
  ];
  const entries = config.about;
  if (entries.length) {
    const firstY = 112;
    const gapY = 80;
    markup.push(`<path d="M70 ${firstY - 20}V${firstY + (entries.length - 1) * gapY + 20}" fill="none" stroke="${theme.green}" stroke-width="3" stroke-dasharray="300" class="branch"/>`);
    entries.forEach((entry, index) => {
      const y = firstY + index * gapY;
      const hash = hashFor(entry.message, entry.date);
      markup.push(square(62, y - 8, 16, 16, index === 0 ? theme.gold : theme.green, { radius: 8, className: 'wave', delay: index * 0.12 }));
      markup.push(text(102, y + 6, hash, { size: 20, color: 'muted' }));
      markup.push(text(202, y + 6, entry.message, { size: 20 }));
      markup.push(text(202, y + 34, entry.date, { size: 20, color: 'muted' }));
      if (index === 0) markup.push(text(1238, y + 34, '(HEAD -> main)', { size: 20, color: 'gold', anchor: 'end' }));
    });
  } else {
    markup.push(text(70, 125, 'No about entries configured.', { size: 22, color: 'muted' }));
  }
  return { markup: markup.join(''), glyphs: ['ABOUT / TERMINAL LOG', '$ git log --graph', ...entries.flatMap((entry) => [entry.message, entry.date]), '(HEAD -> main)'] };
}

function findIcon(name) {
  const key = name.toLowerCase().replace(/[^a-z0-9]/g, '');
  const aliases = { 'c++': 'cplusplus' };
  const target = aliases[name.toLowerCase()] ?? key;
  return iconValues.find((icon) =>
    (icon.slug ?? '').toLowerCase().replace(/[^a-z0-9]/g, '') === target ||
    icon.title.toLowerCase().replace(/[^a-z0-9]/g, '') === target
  );
}

function iconMarkup(name, x, y, size, theme) {
  const icon = findIcon(name);
  if (!icon) {
    return `<g transform="translate(${x} ${y}) scale(${size / 24})" fill="none" stroke="${theme.green}" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7.5 12 3l8 4.5v9L12 21l-8-4.5z"/><path d="m4.5 7.7 7.5 4.4 7.5-4.4M12 12v8.5"/></g>`;
  }
  return `<g transform="translate(${x} ${y}) scale(${size / 24})" fill="${theme.green}"><path d="${icon.path}"/></g>`;
}

async function drawStack(theme) {
  const markup = [text(42, 46, 'TECH STACK', { size: 24 })];
  const tileW = 280;
  const tileH = 150;
  const gap = 24;
  const full = config.stack.length * tileW + Math.max(0, config.stack.length - 1) * gap;
  const startX = (1280 - full) / 2;
  config.stack.forEach((name, index) => {
    const x = startX + index * (tileW + gap);
    markup.push(`<g class="wave" style="--delay:${(index * 0.16).toFixed(3)}s">`);
    markup.push(`<rect x="${x}" y="74" width="${tileW}" height="${tileH}" rx="16" fill="${theme.card}" stroke="${theme.border}" stroke-width="2"/>`);
    markup.push(iconMarkup(name, x + tileW / 2 - 28, 92, 56, theme));
    markup.push(text(x + tileW / 2, 198, name, { size: 25, anchor: 'middle' }));
    markup.push('</g>');
  });
  if (!config.stack.length) markup.push(text(640, 145, 'No technologies configured.', { size: 24, color: 'muted', anchor: 'middle' }));
  return { markup: markup.join(''), glyphs: ['TECH STACK', ...config.stack, 'No technologies configured.'] };
}

const metricDefinitions = [
  ['COMMITS', (metrics) => metrics.commits],
  ['PULLS', (metrics) => metrics.pullRequests],
  ['ISSUES', (metrics) => metrics.issues],
  ['STARS', (metrics) => metrics.stars],
  ['REPOS', (metrics) => metrics.repositories]
];

async function drawStats(theme) {
  const markup = [text(26, 46, 'GITHUB STATS', { size: 26 })];
  const positions = [
    [24, 82], [224, 82], [424, 82],
    [124, 238], [324, 238]
  ];
  if (!data?.metrics) {
    metricDefinitions.forEach(([label], index) => {
      const [x, y] = positions[index];
      markup.push(`<rect x="${x}" y="${y}" width="180" height="132" rx="14" fill="${theme.card}" stroke="${theme.border}" stroke-width="2"/>`);
      markup.push(text(x + 90, y + 59, '—', { size: 36, color: 'muted', anchor: 'middle' }));
      markup.push(text(x + 90, y + 105, label, { size: 26, color: 'muted', anchor: 'middle' }));
    });
    markup.push(text(315, 397, 'DATA NOT FETCHED', { size: 20, color: 'muted', anchor: 'middle' }));
    return { markup: markup.join(''), glyphs: ['GITHUB STATS', 'DATA NOT FETCHED', ...metricDefinitions.map(([label]) => label), '—'] };
  }
  metricDefinitions.forEach(([label, valueFor], index) => {
    const [x, y] = positions[index];
    const value = valueFor(data.metrics);
    markup.push(`<rect x="${x}" y="${y}" width="180" height="132" rx="14" fill="${theme.card}" stroke="${theme.border}" stroke-width="2"/>`);
    markup.push(text(x + 90, y + 59, fmt(value), { size: 36, anchor: 'middle', weight: 700 }));
    markup.push(text(x + 90, y + 105, label, { size: 25, color: 'muted', anchor: 'middle' }));
  });
  return { markup: markup.join(''), glyphs: ['GITHUB STATS', ...metricDefinitions.map(([label, getter]) => `${label}${fmt(getter(data.metrics))}`)] };
}

const languagePalette = [
  ['#4FBF85', '#287B52'],
  ['#E0B65C', '#A97820'],
  ['#58B6D2', '#267B91'],
  ['#9E8AE5', '#6C58AF'],
  ['#E68E70', '#B65F43'],
  ['#D774A3', '#A74674'],
  ['#72B8A4', '#39816D']
];

function languageShares(languages) {
  const sorted = (languages ?? []).filter((item) => item.bytes > 0).sort((a, b) => b.bytes - a.bytes);
  if (!sorted.length) return [];
  const visible = sorted.length <= 6 ? sorted : sorted.slice(0, 5);
  const other = sorted.slice(visible.length).reduce((sum, item) => sum + item.bytes, 0);
  if (other) visible.push({ name: 'Other', bytes: other });
  const total = visible.reduce((sum, item) => sum + item.bytes, 0);
  const result = visible.map((item, index) => {
    const exact = item.bytes / total * 100;
    return { ...item, index, percent: Math.floor(exact), remainder: exact % 1 };
  });
  let remaining = 100 - result.reduce((sum, item) => sum + item.percent, 0);
  [...result].sort((a, b) => b.remainder - a.remainder).slice(0, remaining).forEach((item) => {
    result[item.index].percent += 1;
  });
  return result;
}

async function drawLanguages(theme, mode) {
  const markup = [text(26, 46, 'LANGUAGES', { size: 26 })];
  const shares = languageShares(data?.languages);
  let slot = 0;
  if (!shares.length) {
    for (; slot < 100; slot += 1) {
      const x = 27 + (slot % 10) * 19;
      const y = 77 + Math.floor(slot / 10) * 19;
      markup.push(square(x, y, 15, 15, theme.empty, { radius: 3 }));
    }
    markup.push(text(272, 214, 'No language data yet', { size: 26, color: 'muted' }));
    return { markup: markup.join(''), glyphs: ['LANGUAGES', 'No language data yet'] };
  }
  shares.forEach((item, index) => {
    for (let count = 0; count < item.percent; count += 1) {
      const x = 27 + (slot % 10) * 19;
      const y = 77 + Math.floor(slot / 10) * 19;
      markup.push(square(x, y, 15, 15, languagePalette[index % languagePalette.length][mode === 'dark' ? 0 : 1], {
        radius: 3,
        className: 'wave',
        delay: slot * 0.004
      }));
      slot += 1;
    }
  });
  while (slot < 100) {
    const x = 27 + (slot % 10) * 19;
    const y = 77 + Math.floor(slot / 10) * 19;
    markup.push(square(x, y, 15, 15, theme.empty, { radius: 3 }));
    slot += 1;
  }
  shares.forEach((item, index) => {
    const y = 92 + index * 52;
    markup.push(square(254, y - 20, 20, 20, languagePalette[index % languagePalette.length][mode === 'dark' ? 0 : 1], { radius: 4 }));
    markup.push(text(288, y, item.name, { size: 26 }));
    markup.push(text(596, y, `${item.percent}%`, { size: 26, color: 'muted', anchor: 'end' }));
  });
  return { markup: markup.join(''), glyphs: ['LANGUAGES', ...shares.map((item) => `${item.name} ${item.percent}%`)] };
}

function calculateStreaks(days) {
  let best = { count: 0, start: null, end: null };
  let active = { count: 0, start: null, end: null };
  for (const day of days) {
    if (day.contributionCount > 0) {
      if (!active.count) active.start = day.date;
      active.end = day.date;
      active.count += 1;
      if (active.count > best.count) best = { ...active };
    } else {
      active = { count: 0, start: null, end: null };
    }
  }
  let current = { count: 0, start: null, end: null };
  for (let index = days.length - 1; index >= 0 && days[index].contributionCount > 0; index -= 1) {
    if (!current.count) current.end = days[index].date;
    current.start = days[index].date;
    current.count += 1;
  }
  return { longest: best, current };
}

async function drawStreak(theme) {
  const markup = [
    text(42, 44, 'CONTRIBUTION STREAK', { size: 26 }),
    text(42, 76, 'LAST YEAR  ·  EACH SQUARE IS ONE DAY', { size: 20, color: 'muted' })
  ];
  const days = data?.calendar ?? [];
  const startDate = days[0] ? new Date(`${days[0].date}T00:00:00Z`) : null;
  const firstWeekday = startDate?.getUTCDay() ?? 0;
  const x0 = 40;
  const y0 = 126;
  const step = 22;
  const squareSize = 16;
  const max = Math.max(1, ...days.map((day) => day.contributionCount));
  const positionByDate = new Map();

  for (let index = 0; index < (days.length || 364); index += 1) {
    const date = new Date(startDate ?? Date.UTC(2025, 0, 1));
    date.setUTCDate(date.getUTCDate() + index);
    const key = date.toISOString().slice(0, 10);
    const weekday = date.getUTCDay();
    const column = Math.floor((index + firstWeekday) / 7);
    const dataDay = days.find((day) => day.date === key);
    const count = dataDay?.contributionCount ?? 0;
    const level = count ? Math.min(4, Math.ceil(count / max * 4)) : 0;
    const x = x0 + column * step;
    const y = y0 + weekday * step;
    positionByDate.set(key, { x, y, index });
    markup.push(square(x, y, squareSize, squareSize, theme.levels[level], {
      radius: 2,
      className: dataDay ? 'wave' : '',
      delay: (column + weekday) / 60 * 2.5
    }));
    if (date.getUTCDate() === 1) {
      markup.push(text(x - 1, 112, date.toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' }), {
        size: 20,
        color: 'muted'
      }));
    }
  }

  let streaks = { current: null, longest: null };
  if (days.length === 0) {
    markup.push(text(40, 300, 'Awaiting GitHub contribution data', { size: 22, color: 'muted' }));
  } else {
    streaks = data.streaks ?? calculateStreaks(days);
    if (streaks.longest?.start && streaks.longest?.end) {
      const first = new Date(`${streaks.longest.start}T00:00:00Z`);
      const last = new Date(`${streaks.longest.end}T00:00:00Z`);
      for (let date = new Date(first), delay = 0; date <= last; date.setUTCDate(date.getUTCDate() + 1), delay += 0.025) {
        const point = positionByDate.get(date.toISOString().slice(0, 10));
        if (point) markup.push(square(point.x - 2, point.y - 2, 15, 15, 'none', {
          radius: 3,
          stroke: theme.gold,
          className: 'wave',
          delay
        }));
      }
    }
  }
  const total = data?.totalContributions ?? (days.length ? days.reduce((sum, day) => sum + day.contributionCount, 0) : null);
  const stats = [
    ['TOTAL CONTRIBUTIONS', total === null ? '—' : fmt(total), total === null ? 'NO DATA AVAILABLE' : 'LAST 365 DAYS'],
    ['CURRENT STREAK', days.length ? `${streaks.current?.count ?? 0} DAYS` : '—', streaks.current?.start ? `${streaks.current.start} — ${streaks.current.end}` : days.length ? 'NO ACTIVE STREAK' : 'NO DATA AVAILABLE'],
    ['LONGEST STREAK', days.length ? `${streaks.longest?.count ?? 0} DAYS` : '—', streaks.longest?.start ? `${streaks.longest.start} — ${streaks.longest.end}` : days.length ? 'NO STREAK RECORDED' : 'NO DATA AVAILABLE']
  ];
  stats.forEach(([label, value, date], index) => {
    const center = 230 + index * 410;
    markup.push(text(center, 350, label, { size: 21, color: 'muted', anchor: 'middle' }));
    markup.push(text(center, 390, value, { size: 30, color: index === 2 ? 'gold' : 'text', anchor: 'middle' }));
    markup.push(text(center, 423, date, { size: 20, color: 'muted', anchor: 'middle' }));
  });
  return { markup: markup.join(''), glyphs: ['CONTRIBUTION STREAK', 'LAST YEAR EACH SQUARE IS ONE DAY', 'Awaiting GitHub contribution data', 'TOTAL CONTRIBUTIONS', 'CURRENT STREAK', 'LONGEST STREAK', ...(data?.calendar ?? []).map((day) => day.date)] };
}

function picture(name, alt, width = '100%') {
  return `<picture><source media="(prefers-color-scheme: dark)" srcset="profile/cards/${name}-dark.svg"><img src="profile/cards/${name}-light.svg" width="${width}" alt="${escapeXml(alt)}"></picture>`;
}

async function drawFooter() {
  return {
    markup: [
      text(44, 76, '$ ./never_give_up', { size: 24, color: 'green' }),
      text(300, 76, '▌', { size: 24, color: 'gold', className: 'terminal-cursor' })
    ].join(''),
    glyphs: ['$ ./never_give_up', '▌']
  };
}

function createReadme() {
  return [
    '<!-- Generated by profile/render.mjs; edit profile/config.json for profile details. -->',
    '',
    `<p align="center">${picture('header', `${config.name} — ${config.role}, ${config.location}`)}</p>`,
    '',
    `<p align="center">${picture('goal', 'Mục tiêu của mình: Học viện An ninh Nhân dân')}</p>`,
    '',
    `<p align="center">${picture('roadmap', 'Roadmap: C++ basics, HSG9 Informatics, high school, Học viện An ninh Nhân dân')}</p>`,
    '',
    `<p align="center">${picture('learning', 'Now learning: Algorithms, Data Structures, Network basics, Linux CLI')}</p>`,
    '',
    `<p align="center">${picture('about', 'Commit-style about entries from profile configuration')}</p>`,
    '',
    `<p align="center">${picture('stack', `Tech stack: ${config.stack.join(', ')}`)}</p>`,
    '',
    `<p align="center">${picture('stats', 'GitHub stats: commits, pull requests, issues, stars and public repositories', '49%')} ${picture('languages', 'Programming language distribution in a 100-square grid', '49%')}</p>`,
    '',
    `<p align="center">${picture('streak', 'Year contribution graph, total contributions, current streak and longest streak')}</p>`,
    '',
    `<p align="center">${picture('footer', 'Terminal: $ ./never_give_up')}</p>`,
    ''
  ].join('\n');
}

function createPreview() {
  const sections = [];
  for (const mode of ['light', 'dark']) {
    const card = (name, alt) => `<img src="cards/${name}-${mode}.svg" width="100%" alt="${escapeXml(alt)}">`;
    sections.push(`<section class="${mode}"><h1>${mode} preview</h1>
${card('header', 'Profile header')}
${card('goal', 'Personal goal')}
${card('roadmap', 'Roadmap')}
${card('learning', 'Now learning')}
${card('about', 'About and terminal log')}
${card('stack', 'Tech stack')}
<div class="pair">${card('stats', 'GitHub statistics')}${card('languages', 'Languages')}</div>
${card('streak', 'Contribution streak')}
${card('footer', 'Terminal footer')}
</section>`);
  }
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeXml(config.name)} profile preview</title><style>
*{box-sizing:border-box}body{margin:0;padding:24px;background:#CBD5CC;font:16px system-ui,sans-serif}.themes{max-width:1316px;margin:0 auto}.light,.dark{padding:18px;margin:0 0 32px;border-radius:20px}.light{background:#F0F4EE;color:#17291F}.dark{background:#08110D;color:#EEF5EF}h1{font:600 18px system-ui,sans-serif;margin:0 0 16px}img{display:block;height:auto;margin:0 auto 16px}.pair{display:flex;justify-content:space-between;gap:2%;align-items:flex-start}.pair img{width:49%;margin:0 0 16px}@media(max-width:720px){body{padding:8px}.light,.dark{padding:8px}.pair{display:block}.pair img{width:100%}}
</style></head><body><main class="themes">${sections.join('\n')}</main></body></html>`;
}

await mkdir(cardsDir, { recursive: true });
for (const entry of await readdir(cardsDir, { withFileTypes: true })) {
  if (entry.isFile() && entry.name.endsWith('.svg')) await unlink(resolve(cardsDir, entry.name));
}

const cards = [
  ['header', 1280, 500, 'Profile identity', drawHeader],
  ['goal', 1280, 250, 'Personal goal', drawGoal],
  ['roadmap', 1280, 220, 'Learning roadmap', drawRoadmap],
  ['learning', 1280, 190, 'Now learning', drawLearning],
  ['about', 1280, Math.max(220, 96 + config.about.length * 80), 'About and terminal log', drawAbout],
  ['stack', 1280, 250, 'Technology stack', drawStack],
  ['stats', 630, 410, 'GitHub statistics', drawStats],
  ['languages', 630, 410, 'Language distribution', drawLanguages],
  ['streak', 1280, 465, 'Contribution streak', drawStreak],
  ['footer', 1280, 130, 'Never give up terminal', drawFooter]
];
for (const card of cards) await writeCard(...card);

await writeFile(resolve(rootDir, 'README.md'), createReadme());
await writeFile(resolve(profileDir, 'preview.html'), createPreview());
console.log(`Rendered ${cards.length} card types (${cards.length * 2} SVGs); GitHub data ${data ? 'loaded' : 'unavailable, showing empty states'}.`);
