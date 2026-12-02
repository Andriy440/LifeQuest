// LifeQuest's styles from the community. Run by .github/workflows/styles.yml on a «стиль» issue:
//   opened / edited     — reads the attached style file, checks it and says on the issue what it found;
//   labeled «схвалено»  — publishes the cleaned style on the site (gh-pages: styles/community) and closes the issue;
//   labeled «відхилено» — thanks the author and closes the issue;
//   labeled «знято»     — takes a published style off the site.
// Everything from the issue is data: it is parsed, checked and rewritten, never run. Only the settings LifeQuest knows
// are kept, each from its own list of allowed values, and the picture only as an image or a short video.
import { readFileSync, writeFileSync, mkdirSync, existsSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

export const LABELS = { style: 'стиль', approved: 'схвалено', rejected: 'відхилено', removed: 'знято' };
const SITE_URL = 'https://andriy440.github.io/LifeQuest/';
const MARK = '<!-- lifequest-style-bot -->';
const FILE_LIMIT = 12 * 1024 * 1024;
const PICTURE_LIMIT = 8 * 1024 * 1024;

const OPTIONS = {
  font: ['system', 'dejavu', 'serif', 'mono', 'condensed', 'hand'],
  headingFont: ['same', 'serif', 'mono', 'condensed', 'hand', 'dejavu'],
  headingStyle: ['bold', 'light', 'caps'],
  corners: ['soft', 'sharp', 'round'],
  cards: ['outline', 'flat', 'lifted', 'stripe', 'glass'],
  questLayout: ['full', 'compact'],
  paper: ['cool', 'warm', 'neutral', 'tinted'],
  buttons: ['filled', 'soft', 'outline'],
  header: ['card', 'plain', 'accent'],
};
const NAMES = {
  font: { system: 'Системний', dejavu: 'Чіткий', serif: 'Книжковий', mono: 'Друкарський', condensed: 'Вузький', hand: 'Рукописний' },
  cards: { outline: 'Контур', flat: 'Плоскі', lifted: 'З тінню', stripe: 'Смуга групи', glass: 'Скло' },
  corners: { soft: 'М’які', sharp: 'Гострі', round: 'Круглі' },
};
const COLORS = ['bg', 'panel', 'text', 'line', 'header', 'tabs', 'nav', 'buttons', 'icons'];
const PALETTES = ['theme', 'violet', 'cyan', 'amber', 'rose', 'mint', 'custom'];
const BACKGROUNDS = ['theme', 'scene', 'alternate', 'solid', 'grid', 'stars', 'image'];
const POSITIONS = ['center', 'top', 'bottom', 'left', 'right'];
const PICTURE = /^data:(image\/(?:webp|jpeg|png|gif)|video\/(?:mp4|webm));base64,([A-Za-z0-9+/]+={0,2})$/;
const EXTENSIONS = { 'image/webp': 'webp', 'image/jpeg': 'jpg', 'image/png': 'png' };

export class StyleProblem extends Error {}

const isRecord = value => value && typeof value === 'object' && !Array.isArray(value);
export const cleanText = (value, max) => typeof value === 'string'
  ? value.replace(/[\u0000-\u001f\u007f​-‏‪-‮⁦-⁩]/g, ' ').replace(/[<>`*_[\]#|\\@!]/g, '').replace(/\s+/g, ' ').trim().slice(0, max) : '';

/** The issue form's answers: «### Label» followed by the answer. */
export function formAnswers(body) {
  const answers = {};
  const parts = String(body || '').split(/^###\s+(.+)$/m);
  for (let i = 1; i < parts.length; i += 2) {
    const value = parts[i + 1].trim();
    answers[parts[i].trim()] = value === '_No response_' ? '' : value;
  }
  return answers;
}

/** The style file attached to the issue: only GitHub's own attachment links, to a .json or a .zip. */
export function attachmentUrl(text) {
  const match = String(text || '').match(/https:\/\/github\.com\/(?:user-attachments\/files\/\d+|[\w.-]+\/[\w.-]+\/files\/\d+)\/[\w.%()-]+\.(?:json|zip)\b/i);
  return match ? match[0] : '';
}

/** A style file read as LifeQuest reads it, and rewritten with only what LifeQuest knows. */
export function cleanStyle(text) {
  if (typeof text !== 'string' || !text.trim()) throw new StyleProblem('Файл порожній.');
  if (text.length > FILE_LIMIT) throw new StyleProblem('Файл завеликий для стилю.');
  let file;
  try { file = JSON.parse(text); } catch { throw new StyleProblem('Це не файл стилю LifeQuest: його не вдалося прочитати.'); }
  if (!isRecord(file) || file.kind !== 'lifequest-style' || !isRecord(file.look) || !Number.isInteger(file.version)) {
    throw new StyleProblem('Це не файл стилю LifeQuest. Збережи стиль у застосунку кнопкою «Зберегти у файл».');
  }
  if (file.version !== 1) throw new StyleProblem('Цей стиль зроблено в іншій версії формату, ніж знає сайт.');
  if (file.world !== 'classic') throw new StyleProblem('Цей стиль не для Класики.');
  let picture = null;
  if (file.picture != null) {
    const match = isRecord(file.picture) && typeof file.picture.data === 'string' ? PICTURE.exec(file.picture.data) : null;
    if (!match) throw new StyleProblem('Картинка фону пошкоджена або в незнайомому форматі.');
    const bytes = Buffer.from(match[2], 'base64');
    if (bytes.length > PICTURE_LIMIT) throw new StyleProblem('Картинка фону більша за 8 МБ.');
    if (!signatureFits(match[1], bytes)) throw new StyleProblem('Картинка фону не відповідає своєму формату.');
    picture = { name: cleanText(file.picture.name, 40) || 'Фон стилю', kind: match[1].startsWith('video/') ? 'video' : match[1] === 'image/gif' || file.picture.kind === 'animated' ? 'animated' : 'photo', type: match[1], bytes };
  }
  const look = file.look;
  const style = isRecord(look.style) ? look.style : {};
  const colors = isRecord(style.colors) ? style.colors : {};
  const pick = (value, list, fallback) => list.includes(value) ? value : fallback;
  const hex = value => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : '';
  const number = (value, min, max, fallback) => typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, Math.round(value))) : fallback;
  let background = pick(look.background, BACKGROUNDS, 'theme');
  if (background === 'image' && !picture) background = 'theme';
  if (background !== 'image') picture = null;
  const clean = {
    kind: 'lifequest-style',
    version: 1,
    world: 'classic',
    name: cleanText(file.name, 40) || 'Стиль',
    colorMode: pick(file.colorMode, ['theme', 'light', 'dark'], 'theme'),
    look: {
      palette: pick(look.palette, PALETTES, 'theme'),
      accent: hex(look.accent) || '#3d548e',
      reward: hex(look.reward) || '#236348',
      background,
      backgroundFit: look.backgroundFit === 'contain' ? 'contain' : 'cover',
      backgroundPosition: pick(look.backgroundPosition, POSITIONS, 'center'),
      backgroundStrength: number(look.backgroundStrength, 0, 100, 70),
      density: pick(look.density, ['compact', 'normal', 'roomy'], 'normal'),
      textSize: pick(look.textSize, ['small', 'normal', 'large'], 'normal'),
      decorations: look.decorations !== false,
      style: {
        ...Object.fromEntries(Object.entries(OPTIONS).map(([key, list]) => [key, pick(style[key], list, list[0])])),
        colors: Object.fromEntries(COLORS.map(key => [key, hex(colors[key])])),
      },
    },
  };
  if (picture) clean.picture = { name: picture.name, kind: picture.kind, data: `data:${picture.type};base64,${picture.bytes.toString('base64')}` };
  return { style: clean, picture };
}

/** The first bytes of each format, so a picture is what it says it is. */
function signatureFits(type, bytes) {
  const head = bytes.subarray(0, 12);
  const ascii = (from, to) => head.subarray(from, to).toString('latin1');
  if (type === 'image/png') return head[0] === 0x89 && ascii(1, 4) === 'PNG';
  if (type === 'image/jpeg') return head[0] === 0xff && head[1] === 0xd8;
  if (type === 'image/gif') return ascii(0, 4) === 'GIF8';
  if (type === 'image/webp') return ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP';
  if (type === 'video/webm') return head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3;
  if (type === 'video/mp4') return ascii(4, 8) === 'ftyp';
  return false;
}

const LATIN = { а: 'a', б: 'b', в: 'v', г: 'h', ґ: 'g', д: 'd', е: 'e', є: 'ie', ж: 'zh', з: 'z', и: 'y', і: 'i', ї: 'i', й: 'i', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'shch', ь: '', ю: 'iu', я: 'ia', '’': '', "'": '' };
export function styleId(name, number) {
  const slug = [...String(name).toLowerCase()].map(letter => LATIN[letter] ?? letter).join('').replace(/[^a-z0-9]+/g, '-').replace(/^-+/, '').slice(0, 40).replace(/-+$/, '');
  return `${slug || 'style'}-${number}`;
}

/** What the check found, as the bot's comment. */
export function summary(clean, picture, form) {
  const { look, colorMode } = clean;
  const colors = Object.values(look.style.colors).filter(Boolean);
  const mode = colorMode === 'dark' ? 'темний' : colorMode === 'light' ? 'світлий' : 'як у теми';
  const background = picture ? `${picture.kind === 'video' ? 'відео' : picture.kind === 'animated' ? 'анімація' : 'картинка'} · ${Math.max(1, Math.round(picture.bytes.length / 1024))} КБ` : 'без власної картинки';
  return [
    MARK,
    '### ✅ Стиль прочитано',
    '',
    '| | |', '|---|---|',
    `| Назва | ${clean.name} |`,
    `| Автор | ${cleanText(form.author, 40) || '—'} |`,
    `| Режим | ${mode} |`,
    `| Шрифт | ${NAMES.font[look.style.font]} · картки: ${NAMES.cards[look.style.cards]} · кути: ${NAMES.corners[look.style.corners]} |`,
    `| Фон | ${background} |`,
    `| Кольори | ${colors.length ? colors.map(color => '`' + color + '`').join(' ') : 'кольори теми'} |`,
    '',
    `**Модератору.** Приміряти стиль: завантаж файл із заявки й відкрий його на [сторінці стилів](${SITE_URL}styles.html) у вкладці «Свій файл». Підходить — постав мітку **${LABELS.approved}**, і стиль з’явиться на сайті. Не підходить — мітка **${LABELS.rejected}**.`,
  ].join('\n');
}

export function problemComment(message) {
  return [MARK, '### ⚠️ Не вдалося прочитати стиль', '', message, '',
    'Перевір, що до заявки прикріплено файл `lifequest-style-….json`, збережений у LifeQuest кнопкою «Зберегти у файл», і відредагуй заявку — я перевірю ще раз.'].join('\n');
}

/** The community index with this style in it (one entry per issue, newest first). */
export function withEntry(index, entry) {
  const styles = (Array.isArray(index?.styles) ? index.styles : []).filter(item => item && item.issue !== entry.issue);
  return { styles: [entry, ...styles] };
}

export function entryFor(clean, picture, form, number, day) {
  const id = styleId(clean.name, number);
  const colors = clean.look.style.colors;
  const swatches = [colors.bg, colors.panel, colors.buttons || clean.look.accent, colors.text].map(color => color || '').filter(Boolean);
  return {
    id, issue: number, name: clean.name,
    author: cleanText(form.author, 40) || 'Анонім',
    description: cleanText(form.description, 140),
    file: `styles/community/lifequest-style-${id}.json`,
    picture: picture && EXTENSIONS[picture.type] ? `styles/community/lifequest-style-${id}.${EXTENSIONS[picture.type]}` : '',
    tone: clean.look.accent, mode: clean.colorMode === 'dark' ? 'dark' : 'light',
    colors: swatches.length ? swatches : [clean.look.accent], added: day,
  };
}

// ---------- GitHub and the site ----------
const env = process.env;
const dry = env.DRY_RUN === '1';
async function api(method, path, body) {
  if (dry) { console.log('[api]', method, path, body ? JSON.stringify(body).slice(0, 300) : ''); return {}; }
  const response = await fetch(`https://api.github.com/repos/${env.GITHUB_REPOSITORY}${path}`, {
    method, headers: { Authorization: `Bearer ${env.GITHUB_TOKEN}`, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!response.ok && response.status !== 422) throw new Error(`${method} ${path}: ${response.status}`);
  return response.status === 204 ? {} : response.json().catch(() => ({}));
}

async function say(number, text) {
  const comments = dry ? [] : await api('GET', `/issues/${number}/comments?per_page=100`);
  const mine = Array.isArray(comments) ? comments.find(comment => comment.body?.startsWith(MARK)) : null;
  if (mine) await api('PATCH', `/issues/comments/${mine.id}`, { body: text });
  else await api('POST', `/issues/${number}/comments`, { body: text });
}

async function download(url) {
  if (env.TEST_ATTACHMENT) return readFileSync(env.TEST_ATTACHMENT);
  const response = await fetch(url, { redirect: 'follow' });
  if (!response.ok) throw new StyleProblem('Не вдалося завантажити прикріплений файл.');
  const size = Number(response.headers.get('content-length') || 0);
  if (size > FILE_LIMIT) throw new StyleProblem('Файл завеликий для стилю.');
  const data = Buffer.from(await response.arrayBuffer());
  if (data.length > FILE_LIMIT) throw new StyleProblem('Файл завеликий для стилю.');
  return data;
}

/** The style file's text: as it is, or the one .json inside a .zip. */
function styleText(url, data) {
  if (!/\.zip$/i.test(url) && !(data[0] === 0x50 && data[1] === 0x4b)) return data.toString('utf8');
  const zip = join(tmpdir(), `style-${process.pid}.zip`);
  writeFileSync(zip, data);
  try {
    const names = execFileSync('unzip', ['-Z1', zip], { encoding: 'utf8' }).split('\n').filter(name => /\.json$/i.test(name) && !name.includes('..') && !name.startsWith('/'));
    if (!names.length) throw new StyleProblem('В архіві немає файлу стилю .json.');
    const text = execFileSync('unzip', ['-p', zip, names[0]], { maxBuffer: FILE_LIMIT + 1024 });
    return text.toString('utf8');
  } finally { rmSync(zip, { force: true }); }
}

function git(...args) {
  return execFileSync('git', ['-C', env.SITE_DIR || 'site', ...args], { encoding: 'utf8' });
}
function publishTree(message) {
  if (dry) { console.log('[git] commit and push:', message); return; }
  git('config', 'user.name', 'LifeQuest style bot');
  git('config', 'user.email', '41898282+github-actions[bot]@users.noreply.github.com');
  git('add', '-A', 'styles/community');
  if (!git('status', '--porcelain', 'styles/community').trim()) return;
  git('commit', '-q', '-m', message);
  for (let attempt = 1; attempt <= 4; attempt++) {
    try { git('push', '-q', 'origin', 'HEAD:gh-pages'); return; } catch (error) {
      if (attempt === 4) throw error;
      git('pull', '-q', '--rebase', 'origin', 'gh-pages');
    }
  }
}

async function main() {
  const event = JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, 'utf8'));
  const issue = event.issue;
  if (!issue || issue.pull_request) return;
  const labels = (issue.labels || []).map(label => label.name);
  const action = event.action;
  const added = action === 'labeled' ? event.label?.name : '';
  for (const [name, color, description] of [[LABELS.style, 'ffd23f', 'Стиль для Класики від спільноти'], [LABELS.approved, '2da44e', 'Опублікувати стиль на сайті'],
    [LABELS.rejected, 'cf222e', 'Стиль не пройшов модерацію'], [LABELS.removed, '6e7781', 'Прибрати стиль із сайту']]) {
    await api('POST', '/labels', { name, color, description });
  }
  const site = env.SITE_DIR || 'site';
  const folder = join(site, 'styles', 'community');
  const indexPath = join(folder, 'index.json');
  const readIndex = () => existsSync(indexPath) ? JSON.parse(readFileSync(indexPath, 'utf8')) : { styles: [] };

  if (added === LABELS.rejected) {
    await say(issue.number, `${MARK}\n### Дякуємо за стиль!\n\nЦього разу він не пройшов модерацію. Можна виправити й надіслати новий.`);
    await api('PATCH', `/issues/${issue.number}`, { state: 'closed', state_reason: 'not_planned' });
    return;
  }
  if (added === LABELS.removed) {
    const index = readIndex();
    const gone = index.styles.filter(item => item.issue === issue.number);
    mkdirSync(folder, { recursive: true });
    for (const item of gone) for (const file of [item.file, item.picture]) if (file && /^styles\/community\/[a-z0-9-]+\.(json|webp|jpg|png)$/.test(file)) rmSync(join(site, file), { force: true });
    writeFileSync(indexPath, JSON.stringify({ styles: index.styles.filter(item => item.issue !== issue.number) }, null, 1) + '\n');
    publishTree(`Стиль від спільноти знято: #${issue.number}`);
    await say(issue.number, `${MARK}\n### Стиль знято із сайту`);
    return;
  }
  const checking = action === 'opened' || action === 'edited' || added === LABELS.style;
  if (!checking && added !== LABELS.approved) return;
  if (!labels.includes(LABELS.style)) return;

  const form = formAnswers(issue.body);
  const fields = { name: form['Назва стилю'] || '', author: form['Як тебе підписати'] || '', description: form['Коротко про стиль'] || '' };
  let clean, picture;
  try {
    const url = attachmentUrl(form['Файл стилю'] || issue.body);
    if (!url && !env.TEST_ATTACHMENT) throw new StyleProblem('До заявки не прикріплено файл стилю.');
    const data = await download(url);
    ({ style: clean, picture } = cleanStyle(styleText(url, data)));
    if (cleanText(fields.name, 40)) clean.name = cleanText(fields.name, 40);
  } catch (error) {
    if (!(error instanceof StyleProblem)) throw error;
    await say(issue.number, problemComment(error.message));
    return;
  }
  if (checking) { await say(issue.number, summary(clean, picture, fields)); return; }

  // Approved: the cleaned file, its picture as a thumbnail, and the index.
  const entry = entryFor(clean, picture, fields, issue.number, new Date().toISOString().slice(0, 10));
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(site, entry.file), JSON.stringify(clean));
  if (entry.picture) writeFileSync(join(site, entry.picture), picture.bytes);
  writeFileSync(indexPath, JSON.stringify(withEntry(readIndex(), entry), null, 1) + '\n');
  publishTree(`Стиль від спільноти: ${clean.name} (#${issue.number})`);
  await api('POST', '/pages/builds').catch(() => {});
  await say(issue.number, `${MARK}\n### 🎉 Стиль опубліковано\n\n«${clean.name}» уже в галереї «Від спільноти»: ${SITE_URL}styles.html#community-${entry.id}\n\nСайт оновлюється за хвилину-дві. Дякуємо!`);
  await api('PATCH', `/issues/${issue.number}`, { state: 'closed', state_reason: 'completed' });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch(error => { console.error(error); process.exit(1); });
}
