import { mkdir, readdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import * as simpleIcons from 'simple-icons';
import subsetFont from 'subset-font';

const profileDir = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(profileDir, '..');
const cardsDir = resolve(profileDir, 'cards');
const config = JSON.parse(await readFile(resolve(profileDir, 'config.json'), 'utf8'));

function requireConfig() {
  for (const field of ['username', 'name', 'role', 'location', 'avatar']) {
    if (typeof config[field] !== 'string' || !config[field].trim()) {
      throw new Error(`profile/config.json is missing required "${field}".`);
    }
  }
  config.stack = Array.isArray(config.stack) ? config.stack.slice(0, 16) : [];
  config.about = Array.isArray(config.about) ? config.about.slice(0, 4) : [];
  config.projects = Array.isArray(config.projects) ? config.projects.slice(0, 4) : [];
  config.social = config.social && typeof config.social === 'object' ? config.social : {};
  config.labels = config.labels && typeof config.labels === 'object' ? config.labels : {};
  config.accent = config.accent || '#D5AE60';
}
requireConfig();

const fontPath = resolve(rootDir, 'node_modules', '@fontsource', 'jetbrains-mono', 'files', 'jetbrains-mono-latin-400-normal.woff2');
const fontBuffer = await readFile(fontPath);

const palette = {
  light: {
    card: '#FAFBF6',
    page: '#F4F5EF',
    border: '#D7DDCF',
    primary: '#173F32',
    secondary: '#536B5D',
    accent: '#B58A3A',
    text: '#17251F',
    muted: '#718075',
    squares: ['#E5E9DF', '#C5D7C3', '#8BB99A', '#39845F', '#15583B']
  },
  dark: {
    card: '#101C18',
    page: '#080F0D',
    border: '#23382E',
    primary: '#4D9271',
    secondary: '#83A995',
    accent: '#D5AE60',
    text: '#E9F0E9',
    muted: '#82968A',
    squares: ['#14251E', '#1D4832', '#276C49', '#3D9965', '#74C994']
  }
};

let data = null;
try {
  data = JSON.parse(await readFile(resolve(profileDir, 'data', 'github.json'), 'utf8'));
  if (data?.source !== 'github') data = null;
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

function tx(x, y, value, options = {}) {
  const size = options.size ?? 16;
  const fill = options.fill ?? 'text';
  const anchor = options.anchor ?? 'start';
  const weight = options.weight ?? 400;
  return `<text x="${x}" y="${y}" class="txt ${fill}" font-size="${size}" font-weight="${weight}" text-anchor="${anchor}">${escapeXml(value)}</text>`;
}

function rect(x, y, width, height, fill, options = {}) {
  const radius = options.radius ?? 3;
  const delay = options.delay ?? 0;
  const stroke = options.stroke ? ` stroke="${options.stroke}"` : '';
  const className = options.className ?? '';
  const style = className ? ` style="--delay:${delay.toFixed(3)}s"` : '';
  return `<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="${radius}" fill="${fill}" class="${className}"${style}${stroke}/>`;
}

function formatCount(value) {
  return Number.isFinite(value) ? value.toLocaleString('en-US') : '—';
}

function formatGMT7(value) {
  if (!value) return '—';
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Ho_Chi_Minh',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).format(new Date(value));
}

function deterministicId(value) {
  return createHash('sha1').update(value).digest('hex').slice(0, 8).toUpperCase();
}

async function avatarPixels() {
  const imagePath = resolve(rootDir, config.avatar);
  try {
    const { data: pixels, info } = await sharp(imagePath)
      .rotate()
      .resize(40, 40, { fit: 'cover', position: 'attention' })
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const corners = [0, 39, 39 * 40, 40 * 40 - 1];
    const background = [0, 1, 2].map((channel) =>
      corners.reduce((sum, index) => sum + pixels[index * info.channels + channel], 0) / corners.length
    );
    return {
      placeholder: false,
      pixels: Array.from({ length: 1600 }, (_, index) => {
        const pixel = [0, 1, 2].map((channel) => pixels[index * info.channels + channel]);
        const distance = Math.sqrt(pixel.reduce((sum, value, channel) => sum + (value - background[channel]) ** 2, 0));
        const brightness = pixel[0] * 0.299 + pixel[1] * 0.587 + pixel[2] * 0.114;
        return { empty: distance < 36, brightness };
      })
    };
  } catch {
    return { placeholder: true, pixels: [] };
  }
}

const avatar = await avatarPixels();

const icons = Object.values(simpleIcons).filter((value) =>
  value && typeof value === 'object' && 'path' in value && 'title' in value
);

function lookupIcon(label) {
  const key = label.toLowerCase().replace(/[^a-z0-9]/g, '');
  return icons.find((icon) => {
    const slug = (icon.slug ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const title = icon.title.toLowerCase().replace(/[^a-z0-9]/g, '');
    return key === slug || key === title;
  });
}

function iconMarkup(label, x, y, size, theme) {
  const icon = lookupIcon(label);
  if (!icon) {
    return `<g transform="translate(${x} ${y}) scale(${size / 24})" fill="none" stroke="${theme.text}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7.5 12 3l8 4.5v9L12 21l-8-4.5z"/><path d="M4.5 7.7l7.5 4.4 7.5-4.4M12 12v8.5"/></g>`;
  }
  return `<g transform="translate(${x} ${y}) scale(${size / 24})" fill="${theme.text}"><path d="${icon.path}"/></g>`;
}

async function svgDocument(width, height, dark, title, body, glyphs) {
  const theme = dark ? palette.dark : palette.light;
  const subFont = await subsetFont(fontBuffer, [...new Set(glyphs.join(' '))].join(''), { targetFormat: 'woff2' });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeXml(title)}">
<title>${escapeXml(title)}</title>
<style>
@font-face{font-family:JetBrains;src:url(data:font/woff2;base64,${subFont.toString('base64')}) format('woff2');font-weight:100 900}
.txt{font-family:JetBrains,monospace;fill:${theme.text}}
.text{fill:${theme.text}}.muted{fill:${theme.muted}}.secondary{fill:${theme.secondary}}.primary{fill:${theme.primary}}.accent{fill:${theme.accent}}
.card{fill:${theme.card};stroke:${theme.border};stroke-width:2}
.pop{animation:square-cycle 12s steps(1,end) infinite;animation-delay:var(--delay,0s);transform-box:fill-box;transform-origin:center}
.flip{animation:flip-cycle 12s ease-in-out infinite;animation-delay:var(--delay,0s);transform-box:fill-box;transform-origin:center}
.drop{animation:drop-cycle 12s ease-in-out infinite;animation-delay:var(--delay,0s);transform-box:fill-box;transform-origin:center}
.branch{animation:branch-cycle 12s ease-in-out infinite}
.scan{animation:scan-cycle 12s ease-in-out infinite}
@keyframes square-cycle{0%,64%{opacity:1;transform:scale(1)}66%,73%{opacity:.12;transform:scale(.45)}75%,100%{opacity:1;transform:scale(1)}}
@keyframes flip-cycle{0%,64%{opacity:1;transform:rotateY(0deg)}66%,73%{opacity:.08;transform:rotateY(90deg)}75%,100%{opacity:1;transform:rotateY(0deg)}}
@keyframes drop-cycle{0%,64%{opacity:1;transform:translateY(0)}66%,73%{opacity:.1;transform:translateY(-22px)}75%,100%{opacity:1;transform:translateY(0)}}
@keyframes branch-cycle{0%,64%{stroke-dashoffset:0}66%,73%{stroke-dashoffset:360}75%,100%{stroke-dashoffset:0}}
@keyframes scan-cycle{0%,100%{transform:translateX(-500px);opacity:0}74%{opacity:.18}82%{transform:translateX(700px);opacity:.35}}
@media(prefers-reduced-motion:reduce){.pop,.flip,.drop,.scan{animation:none!important;opacity:1!important;transform:none!important}.branch{animation:none!important;stroke-dashoffset:0!important}}
</style>
<rect class="card" x="1" y="1" width="${width - 2}" height="${height - 2}" rx="18"/>
${body}
</svg>`;
}

async function writeCard(name, width, height, title, draw) {
  for (const mode of ['light', 'dark']) {
    const dark = mode === 'dark';
    const theme = dark ? palette.dark : palette.light;
    const result = await draw(theme, dark);
    const svg = await svgDocument(width, height, dark, title, result.body, result.glyphs);
    await writeFile(resolve(cardsDir, `${name}-${mode}.svg`), svg);
    await sharp(Buffer.from(svg)).png().toBuffer();
  }
}

const patterns = {
  A:['01110','10001','10001','11111','10001','10001','10001'],
  B:['11110','10001','10001','11110','10001','10001','11110'],
  C:['01111','10000','10000','10000','10000','10000','01111'],
  D:['11110','10001','10001','10001','10001','10001','11110'],
  E:['11111','10000','10000','11110','10000','10000','11111'],
  G:['01111','10000','10000','10111','10001','10001','01111'],
  H:['10001','10001','10001','11111','10001','10001','10001'],
  I:['11111','00100','00100','00100','00100','00100','11111'],
  K:['10001','10010','10100','11000','10100','10010','10001'],
  L:['10000','10000','10000','10000','10000','10000','11111'],
  M:['10001','11011','10101','10101','10001','10001','10001'],
  N:['10001','11001','10101','10011','10001','10001','10001'],
  O:['01110','10001','10001','10001','10001','10001','01110'],
  P:['11110','10001','10001','11110','10000','10000','10000'],
  R:['11110','10001','10001','11110','10100','10010','10001'],
  S:['01111','10000','10000','01110','00001','00001','11110'],
  T:['11111','00100','00100','00100','00100','00100','00100'],
  U:['10001','10001','10001','10001','10001','10001','01110'],
  V:['10001','10001','10001','10001','10001','01010','00100'],
  W:['10001','10001','10001','10101','10101','10101','01010'],
  X:['10001','10001','01010','00100','01010','10001','10001'],
  Y:['10001','10001','01010','00100','00100','00100','00100'],
  Z:['11111','00001','00010','00100','01000','10000','11111'],
  ' ':['00000','00000','00000','00000','00000','00000','00000']
};

async function drawHeader(theme) {
  const body = [tx(44, 38, 'DIGITAL IDENTITY', { size: 13, fill: 'accent' })];
  const label = config.labels?.systemStatus ?? 'SYSTEM STATUS: ONLINE';
  body.push(tx(1236, 38, label, { size: 11, fill: 'muted', anchor: 'end' }));
  body.push(tx(44, 60, `ID-${deterministicId(config.username).slice(0, 8)} · ${config.username}`, { size: 10, fill: 'muted' }));

  for (let x = 40; x < 440; x += 24) {
    body.push(`<path d="M${x} 80V390" stroke="${theme.border}" stroke-width="1" opacity=".45"/>`);
  }
  for (let y = 80; y < 390; y += 24) {
    body.push(`<path d="M40 ${y}H440" stroke="${theme.border}" stroke-width="1" opacity=".45"/>`);
  }

  if (avatar.placeholder) {
    body.push(rect(75, 82, 336, 276, theme.squares[0], { radius: 12 }));
    body.push(tx(243, 220, 'PORTRAIT PLACEHOLDER', { size: 12, fill: 'muted', anchor: 'middle' }));
  } else {
    for (let index = 0; index < avatar.pixels.length; index += 1) {
      const pixel = avatar.pixels[index];
      if (pixel.empty) continue;
      const row = Math.floor(index / 40);
      const column = index % 40;
      const shade = Math.min(4, Math.floor(pixel.brightness / 256 * 5));
      body.push(rect(56 + column * 8.4, 86 + row * 7.8, 7.2, 6.6, theme.squares[shade], {
        radius: 1.5,
        className: 'pop',
        delay: (row * 40 + column) % 160 * 0.004
      }));
    }
  }

  const name = config.name.toUpperCase().slice(0, 8);
  const cell = 12;
  const gap = 3;
  const step = cell + gap;
  const startX = 510;
  const startY = 118;
  const mask = [];
  const lit = [];
  for (let letter = 0; letter < name.length; letter += 1) {
    const pattern = patterns[name[letter]] ?? patterns[' '];
    for (let row = 0; row < 7; row += 1) {
      for (let column = 0; column < 5; column += 1) {
        const x = startX + letter * 6 * step + column * step;
        const y = startY + row * step;
        if (pattern[row][column] === '1') {
          lit.push(rect(x, y, cell, cell, theme.accent, { radius: 2, className: 'pop', delay: letter * 0.12 }));
          mask.push(`<rect x="${x}" y="${y}" width="${cell}" height="${cell}" rx="2"/>`);
        } else {
          const level = (letter + row + column) % 3;
          body.push(rect(x, y, cell, cell, theme.squares[level], { radius: 2, className: 'pop', delay: (row + column) * 0.008 }));
        }
      }
    }
  }
  body.push(`<mask id="name-mask"><rect width="1280" height="420" fill="black"/>${mask.join('')}</mask>`);
  body.push(...lit);
  body.push(`<rect x="${startX}" y="${startY - 10}" width="520" height="120" fill="${theme.accent}" mask="url(#name-mask)" opacity=".08" class="scan"/>`);

  body.push(tx(510, 278, `>_ @${config.username}`, { size: 17, fill: 'secondary' }));
  body.push(tx(510, 322, config.role, { size: 19 }));
  body.push(tx(510, 354, config.location, { size: 15, fill: 'muted' }));
  body.push(tx(510, 388, `https://github.com/${config.username}  ↗`, { size: 12, fill: 'accent' }));
  return { body: body.join(''), glyphs: ['DIGITAL IDENTITY', label, config.username, config.role, config.location, config.accent, name] };
}

async function drawAbout(theme) {
  const body = [
    tx(44, 46, 'OPERATION LOG / ABOUT', { size: 16 }),
    tx(1236, 46, 'root@cyber-profile:~$ git log --graph', { size: 11, fill: 'muted', anchor: 'end' })
  ];
  const entries = config.about.slice(0, 4);
  if (!entries.length) {
    body.push(tx(82, 136, 'No operation log configured.', { size: 16, fill: 'muted' }));
    return { body: body.join(''), glyphs: ['OPERATION LOG / ABOUT', 'root@cyber-profile:~$ git log --graph', 'No operation log configured.'] };
  }
  body.push(`<path d="M82 92V${92 + entries.length * 52}" stroke="${theme.primary}" stroke-width="2" stroke-dasharray="300" class="branch"/>`);
  const glyphs = ['OPERATION LOG / ABOUT', 'root@cyber-profile:~$ git log --graph', 'HEAD', 'main'];
  entries.forEach((entry, index) => {
    const y = 92 + index * 52;
    const text = entry.message ?? '';
    const date = entry.date ?? '';
    const hash = createHash('sha1').update(`${text}|${date}`).digest('hex').slice(0, 7);
    body.push(rect(75, y - 7, 14, 14, index === 0 ? theme.accent : theme.primary, { radius: 7, className: 'pop', delay: index * 0.11 }));
    body.push(tx(112, y + 5, hash, { size: 13, fill: 'muted' }));
    body.push(tx(220, y + 5, text, { size: 14 }));
    body.push(tx(1025, y + 5, date, { size: 12, fill: 'muted', anchor: 'end' }));
    if (index === 0) body.push(tx(1236, y + 5, '(HEAD -> main)', { size: 11, fill: 'accent', anchor: 'end' }));
    glyphs.push(text, date, hash);
  });
  body.push(tx(44, 302, '▌', { size: 15, fill: 'accent' }));
  glyphs.push('▌');
  return { body: body.join(''), glyphs };
}

async function drawStack(theme) {
  const body = [tx(44, 42, 'TECHNOLOGY ARSENAL', { size: 16 })];
  const glyphs = ['TECHNOLOGY ARSENAL'];
  if (!config.stack.length) {
    body.push(tx(44, 116, 'No technologies configured.', { size: 16, fill: 'muted' }));
    glyphs.push('No technologies configured.');
    return { body: body.join(''), glyphs };
  }
  const tile = 132;
  const gap = 12;
  const columns = 8;
  const startX = 32;
  config.stack.forEach((name, index) => {
    const column = index % columns;
    const row = Math.floor(index / columns);
    const x = startX + column * (tile + gap);
    const y = 70 + row * 132;
    body.push(`<g class="flip" style="--delay:${(index * 0.055).toFixed(3)}s">`);
    body.push(rect(x, y, tile, 120, theme.card, { radius: 10, stroke: theme.border }));
    body.push(iconMarkup(name, x + 48, y + 25, 36, theme));
    body.push(tx(x + tile / 2, y + 94, name, { size: name.length > 12 ? 11 : 13, anchor: 'middle' }));
    body.push('</g>');
    glyphs.push(name);
  });
  return { body: body.join(''), glyphs };
}

async function drawStats(theme) {
  const body = [tx(28, 38, 'DEVELOPER PERFORMANCE REPORT', { size: 13 })];
  const glyphs = ['DEVELOPER PERFORMANCE REPORT', 'No GitHub statistics available.', 'COMMITS', 'PULL REQUESTS', 'ISSUES', 'STARS', 'REPOSITORIES'];
  if (!data?.metrics) {
    body.push(tx(28, 112, 'No GitHub statistics available.', { size: 15, fill: 'muted' }));
    return { body: body.join(''), glyphs };
  }
  const metrics = [
    ['COMMITS', data.metrics.commits],
    ['PULLS', data.metrics.pullRequests],
    ['ISSUES', data.metrics.issues],
    ['STARS', data.metrics.stars],
    ['REPOS', data.metrics.repositories]
  ];
  const max = Math.max(1, ...metrics.map(([, value]) => Number(value) || 0));
  const baseline = 310;
  metrics.forEach(([label, value], index) => {
    const count = Number(value) || 0;
    const x = 44 + index * 112;
    const normalized = Math.log1p(count) / Math.log1p(max);
    const blocks = count === 0 ? 0 : Math.max(1, Math.round(2 + normalized * 12));
    body.push(tx(x + 38, 98, formatCount(count), { size: 15, weight: 700, anchor: 'middle' }));
    for (let block = 0; block < blocks; block += 1) {
      const level = Math.min(4, Math.floor((block / Math.max(blocks, 1)) * 5));
      body.push(rect(x + 10, baseline - block * 16, 56, 12, theme.squares[level], {
        radius: 2,
        className: 'drop',
        delay: index * 0.09 + block * 0.027
      }));
    }
    body.push(tx(x + 38, 335, label, { size: 9, fill: 'muted', anchor: 'middle' }));
  });
  body.push(tx(28, 368, 'LOG SCALE', { size: 9, fill: 'accent' }));
  return { body: body.join(''), glyphs };
}

function languageBreakdown(languages) {
  const sorted = (languages ?? []).filter((item) => item.bytes > 0).sort((a, b) => b.bytes - a.bytes);
  if (!sorted.length) return [];
  const visible = sorted.length <= 5 ? sorted : sorted.slice(0, 4);
  const otherBytes = sorted.slice(visible.length).reduce((sum, item) => sum + item.bytes, 0);
  if (otherBytes > 0) visible.push({ name: 'Other', bytes: otherBytes });
  const total = visible.reduce((sum, item) => sum + item.bytes, 0);
  const parts = visible.map((item, index) => ({
    ...item,
    index,
    percentage: Math.floor(item.bytes / total * 100),
    remainder: item.bytes / total * 100 % 1
  }));
  let remaining = 100 - parts.reduce((sum, item) => sum + item.percentage, 0);
  [...parts].sort((a, b) => b.remainder - a.remainder).slice(0, remaining).forEach((item) => {
    parts[item.index].percentage += 1;
  });
  return parts;
}

async function drawLanguages(theme) {
  const body = [tx(28, 38, 'LANGUAGE DISTRIBUTION ANALYSIS', { size: 13 })];
  const parts = languageBreakdown(data?.languages);
  const glyphs = ['LANGUAGE DISTRIBUTION ANALYSIS', 'No language data available.'];
  if (!parts.length) {
    body.push(tx(28, 112, 'No language data available.', { size: 15, fill: 'muted' }));
    return { body: body.join(''), glyphs };
  }
  let slot = 0;
  parts.forEach((part, index) => {
    glyphs.push(part.name, `${part.percentage}%`);
    for (let count = 0; count < part.percentage; count += 1) {
      const x = 28 + slot % 10 * 21;
      const y = 68 + Math.floor(slot / 10) * 21;
      body.push(rect(x, y, 17, 17, theme.squares[Math.min(4, index + 1)], { radius: 3, className: 'pop', delay: slot * 0.006 }));
      slot += 1;
    }
  });
  while (slot < 100) {
    const x = 28 + slot % 10 * 21;
    const y = 68 + Math.floor(slot / 10) * 21;
    body.push(rect(x, y, 17, 17, theme.squares[0], { radius: 3, className: 'pop', delay: slot * 0.006 }));
    slot += 1;
  }
  parts.forEach((part, index) => {
    const y = 92 + index * 38;
    body.push(rect(285, y - 12, 12, 12, theme.squares[Math.min(4, index + 1)], { radius: 3 }));
    body.push(tx(310, y, part.name, { size: 12 }));
    body.push(tx(598, y, `${part.percentage}%`, { size: 11, fill: 'muted', anchor: 'end' }));
  });
  return { body: body.join(''), glyphs };
}

async function drawStreak(theme) {
  const body = [tx(42, 43, 'CONTRIBUTION ACTIVITY', { size: 16 })];
  const glyphs = ['CONTRIBUTION ACTIVITY', 'No contribution data available.', 'TOTAL CONTRIBUTIONS', 'CURRENT STREAK', 'LONGEST STREAK'];
  if (!data?.calendar?.length) {
    body.push(tx(55, 112, 'No contribution data available.', { size: 16, fill: 'muted' }));
    return { body: body.join(''), glyphs };
  }
  const days = data.calendar;
  const max = Math.max(1, ...days.map((day) => day.contributionCount));
  const weekWidth = 16;
  const x0 = 55;
  const y0 = 88;
  const monthSeen = new Set();
  days.forEach((day, index) => {
    const date = new Date(`${day.date}T00:00:00Z`);
    const weekday = date.getUTCDay();
    const firstDate = new Date(`${days[0].date}T00:00:00Z`);
    const column = Math.floor((index + firstDate.getUTCDay()) / 7);
    const row = weekday;
    const level = day.contributionCount === 0 ? 0 : Math.min(4, Math.ceil(day.contributionCount / max * 4));
    body.push(rect(x0 + column * weekWidth, y0 + row * 16, 12, 12, theme.squares[level], {
      radius: 2,
      className: 'pop',
      delay: (column * 7 + row) * 0.002
    }));
    if (day.date.endsWith('-01') && !monthSeen.has(day.date.slice(0, 7))) {
      monthSeen.add(day.date.slice(0, 7));
      body.push(tx(x0 + column * weekWidth, 79, date.toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' }), { size: 9, fill: 'muted' }));
    }
  });

  const longest = data.streaks?.longest ?? { count: 0, start: null, end: null };
  const current = data.streaks?.current ?? { count: 0, start: null, end: null };
  const dayByDate = new Map(days.map((day) => [day.date, day]));
  if (longest.start && longest.end) {
    let cursor = new Date(`${longest.start}T00:00:00Z`);
    const end = new Date(`${longest.end}T00:00:00Z`);
    let delay = 0;
    const firstDate = new Date(`${days[0].date}T00:00:00Z`);
    while (cursor <= end) {
      const date = cursor.toISOString().slice(0, 10);
      if (dayByDate.has(date)) {
        const index = days.findIndex((day) => day.date === date);
        const column = Math.floor((index + firstDate.getUTCDay()) / 7);
        const row = cursor.getUTCDay();
        body.push(rect(x0 + column * weekWidth - 2, y0 + row * 16 - 2, 16, 16, 'none', {
          radius: 3,
          stroke: theme.accent,
          className: 'pop',
          delay
        }));
        delay += 0.025;
      }
      cursor.setUTCDate(cursor.getUTCDate() + 1);
    }
  }

  const statsX = 948;
  const total = data.totalContributions ?? days.reduce((sum, day) => sum + day.contributionCount, 0);
  const dateText = (start, end) => start && end ? `${start} – ${end}` : 'No active dates';
  const stats = [
    ['TOTAL CONTRIBUTIONS', formatCount(total), `${days.length} active calendar days`],
    ['CURRENT STREAK', `${current.count ?? 0} days`, dateText(current.start, current.end)],
    ['LONGEST STREAK', `${longest.count ?? 0} days`, dateText(longest.start, longest.end)]
  ];
  stats.forEach(([label, value, detail], index) => {
    const y = 96 + index * 64;
    body.push(tx(statsX, y, label, { size: 10, fill: 'muted' }));
    body.push(tx(statsX, y + 24, value, { size: 18 }));
    body.push(tx(statsX, y + 43, detail, { size: 10, fill: 'muted' }));
  });
  return { body: body.join(''), glyphs };
}

async function drawProjectHeader(theme) {
  return {
    body: tx(44, 66, 'DIGITAL PROJECTS / FIELD OPERATIONS', { size: 16 }) +
      tx(1236, 66, 'PROJECT DIRECTORY', { size: 11, fill: 'accent', anchor: 'end' }),
    glyphs: ['DIGITAL PROJECTS / FIELD OPERATIONS', 'PROJECT DIRECTORY']
  };
}

async function drawProject(project, index, theme) {
  const name = project.name ?? `Project ${index + 1}`;
  const description = project.description ?? 'No project description configured.';
  const language = project.language ?? 'No language';
  const tags = Array.isArray(project.tags) ? project.tags.slice(0, 3) : [];
  const body = [
    tx(28, 38, `OP-${String(index + 1).padStart(2, '0')}`, { size: 11, fill: 'accent' }),
    tx(28, 74, name, { size: 16 }),
    tx(28, 108, description.slice(0, 65), { size: 11, fill: 'muted' }),
    rect(28, 132, 12, 12, theme.primary, { radius: 6 }),
    tx(50, 143, language, { size: 11 })
  ];
  let x = 270;
  tags.forEach((tag) => {
    const width = Math.max(46, tag.length * 8 + 18);
    body.push(rect(x, 131, width, 24, theme.card, { radius: 12, stroke: theme.border }));
    body.push(tx(x + width / 2, 148, tag, { size: 9, fill: 'muted', anchor: 'middle' }));
    x += width + 8;
  });
  body.push(tx(602, 168, 'REPOSITORY REF ↗', { size: 9, fill: 'accent', anchor: 'end' }));
  return { body: body.join(''), glyphs: ['OP-', name, description, language, ...tags, 'REPOSITORY REF'] };
}

async function drawSocial(social, index, theme) {
  const labels = { instagram: 'Instagram', github: 'GitHub', linkedin: 'LinkedIn', email: 'Email' };
  const label = labels[social.key] ?? social.key;
  const body = [
    rect(8, 8, 254, 74, theme.card, { radius: 10, stroke: theme.border, className: 'pop', delay: index * 0.09 }),
    iconMarkup(label, 28, 30, 30, theme),
    rect(246, 29, 8, 8, theme.accent, { radius: 4 }),
    tx(78, 54, label.toUpperCase(), { size: 12 })
  ];
  return { body: body.join(''), glyphs: [label, label.toUpperCase()] };
}

async function drawFooter(theme) {
  const body = [
    tx(44, 48, 'root@cyber-profile:~$ git push origin main', { size: 15 }),
    tx(1236, 48, 'SECURE BUILD', { size: 10, fill: 'accent', anchor: 'end' })
  ];
  for (let index = 0; index < 52; index += 1) {
    body.push(rect(44 + index * 22, 82, 18, 13, theme.squares[index % 5], {
      radius: 2,
      className: 'pop',
      delay: index * 0.015
    }));
  }
  body.push(tx(44, 124, 'Everything up-to-date', { size: 14, fill: 'muted' }));
  body.push(tx(1236, 124, 'BUILT WITH PRECISION · SECURED BY DESIGN', { size: 10, fill: 'muted', anchor: 'end' }));
  return { body: body.join(''), glyphs: ['root@cyber-profile:~$ git push origin main', 'SECURE BUILD', 'Everything up-to-date', 'BUILT WITH PRECISION · SECURED BY DESIGN'] };
}

function picture(name, alt, width = '100%') {
  return `<picture><source media="(prefers-color-scheme: dark)" srcset="profile/cards/${name}-dark.svg"><img src="profile/cards/${name}-light.svg" width="${width}" alt="${escapeXml(alt)}"></picture>`;
}

function socialEntries() {
  return ['instagram', 'github', 'linkedin', 'email']
    .filter((key) => Boolean(config.social[key]))
    .map((key) => ({ key, value: config.social[key] }));
}

function buildReadme() {
  const lines = [
    '<!-- Generated from profile/config.json by profile/render.mjs. -->',
    '',
    `<p align="center">${picture('header', `${config.name}, ${config.role}, ${config.location}`)}</p>`,
    '',
    `<p align="center">${picture('about', 'Operation log of configured commit-style updates')}</p>`,
    '',
    `<p align="center">${picture('stack', `Technology arsenal: ${config.stack.join(', ') || 'No technologies configured'}`)}</p>`,
    '',
    '<table width="100%"><tr>',
    `<td width="49%">${picture('stats', 'GitHub development statistics')}</td>`,
    `<td width="49%">${picture('languages', 'Programming language distribution')}</td>`,
    '</tr></table>',
    '',
    `<p align="center">${picture('streak', 'Yearly GitHub contribution streak and activity')}</p>`
  ];
  if (config.projects.length) {
    lines.push('', `<p align="center">${picture('projects-header', 'Digital projects field operations')}</p>`, '');
    for (let index = 0; index < config.projects.length; index += 2) {
      const first = config.projects[index];
      lines.push('<table width="100%"><tr>');
      lines.push(`<td width="49%"><a href="${escapeXml(first.url)}">${picture(`project-${index + 1}`, `${first.name}: ${first.description}`, '100%')}</a></td>`);
      if (config.projects[index + 1]) {
        const second = config.projects[index + 1];
        lines.push(`<td width="49%"><a href="${escapeXml(second.url)}">${picture(`project-${index + 2}`, `${second.name}: ${second.description}`, '100%')}</a></td>`);
      }
      lines.push('</tr></table>', '');
    }
  }
  const social = socialEntries();
  if (social.length) {
    lines.push('<p align="center">');
    social.forEach((item) => {
      const href = item.key === 'email' && !item.value.startsWith('mailto:') ? `mailto:${item.value}` : item.value;
      const label = ({ instagram: 'Instagram', github: 'GitHub', linkedin: 'LinkedIn', email: 'Email' })[item.key];
      lines.push(`<a href="${escapeXml(href)}">${picture(`link-${item.key}`, `${label} profile link`, '23%')}</a>`);
    });
    lines.push('</p>', '');
  }
  lines.push(`<p align="center">${picture('footer', 'Terminal footer: Everything up-to-date')}</p>`, '');
  return lines.join('\n');
}

function buildPreview() {
  const sections = [];
  for (const mode of ['light', 'dark']) {
    const card = (name, alt) => `<img src="cards/${name}-${mode}.svg" width="100%" alt="${escapeXml(alt)}">`;
    let projectMarkup = '';
    if (config.projects.length) {
      projectMarkup += card('projects-header', 'Digital projects');
      projectMarkup += config.projects.map((project, index) => `<img src="cards/project-${index + 1}-${mode}.svg" width="49%" alt="${escapeXml(project.name)}">`).join('');
    }
    const socialMarkup = socialEntries().map((item) => `<img src="cards/link-${item.key}-${mode}.svg" width="23%" alt="${escapeXml(item.key)}">`).join('');
    sections.push(`<section class="${mode}"><h1>${mode} mode</h1>${card('header', 'Digital identity')}${card('about', 'Operation log')}${card('stack', 'Technology arsenal')}<div class="pair">${card('stats', 'GitHub statistics')}${card('languages', 'Language distribution')}</div>${card('streak', 'Contribution activity')}${projectMarkup}<div class="links">${socialMarkup}</div>${card('footer', 'System footer')}</section>`);
  }
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeXml(config.name)} profile preview</title><style>*{box-sizing:border-box}body{margin:0;padding:24px;background:#CBD4CC;font:14px JetBrains Mono,monospace}.themes{max-width:1280px;margin:auto}.light,.dark{padding:18px;margin-bottom:32px;border-radius:18px}.light{background:#F4F5EF;color:#17251F}.dark{background:#080F0D;color:#E9F0E9}h1{font-size:16px;margin:0 0 16px}img{display:block;height:auto;margin:0 auto 14px}.pair{display:grid;grid-template-columns:49% 49%;justify-content:space-between}.links{display:flex;justify-content:center;gap:12px}@media(max-width:640px){body{padding:8px}.light,.dark{padding:8px}.pair{grid-template-columns:1fr}}</style></head><body><main class="themes">${sections.join('')}</main></body></html>`;
}

await mkdir(cardsDir, { recursive: true });
for (const filename of await readdir(cardsDir)) {
  await unlink(resolve(cardsDir, filename)).catch(() => {});
}

await writeCard('header', 1280, 420, 'Digital identity', drawHeader);
await writeCard('about', 1280, 330, 'Operation log', drawAbout);
await writeCard('stack', 1280, config.stack.length > 8 ? 348 : 218, 'Technology arsenal', drawStack);
await writeCard('stats', 630, 400, 'Developer performance statistics', drawStats);
await writeCard('languages', 630, 400, 'Programming language distribution', drawLanguages);
await writeCard('streak', 1280, 265, 'Contribution activity', drawStreak);
for (let index = 0; index < config.projects.length; index += 1) {
  await writeCard(`project-${index + 1}`, 630, 180, `${config.projects[index].name ?? 'Project'} repository`, (theme) => drawProject(config.projects[index], index, theme));
}
for (const item of socialEntries()) {
  await writeCard(`link-${item.key}`, 270, 90, `${item.key} profile link`, (theme, dark) => drawSocial(item, ['instagram', 'github', 'linkedin', 'email'].indexOf(item.key), theme));
}
await writeCard('footer', 1280, 152, 'System footer', drawFooter);

await writeFile(resolve(rootDir, 'README.md'), buildReadme());
await writeFile(resolve(profileDir, 'preview.html'), buildPreview());
console.log(`Rendered the profile card system. GitHub data: ${data ? 'available' : 'empty state'}.`);
